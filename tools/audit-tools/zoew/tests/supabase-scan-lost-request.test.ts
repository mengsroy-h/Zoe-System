// Supabase saves a scan through one request (`zoe_scan_commit_v3`) that has no journal of its own. When the line breaks before that request reaches
// the server, nothing is written there: recovery read `zoew_scan_operations/<id>`, found nothing and held the evidence for ever ➜ staff were told not to
// scan that parcel again until the owner used the PIN exit, and the parcel was gone from the «📥» queue. Firebase answers «not saved — try again».
// An absent operation proves nothing by itself (the request may still be on its way) ➜ recovery first writes the operation as `admitted`, then
// `cancelled` (the two steps the rules already allow): after that a late request can no longer write money, and one that lands in between is found
// `committed`. The fixture below keeps the rules' phase steps and the server function's answers; `supabase-scan-commit.pg.test.ts` proves both on
// real Postgres.
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptFixtureSession, configureFixtureBackend } from './helpers/accepted-session';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { addOrUpdateEntry } from '../../../../ZoeW/src/features/scan-action';
import { SCAN_QUEUE_COMMIT_CHUNK, importScanQueue, enqueueScannedBarcode, resetScanQueue, scanQueueState } from '../../../../ZoeW/src/features/scan-queue';
import { createScanEvidenceJournal } from '../../../../ZoeW/src/services/scan-evidence';
import { pendingScanScope, preparePendingScan } from '../../../../ZoeW/src/services/scan-pending';
import { SCAN_RECOVERY_AFTER_FAILURE_MS, resolveRetainedScanEvidence, resumePendingScanOperations } from '../../../../ZoeW/src/services/scan-operation';
import * as toast from '../../../../ZoeW/src/ui/toast';

const O = 'zoew_scan_operations', P = 'zoew_scan_pending', R = 'zoew_barcode_registry', H = 'zoew_scan_history_cod_dod', D = 'zoew_daily_revenue_cod_dod';
const NOW = Date.UTC(2026, 9, 24, 2), DAY_MS = 86400000;
const PHONES: Record<string, string> = {};
let tree: Record<string, any>, toasts: string[], sent: any[], line: 'up' | 'down', updates: string[], onUpdate: ((phase: string) => void) | null;
let commit: (items: any[]) => any;

const clone = (value: any) => value === undefined || value === null ? null : JSON.parse(JSON.stringify(value));
const at = (path: string) => clone(path.split('/').filter(Boolean).reduce((node: any, key) => node?.[key], tree));
const put = (path: string, value: any) => {
    const keys = path.split('/').filter(Boolean), last = keys.pop()!;
    let node = tree;
    for (const key of keys) node = node[key] ||= {};
    if (value === null || value === undefined) delete node[last]; else node[last] = clone(value);
};
const cut = () => { if (line === 'down') throw new TypeError('Failed to fetch'); };

function serverUpdate(patch: Record<string, any>) {
    const ops = Object.keys(patch).filter((key) => key.startsWith(O + '/'));
    for (const key of ops) {
        const before = at(key), after = patch[key], pending = patch[P + '/' + after.id];
        const allowed = before === null ? after.phase === 'admitted' && pending === 'u1'
            : before.phase === 'admitted' && after.phase === 'cancelled' && pending === null
                && (at(R + '/' + before.registryKey)?.intent !== before.id || patch[R + '/' + before.registryKey] === null);
        if (!allowed) throw Object.assign(new Error('PERMISSION_DENIED: Permission denied'), { code: 'PERMISSION_DENIED' });
    }
    for (const [key, value] of Object.entries(patch)) put(key, value);
}

