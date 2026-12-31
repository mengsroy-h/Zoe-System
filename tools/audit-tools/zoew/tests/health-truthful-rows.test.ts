import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { firebaseState, lookupState } from '../../../../ZoeW/src/core/state';
import { healthAgeText, healthDatabaseLiveRow, healthLicenseRow, healthLookupRow, healthSheetScriptRow, SHEET_SCRIPT_VERSION_EXPECTED } from '../../../../ZoeW/src/features/health-check';
import { buildHealthAdvice } from '../../../../ZoeW/src/features/health-advice';
import { retryTransientLookupResponse } from '../../../../ZoeW/src/services/network';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { acceptFixtureSession } from './helpers/accepted-session';

beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('zoew_firebase_config', JSON.stringify({ supabaseUrl: 'https://abcdefgh.supabase.co', supabaseKey: 'sb_publishable_TEST' }));
    firebaseState.auth = { currentUser: { uid: 'u' }, _account: { tenant_id: 't', status: 'active', expires_at: '2099-01-01' } } as any;
    firebaseState.fb = { accountOf: (auth) => auth._account, ref: () => ({}), getForHealth: async () => ({ val: () => null }) } as any;
    firebaseState.firebaseConfig = { supabaseUrl: 'https://abcdefgh.supabase.co', supabaseKey: 'sb_publishable_TEST' } as any;
    firebaseState.db = {} as any;
    firebaseState.isDatabaseConnected = true;
    firebaseState.isDatabaseInitialized = true;
    firebaseState.sessionExpiryCheck = '';
    firebaseState.serverClockTrusted = true;
    firebaseState.serverTimeOffsetMs = 0;
    firebaseState.dbLivenessProbe = null;
    acceptFixtureSession();
    dbListenerPendingPaths.clear(); dbListenerFailedPaths.clear();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });
