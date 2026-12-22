import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileRules } from '../../../../supabase/scripts/rtdb-rules.mjs';
import { currentScanSource, moneyEditBlockText, sheetLookupConnected, ztoLookupConnected, SHEET_ONLY_EDIT_TEXT, UNKNOWN_SOURCE_LOCK_TEXT,
    ZTO_BARCODE_LOCK_TEXT, ZTO_MONEY_LOCK_TEXT } from '../../../../ZoeW/src/features/data-source';
import { sheetListMissingCodes, sheetListPickNewest } from '../../../../ZoeW/src/features/sheet-list-pull';

const repo = path.resolve(__dirname, '../../../..');
const rulesFile = JSON.parse(readFileSync(path.join(repo, 'firebase-database.rules.json'), 'utf8'));
const migrations = path.join(repo, 'supabase/migrations');
const H = 'zoew_scan_history_cod_dod', T = 'zoew_recently_deleted_cod_dod';
const SHEET = { enabled: true, url: 'https://script.google.com/macros/s/X/exec?barcode={barcode}' };
const ZTO_COOKIE = { enabled: true, url: 'https://zoew.netlify.app/.netlify/functions/zto-order-detail?barcode={barcode}' };
const ZTO_PALM = { enabled: true, url: 'https://zoew.netlify.app/.netlify/functions/zto-order-detail?barcode={barcode}&palm=1' };
const OTHER_API = { enabled: true, url: 'https://api.example.com/lookup?barcode={barcode}' };

function snapshot(tree: any, parts: string[]): any {
    const value = parts.reduce((node, key) => node?.[key], tree) ?? null;
    const child = (key: string) => snapshot(tree, [...parts, ...key.split('/').filter(Boolean)]);
    return { val: () => value, exists: () => value !== null, isString: () => typeof value === 'string',
        isNumber: () => typeof value === 'number' && Number.isFinite(value), isBoolean: () => typeof value === 'boolean',
        hasChildren: (keys?: string[]) => value !== null && typeof value === 'object'
            && (keys ? keys.every(key => value[key] != null) : Object.keys(value).length > 0),
        hasChild: (key: string) => child(key).exists(), child, parent: () => snapshot(tree, parts.slice(0, -1)) };
}

function validate(root: string, next: any, previous: any = null) {
    const location = [root, 'item-A', 'barcodes', '0'];
    const tree = { [root]: { 'item-A': { barcodes: { 0: next } } } };
    const oldTree = { [root]: { 'item-A': { barcodes: { 0: previous } } } };
    function walk(rule: any, parts: string[]): boolean {
        const data = snapshot(tree, parts);
        if (!data.exists()) return true;
        const expression = rule['.validate'];
        if (expression !== undefined) {
            const accepted = typeof expression === 'boolean' ? expression
                : new Function('newData', 'data', 'root', 'auth', 'now', 'return (' + expression + ');')(
                    data, snapshot(oldTree, parts), snapshot(oldTree, []), { uid: 'actor-A' }, 1700000002000);
            if (!accepted) return false;
        }
        const value = data.val();
        return typeof value !== 'object' || Object.keys(value).every(key => {
            const child = rule[key] || rule.$other;
            return !child || walk(child, [...parts, key]);
        });
    }
    return walk(rulesFile.rules[root].$itemId.barcodes.$idx, location);
}

const bc = (over: any = {}) => ({ code: 'PARCEL-A', createdAt: 1700000000000, isClosed: false, cod: 12.5, dod: 1, ...over });

describe('Firebase rules ៖ ចាក់សោលុយកញ្ចប់ ZTO', () => {
    it('កញ្ចប់ ZTO ៖ ប្តូរ COD ឬ DOD ត្រូវបដិសេធ · ការកែផ្សេង (Locker) និងលុយដដែលឆ្លងកាត់', () => {
        const old = bc({ src: 'zto' });
        expect(validate(H, { ...old, cod: 13 }, old)).toBe(false);
        expect(validate(H, { ...old, dod: 0 }, old)).toBe(false);
        expect(validate(H, { ...old, locker: 'B-2' }, old)).toBe(true);
        expect(validate(H, { ...old }, old)).toBe(true);
    });
    it('កញ្ចប់ Sheet ៖ កែ COD · DOD បាន', () => {
        const old = bc({ src: 'sheet' });
        expect(validate(H, { ...old, cod: 20, dod: 2 }, old)).toBe(true);
    });
    it('ប្រភពមិនអាចប្តូរ ឬលុបចោលបានទេ', () => {
        expect(validate(H, bc({ src: 'sheet' }), bc({ src: 'zto' }))).toBe(false);
        expect(validate(H, bc({ src: 'zto' }), bc({ src: 'sheet' }))).toBe(false);
        expect(validate(H, bc(), bc({ src: 'zto' }))).toBe(false);
        expect(validate(H, bc({ src: 'sheet' }), bc())).toBe(false);
    });
    it('កញ្ចប់ចាស់គ្មានប្រភព ៖ COD · DOD ជាប់សោ (ការពារទិន្នន័យ ZTO ចាស់)', () => {
        expect(validate(H, bc({ cod: 1 }), bc())).toBe(false);
        expect(validate(H, bc({ locker: 'C-1' }), bc())).toBe(true);
    });
    it('កញ្ចប់ថ្មី ឬកូដផ្សេងក្នុងរន្ធដដែល មិនប៉ះសោ', () => {
        expect(validate(H, bc({ src: 'zto' }))).toBe(true);
        expect(validate(H, bc({ src: 'sheet' }))).toBe(true);
        expect(validate(H, bc({ code: 'PARCEL-B', cod: 1, src: 'sheet' }), bc({ src: 'zto' }))).toBe(true);
    });
    it.each([H, T])('%s ៖ src ទទួលតែ zto ឬ sheet', (root) => {
        expect(validate(root, bc({ src: 'zto' }))).toBe(true);
        expect(validate(root, bc({ src: 'sheet' }))).toBe(true);
        for (const bad of ['ZTO', '', 'manual', 1, true]) expect(validate(root, bc({ src: bad }))).toBe(false);
    });
});

