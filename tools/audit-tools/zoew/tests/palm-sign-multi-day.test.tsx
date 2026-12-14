import { setPartialBackendFixtureValue } from './helpers/backend-fixture';
import { acceptFixtureSession } from './helpers/accepted-session';
import { barcodeSignIdentity } from '../../../../ZoeW/src/domain/barcode';
import { createHash, webcrypto } from 'node:crypto';
import { capturePalmSignPhoto } from '../../../../ZoeW/src/services/palm-sign-camera';
import { act } from 'react';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { ZtoPalmSignModal } from '../../../../ZoeW/src/app/components/modals/ZtoPalmSignModal';
import { dataState, firebaseState, securityState } from '../../../../ZoeW/src/core/state';
import { resetServerClock } from '../../../../ZoeW/src/core/clock';
import { palmSignState } from '../../../../ZoeW/src/core/palm-sign-state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { modalIsOpen, registerModalMeta, unregisterModalMeta } from '../../../../ZoeW/src/core/modals';
import { refreshShopBoundUi } from '../../../../ZoeW/src/features/lookup-config';
import { openZtoPalmSign, submitZtoPalmSign, acceptPalmSignBarcode, setPalmSignName, palmSignProof } from '../../../../ZoeW/src/features/zto-palm-sign';
import { applyBarcodeCloseChange } from '../../../../ZoeW/src/features/barcode-ops';
import { encryptLookupSecret } from '../../../../ZoeW/src/services/crypto';
import { closeModal } from '../../../../ZoeW/src/ui/modal';
import { runPalmSignOutbox, refreshPalmSignQueue, palmSignOutboxState } from '../../../../ZoeW/src/features/palm-sign-outbox';
import { openSignJob } from '../../../../ZoeW/src/services/palm-sign-outbox-store';
import { mount, unmount } from './native/react-harness';

const disk = vi.hoisted(() => ({ rows: new Map<string, any>() }));
vi.mock('../../../../ZoeW/src/services/palm-sign-outbox-store', async original => ({ ...await original<any>(),
    listSignJobs: vi.fn(async owner => [...disk.rows.values()].filter(row => row.owner === owner).map(row => ({ ...row }))),
    addSignJob: vi.fn(async (row, current) => { if (!current() || disk.rows.has(row.id)) return false; disk.rows.set(row.id, { ...row }); return true; }),
    replaceSignJob: vi.fn(async (previous, next, current) => { const row = disk.rows.get(previous.id); if (!current() || !row || row.revision !== previous.revision) return false; if (next) disk.rows.set(next.id, { ...next }); else disk.rows.delete(previous.id); return true; })
}));

const stopLocation = vi.fn();
vi.mock('../../../../ZoeW/src/services/palm-sign-camera', () => ({ palmSignLocation: { status: 'ready' }, subscribePalmSignLocation: vi.fn(() => () => {}), capturePalmSignPhoto: vi.fn(async () => PHOTO), palmSignFramePhoto: vi.fn(() => PHOTO), startPalmSignCamera: vi.fn(() => () => {}),
    startPalmSignLocation: vi.fn(() => stopLocation) }));

vi.mock('../../../../ZoeW/src/features/barcode-ops', () => ({
    openViewListModal: () => {}, removeSingleBarcode: async () => 'failed', toggleIndividualBarcodeClose: async () => false,
    openEditBarcodePriceModal: () => {}, closeEditBarcodeModal: () => {}, saveEditedBarcodePrice: () => {},
    applyBarcodeCloseChange: vi.fn(async () => true)
}));
const CODE = '77130500000012';
const SECOND = '77130500000013';
const PHOTO = '/9j/AAECAwQF/9k=';
const REQUEST = '12345678-1234-4234-8234-123456789012';
let config: any;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let reservationRequests = new WeakSet<object>();
const sentReceipts = new Set<string>();
const warningReceipts = new Set<string>();
function installFetch(mock: ReturnType<typeof vi.fn>) {
    const network = mock.getMockImplementation() as (...args: any[]) => unknown;
    mock.mockImplementation(async (url, init) => {
        const body = JSON.parse(String(init?.body));
        const identity = body.barcode + '|' + body.requestId;
        if (body.stage === 'receipt-status' && body.reservationProtocol === 'original-reservation-v1'
            && (!sentReceipts.has(identity) || body.confirmationToken && warningReceipts.has(identity))) {
            reservationRequests.add(init);
            return json({ code: 'ZTO_PALM_SIGN_RESUME_READY', stage: 'receipt', barcode: body.barcode, requestId: body.requestId,
                photoProtocol: body.photoProtocol, originalSHA256: body.originalSHA256, originalFingerprint: body.originalFingerprint,
                reservationProtocol: body.reservationProtocol, reservationOwner: body.reservationOwner || 'owner-' + identity,
                reservationToken: 'reservation-' + identity }, 409);
        }
        if (body.stage === 'receipt') { sentReceipts.add(identity); warningReceipts.delete(identity); }
        const response = await network(url, init);
        if (body.stage === 'receipt' && response instanceof Response
            && (await response.clone().json().catch(() => null))?.code === 'ZTO_PALM_SIGN_CONFIRM_REQUIRED') warningReceipts.add(identity);
        return response;
    });
    vi.stubGlobal('fetch', mock);
}

