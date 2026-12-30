import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { journaled, realWrites, unprovenWriteOwner, type RealWrite } from './helpers/unproven-writes';
import { BIRTH } from './helpers/scan-operation-bench';
import { ledgerEventToken } from '../../../../ZoeW/src/domain/ledger';
import { plainSource } from './helpers/plain-source';

/**
 * A965 ៖ ជួរ journal ដែលគ្មានភស្តុតាងថាបានចុះ ឬមិនបានចុះ ធ្លាប់ចាក់សោទូរស័ព្ទទាំងមូល (គ្មានអ្វីរក្សាទុកបាន រហូតមាន PIN)។
 * វាត្រូវចាក់សោ **តែពេលគ្មាននរណាផ្សេងអាចសម្រេចលុយបាន**។ `unprovenWriteOwner()` ប្រាប់ថានរណាសម្រេច ៖
 * journal របស់មុខងារនោះផ្ទាល់ · ដំណាក់លើ Server · ជុំសម្អាតបន្ទាប់ · '' = គ្មាននរណា ➜ រក្សាការចាក់សោ។
 * តេស្តនេះរត់មុខងារសរសេរ **ពិតៗទាំងអស់** តាម transport ពិតទាំងពីរ ហើយមើលជួរ journal ពិតដែលវាទុក។
 */
