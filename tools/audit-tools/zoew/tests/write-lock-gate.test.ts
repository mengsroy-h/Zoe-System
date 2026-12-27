import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from '../../../../ZoeW/src/app/actions';
import { fieldValue, refTo } from '../../../../ZoeW/src/app/refs';
import { ACTION_REGISTRY } from '../../../../ZoeW/src/core/action-registry';
import { dataState, firebaseState, scanState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { resetBatchScan, startBatchScan } from '../../../../ZoeW/src/features/batch-scan';
import { triggerScanAction } from '../../../../ZoeW/src/features/scan-action';
import { enqueueScannedBarcodes, fillScanQueueRow, importScanQueue, resetScanQueue, scanQueueState } from '../../../../ZoeW/src/features/scan-queue';
import { connectionFlowSnapshot } from '../../../../ZoeW/src/services/connection-flow';
import { createScanEvidenceJournal } from '../../../../ZoeW/src/services/scan-evidence';
import { pendingScanScope } from '../../../../ZoeW/src/services/scan-pending';
import { WRITE_ACTIONS } from '../../../../ZoeW/src/services/write-lock';
import * as modal from '../../../../ZoeW/src/ui/modal';
import * as toast from '../../../../ZoeW/src/ui/toast';
import { createScanMemorySdk } from './helpers/scan-memory-sdk';
import { acceptFixtureSession } from './helpers/accepted-session';
import { TOPIC, SCOPE, UID, HOST, firebaseLife, supabaseLife } from './helpers/unproven-writes';

/**
 * A966 ៖ ទូរស័ព្ទដែលមានការសរសេរចាស់មិនទាន់ផ្ទៀងផ្ទាត់ (`phase === 'blocked'`) បដិសេធការសរសេរថ្មីទាំងអស់។ មុននេះប៊ូតុងនីមួយៗនិយាយខុសៗគ្នា
 * («បរាជ័យក្នុងការ Save» · «កំពុងរង់ចាំផ្ទៀងផ្ទាត់» · «កុំស្កេនម្ដងទៀត») គ្មានមួយណាប្រាប់ផ្លូវចេញទេ ហើយ «📥 បញ្ចូល» ដកកញ្ចប់ចេញពីជួរ
 * ទាំងដែលមិនទាន់ផ្ញើអ្វីសោះ។ ឥឡូវទ្វារតែមួយឆ្លើយមុនចាប់ផ្ដើម ៖ មិនបានធ្វើ · មូលហេតុ · ផ្លូវចេញ។
 */

const calls = vi.hoisted(() => [] as string[]);
vi.mock('../../../../ZoeW/src/core/action-registry', async (original) => {
    const real: any = await original();
    return { ...real, lookupAction: (name: string) => real.lookupAction(name) && (() => { calls.push(name); }) };
});

/** សកម្មភាពដែលមិនសរសេរទិន្នន័យហាង ➜ ទូរស័ព្ទជាប់សោនៅតែធ្វើបាន (ឈ្មោះថ្មីណាត្រូវចូលមួយក្នុងចំណោមបញ្ជីពីរ) */
const FREE = `acceptAsk retrySessionVerification openZtoPalmSign connectSharedZtoPalm disconnectZtoPalm submitZtoPalmLogin applySetupLinkFromInput applySheetImportHeaderRow
askForgetAppLockPin backToLoginForm cancelApkUpdate cancelLocationChange cancelLogout cancelPermanentDelete cancelPinEntryFlow cancelPinSetupFlow cancelChangePinFlow
drawerChangePinFlow saveChangedSecurityPin cancelRestoreItem cancelScannedRemoval checkForAppUpdate clearNotifications closeCameraManually closeConfigQrScanner
closeEditBarcodeModal closeModal closeRecentlyDeletedModal closeSheetImportModal closeSideDrawer closeZtoListSyncModal closeZtoSyncModal confirmLogout promptLogout
connectPendingSetupLink debouncedSearchByPhone decodeConfigQrImage decodeImageFile dismissPhoneModal drawerAppLockFlow drawerAuthFlow drawerBiometricFlow drawerConfigFlow
drawerCustomerTableFlow drawerDiscardPendingWritesFlow drawerLockerSettingsFlow drawerLookupApiFlow drawerSheetImportFlow drawerZtoAutoCloseFlow drawerZtoListSyncFlow
editSheetImportConfig explainZtoReopenLock explainZtoRestoreBlock exportDataAsCsvForSheets exportDataAsExcel exportDataAsPDF exportMonthlyReportAsExcel exportMonthlyReportAsPDF
filterCustomerDataTable filterDataByCustomDate filterDataByDate filterRecentlyDeleted forgetAppLockPin handleCallAction handleSheetImportFileInput loadSheetImportSelectedSheet
logoutApp moreMenuExport moreMenuMonthlyReport moreMenuRecentlyDeleted moreMenuViewList openBatchScanModal openCallMarkModal pullSheetListToScanQueue reloadCustomerDataTable
openCollectedStatsModal renameShopDevice openConfigQrScanner openDailyStatsModal openHealthCheck openLockerPicker openNotifyDrawer openRegisterForm openResetPasswordForm
openSideDrawer openViewListModal openZtoListSyncModal openZtoSyncModal pickSheetImportFile recheckZtoPickupStatus renderEntryList renderLockerList renderMonthlyReport
renderSheetImportPreview requestCameraPermission resetSheetImportFileSelection runAppLockBiometric runBiometricUnlock runHealthCheck runSheetImport runSheetImportClear
runZtoListSyncPreview saveFirebaseConfig saveLockerSettings saveLookupApiConfig selectLookupMode saveNewSecurityPin saveSheetImportConfig searchByPhone selectConfigBackend
selectCustomLocker setEntryScanMode setThemePreference startNextStepZto showMoreHistoryRows showMoreTrashRows startApkUpdate startBatchScan stopBatchScan
submitLicenseInvitation cancelLicenseInvitation editLicenseInvitation submitActivationKey repairSeatEnrollmentIdentity prepareSeatEnrollment clearSeatEnrollment
openSeatEnrollment closeSeatEnrollment submitAppLockForm submitLoginForm submitManualBarcode submitRegisterForm submitResetPasswordForm submitSecurityPinForm switchAppPage
testLookupApiConfig toggleConfigManual toggleDrawerGroup toggleHeaderMoreDropdown toggleMoreDropdown toggleNotifyGroup togglePush toggleRememberPassword toggleTorch
toggleTrashGroup toggleTrashReasonFilter updateBatchScanCount verifySecurityPin connectLabelPrinter disconnectLabelPrinter printLatestPhoneLabel toggleLabelAutoPrint
toggleLabelFastSend`.split(/\s+/);

const WAY_OUT = ['ឧបករណ៍', 'លុបការសរសេររង់ចាំ'];
const LOCKED = expect.stringMatching(/^⚠️ .*មិនបានធ្វើទេ — ការសរសេរចាស់.*☰ ➜ «ឧបករណ៍» ➜ «លុបការសរសេររង់ចាំ» \(PIN\)។$/);
let toasts: string[], opened: string[], memory: ReturnType<typeof createScanMemorySdk>;
const phase = () => connectionFlowSnapshot().phase;

/** ហាងមួយដែលភ្ជាប់រួច ៖ `blocked` = adapter រាយការណ៍ការសរសេរជាប់ */
function shop(blocked: number) {
    const options = { databaseURL: HOST };
    memory = createScanMemorySdk();
    Object.assign(firebaseState, { fb: memory.sdk, db: { app: { options }, recoveryState: () => ({ blocked, recovering: false, pending: 0 }) }, auth: { currentUser: { uid: UID }, app: { options } },
        firebaseConfig: options, dbRefHistory: { path: 'zoew_scan_history_cod_dod' } });
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify(options));
    firebaseState.authGeneration++;
    acceptFixtureSession();
}
const evidence = () => createScanEvidenceJournal(appLocalStore, 2).list(pendingScanScope());

