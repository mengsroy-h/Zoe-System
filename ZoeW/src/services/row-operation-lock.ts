import { firebaseState } from '../core/state';
import { liveShopScope } from '../core/shop-scope';
import { barcodeEntriesOf } from '../domain/barcode';
import type { ParcelBarcode, ParcelRow, PriceOperationMarker, PriceOperationOutcome, PriceOperationPhase } from '../domain/parcel';
import type { BackendDatabase, BackendSdk, BackendUpdater } from './backend-types';
import type { RawPriceMarker } from '../domain/price-marker';
import { immutableKeys, textBound, priceOperationMarkerValid } from '../domain/price-marker';
import { parcelRowOf } from '../domain/parcel-row';
import { fieldsOf, must } from '../core/check';
import { roundMoney } from '../core/money';
type MaybeRow = ParcelRow | null | undefined;
type RowMarks = { scanPending?: unknown; pricePending?: unknown } | null | undefined;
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
const birthOf = (value: number | null | undefined) => value === undefined || value === null ? 0 : value;
const moneyOf = (value: number | null | undefined) => value === undefined || value === null ? 0 : value;
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

export function rowOperationActive(row: RowMarks) {
    if (!row || typeof row !== 'object') return false;
    if (row.scanPending !== undefined && row.scanPending !== null) return true;
    const marker = row.pricePending;
    return marker !== undefined && marker !== null && (!priceOperationMarkerValid(marker) || marker.phase !== 'settled');
}

function canonical(value: unknown): string {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    const fields = fieldsOf(value);
    return '{' + Object.keys(fields).filter((key) => fields[key] !== undefined && fields[key] !== null)
        .sort().map((key) => JSON.stringify(key) + ':' + canonical(fields[key])).join(',') + '}';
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
            .some((key) => fieldsOf(row)[key] !== undefined && fieldsOf(row)[key] !== null)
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
    const [entry] = entries;
    if (entries.length !== 1 || !entry) return null;
    const { barcode, index } = entry;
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
    if (!row || !sdk || !operationDb || !scope || !/^[a-zA-Z0-9_-]{1,128}$/.test(itemId || '') || !priceOperationMarkerValid(marker) || marker.phase === 'settled'
        || marker.actorUid !== firebaseState.auth?.currentUser?.uid || row.id !== undefined && row.id !== itemId) return null;
    const view = copy(row);
    delete view.pricePending;
    delete view.id;
    if ((view.barcodes as BarcodeSlots | undefined)?.[marker.slot]?.code !== marker.code) return null;
    const expected = marker.phase === 'history' ? slotPricedRow(view, marker.slot, marker.priorCod, marker.priorDod) : view;
    const { token, actorUid, code, slot, birth, rowBirth, scanDate, priorCod, priorDod, wantCod, wantDod } = marker;
    return { itemId, marker: { token, actorUid, code, slot, birth, rowBirth, scanDate, priorCod, priorDod, wantCod, wantDod, phase: 'admitted' }, expected, db: operationDb, sdk, auth: firebaseState.authGeneration, scope };
}

export function priceOperationCurrent(handle: PriceOperationHandle) {
    return !!handle && handle.db === firebaseState.db && handle.sdk === firebaseState.fb && handle.auth === firebaseState.authGeneration
        && handle.marker.actorUid === firebaseState.auth?.currentUser?.uid && handle.scope === liveShopScope();
}

function slotPricedRow(source: ParcelRow, slot: string, cod: number, dod: number) {
    const row = copy(source);
    const priced = must((row.barcodes as BarcodeSlots)[slot], 'priced barcode');
    priced.cod = cod;
    priced.dod = dod;
    const entries = barcodeEntriesOf(row.barcodes);
    row.cod = roundMoney(entries.reduce((total, { barcode }) => total + (parseFloat(barcode.cod) || 0), 0));
    row.dod = roundMoney(entries.reduce((total, { barcode }) => total + (parseFloat(barcode.dod) || 0), 0));
    row.price = roundMoney(row.cod + row.dod);
    return row;
}

export function pricedRow(handle: PriceOperationHandle) {
    return slotPricedRow(handle.expected, handle.marker.slot, handle.marker.wantCod, handle.marker.wantDod);
}

function priceMarkerOwned(row: MaybeRow, handle: PriceOperationHandle, phase: PriceOperationPhase, outcome?: PriceOperationOutcome) {
    const marker = row?.pricePending;
    return priceOperationCurrent(handle) && priceOperationMarkerValid(marker) && marker.phase === phase
        && marker.outcome === outcome && immutableKeys.every((key) => marker[key] === handle.marker[key])
        && !!row && (row.id === undefined || row.id === handle.itemId);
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
    const [match] = matches;
    if (matches.length !== 1 || !match || String(match.index) !== handle.marker.slot) return false;
    const barcode = match.barcode;
    const expected = (handle.expected.barcodes as BarcodeSlots)[handle.marker.slot];
    return !!expected && barcode.createdAt === handle.marker.birth && moneyOf(barcode.cod) === handle.marker.priorCod && moneyOf(barcode.dod) === handle.marker.priorDod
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
        const current = parcelRowOf(row);
        if (!current || !priceOperationCurrent(handle) || rowBlocked(current) || !priceAdmissionBasis(current, handle)) return;
        return { ...current, pricePending: { ...handle.marker } };
    };
    update.txOutcomeWitness = (row) => priceAdmissionOwned(parcelRowOf(row), handle) ? 'applied' : null;
    const result = await handle.sdk.runTransaction(handle.sdk.ref(handle.db, 'zoew_scan_history_cod_dod/' + handle.itemId), update, { applyLocally: false });
    const row = parcelRowOf(result?.snapshot?.val());
    if (!row || !result?.committed || !priceAdmissionOwned(row, handle)) return null;
    handle.expected = copy(row);
    return row;
}

export async function movePriceOperation(handle: PriceOperationHandle, from: PriceOperationPhase, to: PriceOperationPhase, outcome?: PriceOperationOutcome) {
    if (!priceOperationCurrent(handle) || !((from === 'admitted' && ['history', 'cancelling'].includes(to) && outcome === undefined)
        || (from === 'history' && to === 'settled' && outcome === 'committed')
        || (from === 'cancelling' && to === 'settled' && outcome === 'compensated'))) return null;
    const update: BackendUpdater = (row) => {
        const current = parcelRowOf(row);
        if (!current || !priceOperationOwned(current, handle, from)) return;
        const next = { ...current };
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
    update.txOutcomeWitness = (row) => (to === 'settled' ? priceMarkerOwned(parcelRowOf(row), handle, to, outcome) : priceOperationOwned(parcelRowOf(row), handle, to, outcome)) ? 'applied' : null;
    const result = await handle.sdk.runTransaction(handle.sdk.ref(handle.db, 'zoew_scan_history_cod_dod/' + handle.itemId), update, { applyLocally: false });
    const row = parcelRowOf(result?.snapshot?.val());
    return result?.committed && priceOperationOwned(row, handle, to, outcome) ? row : null;
}
