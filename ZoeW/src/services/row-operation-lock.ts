import { firebaseState } from '../core/state';
import { liveShopScope } from '../core/shop-scope';
import { barcodeEntriesOf } from '../domain/barcode';
import type { ParcelBarcode, ParcelRow, PriceOperationMarker, PriceOperationOutcome, PriceOperationPhase } from '../domain/parcel';
import type { BackendDatabase, BackendSdk, BackendUpdater } from './backend-types';
type RawPriceMarker = { [Field in keyof PriceOperationMarker]?: unknown } | null | undefined;
type MaybeRow = ParcelRow | null | undefined;
type RowMarks = { scanPending?: unknown; pricePending?: unknown } | null | undefined;
type RowFields = Record<string, unknown>;
type BarcodeSlots = ParcelBarcode[] & Record<string, ParcelBarcode>;
export type { PriceOperationPhase, PriceOperationOutcome, PriceOperationMarker } from '../domain/parcel';

export type PriceOperationHandle = {
    itemId: string;
    marker: PriceOperationMarker;
    expected: ParcelRow;
    db: BackendDatabase;
    sdk: BackendSdk;
    auth: number;
    scope: string;
};

export const PRICE_PROTOCOL_V2_TAG = 'c0de5eed00000002';
const immutableKeys: Array<keyof PriceOperationMarker> = ['token', 'actorUid', 'code', 'slot', 'birth', 'rowBirth', 'scanDate', 'priorCod', 'priorDod', 'wantCod', 'wantDod'];
const textBound = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;
const birthValid = (value: unknown): value is number => Number.isSafeInteger(value) && value >= 0 && value <= 9007199254740990;
const priceValid = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 90071992547409 && Math.round(value * 100) / 100 === value;
const birthOf = (value: number | null | undefined) => value === undefined || value === null ? 0 : value;
const moneyOf = (value: number | null | undefined) => value === undefined || value === null ? 0 : value;
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

export function priceOperationMarkerValid(marker: RawPriceMarker): marker is PriceOperationMarker {
    if (!marker || typeof marker !== 'object' || Array.isArray(marker)) return false;
    if (!/^price_[a-f0-9]{32}$/.test(marker.token as string) || !textBound(marker.actorUid, 2048) || !textBound(marker.code, 2048)
        || typeof marker.slot !== 'string' || !/^(0|[1-9][0-9]{0,8})$/.test(marker.slot)
        || !birthValid(marker.birth) || !birthValid(marker.rowBirth) || !/^\d{4}-\d{2}-\d{2}$/.test(marker.scanDate as string)
        || !(['priorCod', 'priorDod', 'wantCod', 'wantDod'] as const).every((key) => priceValid(marker[key]))
        || !['admitted', 'history', 'cancelling', 'settled'].includes(marker.phase as string)
        || Object.keys(marker).some((key) => !([...immutableKeys, 'phase', 'outcome'] as string[]).includes(key))) return false;
    return marker.phase === 'settled' ? ['committed', 'compensated'].includes(marker.outcome as string) : marker.outcome === undefined;
}

export function rowOperationActive(row: RowMarks) {
    if (!row || typeof row !== 'object') return false;
    if (row.scanPending !== undefined && row.scanPending !== null) return true;
    return row.pricePending !== undefined && row.pricePending !== null
        && (!priceOperationMarkerValid(row.pricePending as RawPriceMarker) || (row.pricePending as PriceOperationMarker).phase !== 'settled');
}

function canonical(value: unknown): string {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    return '{' + Object.keys(value).filter((key) => (value as RowFields)[key] !== undefined && (value as RowFields)[key] !== null)
        .sort().map((key) => JSON.stringify(key) + ':' + canonical((value as RowFields)[key])).join(',') + '}';
}

function rowIdentity(row: MaybeRow) {
    const value = { ...row };
    delete value.id;
    delete value.pricePending;
    return canonical(value);
}

function rowBlocked(row: MaybeRow) {
    return !row || rowOperationActive(row)
        || ['clearClaim', 'restoreClaim', 'restoreClaimId', 'restoreClaimToken', 'restoreAddedCodes', 'trashClaim', 'trashClaimAt']
            .some((key) => (row as RowFields)[key] !== undefined && (row as RowFields)[key] !== null)
        || barcodeEntriesOf(row.barcodes).some(({ barcode }) => barcode && (['trashClaim', 'trashClaimAt'] as const).some((key) => barcode[key] !== undefined && barcode[key] !== null));
}

