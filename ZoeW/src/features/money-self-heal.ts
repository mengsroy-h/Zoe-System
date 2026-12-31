import { cleanupClockIsTrustworthy, getServerNow } from '../core/clock';
import { fieldsOf } from '../core/check';
import { quietFailure } from '../core/quiet';
import { sessionVerificationRequired } from '../core/session-verification';
import type { MoneyOutcome } from '../core/money-outcome';
import { liveShopScope, shopScopePending } from '../core/shop-scope';
import { dataState, firebaseState } from '../core/state';
import { DB_LISTENER_KEY_DAILY_REVENUE, DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_HISTORY, DB_LISTENER_KEY_MONTHLY_REVENUE } from '../core/text';
import { getFormattedDate } from '../core/timezone';
import { DAY_NOTE_FIXED, DAY_NOTE_PAID, ledgerCarryDed, ledgerDedOf, ledgerLatestMonths, ledgerManualNotes, ledgerOpRing, ledgerOpWitness, ledgerTagged, ledgerTotalsOf, type LedgerMap } from '../domain/ledger';
import { type MoneyBook, type MoneyDays, type MoneyScan, alteredParcels, misplacedParcels, moneyBooks, moneyCauseOf, moneyGapOf, moneyIsZero, moneyLess, moneyOf, monthGapOf } from '../domain/money-check';
import { barcodeRegistryKey } from '../domain/barcode-key';
import type { DeletedParcelRow, ParcelRow } from '../domain/parcel';
import { SCAN_OPERATIONS_ROOT, type ScanOperation } from '../domain/scan-protocol';
import type { LedgerBucketView, LedgerDelta } from '../domain/statistics';
import { DAY_MS, TRASH_RETENTION_MS } from '../domain/time-limits';
import type { TrashConsumption } from '../domain/trash-generation';
import type { LiveBackend } from '../services/backend-types';
import { dailyScopeLoaded } from '../services/daily-window';
import { forgetRestoredNotes, goneNotesOf } from '../services/day-count-note';
import { anyDbListenerViewIsStale } from '../services/db-listeners';
import { dbOp } from '../services/network';
import { readRestoreServerNode } from '../services/server-node';
import { txSameValue } from '../services/tx-outcome';
import { tellMoneyOutcome } from './money-messages';

export const MONEY_HEAL_CONFIRM_MS = 5 * 60 * 1000;
export const MONEY_HEAL_BREAK_MS = 3 * 60 * 1000;
export const MONEY_HEAL_RETRY_MAX_MS = 60 * 60 * 1000;
const BALANCED_KEY = 'zoew_money_balanced_v1';
const SCAN_READS_AT_ONCE = 10;
const MONEY_VIEWS = [DB_LISTENER_KEY_HISTORY, DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_DAILY_REVENUE, DB_LISTENER_KEY_MONTHLY_REVENUE];
const HISTORY = 'zoew_scan_history_cod_dod', TRASH = 'zoew_recently_deleted_cod_dod', DAILY = 'zoew_daily_revenue_cod_dod', MONTHLY = 'zoew_monthly_revenue_cod_dod';

type Sighting = { gap: string; since: number; due: number; wait: number };
type Verdict = 'fixed' | 'moved' | 'held' | 'told';
type MoneyHeldReason = Extract<MoneyOutcome, { kind: 'money-held' }>['reason'];

const sightings = new Map<string, Sighting>();
const moneyTold = new Set<string>();
const moneyHeldDays = new Set<string>();
let moneySettledViews = new WeakSet<object>();
let moneyHealRunning = false;
let lastLookAt = -Infinity;

const viewsNow = (): object[] => [dataState.scanHistory, dataState.deletedItems, dataState.dailyRevenueData, dataState.monthlyRevenueData];
const sizeText = (size: LedgerDelta) => [size.cod, size.dod, size.count].join('|');

function moneyHealReady() {
    return !!firebaseState.db && !!firebaseState.fb && firebaseState.isDatabaseConnected && !shopScopePending() && !sessionVerificationRequired()
        && cleanupClockIsTrustworthy() && !anyDbListenerViewIsStale(MONEY_VIEWS);
}

