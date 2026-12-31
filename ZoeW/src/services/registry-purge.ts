import { dataState, firebaseState } from '../core/state';
import { DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_HISTORY } from '../core/text';
import { liveShopScope } from '../core/shop-scope';
import { getFormattedDate } from '../core/timezone';
import { canonicalBarcodeRegistryKey } from '../domain/barcode-key';
import { barcodeEntriesOf } from '../domain/barcode';
import { ledgerDedOf, ledgerMonthTrimmed } from '../domain/ledger';
import { REGISTRY_RELEASES_ROOT, registryPurgeReceiptMatches, slotRegistryPurgeIntent, type RegistryPurgeReceipt } from '../domain/registry-purge-proof';
import { TRASH_CONSUMPTIONS_ROOT, purgeCertificateOf, trashConsumptionOf, trashConsumptionValid, trashGenerationOf, trashSourceUnconsumed } from '../domain/trash-generation';
import { SCAN_OPERATIONS_ROOT, scanOperationValid, scanRegistryOwned } from '../domain/scan-protocol';
import { anyDbListenerViewIsStale } from './listener-health';
import { dbOp } from './network';
import { rowOperationActive } from './row-operation-lock';
import { TX_ROOT_READ_TIMEOUT_MS, txReadServerValue, txRestUrl } from './tx-outcome';
import type { DeletedParcelRow, ParcelBarcode } from '../domain/parcel';
import type { ScanOperation } from '../domain/scan-protocol';
import type { BackendDatabase, BackendSdk } from './backend-types';
import { quietFailure } from '../core/quiet';
import { must } from '../core/check';

type PurgeSource = DeletedParcelRow | null | undefined;
type PurgeEntry = { slot: string; code: string; registryKey: string; birth: number; scanIntent: string | null };
type PurgeBasis = { generation: number; deletedAt: number; rowBirth: number; rowCount: number; scanDate: string | null; entries: PurgeEntry[] };
type PurgeRead = <T = unknown>(path: string, root?: boolean) => Promise<T | null | undefined>;
type PurgeMember = { id: string; registryKey: string };
type PurgeRows = Record<string, DeletedParcelRow | null>;
type PurgeRoots = [PurgeRows | null | undefined, PurgeRows | null | undefined];

const HISTORY_ROOT = 'zoew_scan_history_cod_dod';
const TRASH_ROOT = 'zoew_recently_deleted_cod_dod';
const HOLDER_LOOKUP_MAX = 20;

