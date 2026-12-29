import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setPartialBackendFixtureValue } from './helpers/backend-fixture';
import { firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { palmSignState } from '../../../../ZoeW/src/core/palm-sign-state';
import { allStores } from '../../../../ZoeW/src/core/store';
import { appLocalStore, appSessionStore } from '../../../../ZoeW/src/core/storage';
import { createLifecycleScope, type LifecycleScope } from '../../../../ZoeW/src/platform/lifecycle-scope';
import { logoutApp, setupAuthListener } from '../../../../ZoeW/src/features/auth';
import { labelPrinterState } from '../../../../ZoeW/src/features/label-printer';
import { palmSignOutboxState, setupPalmSignOutbox } from '../../../../ZoeW/src/features/palm-sign-outbox';
import { scanQueueState } from '../../../../ZoeW/src/features/scan-queue';
import { acceptLocalAuthSession } from '../../../../ZoeW/src/services/local-logout-intent';

// `state-hygiene.js` អានកូដ ៖ វាឃើញតែអថេរកម្រិតម៉ូឌុល មិនឃើញវាលដែលកូដហៅតាម `uiState.X`/`viewState.X` ទេ។
// ទីនេះដាក់ទិន្នន័យសម្គាល់ក្នុងវាលនីមួយៗនៃ store គ្រប់ក្រុម រួចចាកចេញតាមផ្លូវពិត ➜ វាលដែលនៅសល់ត្រូវមានហេតុផល។
const { ACCEPTED } = createRequire(import.meta.url)('../../state-hygiene.js') as { ACCEPTED: { ZoeW: Record<string, string> } };
const SURVIVES: [reason: string, fields: string][] = [
    ['ស្ថានភាពការភ្ជាប់ · កំណែ · ផ្ទាំងបើក App ៖ របស់ឧបករណ៍ មិនមែនរបស់អ្នកប្រើ',
        'viewState.appVersionLabel viewState.connectionStatus viewState.connectionPhase viewState.connectionText viewState.bootSplashPhase viewState.documentTitle viewState.backendKind viewState.configBackend'],
    ['អក្សរថេរនៃប៊ូតុង · វាល · PIN និងក្រុម drawer ដែលបើក ៖ គ្មានទិន្នន័យអតិថិជន',
        'viewState.appLockToggleText viewState.biometricToggleText viewState.drawerGroupsOpen viewState.drawerGroupsHidden viewState.ztoAutoCloseText viewState.ztoListSyncText viewState.exportFilterLabel '
        + 'viewState.lookupHeaderValuePlaceholder viewState.lookupUrlKeyNote viewState.lookupSecretUnreadable viewState.lookupMode viewState.sheetKeyPlaceholder viewState.pinPromptVerifyText viewState.pinPromptSetupText viewState.pinSetupError'],
    ['ពាក្យថេរនៃបញ្ជីទទេ ៖ ការគូសបញ្ជីនីមួយៗសរសេរជាន់ ហើយអេក្រង់ប្រើវាតែក្រោយ database ត្រៀម', 'viewState.entryListEmptyText viewState.lockerListEmptyText'],
    ['ទូដែលជ្រើសចុងក្រោយ និងឈ្មោះទូតាមការកំណត់ ៖ រក្សាតាមឧបករណ៍ដោយចេតនា', 'viewState.activeLockerLabel uiState.lockerGridView'],
    ['រូបរាងកាមេរ៉ា និង canvas បន្ទាប់បន្សំ ៖ សរសេរជាន់ពេលបើកកាមេរ៉ា',
        'viewState.cameraView viewState.cameraZoomDisplay viewState.cameraTorchDisplay viewState.cameraOverlayDisplay viewState.cameraZoomRange scanState.ownQrCanvas scanState.ownQrCtx scanState.scanEngineRetryTimer'],
    ['អាជ្ញាប័ណ្ណរបស់ឧបករណ៍ (Activation · Seat) ៖ គ្មានទិន្នន័យអតិថិជន', 'viewState.activationMessage viewState.seatEnrollmentJson viewState.seatEnrollmentFingerprint viewState.seatEnrollmentMessage'],
    ['ref · timer · ថ្ងៃចាប់ផ្ដើមនៃ listener ៖ គ្មានទិន្នន័យ ហើយ session ថ្មីដាក់ថ្មី',
        'firebaseState.dbRefDailyCollected firebaseState.dbRefZtoSignedSweep firebaseState.dbRefZtoTrashMode firebaseState.dbRefZtoSweepLane firebaseState.dailyWindowFrom firebaseState.firebaseSdkRetryTimer firebaseState.dbLivenessProbe ztoState.ztoOriginRefusedDb'],
    ['ម្ចាស់ការចូលដែលកំពុងរត់ ៖ `performLogin` ដោះតែសោរបស់ខ្លួន', 'firebaseState.authLoginOperation'],
    ['សាលក្រមអាយុ session ៖ `forceExpireSession` ដាក់ `expired` មុនបើកផ្ទាំងចូល ➜ សម្អាតទីនោះ = បាត់ហេតុផលដែលបង្ខំឱ្យចូលថ្មី', 'firebaseState.sessionExpiryCheck'],
    ['ភ្លឺ · ងងឹត ៖ ការកំណត់របស់ឧបករណ៍', 'uiState.themePref'],
    ['id ជួរដែលជុំសម្អាតបានឆ្លង ៖ timer របស់វាសម្អាតវាពេល database មិនទាន់ត្រៀម', 'dataState.cleanupSweepVisited dataState.cleanupSweepTimer'],
    ['ប្រភពស្វែងរក (`zto` · `sheet`) ៖ ស្កេនបន្ទាប់សរសេរជាន់មុនប្រើ', 'scanState.pendingScanSource'],
    ['ទីតាំង · ទំហំ · ចលនានៃផ្ទាំង',
        'uiState.modalKeyboardFit uiState.moreMenuPosition uiState.phoneSuggestWidth uiState.phoneSuggestLeft uiState.phoneSuggestTop uiState.chromeTopVar uiState.tabbarHeightVar uiState.pageExtensionVar uiState.chromeBottomVar ptrState.view scrollThumbState.view'],
    ['ផ្ទាំងពិតបិទតាម id ដោយ `closeModal` (តេស្តខាងក្រោម) ហើយ toast បិទខ្លួនឯងតាម timer', 'uiState.modalDisplay uiState.modalStack uiState.toasts'],
    ['ដំណឹងរួមពីអ្នកលក់ និង id ដែលឧបករណ៍នេះបានអាន', 'uiState.notifyFeed uiState.notifySellerFeed uiState.notifySeenIds uiState.notifyDismissedIds uiState.notifyRemovedSeenIds uiState.pushStatus'],
    ['កំណែ App និងព័ត៌មានឧបករណ៍', 'uiState.apkRelease uiState.apkUpdate uiState.appUpdateCheck uiState.deviceInfo'],
    ['ម៉ាស៊ីនបោះពុម្ពដែលភ្ជាប់នឹងឧបករណ៍ ៖ ឈ្មោះ · ក្រដាស · ស្ថានភាព', 'labelPrinter.status labelPrinter.model labelPrinter.deviceName labelPrinter.paper']
];
const reasoned = new Set(SURVIVES.flatMap(([, fields]) => fields.split(' ')));

const LEAK = 'ZZLEAK';
const DATABASE_URL = 'https://logout-sentinel.invalid';
const META = new Set(['__name', 'subscribe', 'touch', 'version', 'flush', 'markImmediate', 'markQuiet']);
const stores = [...new Set([...allStores(), palmSignState, palmSignOutboxState, scanQueueState, labelPrinterState])] as any[];
const nameOf = (store: any, field: string) => store.__name + '.' + field;

function plant(value: any, field = ''): any {
    if (value === null || value === undefined) return Object.assign(/Resolve$/.test(field) ? () => {} : {}, { zz: LEAK });
    if (typeof value === 'string') return LEAK;
    if (Array.isArray(value)) return [{ zz: LEAK }];
    if (value instanceof Map) return new Map([[LEAK, LEAK]]);
    if (value instanceof Set) return new Set([LEAK]);
    if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) return undefined;
    const keys = Object.keys(value);
    return keys.length ? Object.fromEntries(keys.map((key) => [key, plant(value[key]) ?? value[key]])) : { zz: LEAK };
}

