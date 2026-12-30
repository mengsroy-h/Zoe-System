import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { firebaseState } from '../../../../ZoeW/src/core/state';
import { TX_OUTCOME_MAX_REFUSALS, TX_OUTCOME_READ_TIMEOUT_MS, runTransactionResolved, transactionDisconnectPending, txReadServerValue, txResolveOutcome } from '../../../../ZoeW/src/services/tx-outcome';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('សាលក្រម transaction ៖ ពិដានត្រូវគ្រប ID token និង body', () => {
    it('getIdToken ព្យួរ ➜ ការអានត្រូវបញ្ចប់ក្នុងពិដាន', async () => {
        firebaseState.auth = { currentUser: { getIdToken: () => new Promise(() => {}) } } as any;
        const fetch = vi.fn();
        vi.stubGlobal('fetch', fetch);
        let settled = false;
        void txReadServerValue('https://example.firebaseio.com/a.json').then(() => { settled = true; }, () => { settled = true; });
        await vi.advanceTimersByTimeAsync(TX_OUTCOME_READ_TIMEOUT_MS + 1);
        expect(settled).toBe(true);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('getIdToken ព្យួរ ➜ ការអាននីមួយៗបញ្ចប់ក្នុងពិដាន ហើយការដោះស្រាយបន្ត (មិនបោះបង់ មិនទាយ unknown)', async () => {
        let calls = 0;
        const user = { getIdToken: (): Promise<string> => { calls++; return new Promise(() => {}); } };
        firebaseState.auth = { currentUser: user } as any;
        vi.stubGlobal('fetch', vi.fn(async () => new Response('7')));
        let outcome = '';
        void txResolveOutcome('https://example.firebaseio.com/a.json', 7, 10).then((result) => { outcome = result.outcome; });
        await vi.advanceTimersByTimeAsync(5 * 60000);
        expect(outcome).toBe('');
        expect(calls).toBeGreaterThan(5);
        user.getIdToken = async () => 'audit-token';
        await vi.advanceTimersByTimeAsync(60000);
        expect(outcome).toBe('applied');
    });

    it('ប្តូរ auth ខណៈរង់ចាំ ➜ ឈប់ (unknown) មិនអានដោយគណនីផ្សេង', async () => {
        firebaseState.auth = { currentUser: { getIdToken: () => new Promise(() => {}) } } as any;
        let outcome = '';
        void txResolveOutcome('https://example.firebaseio.com/a.json', 7, 10).then((result) => { outcome = result.outcome; });
        await vi.advanceTimersByTimeAsync(TX_OUTCOME_READ_TIMEOUT_MS + 1);
        firebaseState.authGeneration = (firebaseState.authGeneration || 0) + 1;
        await vi.advanceTimersByTimeAsync(60000);
        expect(outcome).toBe('unknown');
    });

    it('server បដិសេធការអាន (HTTP 403) ➜ មានព្រំដែន រួច unknown', async () => {
        firebaseState.auth = { currentUser: { getIdToken: async () => 'audit-token' } } as any;
        const fetch = vi.fn(async () => new Response('{"error":"Permission denied"}', { status: 403 }));
        vi.stubGlobal('fetch', fetch);
        let outcome = '';
        void txResolveOutcome('https://example.firebaseio.com/a.json', 7, 10).then((result) => { outcome = result.outcome; });
        await vi.advanceTimersByTimeAsync(TX_OUTCOME_MAX_REFUSALS * 60000);
        expect(outcome).toBe('unknown');
        expect(fetch.mock.calls.length).toBeLessThanOrEqual(TX_OUTCOME_MAX_REFUSALS);
    });

    it('token មកក្រោយពិដាន ➜ មិនបង្កើតសំណើដែលគ្មានអ្នករង់ចាំ', async () => {
        let resolve!: (value: string) => void;
        firebaseState.auth = { currentUser: { getIdToken: () => new Promise<string>((yes) => { resolve = yes; }) } } as any;
        const fetch = vi.fn(async () => new Response('7'));
        vi.stubGlobal('fetch', fetch);
        void txReadServerValue('https://example.firebaseio.com/a.json').catch(() => {});
        await vi.advanceTimersByTimeAsync(TX_OUTCOME_READ_TIMEOUT_MS + 1);
        resolve('audit-token');
        await vi.advanceTimersByTimeAsync(0);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('token និង REST ឆ្លើយទាន់ពេល ➜ រកឃើញការសរសេរដដែល', async () => {
        firebaseState.auth = { currentUser: { getIdToken: async () => 'audit-token' } } as any;
        vi.stubGlobal('fetch', vi.fn(async () => new Response('7')));
        expect(await txResolveOutcome('https://example.firebaseio.com/a.json', 7, 10)).toEqual({ outcome: 'applied', server: 7 });
    });
});

/** ⛔ ថ្ងៃដែលមិនទាន់ទាញមក ➜ transaction រង់ចាំតម្លៃពី Server មុន ➜ អ្នកហៅកាន់ promise ផ្សេងពីអ្នកសរសេរពិត។ */
it('ថ្ងៃចាស់ · ចម្លើយបាត់ ➜ អ្នកហៅដឹងថា «កំពុងផ្ទៀង» រហូតដឹងលទ្ធផល (មិនគិតថាបរាជ័យ)', async () => {
    firebaseState.auth = { currentUser: { getIdToken: async () => 'audit-token' } } as any;
    firebaseState.firebaseConfig = { databaseURL: 'https://example.firebaseio.com' } as any;
    Object.assign(firebaseState, { dailyWindowFrom: '2020-03-01', dailyArchiveState: '' });
    let answer = '', waited = 0;
    vi.stubGlobal('fetch', vi.fn(async () => { if (!answer) throw new TypeError('Failed to fetch'); return new Response(answer); }));
    const root = { key: 'zoew_daily_revenue_cod_dod', parent: { key: null, parent: null } };
    const ref: any = { key: '2020-01-02', parent: root, toString: () => 'https://example.firebaseio.com/zoew_daily_revenue_cod_dod/2020-01-02' };
    const sdk: any = {
        onValue: (_ref: any, heard: (snapshot: any) => void) => { waited++; heard({ val: () => ({ codDollar: 1 }) }); return () => {}; },
        runTransaction: (_ref: any, updater: any) => { updater({ codDollar: 1 }); return Promise.reject(new Error('disconnect')); }
    };
    let result: any = null;
    const running = runTransactionResolved(sdk, ref, (value: any) => ({ ...value, codDollar: 2 }));
    running.then((value) => { result = value; }, (error) => { result = error; });
    await vi.advanceTimersByTimeAsync(5000);
    expect([waited, result], 'ថ្ងៃនេះមិនទាន់ទាញមក ➜ រង់ចាំតម្លៃពិតមុនសរសេរ').toEqual([1, null]);
    expect(transactionDisconnectPending(running)).toBeTruthy();
    answer = JSON.stringify({ codDollar: 2 });
    await vi.advanceTimersByTimeAsync(120000);
    expect(result).toMatchObject({ committed: true, txOutcome: 'applied' });
    expect(transactionDisconnectPending(running)).toBeNull();
    Object.assign(firebaseState, { dailyWindowFrom: '' });
});