const OWNERS: Record<string, string> = {
    collected: 'collected', collectedDays: 'collected', rate: 'rate', sweep: 'sweep', evidence: 'evidence', rowClaims: 'evidence',
    binRow: 'cleanup', cleanupMonth: 'cleanup', cleanupDay: 'cleanup',
    purge: 'purge', purgeLarge: 'purge', scanAdmit: 'scan', scanCancel: 'scan', scanFinal: 'scan', price: 'price', restore: 'restore', restoreDrop: 'restore', clear: 'clear',
    historyRow: '', statsAdjust: '', statsBoth: ''
};
let writes: Record<string, RealWrite>;
beforeAll(async () => { writes = await realWrites(); });
beforeEach(() => { vi.stubGlobal('crypto', webcrypto); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(BIRTH + 1000); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

it('ជាន់អប្បបរមា ៖ មុខងារសរសេរពិតគ្រប់ប្រភេទបានរត់', () => {
    expect(Object.keys(writes).sort()).toEqual(Object.keys(OWNERS).sort());
});

describe.each(['firebase', 'supabase'] as const)('%s ៖ ជួរ journal ពិត ➜ អ្នកសម្រេច', (backend) => {
    it.each(Object.entries(OWNERS))('%s ➜ «%s»', async (name, owner) => {
        const rows = await journaled(backend, writes[name]);
        expect(rows).toHaveLength(1);
        expect(unprovenWriteOwner(rows[0].ops, rows[0].intent)).toBe(owner);
    });

    it.each(Object.keys(OWNERS).filter(name => OWNERS[name]))('%s ៖ ផ្លូវលើសមួយ · ផ្លូវស្ទួន · ផ្លូវដែលបិទបាំង «/» · ប្រភេទ op ចម្លែក ➜ គ្មានអ្នកសម្រេច', async (name) => {
        const [{ ops, intent }] = await journaled(backend, writes[name]);
        const change = (edit: (rows: any[]) => unknown) => { const rows = JSON.parse(JSON.stringify(ops)); edit(rows); return unprovenWriteOwner(rows, intent); };
        expect(change(rows => rows.push({ k: 'set', p: ['zoew_settings', 'app_pin'], v: 1 }))).toBe('');
        if (name !== 'restoreDrop') expect(change(rows => rows.push({ k: 'inc', p: ['zoew_daily_revenue_cod_dod', '2026-12-24', 'codDollar'], d: 5 }))).toBe('');
        expect(change(rows => rows.push({ k: 'set', p: ['zoew_daily_revenue_cod_dod', '2026-12-24', 'codDollar'], v: 5 }))).toBe('');
        expect(change(rows => rows.push(rows[0]))).toBe('');
        const swap = (index: number, row: any) => unprovenWriteOwner(ops.map((kept: any, at: number) => at === index ? row : kept), intent);
        for (let index = 0; index < ops.length; index++) {
            const row = ops[index];
            if (row.p.length > 1) expect(swap(index, { ...row, p: [row.p.join('/')] }), 'ផ្លូវបិទបាំង ' + index).toBe('');
            expect(swap(index, { ...row, p: ['zoew_unknown_root', ...row.p.slice(1)] }), 'root ផ្សេង ' + index).toBe('');
            expect(swap(index, { ...row, k: 'merge' }), 'ប្រភេទ op ' + index).toBe('');
        }
    });
});

const HIST = 'zoew_scan_history_cod_dod', BIN = 'zoew_recently_deleted_cod_dod', DAYS = 'zoew_daily_revenue_cod_dod', EATEN = 'zoew_trash_consumptions', DONE = 'zoew_restore_finalizations', DAY = '2026-12-24';
const op = (rows: any[], ...parts: string[]) => { const found = rows.find(row => row.p.join('/') === parts.join('/')); if (!found) throw new Error('គ្មានផ្លូវ ' + parts.join('/')); return found; };
const drop = (rows: any[], test: (row: any) => boolean) => { const kept = rows.filter(row => !test(row)); rows.splice(0, rows.length, ...kept); };
const set = (parts: string[], v: any) => (rows: any[]) => rows.push({ k: 'set', p: parts, v });
const inc = (parts: string[], d: number) => (rows: any[]) => rows.push({ k: 'inc', p: parts, d });
/** ខុសតែមួយចំណុចពីការសរសេរពិត ➜ គ្មាននរណាសម្រេចវាទេ ➜ រក្សាការចាក់សោ */
const NEAR: [string, string, (rows: any[]) => unknown][] = [
    ['collectedDays', 'ថ្ងៃទាំងមូលមានតម្លៃ', rows => { rows[0].v = { C1: { c: 1, d: 0 } }; }],
    ['collected', 'ជម្រៅលើស', rows => rows[0].p.push('c')],
    ['evidence', 'មិនមែនការលុប', rows => { rows[0].v = { phase: 'committed' }; }],
    ['evidence', 'លុបតែ field មួយ', rows => rows[0].p.push('phase')],
    ['sweep', 'field ផ្សេង', rows => { rows[0].p[2] = 'note'; }],
    ['sweep', 'តម្លៃមិនមែនលេខ', rows => { rows[0].v = 'now'; }],
    ['sweep', 'ការកំណត់ផ្សេង', rows => { rows[0].p[1] = 'zto_trash_mode'; }],
    ['rate', 'តម្លៃមិនមែនលេខ', rows => { rows[0].v = '4200'; }],
    ['binRow', 'ជួរឈ្មោះផ្សេង', rows => { rows[0].v.id = 'other'; }],
    ['clear', 'គ្មាន token', rows => { delete op(rows, 'zoew_clear_history_finalizations', 'row_c').v.token; }],
    ['price', 'ជួរផ្សេង', set([HIST, 'other', 'cod'], 5)],
    ['price', 'field ផ្សេងនៃជួរ', set([HIST, 'row_p', 'count'], 5)],
    ['price', 'field ផ្សេងនៃ barcode', set([HIST, 'row_p', 'barcodes', '0', 'createdAt'], 5)],
    ['price', 'field ផ្សេងនៃសញ្ញា', set([HIST, 'row_p', 'pricePending', 'token'], 'x')],
    ['price', 'ចំនួនកញ្ចប់ប្រចាំថ្ងៃ', inc([DAYS, DAY, 'totalCount'], 1)],
    ['price', 'ដំណាក់មិនមែន history', rows => { op(rows, HIST, 'row_p', 'pricePending', 'phase').v = 'admitted'; }],
    ['price', 'តម្លៃជួរមិនមែនលេខ', rows => { op(rows, HIST, 'row_p', 'cod').v = '20'; }],
    ['price', 'តម្លៃ barcode មិនមែនលេខ', rows => { op(rows, HIST, 'row_p', 'barcodes', '0', 'cod').v = null; }],
    ['restore', 'ការប្រើជួរធុងមិនពេញលេញ', rows => { delete op(rows, EATEN, 'row_r').v.rowBirth; }],
    ['restore', 'ការប្រើជួរធុងជាការលុប', rows => {
        const eaten = op(rows, EATEN, 'row_r').v, done = op(rows, DONE, 'row_r').v;
        eaten.kind = 'purge'; delete eaten.token; delete eaten.targetId; delete done.token; delete done.targetId;
        drop(rows, row => row.p[0] === HIST);
    }],
    ['restore', 'token បញ្ចប់ផ្សេង', rows => { op(rows, DONE, 'row_r').v.token = 'x'; }],
    ['restore', 'គោលដៅបញ្ចប់ផ្សេង', rows => { op(rows, DONE, 'row_r').v.targetId = 'x'; }],
    ['restore', 'ជួរធុងនៅដដែល', rows => drop(rows, row => row.p[0] === BIN)],
    ['restore', 'ជួរធុងផ្សេង', set([BIN, 'other'], null)],
    ['restore', 'root ផ្សេងដែលមាន id ដដែល', set(['zoew_clear_history_finalizations', 'row_r'], null)],
    ['restore', 'ជួរប្រវត្តិផ្សេង', set([HIST, 'other', 'restoreClaimId'], null)],
    ['restoreDrop', 'សរសេរជួរប្រវត្តិទាំងមូល', rows => { op(rows, HIST, 'row_e_t').v = { id: 'row_e_t' }; }],
    ['restore', 'សញ្ញាស្តារនៅមានតម្លៃ', rows => { op(rows, HIST, 'row_r_t', 'restoreClaimId').v = 'x'; }],
    ['restore', 'field ផ្សេងនៃជួរ', set([HIST, 'row_r_t', 'phone'], '012')],
    ['restore', 'បង្កាន់ដៃនៃជួរផ្សេង', set([DAYS, DAY, 'ded', 'other'], { at: 1, cod: 5, dod: 1, count: 1, back: true })],
    ['restore', 'បង្កាន់ដៃមិនទាន់សងវិញ', rows => { op(rows, DAYS, DAY, 'ded', 'row_r').v.back = false; }],
    ['restore', 'ចំណូល field ផ្សេង', inc([DAYS, DAY, 'closedCount'], 1)],
    ['restore', 'ចំណូលជម្រៅលើស', inc([DAYS, DAY, 'codDollar', 'x'], 1)]
];
it.each(NEAR)('%s ៖ %s ➜ គ្មានអ្នកសម្រេច', async (name, _what, edit) => {
    for (const backend of ['firebase', 'supabase'] as const) {
        const [{ ops, intent }] = await journaled(backend, writes[name]);
        const rows = JSON.parse(JSON.stringify(ops));
        expect(unprovenWriteOwner(rows, intent), backend).toBe(OWNERS[name]);
        edit(rows);
        expect(unprovenWriteOwner(rows, intent), backend).toBe('');
    }
});

it('ការលុបចេញពីធុងសំរាម ៖ ក្រុមធំជាង 500 ផ្លូវ និងទម្រង់ចាស់គ្មានការប្រើជួរធុង ➜ ជុំសម្អាតបន្ទាប់សម្រេចដូចគ្នា', async () => {
    const [{ ops }] = await journaled('firebase', writes.purgeLarge);
    expect(ops.length).toBeGreaterThan(500);
    expect(unprovenWriteOwner(ops)).toBe('purge');
    const old = (await journaled('firebase', writes.purge))[0].ops.filter((row: any) => row.p[0] === 'zoew_barcode_registry' || row.p[0] === 'zoew_registry_releases');
    for (const row of old) if (row.v) { row.v.v = 1; delete row.v.generation; }
    expect(unprovenWriteOwner([{ k: 'set', p: [BIN, 'row_g'], v: null }, ...old])).toBe('purge');
});

it.each(['cleanupMonth', 'cleanupDay'])('ការដាក់លុយវិញដែលកំណែ ≤ 2.50.329 ទុកកណ្តាលទី (%s) ➜ journal សម្អាតសម្រេច មិនចាក់សោទូរស័ព្ទ', async (name) => {
    const [{ ops, intent }] = await journaled('firebase', writes[name]);
    const token = ledgerEventToken(intent.trashId, intent.at, 'u'), rows = JSON.parse(JSON.stringify(ops));
    (intent.bucket === 'daily' ? rows[0].v : rows[0].v[intent.key]).op = token;
    expect(unprovenWriteOwner(rows, { ...intent, mode: 'undo', token })).toBe('cleanup');
    expect(unprovenWriteOwner(rows, { ...intent, mode: 'undo', token: ledgerEventToken('other', intent.at, 'u') })).toBe('');
});

it('ប្រតិបត្តិការ ledger ៖ មានអ្នកសម្រេចតែពេលឈ្មោះព្រឹត្តិការណ៍ ធុង និង token ត្រូវគ្នាទាំងអស់', async () => {
    for (const name of ['cleanupMonth', 'cleanupDay']) {
        const [{ ops, intent }] = await journaled('firebase', writes[name]);
        const token = (value: any) => { const next = JSON.parse(JSON.stringify(ops)); const record = intent.bucket === 'daily' ? next[0].v : next[0].v[intent.key]; record.op = value; return next; };
        expect(unprovenWriteOwner(ops, intent), name).toBe('cleanup');
        expect(unprovenWriteOwner(ops), name + ' គ្មាន intent').toBe('');
        for (const change of [{ trashId: 'other' }, { at: intent.at + 1 }, { kind: 'revenue-delta' }, { token: ledgerEventToken(intent.trashId, intent.at, 'u') }, { token: 'op_kd00000000000000' }, { bucket: intent.bucket === 'daily' ? 'monthly' : 'daily' }, { bucket: 'yearly' }])
            expect(unprovenWriteOwner(ops, { ...intent, ...change }), name + ' ' + JSON.stringify(change)).toBe('');
        expect(unprovenWriteOwner(token('op_kd00000000000000'), intent), name + ' token ក្នុងកំណត់ត្រា').toBe('');
        expect(unprovenWriteOwner([...ops, ...ops], intent), name + ' op ២').toBe('');
    }
});

it.each([[null], [undefined], [''], [NaN], [{}], [[]], [[null]], [[{}]], [[{ k: 'set' }]], [[{ k: 'set', p: [], v: 1 }]], [[{ k: 'set', p: ['a', 1], v: 1 }]], [[{ k: 'set', p: 'zoew_settings/exchange_rate', v: 4000 }]],
    [[{ k: 'set', p: ['zoew_settings', 'exchange_rate'], v: null }]], [[{ k: 'set', p: ['zoew_settings', 'exchange_rate'], v: NaN }]], [[{ k: 'inc', p: ['zoew_settings', 'exchange_rate'], d: 5 }]]])('តម្លៃចម្លែក %j ➜ គ្មានអ្នកសម្រេច និងមិន throw', (ops) => {
    expect(unprovenWriteOwner(ops)).toBe('');
    expect(unprovenWriteOwner(ops, {})).toBe('');
    expect(unprovenWriteOwner(ops, 'x')).toBe('');
});

const SRC = path.join(__dirname, '../../../../ZoeW', 'src');
/** កន្លែងសរសេរគ្រប់កន្លែងដែលមិនមែន transaction ➜ ឈ្មោះគំរូពិតខាងលើ (`transport` = ផ្លូវដឹកជញ្ជូនផ្ទាល់ · `legacy` = គ្មានអ្នកសម្រេច ➜ ចាក់សោដដែល) */
const SITES: Record<string, string[]> = {
    'domain/collected.ts#commitCollectedMarks': ['collected'], 'domain/collected.ts#runAutomaticCollectedCleanup': ['collectedDays'],
    'domain/registry.ts#releaseRegistryKeys': ['legacy'],
    'features/clear-history.ts#finalizeClaimedHistoryClear': ['clear'], 'features/exchange-rate.ts#saveExchangeRate': ['rate'],
    'features/restore.ts#finalizeClaimedRestore': ['restore', 'restoreDrop'],
    'services/evidence-retention.ts#retireEvidence': ['evidence'],
    'services/history-write.ts#saveSingleHistoryItemToFirebase': ['historyRow'], 'services/manual-adjust.ts#commitManualAdjustment': ['statsBoth'],
    'services/native-write-recovery.ts#createNativeWriteRecovery': ['transport'],
    'services/price-operation.ts#commitPriceOperation': ['price'], 'services/registry-purge.ts#purgeTrashWithRegistry': ['purge', 'purgeLarge'],
    'services/scan-operation.ts#admittedOperation': ['scanAdmit'], 'services/scan-operation.ts#cancelScanOperation': ['scanCancel'],
    'services/scan-operation.ts#finalizeScanOperation': ['scanFinal'], 'services/scan-row-claim.ts#sweepScanRowClaims': ['rowClaims'],
    'services/zto-shop-sweep.ts#markZtoShopSweep': ['sweep']
};

it('កន្លែងសរសេរគ្រប់កន្លែងក្នុង src/ ត្រូវមានគំរូពិត និងអ្នកសម្រេចដែលបានកំណត់ (ដេរីវេទាំងពីរទិស)', () => {
    const found = new Set<string>();
    const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) { walk(full); continue; }
            if (!/\.tsx?$/.test(entry.name) || /supabase-/.test(entry.name)) continue;
            const raw = fs.readFileSync(full, 'utf8');
            if (!/\.(?:update|set)\b/.test(raw)) continue;
            const text = plainSource(raw, full);
            for (const match of text.matchAll(/(?:\b(?:fb|sdk|api)|[a-z](?:Fb|Sdk|Api))\.(?:update|set)\(/g)) {
                const names = [...text.slice(0, match.index).matchAll(/(?:^|\n)(?:export\s+)?(?:async\s+)?function\s+([A-Za-z0-9_]+)\s*\(/g)];
                found.add(path.relative(SRC, full).replace(/\\/g, '/') + '#' + (names.length ? names[names.length - 1][1] : '?'));
            }
        }
    };
    walk(SRC);
    expect([...found].sort()).toEqual(Object.keys(SITES).sort());
    const samples = Object.values(SITES).flat().filter(name => name !== 'transport' && name !== 'legacy');
    expect(samples.every(name => name in OWNERS)).toBe(true);
    expect(Object.keys(OWNERS).filter(name => !samples.includes(name)).sort()).toEqual(['binRow', 'cleanupDay', 'cleanupMonth', 'statsAdjust']);
});
