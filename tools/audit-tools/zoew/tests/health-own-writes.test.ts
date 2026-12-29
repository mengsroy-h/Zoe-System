// The owner opened 🩺 while the bin was being emptied by its own clock: every write of the App itself threw the running
// check away, emptied the list and started again (81 rounds for 40 rows). A write of the App is not a change of what was
// measured. These guards hold the live window: own writes and automatic rounds never empty the list, a write that hangs is
// told in place, a lost or returned connection changes its own rows only, and a real change of the context still wipes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchHealthCheck } from '../../../../ZoeW/src/app/behaviors/health-live';
import { healthSheetScriptRow, runHealthCheck, SHEET_SCRIPT_VERSION_EXPECTED } from '../../../../ZoeW/src/features/health-check';
import { firebaseState, lookupState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { connectionFlowSnapshot } from '../../../../ZoeW/src/services/connection-flow';
import { nativeWriteRecoveryState } from '../../../../ZoeW/src/services/native-write-recovery';
import { createSupabaseDatabase } from '../../../../ZoeW/src/services/supabase-rtdb';
import { withTransactionOutcomeResolution } from '../../../../ZoeW/src/services/tx-outcome';
import { acceptFixtureSession } from './helpers/accepted-session';

const DATABASE = 'Supabase', NETWORK = 'អ៊ីនធឺណិត', TABLE = 'តារាងអតិថិជន';
const CONFIG = { supabaseUrl: 'https://own-writes.supabase.co', supabaseKey: 'sb_publishable_TEST' };
let writes: number[];
let blocked: number;
let held: Array<() => void> | null;
let probes: number;
let sent: number;
let stops: Array<() => void>;
let originalWorker: PropertyDescriptor | undefined;

const row = (label: string) => uiState.healthRows?.find((entry) => entry.label === label);
const told = () => { firebaseState.touch(); firebaseState.flush(); };
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const release = () => { const waiting = held || []; held = null; waiting.forEach((answer) => answer()); };

beforeEach(() => {
    vi.useFakeTimers();
    writes = []; blocked = 0; held = null; probes = 0; sent = 0; stops = [];
    localStorage.clear();
    localStorage.setItem('zoew_firebase_config', JSON.stringify(CONFIG));
    firebaseState.firebaseConfig = CONFIG as any;
    firebaseState.db = { recoveryState: () => ({ blocked, recovering: false, pending: writes.length, pendingSince: writes[0] ?? null }) } as any;
    firebaseState.auth = { currentUser: { uid: 'own-writes' } } as any;
    firebaseState.fb = { ref: () => ({}), getForHealth: async () => { probes++; return { val: () => null }; } } as any;
    firebaseState.isDatabaseConnected = true; firebaseState.isDatabaseInitialized = true; firebaseState.hasEverConnectedToDatabase = true;
    firebaseState.isInitializingFirebase = false; firebaseState.firebaseSdkUnavailable = false;
    firebaseState.sessionExpiryCheck = ''; firebaseState.dbListenersFailed = false;
    lookupState.customerDataTableRows = null; lookupState.customerDataTableFetchedAt = 0; lookupState.customerTableIsPartial = false;
    dbListenerFailedPaths.clear(); dbListenerPendingPaths.clear();
    uiState.modalDisplay = { healthCheckModal: 'flex' }; uiState.healthRows = null; uiState.healthAdvice = null; viewState.healthRecheckBusy = false;
    originalWorker = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: Object.assign(new EventTarget(), { controller: null }) });
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    vi.stubGlobal('fetch', vi.fn((url: string) => {
        sent++;
        const answer = () => new Response(JSON.stringify({ nonce: new URL(url, 'https://audit.invalid').searchParams.get('nonce') }));
        return held ? new Promise<Response>((resolve) => { held!.push(() => resolve(answer())); }) : Promise.resolve(answer());
    }));
    acceptFixtureSession();
});
afterEach(async () => {
    stops.forEach((stop) => stop()); release(); uiState.modalDisplay = {};
    await pass(1);
    vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers();
    if (originalWorker) Object.defineProperty(navigator, 'serviceWorker', originalWorker);
    else delete (navigator as any).serviceWorker;
    uiState.healthRows = null; uiState.healthAdvice = null; dbListenerPendingPaths.clear(); localStorage.clear();
});

