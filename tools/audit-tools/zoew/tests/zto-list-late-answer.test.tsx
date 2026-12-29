import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptFixtureSession } from './helpers/accepted-session';
import { createScanMemorySdk } from './helpers/scan-memory-sdk';
import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
import { dataState, firebaseState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import { importZtoListRows } from '../../../../ZoeW/src/features/zto-list-sync';
import { clearZtoPickupStatusStore } from '../../../../ZoeW/src/features/zto-status';
import { createScanEvidenceJournal } from '../../../../ZoeW/src/services/scan-evidence';
import { resumePendingScanOperations } from '../../../../ZoeW/src/services/scan-operation';
import { pendingScanScope } from '../../../../ZoeW/src/services/scan-pending';
import * as toast from '../../../../ZoeW/src/ui/toast';
/**
 * «📥 បញ្ចូល» ពីបញ្ជី ZTO លើ Supabase (A841) ៖
 *   ១. Server ឆ្លើយក្រោយ ៣០ វិនាទីថា «មិនបានរក្សាទុក» ឬ «ស្ទួន» ➜ បិទភស្តុតាងភ្លាម ហើយប្រាប់បុគ្គលិក។
 *   ២. ចូលគណនីវិញពេលកំពុងបញ្ចូល ➜ ការងារចាស់លែងសោ navigator.locks ➜ ការស្តារបិទភស្តុតាង មិនចាំបិទបើក App ·
 *      កញ្ចប់បន្ទាប់មិនយកភស្តុតាងក្នុង session ថ្មី។
 * មុនកែ ៖ ចម្លើយយឺតគ្មានអ្នកអាន · សោជាប់ដរាបផ្ទាំងបើក ➜ «មិនទាន់មានភស្តុតាងបញ្ចប់» មិនចប់។
 * ភស្តុតាង · ការស្តារ · ការបញ្ចូល ពិត; ក្លែងតែ SDK (ឃ្លាំងក្នុងអង្គចងចាំ) និង navigator.locks។
 */
const NOW = Date.UTC(2026, 9, 6, 3, 0, 0);
const CODES = ['77130500000201', '77130500000202'];
const row = (barcode: string) => ({ barcode, phone: '0960007345', cod: 2.5, dod: 0, at: '2026-10-05 09:00:00', ztoClosed: null, skip: '' });
const nativeSetTimeout = globalThis.setTimeout;
const flush = async (rounds = 40) => { for (let i = 0; i < rounds; i++) await new Promise((resolve) => nativeSetTimeout(resolve, 0)); };
const held = () => createScanEvidenceJournal(appLocalStore, 2).list(pendingScanScope()).map((entry) => entry.barcode);
const recover = async () => { for (let i = 0; i < 3; i++) { await resumePendingScanOperations(); await flush(); } };
let toasts: string[];
let sent: string[];
let locks: Set<string>;

function shop(status: string, gate: Promise<any>) {
    firebaseState.fb = Object.assign(createScanMemorySdk('audit-token').sdk as any, { __supabase: true,
        commitScanOperations: async (_db: any, items: any[]) => {
            sent.push(...items.map((item) => item.code));
            await gate;
            if (status === 'lost') throw new TypeError('Failed to fetch');
            return { ok: true, seq: 1, startSeq: 1, now: NOW, docs: [], results: items.map((item) => ({ opId: item.opId, status, reason: 'row_active' })) };
        } });
}
const relogin = () => { firebaseState.authGeneration++; acceptFixtureSession(); };
const gate = () => { let open!: (value?: any) => void; const promise = new Promise((resolve) => { open = resolve; }); return { promise, open }; };

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date(NOW));
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('confirm', () => true);
    locks = new Set();
    vi.stubGlobal('navigator', new Proxy(navigator, { get: (target, key) => (key === 'locks' ? { request: (name: string, options: any, run: any = options) => {
        if (locks.has(name)) return Promise.resolve(run(null));
        locks.add(name);
        return Promise.resolve(run({ name })).finally(() => locks.delete(name));
    } } : Reflect.get(target, key)) }));
    toasts = [];
    sent = [];
    vi.spyOn(toast, 'showToast').mockImplementation((text: any) => { toasts.push(String(text)); return 0; });
    appLocalStore.clear();
    clearCustomerDataTableCache();
    clearZtoPickupStatusStore();
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    uiState.isModalOpen = false;
    viewState.ztoListSyncNote = '';
    firebaseState.authGeneration++;
    const options = { databaseURL: 'https://zto-late-fixture.firebaseio.com' };
    firebaseState.auth = { currentUser: { uid: 'audit-user' }, app: { options } } as any;
    firebaseState.db = { audit: true, app: { options } } as any;
    firebaseState.isInitializingFirebase = false;
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify(options));
    firebaseState.firebaseConfig = options as any;
    acceptFixtureSession();
    resetServerClock(); acceptServerClockOffset(1, { epochMs: NOW, wallMs: Date.now(), monotonicMs: performance.now() } as any, false);
    firebaseState.sessionExpiryCheck = 'live';
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, fastMode: true,
        url: window.location.origin + '/.netlify/functions/zto-order-detail?barcode={barcode}' }));
    appLocalStore.setItem('zoew_zto_listsync_v1', '1');
    ztoState.ztoListSyncInFlight = false;
    ztoState.ztoListSyncResult = { rows: CODES.map(row), signedRows: [], from: '2026-10-03', to: '2026-10-06', total: 2,
        signedState: 'ok', returned: [], signed: [], palm: false, verifiedAt: NOW, verifiedServerAt: NOW } as any;
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    appLocalStore.clear();
});

