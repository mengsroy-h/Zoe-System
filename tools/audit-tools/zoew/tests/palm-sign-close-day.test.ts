import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setPartialBackendFixtureValue } from './helpers/backend-fixture';
import { acceptFixtureSession } from './helpers/accepted-session';
import { dataState, firebaseState, securityState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import { registerModalMeta, unregisterModalMeta } from '../../../../ZoeW/src/core/modals';
import { palmSignState } from '../../../../ZoeW/src/core/palm-sign-state';
import { pickupBarcodeKey } from '../../../../ZoeW/src/domain/pickup';
import { barcodeRegistryKey } from '../../../../ZoeW/src/domain/registry';
import { clearZtoPickupStatusStore } from '../../../../ZoeW/src/features/zto-status';
import { refreshShopBoundUi } from '../../../../ZoeW/src/features/lookup-config';
import { cancelZtoPalmSign, openZtoPalmSign, recheckZtoPalmSign } from '../../../../ZoeW/src/features/zto-palm-sign';
import { recordPalmSignResult } from '../../../../ZoeW/src/services/palm-sign-transport';
import { encryptLookupSecret } from '../../../../ZoeW/src/services/crypto';
import { closeModal } from '../../../../ZoeW/src/ui/modal';

vi.mock('../../../../ZoeW/src/services/palm-sign-camera', () => ({ palmSignLocation: { status: 'ready' }, subscribePalmSignLocation: vi.fn(() => () => {}),
    capturePalmSignPhoto: vi.fn(async () => ''), palmSignFramePhoto: vi.fn(() => ''), startPalmSignCamera: vi.fn(() => () => {}), startPalmSignLocation: vi.fn(() => () => {}) }));

const HISTORY = 'zoew_scan_history_cod_dod';
const COLLECTED = 'zoew_daily_collected_cod_dod';
const CODE = '77130500000740';
const NOW = Date.UTC(2026, 10, 25, 1, 4, 48);
const ARRIVED = Date.UTC(2026, 10, 23, 5, 47, 47);
const SIGNED_TEXT = '2026-11-24 13:07:51';
const SIGNED = Date.UTC(2026, 10, 24, 6, 7, 51);
const lab = { store: {} as Record<string, any> };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const TODAY = (stamp: number) => typeof stamp === 'number' && stamp >= NOW && stamp < NOW + 60000;
const clone = (v: any) => v === undefined ? null : JSON.parse(JSON.stringify(v));

function getPath(path: string) {
    let cur: any = lab.store;
    for (const p of path.split('/').filter(Boolean)) {
        if (!cur || typeof cur !== 'object' || !(p in cur)) return null;
        cur = cur[p];
    }
    return clone(cur);
}
function setPath(path: string, value: any) {
    const parts = path.split('/').filter(Boolean);
    let cur: any = lab.store;
    for (let i = 0; i < parts.length - 1; i++) {
        if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') {
            if (value === null || value === undefined) return;
            cur[parts[i]] = {};
        }
        cur = cur[parts[i]];
    }
    if (value === null || value === undefined) delete cur[parts[parts.length - 1]];
    else cur[parts[parts.length - 1]] = clone(value);
}
function makeFb() {
    return {
        getIdTokenResult: async () => ({ token: 'synthetic-identity' }),
        ref: (_db: unknown, path: string) => ({ path }),
        get: async (ref: any) => { await sleep(2); const v = getPath(ref.path); return { val: () => v, exists: () => v !== null }; },
        update: async (ref: any, payload: any) => { await sleep(2); for (const k of Object.keys(payload)) setPath(ref.path + '/' + k, payload[k]); return true; },
        set: async (ref: any, value: any) => { await sleep(2); setPath(ref.path, value); return true; },
        runTransaction: async (ref: any, fn: any) => {
            await sleep(2);
            const cur = getPath(ref.path);
            const next = fn(cur);
            if (next === undefined) return { committed: false, snapshot: { val: () => cur }, txOutcome: 'not-applied' };
            setPath(ref.path, next);
            const v = getPath(ref.path);
            return { committed: true, snapshot: { val: () => v }, txOutcome: 'committed' };
        },
        onValue: () => () => {},
        off: () => {},
        increment: (n: number) => n
    };
}