beforeEach(() => {
    localStorage.clear();
    calls.length = 0;
    toasts = []; opened = [];
    dbListenerPendingPaths.clear();
    Object.assign(firebaseState, { isInitializingFirebase: false, firebaseSdkUnavailable: false, isDatabaseConnected: true, isDatabaseInitialized: true, dbListenersFailed: false,
        authLoginOperation: null, sessionExpiryCheck: 'live', serverClockTrusted: true });
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: false }));
    resetScanQueue(); resetBatchScan();
    Object.assign(dataState, { scanHistory: [], deletedItems: [] });
    Object.assign(uiState, { isModalOpen: false, modalStack: [], entryScanMode: 'parcel', activeLocker: 'A1' });
    scanState.pendingBarcode = '';
    vi.spyOn(toast, 'showToast').mockImplementation((message: any) => { toasts.push(String(message)); return 0; });
    vi.spyOn(modal, 'openModalHelper').mockImplementation((id: any) => { opened.push(String(id)); });
});
afterEach(() => { resetScanQueue(); resetBatchScan(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('A966 ៖ ទ្វារតែមួយសម្រាប់ទូរស័ព្ទដែលមានការសរសេរចាស់ជាប់', () => {
    it('សកម្មភាពនីមួយៗក្នុង registry ត្រូវបានបែងចែករួច ៖ សរសេរហាង ឬមិនសរសេរ', () => {
        const names = Object.keys(ACTION_REGISTRY);
        expect(names.filter(name => WRITE_ACTIONS.has(name) === FREE.includes(name))).toEqual([]);
        expect([...WRITE_ACTIONS, ...FREE].filter(name => !names.includes(name))).toEqual([]);
        expect(new Set(FREE).size).toBe(FREE.length);
    });

    it.each(['firebase', 'supabase'] as const)('%s ៖ ជួរជាប់ពិតក្នុង transport ពិត ➜ ការសរសេរនីមួយៗឆ្លើយផ្លូវចេញដដែល · អ្វីផ្សេងនៅដើរ', async (backend) => {
        const op = { k: 'set', p: ['zoew_scan_history_cod_dod', 'row_1'], v: { id: 'row_1', phone: '012345678' } };
        const row: any = { v: 1, opId: 'operation_stuck_row_0001', ops: [op], sentAfter: 0 };
        let life: any;
        if (backend === 'firebase') {
            Object.assign(row, { scope: HOST + '/|' + UID, topic: 'firebase', stage: 'sent', queuedAt: 0, hash: 'f'.repeat(64) });
            localStorage.setItem('zoew_connection_writes_v1:' + encodeURIComponent(row.scope) + ':' + encodeURIComponent(row.topic) + ':' + row.opId, JSON.stringify(row));
            life = firebaseLife();
            firebaseState.fb = memory?.sdk || createScanMemorySdk().sdk as any;
        } else {
            shop(0);
            Object.assign(row, { scope: SCOPE, topic: TOPIC, writeProtocol: 2, stage: 'unresolved', awaitingRecovery: true, queuedAt: Date.now() });
            localStorage.setItem('zoew_connection_writes_v1:' + encodeURIComponent(row.scope) + ':' + encodeURIComponent(row.topic) + ':' + row.opId, JSON.stringify(row));
            life = supabaseLife();
            firebaseState.db = life.db;
        }
        await life.settle();
        expect([life.state().blocked, phase()]).toEqual([1, 'blocked']);
        for (const name of WRITE_ACTIONS) { toasts.length = 0; act(name); expect([name, toasts]).toEqual([name, [LOCKED]]); }
        expect(calls).toEqual([]);
        toasts.length = 0;
        for (const name of FREE) act(name);
        expect(calls).toEqual(FREE);
        expect(toasts).toEqual([]);
        life.close();
    });

    it('គ្មានការសរសេរជាប់ ➜ គ្រប់សកម្មភាពដើរដូចធម្មតា គ្មានសារ', () => {
        shop(0);
        expect(phase()).toBe('ready');
        for (const name of Object.keys(ACTION_REGISTRY)) act(name);
        expect(calls).toEqual(Object.keys(ACTION_REGISTRY));
        expect(toasts).toEqual([]);
    });

    it('ឈ្មោះប៊ូតុងក្នុងសារ មានពិតក្នុង ☰', () => {
        shop(1);
        act('toggleCloseStatus');
        const drawer = readFileSync(path.resolve(__dirname, '../../../../ZoeW/src/app/components/SideDrawer.tsx'), 'utf8');
        expect([...toasts[0].matchAll(/«([^»]+)»/g)].map(found => found[1])).toEqual(WAY_OUT);
        for (const name of WAY_OUT) expect(drawer).toContain(name);
    });
});

describe('A966 ៖ ការស្កេនលើទូរស័ព្ទជាប់សោ', () => {
    const CODES = ['77130500000201', '77130500000202'];
    const lookupOn = () => appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, fastMode: true, url: 'https://example.invalid/x?barcode={barcode}', phoneField: 'phone', codField: 'cod', dodField: 'dod' }));
    const waitFound = async () => { for (let i = 0; i < 400 && scanQueueState.rows.some(row => row.state !== 'found'); i++) await new Promise(next => setTimeout(next, 5)); expect(scanQueueState.rows.map(row => row.state)).toEqual(CODES.map(() => 'found')); };
    const queued = async (blocked: number) => {
        lookupOn();
        vi.stubGlobal('fetch', async () => Response.json({ phone: '012345678', cod: 5, dod: 1 }));
        shop(0);
        enqueueScannedBarcodes(CODES);
        await waitFound();
        (firebaseState.db as any).recoveryState = () => ({ blocked, recovering: false, pending: 0 });
        toasts.length = 0; opened.length = 0;
    };

    it('«📥 បញ្ចូល» ➜ កញ្ចប់ទាំងអស់នៅក្នុងជួរដដែល · គ្មានភស្តុតាងស្កេន · គ្មានអ្វីផ្ញើទៅ Server', async () => {
        await queued(1);
        const before = JSON.stringify(memory.get(''));
        await importScanQueue();
        expect(toasts).toEqual([LOCKED]);
        expect(scanQueueState.rows.map(row => [row.code, row.state])).toEqual(CODES.map(code => [code, 'found']));
        expect([evidence().length, scanQueueState.importing, JSON.stringify(memory.get(''))]).toEqual([0, false, before]);
    });

    it('«✏️ បំពេញ» ➜ ផ្ទាំងជួរមិនបិទ · ផ្ទាំងបញ្ចូលមិនបើក', async () => {
        await queued(1);
        const closed = vi.spyOn(modal, 'closeModal');
        fillScanQueueRow(CODES[0]);
        expect([toasts, opened, closed.mock.calls.length, scanState.pendingBarcode]).toEqual([[LOCKED], [], 0, '']);
    });

    it('ស្កេនចូលជួរ «📥» នៅធ្វើបាន (ជួរនៅក្នុងទូរស័ព្ទ មិនសរសេរហាង)', async () => {
        lookupOn();
        vi.stubGlobal('fetch', async () => Response.json({ phone: '012345678', cod: 5, dod: 1 }));
        shop(1);
        triggerScanAction(CODES[0]);
        expect(scanQueueState.rows.map(row => row.code)).toEqual([CODES[0]]);
        expect(toasts.filter(text => text.includes('មិនបានធ្វើទេ'))).toEqual([]);
        await vi.waitFor(() => expect(scanQueueState.rows[0].state).toBe('found'));
    });

    it.each(['parcel', 'locker', 'remove'])('ស្កេនផ្ទាល់ក្នុងរបៀប «%s» ➜ ប្រាប់លេខ Barcode និងផ្លូវចេញ · មិនបើកផ្ទាំងណា', (mode) => {
        shop(1);
        uiState.entryScanMode = mode as any;
        triggerScanAction(CODES[0]);
        expect([toasts, opened, scanState.pendingBarcode]).toEqual([[LOCKED], [], '']);
        expect(toasts[0]).toContain('Barcode (' + CODES[0] + ')');
    });

    it('របៀប «មើលលេខ» គ្រាន់តែអាន ➜ នៅដើរ', () => {
        shop(1);
        uiState.entryScanMode = 'phone' as any;
        triggerScanAction(CODES[0]);
        expect(toasts.filter(text => text.includes('មិនបានធ្វើទេ'))).toEqual([]);
    });

    it('បញ្ចូលច្រើនដោយគ្មានជួរ «📥» ➜ អក្សរដែលវាយរួចនៅដដែល ហើយផ្ទាំងមិនបិទ', () => {
        const box = document.createElement('textarea');
        refTo('batchBarcodeInput')(box as any);
        try {
            shop(1);
            box.value = CODES.join('\n');
            const closed = vi.spyOn(modal, 'closeModal');
            startBatchScan();
            expect([toasts, fieldValue('batchBarcodeInput'), closed.mock.calls.length]).toEqual([[LOCKED], CODES.join('\n'), 0]);
        } finally { refTo('batchBarcodeInput')(null); }
    });

    it('បញ្ចូលច្រើនពេលមានជួរ «📥» ➜ កញ្ចប់ចូលជួរធម្មតា (ជួរនៅក្នុងទូរស័ព្ទ)', () => {
        const box = document.createElement('textarea');
        refTo('batchBarcodeInput')(box as any);
        try {
            lookupOn();
            vi.stubGlobal('fetch', () => new Promise(() => {}));
            shop(1);
            box.value = CODES.join('\n');
            startBatchScan();
            expect(scanQueueState.rows.map(row => row.code)).toEqual(CODES);
            expect([fieldValue('batchBarcodeInput'), toasts.filter(text => text.includes('មិនបានធ្វើទេ'))]).toEqual(['', []]);
        } finally { refTo('batchBarcodeInput')(null); }
    });

    it('ដោះសោរួច ➜ «📥 បញ្ចូល» ដដែល រក្សាទុកកញ្ចប់ទាំងអស់', async () => {
        await queued(1);
        await importScanQueue();
        (firebaseState.db as any).recoveryState = () => ({ blocked: 0, recovering: false, pending: 0 });
        toasts.length = 0;
        await importScanQueue();
        expect(scanQueueState.rows).toEqual([]);
        expect(toasts.join('\n')).toContain('2');
        const saved = Object.values(memory.get('zoew_scan_history_cod_dod') || {}).flatMap((item: any) => (item.barcodes || []).map((barcode: any) => barcode.code));
        expect(saved.sort()).toEqual(CODES);
    });
});
