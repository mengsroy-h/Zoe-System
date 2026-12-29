import { acceptFixtureSession } from './helpers/accepted-session';
import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
import { createScanMemorySdk } from './helpers/scan-memory-sdk';
/**
 * Guard (list, failed before the fix) — `fetchZtoListAllPages()` skips a sign-companion page whose existence is learned
 * only after the arrival page of the same number was already read without `withSigned`.
 * Arrival list: 3 pages (known). Sign companion: page 1 full with pages unknown (`signedPages` 2), page 2
 * (answered beside arrival page 2) reveals a 3rd sign page. Arrival page 3 was already fetched plain in the
 * same round, so the next round starts sign pages at max(last arrival, read sign) + 1 = 4 ➜ sign page 3 is
 * never requested, yet `signedState` comes back 'ok' (a partial sign read reported complete).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { dataState, firebaseState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import { fetchZtoListAllPages } from '../../../../ZoeW/src/features/zto-list-sync';
import { clearZtoPickupStatusStore } from '../../../../ZoeW/src/features/zto-status';

const NOW = Date.UTC(2026, 9, 6, 3, 0, 0);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const row = (barcode: string, extra: any = {}) => Object.assign({ barcode, phone: '0960007345', cod: 2.5, dod: 0, at: '2026-10-05 09:00:00', ztoClosed: null, skip: '' }, extra);

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    vi.setSystemTime(new Date(NOW));
    appLocalStore.clear();
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, fastMode: true,
        url: window.location.origin + '/.netlify/functions/zto-order-detail?barcode={barcode}' }));
    appLocalStore.setItem('zoew_zto_listsync_v1', '1');
    clearCustomerDataTableCache();
    clearZtoPickupStatusStore();
    ztoState.ztoStatusInFlight = false;
    ztoState.ztoListSyncInFlight = false;
    ztoState.ztoListSyncResult = null;
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    uiState.isModalOpen = false;
    uiState.toasts = [];
    viewState.ztoListSyncNote = '';
    firebaseState.authGeneration++;
    const options = { databaseURL: 'https://zto-sync-fixture.firebaseio.com' };
    firebaseState.auth = { currentUser: { uid: 'audit-user' }, app: { options } } as any;
    firebaseState.db = { audit: true, app: { options } } as any;
    firebaseState.isInitializingFirebase = false;
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify(options));
    firebaseState.firebaseConfig = options as any;
    acceptFixtureSession();
    firebaseState.fb = createScanMemorySdk('audit-token').sdk as any;
    resetServerClock(); acceptServerClockOffset(1, { epochMs: NOW, wallMs: Date.now(), monotonicMs: performance.now() } as any, false);
    firebaseState.sessionExpiryCheck = 'live';
    for (const name of ['ztoListSyncFrom', 'ztoListSyncTo'] as const) {
        const input = document.createElement('input');
        input.value = name === 'ztoListSyncFrom' ? '2026-10-03' : '2026-10-06';
        refTo(name)(input);
    }
    vi.stubGlobal('confirm', () => true);
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    appLocalStore.clear();
    refTo('ztoListSyncFrom')(null);
    refTo('ztoListSyncTo')(null);
});


describe('guard ៖ sign companion grows after arrival pages were read plain', () => {
    it('every sign page is read, or the sign state is not reported complete', async () => {
        const asked: string[] = [];
        const ok = (body: any) => Promise.resolve(json(Object.assign({ success: true, list: true, enabled: true }, body)));
        vi.stubGlobal('fetch', vi.fn((url: string) => {
            const q = new URL(url).searchParams;
            const page = Number(q.get('page'));
            if (q.get('returned') === '1') return ok({ kind: 'returned', rows: [], returned: null, returnedOk: false });
            if (q.get('sent') === '1') return ok({ kind: 'sent', rows: [], sent: null, sentOk: false });
            const mode = q.get('signed') === '1' ? 'signed' : (q.get('withSigned') === '1' ? 'withSigned' : 'plain');
            asked.push(mode + ':' + page);
            if (mode === 'signed') return ok({ kind: 'signed', rows: [], signed: ['ZTSIGNPAGE03'], signedOk: true, pages: 3, total: 3 });
            const arrival = { rows: [row('ZTARRIVE000' + page)], pages: 3, total: 3 };
            if (mode === 'plain') return ok(arrival);
            if (page === 1) return ok({ ...arrival, signed: ['ZTSIGNPAGE01'], signedOk: true, signedPages: 2, signedPagesUnknown: true });
            return ok({ ...arrival, signed: ['ZTSIGNPAGE02'], signedOk: true, signedPages: 3, signedPagesUnknown: true });
        }));
        const cfg = JSON.parse(appLocalStore.getItem('zoew_lookup_api_config')!);
        const out: any = await fetchZtoListAllPages(cfg, '2026-10-03', '2026-10-06');
        expect(out.rows.length, 'precondition: 3 arrival pages read').toBe(3);
        expect(asked.slice().sort(), 'requests made').toContain('withSigned:2');
        const complete = out.signedState === 'ok';
        expect({ signedState: out.signedState, hasPage3Sign: out.signed.includes('ZTSIGNPAGE03') },
            'sign page 3 exists (page 2 said so) ➜ read it, or never call the sign read complete')
            .toEqual(complete ? { signedState: 'ok', hasPage3Sign: true } : { signedState: out.signedState, hasPage3Sign: false });
        expect(complete && !out.signed.includes('ZTSIGNPAGE03'), 'asked: ' + asked.join(',')).toBe(false);
    });
});

describe('guard ៖ every sign page is requested exactly once and a signed-only tail keeps the read going', () => {
    const ok = (body: any) => Promise.resolve(json(Object.assign({ success: true, list: true, enabled: true, maxPages: 20 }, body)));
    const run = async (answer: (mode: string, page: number) => any) => {
        const asked: string[] = [];
        vi.stubGlobal('fetch', vi.fn((url: string) => {
            const q = new URL(url).searchParams;
            const page = Number(q.get('page'));
            if (q.get('returned') === '1') return ok({ kind: 'returned', rows: [], returned: null, returnedOk: false });
            if (q.get('sent') === '1') return ok({ kind: 'sent', rows: [], sent: null, sentOk: false });
            const mode = q.get('signed') === '1' ? 'signed' : (q.get('withSigned') === '1' ? 'withSigned' : 'plain');
            asked.push(mode + ':' + page);
            return ok(answer(mode, page));
        }));
        const cfg = JSON.parse(appLocalStore.getItem('zoew_lookup_api_config')!);
        const out: any = await fetchZtoListAllPages(cfg, '2026-10-03', '2026-10-06');
        const signReads = new Map<number, number>();
        asked.filter((a) => !a.startsWith('plain:')).forEach((a) => {
            const page = Number(a.split(':')[1]);
            signReads.set(page, (signReads.get(page) || 0) + 1);
        });
        return { out, asked, signReads };
    };

    it('arrival and sign lists both 3 known pages ➜ each sign page rides one request only', async () => {
        const { out, asked, signReads } = await run((mode, page) => {
            if (mode === 'signed') return { kind: 'signed', rows: [], signed: ['ZTSIGNKNOWN' + page], signedOk: true, pages: 3, total: 3 };
            const arrival = { rows: [row('ZTARRIVEK00' + page)], pages: 3, total: 3 };
            return mode === 'plain' ? arrival : { ...arrival, signed: ['ZTSIGNKNOWN' + page], signedOk: true, signedPages: 3 };
        });
        expect(out.rows.length, 'precondition: 3 arrival pages read').toBe(3);
        expect({ signedState: out.signedState, signed: out.signed.slice().sort(), reads: [...signReads.entries()].sort() },
            'asked: ' + asked.join(','))
            .toEqual({ signedState: 'ok', signed: ['ZTSIGNKNOWN1', 'ZTSIGNKNOWN2', 'ZTSIGNKNOWN3'], reads: [[1, 1], [2, 1], [3, 1]] });
    });

    it('a metaless sign list longer than the arrival list ➜ the signed-only last page decides the continuation', async () => {
        const { out, asked, signReads } = await run((mode, page) => {
            if (mode === 'signed') {
                return page === 3
                    ? { kind: 'signed', rows: [], signed: ['ZTSIGNTAIL3'], signedOk: true, pages: 4, total: 0, pagesUnknown: true }
                    : { kind: 'signed', rows: [], signed: ['ZTSIGNTAIL' + page], signedOk: true, pages: page, total: 0 };
            }
            const arrival = { rows: [row('ZTARRIVET00' + page)], pages: 2, total: 2 };
            return mode === 'plain' ? arrival : { ...arrival, signed: ['ZTSIGNTAIL' + page], signedOk: true, signedPages: 3, signedPagesUnknown: true };
        });
        expect(out.rows.length, 'precondition: 2 arrival pages read').toBe(2);
        expect({ signedState: out.signedState, signed: out.signed.slice().sort(), reads: [...signReads.entries()].sort() },
            'sign page 3 (signed-only) says a 4th page exists ➜ read it: ' + asked.join(','))
            .toEqual({ signedState: 'ok', signed: ['ZTSIGNTAIL1', 'ZTSIGNTAIL2', 'ZTSIGNTAIL3', 'ZTSIGNTAIL4'], reads: [[1, 1], [2, 1], [3, 1], [4, 1]] });
    });
});