function balancedDays(scope: string): Set<string> {
    try {
        const kept = JSON.parse(localStorage.getItem(BALANCED_KEY) || 'null');
        return new Set(kept?.scope === scope && Array.isArray(kept.days) ? kept.days.map(String) : []);
    } catch (error) { quietFailure('money-self-heal', error); return new Set(); }
}

function rememberBalanced(scope: string, known: Set<string>, fresh: readonly string[], since: string) {
    if (fresh.every((day) => known.has(day))) return;
    const days = [...new Set([...known, ...fresh])].filter((day) => day >= since).sort();
    try { localStorage.setItem(BALANCED_KEY, JSON.stringify({ scope, days })); } catch (error) { quietFailure('money-self-heal', error); }
}

function lookAtMoney(now: number, scope: string) {
    const days = dataState.dailyRevenueData, months = dataState.monthlyRevenueData;
    const books = moneyBooks({ days, history: dataState.scanHistory, trash: dataState.deletedItems });
    const since = getFormattedDate(new Date(now - TRASH_RETENTION_MS + DAY_MS)), today = getFormattedDate(new Date(now));
    const gaps = new Map<string, LedgerDelta>(), balanced: string[] = [];
    if (books.has('*')) return { gaps, waits: true };
    let waits = false;
    const known = balancedDays(scope);
    for (const day of new Set([today, ...Object.keys(days), ...books.keys()])) {
        if (day < since || day > today || !dailyScopeLoaded(day)) continue;
        if (books.get(day)?.held) { waits = true; continue; }
        const gap = moneyGapOf(day, days, books);
        if (moneyIsZero(gap)) balanced.push(day);
        else if (known.has(day)) gaps.set(day, gap);
    }
    rememberBalanced(scope, known, balanced, since);
    for (const month of Object.keys(months)) {
        if (!dailyScopeLoaded(month)) continue;
        if ([...books].some(([day, book]) => book.held && day.startsWith(month))) { waits = true; continue; }
        const gap = monthGapOf(month, months, days);
        if (!moneyIsZero(gap)) gaps.set(month, gap);
    }
    return { gaps, waits };
}

function dueGaps(gaps: ReadonlyMap<string, LedgerDelta>, scope: string, now: number) {
    const broke = now - lastLookAt > MONEY_HEAL_BREAK_MS;
    lastLookAt = now;
    for (const name of [...sightings.keys()]) if (!gaps.has(name.slice(name.lastIndexOf('|') + 1)) || !name.startsWith(scope + '|')) sightings.delete(name);
    return [...gaps].filter(([key, gap]) => {
        const name = scope + '|' + key, seen = sightings.get(name), size = sizeText(gap);
        if (!seen || seen.gap !== size || broke) {
            sightings.set(name, { gap: size, since: now, due: now + MONEY_HEAL_CONFIRM_MS, wait: MONEY_HEAL_CONFIRM_MS });
            return false;
        }
        return now >= seen.due;
    });
}

async function commitTotals(path: string, expected: LedgerBucketView | null, recordOf: (value: unknown) => LedgerBucketView | null, place: (value: unknown, record: LedgerBucketView) => unknown, totals: LedgerDelta, note: boolean): Promise<boolean> {
    const { fb: sdk, db } = firebaseState as typeof firebaseState & LiveBackend;
    const token = 'op_f' + crypto.randomUUID().replace(/-/g, ''), healedAt = getServerNow();
    const updater = Object.assign((value: unknown) => {
        const record = recordOf(value);
        if (!txSameValue(record, expected)) return value === null && expected ? null : undefined;
        const before = ledgerTotalsOf(record), after = { codDollar: totals.cod, dodDollar: totals.dod, totalCount: totals.count };
        const kept = ledgerCarryDed(record, after), notes = note ? ledgerManualNotes(before, after, token, healedAt, DAY_NOTE_FIXED) : {};
        const next: LedgerBucketView = Object.keys(notes).length ? { ...kept, ded: { ...(kept.ded || {}), ...notes } } : kept;
        return place(value, ledgerTagged(next, token, ledgerOpRing(record, token)));
    }, { txAdvisory: true, txOutcomeWitness: (server: unknown, prior: unknown) => ledgerOpWitness(recordOf(server), recordOf(prior), token) });
    const result = await dbOp(sdk.runTransaction(sdk.ref(db, path), updater));
    return !!result?.committed && !!ledgerOpRing(recordOf(result.snapshot?.val()), '')[token];
}

