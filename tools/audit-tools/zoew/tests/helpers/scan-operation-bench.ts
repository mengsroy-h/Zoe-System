import { webcrypto } from 'node:crypto';
import { vi } from 'vitest';
import { dataState, firebaseState, scanState, uiState, ztoState } from '../../../../../ZoeW/src/core/state';
import { liveShopScope } from '../../../../../ZoeW/src/core/shop-scope';
import { appLocalStore } from '../../../../../ZoeW/src/core/storage';
import { canonicalBarcodeRegistryKey } from '../../../../../ZoeW/src/domain/barcode-key';
import { scanRegistryOwner } from '../../../../../ZoeW/src/domain/scan-protocol';
import { resetScanQueue } from '../../../../../ZoeW/src/features/scan-queue';
import { clearZtoPickupStatusStore } from '../../../../../ZoeW/src/features/zto-status';
import { createScanEvidenceJournal } from '../../../../../ZoeW/src/services/scan-evidence';
import { scanPayloadHash, stagedScanRow } from '../../../../../ZoeW/src/services/scan-operation';
import { notePendingScan, pendingScanScope, preparePendingScan, type PendingScanHandle } from '../../../../../ZoeW/src/services/scan-pending';
import * as toast from '../../../../../ZoeW/src/ui/toast';
import { acceptFixtureSession } from './accepted-session';
import { createScanMemorySdk } from './scan-memory-sdk';

/**
 * Server ក្នុងអង្គចងចាំសម្រាប់ផ្លូវរក្សាទុកការស្កេន Firebase v2 ៖ តេស្តបញ្ជាចម្លើយរបស់ការអាន និងការសរសេរនីមួយៗ (បាត់ · បាត់ចម្លើយ · ត្រូវបដិសេធ · ឧបករណ៍ផ្សេងប្តូរ)។
 * ⚠️ វាមិនក្លែង rules ពិតទេ ៖ rules វាស់ដោយ checker emulator។
 */
export const H = 'zoew_scan_history_cod_dod', T = 'zoew_recently_deleted_cod_dod', D = 'zoew_daily_revenue_cod_dod', M = 'zoew_monthly_revenue_cod_dod', R = 'zoew_barcode_registry';
export const OPS = 'zoew_scan_operations', PENDING = 'zoew_scan_pending', CLAIMS = 'zoew_scan_row_claims', PICKUP = 'zoew_daily_pickup_cod_dod', COLLECTED = 'zoew_daily_collected_cod_dod';
export const BIRTH = Date.UTC(2026, 11, 24, 3), DAY = '2026-12-24', MONTH = '2026-12', CODE = 'BENCH0001', PHONE = '012345678', ROW = 'row_target';

/** `undefined` = Server ធម្មតា · `{ value }` = ឆ្លើយតម្លៃនេះ · throw = ដាច់ */
type ReadHook = (path: string, turn: number) => { value: any } | undefined | void | Promise<{ value: any } | undefined | void>;
/** `lost` = មិនដល់ Server · `silent` = Server ទទួល តែចម្លើយបាត់ · `ignored` = ឆ្លើយថាបាន តែមិនបានសរសេរ */
type WriteHook = (path: string, value: any, turn: number) => 'lost' | 'silent' | 'ignored' | undefined | void | Promise<'lost' | 'silent' | 'ignored' | undefined | void>;

export type Bench = ReturnType<typeof createBench>;