async function opened() {
    stops.push(watchHealthCheck());
    void runHealthCheck(true, false);
    await pass(1);
    expect([uiState.healthRows?.length, row(DATABASE)?.state, row(NETWORK)?.state, viewState.healthRecheckBusy]).toEqual([9, 'ok', 'ok', false]);
}

describe('ការសរសេររបស់ App ខ្លួនឯងខណៈ 🩺 បើក', () => {
    it('ធុងសំរាមកំពុងសម្អាត 40 ជួរ (សរសេរ 80 ដង) ➜ ជុំមិនចាប់ថ្មី បញ្ជីមិនប៉ះ គ្មានសំណើថ្មី', async () => {
        await opened();
        const list = uiState.healthRows, advice = uiState.healthAdvice, seq = uiState.healthRunSeq, before = sent + probes;
        for (let i = 0; i < 80; i++) {
            writes.push(performance.now()); told(); await pass(150);
            writes.shift(); told(); await pass(150);
            expect(uiState.healthRows, 'ការសរសេរទី ' + (i + 1)).toBe(list);
        }
        expect([uiState.healthRunSeq, sent + probes, uiState.healthAdvice === advice]).toEqual([seq, before, true]);
    });

    it('🩺 បើកពាក់កណ្តាលការសម្អាត ➜ ជុំទី ១ ចប់ ហើយបង្ហាញលទ្ធផលពេញ', async () => {
        held = []; writes.push(performance.now());
        stops.push(watchHealthCheck());
        void runHealthCheck(true, false);
        const seq = uiState.healthRunSeq;
        for (let i = 0; i < 6; i++) { writes.shift(); told(); await pass(40); writes.push(performance.now()); told(); await pass(40); }
        expect(uiState.healthRunSeq).toBe(seq);
        release(); await pass(1);
        expect([uiState.healthRunSeq, uiState.healthRows?.length, row(DATABASE)?.state]).toEqual([seq, 9, 'ok']);
    });

    it('ការសរសេរតគ្នាមិនដាច់ តែគ្មានមួយណាយឺត ➜ នៅ ✅ (រាប់អាយុការសរសេរនីមួយៗ មិនមែនពេលដែលជួរមិនទទេ)', async () => {
        await opened();
        const list = uiState.healthRows;
        writes.push(performance.now());
        for (let i = 0; i < 9; i++) { await pass(1500); writes.push(performance.now()); await pass(1500); writes.shift(); told(); }
        expect(uiState.healthRows).toBe(list);
    });

    it('ការសរសេរ 1 ព្យួរ ➜ ប្រាប់ ⚠️ ក្រោយ 5 វិនាទី លើជួរ Server តែមួយ ដោយមិនចាំព្រឹត្តិការណ៍ ឬជុំថ្មី · ចប់ ➜ លទ្ធផលដែលបានវាស់វិលមកវិញ', async () => {
        await opened();
        const list = uiState.healthRows!, steps = uiState.healthAdvice!.steps, seq = uiState.healthRunSeq, before = sent + probes;
        writes.push(performance.now());
        await pass(4900);
        expect(uiState.healthRows).toBe(list);
        await pass(1200);
        expect(row(DATABASE)).toMatchObject({ state: 'warn', label: DATABASE });
        expect(row(DATABASE)!.detail).toContain('ការសរសេរ 1');
        expect(uiState.healthRows!.filter((entry, i) => entry !== list[i])).toHaveLength(1);
        expect(uiState.healthAdvice!.steps.filter((step) => !steps.includes(step))).toEqual([expect.stringContaining('ការសរសេរ')]);
        writes.shift();
        await pass(1000);
        expect(row(DATABASE)).toEqual(list[1]);
        expect([uiState.healthAdvice!.steps, uiState.healthRunSeq, sent + probes]).toEqual([steps, seq, before]);
    });

    it('Adapter ដែលមិនប្រាប់ពេលចាប់ផ្តើម ➜ មិនទាយថាទើបចាប់ផ្តើម ៖ ⚠️ ភ្លាម', async () => {
        await opened();
        (firebaseState.db as any).recoveryState = () => ({ blocked: 0, recovering: false, pending: 1 });
        told();
        expect(row(DATABASE)!.detail).toContain('ការសរសេរ 1');
    });

    it('ការសរសេរផ្ទៀងផ្ទាត់មិនបាន ➜ ⚠️ ភ្លាមលើជួរ Server · ដោះហើយ ➜ មិនមែន ✅ រហូតដល់វាស់ថ្មី', async () => {
        await opened();
        const list = uiState.healthRows!;
        blocked = 1; told();
        expect(row(DATABASE)!.detail).toContain('ការសរសេរមិនទាន់ផ្ទៀងផ្ទាត់');
        expect(uiState.healthRows!.filter((entry, i) => entry !== list[i])).toHaveLength(1);
        await pass(3000);
        const before = probes;
        blocked = 0; told();
        expect(row(DATABASE)!.state).toBe('info');
        expect(uiState.healthRows).toHaveLength(9);
        await pass(260);
        expect([row(DATABASE)!.state, probes]).toEqual(['ok', before + 1]);
    });

    it('ដាច់ការតភ្ជាប់ខណៈការសរសេរចាស់ព្យួរ ➜ ប្រាប់ថាដាច់ (មូលហេតុ) មិនមែន «កំពុងសរសេរ»', async () => {
        await opened();
        writes.push(performance.now()); await pass(7000);
        expect(row(DATABASE)!.state).toBe('warn');
        firebaseState.isDatabaseConnected = false; told();
        expect(row(DATABASE)).toMatchObject({ state: 'bad' });
        expect(row(DATABASE)!.detail).toContain('ដាច់ការតភ្ជាប់');
    });
});