const signed = (code = CODE) => {
    const sent = vi.mocked(fetch).mock.calls.map(([, init]) => { try { return JSON.parse(String(init?.body)); } catch { return {}; } }).reverse().find(body => body.barcode === code) || {};
    const requestId = sent.requestId || palmSignState.requestId;
    return json({ success: true, barcode: code, ztoClosed: true, stage: 'receipt', requestId, photoAccepted: true,
        photoProof: { protocol: 'original-sha256-v1', barcode: code, requestId, originalSHA256: createHash('sha256').update(Buffer.from(sent.photo || PHOTO, 'base64')).digest('hex'), verified: true } });
};
async function queuedJobs() { return Promise.all([...disk.rows.values()].map(row => openSignJob(row, securityState.lookupSecretKey!))); }
function settledRow(row: any, job: any) {
    const item = dataState.scanHistory.find(value => value.id === job.itemId);
    const barcode = item?.barcodes?.find(value => value.code === job.code);
    const changed = !barcode || barcodeSignIdentity(item, barcode) !== job.parcelIdentity;
    return !row.leaseUntil && (job.phase !== 'queued' || row.due > 0) || changed && job.phase === 'confirmed';
}
async function pollQueue() {
    await vi.waitFor(() => { for (const row of disk.rows.values()) expect(row.leaseUntil).toBe(0); });
    for (const row of disk.rows.values()) row.due = 0;
    await runPalmSignOutbox();
    await vi.waitFor(async () => { const rows = [...disk.rows.values()]; const jobs = await queuedJobs(); expect(jobs.every((job, i) => settledRow(rows[i], job))).toBe(true); });
    await refreshPalmSignQueue();
}
const submit = async (codes = [CODE]) => {
    const alreadyQueued = !modalIsOpen('ztoPalmSignModal') || codes.every(code => palmSignState.results.some(row => row.code === code && row.state === 'queued'));
    const generation = firebaseState.authGeneration;
    const db = firebaseState.db;
    const key = securityState.lookupSecretKey;
    const shop = appLocalStore.getItem('zoew_firebase_config');
    const cfg = appLocalStore.getItem('zoew_lookup_api_config');
    await submitZtoPalmSign(codes);
    if (alreadyQueued || !disk.rows.size) return;
    await vi.waitFor(async () => {
        if (generation !== firebaseState.authGeneration || db !== firebaseState.db || key !== securityState.lookupSecretKey || shop !== appLocalStore.getItem('zoew_firebase_config') || cfg !== appLocalStore.getItem('zoew_lookup_api_config')) return;
        const rows = [...disk.rows.values()];
        const jobs = await Promise.all(rows.map(row => openSignJob(row, key!)));
        expect(jobs.every((job, index) => settledRow(rows[index], job))).toBe(true);
    });
    await refreshPalmSignQueue();
};
const closeCalls = () => vi.mocked(applyBarcodeCloseChange).mock.calls;
const bodies = () => vi.mocked(fetch).mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
beforeEach(async () => {
    disk.rows.clear(); sentReceipts.clear(); warningReceipts.clear(); reservationRequests = new WeakSet<object>();
    vi.stubGlobal('indexedDB', {});
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    vi.mocked(capturePalmSignPhoto).mockReset().mockResolvedValue(PHOTO);
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('confirm', vi.fn(() => false));
    appLocalStore.clear();
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: 'https://sign-shop.firebaseio.com' }));
    firebaseState.authGeneration++;
    setPartialBackendFixtureValue(firebaseState, "db", {});
    setPartialBackendFixtureValue(firebaseState, "fb", { getIdTokenResult: async () => ({ token: 'synthetic-identity' }) });
    setPartialBackendFixtureValue(firebaseState, "auth", { currentUser: { uid: 'audit-user' } });
    firebaseState.firebaseConfig = { databaseURL: 'https://sign-shop.firebaseio.com' };
    acceptFixtureSession();
    securityState.appIsLocked = false; securityState.appLockVeiled = false;
    securityState.lookupSecretKey = await webcrypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']) as any;
    config = { enabled: true, url: window.location.origin + '/.netlify/functions/zto-order-detail?palm=1&barcode={barcode}',
        headerName: 'X-Zoe-Proxy-Key', headerValueEnc: await encryptLookupSecret('synthetic-proxy'), palmTokenEnc: await encryptLookupSecret('synthetic-session'), shop: 'https://sign-shop.firebaseio.com' };
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify(config));
    dataState.scanHistory = [{ id: 'item1', phone: '012345678', isClosed: false, barcodes: [{ code: CODE, isClosed: false }, { code: SECOND, isClosed: false }] }];
    registerModalMeta('ztoPalmSignModal', {});
    palmSignState.busy = false;
    vi.mocked(applyBarcodeCloseChange).mockReset().mockResolvedValue(true);
    act(() => refreshShopBoundUi());
    installFetch(vi.fn(async (_url, init) => { const body = JSON.parse(String(init?.body)); if (body.stage === 'status') return json({ success: true, barcode: body.barcode, stage: 'status', dispatched: false, ztoClosed: false }); return body.stage === 'dispatch'
        ? json({ success: true, barcode: body.barcode, stage: 'dispatch', ztoClosed: false, dispatchProof: 'proof-' + body.barcode }) : signed(body.barcode); }));
});
afterEach(async () => {
    resetServerClock();
    firebaseState.authGeneration++; securityState.lookupSecretKey = null;
    await runPalmSignOutbox();
    act(() => closeModal('ztoPalmSignModal'));
    unmount();
    unregisterModalMeta('ztoPalmSignModal');
    vi.unstubAllGlobals();
    securityState.lookupSecretKey = null;
    vi.restoreAllMocks();
});