export function createBench(extra: Record<string, unknown> = {}) {
    const memory = createScanMemorySdk();
    const reads: string[] = [], writes: { kind: 'update' | 'tx'; path: string; value: any }[] = [], toasts: string[] = [];
    const updaters: Record<string, any> = {}, options: any[] = [];
    const hooks: { read?: ReadHook; update?: WriteHook; tx?: WriteHook } = {};
    const turns = new Map<string, number>();
    const turn = (key: string) => { const next = (turns.get(key) || 0) + 1; turns.set(key, next); return next; };
    const sdk = {
        ...memory.sdk,
        get: async (ref: any) => {
            reads.push(ref.path);
            const answer = await hooks.read?.(ref.path, turn('read ' + ref.path));
            if (answer) return { ref, key: ref.key, val: () => answer.value === undefined ? null : JSON.parse(JSON.stringify(answer.value)), exists: () => answer.value !== null && answer.value !== undefined };
            return memory.sdk.get(ref);
        },
        update: async (ref: any, patch: any) => {
            const verdict = await hooks.update?.(ref.path, patch, turn('update'));
            if (verdict !== 'lost' && verdict !== 'ignored') { writes.push({ kind: 'update', path: ref.path, value: patch }); await memory.sdk.update(ref, patch); }
            if (verdict === 'lost' || verdict === 'silent') throw new Error('disconnect');
        },
        runTransaction: async (ref: any, update: any, option?: any) => {
            updaters[ref.path] = update; options.push(option);
            const verdict = await hooks.tx?.(ref.path, update, turn('tx ' + ref.path));
            if (verdict === 'lost') throw new Error('disconnect');
            if (verdict === 'ignored') return { committed: true, snapshot: await memory.sdk.get(ref) };
            const result = await memory.sdk.runTransaction(ref, update);
            if (result.committed) writes.push({ kind: 'tx', path: ref.path, value: memory.get(ref.path) });
            if (verdict === 'silent') throw new Error('disconnect');
            return result;
        },
        ...extra
    };
    const journal = (version: 1 | 2 = 2) => createScanEvidenceJournal(appLocalStore, version);
    const evidence = (id: string): any => ([2, 1] as const).flatMap(version => journal(version).list(pendingScanScope())).find(row => row.id === id);
    const money = () => [memory.get(D + '/' + DAY), memory.get(M + '/' + MONTH)].map(bucket => [bucket?.codDollar ?? 0, bucket?.dodDollar ?? 0, bucket?.totalCount ?? 0]);
    const start = (change: { code?: string; mode?: string; phase?: any; proof?: any; epoch?: number; money?: [number, number] } = {}): PendingScanHandle => {
        const handle = preparePendingScan(change.code || CODE, ...(change.money || [5.5, 1.25] as const), BIRTH, change.mode || (change.proof ? 'zto-import' : 'direct'), 2, change.proof, change.epoch);
        if (change.phase !== null) notePendingScan(handle, change.phase || 'claim-pending');
        return handle;
    };
    const operation = (handle: PendingScanHandle, change: any = {}): any => ({
        v: 2, id: handle.record.id, actorUid: 'bench-owner', scope: liveShopScope(), code: handle.record.barcode, registryKey: canonicalBarcodeRegistryKey(handle.record.barcode), birth: BIRTH,
        scanDate: DAY, month: MONTH, cod: handle.record.cod, dod: handle.record.dod, count: 1, monthToken: 'op_m' + handle.record.id.slice(5), phase: 'admitted', ...change
    });
    const prepared = async (handle: PendingScanHandle, change: any = {}, closedAt = 0) => operation(handle, {
        phase: 'prepared', targetId: ROW, payloadHash: await scanPayloadHash(PHONE, 'A', closedAt), phone: PHONE, locker: 'A', closedAt, ...change
    });
    /** operation prepared ដែលបានដាក់ជួរ និងសញ្ញាខែរួច ៖ នៅសល់តែ finalize */
    const staged = async (handle: PendingScanHandle, closedAt = 0) => {
        const wanted = await prepared(handle, {}, closedAt), row = stagedScanRow(null, wanted, PHONE, 'A', closedAt);
        memory.put(OPS + '/' + wanted.id, wanted); memory.put(PENDING + '/' + wanted.id, 'bench-owner'); memory.put(H + '/' + ROW, row); memory.put(R + '/' + wanted.registryKey, scanRegistryOwner(wanted));
        memory.put(M + '/' + MONTH, { codDollar: 10, dodDollar: 4, totalCount: 2, op: wanted.monthToken, ops: { [wanted.monthToken]: 1 } });
        memory.put(D + '/' + DAY, { codDollar: 10, dodDollar: 4, totalCount: 2 });
        return { wanted, row };
    };
    const signIn = (uid = 'bench-owner', url = 'https://scan-bench.firebaseio.com') => {
        const options = { databaseURL: url };
        firebaseState.db = { name: 'bench', app: { options } } as any;
        firebaseState.auth = { currentUser: { uid }, app: { options } } as any;
        firebaseState.isInitializingFirebase = false; firebaseState.isDatabaseConnected = true;
        appLocalStore.setItem('zoew_firebase_config', JSON.stringify(options));
        firebaseState.firebaseConfig = options as any;
        firebaseState.authGeneration++;
        acceptFixtureSession();
    };
    const flush = async (rounds = 30) => { for (let index = 0; index < rounds; index++) await new Promise(resolve => setTimeout(resolve, 0)); };
    const count = (path: string | RegExp) => reads.filter(read => typeof path === 'string' ? read === path : path.test(read)).length;

    vi.stubGlobal('crypto', webcrypto);
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(BIRTH + 1000);
    appLocalStore.clear(); clearZtoPickupStatusStore(); resetScanQueue();
    dataState.scanHistory = []; dataState.deletedItems = []; uiState.isModalOpen = false; uiState.modalStack = []; uiState.toasts = []; scanState.pendingBarcode = '';
    ztoState.ztoListSyncInFlight = false;
    firebaseState.serverClockTrusted = true; firebaseState.serverTimeOffsetMs = 0; firebaseState.sessionExpiryCheck = 'live';
    firebaseState.fb = sdk as any;
    for (const [field, path] of [['dbRefHistory', H], ['dbRefDailyRevenue', D], ['dbRefMonthlyRevenue', M], ['dbRefDailyCollected', COLLECTED], ['dbRefDailyPickup', PICKUP]]) (firebaseState as any)[field] = { path };
    signIn();
    vi.spyOn(toast, 'showToast').mockImplementation((message: any) => { toasts.push(String(message)); return 0 as any; });
    return { memory, sdk, hooks, reads, writes, updaters, options, toasts, journal, evidence, money, start, operation, prepared, staged, signIn, flush, count };
}

export function closeBench() {
    firebaseState.authGeneration++;
    vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
    delete (navigator as any).locks; delete (window as any).ZoeErrors;
}
