import { acceptFixtureSession } from './helpers/accepted-session';
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { resetClearHistoryOperationState } from '../../../../ZoeW/src/features/clear-history';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { executeNativePickupReset, nativePickupResetStatus } from '../../../../ZoeW/src/services/tx-outcome';
import { PICKUP_RESET_CHECKED_TEXT, PICKUP_RESET_LANDING_MS, PICKUP_RESET_PENDING_TEXT, pickupResetPendingState, resumePickupResetOutcomes, runPickupResetBatch } from '../../../../ZoeW/src/services/pickup-reset';
import { resetPickupStats } from '../../../../ZoeW/src/features/pickup-reset-flow';

/**
 * Reset ៖ ការបដិសេធដែលច្បាស់ក្នុងប្រតិបត្តិការផ្ទាល់ (rules · CAS ប៉ះ writer ផ្សេង · មិនទាន់ផ្ញើ) ជា `not-applied` មិនមែន unknown ទេ ➜
 * journal បិទ (settled) · Reset ថ្ងៃផ្សេងនៅធ្វើបាន · គ្មាន HOLD អចិន្ត្រៃយ៍លើឧបករណ៍។
 * ការឆ្លើយបាត់ពិតប្រាកដ (unknown) នៅ HOLD ដដែល (control) ហើយ recovery អានតែ status ៖ គ្មាន receipt ➜ HOLD (CLAUDE.md «Reset recovery reads status only»)។
 * HOLD មានចុងបញ្ចប់ (A999) ៖ ក្រោយ `PICKUP_RESET_LANDING_MS` សំណើចាស់លែងអាចទៅដល់ ➜ server ឆ្លើយថាថ្ងៃនោះគ្មាន receipt របស់យើង ➜ ការប៉ុនប៉ងបិទ
 * ជា `lapsed` (⛔ មិនអះអាង applied ឬ not-applied · មិនផ្ញើ Reset) ➜ ទូរស័ព្ទដែលបិទកណ្តាលទី លែងជាប់សោ Reset ជារៀងរហូត។
 */

const DAY = '2026-11-01', SCOPE = 'https://definite-reset.firebaseio.com', TENANT = 'definite-reset', UID = 'reset-owner';
const PREFIX = 'zoew_pickup_reset_pending_v2:';
const clone = (v: any) => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
const record = () => ({ pickupRevision: 4, pickupResetEpoch: 2, packagesPickedUp: 1, pickedUpBarcodes: { RESET_A: '000000001' }, pickedUpPhones: { '000000001': 1 } });
let server: Record<string, any>, raw: any, mode: string, txCalls: number;
const journals = () => Object.keys(appLocalStore).filter(k => k.startsWith(PREFIX)).map(k => JSON.parse(appLocalStore.getItem(k)!));