function land(item: any) {
    const op = at(O + '/' + item.opId), registry = at(R + '/' + item.registryKey);
    if (op?.phase === 'cancelled') return { opId: item.opId, status: 'cancelled' };
    if (op?.phase === 'committed') return { opId: item.opId, status: 'replayed', targetId: op.targetId, itemId: op.targetId, scanDate: item.scanDate };
    if (!op && registry) return { opId: item.opId, status: 'taken', reason: 'registry' };
    put(O + '/' + item.opId, { v: 2, id: item.opId, actorUid: 'u1', scope: item.scope, code: item.code, registryKey: item.registryKey, birth: item.birth,
        scanDate: item.scanDate, month: item.scanDate.slice(0, 7), cod: item.cod, dod: item.dod, count: 1, monthToken: 'op_m' + item.opId.slice(5), phase: 'committed',
        targetId: item.newTargetId, payloadHash: item.payloadHash, phone: item.phone, locker: item.locker, closedAt: item.closedAt });
    put(P + '/' + item.opId, null);
    put(R + '/' + item.registryKey, { v: 2, intent: item.opId, actorUid: 'u1', birth: item.birth });
    const row = { id: item.newTargetId, phone: item.phone, scanDate: item.scanDate, createdAt: item.birth, cod: item.cod, dod: item.dod, count: 1, isClosed: false,
        barcode: item.code, barcodes: [{ code: item.code, cod: item.cod, dod: item.dod, createdAt: item.birth, scanIntent: item.opId, isClosed: false }] };
    put(H + '/' + item.newTargetId, row);
    put(D + '/' + item.scanDate + '/totalCount', (at(D + '/' + item.scanDate + '/totalCount') || 0) + 1);
    return { opId: item.opId, status: 'applied', replayed: false, targetId: item.newTargetId, itemId: item.newTargetId, scanDate: item.scanDate };
}
const answer = (items: any[]) => ({ ok: true, seq: 1, startSeq: 1, now: NOW, docs: [], results: items.map(land) });
const syncHistory = () => { dataState.scanHistory = Object.values(at(H) || {}); };
const counted = () => Object.values(at(D) || {}).reduce((n: number, day: any) => n + (day.totalCount || 0), 0);
const operations = () => Object.values(at(O) || {}).map((op: any) => op.phase);
const evidence = () => createScanEvidenceJournal(appLocalStore, 2).list(pendingScanScope());
const settle = async (rounds = 30) => { for (let i = 0; i < rounds; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
const soon = async () => { await new Promise((resolve) => setTimeout(resolve, SCAN_RECOVERY_AFTER_FAILURE_MS + 50)); await settle(); };
const notSaved = (code: string) => toasts.filter((text) => text.includes(code) && text.includes('មិនបានរក្សាទុក'));

async function scan(code: string) {
    const handle = preparePendingScan(code, 5, 0, 0, 'interactive', 2);
    return await addOrUpdateEntry(code, '0120000001', 5, 0, 'N/A', handle.record.createdAt, 0, handle).catch((e) => e);
}

beforeEach(() => {
    vi.stubGlobal('crypto', webcrypto);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    appLocalStore.clear();
    tree = {}; toasts = []; sent = []; updates = []; line = 'up'; onUpdate = null;
    commit = () => { throw new TypeError('Failed to fetch'); };
    const options = configureFixtureBackend('scan-lost');
    firebaseState.authGeneration++;
    Object.assign(firebaseState, { db: { app: { options } }, auth: { currentUser: { uid: 'u1' } }, isDatabaseInitialized: true, isInitializingFirebase: false,
        firebaseSdkUnavailable: false, isDatabaseConnected: true, hasEverConnectedToDatabase: true, serverClockTrusted: true, serverTimeOffsetMs: 0,
        sessionExpiryCheck: 'live', authLoginOperation: null });
    firebaseState.fb = {
        __supabase: true,
        ref: (_db: any, path = '') => ({ path }),
        get: async (ref: any) => { cut(); const value = at(ref.path); return { val: () => value, exists: () => value !== null }; },
        update: async (_ref: any, patch: any) => {
            cut();
            const phase = Object.entries(patch).find(([key]) => key.startsWith(O + '/'))?.[1] as any;
            updates.push(phase?.phase || '');
            serverUpdate(patch);
            if (onUpdate) onUpdate(phase?.phase || '');
        },
        commitScanOperations: async (_db: any, items: any[]) => { sent.push(...items.map(clone)); return commit(items); }
    } as any;
    acceptFixtureSession();
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    uiState.toasts = [];
    uiState.isModalOpen = false;
    uiState.modalStack = [];
    uiState.entryScanMode = 'parcel';
    resetScanQueue();
    vi.spyOn(toast, 'showToast').mockImplementation((text: any) => { toasts.push(String(text)); return 0; });
    vi.stubGlobal('fetch', vi.fn(async (href: any) => {
        const code = new URL(String(href)).searchParams.get('code') || '';
        return new Response(JSON.stringify({ found: true, phone: PHONES[code] || '081000101', cod: 5, dod: 0 }), { status: 200 });
    }));
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/AKfycbLOSTREQUESTLOSTREQUEST/exec?code={barcode}',
        phoneField: 'phone', codField: 'cod', dodField: 'dod' }));
});