it('ពិនិត្យសុខភាពមិន replay ការសរសេរ', async () => {
    const retry = vi.fn(async () => {});
    firebaseState.fb.retryWriteRecovery = retry;
    await healthDatabaseLiveRow();
    expect(retry).not.toHaveBeenCalled();
});
it('ព័ត៌មានហាងក្នុង cache មិនស្មើការផ្ទៀងផ្ទាត់ថ្មី', async () => {
    (firebaseState.auth as any)._accountUnverified = true;
    expect((await healthLicenseRow()).state).not.toBe('ok');
});
it('my_account ឆ្លើយថ្មី និងពេលផុតមានសុពលភាព ➜ បៃតង', async () => {
    (firebaseState.auth as any)._transport = { rpc: vi.fn(async () => [(firebaseState.auth as any)._account]) };
    expect((await healthLicenseRow()).state).toBe('ok');
    expect((firebaseState.auth as any)._transport.rpc).toHaveBeenCalledWith('my_account', {}, 8000, expect.objectContaining({ observational: true, current: expect.any(Function), deadline: expect.any(Number) }));
});
const shopEnds = async (days: number) => {
    (firebaseState.auth as any)._account.expires_at = new Date(Date.now() + days * 86400000).toISOString();
    (firebaseState.auth as any)._transport = { rpc: async () => [(firebaseState.auth as any)._account] };
    return healthLicenseRow();
};
it('ហាង Supabase ជិតផុត ➜ ⚠️ ប្រាប់ថ្ងៃនៅសល់ និងឲ្យទាក់ទងអ្នកលក់ ដូច Activation Key', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.UTC(2026, 11, 24, 5));
    try {
        for (const [days, text] of [[7, 'នៅសល់ 7 ថ្ងៃ'], [2, 'នៅសល់ 2 ថ្ងៃ'], [0.2, 'ថ្ងៃនេះ']] as const) {
            const row = await shopEnds(days);
            expect([days, row.state]).toEqual([days, 'warn']);
            expect(row.detail).toContain('ជិតផុតកំណត់'); expect(row.detail).toContain(text); expect(row.detail).toContain('អ្នកលក់');
            const advice = buildHealthAdvice([row]);
            expect(advice.level).toBe('warn'); expect(advice.steps[0]).toContain('ជិតផុតកំណត់'); expect(advice.steps[0]).not.toContain('Activation Key');
        }
    } finally { vi.useRealTimers(); }
});
it('Server មិនទាន់បញ្ជាក់ (ហាងផុត ➜ ការអានត្រូវបដិសេធ) ➜ ការណែនាំមិនអះអាងថាដាច់ការតភ្ជាប់', async () => {
    firebaseState.fb.getForHealth = async () => { throw Object.assign(new Error('permission denied'), { code: 'PERMISSION_DENIED' }); };
    const database = await healthDatabaseLiveRow();
    expect(database.state).toBe('warn'); expect(database.detail).toContain('មិនទាន់អាចផ្ទៀងផ្ទាត់');
    const { steps } = buildHealthAdvice([database, await shopEnds(-1)]);
    expect(steps[0]).toContain('ផុតកំណត់'); expect(steps).toHaveLength(2);
    expect(steps[1]).not.toContain('ដាច់ការតភ្ជាប់'); expect(steps[1]).toContain('Supabase'); expect(steps[1]).toContain('«ពិនិត្យម្តងទៀត»');
});
it('ហាង Supabase សល់ 8 ថ្ងៃ ➜ ✅ · ផុតរួច ➜ ❌ (មិនមែន «ជិតផុត»)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.UTC(2026, 11, 24, 5));
    try {
        expect((await shopEnds(8)).state).toBe('ok');
        const over = await shopEnds(-0.01);
        expect(over.state).toBe('bad'); expect(over.detail).not.toContain('ជិតផុត');
    } finally { vi.useRealTimers(); }
});
it.each(['invalid', null])('ថ្ងៃផុតមិនស្គាល់ %s មិនត្រូវប្រាប់ថាផុត', async (expires_at) => {
    (firebaseState.auth as any)._account.expires_at = expires_at;
    (firebaseState.auth as any)._transport = { rpc: async () => [(firebaseState.auth as any)._account] };
    expect((await healthLicenseRow()).state).toBe('warn');
});
it('RPC បរាជ័យ មិនយក cache បៃតង', async () => {
    (firebaseState.auth as any)._transport = { rpc: async () => { throw new Error('network'); } };
    expect((await healthLicenseRow()).state).not.toBe('ok');
});
it('Sheet Config មិនមែនភស្តុតាងសេវា live', async () => {
    localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/synthetic/exec' }));
    expect((await healthLookupRow()).state).not.toBe('ok');
});
it.each([['Cookie', ''], ['Palm', 'palm=1&']])('Server Lookup ទៅមិនដល់ (%s) ➜ ប្រយោគពេញ គ្មានសញ្ញា «—» ទទេនៅចុង ហើយ 💡 នៅប្រាប់អ្វីត្រូវធ្វើ (A987)', async (_mode, palm) => {
    localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: '/.netlify/functions/zto-order-detail?' + palm + 'barcode={barcode}' }));
    for (const [message, detail] of [['Failed to fetch', 'ភ្ជាប់ទៅ Server មិនបាន'], ['Load failed', 'ភ្ជាប់ទៅ Server មិនបាន'], ['ENOTFOUND', 'ភ្ជាប់ទៅ Server មិនបាន — ENOTFOUND']]) {
        vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError(message); }));
        const row = await healthLookupRow();
        expect([row.state, row.detail]).toEqual(['bad', detail]);
        expect(buildHealthAdvice([row]).steps[0]).toContain('ភ្ជាប់ Server Lookup មិនបាន');
    }
});
it('កំណែ Sheet ជាចម្លើយចុងក្រោយ ត្រូវប្រាប់អាយុប្រភព', () => {
    localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/synthetic/exec' }));
    lookupState.sheetScriptVersionSeen = SHEET_SCRIPT_VERSION_EXPECTED;
    expect(healthSheetScriptRow().detail).toContain('ចុងក្រោយ');
});
it('ចម្លើយ Lookup ប្រាប់កំណែ Script ➜ 🩺 ប្រាប់ចាស់ · ត្រូវ · ថ្មីជាង App · តម្លៃខូចមិនជំនួសកំណែដែលបានឃើញ', () => {
    localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/synthetic/exec' }));
    const answer = (scriptVersion: unknown) => { retryTransientLookupResponse({ res: { status: 200 }, body: { scriptVersion } }); return healthSheetScriptRow(); };
    expect(answer(SHEET_SCRIPT_VERSION_EXPECTED).state).toBe('ok');
    const old = answer(SHEET_SCRIPT_VERSION_EXPECTED - 1);
    expect(old.state).not.toBe('ok');
    expect(old.detail).toContain('កំណែ ' + (SHEET_SCRIPT_VERSION_EXPECTED - 1));
    for (const broken of [undefined, null, '', 'v3', -1]) expect(answer(broken), String(broken)).toEqual(old);
    expect(answer(String(SHEET_SCRIPT_VERSION_EXPECTED)).state).toBe('ok');
    expect(answer(SHEET_SCRIPT_VERSION_EXPECTED + 1).state).not.toBe('ok');
});
it.each([NaN, Infinity, -Infinity])('នាឡិកា offset %s មិនមែនភស្តុតាង sync', async (offset) => {
    firebaseState.serverTimeOffsetMs = offset;
    const { healthClockRow } = await import('../../../../ZoeW/src/features/health-check');
    expect(healthClockRow().state).toBe('warn');
    expect(healthClockRow().detail).not.toMatch(/NaN|Infinity/);
});