function holds(value: any, seen = new Set()): boolean {
    if (value === LEAK) return true;
    if (!value || typeof value !== 'object' && typeof value !== 'function' || seen.has(value)) return false;
    seen.add(value);
    if (value instanceof Map || value instanceof Set) return [...value].some((entry) => holds(entry, seen));
    return Object.keys(value).some((key) => holds(value[key], seen));
}

const copy = (value: any) => Array.isArray(value) ? [...value] : value instanceof Map ? new Map(value) : value instanceof Set ? new Set(value) : value;
const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
const initial = new Map<any, Map<string, any>>();
let scope: LifecycleScope;
let uid = 0;
let authChanged: (user: unknown) => void = () => { throw new Error('auth listener missing'); };

function signIn() {
    for (const [store, fields] of initial) for (const [field, value] of fields) store[field] = copy(value);
    appLocalStore.clear();
    appSessionStore.clear();
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: DATABASE_URL }));
    const auth: any = { currentUser: { uid: 'sentinel-' + (++uid) } };
    setPartialBackendFixtureValue(firebaseState, 'fb', {
        signOut: async () => { auth.currentUser = null; }, off() {}, onValue: () => () => {},
        onAuthStateChanged: (_auth: unknown, changed: typeof authChanged) => { authChanged = changed; return () => {}; }
    });
    Object.assign(firebaseState, { auth, db: {}, firebaseConfig: { databaseURL: DATABASE_URL }, sessionExpiryCheck: 'live', authLoginOperation: null, isDatabaseInitialized: true });
    viewState.loginBusy = false;
    expect(acceptLocalAuthSession(auth, 'fb:' + DATABASE_URL, auth.currentUser)).toBe(true);
    return auth;
}

