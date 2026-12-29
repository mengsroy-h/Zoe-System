import { elapsedSince } from '../core/elapsed';
import { firebaseState } from '../core/state';
import { liveShopScope } from '../core/shop-scope';
import { appLocalStore, safeStoreRemove, safeStoreSet } from '../core/storage';
import { generateUniqueId } from '../domain/barcode';
import { pickupResetRecord } from '../domain/pickup';
import { pickupResetAppliedReceipt, pickupResetAttemptId, pickupResetBatchHash, pickupResetBoundReceipt,
    pickupResetCasOf, pickupResetCasText, pickupResetContextOf, pickupResetReceiptMatches } from '../domain/pickup-reset-proof';
import { dbOp, dbOpStalled } from './network';
import { txReadServerValue, txRestUrl } from './tx-outcome';
import type { PickupResetAppliedReceipt, PickupResetContext } from '../domain/statistics';
import type { BackendAuth, BackendDatabase, BackendPickupResetRequest, BackendPickupResetResult, BackendSdk, CaughtFailure } from './backend-types';
import { quietFailure, quietly } from '../core/quiet';
import { must } from '../core/check';

type ResetBackend = 'native' | 'supabase';
type ResetAuthority = { tenant: string | null; backend: ResetBackend };
type ResetOwner = ResetAuthority & { db: BackendDatabase; sdk: BackendSdk; scope: string; uid: string; tenant: string; current: () => boolean };
type ResetAttempt = BackendPickupResetRequest & { outcome: 'pending' | 'applied' | 'not-applied' | 'lapsed'; receipt?: PickupResetAppliedReceipt };
type ResetDay = { day: string; attempts: ResetAttempt[] };
type ResetJournal = {
    v: number;
    id: string;
    scope: string;
    tenant: string;
    actorUid: string;
    backend: ResetBackend;
    dates: string[];
    batchHash: string;
    at: number;
    owner: { token: string; locked: boolean; ended: boolean };
    days: ResetDay[];
    complete: boolean;
    settled: boolean;
};
type RawResetJournal = { [Field in keyof ResetJournal]?: unknown } | null | undefined;
export type PickupResetSummary = { status: 'unavailable' | 'hold' | 'complete' | 'partial' | 'stale'; doneCount: number; failedCount: number };

