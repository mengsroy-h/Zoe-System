import { rowOperationActive } from '../services/row-operation-lock';
import { getServerNow } from '../core/clock';
import { barcodeEntriesOf, barcodeSignIdentity, barcodeZtoSigned, itemHasRestoreMarkers } from './barcode';
import { trashConsumptionValid } from './trash-generation';
import { getPickupPhoneKey, pickupBarcodeKey, pickupCopyMarks } from './pickup-marks';
import type { TrashConsumption } from './trash-generation';
import type { DeletedParcelRow, ParcelBarcode, PickupTransition } from './parcel';
import type { PickupMark } from './statistics';
import type { PickupRow, PickupRows } from './pickup-marks';

type PickupTransitionView = { [Field in keyof PickupTransition]?: unknown } | null | undefined;
type PickupBarcodeHolder = { item: DeletedParcelRow; barcode: ParcelBarcode };

export interface PickupCloseTarget {
    key: string;
    code: string;
    birth: number;
    restored: number;
    closed: boolean;
    closedAt: number;
    identity: string;
    prior: string | null;
}

export interface PickupClosePlan {
    v: number;
    desiredClosed: boolean;
    whole: boolean;
    serverTransitionAt?: number;
    at?: number;
    targets: PickupCloseTarget[];
}

export interface PickupRestoreTarget extends PickupCloseTarget {
    scanIntent: string | null;
}

export interface PickupRestorePlan {
    v: number;
    consumption: TrashConsumption & { token: string; targetId: string };
    finalization: { token: string; targetId: string; finalizedAt: number };
    phone: string;
    phoneKey: string;
    targets: PickupRestoreTarget[];
}

export interface PickupJournalEntry {
    id: string;
    protocol: number;
    kind?: string;
    stage?: string;
    owner?: string;
    locked?: boolean;
    scope?: string;
    uid?: string;
    date: string;
    keys: string[];
    at?: number;
    serverAt?: number;
    item?: string;
    phoneKey?: string;
    pickupResetEpoch?: number;
    allowedAddKeys?: string[];
    closePlan?: PickupClosePlan;
    restorePlan?: PickupRestorePlan;
    existingOnly?: boolean;
    transitionKnown?: boolean;
    pickupDone?: boolean;
    outcome?: string;
    hold?: string;
    collectedTries?: number;
    commitTries?: number | undefined;
    commitRefusedAt?: number | undefined;
    inFlightAt?: number | undefined;
    inFlightExpired?: boolean;
}

type PickupReceiptEntry = Pick<PickupJournalEntry, 'id' | 'uid' | 'scope' | 'item' | 'date' | 'pickupResetEpoch' | 'keys'>;
export type PickupPlannedEntry = PickupJournalEntry & { closePlan: PickupClosePlan; item: string };
export type PickupRestorePlanned = PickupJournalEntry & { restorePlan: PickupRestorePlan };
export type PickupRestoreEntry = PickupRestorePlanned & { item: string };
export type PickupAdmittedEntry = PickupJournalEntry & { allowedAddKeys: string[] };

type PickupClosePlanState = { kind: 'conflict'; claimed?: boolean; signed?: boolean }
    | { kind: 'before' | 'applied'; marks: PickupMark[]; selected: ParcelBarcode[] };

export const PICKUP_PROTOCOL_MAX = 9007199254740990;

export function pickupJournalItemId(value: unknown) {
    return typeof value === 'string' && /^[a-zA-Z0-9_-]+$/.test(value) ? value : '';
}

export function pickupTransitionNumber(value: unknown, minimum = 0): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= PICKUP_PROTOCOL_MAX;
}

function pickupTransitionText(value: unknown, maximum: number): value is string {
    return typeof value === 'string' && value.length > 0 && value.length <= maximum;
}

export function pickupTransitionShape(proof: PickupTransitionView): proof is PickupTransition {
    return !!proof && typeof proof === 'object' && !Array.isArray(proof)
        && pickupTransitionText(proof.intent, 128) && pickupTransitionText(proof.actorUid, 2048)
        && pickupTransitionText(proof.scope, 2048) && pickupTransitionText(proof.itemId, 128)
        && pickupTransitionText(proof.code, 2048) && typeof proof.scanDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(proof.scanDate)
        && pickupTransitionNumber(proof.epoch) && pickupTransitionNumber(proof.birth, 1)
        && pickupTransitionNumber(proof.restored) && pickupTransitionNumber(proof.closedAt)
        && pickupTransitionNumber(proof.changes, 1) && typeof proof.closed === 'boolean'
        && (proof.closed ? proof.closedAt > 0 : proof.closedAt === 0);
}