export function capturePriceOperation(item: ParcelRow, code: string | null | undefined, wantCod: number, wantDod: number): PriceOperationHandle | null {
    const sdk = firebaseState.fb;
    const operationDb = firebaseState.db;
    const scope = liveShopScope();
    const actorUid = firebaseState.auth?.currentUser?.uid;
    if (!sdk || !operationDb || !scope || !textBound(actorUid, 2048) || !textBound(code, 2048)
        || !/^[a-zA-Z0-9_-]{1,128}$/.test(item?.id || '') || rowBlocked(item)) return null;
    const entries = barcodeEntriesOf(item.barcodes).filter(({ barcode }) => barcode?.code === code);
    if (entries.length !== 1) return null;
    const { barcode, index } = entries[0];
    const bytes = new Uint8Array(8);
    try { crypto.getRandomValues(bytes); } catch (e) { return null; }
    const marker: PriceOperationMarker = {
        token: 'price_' + PRICE_PROTOCOL_V2_TAG + Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(''),
        actorUid, code, slot: String(index), birth: birthOf(barcode.createdAt), rowBirth: birthOf(item.createdAt),
        scanDate: item.scanDate as string, priorCod: moneyOf(barcode.cod), priorDod: moneyOf(barcode.dod), wantCod, wantDod, phase: 'admitted'
    };
    if (!priceOperationMarkerValid(marker)) return null;
    return { itemId: item.id as string, marker, expected: copy(item), db: operationDb, sdk, auth: firebaseState.authGeneration, scope };
}

export function priceOperationProtocol(marker: RawPriceMarker) {
    return priceOperationMarkerValid(marker) && marker.token.slice(6, 6 + PRICE_PROTOCOL_V2_TAG.length) === PRICE_PROTOCOL_V2_TAG ? 'v2' : 'legacy';
}

export function priceValueUnproven(row: MaybeRow) {
    const marker = row?.pricePending;
    return marker !== undefined && marker !== null
        && (!priceOperationMarkerValid(marker) || marker.phase !== 'settled' && priceOperationProtocol(marker) !== 'v2');
}

export function priceOperationFromRow(itemId: string, row: MaybeRow): PriceOperationHandle | null {
    const marker = row?.pricePending;
    const sdk = firebaseState.fb;
    const operationDb = firebaseState.db;
    const scope = liveShopScope();
    if (!sdk || !operationDb || !scope || !/^[a-zA-Z0-9_-]{1,128}$/.test(itemId || '') || !priceOperationMarkerValid(marker) || marker.phase === 'settled'
        || marker.actorUid !== firebaseState.auth?.currentUser?.uid || (row as ParcelRow).id !== undefined && (row as ParcelRow).id !== itemId) return null;
    const view = copy(row as ParcelRow);
    delete view.pricePending;
    delete view.id;
    if ((view.barcodes as BarcodeSlots | undefined)?.[marker.slot]?.code !== marker.code) return null;
    const expected = marker.phase === 'history' ? slotPricedRow(view, marker.slot, marker.priorCod, marker.priorDod) : view;
    const immutable: RowFields = {};
    for (const key of immutableKeys) immutable[key] = marker[key];
    return { itemId, marker: { ...immutable, phase: 'admitted' } as RowFields & PriceOperationMarker, expected, db: operationDb, sdk, auth: firebaseState.authGeneration, scope };
}

export function priceOperationCurrent(handle: PriceOperationHandle) {
    return !!handle && handle.db === firebaseState.db && handle.sdk === firebaseState.fb && handle.auth === firebaseState.authGeneration
        && handle.marker.actorUid === firebaseState.auth?.currentUser?.uid && handle.scope === liveShopScope();
}

function slotPricedRow(source: ParcelRow, slot: string, cod: number, dod: number) {
    const row = copy(source);
    (row.barcodes as BarcodeSlots)[slot].cod = cod;
    (row.barcodes as BarcodeSlots)[slot].dod = dod;
    const entries = barcodeEntriesOf(row.barcodes);
    row.cod = Math.round(entries.reduce((total, { barcode }) => total + (parseFloat(barcode.cod) || 0), 0) * 100) / 100;
    row.dod = Math.round(entries.reduce((total, { barcode }) => total + (parseFloat(barcode.dod) || 0), 0) * 100) / 100;
    row.price = Math.round((row.cod + row.dod) * 100) / 100;
    return row;
}

export function pricedRow(handle: PriceOperationHandle) {
    return slotPricedRow(handle.expected, handle.marker.slot, handle.marker.wantCod, handle.marker.wantDod);
}

function priceMarkerOwned(row: MaybeRow, handle: PriceOperationHandle, phase: PriceOperationPhase, outcome?: PriceOperationOutcome) {
    const marker = row?.pricePending;
    return priceOperationCurrent(handle) && priceOperationMarkerValid(marker) && marker.phase === phase
        && marker.outcome === outcome && immutableKeys.every((key) => marker[key] === handle.marker[key])
        && ((row as ParcelRow).id === undefined || (row as ParcelRow).id === handle.itemId);
}

