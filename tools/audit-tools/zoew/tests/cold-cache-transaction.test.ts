import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import { pendingRegistryReleases } from '../../../../ZoeW/src/core/clock';
import { barcodeRegistryKey, releaseRegistryKeys } from '../../../../ZoeW/src/domain/registry';
import { clearClearHistoryFinalization } from '../../../../ZoeW/src/features/clear-history';
import { releaseScanRowClaim, resolveScanRowTarget, takeScanRowClaim } from '../../../../ZoeW/src/services/scan-row-claim';
import { withTransactionOutcomeResolution } from '../../../../ZoeW/src/services/tx-outcome';
import { acceptFixtureSession } from './helpers/accepted-session';

// A1000 ៖ Firebase SDK ពិតហៅ updater ជាមួយ `null` មុនសិន លើ path ដែលគ្មាន listener (វាស់លើ SDK 13.5.1 + emulator) ៖
// updater ដែលឆ្លើយ `undefined` ឈប់ភ្លាម ដោយមិនដែលសួរ server។ តម្លៃដែលផ្ញើពី `null` ត្រូវ server បដិសេធ បើវាមានតម្លៃផ្សេង
// ហើយ SDK ហៅ updater ម្តងទៀតជាមួយតម្លៃពិត។ SDK ក្លែងខាងក្រោមធ្វើដូច្នេះ។
let server: Record<string, any>;
let seen: any[];
let beforeSecondCall: (() => void) | null;
const copy = (value: any) => value === undefined ? value : JSON.parse(JSON.stringify(value));
const read = (path: string) => copy(server[path] ?? null);
const ROW_CLAIM = 'zoew_scan_row_claims/2026-12-26_o_012345678', KEY = '2026-12-26_o_012345678';
const app = { options: { databaseURL: 'https://cold-cache.firebaseio.com' } };
const db = { app } as any, auth = { app, currentUser: { uid: 'cold-user', getIdToken: async () => 'test-token' } } as any;
const raw = {
    getAuth: () => auth, getDatabase: () => db, deleteApp: async () => {}, onValue: () => () => {}, off: () => {},
    ref: (_db: any, path = '') => ({ path, toString: () => 'https://cold-cache.firebaseio.com/' + path }),
    get: async (ref: any) => ({ val: () => read(ref.path) }),
    runTransaction: async (ref: any, update: (value: any) => any) => {
        let known: any = null;
        for (let turn = 0; turn < 25; turn++) {
            seen.push(copy(known));
            const next = update(copy(known));
            const answer = (committed: boolean, value: any) => ({ committed, snapshot: { val: () => copy(value) } });
            if (next === undefined) return answer(false, known);
            if (turn === 0 && beforeSecondCall) { beforeSecondCall(); beforeSecondCall = null; }
            if (JSON.stringify(read(ref.path)) === JSON.stringify(known)) {
                if (next === null) delete server[ref.path]; else server[ref.path] = copy(next);
                return answer(true, next);
            }
            known = read(ref.path);
        }
        throw new Error('maxretry');
    }
};
const current = () => true;
let coldSdk: any;

beforeEach(() => {
    server = {}; seen = []; beforeSecondCall = null;
    dataState.scanHistory = []; dataState.deletedItems = [];
    pendingRegistryReleases.clear();
    coldSdk = withTransactionOutcomeResolution({ ...raw } as any);
    coldSdk.getAuth(app); coldSdk.getDatabase(app);
    Object.assign(firebaseState, { firebaseConfig: app.options, fb: coldSdk, auth, db, isDatabaseInitialized: true, isDatabaseConnected: true, serverClockTrusted: true, sessionExpiryCheck: 'live' });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        const path = decodeURIComponent(new URL(url).pathname).replace(/^\//, '').replace(/\.json$/, '');
        return new Response(JSON.stringify(read(path)), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }));
    acceptFixtureSession();
});