describe('ជុំស្វ័យប្រវត្តិ 30 វិនាទី', () => {
    it('ជួរនៅលើអេក្រង់ពេលកំពុងផ្ទៀង ប៊ូតុងចុចបាន ហើយលទ្ធផលថ្មីជំនួសតែពេលមានរួច', async () => {
        await opened();
        const list = uiState.healthRows, advice = uiState.healthAdvice, before = sent;
        held = [];
        await pass(30300);
        expect(sent).toBe(before + 1);
        expect([uiState.healthRows === list, uiState.healthAdvice === advice, viewState.healthRecheckBusy, viewState.healthRecheckCanInterrupt]).toEqual([true, true, true, true]);
        void runHealthCheck(false, false, true);
        expect([uiState.healthRows === list, uiState.healthAdvice === advice, sent]).toEqual([true, true, before + 1]);
        release(); await pass(1);
        expect(uiState.healthRows).not.toBe(list);
        expect([uiState.healthRows?.length, row(DATABASE)?.state, viewState.healthRecheckBusy]).toEqual([9, 'ok', false]);
    });

    it('ចុច «ពិនិត្យម្តងទៀត» ខណៈជុំស្ងាត់កំពុងរត់ ➜ ឃើញ ⏳ ភ្លាម ប៊ូតុងបិទ ប្រើជុំដដែល (មិនផ្ញើស្ទួន) ហើយទទួលលទ្ធផល', async () => {
        await opened();
        held = [];
        await pass(30300);
        const before = sent;
        const pressed = runHealthCheck();
        expect(uiState.healthRows).toMatchObject([{ icon: '⏳', label: 'កំពុងពិនិត្យ…' }]);
        expect([uiState.healthAdvice, viewState.healthRecheckBusy, viewState.healthRecheckCanInterrupt, sent]).toEqual([null, true, false, before]);
        release(); await pressed;
        expect([uiState.healthRows?.length, row(NETWORK)?.state, viewState.healthRecheckBusy]).toEqual([9, 'ok', false]);
    });

    it('Server លែងឆ្លើយក្នុងជុំស្ងាត់ ➜ លទ្ធផលថ្មីប្រាប់តាមពិត', async () => {
        await opened();
        firebaseState.fb.getForHealth = async () => { throw new Error('Health database read timed out'); };
        await pass(30300);
        expect([uiState.healthRows?.length, row(DATABASE)?.state]).toEqual([9, 'bad']);
        expect(uiState.healthAdvice?.level).toBe('bad');
    });

    it('ការប្តូរបរិបទ (គណនី) កណ្តាលជុំស្ងាត់ ➜ បញ្ជីចាស់ត្រូវដកភ្លាម', async () => {
        await opened();
        held = [];
        await pass(30300);
        firebaseState.authGeneration++; told();
        expect(uiState.healthRows).toHaveLength(1);
        expect(uiState.healthRows![0].state).toBe('info');
        release(); await pass(1);
        expect(uiState.healthRows).toHaveLength(1);
        held = [];
        await pass(260);
        expect(uiState.healthRows).toMatchObject([{ icon: '⏳', label: 'កំពុងពិនិត្យ…' }]);
        expect([viewState.healthRecheckBusy, viewState.healthRecheckCanInterrupt]).toEqual([true, false]);
        release(); await pass(1);
        expect([uiState.healthRows?.length, row(DATABASE)?.state]).toEqual([9, 'ok']);
    });

    it('ព័ត៌មានគណនីដដែលប្តូរ (ថ្ងៃផុតកំណត់ហាង) ➜ ពិនិត្យថ្មី · អានឡើងវិញដោយគ្មានអ្វីប្តូរ ➜ បញ្ជីនៅដដែល', async () => {
        const account = { username: 'fixture', role: 'staff', tenant_id: 'A', status: 'active', expires_at: '2030-01-01' };
        (firebaseState.auth as any)._account = account;
        await opened();
        const list = uiState.healthRows, seq = uiState.healthRunSeq;
        (firebaseState.auth as any)._account = { ...account }; told();
        expect([uiState.healthRows === list, uiState.healthRunSeq]).toEqual([true, seq]);
        (firebaseState.auth as any)._account = { ...account, expires_at: '2026-01-01' }; told();
        expect(uiState.healthRows).toHaveLength(1);
        expect(uiState.healthRunSeq).toBeGreaterThan(seq);
    });
});