beforeEach(() => {
    appLocalStore.clear(); appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: SCOPE }));
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('navigator', { locks: { request: async (_n: any, _o: any, run: any) => run({}) } });
    server = { [DAY]: record() }; mode = 'normal'; txCalls = 0;
    firebaseState.authGeneration++;
    firebaseState.firebaseConfig = { databaseURL: SCOPE } as any;
    firebaseState.auth = { currentUser: { uid: UID, getIdToken: async () => 'synthetic-token' } } as any;
    acceptFixtureSession();
    firebaseState.db = { app: { options: { databaseURL: SCOPE, projectId: TENANT } } } as any;
    firebaseState.isInitializingFirebase = false;
    vi.stubGlobal('fetch', async (url: any) => {
        const day = new URL(String(url)).pathname.split('/').at(-1)!.replace('.json', '');
        return new Response(JSON.stringify(server[day] ?? null), { status: 200 });
    });
    raw = {
        runTransaction: async (ref: any, updater: any) => {
            txCalls++;
            const day = String(ref).split('/').at(-1)!;
            const next = updater(clone(server[day] ?? null));
            if (next === undefined) return { committed: false, snapshot: { val: () => clone(server[day]) } };
            if (mode === 'rules-refuse') throw Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED' });
            if (mode === 'lost') throw Object.assign(new Error('disconnect'), { code: 'DISCONNECT', txOutcome: 'unknown' });
            if (mode === 'race') {
                mode = 'normal';
                server[day] = { ...record(), pickupRevision: 5, packagesPickedUp: 2, pickedUpBarcodes: { RESET_A: '000000001', RESET_B: '000000002' }, pickedUpPhones: { '000000001': 1, '000000002': 1 } };
                const rerun = updater(clone(server[day]));
                if (rerun === undefined) return { committed: false, snapshot: { val: () => clone(server[day]) } };
            }
            server[day] = clone(next);
            return { committed: true, snapshot: { val: () => clone(server[day]) } };
        }
    };
    const owner = { tenant: TENANT, actorUid: UID, tokenRealm: async () => TENANT };
    firebaseState.fb = {
        ref: (_db: any, path: string) => ({ path, toString: () => SCOPE + '/' + path }),
        get: async () => { throw new Error('unused'); },
        executePickupReset: (ref: any, request: any, current: any) => executeNativePickupReset(raw, ref, request, current, owner),
        pickupResetStatus: (ref: any, request: any, current: any) => nativePickupResetStatus(ref, request, current, owner)
    } as any;
    dataState.dailyPickupData = clone(server); uiState.toasts = [];
});
afterEach(() => { vi.unstubAllGlobals(); appLocalStore.clear(); });

it('a rules refusal is a definite failure ➜ no HOLD, the server stays unchanged and a Reset of another day still runs', async () => {
    mode = 'rules-refuse';
    const first = await runPickupResetBatch([DAY]);
    expect(first.status).toBe('partial');
    expect(first.failedCount).toBe(1);
    expect(server[DAY]).toEqual(record());
    expect(pickupResetPendingState(SCOPE, UID)).toBe('');
    mode = 'normal';
    server['2026-11-02'] = record();
    const second = await runPickupResetBatch(['2026-11-02']);
    expect(second.status).toBe('complete');
    expect(server['2026-11-02']).toMatchObject({ packagesPickedUp: 0, pickupResetEpoch: 3 });
});

it('another device changes the day between the read and the CAS ➜ the aborted CAS is retried on the fresh day and applies once', async () => {
    mode = 'race';
    const first = await runPickupResetBatch([DAY]);
    expect(first.status).toBe('complete');
    expect(server[DAY]).toMatchObject({ packagesPickedUp: 0, pickupResetEpoch: 3 });
    expect(pickupResetPendingState(SCOPE, UID)).toBe('');
});

it('the session ends before the CAS is sent ➜ the attempt is not-applied and nothing stays pending for that shop and account', async () => {
    let live = true;
    const realExecute = (firebaseState.fb as any).executePickupReset;
    (firebaseState.fb as any).executePickupReset = (ref: any, request: any, current: any) => { live = false; return realExecute(ref, request, current); };
    await runPickupResetBatch([DAY], () => live);
    live = true;
    expect(txCalls).toBe(0);
    expect(server[DAY]).toEqual(record());
    expect(pickupResetPendingState(SCOPE, UID)).toBe('');
});

it('control ៖ a reply lost after the send stays a HOLD in the live session', async () => {
    mode = 'lost';
    const first = await runPickupResetBatch([DAY]);
    expect(first.status).toBe('hold');
    expect(pickupResetPendingState(SCOPE, UID)).toBe('pending');
    expect(journals()).toHaveLength(1);
});