describe('claim ជួរស្កេន (លេខទូរស័ព្ទដដែលលើទូរស័ព្ទ ២)', () => {
    it('ការស្កេនដែលឈប់ ➜ claim របស់វាត្រូវដោះចេញពី server ពិត', async () => {
        const claim = await takeScanRowClaim(coldSdk, db, KEY, 'row-a', current);
        expect(claim).toEqual({ key: KEY, id: 'row-a', mine: true });
        await releaseScanRowClaim(coldSdk, db, claim, current);
        expect(server).toEqual({});
    });

    it('claim ដែលឧបករណ៍ផ្សេងយករួច ➜ ការដោះមិនប៉ះ', async () => {
        server[ROW_CLAIM] = 'row-b';
        await releaseScanRowClaim(coldSdk, db, { key: KEY, id: 'row-a', mine: true }, current);
        expect(server[ROW_CLAIM]).toBe('row-b');
    });

    it('session ប្តូរពេលកំពុងដោះ ➜ គ្មានការសរសេរ', async () => {
        server[ROW_CLAIM] = 'row-a';
        let live = true;
        beforeSecondCall = () => { live = false; };
        await releaseScanRowClaim(coldSdk, db, { key: KEY, id: 'row-a', mine: true }, () => live);
        expect(server[ROW_CLAIM]).toBe('row-a');
    });

    it('ជួរចាស់បិទ ឬនៅធុងសំរាម ➜ claim ថ្មីជំនួស ➜ ទូរស័ព្ទទី ២ ចូលជួរថ្មីដដែល', async () => {
        server[ROW_CLAIM] = 'row-gone';
        server['zoew_scan_history_cod_dod/row-gone'] = { id: 'row-gone', closed: true };
        const held = await takeScanRowClaim(coldSdk, db, KEY, 'row-new', current);
        expect(held).toEqual({ key: KEY, id: 'row-gone', mine: false });
        const first = await resolveScanRowTarget(coldSdk, db, held, 'row-new', (row: any) => row.closed !== true, current);
        expect(first).toEqual({ id: 'row-new', claim: { key: KEY, id: 'row-new', mine: true } });
        server['zoew_scan_history_cod_dod/row-new'] = { id: 'row-new' };
        const other = await takeScanRowClaim(coldSdk, db, KEY, 'row-second', current);
        expect((await resolveScanRowTarget(coldSdk, db, other, 'row-second', (row: any) => row.closed !== true, current)).id).toBe('row-new');
    });

    it('ទូរស័ព្ទពីរជំនួស claim ចាស់ដដែលព្រមគ្នា ➜ អ្នកទី ២ ចូលជួររបស់អ្នកទី ១', async () => {
        server[ROW_CLAIM] = 'row-gone';
        server['zoew_scan_history_cod_dod/row-gone'] = { id: 'row-gone', closed: true };
        beforeSecondCall = () => { server[ROW_CLAIM] = 'row-first'; server['zoew_scan_history_cod_dod/row-first'] = { id: 'row-first' }; };
        const target = await resolveScanRowTarget(coldSdk, db, { key: KEY, id: 'row-gone', mine: false }, 'row-second', (row: any) => row.closed !== true, current);
        expect(target.id).toBe('row-first');
        expect(server[ROW_CLAIM]).toBe('row-first');
    });

    it('claim ចាស់ត្រូវដោះចេញកណ្តាលទី ➜ claim ថ្មីចូល', async () => {
        server[ROW_CLAIM] = 'row-gone';
        server['zoew_scan_history_cod_dod/row-gone'] = { id: 'row-gone', closed: true };
        beforeSecondCall = () => { delete server[ROW_CLAIM]; };
        const target = await resolveScanRowTarget(coldSdk, db, { key: KEY, id: 'row-gone', mine: false }, 'row-new', (row: any) => row.closed !== true, current);
        expect(target).toEqual({ id: 'row-new', claim: { key: KEY, id: 'row-new', mine: true } });
    });
});

describe('«🗑️ លុបទាំងអស់» ៖ កំណត់ត្រាបញ្ចប់', () => {
    const PATH = 'zoew_clear_history_finalizations/item-1';
    it('ក្រោយលុបរួច ➜ កំណត់ត្រាបញ្ចប់មិននៅសល់លើ server', async () => {
        server[PATH] = { token: 'clear-a', finalizedAt: 1 };
        await clearClearHistoryFinalization('item-1', 'clear-a');
        expect(server).toEqual({});
    });
    it('កំណត់ត្រារបស់ការលុបផ្សេង ➜ នៅដដែល', async () => {
        server[PATH] = { token: 'clear-b', finalizedAt: 1 };
        await clearClearHistoryFinalization('item-1', 'clear-a');
        expect(server[PATH]).toEqual({ token: 'clear-b', finalizedAt: 1 });
    });
    it('គ្មានកំណត់ត្រា ➜ ចប់ធម្មតា', async () => {
        await clearClearHistoryFinalization('item-1', 'clear-a');
        expect(server).toEqual({});
    });
});

describe('ការដោះ Barcode ទម្រង់ចាស់', () => {
    it('កូនសោ `true` លើ server ➜ ត្រូវដោះពិត មិនមែន «រួច» ពី cache ទទេ', async () => {
        const key = barcodeRegistryKey('COLD0001')!;
        server['zoew_barcode_registry/' + key] = true;
        expect(await releaseRegistryKeys([key])).toBe(true);
        expect(server).toEqual({});
    });
    it('កូនសោដែលការស្កេនបច្ចុប្បន្នកាន់ ➜ មិនប៉ះ ហើយមិនប្រាប់ថាដោះរួច', async () => {
        const key = barcodeRegistryKey('COLD0002')!;
        const owner = { v: 2, intent: 'x', actorUid: 'cold-user', birth: 1 };
        server['zoew_barcode_registry/' + key] = owner;
        expect(await releaseRegistryKeys([key])).toBe(false);
        expect(server['zoew_barcode_registry/' + key]).toEqual(owner);
    });
});