const PHONE = '012345678';
const OLD_A = '77130500000021';
const OLD_B = '77130500000022';
const OLDER = '77130500000031';
const OTHER_PHONE = '77130500000041';
const NO_PHONE = '77130500000051';
const CLOSED_OLD = '77130500000061';
const DAY = 86400000;
const NOW = 1781400000000;
function multiDayHistory() {
    dataState.scanHistory = [
        { id: 'item1', phone: PHONE, scanDate: '2026-12-14', createdAt: NOW, isClosed: false, barcodes: [{ code: CODE, isClosed: false }, { code: SECOND, isClosed: false }] },
        { id: 'item3', phone: PHONE, scanDate: '2026-12-09', createdAt: NOW - 5 * DAY, isClosed: false, barcodes: [{ code: OLDER, isClosed: false }] },
        { id: 'item2', phone: PHONE, scanDate: '2026-12-12', createdAt: NOW - 2 * DAY, isClosed: false, barcodes: [{ code: OLD_A, isClosed: false }, { code: OLD_B, isClosed: true, closedAt: NOW - DAY }] },
        { id: 'item4', phone: '098765432', scanDate: '2026-12-12', createdAt: NOW - 2 * DAY, isClosed: false, barcodes: [{ code: OTHER_PHONE, isClosed: false }] },
        { id: 'item5', phone: 'គ្មានលេខ', scanDate: '2026-12-13', createdAt: NOW - DAY, isClosed: false, barcodes: [{ code: NO_PHONE, isClosed: false }] },
        { id: 'item6', phone: PHONE, scanDate: '2026-12-11', createdAt: NOW - 3 * DAY, isClosed: true, barcodes: [{ code: CLOSED_OLD, isClosed: true, closedAt: NOW - DAY }] }
    ];
}
async function openRow(itemId = 'item1', barcode?: string) {
    openZtoPalmSign(itemId, barcode);
    await vi.waitFor(() => expect(palmSignState.checking).toBe(false));
}
async function scanAll(codes: string[]) {
    setPalmSignName('សុខា');
    for (const code of codes) acceptPalmSignBarcode(code, PHOTO);
    await vi.waitFor(() => expect(codes.every((code) => !!palmSignProof(code))).toBe(true));
}

it('Sign ពីជួរថ្ងៃនេះ នាំកញ្ចប់បើកនៃលេខដដែលពីថ្ងៃផ្សេងចូលផង · ថ្ងៃថ្មីមុន · មិនយកលេខផ្សេង គ្មានលេខ ឬកញ្ចប់បិទ', async () => {
    multiDayHistory();
    await openRow();
    expect(palmSignState.codes).toEqual([CODE, SECOND, OLD_A, OLDER]);
    expect(palmSignState.itemOf).toEqual({ [CODE]: 'item1', [SECOND]: 'item1', [OLD_A]: 'item2', [OLDER]: 'item3' });
    expect([CODE, SECOND, OLD_A, OLDER].every((code) => palmSignState.checked[code])).toBe(true);
    expect(bodies().filter((body) => body.stage === 'status').map((body) => body.barcode).sort()).toEqual([CODE, SECOND, OLD_A, OLDER].sort());
});