export function pickupOwnReceipts(entry: PickupReceiptEntry, historyItems: PickupRows, trashItems: PickupRows) {
    const found = new Map<string, PickupTransition>();
    let changes = 0;
    for (const item of [...(historyItems || []), ...(trashItems || [])]) {
        if (!item || itemHasRestoreMarkers(item)) continue;
        for (const { barcode } of barcodeEntriesOf(item.barcodes)) {
            const proof = barcode?.pickupTransition;
            if (!proof || proof.intent !== entry.id) continue;
            const key = pickupBarcodeKey(barcode.code);
            if (!pickupTransitionShape(proof) || proof.actorUid !== entry.uid || proof.scope !== entry.scope
                || proof.itemId !== entry.item || proof.scanDate !== entry.date || item.scanDate !== entry.date
                || proof.epoch !== entry.pickupResetEpoch || proof.code !== barcode.code || !entry.keys.includes(key)
                || proof.birth !== barcode.createdAt || proof.restored !== (barcode.restoredAt ?? 0)
                || proof.closed !== (barcode.isClosed === true) || proof.closedAt !== (barcode.isClosed === true ? barcode.closedAt : 0)
                || changes && proof.changes !== changes || found.has(key)) return null;
            changes = proof.changes;
            found.set(key, proof);
        }
    }
    return { found, changes };
}

export function pickupTransitionProofKeys(entry: PickupReceiptEntry, historyItems: PickupRows, trashItems: PickupRows): string[] | null {
    const own = pickupOwnReceipts(entry, historyItems, trashItems);
    return own?.changes && own.found.size === own.changes ? [...own.found].filter(([, proof]) => proof.closed).map(([key]) => key) : null;
}

export function pickupClosedReceiptKeys(entry: Pick<PickupReceiptEntry, 'scope' | 'date' | 'pickupResetEpoch'>, historyItems: PickupRows, trashItems: PickupRows) {
    return [...(historyItems || []), ...(trashItems || [])].filter((item): item is DeletedParcelRow => !!item && item.scanDate === entry.date && !itemHasRestoreMarkers(item))
        .flatMap((item) => barcodeEntriesOf(item.barcodes).map(({ barcode }) => barcode))
        .filter((barcode) => {
            const proof = barcode?.pickupTransition;
            return pickupTransitionShape(proof) && proof.closed && proof.scope === entry.scope && proof.scanDate === entry.date
                && proof.epoch === entry.pickupResetEpoch && proof.code === barcode.code && proof.birth === barcode.createdAt
                && proof.restored === (barcode.restoredAt ?? 0) && barcode.isClosed === true && proof.closedAt === barcode.closedAt;
        }).map((barcode) => pickupBarcodeKey(barcode.code));
}

const PICKUP_TRANSITION_FIELDS: (keyof PickupTransition)[] = ['intent', 'actorUid', 'scope', 'scanDate', 'itemId', 'code', 'epoch', 'birth', 'restored', 'closed', 'closedAt', 'changes'];

function pickupClosePriorReceipt(value: PickupTransitionView): string | null | undefined {
    if (value === undefined || value === null) return null;
    if (!pickupTransitionShape(value) || Object.keys(value).length !== PICKUP_TRANSITION_FIELDS.length) return undefined;
    return JSON.stringify(PICKUP_TRANSITION_FIELDS.map((key) => value[key]));
}

export function pickupCloseBasis(item: PickupRow, barcode: ParcelBarcode | null | undefined): PickupCloseTarget | null {
    const prior = pickupClosePriorReceipt(barcode?.pickupTransition);
    const closed = barcode?.isClosed === true;
    const closedAt = closed ? barcode.closedAt : 0;
    if (!barcode || !pickupTransitionText(barcode.code, 2048) || !pickupTransitionNumber(barcode.createdAt, 1)
        || !pickupTransitionNumber(barcode.restoredAt ?? 0) || !pickupTransitionNumber(closedAt, closed ? 1 : 0)
        || !closed && barcode.closedAt != null || prior === undefined) return null;
    return { key: pickupBarcodeKey(barcode.code), code: barcode.code, birth: barcode.createdAt,
        restored: barcode.restoredAt ?? 0, closed, closedAt, identity: barcodeSignIdentity(item, barcode), prior };
}

