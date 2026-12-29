import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { TRASH_RETENTION_MS } from '../../../../ZoeW/src/domain/time-limits';
import { runAutomaticDeletedCleanup } from '../../../../ZoeW/src/domain/cleanup';
import * as connection from '../../../../ZoeW/src/services/connection';
import * as toast from '../../../../ZoeW/src/ui/toast';
import * as purge from '../../../../ZoeW/src/services/registry-purge';
import { acceptFixtureSession, configureFixtureBackend } from './helpers/accepted-session';

/**
 * A937 · ការសម្អាតជួរចាស់ក្នុងធុងសំរាម ៖ ពិដាន ១៥ វិ. គ្របជុំទាំងមូល ➜ បណ្តាញល្អដែលមានជួរផុតកំណត់ច្រើន (≈ ០.៥ វិ. ក្នុងមួយជួរ)
 *        ត្រូវកាត់ពាក់កណ្តាលជួរ · បង្ហាញ «មិនទាន់បានផ្ទៀងបញ្ចប់» ខុស · សង្ស័យថាបណ្តាញគាំង។ ជួរដែលត្រូវការលើស ១៥ វិ.
 *        (បណ្តាញយឺត · ធុងសំរាមធំ) មិនដែលលុបបាន។ ជួរដែលលុបមិនបាន ➜ សារដដែលរៀងរាល់នាទី ហើយអាន server ឡើងវិញរៀងរាល់នាទី។
 */
const MINUTE = 60000;
const row = (id: string, extra: any = {}) => ({ id, trashReason: 'delete', deletedAt: Date.now() - TRASH_RETENTION_MS - 5000, barcodes: [{ code: 'C' + id }], ...extra });
let shown: string[] = [];
const said = () => shown.splice(0);
const ids = () => dataState.deletedItems.map((item: any) => item.id);
let calls: string[] = [];
const answers = new Map<string, (source: any, current: () => boolean) => Promise<boolean | null>>();
const after = (ms: number, value: boolean | null) => () => new Promise<boolean | null>((done) => { setTimeout(() => done(value), ms); });
const trust = () => {
    resetServerClock();
    acceptServerClockOffset(0, Object.freeze({ epochMs: Date.now(), estimateEpochMs: Date.now(), uncertaintyMs: 0, wallMs: Date.now(), monotonicMs: performance.now() }) as any, false);
    firebaseState.sessionExpiryCheck = 'live';
};
const tick = async () => { trust(); void runAutomaticDeletedCleanup(); await vi.advanceTimersByTimeAsync(MINUTE); };
let probe: any;

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 11, 25, 3));
    localStorage.clear();
    configureFixtureBackend('trash-pace-fixture');
    firebaseState.db = {} as any;
    firebaseState.fb = { ref: vi.fn(() => ({})), get: vi.fn(async () => ({ val: () => null })) } as any;
    firebaseState.auth = { currentUser: { uid: 'u' } } as any;
    firebaseState.serverClockTrusted = true; firebaseState.isDatabaseConnected = true;
    acceptFixtureSession(); firebaseState.sessionExpiryCheck = 'live';
    firebaseState.authGeneration++;
    dbListenerFailedPaths.clear(); dbListenerPendingPaths.clear();
    dataState.scanHistory = []; dataState.deletedItems = []; dataState.deletedCleanupInFlight = false;
    shown = []; calls = []; answers.clear();
    vi.spyOn(toast, 'showToast').mockImplementation((msg: any) => shown.push(String(msg)));
    probe = vi.spyOn(connection, 'probeDatabaseLiveness').mockResolvedValue(true as any);
    vi.spyOn(purge, 'purgeTrashWithRegistry').mockImplementation(async (source: any, current: any) => {
        calls.push(source.id);
        const answer = answers.get(source.id);
        return answer ? answer(source, current) : (await after(500, true)()) as any;
    });
    trust();
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); localStorage.clear(); });