it('Sign កញ្ចប់ច្រើនថ្ងៃម្តង៖ ការងារនីមួយៗចងនឹងជួររបស់វា ហើយបិទក្នុងជួររបស់វា', async () => {
    multiDayHistory();
    await openRow();
    vi.mocked(fetch).mockClear();
    palmSignState.requestId = REQUEST;
    await scanAll([CODE, SECOND, OLD_A, OLDER]);
    await submit([CODE, SECOND, OLD_A, OLDER]);
    const jobs = await queuedJobs();
    expect(Object.fromEntries(jobs.map((job) => [job.code, job.itemId]))).toEqual({ [CODE]: 'item1', [SECOND]: 'item1', [OLD_A]: 'item2', [OLDER]: 'item3' });
    expect(modalIsOpen('ztoPalmSignModal')).toBe(false);
    await pollQueue();
    expect(closeCalls().map((call) => [call[0], call[1]]).sort()).toEqual([['item1', CODE], ['item1', SECOND], ['item2', OLD_A], ['item3', OLDER]].sort());
});

it('កញ្ចប់ថ្ងៃផ្សេងដែលមិនបានស្កេន មិនរារាំងការបិទផ្ទាំង ហើយមិន Sign', async () => {
    multiDayHistory();
    await openRow();
    palmSignState.requestId = REQUEST;
    await scanAll([CODE, SECOND, OLD_A]);
    await submit([CODE, SECOND, OLD_A]);
    expect(modalIsOpen('ztoPalmSignModal')).toBe(false);
    const jobs = await queuedJobs();
    expect(jobs.map((job) => job.code).sort()).toEqual([CODE, SECOND, OLD_A].sort());
    expect(bodies().some((body) => body.barcode === OLDER && body.stage !== 'status')).toBe(false);
});

it('កញ្ចប់ជួរថ្ងៃនេះមិនទាន់ស្កេន៖ ផ្ទាំងនៅបើក ទោះកញ្ចប់ថ្ងៃផ្សេង Sign រួច', async () => {
    multiDayHistory();
    await openRow();
    palmSignState.requestId = REQUEST;
    await scanAll([CODE, OLD_A]);
    await submit([CODE, OLD_A]);
    expect(modalIsOpen('ztoPalmSignModal')).toBe(true);
});

it('Sign ពីបញ្ជី Barcode (មួយកញ្ចប់) នៅតែមួយកញ្ចប់ដូចមុន', async () => {
    multiDayHistory();
    await openRow('item1', CODE);
    expect(palmSignState.codes).toEqual([CODE]);
});

it('ជួរថ្ងៃផ្សេងដែលកំពុងមានប្រតិបត្តិការ ឬកញ្ចប់ដែលមានការងារ Sign រង់ចាំរួច មិននាំចូល', async () => {
    multiDayHistory();
    (dataState.scanHistory[2] as any).barcodes[0].trashClaim = 'claim-token';
    (dataState.scanHistory[2] as any).barcodes[0].trashClaimAt = Date.now();
    dataState.scanHistory.push({ id: 'item7', phone: PHONE, scanDate: '2026-12-10', createdAt: NOW - 4 * DAY, isClosed: false, scanPending: { op: 'x' }, barcodes: [{ code: '77130500000071', isClosed: false }] } as any);
    dataState.scanHistory.push({ id: 'item8', phone: PHONE, scanDate: '2026-12-08', createdAt: NOW - 6 * DAY, isClosed: false, restoreClaimId: 'trash1', barcodes: [{ code: '77130500000081', isClosed: false }] } as any);
    palmSignOutboxState.rows = [{ id: 'job-older', code: OLDER, message: '', phase: 'queued', busy: false }];
    try {
        await openRow();
        expect(palmSignState.codes).toEqual([CODE, SECOND]);
    } finally { palmSignOutboxState.rows = []; }
});

it('ផ្ទាំង Sign បង្ហាញក្រុមតាមថ្ងៃ ពេលមានកញ្ចប់ច្រើនថ្ងៃ', async () => {
    multiDayHistory();
    mount(<ZtoPalmSignModal />);
    await act(async () => { await openRow(); });
    const groups = [...document.querySelectorAll('.palm-sign-day')].map((el) => el.textContent || '');
    expect(groups).toHaveLength(3);
    expect(groups[0]).toContain('2026-12-14');
    expect(groups[1]).toContain('2026-12-12');
    expect(groups[2]).toContain('2026-12-09');
});

it('ជួរ «គ្មានលេខ» មិននាំជួរ «គ្មានលេខ» ផ្សេងចូល', async () => {
    multiDayHistory();
    dataState.scanHistory.push({ id: 'item9', phone: 'គ្មានលេខ', scanDate: '2026-12-11', createdAt: NOW - 3 * DAY, isClosed: false, barcodes: [{ code: '77130500000091', isClosed: false }] } as any);
    await openRow('item5');
    expect(palmSignState.codes).toEqual([NO_PHONE]);
});