function seedOpenParcel(extra: Record<string, unknown> = {}) {
    const scanDate = getZoneDateKey(ARRIVED, 0);
    const item = { id: 'item1', phone: '012000740', scanDate, isClosed: false, createdAt: ARRIVED, cod: 3.92, dod: 0, price: 3.92, count: 1,
        barcode: CODE, time: '12:47:47 (' + scanDate + ')', isCalled: true,
        barcodes: [{ code: CODE, isClosed: false, cod: 3.92, dod: 0, isDeducted: false, isFromDeletion: false, createdAt: ARRIVED, ...extra }] };
    setPath(HISTORY + '/item1', item);
    setPath('zoew_barcode_registry/' + barcodeRegistryKey(CODE), true);
    dataState.scanHistory = [clone(item)];
    return item;
}
const serverBarcode = () => getPath(HISTORY + '/item1').barcodes.find((b: any) => b.code === CODE);
const collectedDays = () => Object.keys(getPath(COLLECTED) || {}).filter((day) => (getPath(COLLECTED + '/' + day) || {})[pickupBarcodeKey(CODE)]);
const statusReply = (extra: Record<string, unknown>) => vi.fn(async (_url: unknown, init: any) => {
    const body = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ success: true, barcode: body.barcode, stage: 'status', dispatched: true, ztoClosed: true, ...extra }), { status: 200 });
});

beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
    lab.store = {};
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('indexedDB', {});
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    appLocalStore.clear();
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: 'https://sign-day.firebaseio.com' }));
    clearZtoPickupStatusStore();
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    dataState.deletedItems = [];
    dataState.dailyRevenueData = {};
    dataState.monthlyRevenueData = {};
    dataState.dailyCollectedData = {};
    dataState.dailyPickupData = {};
    uiState.isModalOpen = false;
    uiState.toasts = [];
    firebaseState.authGeneration++;
    setPartialBackendFixtureValue(firebaseState, 'db', { signDay: true });
    setPartialBackendFixtureValue(firebaseState, 'fb', makeFb());
    setPartialBackendFixtureValue(firebaseState, 'auth', { currentUser: { uid: 'sign-day-user' } });
    firebaseState.firebaseConfig = { databaseURL: 'https://sign-day.firebaseio.com' };
    acceptFixtureSession();
    firebaseState.isDatabaseConnected = true;
    firebaseState.serverClockTrusted = true;
    firebaseState.serverTimeOffsetMs = 0;
    for (const [name, path] of [['dbRefHistory', HISTORY], ['dbRefDeleted', 'zoew_recently_deleted_cod_dod'],
        ['dbRefDailyRevenue', 'zoew_daily_revenue_cod_dod'], ['dbRefMonthlyRevenue', 'zoew_monthly_revenue_cod_dod'],
        ['dbRefDailyCollected', COLLECTED], ['dbRefDailyPickup', 'zoew_daily_pickup_cod_dod'],
        ['dbRefRegistry', 'zoew_barcode_registry']] as const) {
        (firebaseState as any)[name] = { path };
    }
    firebaseState.dbLivenessProbe = Promise.resolve(null) as any;
    securityState.appIsLocked = false;
    securityState.appLockVeiled = false;
    securityState.lookupSecretKey = await webcrypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']) as any;
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: window.location.origin + '/.netlify/functions/zto-order-detail?palm=1&barcode={barcode}',
        headerName: 'X-Zoe-Proxy-Key', headerValueEnc: await encryptLookupSecret('synthetic-proxy'), palmTokenEnc: await encryptLookupSecret('synthetic-session'),
        shop: 'https://sign-day.firebaseio.com' }));
    registerModalMeta('ztoPalmSignModal', {});
    palmSignState.busy = false;
    refreshShopBoundUi();
    vi.stubGlobal('confirm', () => true);
    vi.stubGlobal('alert', () => undefined);
    (window as any).ZoeErrors = { capture: () => {} };
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
    cancelZtoPalmSign();
    closeModal('ztoPalmSignModal');
    unregisterModalMeta('ztoPalmSignModal');
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete (window as any).ZoeErrors;
    firebaseState.dbLivenessProbe = null as any;
    firebaseState.serverClockTrusted = false;
    firebaseState.isDatabaseConnected = false;
    securityState.lookupSecretKey = null;
    firebaseState.authGeneration++;
    appLocalStore.clear();
});

async function tapSign() {
    openZtoPalmSign('item1', CODE);
    await vi.waitFor(() => expect(serverBarcode().isClosed).toBe(true));
    await vi.waitFor(() => expect(collectedDays()).toHaveLength(1));
    await sleep(150);
    expect(vi.mocked(fetch).mock.calls.map(([, init]) => JSON.parse(String((init as any)?.body)).stage)).toEqual(['status']);
}

