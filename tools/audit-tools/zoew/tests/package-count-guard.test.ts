import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { cleanupInFlight } from '../../../../ZoeW/src/domain/cleanup';
import { findPackageCountGaps } from '../../../../ZoeW/src/domain/package-count-guard';
import { PACKAGE_GUARD_CONFIRM_MS, checkPackageCountGuard } from '../../../../ZoeW/src/features/package-count-guard';

// 🛡️ ម្ចាស់គម្រោង ៖ «ចាំកែកូដហើយសាងកូដតេស្តនឹងអ្នកយាមកុំអោយកើតករណីហ្នឹងទៀត»
// អ្នកយាមអានតែ ៖ ស្កេនតាមថ្ងៃ = អតិថិជនយក + barcode បើកក្នុងប្រវត្តិ + barcode បើកក្នុងធុងសំរាមដែលមិនទាន់ដកលុយ (រាល់ថ្ងៃស្កេន ក្នុង ៣០ ថ្ងៃ)។
// ⛔ មិនសរសេរ មិនជួសជុល ៖ បង្ហាញតែ ⚠️ និង Sentry money។

const b = (code: string, extra: any = {}) => ({ code, cod: 1, dod: 0, isClosed: false, isDeducted: false, createdAt: 1, ...extra });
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
        checkPackageCountGuard(now);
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
        expect((window as any).ZoeErrors.capture).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ zone: 'money', day: '2026-12-01', gap: 1 }));
        expect(uiState.toasts.length).toBeGreaterThan(0);
        checkPackageCountGuard(now + 2 * PACKAGE_GUARD_CONFIRM_MS);
        expect((window as any).ZoeErrors.capture).toHaveBeenCalledTimes(1);
        expect(JSON.stringify([dataState.dailyRevenueData, dataState.dailyPickupData, dataState.scanHistory, dataState.deletedItems])).toBe(before);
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
        expect((window as any).ZoeErrors.capture).not.toHaveBeenCalled();
    });

    it('ទិន្នន័យខូចធ្វើឲ្យអ្នកយាមបរាជ័យ ➜ មិនបោះកំហុសចូលជុំ 60 វិនាទី · Sentry data', () => {
        dataState.scanHistory = { forEach: () => { throw new Error('broken view'); } } as any;
        expect(() => checkPackageCountGuard(now)).not.toThrow();
        expect(checkPackageCountGuard(now)).toEqual([]);
        expect((window as any).ZoeErrors.capture).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ zone: 'data', context: 'package count guard failed' }));
    });
});