function pickupClosePriorValid(prior: unknown) {
    if (prior === null) return true;
    if (!pickupTransitionText(prior, 16384)) return false;
    try {
        const values = JSON.parse(prior);
        if (!Array.isArray(values) || values.length !== PICKUP_TRANSITION_FIELDS.length) return false;
        return pickupClosePriorReceipt(Object.fromEntries(PICKUP_TRANSITION_FIELDS.map((key, index) => [key, values[index]]))) === prior;
    } catch (e) { return false; }
}

export function pickupCloseBasisSame(a: PickupCloseTarget | null | undefined, b: PickupCloseTarget | null | undefined) {
    return !!a && !!b && (['key', 'code', 'birth', 'restored', 'closed', 'closedAt', 'identity', 'prior'] as const).every((key) => a[key] === b[key]);
}

export function pickupRestorePlanValid(entry: PickupJournalEntry | null | undefined): entry is PickupRestoreEntry {
    const plan = entry?.restorePlan;
    if (entry?.protocol !== 3 || entry.kind !== 'restore' || entry.stage !== 'started' || entry.closePlan !== undefined
        || !plan || typeof plan !== 'object' || Array.isArray(plan) || Object.keys(plan).length !== 6 || plan.v !== 1
        || !trashConsumptionValid(plan.consumption) || plan.consumption.kind !== 'restore'
        || plan.consumption.actorUid !== entry.uid || plan.consumption.scope !== entry.scope || plan.consumption.targetId !== entry.item
        || !plan.finalization || typeof plan.finalization !== 'object' || Array.isArray(plan.finalization) || Object.keys(plan.finalization).length !== 3
        || plan.finalization.token !== plan.consumption.token || plan.finalization.targetId !== entry.item || !pickupTransitionNumber(plan.finalization.finalizedAt, 1)
        || typeof plan.phone !== 'string' || plan.phone.length > 2048 || !pickupTransitionText(plan.phoneKey, 256)
        || !Array.isArray(plan.targets) || !Array.isArray(entry.keys) || plan.targets.length > entry.keys.length) return false;
    const keys = new Set();
    return plan.targets.every(target => {
        if (!target || typeof target !== 'object' || Array.isArray(target) || Object.keys(target).length !== 9 || !pickupTransitionText(target.code, 2048)
            || target.key !== pickupBarcodeKey(target.code) || !entry.keys.includes(target.key) || keys.has(target.key)
            || !pickupTransitionNumber(target.birth, 1) || !pickupTransitionNumber(target.restored) || target.closed !== true || !pickupTransitionNumber(target.closedAt, 1)
            || !pickupTransitionText(target.identity, 8192) || target.prior !== null || target.scanIntent !== null && (typeof target.scanIntent !== 'string' || !/^scan_[a-f0-9]{32}$/.test(target.scanIntent))) return false;
        keys.add(target.key);
        return true;
    });
}

export function pickupRestoreEntryValid(entry: PickupJournalEntry) {
    const fields = ['id', 'protocol', 'kind', 'stage', 'owner', 'locked', 'scope', 'uid', 'date', 'keys', 'at', 'item', 'pickupResetEpoch', 'allowedAddKeys', 'restorePlan', 'transitionKnown', 'pickupDone', 'hold', 'collectedTries', 'commitTries', 'commitRefusedAt', 'existingOnly', 'outcome'];
    if (entry.kind !== 'restore' || entry.stage !== 'prepared' && entry.stage !== 'started' || Object.keys(entry).some(key => !fields.includes(key))
        || !pickupTransitionText(entry.id, 128) || !pickupTransitionText(entry.owner, 128) || typeof entry.locked !== 'boolean'
        || !pickupTransitionText(entry.scope, 2048) || !pickupTransitionText(entry.uid, 2048) || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)
        || !pickupJournalItemId(entry.item) || !pickupTransitionNumber(entry.at, 1) || !entry.keys.length || new Set(entry.keys).size !== entry.keys.length
        || entry.keys.some(key => !pickupTransitionText(key, 768)) || entry.transitionKnown !== undefined && typeof entry.transitionKnown !== 'boolean'
        || entry.pickupDone !== undefined && typeof entry.pickupDone !== 'boolean' || entry.existingOnly !== undefined && typeof entry.existingOnly !== 'boolean'
        || entry.hold !== undefined && !pickupTransitionText(entry.hold, 64) || entry.collectedTries !== undefined && !pickupTransitionNumber(entry.collectedTries)
        || entry.commitTries !== undefined && !pickupTransitionNumber(entry.commitTries) || entry.commitRefusedAt !== undefined && !pickupTransitionNumber(entry.commitRefusedAt)
        || entry.outcome !== undefined && entry.outcome !== 'not-applied') return false;
    const captured = entry.pickupResetEpoch !== undefined || entry.allowedAddKeys !== undefined;
    if ((captured || entry.stage === 'started') && (!pickupTransitionNumber(entry.pickupResetEpoch) || !Array.isArray(entry.allowedAddKeys)
        || new Set(entry.allowedAddKeys).size !== entry.allowedAddKeys.length || entry.allowedAddKeys.some(key => !entry.keys.includes(key)))) return false;
    return entry.restorePlan === undefined ? entry.transitionKnown !== true && entry.pickupDone !== true : pickupRestorePlanValid(entry);
}

