// Supabase saves a scan through one server call (`zoe_scan_commit_v2`). The server can refuse before writing anything:
// `busy` (the customer's row holds a price edit, a scan, a clear/restore/trash claim · target id taken), `held` (month not kept ·
// bucket invalid or over its cap), `failed` (the item's sub-transaction rolled back) and `duplicate_in_batch`. A readable `ok:true`
// reply means the batch committed, so these answers prove the scan never started. The client marked the local scan evidence `hold`;
// recovery then reads `zoew_scan_operations/<id>`, which the refusal never wrote, finds nothing and holds it again ➜ a permanent
// «unfinished scan» that only the PIN owner exit can clear (Firebase cancels the same scan cleanly). Answers that name an operation
// the server holds (`in_progress` · `conflict` · `cancelled`) and unreadable replies still keep the evidence for recovery.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptFixtureSession, configureFixtureBackend } from './helpers/accepted-session';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { addOrUpdateEntry } from '../../../../ZoeW/src/features/scan-action';
import { createScanEvidenceJournal } from '../../../../ZoeW/src/services/scan-evidence';
import { pendingScanScope, preparePendingScan } from '../../../../ZoeW/src/services/scan-pending';
import { resumePendingScanOperations } from '../../../../ZoeW/src/services/scan-operation';

const NOW = Date.UTC(2026, 9, 24, 2);
const DB = { app: { options: { databaseURL: 'https://scan-refusal.firebaseio.com' } } } as any;
let reply: (item: any) => any;
let calls = 0;
let reads: string[] = [];

const evidence = () => createScanEvidenceJournal(appLocalStore, 2).list(pendingScanScope());

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    appLocalStore.clear();
    calls = 0;
    reads = [];
    configureFixtureBackend('scan-refusal');
    firebaseState.authGeneration++;
    Object.assign(firebaseState, { db: DB, auth: { currentUser: { uid: 'u1' } }, isDatabaseInitialized: true, isInitializingFirebase: false,
        firebaseSdkUnavailable: false, isDatabaseConnected: true, hasEverConnectedToDatabase: true, serverClockTrusted: true, serverTimeOffsetMs: 0,
        sessionExpiryCheck: 'live', authLoginOperation: null });
    firebaseState.fb = {
        __supabase: true,
        ref: (_db: any, path: string) => ({ _path: String(path).split('/'), path }),
        get: async (ref: any) => { reads.push(ref.path); return { val: () => null, exists: () => false }; },
        commitScanOperations: async (_db: any, items: any[]) => {
            calls++;
            return { ok: true, seq: 1, startSeq: 1, now: NOW, docs: [], results: items.map((item) => ({ opId: item.opId, ...reply(item) })) };
        }
    } as any;
    acceptFixtureSession();
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    uiState.toasts = [];
});

afterEach(() => {
    vi.useRealTimers();
    appLocalStore.clear();
});

async function save(code: string) {
    const handle = preparePendingScan(code, 5, 0, NOW, 'interactive', 2);
    const out = await addOrUpdateEntry(code, '0120000001', 5, 0, 'N/A', NOW, 0, handle).catch((e) => e);
    return out;
}

describe('Supabase ៖ server បដិសេធការស្កេនមុនសរសេរ ➜ ភស្តុតាងស្កេនបិទ មិនជាប់ HOLD រហូត', () => {
    for (const [status, reason] of [['busy', 'row_active'], ['busy', 'target_exists'], ['held', 'month_not_kept'], ['held', 'daily_bucket_cap'],
        ['failed', '23514'], ['duplicate_in_batch', '']] as const) {
        it(status + (reason ? ' (' + reason + ')' : '') + ' ➜ ភស្តុតាងបិទ (not-started) · គ្មាន HOLD', async () => {
            reply = () => ({ status, ...(reason ? { reason } : {}) });
            await save('ZT000000000101');
            expect(calls).toBe(1);
            expect(pendingScanScope()).not.toBe('');
            await resumePendingScanOperations();
            await resumePendingScanOperations();
            expect(evidence()).toEqual([]);
        });
    }

    for (const status of ['in_progress', 'conflict', 'cancelled']) {
        it('control ៖ ' + status + ' (server កាន់ប្រតិបត្តិការ) ➜ ភស្តុតាងនៅសម្រាប់ recovery', async () => {
            reply = () => ({ status });
            await save('ZT000000000102');
            expect(evidence()).toHaveLength(1);
        });
    }

    it('control ៖ applied ➜ ភស្តុតាងបិទ (saved)', async () => {
        reply = (item) => ({ status: 'applied', replayed: false, targetId: item.newTargetId, itemId: item.newTargetId, scanDate: item.scanDate });
        await save('ZT000000000103');
        expect(evidence()).toEqual([]);
    });
});
