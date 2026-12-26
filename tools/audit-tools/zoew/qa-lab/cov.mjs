// Temporary QA lab: which functions of the app did the labs really run? LAB_COV=<folder> collects, `node cov.mjs <folder>` reports. Never merged.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DIR = process.env.LAB_COV || ''; const pages = new Map();
const HERE = path.dirname(fileURLToPath(import.meta.url)); const APP = path.resolve(HERE, '../../../../ZoeW'); const DIST = path.join(APP, process.env.LAB_DIST || 'lab-cov');
// The counts are taken every few seconds and right before a reload that the lab makes, so that a page that is opened again does not take its functions with it.
export async function watchFunctions(page, engine) {
    if (!DIR || engine !== 'chromium') return;
    fs.mkdirSync(DIR, { recursive: true }); const ctx = page.context(); const ran = {}; let off = false; let c;
    try { c = await ctx.newCDPSession(page); await c.send('Profiler.enable'); await c.send('Profiler.startPreciseCoverage', { callCount: true, detailed: false, allowTriggeredUpdates: false }); } catch (e) { console.log('note  functions are not counted: ' + String(e.message).split('\n')[0]); return; }
    const take = async () => { if (off) return; const r = await Promise.race([c.send('Profiler.takePreciseCoverage').catch(() => null), new Promise((ok) => setTimeout(() => ok(null), 8000))]); for (const e of (r && r.result) || []) { let f; try { f = new URL(e.url).pathname; } catch { continue; } if (!/^\/assets\/.*\.js$/.test(f)) continue; const set = (ran[f.slice(1)] = ran[f.slice(1)] || new Set()); for (const fn of e.functions) if (fn.ranges[0].count > 0) set.add(fn.ranges[0].startOffset); } };
    const every = setInterval(() => { take().catch(() => {}); }, 4000); every.unref();
    pages.set(page, async () => { await take(); off = true; clearInterval(every); if (Object.keys(ran).length) fs.writeFileSync(path.join(DIR, path.basename(process.argv[1] || 'lab', '.mjs') + '-' + process.pid + '-' + crypto.randomBytes(3).toString('hex') + '.json'), JSON.stringify(Object.fromEntries(Object.entries(ran).map(([k, v]) => [k, [...v]])))); });
    for (const name of ['goto', 'reload']) { const go = page[name].bind(page); page[name] = async (...a) => { await take().catch(() => {}); return go(...a); }; }
    const close = ctx.close.bind(ctx); ctx.close = async (...a) => { await saveFunctions(page); return close(...a); }; const shut = page.close.bind(page); page.close = async (...a) => { await saveFunctions(page); return shut(...a); };
}
async function saveFunctions(page) { const save = pages.get(page); if (!save) return; pages.delete(page); await save().catch(() => {}); }
export async function saveAllFunctions() { await Promise.all([...pages.keys()].map(saveFunctions)); }