export function pickupJournalStarted(entry: PickupJournalEntry | null | undefined): entry is PickupJournalEntry {
    return entry?.stage === 'started' && (entry.protocol === 2 && entry.kind === undefined && entry.restorePlan === undefined
        || entry.protocol === 3 && pickupRestorePlanValid(entry));
}

export function pickupCloseTimestamp(plan: PickupClosePlan | null | undefined) {
    const legacy = !!plan && Object.prototype.hasOwnProperty.call(plan, 'at');
    const current = !!plan && Object.prototype.hasOwnProperty.call(plan, 'serverTransitionAt');
    return legacy === current ? undefined : current ? plan.serverTransitionAt : plan?.at;
}

export function pickupClosePlanValid(entry: PickupJournalEntry | null | undefined): entry is PickupPlannedEntry {
    const plan = entry?.closePlan;
    if (!plan || Object.keys(plan).length !== 5 || plan.v !== 1 || typeof plan.desiredClosed !== 'boolean'
        || typeof plan.whole !== 'boolean' || !pickupTransitionNumber(pickupCloseTimestamp(plan), 1) || !Array.isArray(plan.targets) || !plan.targets.length
        || !Array.isArray(entry.keys) || plan.targets.length !== entry.keys.length || !pickupJournalItemId(entry.item)) return false;
    const keys = new Set();
    return plan.targets.every((target) => {
        if (!target || Object.keys(target).length !== 8 || !pickupTransitionText(target.code, 2048)
            || target.key !== pickupBarcodeKey(target.code) || !entry.keys.includes(target.key) || keys.has(target.key)
            || !pickupTransitionNumber(target.birth, 1) || !pickupTransitionNumber(target.restored)
            || typeof target.closed !== 'boolean' || !pickupTransitionNumber(target.closedAt, target.closed ? 1 : 0)
            || !target.closed && target.closedAt !== 0 || !pickupTransitionText(target.identity, 8192)
            || !pickupClosePriorValid(target.prior)) return false;
        keys.add(target.key);
        return true;
    });
}

export function createPickupClosePlan(entry: PickupJournalEntry | null | undefined, item: PickupRow, desiredClosed: boolean, whole: boolean, at = 0): PickupClosePlan | null {
    if (!entry || !item || item.scanDate !== entry.date || typeof desiredClosed !== 'boolean') return null;
    const bases = barcodeEntriesOf(item.barcodes).filter(({ barcode }) => entry.keys.includes(pickupBarcodeKey(barcode?.code)))
        .map(({ barcode }) => pickupCloseBasis(item, barcode));
    const targets = bases.filter((basis) => !!basis);
    if (targets.length !== bases.length) return null;
    const plan: PickupClosePlan = { v: 1, desiredClosed, whole: whole === true, serverTransitionAt: desiredClosed && at > 0 ? at : getServerNow(), targets };
    return pickupClosePlanValid({ ...entry, closePlan: plan }) ? plan : null;
}

