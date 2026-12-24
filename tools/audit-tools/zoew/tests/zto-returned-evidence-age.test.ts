import { acceptFixtureSession } from './helpers/accepted-session';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState, ztoState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { pickupBarcodeKey } from '../../../../ZoeW/src/domain/pickup';
import { removeReturnedZtoBarcodes } from '../../../../ZoeW/src/features/zto-returned';
import { ZTO_FINAL_RETURNED_TTL_MS, applyZtoFinalMarks, collectZtoFinalTargets, noteZtoReturnedEvidence, pruneZtoReturnedEvidence, resetZtoFinalMarks,
    trashRestoreBlockOf, ztoReturnedEvidence } from '../../../../ZoeW/src/features/zto-final-marks';
import { ZTO_OPEN_RECHECK_MS, clearZtoPickupStatusStore, runZtoStatusSweep, ztoPickupStatus } from '../../../../ZoeW/src/features/zto-status';

// A ZTO return (-710) removes the barcode at once (scenario 8b, money deducted) and its trash copy becomes 🔒 «ត្រឡប់» only
// through the `ztoReturnedAt` stamp written from the device's return evidence. The evidence lives ZTO_FINAL_RETURNED_TTL_MS
// from the moment ZoeW learned it ⛔ never from the return scan time: a return seen after an overnight or weekend gap (the
// sweep widens to 7–30 days · the list pull reads up to 31 days) would be dropped at once and the trash would stay restorable.

const h = { claims: [] as any[] };
const NOW = Date.UTC(2026, 9, 10, 3, 0, 0);
const DAY = 24 * 60 * 60 * 1000;

function openItem(id: string, code: string) {
    return { id, phone: '0960007345', scanDate: '2026-10-04', createdAt: NOW - 6 * DAY, isClosed: false, cod: 5, dod: 0, count: 1,
        barcode: code, barcodes: [{ code, isClosed: false, cod: 5, dod: 0, createdAt: NOW - 6 * DAY }] };
}

function returnedTrash(id: string, code: string) {
    return { ...openItem(id, code), trashReason: 'returned', isFromDeletion: false, deletedAt: NOW, trashMode: 'cookie',
        barcodes: [{ code, isClosed: false, cod: 5, dod: 0, createdAt: NOW - 6 * DAY, isDeducted: true }] };
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
    appLocalStore.clear();
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, fastMode: true,
        url: window.location.origin + '/.netlify/functions/zto-order-detail?barcode={barcode}' }));
    clearZtoPickupStatusStore();
    resetZtoFinalMarks();
    h.claims.length = 0;
    firebaseState.serverTimeOffsetMs = 0;
    firebaseState.serverClockTrusted = true;
    firebaseState.isDatabaseConnected = true;
    firebaseState.db = { name: 'guard-db' } as any;
    firebaseState.fb = {
        ref: (_db: unknown, path: string) => ({ path }),
        runTransaction: (ref: { path: string }, fn: (cur: any) => any) => {
            const id = ref.path.split('/').pop();
            const cur = dataState.scanHistory.find((i: any) => i && i.id === id);
            h.claims.push({ path: ref.path, result: cur ? fn(JSON.parse(JSON.stringify(cur))) : 'no-item' });
            return new Promise(() => {});
        }
    } as any;
    firebaseState.auth = { currentUser: { uid: 'u' }, app: { options: { databaseURL: 'https://guard.firebaseio.com' } } } as any;
    (firebaseState as any).firebaseConfig = { databaseURL: 'https://guard.firebaseio.com' };
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify(firebaseState.firebaseConfig));
    acceptFixtureSession();
    ztoState.ztoTrashMode = { state: 'ok', palmAt: 0, cookieAt: NOW, shop: '' } as any;
});

afterEach(() => {
    vi.useRealTimers();
    appLocalStore.clear();
    firebaseState.db = null as any;
    firebaseState.fb = null as any;
});

