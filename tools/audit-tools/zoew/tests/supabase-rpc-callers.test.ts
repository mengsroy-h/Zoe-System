// A776 ៖ RPC ដែល PostgREST បើក (`public.*` ដែល authenticated · anon ឬ service_role ហៅបាន) ត្រូវមានអ្នកហៅពិតក្នុង App · Function · Edge ·
// ឧបករណ៍។ RPC គ្មានអ្នកហៅ = ផ្ទៃវាយប្រហារ និងកូដត្រូវថែទាំដោយឥតប្រយោជន៍ (`zoe_scan_commit_v1/v2` · `zoe_evidence_candidates` នៅសល់បែបនេះ)។
import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../../../..');
const MIGRATIONS = path.join(ROOT, 'supabase/migrations');
const CLIENT_DIRS = ['ZoeW/src', 'ZoeW/netlify', 'ZoeKeyGen', 'supabase/functions', 'supabase/scripts', 'tools/supabase-migrate', 'tools/firebase-provision', 'tools/firebase-backup'];
const DOCUMENTED_ADMIN: Record<string, string> = {
    admin_create_tenant: 'ផ្លូវ SQL Editor ក្នុង supabase/README.md ៖ បង្កើតហាងដោយមិនកំណត់ការស្តារ',
    admin_revoke_invite: 'ផ្លូវ SQL Editor ក្នុង supabase/README.md ៖ បិទកូដអញ្ជើញដែលលេចធ្លាយ'
};

function livePublicFunctions() {
    const live = new Map<string, string>();
    for (const file of fs.readdirSync(MIGRATIONS).filter((name) => /^\d{14}_[a-z0-9_]+\.sql$/.test(name)).sort()) {
        const sql = fs.readFileSync(path.join(MIGRATIONS, file), 'utf8');
        const re = /(?:(drop)\s+function\s+(?:if\s+exists\s+)?|create\s+(?:or\s+replace\s+)?function\s+)public\.([a-z0-9_]+)\s*\(([^)]*)\)([^$;]*)/gi;
        for (const [, drop, name, , tail] of sql.matchAll(re)) {
            if (drop) live.delete(name); else if (!/returns\s+trigger/i.test(tail)) live.set(name, file);
        }
    }
    return live;
}

function clientText() {
    const out: string[] = [];
    const walk = (dir: string) => fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
        if (entry.name === 'node_modules' || entry.name === 'vendor' || entry.name.startsWith('.')) return;
        const at = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(at);
        else if (/\.(?:ts|tsx|js|mjs|cjs)$/.test(entry.name)) out.push(fs.readFileSync(at, 'utf8'));
    });
    CLIENT_DIRS.forEach((dir) => walk(path.join(ROOT, dir)));
    expect(out.length).toBeGreaterThan(100);
    return out.join('\n');
}

it('គ្រប់ RPC public មានអ្នកហៅពិត ឬជាផ្លូវ admin ដែលមានឯកសារ', () => {
    const live = livePublicFunctions();
    expect(live.size).toBeGreaterThan(40);
    const clients = clientText();
    const readme = fs.readFileSync(path.join(ROOT, 'supabase/README.md'), 'utf8');
    const unused = [...live.keys()].filter((name) => !new RegExp('\\b' + name + '\\b').test(clients));
    expect(unused.filter((name) => !DOCUMENTED_ADMIN[name])).toEqual([]);
    for (const name of Object.keys(DOCUMENTED_ADMIN)) {
        expect(unused, name + ' ៖ ករណីលើកលែងងាប់').toContain(name);
        expect(readme, name + ' ៖ ត្រូវមានក្នុង README').toContain('`' + name + '(');
    }
});

it('គ្រប់ RPC ដែល App ហៅ មានក្នុង migration', () => {
    const live = livePublicFunctions();
    const called = [...clientText().matchAll(/\b(?:rpc|batchCommit)\(\s*'((?:zoe|admin|my|note|list|zto)_[a-z0-9_]+)'/g)].map((m) => m[1]);
    expect(new Set(called).size).toBeGreaterThan(15);
    expect([...new Set(called)].filter((name) => !live.has(name))).toEqual([]);
});