afterEach(() => {
    resetScanQueue();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    appLocalStore.clear();
});

describe('Supabase ៖ សំណើរក្សាទុកការស្កេនដាច់មុនដល់ Server ➜ Server បញ្ជាក់ថាមិនបានរក្សាទុក · មិនជាប់រង់ចាំរហូត', () => {
    it('មិនដែលដល់ Server ➜ ភស្តុតាងបិទ · ប្រាប់ «មិនបានរក្សាទុក» · សំណើដដែលមកយឺតមិនបូកប្រាក់', async () => {
        await scan('ZT000000000201');
        expect(evidence()).toHaveLength(1);
        await resumePendingScanOperations();
        expect(evidence()).toEqual([]);
        expect(operations()).toEqual(['cancelled']);
        expect(at(P)).toEqual({});
        expect(notSaved('ZT000000000201')).toHaveLength(1);
        expect(answer(sent).results[0]).toMatchObject({ status: 'cancelled' });
        expect(counted()).toBe(0);
        expect(at(H)).toBeNull();
    });

    it('ចម្លើយដាច់ តែ Server រក្សាទុករួច ➜ បិទជា «បានរក្សាទុក» · មិនប្រាប់ថាមិនបានរក្សាទុក · បូកតែម្តង', async () => {
        commit = (items) => { answer(items); throw new TypeError('Failed to fetch'); };
        await scan('ZT000000000202');
        await resumePendingScanOperations();
        expect(evidence()).toEqual([]);
        expect(operations()).toEqual(['committed']);
        expect(updates).toEqual([]);
        expect(toasts.some((text) => text.includes('មិនបានរក្សាទុក'))).toBe(false);
        expect(counted()).toBe(1);
    });

    it('សំណើមកដល់ចន្លោះជំហានទាំងពីរ ➜ កញ្ចប់រក្សាទុកតែម្តង · ការបោះបង់ត្រូវបដិសេធ · ភស្តុតាងបិទជា «បានរក្សាទុក»', async () => {
        await scan('ZT000000000203');
        onUpdate = (phase) => { if (phase === 'admitted') { onUpdate = null; answer(sent); } };
        await resumePendingScanOperations();
        await resumePendingScanOperations();
        expect(evidence()).toEqual([]);
        expect(operations()).toEqual(['committed']);
        expect(toasts.some((text) => text.includes('មិនបានរក្សាទុក'))).toBe(false);
        expect(counted()).toBe(1);
    });

    it('បណ្តាញនៅដាច់ពេលផ្ទៀង ➜ ភស្តុតាងនៅ · ពេលភ្ជាប់វិញទើបបិទ', async () => {
        await scan('ZT000000000204');
        line = 'down';
        await resumePendingScanOperations();
        expect(evidence()).toHaveLength(1);
        expect(notSaved('ZT000000000204')).toHaveLength(0);
        line = 'up';
        await resumePendingScanOperations();
        expect(evidence()).toEqual([]);
        expect(notSaved('ZT000000000204')).toHaveLength(1);
    });

    it('ភ្ជាប់វិញចំពេលការផ្ទៀងមុននៅព្យួរ ➜ ផ្ទៀងម្តងទៀតដោយខ្លួនឯង មិនរង់ចាំជុំក្រោយ', async () => {
        await scan('ZT000000000208');
        const read = (firebaseState.fb as any).get;
        let drop: ((error: Error) => void) | null = null;
        (firebaseState.fb as any).get = () => new Promise((_, reject) => { drop = reject; });
        await soon();
        expect(drop, 'ការផ្ទៀងទី ១ កំពុងព្យួរ').not.toBeNull();
        (firebaseState.fb as any).get = read;
        await resumePendingScanOperations();
        expect(evidence()).toHaveLength(1);
        drop!(new TypeError('Failed to fetch'));
        await settle();
        expect(evidence()).toHaveLength(1);
        await soon();
        expect(evidence()).toEqual([]);
        expect(notSaved('ZT000000000208')).toHaveLength(1);
    }, 20000);

    it('គណនីប្តូរក្នុង ១ វិនាទីនោះ ➜ ការផ្ទៀងដែលកំណត់ម៉ោងដោយ session ចាស់មិនរត់ក្នុង session ថ្មី', async () => {
        await scan('ZT000000000209');
        firebaseState.authGeneration++;
        acceptFixtureSession();
        const read = vi.spyOn(firebaseState.fb as any, 'get');
        await soon();
        expect(read).not.toHaveBeenCalled();
        expect(evidence()).toHaveLength(1);
        await resumePendingScanOperations();
        expect(evidence()).toEqual([]);
    });

    it('ភស្តុតាងចាស់ជាងរយៈទុករបស់ Server ➜ កំណត់ត្រាអវត្តមានមិនមែនជាភស្តុតាងទេ ៖ នៅរង់ចាំ គ្មានការសរសេរ', async () => {
        await scan('ZT000000000205');
        vi.setSystemTime(NOW + 61 * DAY_MS);
        await resumePendingScanOperations();
        expect(evidence()).toHaveLength(1);
        expect(updates).toEqual([]);
        expect(at(O)).toBeNull();
    });

    it('control ៖ Firebase (គ្មានផ្លូវសំណើតែមួយ · journal សម្រេច) ➜ មិនប៉ះ ៖ ភស្តុតាងនៅ គ្មានការសរសេរ', async () => {
        await scan('ZT000000000206');
        delete (firebaseState.fb as any).commitScanOperations;
        delete (firebaseState.fb as any).__supabase;
        await resumePendingScanOperations();
        expect(evidence()).toHaveLength(1);
        expect(updates).toEqual([]);
    });

    it('ផ្លូវចេញរបស់ម្ចាស់ហាង (PIN) ➜ បញ្ចប់ដោយភស្តុតាង Server ដូចគ្នា មិនមែនទម្លាក់ចោល', async () => {
        await scan('ZT000000000207');
        expect(await resolveRetainedScanEvidence()).toMatchObject({ status: 'done', finished: 1, dropped: 0, kept: 0 });
        expect(operations()).toEqual(['cancelled']);
    });
});