describe('ZTO return evidence age vs the 🔒 «ត្រឡប់» stamp', () => {
    for (const [label, at, ageDays] of [['control: return scanned 1 day ago', '2026-10-09 10:00:00', 1],
        ['return scanned 4 days ago (seen after an overnight or weekend gap)', '2026-10-06 10:00:00', 4]] as const) {
        it(label, async () => {
            const code = 'ZTRG' + ageDays + '00001';
            dataState.scanHistory = [openItem('h' + ageDays, code)];
            expect(removeReturnedZtoBarcodes([{ barcode: code, at }], dataState.scanHistory)).toBe(1);
            // Wait for the asynchronous trash-claim start before inspecting the transaction witness.
            await Promise.resolve();
            expect(h.claims.map((c) => [c.path, (c.result?.barcodes || []).map((b: any) => [b.code, typeof b.trashClaim])]), 'the abandon claim takes the whole item')
                .toEqual([['zoew_scan_history_cod_dod/h' + ageDays, [[code, 'string']]]]);
            dataState.scanHistory = [];
            const trash = returnedTrash('h' + ageDays, code);
            dataState.deletedItems = [trash];
            const target = collectZtoFinalTargets().find((t) => t.trash && t.path.endsWith('/h' + ageDays));
            const stamped = target ? applyZtoFinalMarks(JSON.parse(JSON.stringify(trash)), target.wanted, true) : undefined;
            expect({ evidence: ztoReturnedEvidence.has(pickupBarcodeKey(code)), block: trashRestoreBlockOf(stamped || trash) })
                .toEqual({ evidence: true, block: 'returned' });
            expect((stamped || trash).barcodes[0].ztoReturnedAt, 'the stamp keeps the return scan time').toBeLessThan(NOW - (ageDays - 1) * DAY);
        });
    }

    it('evidence leaves the device ZTO_FINAL_RETURNED_TTL_MS after ZoeW learned it (bounded in time)', () => {
        noteZtoReturnedEvidence('ZTRG900001', NOW - 10 * DAY);
        expect(ztoReturnedEvidence.has(pickupBarcodeKey('ZTRG900001'))).toBe(true);
        vi.setSystemTime(new Date(NOW + ZTO_FINAL_RETURNED_TTL_MS - 1000));
        pruneZtoReturnedEvidence();
        expect(ztoReturnedEvidence.has(pickupBarcodeKey('ZTRG900001'))).toBe(true);
        vi.setSystemTime(new Date(NOW + ZTO_FINAL_RETURNED_TTL_MS + 1000));
        pruneZtoReturnedEvidence();
        expect(ztoReturnedEvidence.has(pickupBarcodeKey('ZTRG900001'))).toBe(false);
    });
});