const listOf = <T extends object>(rows: Record<string, T> | null | undefined): T[] => Object.entries(rows || {}).map(([id, row]) => ({ ...row, id }));

async function scansOf(book: MoneyBook | undefined, keys: Record<string, unknown> | null, current: () => boolean): Promise<MoneyScan[]> {
    const { fb: sdk, db } = firebaseState as typeof firebaseState & LiveBackend;
    const claimed = (book?.parcels || []).flatMap((parcel) => {
        const { intent } = fieldsOf(keys?.[barcodeRegistryKey(parcel.code)]);
        return typeof intent === 'string' && !parcel.landed ? [{ parcel, intent }] : [];
    });
    const scans: MoneyScan[] = [];
    for (let at = 0; at < claimed.length && current(); at += SCAN_READS_AT_ONCE) {
        scans.push(...await Promise.all(claimed.slice(at, at + SCAN_READS_AT_ONCE).map(async ({ parcel, intent }) =>
            ({ parcel, scan: await readRestoreServerNode<ScanOperation>(sdk, db, `${SCAN_OPERATIONS_ROOT}/${intent}`) }))));
    }
    return scans;
}

async function proveDay(day: string, current: () => boolean) {
    const { fb: sdk, db } = firebaseState as typeof firebaseState & LiveBackend;
    if (goneNotesOf(day).length && !await forgetRestoredNotes(day)) return null;
    const before = await readRestoreServerNode<LedgerBucketView>(sdk, db, `${DAILY}/${day}`);
    const history = listOf(await readRestoreServerNode<Record<string, ParcelRow>>(sdk, db, HISTORY)), trash = listOf(await readRestoreServerNode<Record<string, DeletedParcelRow>>(sdk, db, TRASH));
    const [keys, consumed] = await Promise.all([readRestoreServerNode<Record<string, unknown>>(sdk, db, 'zoew_barcode_registry'), readRestoreServerNode<Record<string, TrashConsumption>>(sdk, db, 'zoew_trash_consumptions')]);
    const record = await readRestoreServerNode<LedgerBucketView>(sdk, db, `${DAILY}/${day}`);
    if (!current() || !txSameValue(before, record)) return null;
    const days: MoneyDays = record ? { [day]: record } : {}, books = moneyBooks({ days, history, trash }), book = books.get(day);
    if (book?.held || books.has('*')) return null;
    const bornOn = (at: number) => getFormattedDate(new Date(at));
    const unmeasured = Object.entries(consumed || {}).some(([id, receipt]) => receipt?.kind === 'purge' && bornOn(receipt.rowBirth || receipt.deletedAt) === day
        && !ledgerDedOf(record, DAY_NOTE_PAID + id) && ledgerDedOf(record, id)?.at !== receipt.deletedAt);
    return { record, book, gap: moneyGapOf(day, days, books), unmeasured, keys, ...misplacedParcels(keys, { history, trash }, bornOn, day) };
}

function sayOnce(key: string, say: () => void) {
    if (moneyTold.has(key)) return;
    moneyTold.add(key);
    say();
}

function report(message: string, details: Record<string, unknown>) {
    if (window.ZoeErrors) ZoeErrors.capture(new Error(message), { zone: 'money', context: 'money self heal', ...details });
}