export function pickupClosePlanState(entry: PickupJournalEntry, item: PickupRow): PickupClosePlanState {
    if (!pickupClosePlanValid(entry) || !item || item.scanDate !== entry.date) return { kind: 'conflict' };
    const plan = entry.closePlan;
    const all = barcodeEntriesOf(item.barcodes).map(({ barcode }) => barcode);
    if (plan.whole && all.length !== plan.targets.length) return { kind: 'conflict' };
    const pairs: { target: PickupCloseTarget; barcode: ParcelBarcode; basis: PickupCloseTarget | null }[] = [];
    for (const target of plan.targets) {
        const found = all.filter((barcode) => pickupBarcodeKey(barcode?.code) === target.key), [barcode] = found;
        if (found.length !== 1 || !barcode) return { kind: 'conflict' };
        pairs.push({ target, barcode, basis: pickupCloseBasis(item, barcode) });
    }
    const selected = pairs.map(({ barcode }) => barcode);
    if (selected.some((barcode) => barcode.trashClaim !== undefined || barcode.trashClaimAt !== undefined)) return { kind: 'conflict', claimed: true };
    if (!plan.desiredClosed && selected.some(barcodeZtoSigned)) return { kind: 'conflict', signed: true };
    const changed = plan.targets.filter((target) => target.closed !== plan.desiredClosed);
    const marks = (plan.desiredClosed ? changed : plan.targets).map((target) => ({ key: target.key, phoneKey: getPickupPhoneKey(item), closed: plan.desiredClosed }));
    if (pairs.every(({ target, basis }) => pickupCloseBasisSame(basis, target))) return { kind: 'before', marks, selected };
    const proven = pickupTransitionProofKeys(entry, [item], []);
    if (changed.length && proven && pairs.every(({ target, barcode, basis }) => {
        if (target.closed === plan.desiredClosed) return pickupCloseBasisSame(basis, target);
        const proof = barcode.pickupTransition;
        return !!basis && basis.birth === target.birth && basis.restored === target.restored
            && basis.identity === target.identity && proof?.intent === entry.id && proof.changes === changed.length
            && proof.closed === plan.desiredClosed && proof.closedAt === (plan.desiredClosed ? pickupCloseTimestamp(plan) : 0);
    })) return { kind: 'applied', marks, selected };
    return { kind: 'conflict' };
}

export function pickupCloseAddsNothingAdmitted(entry: PickupJournalEntry): entry is PickupPlannedEntry & PickupAdmittedEntry {
    const allowed = entry.allowedAddKeys;
    return pickupClosePlanValid(entry) && entry.protocol !== 3 && entry.closePlan.desiredClosed === true && entry.transitionKnown !== true
        && Array.isArray(allowed)
        && !entry.closePlan.targets.some((target) => target.closed !== true && allowed.includes(target.key));
}

export function pickupClosePlanNeverLanded(entry: PickupJournalEntry, historyItems: readonly DeletedParcelRow[], trashItems: readonly DeletedParcelRow[]) {
    if (!pickupCloseAddsNothingAdmitted(entry)) return false;
    const records = [...historyItems, ...trashItems].flatMap((item) => barcodeEntriesOf(item?.barcodes).map(({ barcode }) => ({ item, barcode })));
    if (records.some(({ barcode }) => barcode?.pickupTransition?.intent === entry.id)) return false;
    const item = historyItems.find((candidate) => candidate?.id === entry.item);
    if (!item || item.scanDate !== entry.date || item.clearClaim || itemHasRestoreMarkers(item) || rowOperationActive(item)
        || pickupClosePlanState(entry, item).kind !== 'conflict') return false;
    return entry.closePlan.targets.some((target) => {
        if (target.closed === entry.closePlan.desiredClosed) return false;
        const matches = records.filter(({ barcode }) => pickupBarcodeKey(barcode?.code) === target.key), [match] = matches;
        if (matches.length !== 1 || match?.item !== item) return false;
        const barcode = match.barcode;
        return barcode.trashClaim === undefined && barcode.trashClaimAt === undefined && pickupCloseBasisSame(pickupCloseBasis(item, barcode), target);
    });
}

export function pickupTargetsAtRest(entry: Pick<PickupJournalEntry, 'date'>, targets: readonly PickupCloseTarget[], historyItems: readonly DeletedParcelRow[], trashItems: readonly DeletedParcelRow[]) {
    const found = new Map<string, PickupBarcodeHolder[]>(targets.map((target) => [target.key, []]));
    for (const item of [...historyItems, ...trashItems]) {
        for (const { barcode } of barcodeEntriesOf(item?.barcodes)) found.get(pickupBarcodeKey(barcode?.code))?.push({ item, barcode });
    }
    const resting = targets.map((target) => ({ target, copies: found.get(target.key) || [] }));
    const settled: (PickupBarcodeHolder & { target: PickupCloseTarget; mark: PickupMark | undefined })[] = [];
    return resting.every(({ target, copies }) => {
        const [copy] = copies;
        if (copies.length !== 1 || !copy) return false;
        const { item, barcode } = copy;
        const rests = pickupCloseBasis(item, barcode)?.birth === target.birth && item.scanDate === entry.date && !item.clearClaim && !itemHasRestoreMarkers(item)
            && !rowOperationActive(item) && barcode.trashClaim === undefined && barcode.trashClaimAt === undefined
            && (!trashItems.includes(item) || item.trashReason !== undefined && ['delete', 'remove', 'returned'].includes(item.trashReason) || item.trashReason === 'pickup' && barcode.isClosed === true);
        if (rests) settled.push({ target, item, barcode, mark: pickupCopyMarks(item, trashItems.includes(item)).find((mark) => mark.key === target.key) });
        return rests;
    }) ? settled : null;
}