describe('ការតភ្ជាប់ Server ប្តូរខណៈ 🩺 បើក', () => {
    it('ដាច់ ➜ ជួរ Server ❌ និងអ៊ីនធឺណិតលែង ✅ ភ្លាម ជួរផ្សេងនៅដដែល · ភ្ជាប់វិញ ➜ រង់ចាំ (មិនទាន់ ✅) រួចវាស់ក្នុងមួយភ្លែត', async () => {
        await opened();
        const list = uiState.healthRows!;
        await pass(3000);
        firebaseState.isDatabaseConnected = false; told();
        expect([row(DATABASE)!.state, row(NETWORK)!.state]).toEqual(['bad', 'info']);
        expect(uiState.healthRows!.map((entry) => entry.label)).toEqual(list.map((entry) => entry.label));
        expect(uiState.healthAdvice?.level).toBe('bad');
        await pass(4000);
        const before = probes;
        firebaseState.isDatabaseConnected = true; told();
        expect(row(DATABASE)!.state).toBe('info');
        expect(row(DATABASE)!.detail).toMatch(/មិនទាន់ផ្ទៀងផ្ទាត់.*30 វិនាទី.*«ពិនិត្យម្តងទៀត»/);
        await pass(260);
        expect([probes, row(DATABASE)!.state, row(NETWORK)!.state, uiState.healthRows!.length]).toEqual([before + 1, 'ok', 'ok', 9]);
    });

    it('បណ្ដាញដាច់ៗភ្ជាប់ៗរៀងរាល់វិនាទី ➜ បញ្ជីមិនដែលទទេ ហើយសំណើមិនលើស 1 ជុំបន្ថែមក្នុង 30 វិនាទី', async () => {
        await opened();
        await pass(2000);
        const before = sent;
        for (let i = 0; i < 12; i++) {
            firebaseState.isDatabaseConnected = false; told(); await pass(1000);
            firebaseState.isDatabaseConnected = true; told(); await pass(1000);
            expect(uiState.healthRows).toHaveLength(9);
        }
        expect(sent - before).toBeLessThanOrEqual(1);
    });

    it('🩺 បើកពេល App កំពុងភ្ជាប់ ➜ ជុំទី ១ មិនត្រូវបោះបង់រាល់ជំហាន ៖ បញ្ជីចេញភ្លាម ជួរ Server រត់តាមស្ថានភាព ហើយ ✅ ក្រោយភ្ជាប់រួច', async () => {
        firebaseState.isDatabaseInitialized = false; dbListenerPendingPaths.add('history'); dbListenerPendingPaths.add('trash');
        held = [];
        stops.push(watchHealthCheck());
        void runHealthCheck(true, false);
        const seq = uiState.healthRunSeq;
        await pass(100); firebaseState.isDatabaseInitialized = true; told();
        await pass(100); dbListenerPendingPaths.delete('trash'); told();
        release(); await pass(1);
        expect([uiState.healthRunSeq, uiState.healthRows?.length, row(DATABASE)?.state]).toEqual([seq, 9, 'warn']);
        dbListenerPendingPaths.clear();
        await pass(1300);
        expect(row(DATABASE)!.state).toBe('ok');
    });

    it('ស្ថានភាពប្តូរកណ្តាលជុំ ➜ ការវាស់ពីមុនការប្តូរមិនក្លាយជា ✅ ឬ ❌ ចាស់', async () => {
        firebaseState.isDatabaseConnected = false;
        held = [];
        stops.push(watchHealthCheck());
        void runHealthCheck(true, false);
        await pass(50);
        firebaseState.isDatabaseConnected = true; told();
        release(); await pass(1);
        expect([uiState.healthRows?.length, row(DATABASE)!.state]).toEqual([9, 'info']);
        await pass(260);
        expect(row(DATABASE)!.state).toBe('ok');
    });
});

