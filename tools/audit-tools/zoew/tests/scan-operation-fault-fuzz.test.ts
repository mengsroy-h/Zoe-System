import { afterEach, expect, it, vi } from 'vitest';
import { firebaseState } from '../../../../ZoeW/src/core/state';
import { cancelScanOperation, claimScanOperation, resolveRetainedScanEvidence, resumePendingScanOperations, saveScanOperation } from '../../../../ZoeW/src/services/scan-operation';
import { pendingScanScope, releasePendingScan } from '../../../../ZoeW/src/services/scan-pending';
import { H, OPS, PENDING, R, closeBench, createBench, type Bench } from './helpers/scan-operation-bench';

/**
 * លំដាប់ចៃដន្យ ៖ ស្កេន · ការស្តារ · ផ្លូវចេញម្ចាស់ · ចូលគណនីវិញ · នាឡិកាមិនប្រាកដ ខណៈបណ្តាញដាច់ចៃដន្យ (មុន ឬក្រោយ Server ទទួល)។
 * បណ្តាញត្រឡប់មកវិញ ➜ គ្មាន operation ជាប់ គ្មានសោ Barcode ចោល គ្មានសញ្ញារង់ចាំ ហើយប្រាក់ = កញ្ចប់ = operation committed។
 * លេខ 75 · 129 · 157 (A845) និង 415 (A846) ធ្លាក់លើកូដមុនកែ។
 */
const SEEDS = [75, 129, 157, 415, ...Array.from({ length: 196 }, (_, index) => index + 2001)];
let bench: Bench;
afterEach(closeBench);
const random = (seed: number) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

async function play(seed: number) {
    bench = createBench(); (window as any).ZoeErrors = { capture: vi.fn() };
    const next = random(seed), supabase = next() < 0.4; next();
    if (supabase) (bench.sdk as any).commitScanOperations = async () => null;
    const rate = 0.05 + next() * 0.4, fault = () => next() < rate, verdict = () => fault() ? (next() < 0.5 ? 'lost' : 'silent') : undefined;
    bench.hooks.read = () => { if (fault()) throw new TypeError('Failed to fetch'); }; bench.hooks.update = verdict; bench.hooks.tx = verdict;
    const ids: string[] = [], jobs: Promise<unknown>[] = [];
    for (let step = 0; step < 14; step++) {
        const pick = next();
        if (pick < 0.45) {
            const code = 'FZ' + Math.floor(next() * 5); let handle: any;
            try { handle = bench.start({ code, money: [Math.floor(next() * 5), Math.floor(next() * 3)] }); } catch { continue; }
            ids.push(handle.record.id); const phone = ['011111111', '022222222'][Math.floor(next() * 2)];
            const job = (async () => {
                if (await claimScanOperation(handle, code) === 'claimed' && await saveScanOperation(handle, phone, 'A') !== true && next() < 0.3) await cancelScanOperation(handle);
                releasePendingScan(handle);
            })();
            jobs.push(job); if (next() < 0.6) await job;
        } else if (pick < 0.85) { const run = pick < 0.65 ? resumePendingScanOperations() : resolveRetainedScanEvidence(); jobs.push(run); if (next() < 0.7) await run; }
        else if (pick < 0.9) firebaseState.serverClockTrusted = !firebaseState.serverClockTrusted;
        else if (pick < 0.95) bench.signIn();
        else await bench.flush(2);
    }
    await Promise.all(jobs); bench.hooks.read = bench.hooks.update = bench.hooks.tx = undefined; firebaseState.serverClockTrusted = true;
    for (let pass = 0; pass < 3; pass++) { await resumePendingScanOperations(); await bench.flush(1); }
    const kept = bench.journal().list(pendingScanScope()).map(row => row.id), sum = [0, 0, 0], wrong: string[] = [];
    for (const id of ids) {
        const operation = bench.memory.get(OPS + '/' + id); if (!operation) { if (supabase && kept.includes(id)) wrong.push('evidence'); continue; }
        if (!['committed', 'cancelled'].includes(operation.phase)) wrong.push('stuck ' + operation.phase); else if (kept.includes(id)) wrong.push('evidence of ' + operation.phase);
        if (bench.memory.get(PENDING + '/' + id)) wrong.push('pending marker');
        if (operation.phase === 'committed') { sum[0] += operation.cod; sum[1] += operation.dod; sum[2]++; }
    }
    const rows = Object.values(bench.memory.get(H) || {}) as any[], codes = rows.flatMap(row => (row.barcodes || []).map((barcode: any) => barcode.code));
    if (rows.some(row => row.scanPending)) wrong.push('row marker');
    if (codes.length !== sum[2] || new Set(codes).size !== codes.length) wrong.push('packages ' + codes);
    if (JSON.stringify(bench.money()) !== JSON.stringify([sum, sum])) wrong.push('money ' + JSON.stringify([bench.money(), sum]));
    for (const [key, owner] of Object.entries(bench.memory.get(R) || {}) as [string, any][]) if (bench.memory.get(OPS + '/' + owner.intent)?.phase !== 'committed') wrong.push('lock ' + key);
    return { wrong, committed: sum[2], ended: ids.length };
}

it('បណ្តាញដាច់ចៃដន្យ ➜ ក្រោយភ្ជាប់វិញ គ្មានការស្កេនជាប់ ហើយប្រាក់ត្រូវនឹងកញ្ចប់', async () => {
    const bad: unknown[] = []; let committed = 0, ended = 0;
    for (const seed of SEEDS) { const result = await play(seed); committed += result.committed; ended += result.ended; if (result.wrong.length) bad.push([seed, result.wrong]); closeBench(); }
    expect(bad).toEqual([]);
    expect(committed, 'ត្រូវមានកញ្ចប់រក្សាទុកបានពិត').toBeGreaterThan(SEEDS.length / 4);
    expect(ended - committed, 'ហើយត្រូវមានការស្កេនបរាជ័យពិត').toBeGreaterThan(SEEDS.length);
}, 60000);
