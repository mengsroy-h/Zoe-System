// A957 ៖ ការកែតម្លៃ protocol v2 ផ្លាស់ជួរ និងកំណត់ត្រាប្រាក់ក្នុង update atomic តែមួយ ➜ តម្លៃលើជួរត្រូវនឹងកំណត់ត្រាប្រាក់គ្រប់ phase។
// ទូរស័ព្ទដែលដាច់កណ្តាលទីកែតម្លៃ (ឬការកែធម្មតាម្តង) ⛔ មិនធ្វើឲ្យតួលេខសរុបរបស់ហាងក្លាយជា «—» ហើយ ⛔ មិនបិទ Export។
// marker ចាស់ (មុន v2) ឬខូច ➜ «—» ដដែល ព្រោះគ្មានភស្តុតាងថាជួរ និងកំណត់ត្រាប្រាក់ត្រូវគ្នា។
import { beforeEach, describe, expect, it } from 'vitest';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { buildExportRows, collectedValueIsMeasurable, collectedValueOf, uncollectedValueByDate } from '../../../../ZoeW/src/features/export';
import { updateDailyScheduleStats } from '../../../../ZoeW/src/features/daily-stats';
import { PRICE_PROTOCOL_V2_TAG, priceOperationProtocol, priceValueUnproven, rowOperationActive } from '../../../../ZoeW/src/services/row-operation-lock';
import { MONTHLY_REPORT_UNKNOWN } from '../../../../ZoeW/src/ui/money-text';
import { priceOperationMarkerValid } from '../../../../ZoeW/src/domain/price-marker';

const DAY = '2026-10-24', OTHER = '2026-10-23', NEXT_MONTH = '2026-11';
const V2 = 'price_' + PRICE_PROTOCOL_V2_TAG + '0011223344556677', LEGACY = 'price_' + '9'.repeat(32);
const marker = (token: string, phase: string, extra: any = {}) => ({ token, actorUid: 'another-account', code: 'EDITED', slot: '0', birth: 100, rowBirth: 100,
    scanDate: DAY, priorCod: 10, priorDod: 1, wantCod: 44.4, wantDod: 2, phase, ...extra });
const edited = (cod: number, dod: number, pricePending?: any) => ({ id: 'row1', scanDate: DAY, phone: '012345678', createdAt: 100, cod: cod + 5, dod, price: cod + dod + 5, count: 2, isClosed: false,
    barcodes: [{ code: 'EDITED', createdAt: 100, cod, dod, isClosed: false }, { code: 'OPEN', createdAt: 120, cod: 5, dod: 0, isClosed: false }], ...(pricePending ? { pricePending } : {}) });
const other = () => ({ id: 'row2', scanDate: DAY, phone: '098765432', createdAt: 90, cod: 7, dod: 0, price: 7, count: 1, isClosed: true, closedAt: 130,
    barcodes: [{ code: 'TAKEN', createdAt: 90, cod: 7, dod: 0, isClosed: true, closedAt: 130 }] });
function shop(row: any, ledgerCod: number, ledgerDod: number) {
    dataState.scanHistory = [row, other()] as any;
    dataState.dailyRevenueData = { [DAY]: { codDollar: ledgerCod, dodDollar: ledgerDod, totalCount: 3 }, [OTHER]: { codDollar: 9, dodDollar: 0, totalCount: 1 } } as any;
    dataState.dailyPickupData = { [DAY]: { packagesPickedUp: 1, pickedUpPhones: { p098765432: true }, pickedUpBarcodes: { TAKEN: 'p098765432' } } } as any;
}
const totals = (searched = false) => { updateDailyScheduleStats(dataState.scanHistory, searched); return { ...viewState.dataSummary } as any; };
const PHASES = [['admitted', 10, 1], ['cancelling', 10, 1], ['history', 44.4, 2]] as const;

beforeEach(() => {
    dataState.deletedItems = []; dataState.exchangeRateRiel = 4100; firebaseState.isDatabaseInitialized = true;
    uiState.currentFilterMode = 'custom'; uiState.customFilterDate = DAY; dbListenerFailedPaths.clear(); dbListenerPendingPaths.clear();
});