describe('ជួរដែលអានពីក្នុងឧបករណ៍', () => {
    it('តារាងអតិថិជនទាញថ្មីខណៈ 🩺 បើក ➜ ប្តូរតែជួរនោះ · អាយុមិនលោតរាល់វិនាទី', async () => {
        lookupState.customerDataTableRows = [1, 2] as any; lookupState.customerDataTableFetchedAt = Date.now(); lookupState.flush();
        await opened();
        const list = uiState.healthRows!, seq = uiState.healthRunSeq;
        await pass(5000);
        expect(uiState.healthRows).toBe(list);
        lookupState.customerDataTableRows = [1, 2, 3] as any; lookupState.customerDataTableFetchedAt = Date.now(); lookupState.flush();
        expect(row(TABLE)!.detail).toContain('3 ជួរដេក');
        expect(uiState.healthRows!.filter((entry, i) => entry !== list[i])).toHaveLength(1);
        expect(uiState.healthRunSeq).toBe(seq);
    });

    it('កំណែ Google Script ទើបដឹងខណៈ 🩺 បើក ➜ ប្តូរតែជួរនោះភ្លាម', async () => {
        localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/AKfycbFixture/exec' }));
        lookupState.sheetScriptVersionSeen = null; lookupState.flush();
        await opened();
        const list = uiState.healthRows!, seq = uiState.healthRunSeq, { label, state } = healthSheetScriptRow();
        expect(row(label)!.state).toBe('info');
        lookupState.sheetScriptVersionSeen = SHEET_SCRIPT_VERSION_EXPECTED; lookupState.flush();
        expect([state, row(label)!.state]).toEqual(['info', 'ok']);
        expect(uiState.healthRows!.filter((entry, i) => entry !== list[i])).toHaveLength(1);
        expect(uiState.healthRunSeq).toBe(seq);
        lookupState.sheetScriptVersionSeen = null; lookupState.flush();
    });
});