describe('A937 ៖ ការសម្អាតធុងសំរាមល្អមិនត្រូវចាត់ថាគាំង', () => {
    it('⛔ ៤០ ជួរ (០.៥ វិ. ក្នុងមួយជួរ) ➜ ជួរដែលចាប់ផ្តើមត្រូវចប់ · គ្មានសារ · មិនសង្ស័យបណ្តាញ · នៅសល់បន្តនាទីក្រោយ', async () => {
        dataState.deletedItems = Array.from({ length: 40 }, (_, i) => row('r' + i)) as any;
        const finished: string[] = [];
        for (let i = 0; i < 40; i++) answers.set('r' + i, async (source, current) => { await after(500, true)(); if (current()) finished.push(source.id); return current(); });
        await tick();
        expect(dataState.deletedCleanupInFlight).toBe(false);
        expect(calls.length).toBe(30);
        expect(finished).toEqual(calls);
        expect(ids().length).toBe(10);
        await tick();
        expect(ids()).toEqual([]);
        expect(calls.length).toBe(40);
        expect(said()).toEqual([]);
        expect(probe).not.toHaveBeenCalled();
    });

    it('⛔ បណ្តាញយឺត ៖ ជួរមួយត្រូវការ ៤០ វិ. ➜ លុបបាន ហើយគ្មានសារ', async () => {
        dataState.deletedItems = [row('slow'), row('next')] as any;
        answers.set('slow', after(40000, true));
        await tick();
        expect(ids()).toEqual(['next']);
        expect(said()).toEqual([]);
        await tick();
        expect(ids()).toEqual([]);
        expect(said()).toEqual([]);
    });

    it('⛔ ជួរដែលព្យួរជារៀងរហូត ➜ សោដោះក្នុងពេលកំណត់ · ជុំក្រោយទៅជួរបន្ទាប់ · ចម្លើយយឺតមិនប៉ះជុំថ្មី', async () => {
        let late!: (value: boolean) => void;
        dataState.deletedItems = [row('hang'), row('good')] as any;
        answers.set('hang', () => new Promise((done) => { late = done; }));
        void runAutomaticDeletedCleanup();
        await vi.advanceTimersByTimeAsync(20000);
        expect(dataState.deletedCleanupInFlight).toBe(true);
        expect(calls).toEqual(['hang']);
        await vi.advanceTimersByTimeAsync(80000);
        expect(dataState.deletedCleanupInFlight).toBe(false);
        trust();
        answers.set('good', after(3000, true));
        void runAutomaticDeletedCleanup();
        await vi.advanceTimersByTimeAsync(1000);
        expect(calls).toEqual(['hang', 'good']);
        late(true);
        await vi.advanceTimersByTimeAsync(100);
        expect(dataState.deletedCleanupInFlight).toBe(true);
        expect(ids()).toEqual(['hang', 'good']);
        await vi.advanceTimersByTimeAsync(3000);
        expect(ids()).toEqual(['hang']);
    });
});

