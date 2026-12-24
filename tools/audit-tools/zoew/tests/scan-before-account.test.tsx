/**
 * A860 ៖ server ចូលគណនីឆ្លើយយឺត ➜ បុគ្គលិកប្រើ App មុនគណនីបើករួច (វាស់ក្នុង browser ពិត ៖ រហូតដល់ ៦០ វិនាទី)។
 * - «យល់ព្រម» មុនគណនីបើករួច ➜ ប្រាប់មូលហេតុពិត · ផ្ទាំងនៅបើក · លេខដែលវាយនៅដដែល · មិនសរសេរ
 * - គណនីដំបូងមកដល់ ➜ កញ្ចប់ក្នុងផ្ទាំងនោះរក្សាទុកបាន ⛔ មិនថា «ហាង ឬគណនីបានប្តូរ»
 * - ទិសផ្ទុយ ៖ ហាង ឬគណនីប្តូរពិត ➜ នៅតែមិនរក្សាទុក (កញ្ចប់ហាង A មិនចូលហាង B)
 * - Locker · «🔎 មើលលេខ» · បញ្ជី · ធុងសំរាម ➜ ⛔ មិនអះអាងថា «រកមិនឃើញ» ឬ «គ្មាន» ពេលទិន្នន័យមិនទាន់មកដល់
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../ZoeW/src/features/license', async (orig) => ({
    ...(await orig<typeof import('../../../../ZoeW/src/features/license')>()), proceedAfterLogin: vi.fn(async () => true)
}));

import { dataState, firebaseState, scanState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { getServerNow, pendingRegistryReleases } from '../../../../ZoeW/src/core/clock';
import { getFormattedDate } from '../../../../ZoeW/src/core/timezone';
import { appLocalStore, appSessionStore } from '../../../../ZoeW/src/core/storage';
import { dbListenerFailedPaths, dbListenerPendingPaths, VIEW_NOT_MEASURABLE_NOTICE } from '../../../../ZoeW/src/core/text';
import { modalIsOpen } from '../../../../ZoeW/src/core/modals';
import { fieldValue, setFieldValue } from '../../../../ZoeW/src/app/refs';
import { PageEntry } from '../../../../ZoeW/src/app/components/PageEntry';
import { PhoneModal } from '../../../../ZoeW/src/app/components/modals/PhoneModal';
import { setupAuthListener } from '../../../../ZoeW/src/features/auth';
import { handleLockerScan } from '../../../../ZoeW/src/features/locker-assign';
import { resetPhoneView, showScannedPhone } from '../../../../ZoeW/src/features/phone-view';
import { currentScanSource } from '../../../../ZoeW/src/features/data-source';
import { confirmPhone, triggerScanAction } from '../../../../ZoeW/src/features/scan-action';
import { resetScanQueue, scanQueueState } from '../../../../ZoeW/src/features/scan-queue';
import { renderRecentlyDeleted } from '../../../../ZoeW/src/features/trash';
import { handleDbListenerError, noteDbListenerAlive } from '../../../../ZoeW/src/services/db-listeners';
import { refreshEntryPagePanels, renderEntryList } from '../../../../ZoeW/src/ui/entry-list';
import { mount, step, unmount } from './native/react-harness';

const CODE = '771230000111';
const PHONE = '096444333';
const shop = (name: string) => ({ databaseURL: 'https://' + name + '.firebaseio.com' });
let account: (user: any) => void;
let writes: string[];

const messages = () => uiState.toasts.map((t: any) => String(t.msg || ''));
const said = (part: string) => messages().some((m) => m.includes(part));
const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };

function openApp(name = 'early-shop', dbName = 'original') {
    const options = shop(name);
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify(options));
    firebaseState.firebaseConfig = options as any;
    firebaseState.db = { name: dbName, app: { options } } as any;
    firebaseState.auth = { currentUser: null, app: { options } } as any;
    const admitted: Record<string, any> = {};
    firebaseState.fb = {
        ref: (db: any, path = '') => ({ db, path }),
        get: async (ref: any) => ({ val: () => admitted[ref.path] ?? null, exists: () => ref.path in admitted }),
        update: async (_ref: any, changes: any) => { Object.assign(admitted, changes); },
        runTransaction: (ref: any) => { writes.push(ref.db.name + ':' + ref.path); return new Promise(() => {}); },
        onAuthStateChanged: (_auth: any, listener: any) => { account = listener; return () => {}; }
    } as any;
    setupAuthListener();
}
function accountArrives(uid: string) {
    const user = { uid };
    (firebaseState.auth as any).currentUser = user;
    account(user);
    firebaseState.sessionExpiryCheck = 'live';
}
function scanAndType() {
    step(() => { triggerScanAction(CODE); });
    expect(modalIsOpen('phoneModal'), 'លក្ខខណ្ឌមុន ៖ ផ្ទាំងកញ្ចប់បើក').toBe(true);
    step(() => { setFieldValue('modalPhoneInput', PHONE); });
}

beforeEach(() => {
    vi.useFakeTimers();
    appLocalStore.clear(); appSessionStore.clear();
    writes = [];
    Object.assign(firebaseState, { isInitializingFirebase: false, isDatabaseInitialized: false, serverClockTrusted: true, sessionExpiryCheck: 'live',
        authUnsubscribe: null, authRecoveryTimeout: null, authLoginOperation: null });
    dbListenerPendingPaths.clear(); dbListenerFailedPaths.clear(); pendingRegistryReleases.clear();
    resetScanQueue(); resetPhoneView();
    dataState.scanHistory = []; dataState.deletedItems = [];
    Object.assign(uiState, { toasts: [], modalDisplay: {}, modalStack: [], isModalOpen: false, entryScanMode: 'parcel', currentAppPage: 'entry', activeLocker: '', deletedSearchQuery: '' });
    scanState.pendingBarcode = ''; scanState.pendingScanSession = null;
    viewState.phoneModalBusy = false;
    mount(<><PageEntry /><PhoneModal /></>);
    openApp();
});
afterEach(() => {
    unmount();
    firebaseState.authUnsubscribe?.();
    Object.assign(firebaseState, { authUnsubscribe: null, isDatabaseInitialized: false, auth: null, db: null, fb: null });
    Object.assign(uiState, { toasts: [], modalDisplay: {}, modalStack: [], isModalOpen: false, entryScanMode: 'parcel', activeLocker: '' });
    vi.clearAllTimers(); vi.useRealTimers();
    appLocalStore.clear();
});

describe('A860 ៖ ផ្ទាំងកញ្ចប់ដែលបើកមុនគណនីបើករួច', () => {
    it('⛔ «យល់ព្រម» មុនគណនីបើករួច ➜ មូលហេតុពិត · ផ្ទាំង និងលេខដែលវាយនៅដដែល · មិនសរសេរ', async () => {
        scanAndType();
        await confirmPhone(false); await settle();
        expect(said('ទំហំផ្ទុក'), 'មិនមែនបញ្ហាទំហំផ្ទុក ៖ ' + messages()).toBe(false);
        expect(messages().some((m) => m.includes('គណនី') && m.includes('មិនទាន់រក្សាទុក')), 'សារ ៖ ' + messages()).toBe(true);
        expect(modalIsOpen('phoneModal')).toBe(true);
        expect(fieldValue('modalPhoneInput')).toBe(PHONE);
        expect(viewState.phoneModalBusy).toBe(false);
        expect(writes).toEqual([]);
    });

    it('⛔ គណនីដំបូងមកដល់ ➜ «យល់ព្រម» ម្ដងទៀតចាប់ផ្តើមរក្សាទុកក្នុងហាងនោះ (មិនថា «ហាង ឬគណនីបានប្តូរ»)', async () => {
        scanAndType();
        await confirmPhone(false); await settle();
        step(() => { accountArrives('staff-1'); });
        expect(modalIsOpen('phoneModal'), 'ផ្ទាំងនៅបើក').toBe(true);
        expect(fieldValue('modalPhoneInput')).toBe(PHONE);
        void confirmPhone(false); await settle();
        expect(said('បានប្តូរ'), String(messages())).toBe(false);
        expect(writes).toContain('original:zoew_barcode_registry/' + CODE);
    });

    it('Supabase ៖ ហាងស្គាល់តែពេលគណនីមកដល់ ហើយភ្ជាប់ ZTO ➜ កញ្ចប់ចូលជួរ «📥» (មិនឲ្យស្កេនម្ដងទៀត)', async () => {
        firebaseState.authUnsubscribe?.();
        const options = { supabaseUrl: 'https://early.supabase.co' };
        appLocalStore.setItem('zoew_firebase_config', JSON.stringify(options));
        appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: '/.netlify/functions/zto-order-detail', shop: options.supabaseUrl + '#tenant-1' }));
        let tenant = '';
        firebaseState.firebaseConfig = options as any;
        firebaseState.db = { name: 'original', app: { options } } as any;
        firebaseState.auth = { currentUser: null, app: { options } } as any;
        Object.assign(firebaseState.fb as any, { __supabase: true, tenantScope: () => tenant });
        setupAuthListener();
        scanAndType();
        expect(currentScanSource(), 'លក្ខខណ្ឌមុន ៖ ហាងមិនទាន់ស្គាល់').toBe('sheet');
        tenant = 'tenant-1';
        step(() => { accountArrives('staff-1'); });
        expect(currentScanSource(), 'លក្ខខណ្ឌមុន ៖ ហាងនេះភ្ជាប់ ZTO').toBe('zto');
        await confirmPhone(false); await settle();
        expect(modalIsOpen('phoneModal')).toBe(false);
        expect(scanQueueState.rows.map((r: any) => r.code)).toEqual([CODE]);
        expect(said('សូមស្កេនម្ដងទៀត'), String(messages())).toBe(false);
        expect(messages().some((m) => m.includes(CODE) && m.includes('📥')), String(messages())).toBe(true);
        expect(writes).toEqual([]);
    });

    it('ទិសផ្ទុយ ៖ គណនីទី ២ ជំនួសគណនីទី ១ ➜ ផ្ទាំងដែលបើកក្រោមគណនីទី ១ មិនរក្សាទុក', async () => {
        step(() => { accountArrives('staff-1'); });
        scanAndType();
        const opened = scanState.pendingScanSession;
        step(() => { accountArrives('staff-2'); });
        scanState.pendingBarcode = CODE; scanState.pendingScanSession = opened;
        void confirmPhone(false); await settle();
        expect(writes).toEqual([]);
        expect(said(CODE) && said('បានប្តូរ'), String(messages())).toBe(true);
    });

    it('ទិសផ្ទុយ ៖ Config ហាងផ្សេងមកមុនគណនី ➜ កញ្ចប់ដែលស្កេនក្នុងហាងមុនមិនចូលហាងថ្មី', async () => {
        scanAndType();
        firebaseState.authUnsubscribe?.();
        openApp('other-shop', 'other');
        step(() => { accountArrives('staff-1'); });
        void confirmPhone(false); await settle();
        expect(writes).toEqual([]);
        expect(said('បានប្តូរ'), String(messages())).toBe(true);
    });

    it('ទិសផ្ទុយ ៖ server ឆ្លើយថាគ្មានគណនី រួចមនុស្សម្នាក់ចូល ➜ ផ្ទាំងចាស់មិនរក្សាទុកទៅគណនីនោះ', async () => {
        scanAndType();
        step(() => { account(null); });
        step(() => { accountArrives('someone-else'); });
        void confirmPhone(false); await settle();
        expect(writes).toEqual([]);
    });
});

describe('A860 ៖ ទិន្នន័យមិនទាន់មកដល់ ≠ «គ្មាន»', () => {
    it('⛔ ស្កេនដាក់ Locker ➜ មិនថា «រកមិនឃើញ» ហើយឲ្យបញ្ចូលកញ្ចប់ម្ដងទៀត', () => {
        uiState.activeLocker = 'L-02';
        step(() => { handleLockerScan(CODE); });
        expect(said('រកមិនឃើញ'), String(messages())).toBe(false);
        expect(said('មិនទាន់ Sync'), String(messages())).toBe(true);
    });
    it('ទិសផ្ទុយ ៖ ទិន្នន័យមកគ្រប់ ➜ Locker ប្រាប់ថារកមិនឃើញដូចធម្មតា', () => {
        uiState.activeLocker = 'L-02'; firebaseState.isDatabaseInitialized = true;
        step(() => { handleLockerScan(CODE); });
        expect(said('រកមិនឃើញ'), String(messages())).toBe(true);
    });

    it.each([['មុនគណនីបើករួច', false], ['ប្រវត្តិកំពុងទាញ', true]])('⛔ «🔎 មើលលេខ» ៖ %s ➜ មិនថា «រកមិនឃើញក្នុងប្រវត្តិ»', (_label, opened) => {
        firebaseState.isDatabaseInitialized = opened; if (opened) dbListenerPendingPaths.add('history');
        expect(showScannedPhone(CODE)).toBe(false);
        expect(viewState.phoneViewRecent[0]).toMatchObject({ code: CODE, state: 'warn' });
        expect(viewState.phoneViewRecent[0].note).not.toContain('រកមិនឃើញ');
        expect(viewState.phoneViewRecent[0].note).toContain('មិនទាន់មកដល់');
    });
    it('ទិសផ្ទុយ ៖ «🔎 មើលលេខ» ទិន្នន័យមកគ្រប់ ➜ «រកមិនឃើញក្នុងប្រវត្តិ»', () => {
        firebaseState.isDatabaseInitialized = true;
        showScannedPhone(CODE);
        expect(viewState.phoneViewRecent[0].note).toContain('រកមិនឃើញក្នុងប្រវត្តិ');
    });

    it.each([['មុនគណនីបើករួច', false, false, true], ['ប្រវត្តិកំពុងទាញ', true, true, true], ['ទិន្នន័យមកគ្រប់', true, false, false]])(
        'បញ្ជី «បញ្ចូលថ្ងៃនេះ» និងធុងសំរាម ៖ %s', (_label, opened, loading, waiting) => {
            firebaseState.isDatabaseInitialized = opened;
            if (loading) { dbListenerPendingPaths.add('history'); dbListenerPendingPaths.add('deleted'); }
            step(() => { renderEntryList(); renderRecentlyDeleted(); });
            const shown = document.getElementById('entryListEmptyState')!;
            expect(shown.classList.contains('hidden')).toBe(false);
            expect(shown.textContent!.includes('មិនទាន់មានកញ្ចប់បញ្ចូលថ្ងៃនេះទេ')).toBe(!waiting);
            expect(shown.textContent!.includes(VIEW_NOT_MEASURABLE_NOTICE)).toBe(waiting);
            expect(uiState.trashView.empty === VIEW_NOT_MEASURABLE_NOTICE).toBe(waiting);
        });

    it.each([['parcel', 'entryListEmptyState', 'មិនទាន់មានកញ្ចប់បញ្ចូលថ្ងៃនេះទេ'], ['locker', 'lockerListEmptyState', 'មិនទាន់មានទិន្នន័យកំណត់ទីតាំងនៅឡើយទេ']] as const)(
        'បញ្ជី %s ៖ ហាងថ្មីគ្មានកញ្ចប់ ➜ ចម្លើយទទេដំបូងប្តូរ «⏳» ទៅ «មិនទាន់មាន» · ការទាញដាច់ ➜ ត្រឡប់ទៅ «⏳»', (mode, id, none) => {
            uiState.entryScanMode = mode; firebaseState.isDatabaseInitialized = true;
            step(() => { dbListenerPendingPaths.add('history'); firebaseState.touch(); });
            step(() => { refreshEntryPagePanels(); });
            const shown = document.getElementById(id)!;
            expect(shown.classList.contains('hidden')).toBe(false);
            expect(shown.textContent).toContain(VIEW_NOT_MEASURABLE_NOTICE);
            step(() => { noteDbListenerAlive('history'); });
            expect(shown.textContent).toContain(none);
            step(() => { handleDbListenerError(new Error('fixture'), 'history'); });
            expect(shown.textContent).toContain(VIEW_NOT_MEASURABLE_NOTICE);
            step(() => { noteDbListenerAlive('history'); });
            expect(shown.textContent).toContain(none);
        });

    it.each([['parcel', 'entryListSearchInput', 'entryListEmptyState'], ['locker', 'lockerListSearchInput', 'lockerListEmptyState']] as const)(
        '⛔ ស្វែងរកក្នុងបញ្ជី %s មិនត្រូវ ➜ «រកមិនឃើញ» មិនមែន «មិនទាន់មាន» (កញ្ចប់ថ្ងៃនេះនៅមាន)', (mode, field, id) => {
            const now = getServerNow();
            uiState.entryScanMode = mode; firebaseState.isDatabaseInitialized = true;
            dataState.scanHistory = [{ id: 'p1', phone: PHONE, scanDate: getFormattedDate(new Date(now)), createdAt: now, cod: 1, dod: 0, barcodes: [{ code: CODE, cod: 1, dod: 0, locker: 'L-02' }] }] as any;
            step(() => { refreshEntryPagePanels(); });
            const shown = document.getElementById(id)!;
            expect(shown.classList.contains('hidden'), 'លក្ខខណ្ឌមុន ៖ បញ្ជីមាន ១ ជួរ').toBe(true);
            step(() => { setFieldValue(field, '0777777777'); refreshEntryPagePanels(); });
            expect(shown.classList.contains('hidden')).toBe(false);
            expect(shown.textContent).toContain('រកមិនឃើញ');
            expect(shown.textContent).not.toContain('មិនទាន់មាន');
        });

    it('ជួរ «📥» នៅដដែល ៖ លេខដែលស្កេនមុនគណនីបើករួច រង់ចាំគណនី', () => {
        appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://lookup.invalid/x', shop: shop('early-shop').databaseURL }));
        step(() => { triggerScanAction(CODE); });
        expect(modalIsOpen('phoneModal')).toBe(false);
        expect(scanQueueState.rows.map((r: any) => r.code)).toEqual([CODE]);
    });
});
