// ជួរ «📥» ក្រោមបណ្តាញខូចដោយចៃដន្យ (Firebase · Supabase) ៖ បុគ្គលិកចុច «✏️ បំពេញ» · «📥 បញ្ចូល» · រង់ចាំ · ការស្តាររត់ ក្នុងលំដាប់ចៃដន្យ ខណៈសំណើនីមួយៗអាច
// ដាច់មុនដល់ Server · ដាច់ក្រោយ Server រក្សាទុក · យឺតលើសពេលរង់ចាំ · ត្រូវបដិសេធ។ បណ្តាញល្អវិញ ហើយការផ្ទៀងចប់ ➜
// បុគ្គលិកចូលគណនីដដែលវិញកណ្តាលការងារ (A840 · A842) ៖ សំណើដែលផ្ញើរួចមុននោះ អាចឈ្នះតម្លៃដែលវាយក្រោយ។
//   ១. កញ្ចប់នីមួយៗនៅកន្លែងតែមួយ ៖ ក្នុងជួរ ឬក្នុងប្រវត្តិ (មិនបាត់ មិនស្ទួន) · ២. ចំនួន និងប្រាក់ក្នុង ledger ស្មើប្រវត្តិ · ៣. គ្មានភស្តុតាងស្កេនជាប់ · ៤. តម្លៃចុងក្រោយ = តម្លៃដែលវាយ (A839)។
// រកឃើញ A838; លើកូដមុន A836 លំដាប់ចៃដន្យភាគច្រើនបាត់កញ្ចប់។ Server ក្លែងរក្សាជំហាន phase របស់ rules (`phaseAllowed()` ៖ បញ្ចប់លើកទី ២ ឬសរសេរក្រោយបោះបង់ ➜ បដិសេធ) និងចម្លើយរបស់ `zoe_scan_commit_v3`; ការសរសេរ Firebase ដំបូង
// ដែលបាត់ ត្រូវផ្ញើឡើងវិញដូច journal ពិត (`native-write-recovery.ts`)។ rules ពិត និង PostgreSQL ពិត វាស់ដោយឡែក (`emu/` · `supabase-scan-commit.pg.test.ts`)។
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptFixtureSession, configureFixtureBackend } from './helpers/accepted-session';
import { createScanMemorySdk } from './helpers/scan-memory-sdk';
import { refTo, setFieldValue } from '../../../../ZoeW/src/app/refs';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { autoLookupFailureAt, autoLookupInFlight, lookupFastCache } from '../../../../ZoeW/src/features/auto-lookup';
import { confirmPhone } from '../../../../ZoeW/src/features/scan-action';
import { enqueueScannedBarcode, fillScanQueueRow, importScanQueue, resetScanQueue, restoreScanQueue, scanQueueState } from '../../../../ZoeW/src/features/scan-queue';
import { createScanEvidenceJournal } from '../../../../ZoeW/src/services/scan-evidence';
import { resumePendingScanOperations } from '../../../../ZoeW/src/services/scan-operation';
import { pendingScanIsLive, pendingScanScope } from '../../../../ZoeW/src/services/scan-pending';
import * as toast from '../../../../ZoeW/src/ui/toast';

const O = 'zoew_scan_operations', P = 'zoew_scan_pending', R = 'zoew_barcode_registry', H = 'zoew_scan_history_cod_dod', D = 'zoew_daily_revenue_cod_dod';
const NOW = Date.UTC(2026, 9, 24, 2), COD = 5, FIELDS = ['modalPhoneInput', 'modalCodInput', 'modalDodInput', 'modalLockerInput'] as const;
const SEEDS = [1140, 5058, 9021, 9109, ...Array.from({ length: 116 }, (_, i) => i + 1)];
const nativeSetTimeout = globalThis.setTimeout;
const phones: Record<string, string> = {};
let toasts: string[];

const clone = (value: any) => value === undefined || value === null ? null : JSON.parse(JSON.stringify(value));
const random = (seed: number) => () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
};
const flush = async (rounds = 25) => { for (let i = 0; i < rounds; i++) await new Promise<void>((resolve) => { setImmediate(resolve); }); };
const pass = async (ms: number) => { for (let t = 0; t < ms; t += 500) { await vi.advanceTimersByTimeAsync(500); await flush(3); } };
const wait = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });
const evidence = () => createScanEvidenceJournal(appLocalStore, 2).list(pendingScanScope()) as any[];
const lost = () => Object.assign(new Error('disconnect'), { txOutcome: 'unknown' });