export const PICKUP_RESET_LANDING_MS = 5 * 60000;
export const PICKUP_RESET_PENDING_TEXT = '⏳ Reset មិនទាន់ផ្ទៀងផ្ទាត់ — ភស្តុតាងការងារត្រូវបានរក្សាទុក។ សូមពិនិត្យអ៊ីនធឺណិត រង់ចាំ ៥ នាទី ហើយចុច Reset ម្តងទៀត ៖ App ពិនិត្យលទ្ធផលជាមួយ Server មុន។';
export const PICKUP_RESET_CHECKED_TEXT = '✅ បានពិនិត្យ Reset មុនជាមួយ Server រួច — សូមមើលចំនួន «យករួច» ហើយចុច Reset ម្តងទៀត បើនៅត្រូវការ។';
export const PICKUP_RESET_UNAVAILABLE_TEXT = '⏳ មិនអាចពិនិត្យភស្តុតាង Reset ក្នុងឧបករណ៍នេះបានទេ — មិនផ្ញើ Reset ថ្មី។ សូមពិនិត្យទំហំផ្ទុក និង Sync។';
const PREFIX = 'zoew_pickup_reset_pending_v2:';
const LEGACY = 'zoew_pickup_reset_pending_v1:';
const active = new Map<string, string>();
const answering = new Set<string>();
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const nativeRealm = (value: unknown): value is string => text(value) && !/[\s\u0000-\u001F\u007F]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(value);
const normalizedScope = (scope: string) => String(scope).trim().replace(/\/+(#|$)/, '$1').toLowerCase();
const suffix = (scope: string, uid: string) => encodeURIComponent(normalizedScope(scope)) + ':' + encodeURIComponent(uid) + ':';
const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

function authority(): ResetAuthority | null {
    const options = firebaseState.db?.app?.options || firebaseState.auth?.app?.options;
    if (text(options?.supabaseUrl)) {
        const tenant = firebaseState.fb?.tenantScope?.(firebaseState.auth as BackendAuth);
        return text(tenant) ? { tenant, backend: 'supabase' } : null;
    }
    if (nativeRealm(options?.projectId)) return { tenant: (options as { projectId: string }).projectId, backend: 'native' };
    return options?.projectId === undefined && text(options?.databaseURL) ? { tenant: null, backend: 'native' } : null;
}

async function capture(isCurrent = () => true): Promise<ResetOwner | null> {
    const source = authority();
    const owner = { db: firebaseState.db, sdk: firebaseState.fb, auth: firebaseState.auth, user: firebaseState.auth?.currentUser,
        generation: firebaseState.authGeneration, scope: liveShopScope(), uid: firebaseState.auth?.currentUser?.uid, ...source };
    const current = () => isCurrent() && !firebaseState.isInitializingFirebase && owner.db === firebaseState.db
        && owner.sdk === firebaseState.fb && owner.auth === firebaseState.auth && owner.user === firebaseState.auth?.currentUser
        && owner.generation === firebaseState.authGeneration && owner.scope === liveShopScope() && owner.uid === firebaseState.auth?.currentUser?.uid
        && same(source, authority());
    if (!source || !owner.db || !owner.sdk || !text(owner.scope) || !text(owner.uid) || !current()) return null;
    if (source.backend === 'native' && source.tenant === null) {
        if (typeof owner.user?.getIdTokenResult !== 'function') return null;
        try {
            const result = await dbOp(owner.user.getIdTokenResult());
            const realm = result?.claims?.aud;
            return current() && nativeRealm(realm) ? { ...owner, tenant: realm, current } as ResetOwner : null;
        } catch (error) { return null; }
    }
    return { ...owner, current } as ResetOwner;
}

function raw(key: string) {
    try {
        if (!appLocalStore) throw new Error('PICKUP_RESET_STORAGE');
        return appLocalStore.getItem(key);
    } catch (error) { throw Object.assign(new Error('PICKUP_RESET_STORAGE'), { cause: error }); }
}

function last(day: ResetDay): ResetAttempt | undefined { return day.attempts[day.attempts.length - 1]; }

function journalOf(value: RawResetJournal): ResetJournal | null {
    if (!object(value) || value.v !== 2 || !(['id', 'scope', 'tenant', 'actorUid', 'batchHash'] as const).every(key => text(value[key]))
        || value.backend !== 'native' && value.backend !== 'supabase' || !Number.isSafeInteger(value.at) || value.at < 0
        || !Array.isArray(value.dates) || !value.dates.length || value.dates.some(day => typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day))
        || new Set(value.dates).size !== value.dates.length || !/^[a-f0-9]{64}$/.test(String(value.batchHash))
        || !object(value.owner) || !text(value.owner.token) || typeof value.owner.locked !== 'boolean' || typeof value.owner.ended !== 'boolean'
        || typeof value.complete !== 'boolean' || typeof value.settled !== 'boolean' || !Array.isArray(value.days) || value.days.length !== value.dates.length) return null;
    for (let index = 0; index < value.days.length; index++) {
        const day = value.days[index];
        if (!object(day) || day.day !== value.dates[index] || !Array.isArray(day.attempts)) return null;
        for (let attemptIndex = 0; attemptIndex < day.attempts.length; attemptIndex++) {
            const attempt = day.attempts[attemptIndex], context = pickupResetContextOf(attempt?.context), cas = pickupResetCasOf(attempt?.casText);
            if (!context || !cas || cas.day !== day.day || attempt.tenant !== value.tenant || attempt.actorUid !== value.actorUid
                || context.scope !== value.scope || context.batchId !== value.id || context.batchHash !== value.batchHash || context.day !== day.day
                || !/^[a-f0-9]{64}$/.test(attempt.attemptId) || !['pending', 'applied', 'not-applied', 'lapsed'].includes(attempt.outcome)
                || attemptIndex + 1 < day.attempts.length && attempt.outcome !== 'not-applied') return null;
            const expected = pickupResetAppliedReceipt(must(value.tenant, 'tenant'), must(value.actorUid, 'actorUid'), context, attempt.attemptId, attempt.casText,
                value.backend === 'native' ? 'native-day' : 'operation');
            if (!expected || attempt.outcome === 'applied' && !pickupResetReceiptMatches(attempt.receipt, expected)
                || attempt.outcome !== 'applied' && attempt.receipt !== undefined) return null;
        }
    }
    const complete = value.days.every(day => last(day)?.outcome === 'applied');
    if (value.complete !== complete || value.settled && (!value.owner.ended || value.days.some(day => last(day)?.outcome === 'pending'))) return null;
    return value as ResetJournal;
}

function storedJournal(key: string) {
    const encoded = raw(key);
    if (encoded === null) return null;
    try {
        const value = journalOf(JSON.parse(encoded));
        if (!value || key !== PREFIX + suffix(value.scope, value.actorUid) + value.id) return null;
        return { value, encoded };
    } catch (error) { return null; }
}

export function pickupResetPendingState(scope: string, uid: string, ownedKey?: string) {
    try {
        if (!appLocalStore) return 'unavailable';
        const legacy = LEGACY + suffix(scope, uid), prefix = PREFIX + suffix(scope, uid);
        for (let index = 0; index < appLocalStore.length; index++) {
            const key = appLocalStore.key(index);
            if (key === ownedKey) continue;
            if (key?.startsWith(legacy)) return 'pending';
            if (key?.startsWith(prefix)) {
                const journal = storedJournal(key);
                if (!journal || !journal.value.settled) return 'pending';
            }
        }
        return '';
    } catch (error) { return 'unavailable'; }
}

async function serverDay(owner: ResetOwner, day: string): Promise<unknown> {
    const ref = owner.sdk.ref(owner.db, 'zoew_daily_pickup_cod_dod/' + day), url = txRestUrl(ref);
    return url ? txReadServerValue(url) : (await dbOp(owner.sdk.get(ref))).val();
}

function refusalStatus(owner: ResetOwner) {
    return pickupResetPendingState(owner.scope, owner.uid) === 'pending' ? 'hold' : 'unavailable';
}

async function withOwnerLock<Result>(owner: ResetOwner, recovery: boolean, action: (locked: boolean) => Result | Promise<Result>): Promise<Result | null> {
    const locks = typeof navigator !== 'undefined' && navigator.locks;
    if (!locks || typeof locks.request !== 'function') return recovery ? null : action(false);
    try {
        return await locks.request('zoew-pickup-reset:' + JSON.stringify([normalizedScope(owner.scope), owner.tenant, owner.uid]),
            { ifAvailable: true }, lock => lock ? action(true) : null);
    } catch (error) { return null; }
}

function persist(key: string, previous: string | null, value: ResetJournal) {
    if (!journalOf(value) || raw(key) !== previous) throw new Error('PICKUP_RESET_JOURNAL_CHANGED');
    const encoded = JSON.stringify(value);
    if (!safeStoreSet(appLocalStore, key, encoded) || raw(key) !== encoded) throw new Error('PICKUP_RESET_STORAGE');
    return encoded;
}

function retireSettledJournal(key: string, encoded: string) {
    try {
        const stored = storedJournal(key);
        if (stored && stored.value.settled && stored.encoded === encoded) safeStoreRemove(appLocalStore, key);
    } catch (error) { quietFailure('pickup-reset', error); }
}

function settle(value: ResetJournal) {
    value.complete = value.days.every(day => last(day)?.outcome === 'applied');
    value.settled = value.owner.ended && !value.days.some(day => last(day)?.outcome === 'pending');
}

function requestOf(attempt: ResetAttempt): Readonly<BackendPickupResetRequest> {
    return Object.freeze({ tenant: attempt.tenant, actorUid: attempt.actorUid, context: Object.freeze({ ...attempt.context }),
        attemptId: attempt.attemptId, casText: attempt.casText });
}

function definiteRejection(error: CaughtFailure) {
    if (error?.txOutcome === 'unknown' || dbOpStalled(error)) return false;
    return error?.txOutcome === 'not-applied' || /^(?:permission_denied|PERMISSION_DENIED)$/.test(String(error?.code || error?.message || ''));
}

async function annotateLate(owner: ResetOwner, key: string, token: string, request: BackendPickupResetRequest, result: BackendPickupResetResult | null | undefined) {
    await withOwnerLock(owner, true, async () => {
        const stored = storedJournal(key);
        if (!stored || stored.value.owner.token !== token || !stored.value.owner.ended) return;
        const value = stored.value, day = value.days.find(day => day.day === request.context.day), attempt = day && last(day);
        if (!attempt || attempt.outcome !== 'pending' || !same(requestOf(attempt), request)) return;
        const expected = await pickupResetBoundReceipt(owner.tenant, owner.uid, request.context, request.attemptId, request.casText,
            owner.backend === 'native' ? 'native-day' : 'operation');
        if (!expected || raw(key) !== stored.encoded) return;
        if (result?.committed === true && pickupResetReceiptMatches(result.pickupReset, expected)) {
            attempt.outcome = 'applied'; attempt.receipt = { ...expected };
        } else if (owner.current() && result?.committed === false && result.pickupReset === undefined) attempt.outcome = 'not-applied';
        else return;
        settle(value);
        retireSettledJournal(key, persist(key, stored.encoded, value));
    });
}

export async function runPickupResetBatch(dates: string[], isCurrent = () => true, onApplied = (_day: string, _result: BackendPickupResetResult) => {}): Promise<PickupResetSummary> {
    const owner = await capture(isCurrent);
    const summary: PickupResetSummary = { status: 'unavailable', doneCount: 0, failedCount: 0 };
    if (!owner || typeof owner.sdk.executePickupReset !== 'function' || typeof owner.sdk.pickupResetStatus !== 'function'
        || !Array.isArray(dates) || !dates.length) return summary;
    const orderedDates = [...dates], ownerId = suffix(owner.scope, owner.uid);
    const deferredAcknowledgements: Array<{ key: string; token: string; request: BackendPickupResetRequest; saved: BackendPickupResetResult }> = [];
    const result = await withOwnerLock(owner, false, async (locked): Promise<PickupResetSummary> => {
        if (!owner.current() || active.has(ownerId) || pickupResetPendingState(owner.scope, owner.uid)) return { ...summary, status: refusalStatus(owner) };
        const id = generateUniqueId(), token = generateUniqueId();
        const batchHash = await pickupResetBatchHash(owner.tenant, owner.scope, owner.uid, id, orderedDates);
        if (!batchHash || !owner.current() || active.has(ownerId) || pickupResetPendingState(owner.scope, owner.uid)) return { ...summary, status: refusalStatus(owner) };
        const key = PREFIX + ownerId + id;
        const value: ResetJournal = { v: 2, id, scope: owner.scope, tenant: owner.tenant, actorUid: owner.uid, backend: owner.backend,
            dates: orderedDates, batchHash, at: Date.now(), owner: { token, locked, ended: false },
            days: orderedDates.map(day => ({ day, attempts: [] })), complete: false, settled: false };
        let encoded: string;
        try { encoded = persist(key, null, value); } catch (error) { return summary; }
        active.set(ownerId, token);
        const owns = () => {
            try { return owner.current() && active.get(ownerId) === token && !value.owner.ended && raw(key) === encoded
                && pickupResetPendingState(owner.scope, owner.uid, key) === ''; } catch (error) { return false; }
        };
        summary.status = 'hold';
        try {
            days: for (const day of value.days) {
                let previousCas = '';
                for (let conflict = 0; conflict < 25; conflict++) {
                    if (!owns()) break days;
                    const ref = owner.sdk.ref(owner.db, 'zoew_daily_pickup_cod_dod/' + day.day);
                    let basis;
                    try { basis = await serverDay(owner, day.day); } catch (error) { break days; }
                    if (!owns()) break days;
                    let casText;
                    try { casText = pickupResetCasText(day.day, basis, pickupResetRecord(basis as Parameters<typeof pickupResetRecord>[0])); } catch (error) { break days; }
                    if (!casText) break days;
                    if (casText === previousCas) { summary.failedCount++; break; }
                    previousCas = casText;
                    const context: PickupResetContext = Object.freeze({ v: 1, scope: owner.scope, batchId: id, batchHash, dayId: id + ':' + day.day, day: day.day, nonce: generateUniqueId() });
                    const attemptId = await pickupResetAttemptId(owner.tenant, owner.uid, context, casText);
                    const expected = attemptId && await pickupResetBoundReceipt(owner.tenant, owner.uid, context, attemptId, casText,
                        owner.backend === 'native' ? 'native-day' : 'operation');
                    if (!expected || !owns()) break days;
                    const attempt: ResetAttempt = { tenant: owner.tenant, actorUid: owner.uid, context, attemptId, casText, outcome: 'pending' };
                    day.attempts.push(attempt);
                    encoded = persist(key, encoded, value);
                    const request = requestOf(attempt);
                    let write: Promise<BackendPickupResetResult> | undefined;
                    try {
                        if (!owns()) break days;
                        write = (owner.sdk as Required<BackendSdk>).executePickupReset(ref, request, owns);
                        const saved = await dbOp(write);
                        if (!owns()) {
                            if (saved?.committed === true && pickupResetReceiptMatches(saved.pickupReset, expected)) deferredAcknowledgements.push({ key, token, request, saved });
                            break days;
                        }
                        if (saved?.committed === true && pickupResetReceiptMatches(saved.pickupReset, expected)) {
                            attempt.outcome = 'applied'; attempt.receipt = { ...expected };
                            value.complete = value.days.every(entry => last(entry)?.outcome === 'applied');
                            encoded = persist(key, encoded, value);
                            summary.doneCount++;
                            if (owns()) onApplied(day.day, saved);
                            break;
                        }
                        if (saved?.committed !== false || saved.pickupReset !== undefined) break days;
                        attempt.outcome = 'not-applied'; encoded = persist(key, encoded, value);
                        if (conflict === 24) summary.failedCount++;
                    } catch (error) {
                        if (!owns()) {
                            if (definiteRejection(error as CaughtFailure)) attempt.outcome = 'not-applied';
                            break days;
                        }
                        if (!definiteRejection(error as CaughtFailure)) {
                            if (write && dbOpStalled(error)) {
                                answering.add(key);
                                Promise.resolve(write).then(saved => annotateLate(owner, key, token, request, saved), quietly('pickup-reset')).catch(quietly('pickup-reset')).finally(() => answering.delete(key));
                            }
                            break days;
                        }
                        attempt.outcome = 'not-applied'; encoded = persist(key, encoded, value); summary.failedCount++;
                        break;
                    }
                }
            }
        } catch (error) {
            summary.status = 'hold';
        } finally {
            try {
                if (active.get(ownerId) === token && raw(key) === encoded) {
                    value.owner.ended = true;
                    settle(value);
                    encoded = persist(key, encoded, value);
                    if (value.settled) {
                        summary.status = value.complete ? 'complete' : 'partial';
                        retireSettledJournal(key, encoded);
                    }
                }
            } catch (error) { summary.status = 'hold'; }
            if (active.get(ownerId) === token) active.delete(ownerId);
        }
        return owner.current() ? summary : { ...summary, status: 'stale' };
    });
    for (const acknowledgement of deferredAcknowledgements) {
        try { await annotateLate(owner, acknowledgement.key, acknowledgement.token, acknowledgement.request, acknowledgement.saved); } catch (error) { quietFailure('pickup-reset', error); }
    }
    return result || { ...summary, status: refusalStatus(owner) };
}

export async function resumePickupResetOutcomes() {
    const owner = await capture();
    if (!owner || typeof owner.sdk.pickupResetStatus !== 'function') return { checked: 0, resolved: 0, held: true };
    const result = await withOwnerLock(owner, true, async () => {
        const summary = { checked: 0, resolved: 0, held: false }, prefix = PREFIX + suffix(owner.scope, owner.uid);
        try {
            const keys: string[] = [];
            for (let index = 0; index < must(appLocalStore, 'appLocalStore').length; index++) {
                const key = must(appLocalStore, 'appLocalStore').key(index);
                if (key?.startsWith(prefix)) keys.push(key);
            }
            for (const key of keys) {
                if (!owner.current()) return { ...summary, held: true };
                const stored = storedJournal(key);
                if (!stored || stored.value.tenant !== owner.tenant || stored.value.backend !== owner.backend) { summary.held = true; continue; }
                const value = stored.value;
                if (value.settled) { retireSettledJournal(key, stored.encoded); continue; }
                const landed = elapsedSince(value.at) >= PICKUP_RESET_LANDING_MS;
                if (!landed && (!value.owner.ended && !value.owner.locked || answering.has(key)) || active.has(suffix(owner.scope, owner.uid))) { summary.held = true; continue; }
                let encoded = stored.encoded;
                const batchHash = await pickupResetBatchHash(owner.tenant, owner.scope, owner.uid, value.id, value.dates);
                if (!owner.current() || raw(key) !== encoded || batchHash !== value.batchHash) { summary.held = true; continue; }
                value.owner = { token: generateUniqueId(), locked: true, ended: true };
                encoded = persist(key, encoded, value);
                const current = () => {
                    try { return owner.current() && raw(key) === encoded; } catch (error) { return false; }
                };
                for (const day of value.days) {
                    for (const attempt of day.attempts) {
                        const request = requestOf(attempt);
                        const expected = await pickupResetBoundReceipt(owner.tenant, owner.uid, request.context, request.attemptId, request.casText,
                            owner.backend === 'native' ? 'native-day' : 'operation');
                        if (!expected || !current()) { summary.held = true; break; }
                        if (attempt.outcome !== 'pending') continue;
                        summary.checked++;
                        let status;
                        try { status = await dbOp((owner.sdk as Required<BackendSdk>).pickupResetStatus(owner.sdk.ref(owner.db, 'zoew_daily_pickup_cod_dod/' + day.day), request, current)); }
                        catch (error) { summary.held = true; continue; }
                        if (!current() || status?.outcome !== 'applied' || !pickupResetReceiptMatches(status.pickupReset, expected)) {
                            if (landed && current()) {
                                try { await serverDay(owner, day.day); } catch (error) { summary.held = true; continue; }
                                if (current()) { attempt.outcome = 'lapsed'; encoded = persist(key, encoded, value); continue; }
                            }
                            summary.held = true; continue;
                        }
                        attempt.outcome = 'applied'; attempt.receipt = { ...expected };
                        value.complete = value.days.every(entry => last(entry)?.outcome === 'applied');
                        encoded = persist(key, encoded, value); summary.resolved++;
                    }
                }
                if (!current()) return { ...summary, held: true };
                settle(value); encoded = persist(key, encoded, value);
                if (!value.settled) summary.held = true;
                else retireSettledJournal(key, encoded);
            }
            if (pickupResetPendingState(owner.scope, owner.uid)) summary.held = true;
            return summary;
        } catch (error) { return { ...summary, held: true }; }
    });
    return result || { checked: 0, resolved: 0, held: true };
}