const importLate = async (status: string) => {
    const { promise, open } = gate();
    shop(status, promise);
    const importing = importZtoListRows();
    await flush();
    expect(sent, 'លក្ខខណ្ឌដើម ៖ សំណើចេញទៅ Server').toEqual(CODES);
    await vi.advanceTimersByTimeAsync(30001);
    await importing;
    expect(viewState.ztoListSyncNote).toContain('កំពុងរក្សាទុក 2');
    expect(held(), 'មិនទាន់ដឹងលទ្ធផល ➜ រក្សាភស្តុតាង').toEqual(CODES);
    expect(locks.size, 'សំណើនៅលើផ្លូវ ➜ រក្សាសោ').toBe(2);
    toasts = [];
    open();
    await flush();
};

describe('ទាញបញ្ជី ZTO លើ Supabase ៖ ចម្លើយក្រោយ ៣០ វិនាទី (A841)', () => {
    it.each(['busy', 'held', 'failed', 'duplicate_in_batch', 'bad_request'])('«%s» ➜ បិទភស្តុតាងភ្លាម ហើយប្រាប់ឲ្យទាញម្តងទៀត', async (status) => {
        await importLate(status);
        expect(held()).toEqual([]);
        expect(locks.size).toBe(0);
        expect(toasts.join(' | ')).toMatch(/មិនបានរក្សាទុក 2 កញ្ចប់.*ទាញបញ្ជី/);
    });

    it('«taken» ➜ បិទភស្តុតាង ហើយប្រាប់ថាស្ទួន មិនមែន «មិនបានរក្សាទុក»', async () => {
        await importLate('taken');
        expect(held()).toEqual([]);
        expect(toasts.join(' | ')).toContain('ស្ទួន 2 កញ្ចប់');
        expect(toasts.join(' | ')).not.toContain('មិនបានរក្សាទុក');
    });

    it.each(['applied', 'in_progress', 'conflict', 'lost'])('ទិសផ្ទុយ ៖ «%s» ➜ មិនប្រាប់ថាមិនបានរក្សាទុក · ការស្តារជាអ្នកផ្ទៀង', async (status) => {
        await importLate(status);
        expect(held()).toEqual(CODES);
        expect(locks.size, 'លែងសោ ➜ ការស្តារចូលបាន').toBe(0);
        expect(toasts.join(' | ')).not.toContain('មិនបានរក្សាទុក 2');
    });
});