describe('Supabase ៖ migration ចាក់សោ', () => {
    const files = readdirSync(migrations).filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f)).sort();
    const lockFile = files.find((f) => f.endsWith('_zoe_barcode_source_lock.sql'))!;
    const sql = readFileSync(path.join(migrations, lockFile), 'utf8');
    it('trigger ការពារ COD · DOD · src តាមកូដ (មិនមែនតាមរន្ធ) លើ history និងធុងសំរាម សម្រាប់គ្រប់ role លើកលែង Admin (service_role)', () => {
        expect(sql).toMatch(/create trigger zoe_docs_barcode_source_guard\s+before update on public\.zoe_docs/i);
        expect(sql).toContain("new.root in ('zoew_scan_history_cod_dod', 'zoew_recently_deleted_cod_dod')");
        expect(sql).toContain("old.value -> 'barcodes' is distinct from new.value -> 'barcodes'");
        expect(sql).toContain('row_number() over (partition by x.b -> \'code\' order by x.n)');
        expect(sql).toContain("errcode = '42501'");
        // ការរំលងតែមួយ ៖ zoe_admin_write (GUC tenant + role service_role ទាំងពីរ) ដូច Admin SDK របស់ Firebase ៖ GUC តែឯងមិនគ្រប់
        const bypass = sql.match(/if current_setting\('zoe\.restore_admin_tenant', true\)[^;]*then return new; end if;/g) || [];
        expect(bypass).toHaveLength(1);
        expect(bypass[0]).toContain("= new.tenant_id::text");
        expect(bypass[0]).toContain("and current_setting('role', true) in ('service_role', 'postgres', 'none')");
    });
    it('RPC v3 ទទួល src តែ zto/sheet · គ្មាន role ណាហៅ private បានផ្ទាល់', () => {
        expect(sql).toMatch(/create or replace function public\.zoe_scan_commit_v3\(p_expected_tenant uuid, p_items jsonb\)/i);
        expect(sql).toMatch(/grant execute on function public\.zoe_scan_commit_v3\(uuid, jsonb\) to authenticated;/i);
        expect(sql).toMatch(/revoke all on function [^;]*private\.zoe_barcode_source_guard_v1\(\)[^;]*from public, anon, authenticated, service_role;/i);
        expect(sql).toContain("p_item ->> 'src'");
    });
    it('rules ថ្មីមិនធ្វើឱ្យបាត់ផ្លូវលឿន ៖ engine ចុងក្រោយអាន node តាម root ដែលផ្ទៀងសញ្ញារបស់ zoe_rules() ដោយខ្លួនឯង', () => {
        // A771 ៖ គ្មាន hash ដែលត្រូវបង្កើតឡើងវិញក្រោយ rules ថ្មីទៀត (ឥរិយាបថពិតលើ Postgres ៖ supabase-rule-nodes.pg.test.ts)
        const read = (f: string) => readFileSync(path.join(migrations, f), 'utf8');
        const rulesFileName = files.filter((f) => f.endsWith('_zoe_rules.sql')).at(-1)!;
        expect(rulesFileName > lockFile).toBe(true);
        const latest = (name: string) => {
            const head = 'create or replace function private.' + name + '(';
            const from = read(files.filter((f) => read(f).includes(head)).at(-1)!).split(head).at(-1)!;
            return from.slice(0, from.indexOf('\n$$;'));
        };
        const engine = latest('zoe_apply_engine_v1');
        expect(engine).toContain("private.zoe_rule_node_v1('')");
        expect(engine).toContain('private.zoe_rule_node_v1(rules_root)');
        expect(engine).not.toMatch(/private\.zoe_rules(?:_flat\w*|_orig\w*)?\(/);
        const node = latest('zoe_rule_node_v1');
        expect(node).toContain("p.oid::text || '@' || p.ctid::text || '@' || p.xmin::text");
        expect(node).toContain('n.root = p_root and n.stamp = live');
        const nodesFile = files.find((f) => read(f).includes('create table private.zoe_rule_nodes'))!;
        for (const gone of ['zoe_rules_flat_ok_v1', 'zoe_rules_flat_v1', 'zoe_rules_orig_hash_v1']) {
            const later = files.filter((f) => f >= nodesFile && read(f).includes(gone));
            expect(later).toHaveLength(1);
            expect(later[0] > nodesFile).toBe(true);
            expect(read(later[0]).split(gone)).toHaveLength(2);
            expect(read(later[0])).toContain('drop function private.' + gone + '();');
        }
    });
    it('rules ដែលបាន compile មានសោ sheet ក្នុង history', () => {
        const compiled = JSON.stringify(compileRules(rulesFile).c[H]);
        expect(compiled).toContain('"v":"sheet"');
        expect(compiled).toContain('"v":"zto"');
    });
});