it('ការពិនិត្យហាងមានរបងកម្មសិទ្ធិ និងពិដានពេលសរុបថេរ', async () => {
    const started = performance.now();
    const rpc = vi.fn(async () => [(firebaseState.auth as any)._account]);
    (firebaseState.auth as any)._transport = { rpc };
    expect((await healthLicenseRow()).state).toBe('ok');
    const observation = (rpc.mock.calls[0] as any)[3];
    expect(observation.deadline).toBeGreaterThanOrEqual(started + 8000);
    expect(observation.deadline).toBeLessThanOrEqual(performance.now() + 8000);
    expect(observation.current()).toBe(true);
    firebaseState.authGeneration++;
    expect(observation.current()).toBe(false);
});
it('អាយុទិន្នន័យ ៖ វិនាទី ➜ នាទី ➜ ម៉ោង · មិនដែលទាញ ➜ «មិនស្គាល់»', () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    try {
        const at = Date.now();
        const after = (ms: number) => { vi.setSystemTime(at + ms); return healthAgeText(at); };
        expect([after(0), after(59_000), after(5 * 60_000), after(59 * 60_000), after(3 * 3_600_000)])
            .toEqual(['0 វិនាទីមុន', '59 វិនាទីមុន', '5 នាទីមុន', '59 នាទីមុន', '3 ម៉ោងមុន']);
        expect(healthAgeText(0)).toBe('មិនស្គាល់');
    } finally { vi.useRealTimers(); }
});
it('ហាង Supabase ៖ នៅសល់ 30 ថ្ងៃ ➜ ✅ «Server បានបញ្ជាក់» · ថ្ងៃផុតកន្លងទៅ ➜ ❌ ទោះ status នៅ active', async () => {
    const left = await shopEnds(30);
    expect([left.state, /Server បានបញ្ជាក់/.test(left.detail)]).toEqual(['ok', true]);
    const over = await shopEnds(-3);
    expect([over.state, /Server បានបញ្ជាក់/.test(over.detail)]).toEqual(['bad', false]);
    expect(buildHealthAdvice([over]).level).toBe('bad');
});
