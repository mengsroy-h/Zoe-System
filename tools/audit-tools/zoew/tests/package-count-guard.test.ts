import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { DB_LISTENER_KEY_DAILY_PICKUP, DB_LISTENER_KEY_DAILY_REVENUE, DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_HISTORY, dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { cleanupInFlight, cleanupJournalScope, noteCleanupJournalEntry } from '../../../../ZoeW/src/domain/cleanup';
import { findPackageCountGaps } from '../../../../ZoeW/src/domain/package-count-guard';
import { PACKAGE_GUARD_CONFIRM_MS, checkPackageCountGuard as lookOnce } from '../../../../ZoeW/src/features/package-count-guard';

// 🛡️ ម្ចាស់គម្រោង ៖ «ចាំកែកូដហើយសាងកូដតេស្តនឹងអ្នកយាមកុំអោយកើតករណីហ្នឹងទៀត»
// អ្នកយាមអានតែ ៖ ស្កេនតាមថ្ងៃ = អតិថិជនយក + barcode បើកក្នុងប្រវត្តិ + barcode បើកក្នុងធុងសំរាមដែលមិនទាន់ដកលុយ (រាល់ថ្ងៃស្កេន ក្នុង ៣០ ថ្ងៃ)។
// ⛔ មិនសរសេរ មិនជួសជុល ៖ បង្ហាញតែ ⚠️ និង Sentry money។

const b = (code: string, extra: any = {}) => ({ code, cod: 1, dod: 0, isClosed: false, isDeducted: false, createdAt: 1, ...extra });
// boot.ts ហៅអ្នកយាមរៀងរាល់ ៦០ វិនាទី ៖ ម៉ោងក្នុងតេស្តដើរម្តងមួយនាទីដូច App ភ្ញាក់ធម្មតា · lookOnce = ការមើលម្តងគត់ (ទូរស័ព្ទដេក A1006)
let watchedTo = -Infinity;
const checkPackageCountGuard = (at: number) => {
    for (let minute = watchedTo + 60000; minute < at; minute += 60000) lookOnce(minute);
    watchedTo = at;
    return lookOnce(at);
};
const row = (id: string, scanDate: string, barcodes: any[], extra: any = {}) => ({ id, scanDate, barcodes, count: barcodes.length, ...extra });

describe('findPackageCountGaps (pure)', () => {
    it('ថ្ងៃដែលគ្រប់ប្រភពត្រូវគ្នា ➜ គ្មានចន្លោះ (យក · បើក · ត្រឡប់បានដក · លុបរក្សាលុយ)', () => {
        const gaps = findPackageCountGaps({
            dailyRevenue: { '2026-12-05': { totalCount: 4 }, '2026-12-07': { totalCount: 2 } },
            dailyPickup: { '2026-12-05': { packagesPickedUp: 2 }, '2026-12-07': { packagesPickedUp: 1 } },
            history: [row('h1', '2026-12-07', [b('A'), b('B', { isClosed: true })])],
            trash: [
                row('t1', '2026-12-05', [b('C', { isClosed: true }), b('D', { isClosed: true })], { trashReason: 'pickup' }),
                row('t2', '2026-12-05', [b('E', { isDeducted: true })], { trashReason: 'returned' }),
                row('t3', '2026-12-05', [b('F')], { trashReason: 'delete' }),
                row('t4', '2026-12-05', [b('G')], { trashReason: 'returned' })
            ],
            sinceDay: '2026-11-13'
        });
        expect(gaps).toEqual([]);
    });

    it('លុយ និងចំនួនកាត់រួច តែទូរស័ព្ទបិទមុនសរសេរ «កាត់រួច» លើ barcode ➜ មិនរាប់ពីរដង · ស្តារវិញ ➜ រាប់', () => {
        const look = (back: boolean) => findPackageCountGaps({
            dailyRevenue: { '2026-12-05': { totalCount: 2, ded: { t1: { at: 5, cod: 1, dod: 0, count: 1, ...(back ? { back: true } : {}) } } } },
            dailyPickup: {}, history: [row('h1', '2026-12-05', [b('A'), b('B')])],
            trash: [row('t1', '2026-12-05', [b('C')], { trashReason: 'remove' })], sinceDay: '2026-11-13'
        });
        expect(look(false)).toEqual([]);
        expect(look(true).map((gap) => gap.gap)).toEqual([-1]);
    });

    it('ធ្នូ 2026 ៖ ជួរមួយចេញពីប្រវត្តិ តែមិនដល់ធុងសំរាម ➜ ចន្លោះ +1 លើថ្ងៃស្កេននោះតែប៉ុណ្ណោះ', () => {
        const gaps = findPackageCountGaps({
            dailyRevenue: { '2026-12-01': { totalCount: 29 }, '2026-12-02': { totalCount: 16 } },
            dailyPickup: { '2026-12-01': { packagesPickedUp: 28 }, '2026-12-02': { packagesPickedUp: 16 } },
            history: [],
            trash: [],
            sinceDay: '2026-11-13'
        });
        expect(gaps).toEqual([{ day: '2026-12-01', scanned: 29, picked: 28, open: 0, kept: 0, gap: 1 }]);
    });

    it('ថ្ងៃចាស់ជាងរយៈរក្សាធុងសំរាម មិនពិនិត្យ (ធុងសំរាម «លុប» អាចត្រូវលុបចោលរួច) · ជួរចាស់គ្មាន barcodes រាប់តាម count', () => {
        const gaps = findPackageCountGaps({
            dailyRevenue: { '2026-10-01': { totalCount: 9 }, '2026-12-03': { totalCount: 2 } },
            dailyPickup: {},
            history: [{ id: 'old', scanDate: '2026-12-03', count: 2, isClosed: false }],
            trash: [],
            sinceDay: '2026-11-13'
        });
        expect(gaps).toEqual([]);
    });

    it('A1078 ៖ លុបអចិន្ត្រៃយ៍កញ្ចប់យករួច ➜ អភ័យឲ្យតែលេខដែលអាចស្កេនម្តងទៀតក្នុងថ្ងៃស្កេនដដែល · សោ «យក» បាត់ដោយហេតុផ្សេង ➜ នៅតែព្រមាន', () => {
        const DAY = '2026-12-05', at = (day: string) => Date.parse(day + 'T05:00:00Z');
        const paid = (days: string[]) => Object.fromEntries(days.map((day, i) => ['paid_t' + i, { at: at(day), cod: 1, dod: 0, count: 1 }]));
        const look = (totalCount: number, purgedOn: string[], picked: string[], open: string[]) => findPackageCountGaps({
            dailyRevenue: { [DAY]: { totalCount, ded: paid(purgedOn) } },
            dailyPickup: { [DAY]: { packagesPickedUp: picked.length, pickedUpBarcodes: Object.fromEntries(picked.map((code) => [code, '0960001111'])) } } as any,
            history: open.length ? [row('h1', DAY, open.map((code) => b(code)))] : [], trash: [], sinceDay: '2026-11-13'
        }).map((gap) => gap.gap);
        expect(look(2, [DAY], [], ['A']), 'លុប ហើយស្កេនលេខដដែលថ្ងៃដដែល').toEqual([]);
        expect(look(3, [DAY, '2026-12-07'], ['B'], ['A']), 'បូកកញ្ចប់មួយទៀតដែលលុបថ្ងៃក្រោយ').toEqual([]);
        expect(look(2, ['2026-12-06', '2026-12-06'], ['A', 'B'], []), 'លុបថ្ងៃក្រោយ សោនៅគ្រប់').toEqual([]);
        expect(look(2, ['2026-12-06', '2026-12-06'], ['A'], []), 'លុបថ្ងៃក្រោយ តែសោមួយបាត់').toEqual([1]);
        expect(look(4, [DAY, '2026-12-06'], [], ['A', 'C']), 'អភ័យមួយ មិនអភ័យសោដែលបាត់').toEqual([1]);
    });

    it('A641 ៖ ថ្ងៃដែល «Reset ចំនួនយករួច» (pickupResetEpoch > 0) ➜ មិនវាស់ (barcode បិទមុន Reset មិនរាប់ក្នុងចំនួនយក តាមការសម្រេច)', () => {
        const gaps = findPackageCountGaps({
            dailyRevenue: { '2026-12-04': { totalCount: 3 }, '2026-12-06': { totalCount: 1 } },
            dailyPickup: { '2026-12-04': { packagesPickedUp: 0, pickupRevision: 2, pickupResetEpoch: 1 }, '2026-12-06': { packagesPickedUp: 0, pickupRevision: 1, pickupResetEpoch: 0 } },
            history: [row('h1', '2026-12-04', [b('A', { isClosed: true }), b('B', { isClosed: true })]), row('h2', '2026-12-06', [b('C', { isClosed: true })])],
            trash: [row('t1', '2026-12-04', [b('D', { isClosed: true })], { trashReason: 'pickup' })],
            sinceDay: '2026-11-13'
        });
        expect(gaps).toEqual([{ day: '2026-12-06', scanned: 1, picked: 0, open: 0, kept: 0, gap: 1 }]);
    });
});

describe('checkPackageCountGuard (runtime, read-only)', () => {
    const now = Date.parse('2026-12-12T05:00:00Z');
    beforeEach(() => {
        uiState.toasts = [];
        (window as any).ZoeErrors = { capture: vi.fn() };
        try { localStorage.clear(); } catch {}
        cleanupInFlight.clear();
        dbListenerPendingPaths.clear();
        dbListenerFailedPaths.clear();
        firebaseState.db = { name: 'guard-db' } as any;
        firebaseState.isDatabaseConnected = true;
        dataState.dailyRevenueData = {} as any;
        dataState.dailyPickupData = {} as any;
        dataState.scanHistory = [];
        dataState.deletedItems = [];
        lookOnce(now);
        watchedTo = now;
        dataState.dailyRevenueData = { '2026-12-01': { totalCount: 29 } } as any;
        dataState.dailyPickupData = { '2026-12-01': { packagesPickedUp: 28 } } as any;
    });
    afterEach(() => { delete (window as any).ZoeErrors; });

    it('ចន្លោះមិនប្រែ ១០ នាទី ➜ រាយការណ៍ម្តង (Sentry money + ⚠️) · មិនសរសេរអ្វីទាំងអស់', () => {
        const before = JSON.stringify([dataState.dailyRevenueData, dataState.dailyPickupData, dataState.scanHistory, dataState.deletedItems]);
        expect(checkPackageCountGuard(now)).toEqual([]);
        expect((window as any).ZoeErrors.capture).not.toHaveBeenCalled();
        const confirmed = checkPackageCountGuard(now + PACKAGE_GUARD_CONFIRM_MS);
        expect(confirmed.map((gap) => [gap.day, gap.gap])).toEqual([['2026-12-01', 1]]);
        expect((window as any).ZoeErrors.capture).toHaveBeenCalledTimes(1);
        expect((window as any).ZoeErrors.capture).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ zone: 'money', date: '2026-12-01', gap: 1 }));
        expect(uiState.toasts.length).toBeGreaterThan(0);
        checkPackageCountGuard(now + 2 * PACKAGE_GUARD_CONFIRM_MS);
        expect((window as any).ZoeErrors.capture).toHaveBeenCalledTimes(1);
        expect(JSON.stringify([dataState.dailyRevenueData, dataState.dailyPickupData, dataState.scanHistory, dataState.deletedItems])).toBe(before);
    });

    it.each([['2026-12-01', []], ['2026-12-02', [['2026-12-01', 1]]]])('ការសម្អាតពាក់កណ្ដាលក្នុង journal នៅថ្ងៃ %s ➜ ថ្ងៃនោះមិនទាន់វិនិច្ឆ័យ', (scanDate, expected) => {
        firebaseState.db = { name: 'guard-db', app: { options: { databaseURL: 'https://guard-shop.firebaseio.com' } } } as any;
        noteCleanupJournalEntry({ id: 'row1', actorUid: 'uid', scope: cleanupJournalScope(), trashItem: { id: 'row1', scanDate } });
        checkPackageCountGuard(now);
        expect(checkPackageCountGuard(now + PACKAGE_GUARD_CONFIRM_MS).map((gap) => [gap.day, gap.gap])).toEqual(expected);
    });

    it('ចន្លោះដែលបានរាយការណ៍ ត្រូវវិញ ហើយកើតម្តងទៀត ➜ រាយការណ៍ម្តងទៀត', () => {
        checkPackageCountGuard(now);
        checkPackageCountGuard(now + PACKAGE_GUARD_CONFIRM_MS);
        expect((window as any).ZoeErrors.capture).toHaveBeenCalledTimes(1);
        dataState.dailyPickupData = { '2026-12-01': { packagesPickedUp: 29 } } as any;
        checkPackageCountGuard(now + 2 * PACKAGE_GUARD_CONFIRM_MS);
        dataState.dailyPickupData = { '2026-12-01': { packagesPickedUp: 28 } } as any;
        checkPackageCountGuard(now + 3 * PACKAGE_GUARD_CONFIRM_MS);
        checkPackageCountGuard(now + 4 * PACKAGE_GUARD_CONFIRM_MS);
        expect((window as any).ZoeErrors.capture).toHaveBeenCalledTimes(2);
    });

    it.each([
        ['ស្កេនកំពុងរក្សាទុក', 'scanHistory', { scanPending: { op: 'x' } }], ['កំពុងកែតម្លៃ', 'scanHistory', { pricePending: { token: 'x' } }],
        ['កំពុងលុប', 'scanHistory', { clearClaim: 'x' }], ['កំពុងស្តារពីធុងសំរាម', 'deletedItems', { restoreClaimToken: 'x' }]
    ] as const)('ថ្ងៃដែលមានការងារមិនទាន់ចប់ (%s) ➜ មិនរាយការណ៍ចន្លោះ រហូតការងារនោះចប់', (_label, list, pending) => {
        (dataState as any)[list] = [row('p1', '2026-12-01', [], pending)];
        for (let i = 0; i < 3; i++) expect(checkPackageCountGuard(now + i * PACKAGE_GUARD_CONFIRM_MS)).toEqual([]);
        expect((window as any).ZoeErrors.capture).not.toHaveBeenCalled();
        (dataState as any)[list] = [];
        checkPackageCountGuard(now + 3 * PACKAGE_GUARD_CONFIRM_MS);
        expect(checkPackageCountGuard(now + 4 * PACKAGE_GUARD_CONFIRM_MS)).toHaveLength(1);
    });

    it.each(['committed', 'compensated'])('A958 ៖ ថ្ងៃដែលធ្លាប់កែតម្លៃកញ្ចប់មួយ (marker settled · %s នៅលើជួររហូតជួរចេញ) ➜ នៅតែពិនិត្យចន្លោះ', (outcome) => {
        const pricePending = { token: 'price_' + 'c0de5eed00000002' + '0011223344556677', actorUid: 'u', code: 'A', slot: '0', birth: 1, rowBirth: 1, scanDate: '2026-12-01',
            priorCod: 1, priorDod: 0, wantCod: 2, wantDod: 0, phase: 'settled', outcome };
        dataState.dailyRevenueData = { '2026-12-01': { totalCount: 30 } } as any;
        dataState.scanHistory = [row('p1', '2026-12-01', [b('A', { cod: 2 })], { pricePending })] as any;
        expect(checkPackageCountGuard(now)).toEqual([]);
        expect(checkPackageCountGuard(now + PACKAGE_GUARD_CONFIRM_MS).map((gap) => [gap.day, gap.gap])).toEqual([['2026-12-01', 1]]);
        dataState.scanHistory = [row('p1', '2026-12-01', [b('A', { cod: 2 })], { pricePending: { ...pricePending, phase: 'admitted', outcome: undefined } })] as any;
        checkPackageCountGuard(now + 2 * PACKAGE_GUARD_CONFIRM_MS);
        expect((window as any).ZoeErrors.capture).toHaveBeenCalledTimes(1);
    });

    it('A641 ៖ ចន្លោះដែលរាយការណ៍រួច ហើយថ្ងៃនោះជាប់រវល់មួយជុំ (ស្កេនកំពុងរក្សាទុក) ➜ មិនរាយការណ៍ម្តងទៀតក្នុងវគ្គដដែល', () => {
        checkPackageCountGuard(now);
        checkPackageCountGuard(now + PACKAGE_GUARD_CONFIRM_MS);
        expect((window as any).ZoeErrors.capture).toHaveBeenCalledTimes(1);
        dataState.scanHistory = [row('p1', '2026-12-01', [], { scanPending: { op: 'x' } })] as any;
        checkPackageCountGuard(now + PACKAGE_GUARD_CONFIRM_MS + 60000);
        dataState.scanHistory = [];
        checkPackageCountGuard(now + PACKAGE_GUARD_CONFIRM_MS + 120000);
        checkPackageCountGuard(now + 3 * PACKAGE_GUARD_CONFIRM_MS);
        expect((window as any).ZoeErrors.capture).toHaveBeenCalledTimes(1);
    });

    it('A641 ៖ Sentry ទទួលគ្រប់ថ្ងៃដែលមានចន្លោះ ៖ ថ្ងៃនៅក្នុងឈ្មោះ field ដែល ZoeErrors ប្រើជាអត្តសញ្ញាណ (REPEAT_IDENTITY_KEYS)', () => {
        const source = readFileSync(path.resolve(__dirname, '../../../../ZoeW/public/error-reporting.js'), 'utf8');
        const listed = /const REPEAT_IDENTITY_KEYS = \[([^\]]*)\]/.exec(source);
        expect(listed).not.toBeNull();
        const identityKeys = Array.from(listed![1].matchAll(/'([^']+)'/g), (m) => m[1]);
        expect(identityKeys.length).toBeGreaterThan(0);
        dataState.dailyRevenueData = { '2026-12-01': { totalCount: 29 }, '2026-12-02': { totalCount: 5 } } as any;
        dataState.dailyPickupData = { '2026-12-01': { packagesPickedUp: 28 }, '2026-12-02': { packagesPickedUp: 3 } } as any;
        checkPackageCountGuard(now);
        checkPackageCountGuard(now + PACKAGE_GUARD_CONFIRM_MS);
        const calls = (window as any).ZoeErrors.capture.mock.calls;
        expect(calls).toHaveLength(2);
        calls.forEach((call: any, i: number) => {
            const day = ['2026-12-01', '2026-12-02'][i];
            expect(identityKeys.some((key) => call[1][key] === day)).toBe(true);
        });
    });

    it('ចន្លោះដែលបាត់វិញមុន ១០ នាទី (ការសម្អាត ឬការយកកំពុងបញ្ចប់) ➜ មិនរាយការណ៍', () => {
        checkPackageCountGuard(now);
        dataState.dailyPickupData = { '2026-12-01': { packagesPickedUp: 29 } } as any;
        checkPackageCountGuard(now + 60000);
        dataState.dailyPickupData = { '2026-12-01': { packagesPickedUp: 28 } } as any;
        expect(checkPackageCountGuard(now + PACKAGE_GUARD_CONFIRM_MS)).toEqual([]);
        expect((window as any).ZoeErrors.capture).not.toHaveBeenCalled();
    });

    it('ទិដ្ឋភាពមិនទាន់ស្រស់ · ការសម្អាតកំពុងដំណើរការ · គ្មានការតភ្ជាប់ ➜ មិនវាស់', () => {
        cleanupInFlight.add('x');
        checkPackageCountGuard(now);
        expect(checkPackageCountGuard(now + PACKAGE_GUARD_CONFIRM_MS)).toEqual([]);
        cleanupInFlight.clear();
        firebaseState.isDatabaseConnected = false;
        checkPackageCountGuard(now);
        expect(checkPackageCountGuard(now + PACKAGE_GUARD_CONFIRM_MS)).toEqual([]);
        firebaseState.isDatabaseConnected = true;
        for (const view of [DB_LISTENER_KEY_DAILY_REVENUE, DB_LISTENER_KEY_DAILY_PICKUP, DB_LISTENER_KEY_HISTORY, DB_LISTENER_KEY_DELETED]) {
            dbListenerFailedPaths.add(view);
            checkPackageCountGuard(now);
            expect(checkPackageCountGuard(now + PACKAGE_GUARD_CONFIRM_MS), view + ' មិនទាន់មកពី Server').toEqual([]);
            dbListenerFailedPaths.clear();
        }
        expect((window as any).ZoeErrors.capture).not.toHaveBeenCalled();
    });

    it('A1006 ៖ ទូរស័ព្ទដេក ហើយភ្ញាក់វិញ (ទិន្នន័យលើអេក្រង់នៅចាស់) ➜ ម៉ោងដេកមិនរាប់ក្នុង ១០ នាទី ៖ Sync ទាន់មុនផុត ➜ គ្មាន ⚠️ ខុស', () => {
        for (let minute = 0; minute < 3; minute++) lookOnce(now + minute * 60000);
        const awake = now + 25 * 60000;
        expect(lookOnce(awake), 'ជុំដំបូងក្រោយភ្ញាក់').toEqual([]);
        expect((window as any).ZoeErrors.capture).not.toHaveBeenCalled();
        expect(uiState.toasts).toEqual([]);
        dataState.dailyRevenueData = { '2026-12-01': { totalCount: 28 } } as any;
        for (let minute = 1; minute <= 12; minute++) expect(lookOnce(awake + minute * 60000)).toEqual([]);
        expect((window as any).ZoeErrors.capture).not.toHaveBeenCalled();
    });

    it('A1006 ៖ ចន្លោះពិតនៅតែមាន ១០ នាទីក្រោយភ្ញាក់ ➜ រាយការណ៍ដដែល (ម្តង)', () => {
        for (let minute = 0; minute < 3; minute++) lookOnce(now + minute * 60000);
        const awake = now + 25 * 60000;
        for (let minute = 0; minute < 10; minute++) expect(lookOnce(awake + minute * 60000), 'នាទីទី ' + minute).toEqual([]);
        expect(lookOnce(awake + 10 * 60000).map((gap) => [gap.day, gap.gap])).toEqual([['2026-12-01', 1]]);
        lookOnce(awake + 11 * 60000);
        expect((window as any).ZoeErrors.capture).toHaveBeenCalledTimes(1);
    });

    it('ទិន្នន័យខូចធ្វើឲ្យអ្នកយាមបរាជ័យ ➜ មិនបោះកំហុសចូលជុំ 60 វិនាទី · Sentry data', () => {
        dataState.scanHistory = { forEach: () => { throw new Error('broken view'); } } as any;
        expect(() => checkPackageCountGuard(now)).not.toThrow();
        expect(checkPackageCountGuard(now)).toEqual([]);
        expect((window as any).ZoeErrors.capture).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ zone: 'data', context: 'package count guard failed' }));
    });
});
