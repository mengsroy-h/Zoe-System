import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetServerClock } from '../../../../ZoeW/src/core/clock';
import { firebaseState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { getFormattedClockTime } from '../../../../ZoeW/src/core/timezone';
import { scanRegistryOwner } from '../../../../ZoeW/src/domain/scan-protocol';
import { SCAN_IMPORT_CACHE_PREFIX, SCAN_IMPORT_CACHE_TTL_MS } from '../../../../ZoeW/src/services/scan-import-proof';
import {
    SCAN_IMPORT_PICKUP_TRIES_MAX, cancelScanOperation, claimScanOperation, finishScanImportCollected, importPickupEpoch, resolveRetainedScanEvidence, resumePendingScanOperations, saveScanOperation, scanImportCollectedOwned
} from '../../../../ZoeW/src/services/scan-operation';
import { releasePendingScan } from '../../../../ZoeW/src/services/scan-pending';
import { BIRTH, CODE, COLLECTED, DAY, H, OPS, PENDING, PHONE, PICKUP, R, ROW, T, closeBench, createBench, type Bench } from './helpers/scan-operation-bench';

/**
 * កញ្ចប់ «យករួច» ពីបញ្ជី ZTO ៖ ក្រោយប្រាក់ចូលរួច App ត្រូវបញ្ចប់ចំណូលយករួច (mirror) និងស្ថិតិ «យករួច» ម្តងគត់ ហើយលុបភស្តុតាង
 * តែពេលជួរ សោ Barcode និងបង្កាន់ដៃលើ Server នៅជារបស់ការបញ្ចូលនេះ។ វាលណាមួយខុស ➜ ទុកភស្តុតាង មិនសរសេរ។
 */
let bench: Bench;
beforeEach(() => { bench = createBench(); (window as any).ZoeErrors = { capture: vi.fn() }; });
afterEach(closeBench);
const SIGNED = BIRTH + 600, TIME = getFormattedClockTime(BIRTH) + ' (' + DAY + ')', LEAF = COLLECTED + '/' + DAY + '/' + CODE, OTHER = 'scan_' + '1'.repeat(32);
const proofOf = (change: any = {}): any => ({ v: 1, provider: 'cookie', observedAt: BIRTH + 500, signedAt: SIGNED, signedAtExact: true, identity: JSON.stringify([DAY, BIRTH, TIME, null]), ...change });
const phase = (id: string) => bench.evidence(id)?.phase;
const verdicts = () => Object.keys(localStorage).filter(key => key.startsWith(SCAN_IMPORT_CACHE_PREFIX));
const pickup = () => { const day = bench.memory.get(PICKUP + '/' + DAY); return [day?.packagesPickedUp ?? 0, day?.pickedUpBarcodes?.[CODE] ?? null]; };
const DONE = { phase: undefined, leaf: { c: 5.5, d: 1.25 }, pickup: [1, PHONE] }, SEEDED = [[10, 4, 2], [10, 4, 2]];
const state = (id: string) => ({ phase: phase(id), leaf: bench.memory.get(LEAF), pickup: pickup() });
const barcode = (change: any) => { const row = bench.memory.get(H + '/' + ROW); bench.memory.put(H + '/' + ROW, { ...row, barcodes: [{ ...row.barcodes[0], ...change }] }); };
const item = (change: any) => bench.memory.put(H + '/' + ROW, { ...bench.memory.get(H + '/' + ROW), ...change });
const toTrash = (change: any = {}, inner: any = {}) => { const row = bench.memory.get(H + '/' + ROW); bench.memory.put(H + '/' + ROW, null);
    bench.memory.put(T + '/bin1', { ...row, id: 'bin1', trashReason: 'pickup', trashGeneration: 1, deletedAt: BIRTH + 900, ...change, barcodes: [{ ...row.barcodes[0], ...inner }] }); };

/** App បិទក្រោយប្រាក់ចូល ៖ បង្កាន់ដៃ committed · ជួរបិទ · ភស្តុតាងនៅ */
async function committed(epoch: number | null = 0) {
    const handle = bench.start({ proof: proofOf(), ...(epoch === null ? {} : { epoch }) }), { wanted, row } = await bench.staged(handle, SIGNED); delete row.scanPending;
    bench.memory.put(OPS + '/' + wanted.id, { ...wanted, phase: 'committed' }); bench.memory.put(PENDING, null); bench.memory.put(H + '/' + ROW, row); releasePendingScan(handle);
    return { handle, wanted, row, id: wanted.id };
}

describe('ការស្តារបញ្ចប់ការបញ្ចូលពី ZTO', () => {
    it('ធម្មតា ៖ mirror និង «យករួច» ម្តងគត់ ប្រាក់មិនប្តូរ ភស្តុតាង ZTO កត់ទុក', async () => {
        const { id } = await committed(); await resumePendingScanOperations(); await resumePendingScanOperations();
        expect([state(id), bench.money(), bench.toasts]).toEqual([DONE, SEEDED, []]);
        const [key] = verdicts(), saved = JSON.parse(localStorage.getItem(key)!);
        expect(saved).toEqual({ closed: true, at: BIRTH + 500, signedAt: SIGNED, signedAtExact: true,
            binding: { v: 1, provider: 'cookie', scope: 'https://scan-bench.firebaseio.com', actorUid: 'bench-owner', intent: id, code: CODE, birth: BIRTH, identity: proofOf().identity } });
    });

    it('មានភស្តុតាងផ្សេងក្នុងម៉ាស៊ីន (មុន និងក្រោយ) ➜ រកឃើញរបស់ខ្លួន', async () => {
        for (const code of ['BEFORE001', 'BEFORE002']) releasePendingScan(bench.start({ code })); const { id } = await committed(); for (const code of ['AFTER0001', 'AFTER0002']) releasePendingScan(bench.start({ code }));
        await resumePendingScanOperations(); expect([state(id), bench.journal().list(JSON.stringify(['https://scan-bench.firebaseio.com', 'bench-owner'])).length]).toEqual([DONE, 4]);
    });

    it('mirror មានរួច ➜ មិនសរសេរម្តងទៀត', async () => {
        const { id } = await committed(); bench.memory.put(LEAF, { c: 5.5, d: 1.25 }); await resumePendingScanOperations();
        expect([state(id), bench.writes.filter(write => write.path.startsWith(COLLECTED))]).toEqual([DONE, []]);
    });

    it.each([['តម្លៃខុស', { c: 5, d: 1.25 }], ['DOD ខុស', { c: 5.5, d: 0 }], ['វាលលើស', { c: 5.5, d: 1.25, x: 1 }]])('mirror ៖ %s ➜ កែតាមជួរ', async (_name, leaf) => {
        const { id } = await committed(); bench.memory.put(LEAF, leaf); await resumePendingScanOperations();
        expect(state(id)).toEqual(DONE);
    });

    const refusals: [string, () => void][] = [
        ['ជួរបាត់', () => bench.memory.put(H + '/' + ROW, null)], ['កញ្ចប់មានពីរកន្លែង', () => bench.memory.put(T + '/bin1', { ...bench.memory.get(H + '/' + ROW), id: 'bin1' })],
        ['ជួរកំពុងកែតម្លៃ', () => item({ pricePending: { phase: 'admitted' } })], ['ជួរកំពុងសម្អាត', () => item({ clearClaim: 'device' })], ['ជួរកំពុងស្តារ', () => item({ restoreClaim: 'device' })],
        ['ជួរកំពុងស្តារ (id)', () => item({ restoreClaimId: 'x' })], ['ជួរកំពុងស្តារ (token)', () => item({ restoreClaimToken: 'x' })], ['កញ្ចប់កំពុងលុប', () => barcode({ trashClaim: 'device' })],
        ['កញ្ចប់កំពុងលុប (ម៉ោង)', () => barcode({ trashClaimAt: 5 })], ['កញ្ចប់បើកវិញ', () => barcode({ isClosed: false })], ['កញ្ចប់ស្កេនដោយអ្នកផ្សេង', () => barcode({ scanIntent: OTHER })],
        ['ម៉ោងបង្កើតផ្សេង', () => barcode({ createdAt: BIRTH + 1 })], ['ម៉ោងបង្ហាញផ្សេង', () => barcode({ time: 'x' })], ['កញ្ចប់ស្តារម្តងហើយ', () => barcode({ restoredAt: 5 })]
    ];
    it.each(refusals)('%s ➜ HOLD ៖ មិនកត់ភស្តុតាង ZTO មិនសរសេរ', async (_name, change) => {
        const { id } = await committed(); change(); await resumePendingScanOperations();
        expect([state(id), verdicts(), bench.writes]).toEqual([{ phase: 'hold', leaf: null, pickup: [0, null] }, [], []]);
    });

    it('សញ្ញាទទេ (null) ➜ មិនរារាំង', async () => {
        const { id } = await committed(); item({ clearClaim: null, restoreClaim: null }); barcode({ trashClaim: null, trashClaimAt: null }); await resumePendingScanOperations();
        expect(state(id)).toEqual(DONE);
    });

    it('កញ្ចប់ផ្សេងក្នុងជួរ និងធុងសំរាម ➜ មិនរារាំង', async () => {
        const { id, row } = await committed(), sibling = { ...row.barcodes[0], code: 'SIBLING01', scanIntent: OTHER, isClosed: false };
        item({ barcodes: [sibling, row.barcodes[0]] }); bench.memory.put(T + '/bin1', { ...row, id: 'bin1', barcodes: [sibling] }); await resumePendingScanOperations();
        expect(state(id)).toEqual(DONE);
    });

    it('ការសាក្សីថ្មីជាងថា «មិនទាន់ Sign» ➜ HOLD', async () => {
        const { setZtoPickupVerdict } = await import('../../../../ZoeW/src/features/zto-status');
        const { id } = await committed(); setZtoPickupVerdict(CODE, false, undefined); await resumePendingScanOperations();
        expect([state(id), verdicts()]).toEqual([{ phase: 'hold', leaf: null, pickup: [0, null] }, []]);
    });

    it('ភស្តុតាង ZTO មកពីអនាគត (នាឡិកាថយ) ➜ HOLD · ស្មើពេលនេះ ➜ បាន', async () => {
        const first = await committed(); vi.setSystemTime(BIRTH + 499); await resumePendingScanOperations();
        expect(phase(first.id)).toBe('hold');
        vi.setSystemTime(BIRTH + 500); await resumePendingScanOperations();
        expect(state(first.id)).toEqual(DONE);
    });

    it('Web ផ្សេង ៖ SDK មាន findBarcodeHolders ➜ ប្រើវា · ចម្លើយមិនពេញ ➜ អានបញ្ជីពេញ', async () => {
        const { id, row } = await committed(), find = vi.fn(async () => [{ [ROW]: row }, {}] as any); (bench.sdk as any).findBarcodeHolders = find; await resumePendingScanOperations();
        expect([state(id), bench.count(H), find.mock.calls[0]]).toEqual([DONE, 0, [firebaseState.db, CODE]]);
    });

    it.each([[[{}]], [null], [[{}, {}, {}]]])('findBarcodeHolders ឆ្លើយ %j ➜ អានបញ្ជីពេញ', async answer => {
        const { id } = await committed(); (bench.sdk as any).findBarcodeHolders = async () => answer; await resumePendingScanOperations();
        expect([state(id), bench.count(H)]).toEqual([DONE, 1]);
    });

    it('ចូលគណនីវិញពេលរក findBarcodeHolders ➜ ឈប់', async () => {
        const { id, row } = await committed(); (bench.sdk as any).findBarcodeHolders = async () => { firebaseState.authGeneration++; return [{ [ROW]: row }, {}]; }; await resumePendingScanOperations();
        expect([phase(id), verdicts(), bench.writes]).toEqual(['claim-pending', [], []]);
    });
});

describe('ភស្តុតាង ZTO ចាស់ហួសរយៈរក្សា', () => {
    const EXPIRED = BIRTH + 500 + SCAN_IMPORT_CACHE_TTL_MS, told = () => bench.toasts.filter(text => text.includes('ហួសរយៈរក្សា')).length;

    it('ដល់រយៈគត់ ➜ នៅប្រើបាន · លើស 1ms ➜ ប្រាប់ម្តង មិនកត់ភស្តុតាង តែបញ្ចប់ mirror និង «យករួច»', async () => {
        const first = await committed(); vi.setSystemTime(EXPIRED); await resumePendingScanOperations();
        expect([state(first.id), told(), verdicts().length]).toEqual([DONE, 0, 1]);
        closeBench(); bench = createBench();
        const second = await committed(); vi.setSystemTime(EXPIRED + 1); await resumePendingScanOperations();
        expect([state(second.id), told(), verdicts()]).toEqual([DONE, 1, []]);
    });

    it('មិនទាន់បញ្ចប់បាន ➜ ប្រាប់តែម្តង ទោះស្តារច្រើនដង', async () => {
        const { id } = await committed(); vi.setSystemTime(EXPIRED + 1); barcode({ trashClaim: 'device' }); await resumePendingScanOperations(); await resumePendingScanOperations();
        expect([phase(id), told()]).toEqual(['collected-pending', 1]);
        barcode({ trashClaim: null }); await resumePendingScanOperations();
        expect([state(id), told()]).toEqual([DONE, 1]);
    });

    it('ថ្ងៃយកចាស់ជាងរយៈរក្សា mirror ➜ មិនបង្កើត mirror តែ «យករួច» នៅចូល · ថ្ងៃចុងក្រោយក្នុងរយៈ ➜ បង្កើត', async () => {
        const last = await committed(); vi.setSystemTime(BIRTH + 6 * 86400000); await resumePendingScanOperations();
        expect(state(last.id)).toEqual(DONE);
        closeBench(); bench = createBench();
        const gone = await committed(); vi.setSystemTime(BIRTH + 7 * 86400000); await resumePendingScanOperations();
        expect([state(gone.id), bench.writes.some(write => write.path.startsWith(COLLECTED))]).toEqual([{ phase: undefined, leaf: null, pickup: [1, PHONE] }, false]);
    });

    it('mirror ចាស់ខុស ឬនាឡិកាមិនទុកចិត្ត ➜ មិនរំលង ៖ ទុកភស្តុតាង', async () => {
        const wrong = await committed(); vi.setSystemTime(BIRTH + 7 * 86400000); bench.memory.put(LEAF, { c: 1, d: 0 }); await resumePendingScanOperations();
        expect([phase(wrong.id), pickup()]).toEqual(['collected-pending', [0, null]]);
        closeBench(); bench = createBench();
        const offline = await committed(); vi.setSystemTime(BIRTH + 7 * 86400000); firebaseState.isDatabaseConnected = false; await resumePendingScanOperations();
        expect([phase(offline.id), pickup()]).toEqual(['collected-pending', [0, null]]);
    });
});

describe('ស្ថិតិ «យករួច»', () => {
    it('មានរួច ➜ មិនសរសេរម្តងទៀត', async () => {
        const { id } = await committed(); bench.memory.put(PICKUP + '/' + DAY, { pickupRevision: 4, pickupResetEpoch: 0, packagesPickedUp: 1, pickedUpBarcodes: { [CODE]: PHONE }, pickedUpPhones: { [PHONE]: 1 } });
        await resumePendingScanOperations();
        expect([state(id), bench.memory.get(PICKUP + '/' + DAY).pickupRevision]).toEqual([DONE, 4]);
    });

    it('ការបញ្ចូលក្រោយ Reset (epoch ដូចគ្នា) ➜ ចូលស្ថិតិ', async () => {
        const { id } = await committed(1); bench.memory.put(PICKUP + '/' + DAY, { pickupRevision: 2, pickupResetEpoch: 1, packagesPickedUp: 0 }); await resumePendingScanOperations(); expect(state(id)).toEqual(DONE);
    });

    it('ម្ចាស់ Reset ក្រោយការបញ្ចូល ➜ បញ្ចប់ ដោយមិននាំកញ្ចប់ត្រឡប់ · ការបញ្ចូលគ្មានលេខ epoch ➜ ទុក', async () => {
        const reset = { pickupRevision: 2, pickupResetEpoch: 1, packagesPickedUp: 0 };
        const known = await committed(); bench.memory.put(PICKUP + '/' + DAY, reset); await resumePendingScanOperations();
        expect([phase(known.id), pickup()]).toEqual([undefined, [0, null]]);
        closeBench(); bench = createBench();
        const blind = await committed(null); bench.memory.put(PICKUP + '/' + DAY, reset); await resumePendingScanOperations();
        expect([phase(blind.id), pickup()]).toEqual(['collected-pending', [0, null]]);
        bench.memory.put(PICKUP + '/' + DAY, { ...reset, pickupResetEpoch: 0 }); await resumePendingScanOperations();
        expect(state(blind.id)).toEqual(DONE);
    });

    it('ឧបករណ៍ផ្សេងសរសេរមុនរាល់ដង ➜ សាកតាមចំនួនកំណត់ រួចទុក', async () => {
        const { id } = await committed(); let tries = 0; bench.memory.put(PICKUP + '/' + DAY, { pickupRevision: 1, pickupResetEpoch: 0, packagesPickedUp: 0 });
        bench.hooks.tx = path => { if (!path.startsWith(PICKUP)) return; tries++; bench.memory.put(PICKUP + '/' + DAY + '/pickupRevision', 1 + tries); };
        await resumePendingScanOperations();
        expect([phase(id), pickup(), tries]).toEqual(['collected-pending', [0, null], SCAN_IMPORT_PICKUP_TRIES_MAX]);
        bench.hooks.tx = undefined; await resumePendingScanOperations(); expect(state(id)).toEqual(DONE);
    });

    // A1115 ៖ SDK ឲ្យ transaction លើផ្លូវតែមួយឃើញតម្លៃរង់ចាំរបស់គ្នា ➜ CAS ធ្លាក់ ខណៈលេខនៅ server មិនទាន់ប្រែ (បញ្ចូល 100 កញ្ចប់ព្រមគ្នា)
    it('ការសរសេរផ្សេងរបស់ឧបករណ៍ដដែលនៅរង់ចាំ (លេខ server មិនទាន់ប្រែ) ➜ សាកបន្ត ហើយបាន', async () => {
        const { id } = await committed(); let waits = 3; const day = PICKUP + '/' + DAY; bench.memory.put(day, { pickupRevision: 1, pickupResetEpoch: 0, packagesPickedUp: 0 });
        bench.hooks.read = path => { if (path === day && waits) bench.memory.put(day + '/pickupRevision', 1); };
        bench.hooks.tx = path => { if (path === day && waits) { waits--; bench.memory.put(day + '/pickupRevision', waits ? 2 : 1); } };
        await resumePendingScanOperations(); expect([state(id), waits]).toEqual([DONE, 0]);
    });

    it('ប៉ះគ្នាម្តង ➜ សាកម្តងទៀត ហើយបាន', async () => {
        const { id } = await committed(); let hit = false; bench.memory.put(PICKUP + '/' + DAY, { pickupRevision: 1, pickupResetEpoch: 0, packagesPickedUp: 0 });
        bench.hooks.tx = path => { if (path.startsWith(PICKUP) && !hit) { hit = true; bench.memory.put(PICKUP + '/' + DAY + '/pickupRevision', 2); } };
        await resumePendingScanOperations(); expect([state(id), hit]).toEqual([DONE, true]);
    });

    it.each([['មុនសរសេរ', 1], ['ក្រោយសរសេរ', 2]])('ចូលគណនីវិញ %s ➜ ឈប់ ទុកភស្តុតាង', async (_name, turn) => {
        const { id } = await committed(); let seen = 0; bench.memory.put(PICKUP + '/' + DAY, { pickupRevision: 1, pickupResetEpoch: 0, packagesPickedUp: 0 });
        bench.hooks.read = path => { if (path === PICKUP + '/' + DAY && ++seen === turn) firebaseState.authGeneration++; };
        await resumePendingScanOperations(); expect([phase(id), pickup()]).toEqual(['collected-pending', [0, null]]);
    });

    it('កញ្ចប់បាត់មុនកត់ «យករួច» ➜ មិនកត់', async () => {
        const { id } = await committed(); bench.hooks.read = path => { if (path === PICKUP + '/' + DAY) bench.memory.put(H + '/' + ROW, null); }; await resumePendingScanOperations();
        expect([phase(id), pickup()]).toEqual(['collected-pending', [0, null]]);
    });

    it('importPickupEpoch ៖ អានបាន ➜ លេខ epoch · អានមិនបាន ➜ កំហុសដែលមិនឲ្យសាកស្ងាត់', async () => {
        bench.memory.put(PICKUP + '/' + DAY, { pickupRevision: 3, pickupResetEpoch: 2, packagesPickedUp: 0 });
        expect(await importPickupEpoch(DAY)).toBe(2);
        bench.hooks.read = () => { throw new Error('offline'); };
        await expect(importPickupEpoch(DAY)).rejects.toMatchObject({ message: 'Pickup epoch unavailable', code: 'pickup_epoch_unavailable', noRetry: true });
    });
});

describe('កញ្ចប់ផ្លាស់ទៅធុងសំរាម «យករួច» មុនបញ្ចប់', () => {
    /** ឆ្លងផ្នែកភស្តុតាង ZTO រួច (collected-pending) ដោយធុងសំរាម ឬជួរនៅតម្រូវការដដែល */
    const waiting = async () => { const made = await committed(); vi.setSystemTime(BIRTH + 501 + SCAN_IMPORT_CACHE_TTL_MS); return made; };
    const receipt = (change: any = {}) => ({ v: 1, sourceId: 'bin1', generation: 0, kind: 'purge', actorUid: 'bench-owner', scope: 'shop', deletedAt: BIRTH, rowBirth: BIRTH, ...change });

    it('ធុងសំរាម «យករួច» ➜ បញ្ចប់ ទោះមានកញ្ចប់ផ្សេងក្នុងបញ្ជី', async () => { const { id, row } = await waiting(); toTrash(); bench.memory.put(H + '/row_c', { ...row, id: 'row_c', barcodes: [{ ...row.barcodes[0], code: 'SIBLING01' }] }); await resumePendingScanOperations(); expect(state(id)).toEqual(DONE); });

    it('ធុងសំរាមដែលប្រើម្តងហើយ តែជំនាន់ថ្មី ➜ បញ្ចប់ · ប្រើរួច ➜ ទុក', async () => {
        const first = await waiting(); toTrash({ trashGeneration: 2 }); bench.memory.put('zoew_trash_consumptions/bin1', receipt({ generation: 1 })); await resumePendingScanOperations();
        expect(state(first.id)).toEqual(DONE);
        closeBench(); bench = createBench();
        const second = await waiting(); toTrash(); bench.memory.put('zoew_trash_consumptions/bin1', receipt({ generation: 1 })); await resumePendingScanOperations();
        expect([phase(second.id), pickup()]).toEqual(['collected-pending', [0, null]]);
    });

    const wrong: [string, () => void][] = [
        ['លុបធម្មតា', () => toTrash({ trashReason: 'manual' })], ['ដកប្រាក់រួច', () => toTrash({ isDeducted: true })], ['គ្មានជំនាន់', () => toTrash({ trashGeneration: 0 })], ['ជំនាន់ខូច', () => toTrash({ trashGeneration: 'x' })],
        ['កញ្ចប់ដកប្រាក់រួច', () => toTrash({}, { isDeducted: true })], ['កញ្ចប់បើក', () => toTrash({}, { isClosed: false })], ['ម៉ោងបិទផ្សេង', () => toTrash({}, { closedAt: SIGNED + 1 })],
        ['ស្កេនដោយអ្នកផ្សេង', () => toTrash({}, { scanIntent: OTHER })], ['ថ្ងៃផ្សេង', () => toTrash({ scanDate: '2026-12-23' })], ['id មិនត្រូវ', () => toTrash({ id: 'bin2' })],
        ['ផ្លាស់ទៅជួរផ្សេងក្នុងប្រវត្តិ', () => { const row = bench.memory.get(H + '/' + ROW); bench.memory.put(H + '/' + ROW, null); bench.memory.put(H + '/row_b', { ...row, id: 'row_b', trashReason: 'pickup', trashGeneration: 1 }); }],
        ['មានពីរក្នុងធុងសំរាម', () => { toTrash(); bench.memory.put(T + '/bin2', { ...bench.memory.get(T + '/bin1'), id: 'bin2' }); }], ['គ្មានកន្លែងណា', () => bench.memory.put(H + '/' + ROW, null)],
        ['កំពុងស្តារ', () => toTrash({ restoreClaim: 'device' })], ['កំពុងស្តារ (id)', () => toTrash({ restoreClaimId: 'x' })], ['កំពុងសម្អាត', () => toTrash({ clearClaim: 'device' })],
        ['កំពុងកែតម្លៃ', () => toTrash({ pricePending: { phase: 'admitted' } })], ['កញ្ចប់កំពុងលុប', () => toTrash({}, { trashClaim: 'x' })], ['កញ្ចប់កំពុងលុប (ម៉ោង)', () => toTrash({}, { trashClaimAt: 5 })]
    ];
    it.each(wrong)('%s ➜ ទុក មិនសរសេរ', async (_name, change) => {
        const { id } = await waiting(); change(); await resumePendingScanOperations();
        expect([state(id), bench.writes]).toEqual([{ phase: 'collected-pending', leaf: null, pickup: [0, null] }, []]);
    });

    it('សញ្ញាទទេ (null) ក្នុងធុងសំរាម ➜ មិនរារាំង', async () => { const { id } = await waiting(); toTrash({ clearClaim: null, restoreClaim: null }, { trashClaim: null, trashClaimAt: null }); await resumePendingScanOperations(); expect(state(id)).toEqual(DONE); });

    const held: [string, () => void][] = [
        ['បង្កាន់ដៃតម្លៃខុស', () => { const id = Object.keys(bench.memory.get(OPS))[0]; bench.hooks.read = (path, turn) => path === OPS + '/' + id && turn > 1 ? { value: { ...bench.memory.get(path), phone: '099' } } : undefined; }],
        ['បង្កាន់ដៃមិន committed', () => { const id = Object.keys(bench.memory.get(OPS))[0]; bench.hooks.read = (path, turn) => path === OPS + '/' + id && turn > 1 ? { value: { ...bench.memory.get(path), phase: 'prepared' } } : undefined; }],
        ['សោ Barcode មានម្ចាស់ផ្សេង', () => bench.memory.put(R + '/' + CODE, true)], ['កញ្ចប់ស្ទួនក្នុងជួរ', () => { const row = bench.memory.get(H + '/' + ROW); item({ barcodes: [row.barcodes[0], row.barcodes[0]] }); }],
        ['ជួរ id ខុស', () => item({ id: 'row_x' })], ['ជួរថ្ងៃផ្សេង', () => item({ scanDate: '2026-12-23' })], ['ជួរកំពុងកែតម្លៃ', () => item({ pricePending: { phase: 'admitted' } })],
        ['ជួរ restoreClaim', () => item({ restoreClaim: 'x' })], ['ជួរ restoreClaimToken', () => item({ restoreClaimToken: 'x' })], ['ម៉ោងបិទផ្សេង', () => barcode({ closedAt: SIGNED + 1 })], ['ដកប្រាក់រួច', () => barcode({ isDeducted: true })],
        ['ម៉ោងបង្កើតផ្សេង', () => barcode({ createdAt: BIRTH + 1 })], ['ម៉ោងបង្ហាញផ្សេង', () => barcode({ time: 'x' })]
    ];
    it.each(held)('ជួរនៅកន្លែងដើម ៖ %s ➜ ទុក មិនសរសេរ', async (_name, change) => {
        const { id } = await waiting(); change(); await resumePendingScanOperations();
        expect([state(id), bench.writes]).toEqual([{ phase: 'collected-pending', leaf: null, pickup: [0, null] }, []]);
    });

    it('ជួរនៅកន្លែងដើម ➜ មិនអានបញ្ជីពេញ', async () => { const { id } = await waiting(); await resumePendingScanOperations(); expect([state(id), bench.count(H), bench.count(T)]).toEqual([DONE, 0, 0]); });

    it('ការអានជួរបរាជ័យម្តង (ផ្លាស់កន្លែងកណ្តាល) ➜ អានម្តងទៀត', async () => {
        const { id } = await waiting(); bench.hooks.read = (path, turn) => path === H + '/' + ROW && turn === 1 ? { value: null } : undefined; await resumePendingScanOperations();
        expect(state(id)).toEqual(DONE);
    });

    it('ម្ចាស់ចេញ ៖ ការស្តារមុនសន្និដ្ឋានថាជាប់ តែឥឡូវជួរមកវិញ ➜ មិនប្រើសន្និដ្ឋានចាស់មកលុប', async () => {
        const { id, row } = await waiting(); bench.memory.put(H + '/' + ROW, null); await resumePendingScanOperations(); expect(phase(id)).toBe('collected-pending');
        bench.memory.put(H + '/' + ROW, row); bench.hooks.update = () => 'ignored'; bench.hooks.tx = path => path.startsWith(COLLECTED) ? 'ignored' : undefined;
        expect(await resolveRetainedScanEvidence()).toEqual({ status: 'done', finished: 0, dropped: 0, kept: 1 });
        bench.hooks.update = bench.hooks.tx = undefined; await resumePendingScanOperations(); expect(state(id)).toEqual(DONE);
    });

    it('ម្ចាស់ចេញ ៖ បណ្តាញដាច់ម្តងនៅជំហានណាក៏ដោយ ➜ មិនលុបភស្តុតាង · អានជួរដាច់ម្តង ➜ បញ្ចប់ក្នុងលើកតែមួយ', async () => {
        const run = async (bad: number) => { closeBench(); bench = createBench(); const { id } = await waiting(); let step = 0; const drop = () => ++step === bad;
            bench.hooks.read = () => { if (drop()) throw new TypeError('Failed to fetch'); }; bench.hooks.update = () => drop() ? 'lost' : undefined; bench.hooks.tx = () => drop() ? 'lost' : undefined; return { id, result: await resolveRetainedScanEvidence(), steps: step }; };
        const clean = await run(0); expect([clean.result, state(clean.id)]).toEqual([{ status: 'done', finished: 1, dropped: 0, kept: 0 }, DONE]);
        for (let bad = 1; bad <= clean.steps; bad++) { const cut = await run(bad); expect([bad, cut.result.dropped]).toEqual([bad, 0]); bench.hooks.read = bench.hooks.update = bench.hooks.tx = undefined; await resumePendingScanOperations(); expect([bad, state(cut.id)]).toEqual([bad, DONE]); }
        for (const bad of [1, 2, 3, 4]) expect([bad, (await run(bad)).result.finished]).toEqual([bad, 1]);
    });

    it('ម្ចាស់ចេញ ៖ កញ្ចប់រកមិនឃើញ ➜ លុបភស្តុតាង · អានដាច់ ➜ ទុក', async () => {
        const lost = await waiting(); bench.memory.put(H + '/' + ROW, null);
        expect([await resolveRetainedScanEvidence(), phase(lost.id)]).toEqual([{ status: 'done', finished: 0, dropped: 1, kept: 0 }, undefined]);
        closeBench(); bench = createBench();
        const down = await waiting(); bench.hooks.read = path => { if (path.startsWith(H)) throw new Error('offline'); };
        expect([await resolveRetainedScanEvidence(), phase(down.id)]).toEqual([{ status: 'done', finished: 0, dropped: 0, kept: 1 }, 'collected-pending']);
    });
});

describe('អ្វីប្តូរនៅចន្លោះ ➜ មិនបិទភស្តុតាង', () => {
    const between = (change: () => void) => { let done = false; bench.hooks.read = path => { if (path === PICKUP + '/' + DAY && pickup()[0] === 1 && !done) { done = true; change(); } }; };
    it.each([
        ['កែតម្លៃ', () => barcode({ cod: 9 })], ['ផ្លាស់ទៅធុងសំរាម', () => toTrash()], ['ផ្លាស់ទៅធុងសំរាម (id ដដែល)', () => { const row = bench.memory.get(H + '/' + ROW); bench.memory.put(H + '/' + ROW, null); bench.memory.put(T + '/' + ROW, { ...row, trashReason: 'pickup', trashGeneration: 1 }); }], ['ជួរបាត់', () => bench.memory.put(H + '/' + ROW, null)], ['Locker ប្តូរ', () => barcode({ locker: 'Z' })]
    ])('%s ➜ ទុក ហើយលើកក្រោយផ្ទៀងឡើងវិញ', async (_name, change) => {
        const { id } = await committed(); between(change); await resumePendingScanOperations();
        expect(phase(id)).toBe('collected-pending');
    });

    it.each([['ztoSignedAt', { ztoSignedAt: 5 }], ['ztoSignedExact', { ztoSignedExact: true }]])('សញ្ញា ZTO (%s) ចូលនៅចន្លោះ ➜ មិនរារាំង', async (_name, change) => {
        const { id } = await committed(); between(() => barcode(change)); await resumePendingScanOperations(); expect(state(id)).toEqual(DONE);
    });

    it('ធុងសំរាមប្តូរវាលណាមួយនៅចន្លោះ ➜ ទុក', async () => {
        const { id } = await committed(); vi.setSystemTime(BIRTH + 501 + SCAN_IMPORT_CACHE_TTL_MS); toTrash(); between(() => bench.memory.put(T + '/bin1/note', 'x')); await resumePendingScanOperations();
        expect(phase(id)).toBe('collected-pending');
    });
});

describe('ការបញ្ចូលផ្ទាល់ (App នៅបើក)', () => {
    const live = async () => { const handle = bench.start({ proof: proofOf(), epoch: 0 }); expect(await claimScanOperation(handle, CODE)).toBe('claimed'); expect(await saveScanOperation(handle, PHONE, 'A', SIGNED)).toBe(true);
        const row = Object.values(bench.memory.get(H))[0] as any; return { handle, row, id: handle.record.id, report: { collectedSaved: true, pickupSaved: true, itemId: row.id, scanDate: DAY, barcode: row.barcodes[0] } }; };

    it('រក្សាទុករួច ➜ រង់ចាំរបាយការណ៍ · mirror មាន ➜ បញ្ចប់ម្តង', async () => {
        const { handle, id, report } = await live();
        expect([phase(id), scanImportCollectedOwned(handle), pickup()]).toEqual(['collected-pending', true, [0, null]]);
        expect(await finishScanImportCollected(handle, report)).toBe(false);
        expect([bench.memory.get(LEAF), phase(id)]).toEqual([null, 'collected-pending']);
        bench.memory.put(LEAF, { c: 5.5, d: 1.25 });
        expect([await finishScanImportCollected(handle, report), state(id), scanImportCollectedOwned(handle)]).toEqual([true, DONE, false]);
        expect(await finishScanImportCollected(handle, report)).toBe(false);
    });

    it('កំពុងរង់ចាំ ➜ ការស្តារមិនប៉ះ ហើយ handle មិនត្រូវលែង', async () => {
        const { id } = await live(); const before = bench.reads.length; await resumePendingScanOperations();
        expect([phase(id), bench.reads.length - before]).toEqual(['collected-pending', 0]);
    });

    const bad: [string, (report: any) => any][] = [
        ['mirror មិនទាន់រក្សាទុក', report => ({ ...report, collectedSaved: false })], ['«យករួច» មិនទាន់រក្សាទុក', report => ({ ...report, pickupSaved: false })], ['ជួរផ្សេង', report => ({ ...report, itemId: 'row_x' })],
        ['ថ្ងៃផ្សេង', report => ({ ...report, scanDate: '2026-12-23' })], ['COD ផ្សេង', report => ({ ...report, barcode: { ...report.barcode, cod: 9 } })], ['DOD ផ្សេង', report => ({ ...report, barcode: { ...report.barcode, dod: 9 } })],
        ['កញ្ចប់បើក', report => ({ ...report, barcode: { ...report.barcode, isClosed: false } })], ['គ្មានកញ្ចប់', report => ({ ...report, barcode: undefined })], ['គ្មានរបាយការណ៍', () => undefined]
    ];
    it.each(bad)('របាយការណ៍ ៖ %s ➜ មិនបញ្ចប់ មិនអាន', async (_name, change) => {
        const { handle, id, report } = await live(); bench.memory.put(LEAF, { c: 5.5, d: 1.25 }); const before = bench.reads.length;
        expect([await finishScanImportCollected(handle, change(report)), phase(id), bench.reads.length - before]).toEqual([false, 'collected-pending', 0]);
        expect(await finishScanImportCollected(handle, report)).toBe(true);
    });

    it('ចូលគណនីវិញ ➜ មិនបញ្ចប់', async () => {
        const { handle, id, report } = await live(); bench.memory.put(LEAF, { c: 5.5, d: 1.25 }); firebaseState.authGeneration++; const before = bench.reads.length;
        expect([await finishScanImportCollected(handle, report), phase(id), bench.reads.length - before]).toEqual([false, 'collected-pending', 0]);
    });

    const journal = (id: string, suffix: string) => Object.keys(localStorage).find(key => key.includes(id) && key.endsWith(':' + suffix))!;
    it.each([
        ['បាត់', (id: string) => Object.keys(localStorage).filter(key => key.includes(id)).forEach(key => localStorage.removeItem(key))],
        ['ខូច', (id: string) => localStorage.setItem(journal(id, 'prepared'), '{}')], ['បាត់ជំហានចុងក្រោយ', (id: string) => localStorage.removeItem(journal(id, 'collected-pending'))],
        ['ភស្តុតាង ZTO ផ្សេង', (id: string) => { const key = journal(id, 'prepared'), row = JSON.parse(localStorage.getItem(key)!); localStorage.setItem(key, JSON.stringify({ ...row, importProof: { ...row.importProof, signedAt: SIGNED + 1 } })); }],
        ['epoch ផ្សេង', (id: string) => { const key = journal(id, 'prepared'), row = JSON.parse(localStorage.getItem(key)!); localStorage.setItem(key, JSON.stringify({ ...row, pickupEpoch: 1 })); }]
    ])('ភស្តុតាងក្នុងម៉ាស៊ីន ៖ %s ➜ មិនបញ្ចប់ មិនអាន', async (_name, change) => {
        const { handle, id, report } = await live(); bench.memory.put(LEAF, { c: 5.5, d: 1.25 }); change(id); const before = bench.reads.length;
        expect([await finishScanImportCollected(handle, report), bench.reads.length - before, pickup()]).toEqual([false, 0, [0, null]]);
    });

    it.each([
        ['បាត់', (id: string) => Object.keys(localStorage).filter(key => key.includes(id)).forEach(key => localStorage.removeItem(key))], ['ខូច', (id: string) => localStorage.setItem(journal(id, 'prepared'), '{}')],
        ['ភស្តុតាង ZTO ផ្សេង', (id: string) => { const key = journal(id, 'prepared'), row = JSON.parse(localStorage.getItem(key)!); localStorage.setItem(key, JSON.stringify({ ...row, importProof: { ...row.importProof, signedAt: SIGNED + 1 } })); }]
    ])('បង្កាន់ដៃ committed តែភស្តុតាងក្នុងម៉ាស៊ីន %s ➜ HOLD មិនអានជួរ', async (_name, change) => {
        const handle = bench.start({ proof: proofOf(), epoch: 0 }), { wanted } = await bench.staged(handle, SIGNED); bench.memory.put(OPS + '/' + wanted.id, { ...wanted, phase: 'committed' });
        change(wanted.id);
        expect([await cancelScanOperation(handle), verdicts(), bench.count(H), bench.writes]).toEqual([false, [], 0, []]);
    });

    it('handle ដែលមិនមែនអ្នករក្សាទុក ➜ បញ្ចប់តាមការស្តារ មិនរង់ចាំរបាយការណ៍', async () => {
        const handle = bench.start({ proof: proofOf(), epoch: 0 }), { wanted, row } = await bench.staged(handle, SIGNED); delete row.scanPending; bench.memory.put(H + '/' + ROW, row);
        bench.memory.put(OPS + '/' + wanted.id, { ...wanted, phase: 'committed' });
        expect([await cancelScanOperation(handle), scanImportCollectedOwned(handle), state(wanted.id)]).toEqual([true, false, DONE]);
    });

    it('handle ដែលលែងហើយ រក្សាទុកចប់ ➜ មិនរង់ចាំ ៖ បញ្ចប់ mirror និង «យករួច» ខ្លួនឯង', async () => {
        const handle = bench.start({ proof: proofOf(), epoch: 0 }); expect(await claimScanOperation(handle, CODE)).toBe('claimed'); releasePendingScan(handle);
        expect([await saveScanOperation(handle, PHONE, 'A', SIGNED), scanImportCollectedOwned(handle), state(handle.record.id)]).toEqual([true, false, DONE]);
    });

    it('រក្សាទុក «មិនដឹង» រួចផ្ទៀងថា committed ➜ បញ្ចប់ខ្លួនឯង មិនរង់ចាំរបាយការណ៍ដែលមិនមក', async () => {
        const handle = bench.start({ proof: proofOf(), epoch: 0 }); expect(await claimScanOperation(handle, CODE)).toBe('claimed'); const path = OPS + '/' + handle.record.id;
        bench.hooks.read = read => { if (read === path && bench.memory.get(path)?.phase === 'committed') throw new Error('offline'); }; expect(await saveScanOperation(handle, PHONE, 'A', SIGNED)).toBe('unknown');
        bench.hooks.read = undefined; expect([await cancelScanOperation(handle), scanImportCollectedOwned(handle), state(handle.record.id)]).toEqual([true, false, DONE]);
    });

    it('កន្លែងរក្សាទុកបិទភស្តុតាងមិនបាន ➜ នៅរង់ចាំ ហើយលើកក្រោយបញ្ចប់', async () => {
        const { handle, id, report } = await live(); bench.memory.put(LEAF, { c: 5.5, d: 1.25 }); const full = vi.spyOn(appLocalStore!, 'setItem').mockImplementation(() => { throw new Error('full'); });
        expect([await finishScanImportCollected(handle, report), scanImportCollectedOwned(handle)]).toEqual([false, true]); full.mockRestore();
        expect([await finishScanImportCollected(handle, report), phase(id)]).toEqual([true, undefined]);
    });

    it('សោ Barcode ត្រូវជារបស់ការបញ្ចូលនេះ', async () => {
        const { handle, id, report } = await live(); bench.memory.put(LEAF, { c: 5.5, d: 1.25 }); const mine = bench.memory.get(R + '/' + CODE); expect(mine).toEqual(scanRegistryOwner(bench.memory.get(OPS + '/' + id)));
        bench.memory.put(R + '/' + CODE, { ...mine, intent: OTHER }); expect([await finishScanImportCollected(handle, report), phase(id)]).toEqual([false, 'collected-pending']);
        bench.memory.put(R + '/' + CODE, mine); expect(await finishScanImportCollected(handle, report)).toBe(true);
    });

    it('នាឡិកា reset ➜ ការបញ្ចប់ផ្ទាល់មិនបង្កើត mirror', async () => {
        const { handle, report } = await live(); resetServerClock(); expect([await finishScanImportCollected(handle, report), bench.memory.get(LEAF)]).toEqual([false, null]);
    });
});