export function priceOperationOwned(row: MaybeRow, handle: PriceOperationHandle, phase: PriceOperationPhase, outcome?: PriceOperationOutcome) {
    if (!priceMarkerOwned(row, handle, phase, outcome)) return false;
    const expected = phase === 'history' || phase === 'settled' && outcome === 'committed' ? pricedRow(handle) : handle.expected;
    return rowIdentity(row) === rowIdentity(expected);
}

function priceAdmissionBasis(row: MaybeRow, handle: PriceOperationHandle) {
    if (!row || row.id !== undefined && row.id !== handle.itemId) return false;
    if (!handle.marker.birth || !handle.marker.rowBirth) return rowIdentity(row) === rowIdentity(handle.expected);
    if (row.createdAt !== handle.marker.rowBirth || row.scanDate !== handle.marker.scanDate
        || (['time', 'restoredAt'] as const).some((key) => (row[key] ?? null) !== (handle.expected[key] ?? null))) return false;
    const matches = barcodeEntriesOf(row.barcodes).filter(({ barcode }) => barcode?.code === handle.marker.code);
    if (matches.length !== 1 || String(matches[0].index) !== handle.marker.slot) return false;
    const barcode = matches[0].barcode;
    const expected = (handle.expected.barcodes as BarcodeSlots)[handle.marker.slot];
    return barcode.createdAt === handle.marker.birth && moneyOf(barcode.cod) === handle.marker.priorCod && moneyOf(barcode.dod) === handle.marker.priorDod
        && (['time', 'restoredAt', 'isClosed', 'closedAt', 'isDeducted', 'isFromDeletion'] as const)
            .every((key) => (barcode[key] ?? null) === (expected[key] ?? null));
}

function priceAdmissionOwned(row: MaybeRow, handle: PriceOperationHandle) {
    const marker = row?.pricePending;
    return priceOperationCurrent(handle) && priceOperationMarkerValid(marker) && marker.phase === 'admitted'
        && immutableKeys.every((key) => marker[key] === handle.marker[key])
        && !rowBlocked({ ...row, pricePending: undefined }) && priceAdmissionBasis(row, handle);
}

export async function admitPriceOperation(handle: PriceOperationHandle) {
    if (!priceOperationCurrent(handle)) return null;
    const update: BackendUpdater = (row) => {
        if (!priceOperationCurrent(handle) || rowBlocked(row as MaybeRow) || !priceAdmissionBasis(row as MaybeRow, handle)) return;
        return { ...(row as ParcelRow), pricePending: { ...handle.marker } };
    };
    update.txOutcomeWitness = (row) => priceAdmissionOwned(row as MaybeRow, handle) ? 'applied' : null;
    const result = await handle.sdk.runTransaction(handle.sdk.ref(handle.db, 'zoew_scan_history_cod_dod/' + handle.itemId), update, { applyLocally: false });
    const row = result?.snapshot?.val() as ParcelRow | null;
    if (!result?.committed || !priceAdmissionOwned(row, handle)) return null;
    handle.expected = copy(row as ParcelRow);
    return row;
}

export async function movePriceOperation(handle: PriceOperationHandle, from: PriceOperationPhase, to: PriceOperationPhase, outcome?: PriceOperationOutcome) {
    if (!priceOperationCurrent(handle) || !((from === 'admitted' && ['history', 'cancelling'].includes(to) && outcome === undefined)
        || (from === 'history' && to === 'settled' && outcome === 'committed')
        || (from === 'cancelling' && to === 'settled' && outcome === 'compensated'))) return null;
    const update: BackendUpdater = (row) => {
        if (!priceOperationOwned(row as MaybeRow, handle, from)) return;
        const next = { ...(row as ParcelRow) };
        if (to === 'history') {
            const priced = pricedRow(handle);
            next.barcodes = priced.barcodes;
            next.cod = priced.cod;
            next.dod = priced.dod;
            next.price = priced.price;
        }
        next.pricePending = { ...handle.marker, phase: to, ...(outcome ? { outcome } : {}) };
        return next;
    };
    update.txOutcomeWitness = (row) => (to === 'settled' ? priceMarkerOwned(row as MaybeRow, handle, to, outcome) : priceOperationOwned(row as MaybeRow, handle, to, outcome)) ? 'applied' : null;
    const result = await handle.sdk.runTransaction(handle.sdk.ref(handle.db, 'zoew_scan_history_cod_dod/' + handle.itemId), update, { applyLocally: false });
    const row = result?.snapshot?.val() as ParcelRow | null;
    return result?.committed && priceOperationOwned(row, handle, to, outcome) ? row : null;
}