describe('ទាញបញ្ជី ZTO លើ Supabase ៖ ចូលគណនីវិញកណ្តាលការបញ្ចូល (A841)', () => {
    it.each(['busy', 'lost'])('Server ឆ្លើយ «%s» ក្រោយចូលវិញ ➜ លែងសោ ហើយការស្តារបិទភស្តុតាង', async (status) => {
        const { promise, open } = gate();
        shop(status, promise);
        const importing = importZtoListRows();
        await flush();
        expect(sent).toEqual(CODES);
        relogin();
        await recover();
        expect(locks.size, 'សំណើនៅលើផ្លូវ ➜ ការស្តារមិនប៉ះ').toBe(2);
        expect(held()).toEqual(CODES);
        open();
        await importing;
        await flush();
        expect(locks.size).toBe(0);
        await recover();
        expect(held(), 'គ្មានភស្តុតាងជាប់').toEqual([]);
    });

    it('ចូលវិញក្រោយ ៣០ វិនាទី មុនចម្លើយមក ➜ លែងសោ ហើយការស្តារបិទភស្តុតាង', async () => {
        const { promise, open } = gate();
        shop('busy', promise);
        const importing = importZtoListRows();
        await flush();
        await vi.advanceTimersByTimeAsync(30001);
        await importing;
        relogin();
        toasts = [];
        open();
        await flush();
        expect(locks.size).toBe(0);
        await recover();
        expect(held()).toEqual([]);
        expect(toasts.join(' | '), 'មិនប្រាប់លទ្ធផលនៃ session ចាស់ក្នុង session ថ្មី').not.toContain('ទាញបញ្ជី');
    });

    it.each([1, 2])('ចូលវិញពេលកំពុងរៀបចំកញ្ចប់ទី %i ➜ មិនផ្ញើ · កញ្ចប់បន្ទាប់មិនយកភស្តុតាងក្នុង session ថ្មី · លែងសោ', async (at) => {
        shop('busy', Promise.resolve());
        const digest = webcrypto.subtle.digest.bind(webcrypto.subtle);
        const spy = vi.spyOn(webcrypto.subtle, 'digest').mockImplementation((...args: any[]) => { if (spy.mock.calls.length === at) relogin(); return (digest as any)(...args); });
        await importZtoListRows();
        await flush();
        spy.mockRestore();
        expect(sent).toEqual([]);
        expect(held()).toEqual(CODES.slice(0, at));
        expect(locks.size).toBe(0);
        await recover();
        expect(held()).toEqual([]);
    });

    it.each([false, true])('ចូលវិញពេលកំពុងអានស្ថិតិយកនៃកញ្ចប់ទី ២ ដែល ZTO បិទរួច (ការអានបរាជ័យ = %s) ➜ កញ្ចប់ទី ១ លែងសោ', async (fails) => {
        shop('busy', Promise.resolve());
        ztoState.ztoListSyncResult!.rows = CODES.map((code, i) => ({ ...row(code), at: '2026-10-0' + (5 - i) + ' 09:00:00', ztoClosed: true, signedAt: '2026-10-05 10:00:00' })) as any;
        const sdk = firebaseState.fb as any, get = sdk.get, days: string[] = [];
        sdk.get = async (ref: any) => {
            if (!days.includes(ref.path) && days.push(ref.path) === 2) { relogin(); if (fails) throw new Error('disconnect'); }
            return get(ref);
        };
        await importZtoListRows();
        await flush();
        expect(days.length, 'លក្ខខណ្ឌដើម ៖ អានស្ថិតិយក ២ ថ្ងៃ').toBe(2);
        expect(sent).toEqual([]);
        expect(held()).toEqual([CODES[0]]);
        expect(locks.size).toBe(0);
    });

    it('គណនីដដែល តែតារាង Lookup ចាប់ផ្ដើមថ្មីមុនផ្ញើ ➜ បិទភស្តុតាងភ្លាម ព្រោះមិនបានផ្ញើអ្វី', async () => {
        shop('busy', Promise.resolve());
        const digest = webcrypto.subtle.digest.bind(webcrypto.subtle);
        const spy = vi.spyOn(webcrypto.subtle, 'digest').mockImplementation((...args: any[]) => { clearCustomerDataTableCache(); return (digest as any)(...args); });
        await importZtoListRows();
        spy.mockRestore();
        expect(sent).toEqual([]);
        expect(held()).toEqual([]);
        expect(locks.size).toBe(0);
    });
});