describe('A937 ៖ ជួរដែលមិនទាន់លុបបាន មិនរំខានរៀងរាល់នាទី', () => {
    it('⛔ សាកម្តងទៀតនាទីក្រោយ · សារចេញតែម្តង · ចន្លោះសាកកាន់តែវែង (១០ · ២០ · ៤០ នាទី)', async () => {
        dataState.deletedItems = [row('held')] as any;
        answers.set('held', after(300, false));
        const at: number[] = [], start = Date.now();
        const told: number[] = [];
        for (let minute = 0; minute < 90; minute++) {
            const before = calls.length;
            await tick();
            if (calls.length > before) at.push((Date.now() - MINUTE - start) / MINUTE);
            if (said().length) told.push(minute);
        }
        expect(at).toEqual([0, 1, 12, 33, 74]);
        expect(told).toEqual([1]);
        expect(ids()).toEqual(['held']);
        const hours: number[] = [];
        for (let quarter = 0; quarter < 4 * 48; quarter++) {
            const before = calls.length;
            await tick();
            if (calls.length > before) hours.push(quarter / 4);
            await vi.advanceTimersByTimeAsync(14 * MINUTE);
        }
        const gaps = hours.slice(1).map((hour, i) => hour - hours[i]!);
        expect(Math.max(...gaps)).toBeLessThanOrEqual(6.25);
        expect(gaps.slice(-3).every((gap) => gap >= 6)).toBe(true);
        expect(said()).toEqual([]);
    });

    it.each(['REST បរាជ័យ', 'server ឆ្លើយថាសោនៅរារាំង'])('⛔ សោស្តារចាស់ដែលដោះមិនបាន (%s) ➜ រង់ចាំដូចជួរលុបមិនបាន (មិនហៅ purge)', async (kind) => {
        const claim = { token: 't', claimedAt: 1, targetId: 'x' };
        const stuck = vi.spyOn(firebaseState.fb as any, 'get').mockImplementation(async () => {
            if (kind === 'REST បរាជ័យ') throw new Error('REST');
            return { val: () => ({ restoreClaim: claim, restoreBlocked: true }) };
        });
        dataState.deletedItems = [row('claimed', { restoreClaim: claim })] as any;
        for (let minute = 0; minute < 6; minute++) await tick();
        expect(calls).toEqual([]);
        expect(said()).toHaveLength(1);
        expect(stuck.mock.calls.length).toBe(2);
    });

    it('⛔ ជួរដែលរង់ចាំមិនបង្អង់ជួរផ្សេង · ពេលវាលុបបាន ➜ ចេញពីបញ្ជី ហើយលើកក្រោយអាចប្រាប់ម្តងទៀត', async () => {
        dataState.deletedItems = [row('held'), row('a'), row('b')] as any;
        answers.set('held', after(300, false));
        await tick();
        expect(ids()).toEqual(['held']);
        await tick();
        expect(said()).toHaveLength(1);
        answers.set('held', after(300, true));
        dataState.deletedItems = [...dataState.deletedItems, row('c')] as any;
        await tick();
        expect(ids()).toEqual(['held']);
        for (let minute = 0; minute < 11; minute++) await tick();
        expect(ids()).toEqual([]);
        said();
        dataState.deletedItems = [row('other')] as any;
        answers.set('other', after(300, false));
        await tick();
        expect(said()).toEqual([]);
        await tick();
        expect(said()).toHaveLength(1);
    });

    it('⛔ បញ្ជីធុងសំរាមប្តូរញឹក (ជុំថ្មីរាល់វិនាទី) ➜ បញ្ហាបណ្តោះអាសន្ន ១០ វិ. គ្មានសារ ហើយលុបបានភ្លាម មិនរង់ចាំ ១០ នាទី', async () => {
        dataState.deletedItems = [row('brief')] as any;
        answers.set('brief', after(300, false));
        for (let second = 0; second < 10; second++) { trust(); void runAutomaticDeletedCleanup(); await vi.advanceTimersByTimeAsync(1000); }
        expect(calls).toHaveLength(10);
        expect(said()).toEqual([]);
        answers.set('brief', after(300, true));
        trust(); void runAutomaticDeletedCleanup(); await vi.advanceTimersByTimeAsync(1000);
        expect(ids()).toEqual([]);
        expect(said()).toEqual([]);
    });

    it('ជួរច្រើនលុបមិនបាន ➜ សារតែមួយ មិនមែនមួយជួរម្តង', async () => {
        dataState.deletedItems = Array.from({ length: 40 }, (_, i) => row('h' + i)) as any;
        for (let i = 0; i < 40; i++) answers.set('h' + i, after(900, false));
        for (let minute = 0; minute < 12; minute++) await tick();
        expect(new Set(calls).size).toBe(40);
        expect(said()).toHaveLength(1);
    });

    it('⛔ ប្តូរហាង ឬវគ្គ ➜ ការរង់ចាំរបស់ហាងមុនមិនបង្អង់ជួរឈ្មោះដដែលរបស់ហាងថ្មី', async () => {
        dataState.deletedItems = [row('same')] as any;
        answers.set('same', after(300, false));
        await tick(); await tick();
        const before = calls.length;
        await tick();
        expect(calls.length).toBe(before);
        firebaseState.authGeneration++;
        answers.set('same', after(300, true));
        await tick();
        expect(calls.length).toBe(before + 1);
        expect(ids()).toEqual([]);
    });

    it('រង់ចាំការដកលុយ (null) ➜ គ្មានសារ ហើយសាករៀងរាល់ជុំដូចមុន', async () => {
        dataState.deletedItems = [row('owed', { trashReason: 'delete' })] as any;
        answers.set('owed', after(300, null));
        for (let minute = 0; minute < 4; minute++) await tick();
        expect(calls).toEqual(['owed', 'owed', 'owed', 'owed']);
        expect(said()).toEqual([]);
    });

    it('វគ្គប្តូរពាក់កណ្តាលជួរ ➜ មិនកត់ថាលុបមិនបាន · គ្មានសារ · វគ្គថ្មីសាកភ្លាម', async () => {
        dataState.deletedItems = [row('x')] as any;
        answers.set('x', async (_source, current) => { await after(300, true)(); firebaseState.authGeneration++; return current() as boolean; });
        await tick();
        expect(said()).toEqual([]);
        answers.set('x', after(300, true));
        await tick();
        expect(calls).toEqual(['x', 'x']);
        expect(ids()).toEqual([]);
    });

    it('⛔ វគ្គត្រូវផ្ទៀងម្តងទៀតនៅពាក់កណ្តាលជុំ ➜ ជួរបន្ទាប់មិនចាប់ផ្តើម សូម្បីការដោះសោស្តារចាស់', async () => {
        const reads = vi.spyOn(firebaseState.fb as any, 'get');
        dataState.deletedItems = [row('first'), row('claimed', { restoreClaim: { token: 't', claimedAt: 1, targetId: 'x' } })] as any;
        answers.set('first', async () => { await after(300, true)(); firebaseState.sessionExpiryCheck = 'pending'; return true; });
        await tick();
        expect(calls).toEqual(['first']);
        expect(reads).not.toHaveBeenCalled();
        expect(said()).toEqual([]);
        expect(dataState.deletedCleanupInFlight).toBe(false);
    });

    it('⛔ វគ្គប្តូរពេលសាកលើកទី ២ ➜ សាររបស់វគ្គមុនមិនបង្ហាញលើវគ្គថ្មី', async () => {
        dataState.deletedItems = [row('x')] as any;
        answers.set('x', after(300, false));
        await tick();
        answers.set('x', async () => { await after(300, true)(); firebaseState.authGeneration++; return false; });
        await tick();
        expect(calls).toEqual(['x', 'x']);
        expect(said()).toEqual([]);
    });
});