it('a stored record that claims «settled» while an attempt is still unknown is not believed ➜ still pending', async () => {
    mode = 'lost';
    await runPickupResetBatch([DAY]);
    const key = Object.keys(appLocalStore).find(k => k.startsWith(PREFIX))!, stored = JSON.parse(appLocalStore.getItem(key)!);
    expect(stored.days[0].attempts.at(-1).outcome).toBe('pending');
    const state = (change: (value: any) => void) => {
        const value = clone(stored); Object.assign(value, { settled: true, owner: { ...value.owner, ended: true } }); change(value);
        appLocalStore.setItem(key, JSON.stringify(value));
        return pickupResetPendingState(SCOPE, UID);
    };
    expect(state(() => {})).toBe('pending');
    expect(state(value => { value.days[0].attempts.at(-1).outcome = 'not-applied'; }), 'control: the same record with a proven outcome is closed').toBe('');
});

it('control ៖ recovery reads status only ➜ a lost reply without this attempt\'s receipt stays HOLD even while the epoch is still at the basis', async () => {
    mode = 'lost';
    await runPickupResetBatch([DAY]);
    expect(pickupResetPendingState(SCOPE, UID)).toBe('pending');
    mode = 'normal';
    const calls = txCalls;
    const recovery = await resumePickupResetOutcomes();
    expect(recovery.held).toBe(true);
    expect(pickupResetPendingState(SCOPE, UID)).toBe('pending');
    expect(txCalls).toBe(calls);
    expect(server[DAY]).toEqual(record());
});

it('the read-only status never reports not-applied ៖ an attempt that never ran reads unknown', async () => {
    const realExecute = (firebaseState.fb as any).executePickupReset;
    let captured: any = null;
    (firebaseState.fb as any).executePickupReset = (ref: any, request: any, current: any) => { captured = { ref, request, current }; return realExecute(ref, request, current); };
    mode = 'rules-refuse';
    await runPickupResetBatch([DAY]);
    expect(captured).not.toBeNull();
    const status = await nativePickupResetStatus(captured.ref, captured.request, () => true,
        { tenant: TENANT, actorUid: UID, tokenRealm: async () => TENANT });
    expect(status).toEqual({ outcome: 'unknown', pickupReset: null });
});

it('control ៖ recovery keeps a HOLD when the epoch moved on without this attempt\'s receipt', async () => {
    mode = 'lost';
    await runPickupResetBatch([DAY]);
    server[DAY] = { ...record(), pickupRevision: 6, pickupResetEpoch: 3, packagesPickedUp: 0, pickedUpBarcodes: null, pickedUpPhones: null };
    mode = 'normal';
    const recovery = await resumePickupResetOutcomes();
    expect(recovery.held).toBe(true);
    expect(pickupResetPendingState(SCOPE, UID)).toBe('pending');
});