describe('✍️ Sign on a barcode ZTO already signed earlier counts on the ZTO sign day', () => {
    it('owner report ៖ signed in ZTO yesterday 13:07 · tapped today 08:04 ➜ closedAt and «ចំណូលប្រចាំថ្ងៃ (តាមថ្ងៃយក)» on yesterday', async () => {
        seedOpenParcel();
        vi.stubGlobal('fetch', statusReply({ ztoSignedAt: SIGNED_TEXT }));
        await tapSign();
        expect(serverBarcode()).toMatchObject({ isClosed: true, closedAt: SIGNED });
        expect(getPath(HISTORY + '/item1')).toMatchObject({ isClosed: true, closedAt: SIGNED });
        expect(collectedDays()).toEqual([getZoneDateKey(SIGNED, 0)]);
        expect(collectedDays()).not.toContain(getZoneDateKey(NOW, 0));
    });

    it('🔄 recheck of a status-signed row not yet saved keeps the ZTO sign time it was told', async () => {
        seedOpenParcel();
        vi.stubGlobal('fetch', statusReply({ ztoClosed: false, dispatched: false }));
        openZtoPalmSign('item1', CODE);
        await vi.waitFor(() => expect(palmSignState.checked[CODE]).toBe(true));
        expect(serverBarcode().isClosed).toBe(false);
        palmSignState.results = [{ code: CODE, state: 'signed', saved: false, message: '', signedAt: SIGNED_TEXT } as any];
        await recheckZtoPalmSign();
        await vi.waitFor(() => expect(collectedDays()).toHaveLength(1));
        expect(serverBarcode()).toMatchObject({ isClosed: true, closedAt: SIGNED });
        expect(collectedDays()).toEqual([getZoneDateKey(SIGNED, 0)]);
    });

    it('reverse ៖ a reply without a sign time keeps the close on today', async () => {
        seedOpenParcel();
        vi.stubGlobal('fetch', statusReply({}));
        await tapSign();
        expect(serverBarcode().isClosed).toBe(true);
        expect(TODAY(serverBarcode().closedAt)).toBe(true);
        expect(collectedDays()).toEqual([getZoneDateKey(NOW, 0)]);
    });

    it('reverse ៖ a sign time before the barcode was restored is no evidence for it ➜ closes now', async () => {
        const restoredAt = SIGNED + 60 * 60 * 1000;
        seedOpenParcel({ restoredAt });
        vi.stubGlobal('fetch', statusReply({ ztoSignedAt: SIGNED_TEXT }));
        await tapSign();
        expect(serverBarcode().isClosed).toBe(true);
        expect(TODAY(serverBarcode().closedAt)).toBe(true);
    });

    it('reverse ៖ a sign time in the future, malformed or before the barcode existed is never used', async () => {
        const cases: [unknown, number][] = [['2026-11-25 23:00:00', NOW], ['yesterday', NOW], ['2026-11-24 25:07:51', NOW], ['2026-11-23 12:00:00', NOW],
            [0, NOW], [-5, NOW], [NOW + 1000, NOW], [Number.NaN, NOW], [{}, NOW],
            ['2026-11-24 13:07', Date.UTC(2026, 10, 24, 6, 7, 0)], [SIGNED, SIGNED], [SIGNED_TEXT, SIGNED]];
        for (const [signedAt, closedAt] of cases) {
            lab.store = {};
            seedOpenParcel();
            expect(await recordPalmSignResult('item1', CODE, () => true, undefined, signedAt as any)).toBe(true);
            await sleep(60);
            const stamp = serverBarcode().closedAt;
            expect({ signedAt, closedAt: closedAt === NOW && TODAY(stamp) ? NOW : stamp }).toEqual({ signedAt, closedAt });
        }
    });

    it('a row whose other barcode closed later keeps the latest stamp on the row', async () => {
        const later = NOW - 30 * 60 * 1000;
        const scanDate = getZoneDateKey(ARRIVED, 0);
        const item = { id: 'item1', phone: '012000740', scanDate, isClosed: false, createdAt: ARRIVED, cod: 7.84, dod: 0, price: 7.84, count: 2,
            barcode: CODE, time: '12:47:47 (' + scanDate + ')',
            barcodes: [{ code: CODE, isClosed: false, cod: 3.92, dod: 0, isDeducted: false, isFromDeletion: false, createdAt: ARRIVED },
                { code: '77130500000741', isClosed: true, closedAt: later, cod: 3.92, dod: 0, isDeducted: false, isFromDeletion: false, createdAt: ARRIVED }] };
        setPath(HISTORY + '/item1', item);
        dataState.scanHistory = [clone(item)];
        vi.stubGlobal('fetch', statusReply({ ztoSignedAt: SIGNED_TEXT }));
        await tapSign();
        expect(serverBarcode().closedAt).toBe(SIGNED);
        expect(getPath(HISTORY + '/item1')).toMatchObject({ isClosed: true, closedAt: later });
    });
});
