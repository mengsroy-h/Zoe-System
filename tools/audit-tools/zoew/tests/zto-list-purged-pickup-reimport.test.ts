import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
/**
 * Guard (list, failed before the fix) — an arrival row whose barcode ZoeW already picked up (key in the day's
 * `pickedUpBarcodes`) but which is gone from history AND trash (its «យករួច» trash copy was permanently
 * deleted with ✖️, which also releases the registry key) is classified «🆕 ថ្មី» and imported born
 * closed ➜ its COD/DOD enter the ledger a second time. The same evidence already stops a signed-only
 * row (`too-old-purged`, "ការបញ្ចូល = ហានិភ័យលុយបូកស្ទួន"); the arrival-row door does not look at it.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import { pickupBarcodeKey } from '../../../../ZoeW/src/domain/pickup';
import { classifyZtoListRows, importZtoListRows, renderZtoListSyncPreview, ztoListCloseTargets, ztoListSignedEvidence } from '../../../../ZoeW/src/features/zto-list-sync';
import { DB_LISTENER_KEY_DAILY_PICKUP, VIEW_NOT_MEASURABLE_TEXT, dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';

const NOW = Date.UTC(2026, 9, 6, 3, 0, 0);
beforeEach(() => {
    resetServerClock();
    acceptServerClockOffset(NOW - Date.now(), { epochMs: NOW, wallMs: Date.now(), monotonicMs: performance.now() } as any, false);
    ztoListSignedEvidence.clear();
});
afterEach(() => { resetServerClock(); ztoListSignedEvidence.clear(); });

describe('guard ៖ arrival row of a parcel already picked up whose trash copy was permanently deleted', () => {
    it('is never offered as 🆕 new (import would count its money twice)', () => {
        const CODE = 'ZTPICKED0001';
        const arrivedAt = '2026-10-03 09:00:00';
        ztoListSignedEvidence.add(pickupBarcodeKey(CODE)); // ZTO signed it (born-closed verdict)
        const pickup = { [getZoneDateKey(NOW - 2 * 86400000, 0)]: { pickedUpBarcodes: { [pickupBarcodeKey(CODE)]: '0960007345' } } };
        const groups: any = classifyZtoListRows(
            [{ barcode: CODE, phone: '0960007345', cod: 5, dod: 1, at: arrivedAt, ztoClosed: null, skip: '' }],
            [], [], [], { from: '2026-10-03', to: '2026-10-06', returned: [] }, pickup);
        // control: the same evidence on the signed-only door is honoured
        const signedOnly: any = classifyZtoListRows([], [], [],
            [{ barcode: CODE, phone: '0960007345', cod: 5, dod: 1, at: '2026-10-04 10:00:00' }], { from: '2026-10-03', to: '2026-10-06', returned: [] }, pickup);
        expect(signedOnly.fresh.map((r: any) => r.barcode), 'control: signed-only row with the same pickup key is held').toEqual([]);
        expect(groups.fresh.map((r: any) => r.barcode), 'arrival row with a pickup key but no history/trash copy').toEqual([]);
    });
});

describe('guard ៖ the pickup view the purged-pickup check reads must be fresh', () => {
    afterEach(() => { dbListenerPendingPaths.clear(); dbListenerFailedPaths.clear(); ztoState.ztoListSyncResult = null; ztoState.ztoListPreview = null; uiState.toasts = []; });
    it('a pending daily-pickup listener makes the preview unmeasurable and refuses the import', async () => {
        dbListenerPendingPaths.clear(); dbListenerFailedPaths.clear(); uiState.toasts = [];
        ztoState.ztoListSyncInFlight = false;
        ztoState.ztoListSyncResult = { rows: [{ barcode: 'ZTPICKED0002', phone: '0960007345', cod: 5, dod: 1, at: '2026-10-05 09:00:00', ztoClosed: null }],
            signedRows: [], from: '2026-10-03', to: '2026-10-06', returned: [] } as any;
        dbListenerPendingPaths.add(DB_LISTENER_KEY_DAILY_PICKUP);
        renderZtoListSyncPreview();
        const titles = JSON.stringify((ztoState.ztoListPreview as any)?.groups?.map((g: any) => g.title));
        expect(titles, 'preview titles while the pickup view is stale').toContain(VIEW_NOT_MEASURABLE_TEXT);
        await importZtoListRows();
        expect(JSON.stringify(uiState.toasts), 'import refused while the pickup view is stale').toContain('មិនអាចបញ្ចូលបានទេ');
    });
});

describe('guard ៖ returned and known rows that also hold a pickup key', () => {
    const CODE = 'ZTPICKED0003';
    const pickup = { [getZoneDateKey(NOW - 2 * 86400000, 0)]: { pickedUpBarcodes: { [pickupBarcodeKey(CODE)]: '0960007345' } } };
    const arrival = { barcode: CODE, phone: '0960007345', cod: 5, dod: 1, at: '2026-10-03 09:00:00', ztoClosed: null, skip: '' };
    const kinds = (groups: any) => ({
        fresh: groups.fresh.map((r: any) => r.barcode), existing: groups.existing.map((r: any) => r.barcode),
        returned: groups.returned.map((r: any) => r.barcode), purged: groups.skipped.filter((r: any) => r.skip === 'too-old-purged').map((r: any) => r.barcode) });

    it('a row ZTO return-scanned after its arrival, not in ZoeW, is shown «↩️ returned», never too-old-purged', () => {
        const groups: any = classifyZtoListRows([arrival], [], [], [],
            { from: '2026-10-03', to: '2026-10-06', returned: [{ barcode: CODE, at: '2026-10-04 10:00:00' }] }, pickup);
        expect(kinds(groups), 'returned classification wins over the pickup key').toEqual({ fresh: [], existing: [], returned: [CODE], purged: [] });
        expect(groups.returned[0].inZoew, 'the returned row is marked not in ZoeW').toBe(false);
    });

    it('a row whose return scan predates its arrival (earlier cycle) and that holds a pickup key stays too-old-purged', () => {
        const groups: any = classifyZtoListRows([arrival], [], [], [],
            { from: '2026-10-03', to: '2026-10-06', returned: [{ barcode: CODE, at: '2026-10-01 10:00:00' }] }, pickup);
        expect(kinds(groups), 'not returned ➜ the pickup key holds it').toEqual({ fresh: [], existing: [], returned: [], purged: [CODE] });
    });

    it('arrival, return, arrival again (not in ZoeW, pickup key) ➜ one group, the one the latest arrival implies: too-old-purged', () => {
        const again = { ...arrival, at: '2026-10-05 09:00:00' };
        const groups: any = classifyZtoListRows([arrival, again], [], [], [],
            { from: '2026-10-03', to: '2026-10-06', returned: [{ barcode: CODE, at: '2026-10-04 10:00:00' }] }, pickup);
        const shown = [...groups.fresh, ...groups.existing, ...groups.returned, ...groups.skipped].filter((r: any) => r.barcode === CODE);
        expect({ kinds: kinds(groups), shown: shown.map((r: any) => r.at), duplicate: groups.duplicate.map((r: any) => r.at) },
            'the return predates the latest arrival: the winning row is not returned, so the pickup key holds it')
            .toEqual({ kinds: { fresh: [], existing: [], returned: [], purged: [CODE] }, shown: [again.at], duplicate: [arrival.at] });
    });

    it('arrival, arrival again, return (not in ZoeW, pickup key) ➜ one group: «↩️ returned» on the latest arrival', () => {
        const again = { ...arrival, at: '2026-10-04 09:00:00' };
        const groups: any = classifyZtoListRows([arrival, again], [], [], [],
            { from: '2026-10-03', to: '2026-10-06', returned: [{ barcode: CODE, at: '2026-10-05 10:00:00' }] }, pickup);
        const shown = [...groups.fresh, ...groups.existing, ...groups.returned, ...groups.skipped].filter((r: any) => r.barcode === CODE);
        expect({ kinds: kinds(groups), shown: shown.map((r: any) => r.at), duplicate: groups.duplicate.map((r: any) => r.at) },
            'the return follows the latest arrival').toEqual({ kinds: { fresh: [], existing: [], returned: [CODE], purged: [] }, shown: [again.at], duplicate: [arrival.at] });
    });

    it('a barcode ZoeW already holds in history with a pickup key stays «existing» (eligible to close), never too-old-purged', () => {
        const history = [{ id: 'h1', phone: '0960007345', scanDate: '2026-10-03', createdAt: NOW - 3 * 86400000,
            barcodes: [{ code: CODE, cod: 5, dod: 1, isClosed: false, createdAt: NOW - 3 * 86400000 }] }];
        ztoListSignedEvidence.add(pickupBarcodeKey(CODE));
        const groups: any = classifyZtoListRows([arrival], history, [], [], { from: '2026-10-03', to: '2026-10-06', returned: [] }, pickup);
        expect(kinds(groups), 'known barcode with a pickup key').toEqual({ fresh: [], existing: [CODE], returned: [], purged: [] });
        expect({ ztoClosed: groups.existing[0].ztoClosed, closedAtZto: groups.existing[0].closedAtZto },
            'the existing row carries the ZTO close verdict that drives the close').toEqual({ ztoClosed: true, closedAtZto: true });
        appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, fastMode: true, url: 'https://zoew.example/.netlify/functions/zto-order-detail?barcode={barcode}' }));
        try {
            expect(ztoListCloseTargets(groups.existing, history).map((t: any) => t.code), 'the open barcode is a close target').toEqual([CODE]);
        } finally {
            appLocalStore.removeItem('zoew_lookup_api_config');
        }
    });
});