const denied = () => Object.assign(new Error('PERMISSION_DENIED'), { code: 'PERMISSION_DENIED' });
const phaseAllowed = (at: (path: string) => any, patch: Record<string, any>) => Object.entries(patch).filter(([path]) => path.startsWith(O + '/')).every(([path, after]) => {
    const before = at(path)?.phase ?? null, pending = patch[P + '/' + after.id];
    if (after.phase === 'admitted') return before === null && pending === 'u1';
    if (after.phase === 'cancelled') return (before === 'admitted' || before === 'prepared') && pending === null
        && (!after.targetId || at(H + '/' + after.targetId)?.scanPending?.intent !== after.id);
    return after.phase === 'committed' && before === 'prepared' && pending === null;
});

type Shop = { sdk: any; read: (path: string) => any; calm: () => Promise<void> };

function firebaseShop(next: () => number): Shop {
    const memory = createScanMemorySdk(), resend: [any, any][] = [];
    let calm = false;
    const rules = {
        get: memory.sdk.get,
        update: async (ref: any, patch: any) => { if (!phaseAllowed(memory.get, patch)) throw denied(); return memory.sdk.update(ref, patch); },
        runTransaction: (ref: any, update: any) => memory.sdk.runTransaction(ref, (value: any) => {
            const after = update(value), intent = String(ref.path).startsWith(H + '/') ? after?.scanPending?.intent : String(ref.path).startsWith(R + '/') ? after?.intent : null;
            if (intent && !(ref.path.startsWith(H) ? ['prepared'] : ['admitted', 'prepared']).includes(memory.get(O + '/' + intent)?.phase)) throw denied();
            return after;
        })
    };
    const flaky = (name: 'get' | 'update' | 'runTransaction') => async (ref: any, ...rest: any[]) => {
        const run = () => (rules[name] as any)(ref, ...rest);
        const x = calm ? 1 : next();
        if (x < 0.06) { if (name === 'update') resend.push([ref, clone(rest[0])]); throw lost(); }
        if (x < 0.10) { await run(); throw lost(); }
        if (x < 0.13) { await wait(9000 + next() * 12000); return run(); }
        if (x < 0.15 && name === 'runTransaction' && String(ref.path).startsWith(H)) throw denied();
        return run();
    };
    return { sdk: { ...memory.sdk, get: flaky('get'), update: flaky('update'), runTransaction: flaky('runTransaction') }, read: memory.get, calm: async () => {
        calm = true;
        for (const [ref, patch] of resend) {
            const admission = Object.entries(patch).find(([key, value]: [string, any]) => key.startsWith(O + '/') && value?.phase === 'admitted');
            if (admission && memory.get(admission[0]) === null) await memory.sdk.update(ref, patch);
        }
    } };
}

function supabaseShop(next: () => number): Shop {
    const { get: at, put, sdk } = createScanMemorySdk();
    let calm = false;
    const add = (path: string, amount: number) => put(path, (at(path) || 0) + amount);
    const land = (item: any) => {
        const op = at(O + '/' + item.opId);
        if (op?.phase === 'cancelled') return { opId: item.opId, status: 'cancelled' };
        if (op?.phase === 'committed') return { opId: item.opId, status: 'replayed', targetId: op.targetId, itemId: op.targetId, scanDate: item.scanDate };
        const claim = at(R + '/' + item.registryKey);
        if (!op && claim) return { opId: item.opId, status: 'taken', reason: 'registry' };
        if (op && (op.phase !== 'admitted' || at(P + '/' + item.opId) !== 'u1' || claim && claim.intent !== item.opId)) return { opId: item.opId, status: 'in_progress' };
        if (Object.values(at(H) || {}).some((row: any) => row.barcodes.some((barcode: any) => barcode.code === item.code))) return { opId: item.opId, status: 'taken', reason: 'holder' };
        put(O + '/' + item.opId, { v: 2, id: item.opId, actorUid: 'u1', scope: item.scope, code: item.code, registryKey: item.registryKey, birth: item.birth,
            scanDate: item.scanDate, month: item.scanDate.slice(0, 7), cod: item.cod, dod: item.dod, count: 1, monthToken: 'op_m' + item.opId.slice(5), phase: 'committed',
            targetId: item.newTargetId, payloadHash: item.payloadHash, phone: item.phone, locker: item.locker, closedAt: item.closedAt });
        put(P + '/' + item.opId, null);
        put(R + '/' + item.registryKey, { v: 2, intent: item.opId, actorUid: 'u1', birth: item.birth });
        put(H + '/' + item.newTargetId, { id: item.newTargetId, phone: item.phone, scanDate: item.scanDate, createdAt: item.birth, cod: item.cod, dod: item.dod, count: 1,
            isClosed: false, barcode: item.code, barcodes: [{ code: item.code, cod: item.cod, dod: item.dod, createdAt: item.birth, scanIntent: item.opId, isClosed: false }] });
        add(D + '/' + item.scanDate + '/totalCount', 1);
        add(D + '/' + item.scanDate + '/codDollar', item.cod);
        return { opId: item.opId, status: 'applied', replayed: false, targetId: item.newTargetId, itemId: item.newTargetId, scanDate: item.scanDate };
    };
    const update = async (_ref: any, patch: Record<string, any>) => {
        if (!phaseAllowed(at, patch)) throw denied();
        for (const [key, value] of Object.entries(patch)) put(key, value);
    };
    const flaky = (run: (...args: any[]) => Promise<any>) => async (...args: any[]) => {
        const x = calm ? 1 : next();
        if (x < 0.1) throw new TypeError('Failed to fetch');
        if (x < 0.14) await wait(9000 + next() * 9000);
        return run(...args);
    };
    const refusals = [[0.1, 'busy'], [0.17, 'held'], [0.22, 'failed'], [0.27, 'bad_request']] as const;
    const answer = (items: any[]) => ({ ok: true, seq: 1, startSeq: 1, now: Date.now(), docs: [], results: items.map((item) => {
        const y = calm ? 1 : next(), refused = refusals.find(([ceiling]) => y < ceiling)?.[1];
        return refused && at(O + '/' + item.opId) === null ? { opId: item.opId, status: refused, reason: 'row_active' } : land(item);
    }) });
    const commitScanOperations = async (_db: any, items: any[]) => {
        const x = calm ? 1 : next();
        if (x < 0.12) throw new TypeError('Failed to fetch');
        if (x < 0.22) { answer(items); throw new TypeError('Failed to fetch'); }
        if (x >= 0.42) return answer(items);
        const early = next() < 0.5 ? answer(items) : null;
        await wait(10000 + next() * 30000);
        if (next() < 0.25) throw new TypeError('Failed to fetch');
        return early || answer(items);
    };
    return { sdk: { ...sdk, __supabase: true, get: flaky(sdk.get as any), update: flaky(update), commitScanOperations }, read: at, calm: async () => { calm = true; } };
}