describe('ជួរ «📥» ៖ កញ្ចប់ដែល Server បញ្ជាក់ថាមិនបានរក្សាទុក ត្រឡប់មកក្នុងជួរវិញ', () => {
    const CODES = ['77130500000301', '77130500000302'];
    const states = () => scanQueueState.rows.map((row) => row.code + ' ' + row.state);
    const ready = async () => { CODES.forEach((code) => enqueueScannedBarcode(code)); await settle(); expect(states()).toEqual(CODES.map((code) => code + ' found')); };

    it('បណ្តាញដាច់ពេលចុច «បញ្ចូល» ➜ ជួរត្រឡប់មកវិញដោយខ្លួនឯង · ចុចម្តងទៀត ➜ ចូលប្រវត្តិម្តងគត់', async () => {
        await ready();
        await importScanQueue();
        expect(states()).toEqual([]);
        expect(toasts.filter((text) => text.includes('កំពុងរក្សាទុក 2'))).toEqual(['⏳ បញ្ចូល 0 កញ្ចប់ · ⏳ កំពុងរក្សាទុក 2']);
        await soon();
        expect(evidence()).toEqual([]);
        expect(states()).toEqual(CODES.map((code) => code + ' found'));
        CODES.forEach((code) => expect(notSaved(code)).toHaveLength(1));
        commit = answer;
        await importScanQueue();
        await settle();
        expect(toasts).toContain('✅ បញ្ចូល 2 កញ្ចប់');
        expect(counted()).toBe(2);
        expect(scanQueueState.rows).toEqual([]);
        expect(evidence()).toEqual([]);
    });

    it('បណ្តាញដាច់នៅក្រុមទី ១ ➜ ក្រុមបន្ទាប់មិនបានផ្ញើ · សារចាប់ផ្តើមដោយ «⚠️» មិនមែន «✅»', async () => {
        const codes = Array.from({ length: SCAN_QUEUE_COMMIT_CHUNK + 1 }, (_, i) => String(77130500000500 + i));
        codes.forEach((code) => enqueueScannedBarcode(code));
        await settle();
        await importScanQueue();
        expect(sent).toHaveLength(SCAN_QUEUE_COMMIT_CHUNK);
        expect(toasts.find((text) => text.includes('បញ្ចូល 0 កញ្ចប់'))).toMatch(/^⚠️ .*កំពុងរក្សាទុក 8 · ⏸️ មិនទាន់បញ្ចូល 1 /);
        await soon();
        expect(states().sort()).toEqual(codes.map((code) => code + ' found'));
        expect(evidence()).toEqual([]);
        expect(counted()).toBe(0);
    });

    it('ផ្ទៀងចប់ចំពេលជួរកំពុងបញ្ចូលក្រុមបន្ទាប់ ➜ កញ្ចប់នោះនៅក្នុងជួរ · សារសង្ខេបរាប់វាជា «បរាជ័យ» មិនមែន «កំពុងរក្សាទុក»', async () => {
        const codes = Array.from({ length: SCAN_QUEUE_COMMIT_CHUNK + 1 }, (_, i) => String(77130500000400 + i));
        codes.forEach((code) => enqueueScannedBarcode(code));
        await settle();
        let calls = 0;
        commit = async (items) => {
            calls++;
            if (calls === 1) return { ...answer(items.slice(1)), results: [{ opId: items[0].opId, status: 'unlisted' }, ...answer(items.slice(1)).results] };
            await resumePendingScanOperations();
            return answer(items);
        };
        await importScanQueue();
        await settle();
        expect(calls).toBe(2);
        expect(evidence()).toEqual([]);
        expect(counted()).toBe(codes.length - 1);
        expect(notSaved(codes[0])).toHaveLength(1);
        expect(scanQueueState.rows).toMatchObject([{ code: codes[0], state: 'found', note: expect.stringContaining('បញ្ចូលមិនបាន') }]);
        expect(toasts.at(-1)).toBe('✅ បញ្ចូល ' + (codes.length - 1) + ' កញ្ចប់ · ⚠️ បរាជ័យ 1');
    });

    it('បុគ្គលិកស្កេន និងរក្សាទុកកញ្ចប់នោះម្តងទៀតមុនការផ្ទៀង ➜ មិនដាក់ជួរម្តងទៀត · មិនប្រាប់ថាមិនបានរក្សាទុក', async () => {
        await ready();
        line = 'down';
        await importScanQueue();
        await settle();
        expect(evidence()).toHaveLength(2);
        line = 'up';
        commit = answer;
        enqueueScannedBarcode(CODES[0]);
        await settle();
        const before = evidence().map((row) => row.id);
        const seen = toasts.length;
        firebaseState.fb = { ...(firebaseState.fb as any) } as any;
        vi.spyOn(firebaseState.fb as any, 'update').mockImplementation(async () => { throw new TypeError('Failed to fetch'); });
        await importScanQueue();
        await settle();
        syncHistory();
        vi.mocked((firebaseState.fb as any).update).mockRestore();
        await resumePendingScanOperations();
        await settle();
        expect(before).toHaveLength(2);
        expect(evidence()).toEqual([]);
        expect(counted()).toBe(1);
        expect(toasts.slice(seen).filter((text) => text.includes(CODES[0]) && text.includes('មិនបានរក្សាទុក'))).toEqual([]);
        expect(states()).toEqual([CODES[1] + ' found']);
    });

    it('Lookup ត្រូវបិទចន្លោះនោះ ➜ ប្រាប់តាមសារ · កញ្ចប់នៅតែត្រឡប់មកជួរ (បន្ទាត់ជួរបង្ហាញពេលមានកញ្ចប់)', async () => {
        await ready();
        line = 'down';
        await importScanQueue();
        await settle();
        line = 'up';
        appLocalStore.removeItem('zoew_lookup_api_config');
        await resumePendingScanOperations();
        await settle();
        expect(evidence()).toEqual([]);
        expect(scanQueueState.rows.map((row) => row.code)).toEqual(CODES);
        CODES.forEach((code) => expect(notSaved(code)).toHaveLength(1));
    });
});
