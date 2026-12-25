import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
const ROOT = process.argv[2];
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const walk = (d, out = []) => { for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) { if (e.name === 'node_modules' || e.name.startsWith('dist')) continue; const p = d + '/' + e.name; if (e.isDirectory()) walk(p, out); else out.push(p); } return out; };
const reg = read('ZoeW/src/core/action-registry.ts'); const body = reg.slice(reg.indexOf('Object.freeze({') + 15, reg.indexOf('\n});'));
const names = body.split(/,\s*/).map((x) => x.trim().split(':')[0].trim()).filter(Boolean);
const comps = walk('ZoeW/src/app').filter((f) => /\.tsx?$/.test(f)).map((f) => [f, read(f)]);
const tests = walk('tools/audit-tools').filter((f) => /\.(ts|tsx|js|mjs|cjs)$/.test(f)).map((f) => [f, read(f)]);
const rows = names.map((n) => { const re = new RegExp('[\'"]' + n + '[\'"]'); const word = new RegExp('\\b' + n + '\\b');
    return { n, ui: comps.filter(([, t]) => re.test(t)).map(([f]) => path.basename(f)), tests: tests.filter(([, t]) => word.test(t)).map(([f]) => f) }; });
console.log('actions', names.length, 'unique', new Set(names).size);
console.log('no UI reference:', rows.filter((r) => !r.ui.length).map((r) => r.n).join(' '));
console.log('few tests (<=1):', rows.filter((r) => r.tests.length <= 1).map((r) => r.n + ':' + r.tests.map((t) => path.basename(t))).join(' | '));
fs.writeFileSync(process.argv[3], JSON.stringify(rows, null, 1));
// interactive elements
let btn = 0, inp = 0, sel = 0, ta = 0; for (const [, t] of comps) { btn += (t.match(/<button\b/g) || []).length; inp += (t.match(/<input\b/g) || []).length; sel += (t.match(/<select\b/g) || []).length; ta += (t.match(/<textarea\b/g) || []).length; }
console.log({ components: comps.filter(([f]) => f.endsWith('.tsx')).length, btn, inp, sel, ta });
const src = walk('ZoeW/src').filter((f) => /\.tsx?$/.test(f)); let ex = 0, lines = 0; for (const f of src) { const t = read(f); ex += (t.match(/^export (async )?function |^export const \w+ = (async )?\(/gm) || []).length; lines += t.split('\n').length; } console.log({ sourceFiles: src.length, exportedFunctions: ex, lines });