beforeEach(() => {
    vi.stubGlobal('crypto', webcrypto);
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'performance'] });
    for (const name of FIELDS) refTo(name)(document.createElement('input'));
    vi.spyOn(toast, 'showToast').mockImplementation((text: any) => { toasts.push(String(text)); return 0; });
    vi.stubGlobal('fetch', vi.fn(async (href: any) => new Response(JSON.stringify({ found: true, phone: phones[new URL(String(href)).searchParams.get('code') || ''], cod: COD, dod: 0 }), { status: 200 })));
});

afterEach(() => {
    resetScanQueue();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    appLocalStore.clear();
    dataState.scanHistory = [];
    for (const name of FIELDS) refTo(name)(null);
});

function openShop(shop: Shop) {
    vi.setSystemTime(NOW);
    appLocalStore.clear();
    toasts = [];
    resetScanQueue();
    lookupFastCache.clear(); autoLookupFailureAt.clear(); autoLookupInFlight.clear();
    const options = configureFixtureBackend('scan-queue-fuzz');
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/AKfycbQUEUEFUZZQUEUEFUZZ/exec?code={barcode}',
        phoneField: 'phone', codField: 'cod', dodField: 'dod' }));
    firebaseState.authGeneration++;
    Object.assign(firebaseState, { db: { app: { options } }, auth: { currentUser: { uid: 'u1' } }, fb: shop.sdk, isDatabaseInitialized: true, isInitializingFirebase: false,
        firebaseSdkUnavailable: false, isDatabaseConnected: true, hasEverConnectedToDatabase: true, serverClockTrusted: true, serverTimeOffsetMs: 0,
        sessionExpiryCheck: 'live', authLoginOperation: null });
    acceptFixtureSession();
    Object.assign(dataState, { scanHistory: [], deletedItems: [] });
    Object.assign(uiState, { toasts: [], isModalOpen: false, modalStack: [], entryScanMode: 'parcel' });
}