async function healDay(day: string, seen: LedgerDelta, scope: string, current: () => boolean): Promise<Verdict> {
    const proof = await proveDay(day, current);
    if (!proof || !current() || sizeText(proof.gap) !== sizeText(seen)) return 'moved';
    const { gap, book, record } = proof, over = [gap.cod, gap.dod, gap.count].some((value) => value > 0), under = [gap.cod, gap.dod, gap.count].some((value) => value < 0);
    const lost = over ? [...proof.lost, ...proof.undated] : proof.lost, codes = proof.twice.length ? proof.twice : lost, name = [scope, day, sizeText(gap)].join('|');
    if (proof.unmeasured) {
        sayOnce(name, () => report('Money of a day cannot be measured: a purge left no note', { date: day, gap: sizeText(gap) }));
        return 'told';
    }
    const hold = (reason: MoneyHeldReason, named: readonly string[]): Verdict => {
        sayOnce(name, () => {
            report('Money of a day does not match its parcels', { date: day, gap: sizeText(gap), reason, parcels: named.length });
            moneyHeldDays.add(scope + '|' + day);
            tellMoneyOutcome({ kind: 'money-held', day, ...gap, reason, codes: named });
        });
        return 'told';
    };
    if (codes.length) return hold(proof.twice.length ? 'twice' : 'lost', codes);
    if (proof.moved.length) return hold('moved', proof.moved);
    if (over && under) return hold('mixed', []);
    const altered = alteredParcels(book, await scansOf(book, proof.keys, current), gap);
    if (!current()) return 'moved';
    if (altered.length) return hold('altered', altered);
    const why = moneyCauseOf(gap, book), sum = moneyLess(moneyOf(record), gap);
    const recordOf = (value: unknown) => (value && typeof value === 'object' ? value as LedgerBucketView : null);
    if (!await commitTotals(`${DAILY}/${day}`, record, recordOf, (_value, next) => next, sum, true)) return 'moved';
    report('Money of a day was repaired from its parcels', { date: day, gap: sizeText(gap), cause: why.cause });
    tellMoneyOutcome({ kind: 'money-fixed', day, cod: -gap.cod, dod: -gap.dod, count: -gap.count, ...why });
    if (current()) await healMonth(day.slice(0, 7), null, current);
    return 'fixed';
}

async function healMonth(month: string, seen: LedgerDelta | null, current: () => boolean): Promise<Verdict> {
    const { fb: sdk, db } = firebaseState as typeof firebaseState & LiveBackend;
    const months = await readRestoreServerNode<LedgerMap>(sdk, db, MONTHLY);
    const days = await readRestoreServerNode<MoneyDays>(sdk, db, DAILY);
    const record = months?.[month];
    if (!current() || !months || !record || !days) return 'moved';
    const gap = monthGapOf(month, months, days);
    if (moneyIsZero(gap) || seen && sizeText(seen) !== sizeText(gap)) return 'moved';
    const recordOf = (value: unknown) => (value && typeof value === 'object' ? (value as LedgerMap)[month] || null : null);
    if (!await commitTotals(MONTHLY, record, recordOf, (value, next) => ledgerLatestMonths({ ...(value as LedgerMap), [month]: next }), moneyLess(moneyOf(record), gap), false)) return 'moved';
    report('Money of a month was repaired from its days', { date: month, gap: sizeText(gap) });
    if (seen) tellMoneyOutcome({ kind: 'month-fixed', month, cod: -gap.cod, dod: -gap.dod, count: -gap.count });
    return 'fixed';
}

export const moneyHeldOn = (scopedDay: string) => moneyHeldDays.has(scopedDay);

export async function healMoney(now = getServerNow()): Promise<void> {
    if (moneyHealRunning || !moneyHealReady()) return;
    const views = viewsNow();
    if (views.every((view) => moneySettledViews.has(view))) { lastLookAt = now; return; }
    moneyHealRunning = true;
    const { db, authGeneration } = firebaseState, scope = liveShopScope() + '|' + authGeneration;
    const current = () => firebaseState.db === db && firebaseState.authGeneration === authGeneration && moneyHealReady();
    try {
        const { gaps, waits } = lookAtMoney(now, liveShopScope());
        moneySettledViews = new WeakSet(gaps.size || waits ? [] : views);
        const due = dueGaps(gaps, scope, now), days = due.filter(([key]) => key.length === 10);
        for (const [key, gap] of days.length ? days : due) {
            if (!current()) return;
            const verdict = await (key.length === 10 ? healDay(key, gap, scope, current) : healMonth(key, gap, current)).catch((error): Verdict => { quietFailure('money-self-heal', error); return 'held'; });
            const sighting = sightings.get(scope + '|' + key);
            if (!sighting) continue;
            if (verdict === 'fixed') { sightings.delete(scope + '|' + key); continue; }
            sighting.wait = verdict === 'told' ? Infinity : Math.min(sighting.wait * 2, MONEY_HEAL_RETRY_MAX_MS);
            sighting.due = now + sighting.wait;
        }
    } catch (error) {
        if (window.ZoeErrors) ZoeErrors.capture(error, { zone: 'data', context: 'money self heal failed' });
    } finally { moneyHealRunning = false; }
}
