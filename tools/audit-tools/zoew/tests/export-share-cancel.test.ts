/**
 * App Android ៖ Export Excel/CSV សរសេរឯកសារចូលថតឯកជន (Cache) រួចបើកផ្ទាំង Share របស់ទូរស័ព្ទ — ឯកសារទៅដល់អ្នកប្រើ
 * លុះត្រាតែគេជ្រើសកន្លែងរក្សាទុក ឬផ្ញើ។ ⛔ មុនកែ ៖ គេបិទផ្ទាំងនោះចោល App នៅតែប្រកាស «✅ … ជោគជ័យ!» ➜ គេគិតថាមាន
 * របាយការណ៍ ទាំងដែលគ្មានឯកសារ។ ទិសផ្ទុយ ៖ ជ្រើសរួច ➜ «✅» · កំហុសផ្សេង ➜ «❌» · browser (ទាញយក) ➜ «✅» ដូចដើម។
 */
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ native: true, share: vi.fn(), write: vi.fn(), print: vi.fn(), toasts: vi.fn(), downloads: vi.fn(), captured: vi.fn() }));
vi.mock('../../../../ZoeW/src/platform/native', async (orig) => ({ ...(await orig<any>()), isNativeApp: () => h.native }));
vi.mock('../../../../ZoeW/src/platform/document-io', async (orig) => ({ ...(await orig<any>()), injectScript: vi.fn(async () => {}), downloadObjectUrl: h.downloads }));
vi.mock('../../../../ZoeW/src/ui/toast', async (orig) => ({ ...(await orig<any>()), showToast: h.toasts }));
vi.mock('@capacitor/filesystem', () => ({ Directory: { Cache: 'CACHE' }, Filesystem: { writeFile: h.write } }));
vi.mock('@capacitor/share', () => ({ Share: { share: h.share } }));
vi.mock('@capgo/capacitor-printer', () => ({ Printer: { printWebView: h.print } }));
vi.mock('@capacitor/app', () => ({ App: { addListener: async () => ({ remove: async () => {} }) } }));

import { registerModalMeta, unregisterModalMeta } from '../../../../ZoeW/src/core/modals';
import { dataState, securityState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { noteAppLockAway, relockAppAfterAway } from '../../../../ZoeW/src/features/app-lock';
import { exportDataAsCsvForSheets, exportDataAsExcel, loadedScriptPromises } from '../../../../ZoeW/src/features/export';
import { exportMonthlyReportAsExcel } from '../../../../ZoeW/src/features/monthly-report';
import { printCurrentView } from '../../../../ZoeW/src/platform/file-output';

const xlsx = createRequire(import.meta.url)('../../../../ZoeW/public/vendor/xlsx.full.min.js');
const said = () => h.toasts.mock.calls.map((c) => String(c[0])).filter((m) => !m.startsWith('⏳'));
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 5)); };

beforeEach(() => {
    registerModalMeta('exportDataModal', {});
    vi.stubGlobal('XLSX', { ...xlsx, writeFile: h.downloads });
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    (window as any).ZoeErrors = { capture: h.captured };
    h.native = true;
    for (const f of [h.share, h.write, h.print, h.toasts, h.downloads, h.captured]) f.mockReset();
    h.write.mockImplementation(async (o: any) => ({ uri: 'file:///cache/' + o.path }));
    h.share.mockResolvedValue({ activityType: 'org.telegram.messenger' });
    (loadedScriptPromises as Record<string, Promise<void>>).xlsx = Promise.resolve();
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    dataState.scanHistory = [{ id: 'p1', phone: '012345678', scanDate: '2026-10-15', isClosed: true, barcodes: [{ code: 'PARCEL-1', cod: 10, dod: 2, isClosed: true }] }] as any;
    dataState.deletedItems = [];
    dataState.dailyRevenueData = { '2026-10-15': { codDollar: 10, dodDollar: 2, totalCount: 1 } } as any;
    dataState.dailyPickupData = {};
    dataState.monthlyRevenueData = {};
    uiState.currentFilterMode = 'custom';
    uiState.customFilterDate = '2026-10-15';
    uiState.monthlyReportMonth = '2026-10';
});