export function allFunctions(dist = DIST) {
    const require = createRequire(path.join(APP, 'package.json')); const acorn = require('acorn'); const { TraceMap, originalPositionFor } = require('@jridgewell/trace-mapping'); const all = [];
    for (const f of fs.readdirSync(path.join(dist, 'assets')).filter((x) => x.endsWith('.js'))) {
        const file = path.join(dist, 'assets', f); if (!fs.existsSync(file + '.map')) continue;
        const code = fs.readFileSync(file, 'utf8'); const map = new TraceMap(JSON.parse(fs.readFileSync(file + '.map', 'utf8'))); const lines = [0]; for (let i = 0; i < code.length; i++) if (code.charCodeAt(i) === 10) lines.push(i + 1);
        const where = (o) => { let a = 0, b = lines.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (lines[m] <= o) a = m; else b = m - 1; } return { line: a + 1, column: o - lines[a] }; };
        const visit = (n, inside) => { if (!n || typeof n.type !== 'string') return; let here = inside; if (/Function/.test(n.type)) { const p = originalPositionFor(map, where(n.start)); const src = p.source ? path.relative(APP, path.resolve(path.join(dist, 'assets'), p.source)) : ''; if (src.startsWith('src/')) { all.push({ file: 'assets/' + f, start: n.start, src, line: p.line, column: p.column, inside }); here = all.length - 1; } }
            for (const k in n) { const v = n[k]; if (Array.isArray(v)) for (const x of v) visit(x, here); else if (v && typeof v === 'object' && k !== 'loc') visit(v, here); } };
        visit(acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module' }), -1);
    }
    return all;
}
// one bit per function of the source, in an order every machine agrees on: small enough for a log line
export function keysOf(all) { return [...new Set(all.map((f) => f.src + ':' + f.line + ':' + f.column))].sort(); }
export function bitsOf(from, dist = DIST) {
    const all = allFunctions(dist); const keys = keysOf(all); const at = new Map(keys.map((k, i) => [k, i])); const apk = path.join(APP, 'lab-apk/assets'); if (fs.existsSync(apk) && fs.readdirSync(apk).some((f) => f.endsWith('.js.map'))) all.push(...allFunctions(path.join(APP, 'lab-apk'))); const bits = Buffer.alloc(Math.ceil(keys.length / 8)); const ran = {};
    for (const f of fs.existsSync(from) ? fs.readdirSync(from).filter((x) => x.endsWith('.json')) : []) for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(path.join(from, f), 'utf8')))) { const set = (ran[k] = ran[k] || new Set()); v.forEach((o) => set.add(o)); }
    let n = 0; for (const f of all) if (ran[f.file] && ran[f.file].has(f.start)) { const i = at.get(f.src + ':' + f.line + ':' + f.column); if (i === undefined) continue; if (!(bits[i >> 3] & (1 << (i & 7)))) n++; bits[i >> 3] |= 1 << (i & 7); }
    return { n, total: keys.length, hash: crypto.createHash('sha1').update(keys.join('\n')).digest('hex').slice(0, 12), bits };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv[3] === '--bits') { const b = bitsOf(process.argv[2]); console.log('COVBITS ' + b.hash + ' ' + b.n + '/' + b.total + ' ' + zlib.gzipSync(b.bits, { level: 9 }).toString('base64')); }
else if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const from = process.argv[2]; const ran = {}; const by = {};
    for (const f of fs.readdirSync(from).filter((x) => x.endsWith('.json'))) for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(path.join(from, f), 'utf8')))) { const set = (ran[k] = ran[k] || new Set()); const lab = f.split('-')[0]; for (const o of v) { set.add(o); (by[lab] = by[lab] || new Set()).add(k + ':' + o); } }
    const all = allFunctions(); const text = {}; const lineOf = (src, n) => { const t = (text[src] = text[src] || fs.readFileSync(path.join(APP, src), 'utf8').split('\n')); return (t[n - 1] || '').trim(); };
    const files = new Map(); let done = 0; const left = [];
    all.forEach((fn, i) => { const ok = !!ran[fn.file] && ran[fn.file].has(fn.start); fn.ok = ok; const t = files.get(fn.src) || [0, 0]; t[1]++; if (ok) { t[0]++; done++; } files.set(fn.src, t); });
    all.forEach((fn) => { if (!fn.ok && (fn.inside < 0 || all[fn.inside].ok)) left.push(fn); });
    console.log(`functions in src: ${all.length}; run in the labs: ${done} (${(100 * done / all.length).toFixed(1)} %); not run, outermost only: ${left.length}`);
    for (const [k, v] of Object.entries(by)) console.log('  ' + k + ' ran ' + v.size);
    if (process.argv[3]) fs.writeFileSync(process.argv[3], left.sort((a, b) => a.src.localeCompare(b.src) || a.line - b.line).map((f) => `${f.src}:${f.line}  ${lineOf(f.src, f.line).slice(0, 150)}`).join('\n') + '\n');
    const worst = [...files].map(([k, [a, b]]) => [k, a, b]).sort((x, y) => (y[2] - y[1]) - (x[2] - x[1])).slice(0, Number(process.env.TOP || 40)); for (const [k, a, b] of worst) console.log(String(b - a).padStart(4) + ' left of ' + String(b).padStart(4) + '  ' + k);
}