const routes: Record<string, (auth: any) => Promise<unknown>> = {
    'ប៊ូតុង «ចាកចេញ»': () => logoutApp(),
    'listener ប្រាប់ថាគ្មានអ្នកប្រើ (ចេញពី tab ផ្សេង)': async (auth) => { auth.currentUser = null; authChanged(null); }
};

async function survivors(only?: string) {
    const left = new Set<string>();
    let planted = 0;
    for (const signOut of Object.values(routes)) for (const [store, fields] of initial) for (const [field, value] of fields) {
        if (only && nameOf(store, field) !== only) continue;
        const sentinel = plant(value, field);
        if (sentinel === undefined) continue;
        const auth = signIn();
        setupAuthListener();
        store[field] = sentinel;
        planted++;
        await signOut(auth);
        await settle();
        if (holds(store[field])) left.add(nameOf(store, field));
    }
    return { left, planted };
}

beforeAll(() => {
    vi.useFakeTimers();
    for (const store of stores) initial.set(store, new Map(Object.keys(store).filter((field) => !META.has(field)).map((field) => [field, store[field]])));
    scope = createLifecycleScope();
    setupPalmSignOutbox(scope);
});
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.clearAllTimers(); vi.restoreAllMocks(); });
afterAll(() => { scope.dispose(); vi.useRealTimers(); appLocalStore.clear(); appSessionStore.clear(); });

describe('ទិន្នន័យក្នុង store ក្រោយចាកចេញ', () => {
    it('store គ្រប់ក្រុមដែល App បង្កើត ចូលក្នុងការវាស់', () => {
        const root = path.resolve(import.meta.dirname, '../../../../ZoeW/src');
        const declared = (fs.readdirSync(root, { recursive: true }) as string[]).filter((file) => /\.tsx?$/.test(file) && !file.endsWith('core/store.ts'))
            .flatMap((file) => [...fs.readFileSync(path.join(root, file), 'utf8').matchAll(/\bcreateStore(?:<[^>]+>)?\(\s*'([^']+)'/g)].map((match) => match[1]));
        expect(declared.length).toBeGreaterThanOrEqual(15);
        expect(stores.map((store) => store.__name).sort()).toEqual([...declared].sort());
    });

    it('វាលដែលរស់ក្រោយចាកចេញ ត្រូវមានហេតុផលកត់ត្រា ហើយហេតុផលនីមួយៗនៅត្រូវការ', async () => {
        const { left, planted } = await survivors();
        expect(planted).toBeGreaterThanOrEqual(480);
        expect([...left].filter((name) => !reasoned.has(name) && !ACCEPTED.ZoeW[name.split('.')[1]]), 'គ្មានហេតុផល').toEqual([]);
        expect([...reasoned].filter((name) => !left.has(name)), 'ហេតុផលលែងត្រូវការ').toEqual([]);
        for (const cleared of ['dataState.scanHistory', 'dataState.deletedItems', 'dataState.dailyRevenueData', 'scanQueue.rows', 'palmSignOutbox.rows', 'uiState.lockerBarcodeIndex']) {
            expect(left.has(cleared), cleared).toBe(false);
        }
    });

    it('ទិសផ្ទុយ ៖ វាលថ្មីដែលគ្មានអ្នកសម្អាត ត្រូវបានចាប់', async () => {
        initial.get(uiState)!.set('zzNewCustomerField', '');
        try {
            const { left, planted } = await survivors('uiState.zzNewCustomerField');
            expect(planted).toBe(2);
            expect([...left]).toEqual(['uiState.zzNewCustomerField']);
        } finally {
            initial.get(uiState)!.delete('zzNewCustomerField');
            delete (uiState as any).zzNewCustomerField;
        }
    });
});