describe('HOLD មានចុងបញ្ចប់ (A999)', () => {
    const real = Date.now.bind(Date); let later = 0;
    const text = () => uiState.toasts.map((toast: any) => toast.msg);
    beforeEach(() => { later = 0; vi.spyOn(Date, 'now').mockImplementation(() => real() + later); });
    afterEach(() => { vi.restoreAllMocks(); });
    /** ទូរស័ព្ទបិទកណ្តាលទី ៖ ការសរសេរមិនដែលចេញពីទូរស័ព្ទ · journal នៅសល់ដោយម្ចាស់មិនទាន់បញ្ចប់ */
    const diedBeforeSend = async (locked = true) => {
        mode = 'lost'; await runPickupResetBatch([DAY]); mode = 'normal';
        const key = Object.keys(appLocalStore).find((k) => k.startsWith(PREFIX))!, value = JSON.parse(appLocalStore.getItem(key)!);
        Object.assign(value.owner, { ended: false, locked }); appLocalStore.setItem(key, JSON.stringify(value));
    };

    it.each([true, false])('⛔ ទូរស័ព្ទបិទមុនសំណើចេញ (Web Lock=%s) ➜ ក្រោយពេលកំណត់ ការពិនិត្យបិទ HOLD ដោយមិនផ្ញើ · Reset ថ្មីដើរ', async (locked) => {
        await diedBeforeSend(locked);
        expect((await resumePickupResetOutcomes()).held, 'ភ្លាមៗ ៖ សំណើអាចនៅតាមផ្លូវ').toBe(true);
        expect(pickupResetPendingState(SCOPE, UID)).toBe('pending');
        later = PICKUP_RESET_LANDING_MS;
        const calls = txCalls;
        expect(await resumePickupResetOutcomes()).toEqual({ checked: 1, resolved: 0, held: false });
        expect(txCalls, 'ការពិនិត្យអានតែប៉ុណ្ណោះ').toBe(calls);
        expect(server[DAY]).toEqual(record());
        expect(pickupResetPendingState(SCOPE, UID)).toBe(''); expect(journals()).toEqual([]);
        expect(await runPickupResetBatch([DAY])).toMatchObject({ status: 'complete', doneCount: 1 });
        expect(server[DAY].packagesPickedUp).toBe(0);
    });

    it('⛔ Reset ចាស់ចុះរួច តែភស្តុតាងត្រូវ Reset ថ្មីរបស់ឧបករណ៍ផ្សេងជំនួស ➜ HOLD បិទ · ការយកថ្មីនៅដដែល', async () => {
        await diedBeforeSend();
        const newer = { ...record(), pickupRevision: 9, pickupResetEpoch: 4, packagesPickedUp: 2, pickedUpBarcodes: { N1: '000000003', N2: '000000003' }, pickedUpPhones: { '000000003': 2 } };
        server[DAY] = clone(newer); later = PICKUP_RESET_LANDING_MS;
        expect((await resumePickupResetOutcomes()).held).toBe(false);
        expect(server[DAY]).toEqual(newer); expect(pickupResetPendingState(SCOPE, UID)).toBe('');
    });

    it('control ៖ ហួសពេលកំណត់ តែ server មិនឆ្លើយ ➜ HOLD ដដែល · ឆ្លើយវិញ ➜ បិទ', async () => {
        await diedBeforeSend(); later = PICKUP_RESET_LANDING_MS * 3;
        const online = globalThis.fetch;
        vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); });
        expect((await resumePickupResetOutcomes()).held).toBe(true);
        expect(pickupResetPendingState(SCOPE, UID)).toBe('pending');
        vi.stubGlobal('fetch', online);
        expect((await resumePickupResetOutcomes()).held).toBe(false);
    });

    it('control ៖ ហួសពេលកំណត់ ហើយ receipt របស់យើងនៅលើ server ➜ កត់ applied មិនមែន lapsed', async () => {
        const run = raw.runTransaction;
        raw.runTransaction = async (ref: any, updater: any) => { await run(ref, updater); throw Object.assign(new Error('disconnect'), { code: 'DISCONNECT', txOutcome: 'unknown' }); };
        vi.stubGlobal('fetch', ((online) => async (url: any) => { if (txCalls) throw new TypeError('Failed to fetch'); return online(url); })(globalThis.fetch));
        expect((await runPickupResetBatch([DAY])).status).toBe('hold');
        raw.runTransaction = run; txCalls = 0; later = PICKUP_RESET_LANDING_MS;
        expect(await resumePickupResetOutcomes()).toEqual({ checked: 1, resolved: 1, held: false });
        expect(server[DAY].packagesPickedUp).toBe(0);
    });

    it('⛔ ចុច Reset ពេលជាប់ HOLD ៖ មុនពេលកំណត់ ➜ ប្រាប់ផ្លូវចេញ · ក្រោយ ➜ ពិនិត្យតែម្តងដោយមិនផ្ញើ · ការចុចបន្ទាប់ទើប Reset', async () => {
        vi.stubGlobal('confirm', () => true); dbListenerFailedPaths.clear(); dbListenerPendingPaths.clear();
        Object.assign(firebaseState, { isDatabaseInitialized: true, isDatabaseConnected: true, dbListenersFailed: false, dbRefDailyPickup: { path: 'zoew_daily_pickup_cod_dod' } });
        dataState.pickupResetInFlight = false; uiState.currentFilterMode = 'all';
        await diedBeforeSend(); const calls = txCalls;
        await resetPickupStats(); expect(text()).toEqual([PICKUP_RESET_PENDING_TEXT]); expect(PICKUP_RESET_PENDING_TEXT).toContain('ចុច Reset ម្តងទៀត');
        later = PICKUP_RESET_LANDING_MS; uiState.toasts = [];
        const first = resetPickupStats(); await resetPickupStats(); await first;
        expect(text().filter((msg: string) => msg.startsWith('✅'))).toEqual([PICKUP_RESET_CHECKED_TEXT]); expect(txCalls).toBe(calls);
        expect(server[DAY]).toEqual(record());
        await resetPickupStats(); expect(txCalls).toBe(calls + 1); expect(server[DAY].packagesPickedUp).toBe(0);
        expect(text().at(-1)).toContain('ជោគជ័យ');
    });

    it('⛔ ចាកចេញពេល App កំពុងពិនិត្យ Reset មុន (server មិនឆ្លើយ) ➜ គណនីបន្ទាប់ Reset បានភ្លាម · ការពិនិត្យចាស់ដែលចប់យឺត មិនដោះសោការងារថ្មី (A1001)', async () => {
        vi.stubGlobal('confirm', () => true); dbListenerFailedPaths.clear(); dbListenerPendingPaths.clear();
        Object.assign(firebaseState, { isDatabaseInitialized: true, isDatabaseConnected: true, dbListenersFailed: false, dbRefDailyPickup: { path: 'zoew_daily_pickup_cod_dod' } });
        dataState.pickupResetInFlight = false; uiState.currentFilterMode = 'all';
        await diedBeforeSend(); later = PICKUP_RESET_LANDING_MS; uiState.toasts = [];
        const sdk = firebaseState.fb as any, status = sdk.pickupResetStatus; let answer: (value: any) => void = () => {};
        sdk.pickupResetStatus = () => new Promise((resolve) => { answer = resolve; });
        const old = resetPickupStats(); await vi.waitFor(() => expect(text().some((msg: string) => msg.includes('កំពុងពិនិត្យ Reset មុន'))).toBe(true));
        await resetPickupStats(); expect(text().at(-1), 'control ៖ ចុចម្តងទៀតពេលកំពុងពិនិត្យ').toContain('Reset មុនកំពុងដំណើរការ');
        resetClearHistoryOperationState(); firebaseState.authGeneration++; uiState.toasts = []; sdk.pickupResetStatus = status;
        let finish: null | (() => void) = null; const run = raw.runTransaction;
        raw.runTransaction = async (ref: any, updater: any) => { await new Promise<void>((resolve) => { finish = resolve; }); return run(ref, updater); };
        (firebaseState.auth as any).currentUser = { uid: 'reset-next', getIdToken: async () => 'synthetic-token' }; acceptFixtureSession();
        sdk.executePickupReset = (ref: any, request: any, current: any) => executeNativePickupReset(raw, ref, request, current, { tenant: TENANT, actorUid: 'reset-next', tokenRealm: async () => TENANT });
        const next = resetPickupStats(); await vi.waitFor(() => expect(finish || text().some((msg: string) => msg.includes('Reset មុនកំពុងដំណើរការ'))).toBeTruthy());
        expect(text().some((msg: string) => msg.includes('Reset មុនកំពុងដំណើរការ')), 'គណនីបន្ទាប់មិនត្រូវរង់ចាំការពិនិត្យរបស់គណនីមុន').toBe(false);
        answer({ outcome: 'unknown', pickupReset: null }); await old; uiState.toasts = [];
        await resetPickupStats(); expect(text().at(-1), 'ការពិនិត្យចាស់មិនដោះសោរបស់ Reset ថ្មី').toContain('Reset មុនកំពុងដំណើរការ');
        finish!(); await next;
        expect(server[DAY].packagesPickedUp).toBe(0); expect(dataState.pickupResetInFlight).toBe(false);
    });
});
