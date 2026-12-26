import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as clock from '../../../../ZoeW/src/core/clock';
import { firebaseState, ztoState } from '../../../../ZoeW/src/core/state';
import { SCAN_QUEUE_MODE, scanQueueState } from '../../../../ZoeW/src/features/scan-queue';
import { EVIDENCE_RETENTION_MS } from '../../../../ZoeW/src/services/evidence-retention';
import { nativeWriteRecoveryState } from '../../../../ZoeW/src/services/native-write-recovery';
import { debouncedRenderAfterHistorySync } from '../../../../ZoeW/src/services/network';
import { claimScanOperation, resumePendingScanOperations } from '../../../../ZoeW/src/services/scan-operation';
import { pendingScanScope, releasePendingScan } from '../../../../ZoeW/src/services/scan-pending';
import { withTransactionOutcomeResolution } from '../../../../ZoeW/src/services/tx-outcome';
import { BIRTH, CODE, OPS, PENDING, R, closeBench, createBench, type Bench } from './helpers/scan-operation-bench';

/**
 * A965 ៖ ហាង Firebase · ទូរស័ព្ទរលត់ (ឬកម្មវិធីបិទ) ពេលស្កេនទើបចាប់ផ្តើម ➜ បើកវិញ operation គ្មានលើ Server។
 * មុនកែ ៖ ភស្តុតាងស្កេននៅ «hold» រហូតម្ចាស់ហាងប្រើ PIN ហើយសារប្រាប់បុគ្គលិកថា «កុំស្កេនម្ដងទៀត»។
 * ការសរសេររាល់អ្វីលើ Firebase ចូល journal **មុន** ផ្ញើ ➜ journal ស្ងាត់ ហើយ Server គ្មាន = មិនធ្លាប់បានចុះ។
 */
const HOST = 'https://scan-bench.firebaseio.com', DAY_MS = 86400000;
let bench: Bench, held: Map<string, object>;
const journalKeys = () => Object.keys(localStorage).filter(key => key.startsWith('zoew_connection_writes_v1:'));
const phase = (id: string) => bench.evidence(id)?.phase;
const told = (text: string) => bench.toasts.filter(message => message.includes(text)).length;

/** Web Locks ពិតតាមន័យ ៖ សោមួយមានម្ចាស់តែមួយ · `ifAvailable` មិនរង់ចាំ */
function webLocks() {
    held = new Map();
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: async (name: string, options: any, action?: any) => {
        const run = action || options;
        if (held.has(name)) { if (options.ifAvailable) return run(null); while (held.has(name)) await new Promise(resolve => setTimeout(resolve, 1)); }
        const owner = {};
        held.set(name, owner);
        try { return await run({ name }); } finally { if (held.get(name) === owner) held.delete(name); }
    } } });
}

/** កម្មវិធីបើកមួយលើក ៖ ផ្លូវសរសេរពិត (journal · receipt) លើ Server ក្នុងអង្គចងចាំដដែល */
async function open(settle = true) {
    bench.signIn('bench-owner', HOST);
    const auth: any = firebaseState.auth, db: any = firebaseState.db, app = db.app;
    auth.currentUser.getIdToken = async () => 'fixture';
    const sdk: any = withTransactionOutcomeResolution({ ...bench.sdk, getAuth: () => auth, getDatabase: () => db, deleteApp: async () => {},
        ref: (at: any, path = '') => ({ db: at, path, key: path.split('/').pop() || null, toString: () => HOST + '/' + path }) } as any);
    sdk.getAuth(app); sdk.getDatabase(app);
    firebaseState.fb = sdk;
    if (settle) await sdk.retryWriteRecovery(db);
    return { sdk, db, app };
}
/** ទូរស័ព្ទរលត់ ៖ គ្មានអ្វីបន្តទៀត ហើយសោរបស់ផ្ទាំងបាត់ */
async function off(life: { sdk: any; app: any }) { await life.sdk.deleteApp(life.app); firebaseState.authGeneration++; held?.clear(); }
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
/** ពេលនេះ `queuedAt` ចាស់ជាងរយៈដែលបង្កាន់ដៃលើ Server នៅមាន */
const age = (ms: number) => journalKeys().forEach(key => localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), queuedAt: JSON.parse(localStorage.getItem(key)!).queuedAt - ms })));