async function shopDay(backend: string, seed: number) {
    const next = random(seed * 7919 + (backend === 'firebase' ? 1 : 0)), relogins = random(seed * 104729);
    const shop = backend === 'firebase' ? firebaseShop(next) : supabaseShop(next);
    openShop(shop);
    const steps: string[] = [];
    const typed: Record<string, number[]> = {}, sent: Record<string, number[]> = {};
    const sync = () => { dataState.scanHistory = Object.values(clone(shop.read(H)) || {}) as any; };
    const codes = Array.from({ length: 4 }, (_, i) => '7713060' + String(seed).padStart(4, '0') + '00' + i);
    codes.forEach((code, i) => { phones[code] = next() < 0.5 ? '' : '08100010' + (i % 2); });
    codes.forEach((code) => enqueueScannedBarcode(code));
    await flush();
    await pass(1000);
    for (let step = 0; step < 14; step++) {
        if ((backend === 'supabase' ? next() : relogins()) < 0.08) {
            steps.push('🔑');
            evidence().forEach((entry) => { (sent[entry.barcode] ||= []).push(entry.cod); });
            firebaseState.authGeneration++;
            acceptFixtureSession();
            Object.assign(uiState, { isModalOpen: false, modalStack: [] });
            viewState.phoneModalBusy = false;
            restoreScanQueue();
            await flush(8);
        }
        const x = next();
        if (next() < 0.7) sync();
        if (x < 0.35) {
            const row = uiState.isModalOpen ? undefined : scanQueueState.rows.find((entry) => entry.state === 'missing' || entry.state === 'found');
            if (!row) continue;
            steps.push('✏️' + row.code.slice(-1));
            fillScanQueueRow(row.code);
            await flush(5);
            if (!uiState.isModalOpen) continue;
            setFieldValue('modalPhoneInput', '081000' + (100 + Math.floor(next() * 3)));
            const cod = COD + 1 + Math.floor(next() * 3);
            (typed[row.code] ||= []).push(cod);
            setFieldValue('modalCodInput', String(cod));
            void confirmPhone(false);
            await flush(5);
        } else if (x < 0.65) {
            if (uiState.isModalOpen) continue;
            steps.push('📥'); void importScanQueue(); await flush(8);
        } else if (x < 0.75) { steps.push('🔁'); void resumePendingScanOperations(); await flush(8); }
        else { const ms = Math.round(1000 + next() * 20000); steps.push('⏳' + ms); await pass(ms); }
    }
    await shop.calm();
    await pass(65000);
    for (let i = 0; i < 400 && (scanQueueState.importing || evidence().some((entry) => pendingScanIsLive(entry.id))); i++) {
        await new Promise<void>((resolve) => { nativeSetTimeout(resolve, 2); });
        await pass(500);
    }
    for (let i = 0; i < 6; i++) { sync(); await resumePendingScanOperations(); await flush(10); await pass(3000); }
    sync();
    restoreScanQueue();
    await flush();
    const saved = (Object.values(shop.read(H) || {}) as any[]).flatMap((item) => (item.barcodes || []) as any[]);
    const days = Object.values(shop.read(D) || {}) as any[];
    const total = (field: string) => days.reduce((sum, day) => sum + (day[field] || 0), 0);
    const faults = codes.map((code) => [code, saved.filter((barcode) => barcode.code === code).length, scanQueueState.rows.filter((entry) => entry.code === code).length] as const)
        .filter(([, inHistory, inQueue]) => inHistory + inQueue !== 1).map(([code, inHistory, inQueue]) => `កញ្ចប់ ${code.slice(-1)} ៖ ប្រវត្តិ ${inHistory} · ជួរ ${inQueue}`);
    if (total('totalCount') !== saved.length) faults.push(`ចំនួន ${total('totalCount')} ≠ ${saved.length}`);
    const money = (Object.values(shop.read(H) || {}) as any[]).reduce((sum, item) => sum + (item.cod || 0), 0);
    if (total('codDollar') !== money) faults.push(`ប្រាក់ ${total('codDollar')} ≠ ${money}`);
    codes.forEach((code) => {
        const kept = saved.find((barcode) => barcode.code === code)?.cod ?? scanQueueState.rows.find((entry) => entry.code === code)?.cod;
        const allowed = typed[code] ? [...typed[code], ...sent[code] || []] : [COD];
        if (!allowed.includes(kept)) faults.push(`កញ្ចប់ ${code.slice(-1)} ៖ តម្លៃ ${kept} មិនមែន ${allowed}`);
    });
    if (evidence().length) faults.push('ភស្តុតាងជាប់ ' + evidence().map((entry) => entry.barcode.slice(-1) + ':' + entry.phase).join(','));
    return { saved: saved.length, faults: faults.length ? `seed ${seed} ៖ ${faults.join(' · ')} [${steps.join(' ')}] ${toasts.slice(-3).join(' | ')}` : '' };
}

describe.each(['firebase', 'supabase'])('ជួរ «📥» ក្រោមបណ្តាញខូចដោយចៃដន្យ ៖ %s', (backend) => {
    it('កញ្ចប់នីមួយៗនៅកន្លែងតែមួយ · ប្រាក់ស្មើប្រវត្តិ · គ្មានភស្តុតាងជាប់', async () => {
        const faults: string[] = [];
        let saved = 0;
        for (const seed of SEEDS) {
            const day = await shopDay(backend, seed);
            saved += day.saved;
            if (day.faults) faults.push(day.faults);
        }
        expect(faults).toEqual([]);
        expect(saved, 'លំដាប់ចៃដន្យត្រូវរក្សាទុកកញ្ចប់បានពិត').toBeGreaterThan(SEEDS.length);
        expect(saved, 'ហើយការបរាជ័យត្រូវទុកកញ្ចប់ខ្លះក្នុងជួរ').toBeLessThan(SEEDS.length * 4);
    }, 60000);
});