export function pickupForeignCloseTargets(entry: PickupJournalEntry, historyItems: readonly DeletedParcelRow[], trashItems: readonly DeletedParcelRow[]) {
    if (!pickupClosePlanValid(entry) || !entry.closePlan.targets.some((target) => target.closed !== entry.closePlan.desiredClosed)) return null;
    const item = historyItems.find((item) => item?.id === entry.item);
    if (!item || item.scanDate !== entry.date || item.clearClaim || itemHasRestoreMarkers(item) || rowOperationActive(item)) return null;
    const plan = entry.closePlan;
    const records = [...historyItems, ...trashItems].flatMap((item) => barcodeEntriesOf(item?.barcodes).map(({ barcode }) => ({ item, barcode, key: pickupBarcodeKey(barcode?.code) })));
    const selected = records.filter((record) => entry.keys.includes(record.key));
    if (selected.length !== plan.targets.length || selected.some((record) => record.item !== item)
        || plan.whole && barcodeEntriesOf(item.barcodes).length !== plan.targets.length) return null;
    const groups = new Map<string, (PickupBarcodeHolder & { key: string })[]>();
    for (const record of records) {
        const id = record.barcode?.pickupTransition?.intent;
        if (id) {
            const group = groups.get(id);
            if (group) group.push(record);
            else groups.set(id, [record]);
        }
    }
    if (groups.has(entry.id)) return null;
    const checked = new Set<string>();
    const targets: (PickupMark & { required: boolean })[] = [];
    for (const target of plan.targets) {
        const matches = selected.filter((record) => record.key === target.key), [match] = matches;
        if (matches.length !== 1 || !match) return null;
        const barcode = match.barcode, basis = pickupCloseBasis(item, barcode);
        if (!basis || barcode.trashClaim !== undefined || barcode.trashClaimAt !== undefined
            || basis.closed !== plan.desiredClosed || !plan.desiredClosed && barcodeZtoSigned(barcode)) return null;
        const changed = target.closed !== plan.desiredClosed;
        if (changed && plan.desiredClosed && entry.allowedAddKeys?.includes(target.key)) return null;
        if (!changed) {
            if (!pickupCloseBasisSame(basis, target)) return null;
        } else {
            const proof = barcode.pickupTransition;
            if (!proof || pickupClosePriorReceipt(proof) === undefined || proof.intent === entry.id
                || target.prior !== null && proof.intent === JSON.parse(target.prior)[0]
                || proof.scope !== entry.scope || proof.scanDate !== entry.date || proof.itemId !== entry.item
                || proof.epoch !== entry.pickupResetEpoch || basis.birth !== target.birth || basis.restored !== target.restored || basis.identity !== target.identity) return null;
            if (!checked.has(proof.intent)) {
                const group = groups.get(proof.intent) || [];
                if (group.some(({ key }) => records.filter((record) => record.key === key).length !== 1)
                    || group.some(({ item, barcode }) => item.clearClaim || itemHasRestoreMarkers(item) || rowOperationActive(item) || barcode.trashClaim !== undefined
                        || barcode.trashClaimAt !== undefined || pickupClosePriorReceipt(barcode.pickupTransition) === undefined)) return null;
                const foreign = { ...entry, id: proof.intent, uid: proof.actorUid, keys: group.map((record) => record.key) };
                if (pickupTransitionProofKeys(foreign, [...new Set(group.map((record) => record.item))], []) === null) return null;
                checked.add(proof.intent);
            }
        }
        targets.push({ key: target.key, phoneKey: getPickupPhoneKey(item), closed: plan.desiredClosed, required: changed || !plan.desiredClosed });
    }
    return targets;
}

export function pickupCloseAcknowledgedKeys(entry: PickupJournalEntry, item: PickupRow): string[] | null {
    const state = pickupClosePlanState(entry, item), plan = entry.closePlan;
    if (state.kind === 'applied') return state.marks.filter((mark) => mark.closed).map((mark) => mark.key);
    if (state.kind === 'before' && plan?.targets.every((target) => target.closed === plan.desiredClosed)) return [];
    return null;
}