describe('A957 ៖ ការកែតម្លៃ v2 មិនទាន់ចប់ ➜ តួលេខសរុបនៅមើលឃើញ', () => {
    it.each(PHASES)('phase %s ៖ ផ្ទាំងសរុប ១០ ប្រអប់ស្មើនឹងតម្លៃលើជួរ (ថ្ងៃ និងការស្វែងរក)', (phase, cod, dod) => {
        const pending = edited(cod, dod, marker(V2, phase));
        expect(rowOperationActive(pending)).toBe(true);
        for (const searched of [false, true]) {
            shop(edited(cod, dod), cod + 12, dod); const plain = totals(searched);
            shop(pending, cod + 12, dod); const shown = totals(searched);
            expect(Object.values(shown)).not.toContain(MONTHLY_REPORT_UNKNOWN);
            expect(shown).toEqual(plain);
            expect(shown).toMatchObject({ grandTotalCount: '2', summaryCodDollar: '$' + (cod + 5).toFixed(2), summaryDodDollar: '$' + dod.toFixed(2), todayPackagesPickedUpCount: '1', todayTotalCount: '3' });
        }
    });

    it.each(PHASES)('phase %s ៖ «ចំណូល (យករួច)» វាស់បាន ហើយស្មើតម្លៃកញ្ចប់ដែលយករួច', (phase, cod, dod) => {
        shop(edited(cod, dod, marker(V2, phase)), cod + 12, dod);
        for (const scope of ['', DAY, DAY.slice(0, 7), OTHER]) expect(collectedValueIsMeasurable(scope), scope || 'ទាំងអស់').toBe(true);
        const open = (uncollectedValueByDate() as any)[DAY];
        expect(collectedValueOf(cod + 12, dod, open)).toEqual({ cod: 7, dod: 0, total: 7 });
    });

    it.each(PHASES)('phase %s ៖ Export រាយតម្លៃលើជួរ មិនបដិសេធ', (phase, cod, dod) => {
        shop(edited(cod, dod, marker(V2, phase)), cod + 12, dod);
        expect(buildExportRows().map((r: any) => [r.barcode, r.cod, r.dod])).toEqual([['EDITED', cod, dod], ['OPEN', 5, 0], ['TAKEN', 7, 0]]);
    });

    it('កញ្ចប់ថ្មីកំពុងស្កេនចូលជួរដែលធ្លាប់កែតម្លៃ (marker settled) ➜ តួលេខនៅមើលឃើញ · កញ្ចប់កំពុងស្កេនមិនទាន់រាប់', () => {
        for (const token of [V2, LEGACY]) {
            const row: any = edited(44.4, 2, marker(token, 'settled', { outcome: 'committed' }));
            row.barcodes.push({ code: 'NEW', createdAt: 200, cod: 3, dod: 0, isClosed: false, scanIntent: 'scan_' + 'a'.repeat(32) });
            row.scanPending = { intent: 'scan_' + 'a'.repeat(32), actorUid: 'u', code: 'NEW', birth: 200, slot: '2', payloadHash: 'b'.repeat(64) };
            shop(row, 56.4, 2);
            expect(totals()).toMatchObject({ grandTotalCount: '2', summaryCodDollar: '$49.40', summaryDodDollar: '$2.00' });
            expect(collectedValueIsMeasurable(DAY)).toBe(true);
            expect(buildExportRows().map((r: any) => r.barcode)).toEqual(['EDITED', 'OPEN', 'TAKEN']);
        }
    });
});

describe('marker ដែលគ្មានភស្តុតាង ➜ «—» ដដែល', () => {
    it('ជួរគ្មាន marker (ទទេ · null · គ្មានជួរ) ➜ តម្លៃមានភស្តុតាងធម្មតា', () => {
        for (const row of [{}, { pricePending: null }, { pricePending: undefined }, null, undefined]) expect(priceValueUnproven(row)).toBe(false);
        expect(priceValueUnproven({ pricePending: '' } as any)).toBe(true);
    });

    const unproven: [string, any][] = [
        ['protocol ចាស់ · admitted', marker(LEGACY, 'admitted')], ['protocol ចាស់ · history', marker(LEGACY, 'history')], ['protocol ចាស់ · cancelling', marker(LEGACY, 'cancelling')],
        ['v2 តែ phase មិនស្គាល់', marker(V2, 'paused')], ['v2 តែមាន field លើស', marker(V2, 'admitted', { note: 1 })], ['v2 តែតម្លៃមិនមែនសេន', marker(V2, 'history', { wantCod: 44.444 })],
        ['v2 settled គ្មានលទ្ធផល', marker(V2, 'settled')], ['v2 មានលទ្ធផលមុន settled', marker(V2, 'admitted', { outcome: 'committed' })], ['មិនមែន marker', { phase: 'admitted' }]
    ];
    it.each(unproven)('%s ➜ ផ្ទាំងសរុប «—» · ថ្ងៃនិងខែនោះវាស់មិនបាន · Export បដិសេធ · ថ្ងៃផ្សេងវាស់បាន', (_label, pricePending) => {
        shop(edited(10, 1, pricePending), 22, 1);
        expect(new Set(Object.values(totals()))).toEqual(new Set([MONTHLY_REPORT_UNKNOWN]));
        for (const scope of ['', DAY, DAY.slice(0, 7)]) expect(collectedValueIsMeasurable(scope), scope || 'ទាំងអស់').toBe(false);
        for (const scope of [OTHER, NEXT_MONTH]) expect(collectedValueIsMeasurable(scope), scope).toBe(true);
        expect(() => buildExportRows()).toThrow('មិនទាន់ផ្ទៀងបញ្ចប់');
    });

    it('fixture ពិត ៖ marker v2 ត្រឹមត្រូវតាមអ្នកផ្ទៀងរបស់ App', () => {
        for (const [phase] of PHASES) {
            expect(priceOperationMarkerValid(marker(V2, phase))).toBe(true); expect(priceOperationProtocol(marker(V2, phase))).toBe('v2');
            expect(priceOperationMarkerValid(marker(LEGACY, phase))).toBe(true); expect(priceOperationProtocol(marker(LEGACY, phase))).toBe('legacy');
        }
    });
});