describe('ការជ្រើសប្រភព និងសារបដិសេធ', () => {
    it('ZTO Cookie ឬ Palm ➜ ប្រភព zto · លុយជាប់សោទាំងអស់', () => {
        for (const cfg of [ZTO_COOKIE, ZTO_PALM]) {
            expect(ztoLookupConnected(cfg)).toBe(true);
            expect(currentScanSource(cfg)).toBe('zto');
            expect(moneyEditBlockText(undefined, cfg)).toBe(ZTO_MONEY_LOCK_TEXT);
            expect(moneyEditBlockText({ src: 'sheet' }, cfg)).toBe(ZTO_MONEY_LOCK_TEXT);
        }
    });
    it('ZTO បិទ (enabled false) មិនរាប់ជាភ្ជាប់ ZTO ទេ តែក៏មិនមែន Sheet ដែរ', () => {
        const off = { ...ZTO_COOKIE, enabled: false };
        expect(ztoLookupConnected(off)).toBe(false);
        expect(sheetLookupConnected(off)).toBe(false);
        expect(moneyEditBlockText({ src: 'sheet' }, off)).toBe(SHEET_ONLY_EDIT_TEXT);
    });
    it('Sheet Lookup ៖ កែបានតែកញ្ចប់ src sheet', () => {
        expect(sheetLookupConnected(SHEET)).toBe(true);
        expect(currentScanSource(SHEET)).toBe('sheet');
        expect(moneyEditBlockText(undefined, SHEET)).toBe('');
        expect(moneyEditBlockText({ src: 'sheet' }, SHEET)).toBe('');
        expect(moneyEditBlockText({ src: 'zto' }, SHEET)).toBe(ZTO_BARCODE_LOCK_TEXT);
        expect(moneyEditBlockText({}, SHEET)).toBe(UNKNOWN_SOURCE_LOCK_TEXT);
        expect(moneyEditBlockText(null, SHEET)).toBe(UNKNOWN_SOURCE_LOCK_TEXT);
    });
    it('API ផ្សេង ឬគ្មាន Lookup ៖ មិនអាចកែលុយ', () => {
        for (const cfg of [OTHER_API, null]) {
            expect(sheetLookupConnected(cfg)).toBe(false);
            expect(currentScanSource(cfg)).toBe('sheet');
            expect(moneyEditBlockText({ src: 'sheet' }, cfg)).toBe(SHEET_ONLY_EDIT_TEXT);
        }
    });
});

describe('ទាញបញ្ជីពី Sheet', () => {
    it('យកតែកូដដែលមិនទាន់មានក្នុង App · ដកដដែល (មិនខ្វល់អក្សរធំតូច) · ប្តូរលេខខ្មែរ · រំលងកូដទទេ ឬវែងពេក', () => {
        const used = new Set(['OLD1']);
        const rows = [{ barcode: ' ABC1 ' }, { barcode: 'abc1' }, { barcode: 'OLD1' }, { barcode: '' }, { barcode: null }, {},
            { barcode: 'X'.repeat(65) }, { barcode: 'ZT១២៣' }, null, { barcode: 'NEW2' }];
        expect(sheetListMissingCodes(rows, (code) => used.has(code))).toEqual(['ABC1', 'ZT123', 'NEW2']);
        expect(sheetListMissingCodes('x' as any, () => false)).toEqual([]);
    });
    it('កំណត់តាមកន្លែងទំនេរក្នុងជួរ ៖ យកជួរចុងក្រោយ (ថ្មីបំផុត)', () => {
        expect(sheetListPickNewest(['a', 'b', 'c', 'd'], 2)).toEqual(['c', 'd']);
        expect(sheetListPickNewest(['a', 'b'], 5)).toEqual(['a', 'b']);
        expect(sheetListPickNewest(['a'], 0)).toEqual([]);
        expect(sheetListPickNewest(['a'], -3)).toEqual([]);
    });
});