afterEach(() => {
    unregisterModalMeta('exportDataModal');
    delete (loadedScriptPromises as Record<string, unknown>).xlsx;
    delete (window as any).ZoeErrors;
    dataState.scanHistory = [];
    dataState.dailyRevenueData = {};
    uiState.monthlyReportMonth = '';
    uiState.currentFilterMode = 'today';
    uiState.customFilterDate = '';
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe.each([['Excel', exportDataAsExcel, '.xlsx'], ['CSV', exportDataAsCsvForSheets, '.csv'], ['របាយការណ៍ខែ', exportMonthlyReportAsExcel, '.xlsx']] as const)('%s', (_name, run, ext) => {
    it('⛔ បិទផ្ទាំង Share ➜ មិនប្រកាសជោគជ័យ · ប្រាប់ថាឯកសារមិនទាន់បានរក្សាទុក · មិនរាយការណ៍កំហុស', async () => {
        h.share.mockRejectedValue(new Error('Share canceled'));
        await run();
        await settle();
        expect(h.share).toHaveBeenCalledOnce();
        expect(h.write.mock.calls[0][0].path.endsWith(ext)).toBe(true);
        expect(said()).toHaveLength(1);
        expect(said()[0]).not.toMatch(/✅|❌|ជោគជ័យ|បរាជ័យ/);
        expect(said()[0]).toMatch(/មិនទាន់បានរក្សាទុក/);
        expect(h.captured).not.toHaveBeenCalled();
    });

    it('ជ្រើសកន្លែងរក្សាទុក ឬផ្ញើ ➜ ✅', async () => {
        await run();
        await settle();
        expect(said()).toEqual([expect.stringMatching(/^✅ .*ជោគជ័យ/)]);
    });

    it('កំហុសពិត ➜ ❌ និងរាយការណ៍', async () => {
        h.share.mockRejectedValue(new Error('Unable to share'));
        await run();
        await settle();
        expect(said()).toEqual([expect.stringMatching(/^❌/)]);
        expect(h.captured).toHaveBeenCalledOnce();
    });

    it.each([
        ['ទូរស័ព្ទពេញ', () => h.write.mockRejectedValue(new Error("'writeFile' failed with: write failed: ENOSPC (No space left on device)")), /ទំហំផ្ទុកពេញ/],
        ['ផ្ទាំងចែករំលែកមុននៅបើក', () => h.share.mockRejectedValue(new Error("Can't share while sharing is in progress")), /ផ្ទាំងចែករំលែកមុននៅបើក/],
    ])('A983 ⛔ %s ➜ ប្រាប់មូលហេតុ និងអ្វីត្រូវធ្វើជាខ្មែរ · ឈ្មោះឯកសារត្រូវ', async (_why, breaks, reason) => {
        breaks();
        await run();
        await settle();
        expect(said()).toEqual([expect.stringMatching(/^❌ Export (Excel|CSV) បរាជ័យ! .*សាកម្តងទៀត/)]);
        expect(said()[0]).toMatch(reason);
        expect(said()[0]).toContain(ext === '.csv' ? 'Export CSV' : 'Export Excel');
        expect(said()[0]).not.toMatch(/ENOSPC|device|sharing|writeFile/);
    });

    it('កំហុសផ្សេង ➜ មូលហេតុពិតនៅដដែល · ឈ្មោះឯកសារត្រូវ', async () => {
        h.share.mockRejectedValue(new Error('Unable to share'));
        await run();
        await settle();
        expect(said()).toEqual([`❌ Export ${ext === '.csv' ? 'CSV' : 'Excel'} បរាជ័យ! Unable to share`]);
    });

    it('browser ៖ ទាញយកភ្លាម ➜ ✅ គ្មានផ្ទាំង Share', async () => {
        h.native = false;
        await run();
        await settle();
        expect(h.share).not.toHaveBeenCalled();
        expect(h.downloads).toHaveBeenCalledOnce();
        expect(said()).toEqual([expect.stringMatching(/^✅ .*ជោគជ័យ/)]);
    });
});

describe('«🔒 ចាក់សោពេលបើក App» ៖ ការលើកលែងសោចប់ជាមួយផ្ទាំង Share ឬផ្ទាំងបោះពុម្ព', () => {
    const unlocked = () => Object.assign(securityState, { appIsLocked: false, appLockVeiled: false, appLockAwayNoted: false });
    /** ចុច Home រួចបើក App វិញ ➜ `true` = App សុំ PIN */
    const leaveAndReturn = () => { noteAppLockAway(); relockAppAfterAway(); const locked = securityState.appIsLocked; unlocked(); return locked; };
    beforeEach(() => {
        appLocalStore.setItem('zoew_security_pin_hash', 'test-hash');
        appLocalStore.setItem('zoew_app_lock_v1', '1');
        unlocked();
        securityState.appLockExcuseAt = 0;
    });
    afterEach(() => { appLocalStore.removeItem('zoew_security_pin_hash'); appLocalStore.removeItem('zoew_app_lock_v1'); unlocked(); securityState.appLockExcuseAt = 0; });

    const share = () => exportDataAsCsvForSheets();
    const print = async () => { await Promise.resolve(printCurrentView('ZoeW')).catch(() => {}); };
    for (const [name, run, door] of [['Share', share, h.share], ['បោះពុម្ព', print, h.print]] as const) {
        it('⛔ ' + name + ' ៖ ផ្ទាំងមិនបើក (កំហុសភ្លាម) ➜ ចេញពី App ក្នុង ១ នាទី ➜ ចាក់សោ', async () => {
            door.mockRejectedValue(new Error('Unable to start'));
            await run();
            await settle();
            expect(door).toHaveBeenCalledOnce();
            expect(leaveAndReturn()).toBe(true);
        });

        it(name + ' ៖ ផ្ទាំងបាំង App ➜ មិនចាក់សោ · ការចាកចេញបន្ទាប់ ➜ ចាក់សោ', async () => {
            const during: boolean[] = [];
            door.mockImplementation(async () => { during.push(leaveAndReturn()); return {}; });
            await run();
            await settle();
            expect(during).toEqual([false]);
            expect(leaveAndReturn()).toBe(true);
        });
    }
});