const integer = (value: unknown, minimum = 0): value is number => Number.isSafeInteger(value) && value >= minimum && value <= 9007199254740990;
const legacyNumber = (value: number | null | undefined) => value === undefined || value === null ? 0 : value;
const text = (value: unknown, maximum: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= maximum;

function sourceBasis(source: PurgeSource): PurgeBasis | null {
    if (!source || typeof source !== 'object' || Array.isArray(source) || !integer(source.deletedAt, 1)
        || !integer(legacyNumber(source.createdAt)) || !integer(legacyNumber(source.count))
        || !source.barcodes || typeof source.barcodes !== 'object') return null;
    const generation = trashGenerationOf(source);
    if (generation === null) return null;
    const entries: PurgeEntry[] = [], keys = new Set(), intents = new Set();
    for (const slot of Object.keys(source.barcodes).sort((a, b) => Number(a) - Number(b))) {
        if (!/^(0|[1-9][0-9]{0,8})$/.test(slot)) return null;
        const barcode = (source.barcodes as unknown as Record<string, ParcelBarcode | null>)[slot];
        if (barcode === null || barcode === undefined) continue;
        if (!barcode || typeof barcode !== 'object' || Array.isArray(barcode) || !text(barcode.code, 256)) return null;
        const registryKey = canonicalBarcodeRegistryKey(barcode.code);
        const scan = Object.prototype.hasOwnProperty.call(barcode, 'scanIntent');
        const birth = legacyNumber(barcode.createdAt);
        if (!text(registryKey, 768) || keys.has(registryKey) || !integer(birth, scan ? 1 : 0)
            || scan && (typeof barcode.scanIntent !== 'string' || !/^scan_[a-f0-9]{32}$/.test(barcode.scanIntent) || intents.has(barcode.scanIntent))) return null;
        keys.add(registryKey);
        if (scan) intents.add(barcode.scanIntent);
        entries.push({ slot, code: barcode.code, registryKey, birth, scanIntent: scan ? must(barcode.scanIntent, 'scan intent') : null });
    }
    if (!entries.length || source.count !== entries.length) return null;
    return { generation, deletedAt: source.deletedAt, rowBirth: legacyNumber(source.createdAt), rowCount: legacyNumber(source.count), scanDate: source.scanDate ?? null, entries };
}

function sourceIdentity(basis: PurgeBasis | null) {
    return basis && JSON.stringify({ ...basis, entries: basis.entries.map(({ slot: _slot, ...entry }) => entry).sort((left, right) => left.registryKey.localeCompare(right.registryKey)) });
}

function sourceHeld(source: PurgeSource) {
    return rowOperationActive(source) || (['restoreClaim', 'restoreClaimId', 'restoreClaimToken', 'restoreAddedCodes', 'clearClaim'] as const).some(key => source?.[key] !== undefined && source[key] !== null)
        || barcodeEntriesOf(source?.barcodes).some(({ barcode }) => (['trashClaim', 'trashClaimAt'] as const).some(key => barcode?.[key] !== undefined && barcode[key] !== null));
}

async function deductionSettled(source: DeletedParcelRow, sourceId: string, read: PurgeRead) {
    if (source.trashReason !== 'returned' && source.trashReason !== 'remove'
        || barcodeEntriesOf(source.barcodes).every(({ barcode }) => barcode?.isDeducted === true)) return true;
    const day = source.scanDate || getFormattedDate(source.deletedAt as number);
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
    const month = day.slice(0, 7);
    const [dayRecord, monthRecord] = await Promise.all([read<Parameters<typeof ledgerDedOf>[0]>('zoew_daily_revenue_cod_dod/' + day), read<Parameters<typeof ledgerDedOf>[0]>('zoew_monthly_revenue_cod_dod/' + month)]);
    const landed = (record: Parameters<typeof ledgerDedOf>[0]) => { const entry = ledgerDedOf(record, sourceId); return !!entry && entry.at === source.deletedAt && !entry.back; };
    if (!landed(dayRecord)) return false;
    return landed(monthRecord) || monthRecord === null && ledgerMonthTrimmed(await read('zoew_monthly_revenue_cod_dod'), month);
}

async function rowsHoldingBarcodes(sdk: BackendSdk, db: BackendDatabase, codes: string[], read: PurgeRead): Promise<PurgeRoots> {
    const whole = () => Promise.all([read<PurgeRows>(HISTORY_ROOT, true), read<PurgeRows>(TRASH_ROOT, true)]);
    if (typeof sdk.findBarcodeHolders === 'function') {
        if (codes.length > HOLDER_LOOKUP_MAX) return whole();
        const find = sdk.findBarcodeHolders.bind(sdk);
        const found = await Promise.all(codes.map(code => dbOp(find(db, code))));
        const history: PurgeRows = {}, trash: PurgeRows = {};
        if (found.every(pair => Array.isArray(pair) && pair.length === 2)) {
            for (const pair of found) { Object.assign(history, pair?.[0]); Object.assign(trash, pair?.[1]); }
            return [history, trash];
        }
    } else if (!anyDbListenerViewIsStale([DB_LISTENER_KEY_HISTORY, DB_LISTENER_KEY_DELETED])) {
        const live = async (path: string) => (await dbOp(sdk.get(sdk.ref<PurgeRows>(db, path)))).val();
        return Promise.all([live(HISTORY_ROOT), live(TRASH_ROOT)]);
    }
    return whole();
}

export async function purgeTrashWithRegistry(source: PurgeSource, isCurrent = () => true): Promise<boolean | null> {
    const owner = { db: firebaseState.db, sdk: firebaseState.fb, generation: firebaseState.authGeneration,
        uid: firebaseState.auth?.currentUser?.uid, scope: liveShopScope() };
    const current = () => isCurrent() && owner.db === firebaseState.db && owner.sdk === firebaseState.fb && owner.generation === firebaseState.authGeneration
        && owner.uid === firebaseState.auth?.currentUser?.uid && owner.scope === liveShopScope();
    if (!current() || !owner.db || !owner.sdk || !text(owner.uid, 2048) || !text(owner.scope, 2048) || !text(source?.id, 128) || !/^[a-zA-Z0-9_-]+$/.test(source.id)) return false;
    const sourceId = source.id;
    const read = async <T = unknown>(path: string, root = false): Promise<T | null | undefined> => {
        if (!current()) throw new Error('REGISTRY_PURGE_SESSION');
        const ref = must(owner.sdk, 'sdk').ref(owner.db as BackendDatabase, path), url = txRestUrl(ref);
        const value = url ? await txReadServerValue(url, root ? TX_ROOT_READ_TIMEOUT_MS : undefined) : (await dbOp((owner.sdk as BackendSdk).get(ref))).val();
        if (!current()) throw new Error('REGISTRY_PURGE_SESSION');
        return value as T | null | undefined;
    };
    try {
        const original = sourceBasis(source);
        if (!original) return false;
        const captured = sourceBasis(JSON.parse(JSON.stringify(source)));
        if (!captured || sourceIdentity(captured) !== sourceIdentity(original)) return false;
        const purgedElsewhere = async (expected: PurgeBasis) => {
            const [left, consumed] = await Promise.all([read(TRASH_ROOT + '/' + sourceId), read(TRASH_CONSUMPTIONS_ROOT + '/' + sourceId)]);
            if (!current() || left !== null && left !== undefined || !trashConsumptionValid(consumed) || consumed.kind !== 'purge'
                || consumed.sourceId !== sourceId || consumed.scope !== owner.scope || consumed.generation !== expected.generation
                || consumed.deletedAt !== expected.deletedAt || consumed.rowBirth !== expected.rowBirth) return false;
            const members: Record<string, PurgeMember> | null | undefined = Array.isArray(consumed.members)
                ? Object.fromEntries(consumed.members.map((member, index) => [String(index), member]).filter(([, member]) => member !== null && member !== undefined))
                : consumed.members;
            if (!members || Object.keys(members).length !== expected.entries.length) return false;
            const found = await Promise.all(expected.entries.map(entry => {
                const member = members[entry.slot];
                return member ? read<RegistryPurgeReceipt>(REGISTRY_RELEASES_ROOT + '/' + member.id) : null;
            }));
            return current() && expected.entries.every((entry, index) => {
                const member = members[entry.slot], receipt = found[index];
                return !!member && !!receipt && receipt.id === member.id && (!entry.scanIntent || member.id === entry.scanIntent)
                    && receipt.v === 2 && receipt.generation === expected.generation && receipt.kind === (entry.scanIntent ? 'scan' : 'legacy')
                    && receipt.scope === owner.scope && receipt.code === entry.code && receipt.registryKey === entry.registryKey
                    && receipt.birth === entry.birth && receipt.trashId === sourceId && receipt.slot === entry.slot
                    && receipt.deletedAt === expected.deletedAt && receipt.rowBirth === expected.rowBirth && receipt.rowCount === expected.rowCount;
            });
        };
        const authoritative = await read<DeletedParcelRow>(TRASH_ROOT + '/' + sourceId);
        if (current() && (authoritative === null || authoritative === undefined)) return await purgedElsewhere(captured);
        const basis = sourceBasis(authoritative);
        if (!current() || sourceHeld(authoritative) || !basis || sourceIdentity(basis) !== sourceIdentity(captured)) return false;
        const consumed = await read<{ scope?: unknown }>(TRASH_CONSUMPTIONS_ROOT + '/' + sourceId);
        const currentSource = { ...authoritative, id: sourceId };
        if (!current() || consumed !== null && consumed?.scope !== owner.scope || !trashSourceUnconsumed(currentSource, consumed)) return false;
        if (!await deductionSettled(currentSource, sourceId, read)) return current() ? null : false;
        const consumption = trashConsumptionOf(currentSource, 'purge', { uid: owner.uid, scope: owner.scope });
        if (!consumption) return false;
        const receipts: RegistryPurgeReceipt[] = [];
        const operations = new Map<string, ScanOperation>();
        for (const entry of basis.entries) {
            let actorUid = owner.uid;
            if (entry.scanIntent) {
                const operation = await read(SCAN_OPERATIONS_ROOT + '/' + entry.scanIntent);
                if (!current() || !scanOperationValid(operation) || operation.phase !== 'committed' || operation.id !== entry.scanIntent || operation.scope !== owner.scope
                    || operation.code !== entry.code || operation.registryKey !== entry.registryKey || operation.birth !== entry.birth) return false;
                actorUid = operation.actorUid; operations.set(entry.scanIntent, operation);
            }
            receipts.push({ v: 2, generation: basis.generation, id: entry.scanIntent || 'release_' + crypto.randomUUID().replace(/-/g, ''), kind: entry.scanIntent ? 'scan' : 'legacy',
                actorUid, releasedBy: owner.uid, scope: owner.scope, code: entry.code, registryKey: entry.registryKey, birth: entry.birth,
                trashId: sourceId, slot: entry.slot, deletedAt: basis.deletedAt, rowBirth: basis.rowBirth, rowCount: basis.rowCount });
        }
        const certificate = purgeCertificateOf(receipts);
        const fields = Object.keys(authoritative as DeletedParcelRow).filter(key => key !== 'barcodes');
        if (!certificate || !fields.length || fields.some(key => !text(key, 768) || /[.#$\[\]\/]/.test(key))) return false;
        const updates: Record<string, unknown> = {};
        for (const receipt of receipts) {
            updates[TRASH_ROOT + '/' + sourceId + '/barcodes/' + receipt.slot] = null;
            updates['zoew_barcode_registry/' + receipt.registryKey] = null;
            updates[REGISTRY_RELEASES_ROOT + '/' + receipt.id] = receipt;
        }
        for (const field of fields) updates[TRASH_ROOT + '/' + sourceId + '/' + field] = null;
        updates[TRASH_CONSUMPTIONS_ROOT + '/' + sourceId] = { ...consumption, ...certificate };
        if (!slotRegistryPurgeIntent(Object.entries(updates).map(([path, value]) => ({ k: 'set', p: path.split('/'), v: value })))) return false;
        const receiptState = async () => {
            const actual = await Promise.all(receipts.map(receipt => read(REGISTRY_RELEASES_ROOT + '/' + receipt.id)));
            return actual.every((value, index) => registryPurgeReceiptMatches(receipts[index], value)) ? 'done'
                : actual.every(value => value === null || value === undefined) ? 'empty' : 'hold';
        };
        const prior = await receiptState();
        if (!current()) return false;
        if (prior !== 'empty') return prior === 'done';
        const owners = await Promise.all(basis.entries.map(entry => read('zoew_barcode_registry/' + entry.registryKey)));
        if (!current() || basis.entries.some((entry, index) => {
            const value = owners[index];
            return entry.scanIntent ? !scanRegistryOwned(value, operations.get(entry.scanIntent) as ScanOperation) : value !== true && value !== null && value !== undefined;
        })) return false;
        const [[history, trash], latest] = await Promise.all([rowsHoldingBarcodes(owner.sdk, owner.db, basis.entries.map(entry => entry.code), read), read<DeletedParcelRow>(TRASH_ROOT + '/' + sourceId)]);
        const wanted = new Set(basis.entries.map(entry => entry.registryKey));
        const looked = new Set(basis.entries.map(entry => entry.code));
        const holds = (item: { barcodes?: unknown } | null | undefined, known?: Set<unknown>) => barcodeEntriesOf(item?.barcodes).some(({ barcode }) => !known?.has(barcode?.code) && wanted.has(canonicalBarcodeRegistryKey(barcode?.code)));
        const otherHolder = (rows: PurgeRows | null | undefined, inTrash: boolean) => {
            if (rows !== null && rows !== undefined && typeof rows !== 'object') return true;
            return Object.entries(rows || {}).some(([id, item]) => !(inTrash && id === sourceId) && holds(item));
        };
        if (otherHolder(history, false) || otherHolder(trash, true) || [...dataState.scanHistory, ...dataState.deletedItems].some(item => item?.id !== sourceId && holds(item, looked)) || !current() || sourceHeld(latest)
            || JSON.stringify(sourceBasis(latest)) !== JSON.stringify(basis)
            || Object.keys(latest as DeletedParcelRow).filter(key => key !== 'barcodes').sort().join('/') !== fields.slice().sort().join('/')) return false;
        try { await dbOp(owner.sdk.update(owner.sdk.ref(owner.db), updates)); } catch (error) { quietFailure('registry-purge', error); }
        if (!current()) return false;
        const settled = await receiptState();
        if (!current()) return false;
        return settled === 'done' || await purgedElsewhere(basis);
    } catch (error) { return false; }
}