/** ស្កេនមួយដែលទូរស័ព្ទរលត់ ៖ `read` = ភស្តុតាងកត់រួច តែមិនទាន់ផ្ញើអ្វី · `write` = ការសរសេរដំបូង (admission) កំពុងផ្ញើ */
async function cut(at: 'read' | 'write') {
    const life = await open(), handle = bench.start({ mode: SCAN_QUEUE_MODE });
    if (at === 'write') {
        const reached = new Promise<void>(resolve => { bench.hooks.update = () => { resolve(); return new Promise<any>(() => {}); }; });
        void claimScanOperation(handle, CODE);
        await reached;
    }
    await off(life); releasePendingScan(handle);
    bench.hooks.update = undefined;
    return handle.record.id;
}
function stubServer(hook: (path: string) => any = () => undefined) {
    vi.stubGlobal('fetch', async (url: any) => {
        const path = decodeURIComponent(new URL(String(url)).pathname).replace(/^\//, '').replace(/\.json$/, '');
        await hook(path);
        return Response.json(bench.memory.get(path));
    });
}

beforeEach(() => { bench = createBench(); webLocks(); stubServer(); });
afterEach(() => { closeBench(); localStorage.clear(); });

describe('បើកវិញ ៖ ការស្កេនដែលមិនធ្លាប់ដល់ Server', () => {
    it.each([['read', 'មុនផ្ញើអ្វី', 0], ['write', 'ការសរសេរដំបូងបាត់ ហើយឈប់ 3 ថ្ងៃ', 3 * DAY_MS]] as const)('ដាច់ពេល %s (%s) ➜ ភស្តុតាងចប់ខ្លួនឯង កញ្ចប់ត្រឡប់មកជួរ', async (at, _name, rest) => {
        const id = await cut(at); later(60000 + rest); age(rest);
        expect([phase(id), journalKeys().length]).toEqual(['claim-pending', at === 'write' ? 1 : 0]);
        const life = await open(); await resumePendingScanOperations();
        expect({ evidence: phase(id), rows: journalKeys().length, blocked: nativeWriteRecoveryState(life.db).blocked, writes: bench.writes, queue: scanQueueState.rows.map((row: any) => row.code) })
            .toEqual({ evidence: undefined, rows: 0, blocked: 0, writes: [], queue: [CODE] });
        expect([told('មិនបានរក្សាទុក'), told('កុំស្កេនម្ដងទៀត')]).toEqual([1, 0]);
        const again = bench.start({ mode: SCAN_QUEUE_MODE });
        expect(await claimScanOperation(again, CODE), 'ស្កេនម្ដងទៀតបានភ្លាម').toBe('claimed');
    });

    it('ការសរសេរដំបូងបាត់ ហើយបើកវិញភ្លាម ➜ journal ផ្ញើម្ដងទៀត រួចបោះបង់តាម Server', async () => {
        const id = await cut('write'); later(60000);
        await open(); await resumePendingScanOperations();
        expect([phase(id), bench.memory.get(OPS + '/' + id).phase, bench.memory.get(PENDING + '/' + id), bench.memory.get(R + '/' + CODE), journalKeys().length]).toEqual([undefined, 'cancelled', null, null, 0]);
        expect(told('មិនបានរក្សាទុក')).toBe(1);
    });
});

it('ជួរ journal របស់ការស្កេនផ្សេង (បង្កាន់ដៃលើ Server ផ្ទុយ) មិនរារាំងការស្កេនដែលមិនធ្លាប់ផ្ញើ', async () => {
    const other = await cut('write'), [key] = journalKeys();
    bench.memory.put('zoew_write_receipts/' + JSON.parse(localStorage.getItem(key)!).opId, { uid: 'bench-owner', hash: 'f'.repeat(64), at: BIRTH });
    const id = await cut('read'); later(60000);
    await open(); await resumePendingScanOperations();
    expect([phase(other), phase(id), journalKeys()]).toEqual(['hold', undefined, [key]]);
});

describe('គ្មានភស្តុតាងគ្រប់គ្រាន់ ➜ នៅ «hold»', () => {
    const stays = async (id: string) => { await resumePendingScanOperations(); expect([phase(id), scanQueueState.rows, told('មិនបានរក្សាទុក')]).toEqual(['hold', [], 0]); };

    it.each([['គ្មាន', undefined], ['មាន តែប្រើមិនបាន', {}]])('Browser %s Web Locks ➜ មិនដឹងថាផ្ទាំងផ្សេងកំពុងស្កេនឬទេ', async (_name, locks) => {
        const id = await cut('read'); later(60000); await open();
        Object.defineProperty(navigator, 'locks', { configurable: true, value: locks }); await stays(id);
    });
    it('ការសរសេរដែលផ្ញើម្ដងទៀតចុះនៅចន្លោះការអាន និងចម្លើយ ➜ ការអានចាស់មិនមែនភស្តុតាង', async () => {
        const id = await cut('write'); later(60000);
        let offline = true;
        stubServer(path => { if (offline && path.startsWith('zoew_write_receipts/')) throw new Error('offline'); });
        const life = await open(false), server = globalThis.fetch;
        void life.sdk.retryWriteRecovery(life.db);
        await vi.waitFor(() => expect(nativeWriteRecoveryState(life.db)).toMatchObject({ recovering: false, deferred: true }));
        vi.stubGlobal('fetch', async (url: any) => {
            const answer = await server(url);
            if (offline && String(url).includes(OPS + '/' + id)) { offline = false; await life.sdk.retryWriteRecovery(life.db); }
            return answer;
        });
        await stays(id);
        expect([bench.memory.get(OPS + '/' + id).phase, journalKeys().length]).toEqual(['admitted', 0]);
        await resumePendingScanOperations();
        expect([phase(id), bench.memory.get(OPS + '/' + id).phase, told('មិនបានរក្សាទុក')]).toEqual([undefined, 'cancelled', 1]);
    });
    it('នាឡិកាមិនទាន់ផ្ទៀង', async () => {
        const id = await cut('read'); later(60000); await open(); clock.resetServerClock(); await stays(id);
    });
    it('ស្កេនចាស់ជាងរយៈដែល Server រក្សាទុក operation ➜ «គ្មាន» មិនមែនភស្តុតាង', async () => {
        const id = await cut('read'); vi.setSystemTime(BIRTH + EVIDENCE_RETENTION_MS); await open(); await stays(id);
        vi.setSystemTime(BIRTH + EVIDENCE_RETENTION_MS - 60000); await open(); await resumePendingScanOperations();
        expect(phase(id)).toBeUndefined();
    });
    it('journal នៅមានជួររបស់ការស្កេននេះ (បង្កាន់ដៃលើ Server ផ្ទុយ) ➜ មិនសន្និដ្ឋាន', async () => {
        const id = await cut('write'), [key] = journalKeys(); later(60000);
        bench.memory.put('zoew_write_receipts/' + JSON.parse(localStorage.getItem(key)!).opId, { uid: 'bench-owner', hash: 'f'.repeat(64), at: BIRTH });
        const life = await open();
        expect([nativeWriteRecoveryState(life.db).blocked, journalKeys()]).toEqual([1, [key]]);
        await stays(id);
    });
    it('ការស្តារការសរសេរមិនទាន់ចប់ (អាន Server មិនបាន) ➜ រង់ចាំ ហើយចប់ពេលអានបាន', async () => {
        const id = await cut('write'); later(60000);
        let offline = true;
        stubServer(path => { if (offline && path.startsWith('zoew_write_receipts/')) throw new Error('offline'); });
        const life = await open(false); await bench.flush(5); await stays(id);
        expect(journalKeys()).toHaveLength(1);
        offline = false; await life.sdk.retryWriteRecovery(life.db); await resumePendingScanOperations();
        expect([phase(id), bench.memory.get(OPS + '/' + id).phase, journalKeys().length]).toEqual([undefined, 'cancelled', 0]);
    });
    it('ការសរសេរផ្សេងនៅមិនទាន់ចូល journal ពេលពិនិត្យ ➜ រង់ចាំវេនបន្ទាប់', async () => {
        const id = await cut('read'); later(60000); const life = await open();
        let answer!: () => void; bench.hooks.update = () => new Promise<any>(resolve => { answer = () => resolve(undefined); });
        const busy = life.sdk.set(life.sdk.ref(life.db, 'zoew_settings/exchange_rate'), 4200);
        await stays(id);
        await vi.waitFor(() => expect(answer).toBeTypeOf('function')); bench.hooks.update = undefined; answer(); await busy;
        await resumePendingScanOperations();
        expect(phase(id)).toBeUndefined();
    });
});

/**
 * A969 ៖ បើកវិញ ➜ សារ «កុំស្កេនម្ដងទៀត … (PIN)» លោតមុនការផ្ទៀងចប់ ហើយមួយភ្លែតក្រោយមក «មិនបានរក្សាទុក — អាចសាកម្ដងទៀត»។
 * សារ «កុំស្កេន» និយាយបានតែក្រោយការផ្ទៀងចប់ ហើយនៅមានការស្កេនដែលមិនដឹងលទ្ធផល។
 */
describe('A969 ៖ សារអំពីការស្កេនចេញក្រោយដឹងលទ្ធផល', () => {
    const messages = () => [told('មិនបានរក្សាទុក'), told('កុំស្កេនម្ដងទៀត')];
    afterEach(() => { ztoState.ztoListSyncInFlight = false; });

    it.each([['ទើបដាច់', 0], ['សម្រាក 3 ថ្ងៃ', 3 * DAY_MS]])('ការស្តារការសរសេរនៅកំពុងរត់ (%s) ➜ ការស្កេនរង់ចាំវា រួចប្រាប់លទ្ធផលតែម្ដង', async (_name, rest) => {
        const id = await cut('write'); later(60000 + rest); age(rest);
        const life = await open(false);
        void life.sdk.retryWriteRecovery(life.db);
        expect(nativeWriteRecoveryState(life.db).recovering).toBe(true);
        await resumePendingScanOperations();
        expect([phase(id), ...messages()]).toEqual([undefined, 1, 0]);
    });

    it('ផ្ទាំងផ្សេងកំពុងផ្ញើការសរសេរយូរ ➜ ការស្កេនរង់ចាំតែ 15 វិនាទី · គ្មានការស្កេនត្រូវផ្ទៀង ➜ មិនរង់ចាំ', async () => {
        const id = await cut('read'), other = await open();
        bench.hooks.update = () => new Promise<any>(() => {});
        void other.sdk.set(other.sdk.ref(other.db, 'zoew_settings/exchange_rate'), 4300).catch(() => {});
        await vi.waitFor(() => expect(journalKeys()).toHaveLength(1));
        const { opId } = JSON.parse(localStorage.getItem(journalKeys()[0])!);
        await off(other); bench.hooks.update = undefined; held.set('zoew-write:' + opId, {});
        later(60000);
        const life = await open(false);
        void life.sdk.retryWriteRecovery(life.db);
        vi.useFakeTimers({ now: Date.now(), toFake: ['setTimeout', 'clearTimeout', 'Date'] });
        const pass = resumePendingScanOperations();
        await vi.advanceTimersByTimeAsync(14000);
        expect([phase(id), nativeWriteRecoveryState(life.db).recovering]).toEqual(['claim-pending', true]);
        await vi.advanceTimersByTimeAsync(2000); await pass;
        expect([phase(id), nativeWriteRecoveryState(life.db).recovering, ...messages()]).toEqual([undefined, true, 1, 0]);
        localStorage.setItem('zoew_scan_evidence_v2:' + encodeURIComponent(pendingScanScope()!) + ':scan_ខូច:claimed', '{');
        let ended = false;
        void resumePendingScanOperations().then(() => { ended = true; });
        await vi.advanceTimersByTimeAsync(0);
        expect(ended).toBe(true);
    });

    it('ប្រវត្តិមកដល់ខណៈកំពុងផ្ទៀង ➜ មានតែសារលទ្ធផល', async () => {
        const id = await cut('read'); later(60000); await open();
        debouncedRenderAfterHistorySync();
        await vi.waitFor(() => expect(phase(id)).toBeUndefined());
        expect(messages()).toEqual([1, 0]);
    });

    it('ផ្ទៀងចប់ហើយនៅមិនដឹង ➜ ប្រាប់ «កុំស្កេន» ម្ដង', async () => {
        const id = await cut('read'); later(60000); await open(); clock.resetServerClock();
        debouncedRenderAfterHistorySync();
        await vi.waitFor(() => expect(messages()).toEqual([0, 1]));
        expect(phase(id)).toBe('hold');
    });

    it('កំពុងទាញបញ្ជី ZTO (គ្មានជុំផ្ទៀង) ➜ ប្រាប់ពីការស្កេនមុនដដែល', async () => {
        await cut('read'); later(60000); await open(); ztoState.ztoListSyncInFlight = true;
        debouncedRenderAfterHistorySync();
        await vi.waitFor(() => expect(messages()).toEqual([0, 1]));
    });
});