describe('Palm ៖ ធាតុធុងសំរាម «ត្រឡប់» (ច្បាប់ ៨ ថ្ងៃ) បាន 🔒 ពីការអាន status=1 ម៉ោងម្តង (Cookie អានបញ្ជីត្រឡប់)', () => {
    const PALM_URL = '/.netlify/functions/zto-order-detail?palm=1&barcode={barcode}';
    let asked: string[] = [];
    let reply: any = null;
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

    function palmSetup(code: string) {
        appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, fastMode: true, url: window.location.origin + PALM_URL }));
        asked = [];
        vi.stubGlobal('fetch', vi.fn(async (u: string) => {
            const parsed = new URL(String(u));
            if (parsed.searchParams.get('list') === '1') return json({ success: false, list: true, enabled: false, code: 'ZTO_LIST_NOT_CONFIGURED', reason: 'signed:off' });
            if (parsed.searchParams.get('status') === '1') asked.push(decodeURIComponent(parsed.searchParams.get('barcode') || ''));
            return json(reply);
        }));
        ztoState.ztoStatusLastSweepAt = 0;
        ztoState.ztoStatusInFlight = false;
        ztoState.ztoStatusFailStreak = 0;
        ztoState.ztoSignedSweepAt = 0;
        const trash = { ...returnedTrash('p8', code), trashMode: 'palm', deletedAt: NOW - 60 * 60000 };
        dataState.scanHistory = [];
        dataState.deletedItems = [trash];
        return trash;
    }

    afterEach(() => { vi.unstubAllGlobals(); dataState.deletedItems = []; });

    it('ZTO ស្កេនត្រឡប់ `-710` ក្រោយការដក ➜ ត្រា `ztoReturnedAt` ➜ 🔒 · សួរម្តងក្នុងមួយម៉ោង', async () => {
        const code = 'ZTRP800001';
        const trash = palmSetup(code);
        reply = { success: true, found: true, barcode: code, provider: 'zto-palm', ztoClosed: false, ztoArrivalAt: '2026-10-04 09:00:00', ztoReturnedAt: '2026-10-10 09:30:00' };
        await runZtoStatusSweep(false);
        expect(asked, 'Palm asks the trash «ត្រឡប់» barcode').toEqual([code]);
        const target = collectZtoFinalTargets().find((t) => t.trash && t.path === 'zoew_recently_deleted_cod_dod/p8');
        expect(target?.wanted[pickupBarcodeKey(code)]?.returned, 'return evidence reaches the stamp writer').toBeGreaterThan(0);
        const stamped = applyZtoFinalMarks(JSON.parse(JSON.stringify(trash)), target!.wanted, true);
        expect(trashRestoreBlockOf(stamped || trash)).toBe('returned');
        expect(ztoPickupStatus.get(pickupBarcodeKey(code)), 'no pickup verdict for a trash «ត្រឡប់» barcode').toBeUndefined();
        for (let m = 1; m <= 50; m++) {
            vi.setSystemTime(new Date(NOW + m * 61000));
            ztoState.ztoStatusLastSweepAt = 0;
            await runZtoStatusSweep(false);
        }
        expect(asked.length, 'bounded: once per hour').toBe(1);
    });

    it('ZTO មិនទាន់ឆ្លើយថាត្រឡប់ ➜ ធាតុនៅតែសួរ តែម្តងក្នុងមួយម៉ោង (មិនមែនរាល់ជុំ)', async () => {
        const code = 'ZTRP800002';
        palmSetup(code);
        reply = { success: true, found: true, barcode: code, provider: 'zto-palm', ztoClosed: false, ztoArrivalAt: '2026-10-04 09:00:00' };
        const sweepAt = async (ms: number) => { vi.setSystemTime(new Date(NOW + ms)); ztoState.ztoStatusLastSweepAt = 0; await runZtoStatusSweep(false); };
        for (let m = 0; m <= 50; m++) await sweepAt(m * 61000);
        expect(ztoReturnedEvidence.size).toBe(0);
        expect(asked, 'ក្នុងមួយម៉ោង').toEqual([code]);
        await sweepAt(ZTO_OPEN_RECHECK_MS + 61000);
        expect(asked, 'ក្រោយមួយម៉ោង').toEqual([code, code]);
    });

    function terminalPalmSetup(code: string, onStatus?: () => void) {
        const trash = { ...palmSetup(code), ztoTerminalDecision: 'returned' as const };
        dataState.deletedItems = [trash];
        vi.stubGlobal('fetch', vi.fn(async (u: string) => {
            const parsed = new URL(String(u));
            if (parsed.searchParams.get('list') === '1') return json({ success: false, list: true, enabled: false, code: 'ZTO_LIST_NOT_CONFIGURED', reason: 'signed:off' });
            if (parsed.searchParams.get('status') === '1') {
                asked.push(decodeURIComponent(parsed.searchParams.get('barcode') || ''));
                onStatus?.();
            }
            return json(reply);
        }));
        return trash;
    }

    it('ធាតុ «ត្រឡប់» ដែល server សម្រេច `ztoTerminalDecision` រួច ៖ សួរតែម្តង ហើយនៅតែបានភស្តុតាងត្រឡប់', async () => {
        const code = 'ZTRP800003';
        terminalPalmSetup(code);
        reply = { success: true, found: true, barcode: code, provider: 'zto-palm', ztoClosed: false, ztoArrivalAt: '2026-10-04 09:00:00', ztoReturnedAt: '2026-10-10 09:30:00' };
        await runZtoStatusSweep(false);
        expect(asked).toEqual([code]);
        expect(ztoReturnedEvidence.get(pickupBarcodeKey(code)), 'the terminal entry still notes the return').toBeTruthy();
        for (let m = 1; m <= 50; m++) {
            vi.setSystemTime(new Date(NOW + m * 61000));
            ztoState.ztoStatusLastSweepAt = 0;
            await runZtoStatusSweep(false);
        }
        expect(asked.length, 'bounded: once per hour').toBe(1);
    });

    it('ធាតុ «ត្រឡប់» ដែលមាន `ztoTerminalDecision` ចូលជួរតែម្តង ៖ ការស្តារដែលចាប់ផ្តើមពេលកំពុងអាន ZTO ធ្វើឲ្យចម្លើយត្រូវបោះចោល', async () => {
        const code = 'ZTRP800004';
        const trash = terminalPalmSetup(code, () => {
            dataState.deletedItems = [{ ...trash, restoreClaim: { token: 'r1', claimedAt: NOW } }];
        });
        reply = { success: true, found: true, barcode: code, provider: 'zto-palm', ztoClosed: false, ztoArrivalAt: '2026-10-04 09:00:00', ztoReturnedAt: '2026-10-10 09:30:00' };
        await runZtoStatusSweep(false);
        expect(asked, 'the read really ran').toEqual([code]);
        expect(ztoPickupStatus.get(pickupBarcodeKey(code)), 'a restore that started mid-read drops the answer').toBeUndefined();
        expect(ztoReturnedEvidence.get(pickupBarcodeKey(code))).toBeUndefined();
    });

    it('ទិសផ្ទុយ ៖ ZTO ឆ្លើយ Sign លើធាតុ «ត្រឡប់» ➜ គ្មាន verdict · គ្មានត្រា Sign (ដូច Cookie)', async () => {
        const code = 'ZTRP800002';
        palmSetup(code);
        reply = { success: true, found: true, barcode: code, provider: 'zto-palm', ztoClosed: true, ztoSignedAt: '2026-10-10 09:30:00' };
        await runZtoStatusSweep(false);
        expect(asked).toEqual([code]);
        expect(ztoPickupStatus.get(pickupBarcodeKey(code))).toBeUndefined();
        expect(collectZtoFinalTargets().filter((t) => t.trash)).toEqual([]);
    });
});

beforeEach(() => { firebaseState.serverClockTrusted = true; firebaseState.sessionExpiryCheck = 'live'; });