describe('ពេលចាប់ផ្តើមនៃការសរសេរដែលមិនទាន់ចប់', () => {
    it('Supabase ៖ ប្រាប់ពេលនៃការសរសេរចាស់បំផុត · ចប់អស់ ➜ គ្មាន', async () => {
        const answers: Array<() => void> = [];
        const db: any = createSupabaseDatabase({
            subscribe: (_topic: string, _message: any, status: any) => { status('SUBSCRIBED'); return () => {}; }, ping: async () => true,
            rpc: async (fn: string) => fn === 'zoe_write_v2' ? new Promise((resolve) => { answers.push(() => resolve({ ok: true, docs: [], now: Date.now() })); })
                : fn === 'zoe_now' ? Date.now() : { seq: 1, more: false, reset: true, tenant: 'A', now: Date.now(), rows: [] }
        } as any, { onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn() } as any, { retryStepsMs: [5], pollFallbackMs: 86400000 } as any);
        db.setTenantTopic('zoe:A'); db.setAuthed(true, 'project|user');
        try {
            await pass(10);
            expect(db.recoveryState()).toMatchObject({ pending: 0, pendingSince: null });
            const first = performance.now();
            const one = db.set(db.ref('zoew_settings/shop_name'), 'ក'); await pass(700);
            const second = performance.now();
            const two = db.runTransaction(db.ref('zoew_settings/exchange_rate'), () => 4100); await pass(700);
            expect(db.recoveryState()).toMatchObject({ pending: 2, pendingSince: first });
            firebaseState.db = db;
            expect(connectionFlowSnapshot()).toMatchObject({ pendingWrites: 2, pendingSince: first });
            answers.shift()!(); await one;
            expect(db.recoveryState()).toMatchObject({ pending: 1, pendingSince: second });
            answers.shift()!(); await two;
            expect(db.recoveryState()).toMatchObject({ pending: 0, pendingSince: null });
        } finally { db.close('test'); }
    });

    it('Firebase ៖ ប្រាប់ពេលនៃការសរសេរចាស់បំផុត · ចប់អស់ ➜ គ្មាន', async () => {
        const config = { databaseURL: 'https://own-writes.firebaseio.com' }, app = { options: config };
        const auth = { app, currentUser: { uid: 'A', getIdToken: async () => 'fake-token' } }, native = { app };
        const answers = new Map<string, () => void>(); const answer = (name: string) => answers.get('zoew_settings/' + name)!();
        const raw = { getAuth: () => auth, getDatabase: () => native, ref: (_db: any, path = '') => ({ toString: () => config.databaseURL + '/' + path }),
            update: (_ref: any, values: any) => new Promise<void>((resolve) => { answers.set(Object.keys(values).find((key) => key.startsWith('zoew_settings/'))!, resolve); }), set: async () => {}, runTransaction: async () => ({ committed: true }), deleteApp: async () => {} };
        const sdk: any = withTransactionOutcomeResolution(raw as any); sdk.getAuth(app); sdk.getDatabase(app);
        localStorage.setItem('zoew_firebase_config', JSON.stringify(config));
        Object.assign(firebaseState, { firebaseConfig: config, fb: sdk, auth, db: native, sessionExpiryCheck: 'live' });
        acceptFixtureSession();
        const settled = async () => { for (let i = 0; i < 40; i++) await new Promise((resolve) => setImmediate(resolve)); };
        vi.useRealTimers();
        const first = sdk.set(sdk.ref(native, 'zoew_settings/shop_name'), 'ក'); const started = nativeWriteRecoveryState(native as any).pendingSince;
        expect([nativeWriteRecoveryState(native as any).pending, typeof started]).toEqual([1, 'number']);
        await new Promise((resolve) => setTimeout(resolve, 30));
        const second = sdk.set(sdk.ref(native, 'zoew_settings/exchange_rate'), 4100);
        expect(nativeWriteRecoveryState(native as any)).toMatchObject({ pending: 2, pendingSince: started });
        expect(connectionFlowSnapshot()).toMatchObject({ pendingWrites: 2, pendingSince: started });
        (native as any).recoveryState = () => ({ pending: 1, pendingSince: started - 9000 });
        expect(connectionFlowSnapshot()).toMatchObject({ pendingWrites: 3, pendingSince: started - 9000 });
        delete (native as any).recoveryState;
        const third = sdk.set(sdk.ref(native, 'zoew_settings/exchange_rate_note'), 'ខ');
        await vi.waitFor(() => expect([...answers.keys()].sort()).toEqual(['exchange_rate', 'exchange_rate_note', 'shop_name'].map((name) => 'zoew_settings/' + name)));
        answer('exchange_rate'); await second; await settled();
        expect(nativeWriteRecoveryState(native as any)).toMatchObject({ pending: 2, pendingSince: started });
        answer('shop_name'); await first; await settled();
        expect(nativeWriteRecoveryState(native as any).pending).toBe(1);
        expect(nativeWriteRecoveryState(native as any).pendingSince).toBeGreaterThanOrEqual(started + 25);
        answer('exchange_rate_note'); await third; await settled();
        expect(nativeWriteRecoveryState(native as any)).toMatchObject({ pending: 0, pendingSince: null });
        expect(connectionFlowSnapshot()).toMatchObject({ pendingWrites: 0, pendingSince: null });
        vi.useFakeTimers();
    });
});
