// Temporary QA lab: random changes of the parcel list from other devices while the person reads or scrolls. Never merged.
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const ROOT = path.resolve(process.env.LIST_ROOT || '../../../../ZoeW'); process.chdir(ROOT); const req = createRequire(ROOT + '/package.json');
const { build } = req('esbuild'); const { chromium } = createRequire('/opt/node-tools/node_modules/')('playwright');
const css = ['app.css', 'react-root.css', 'native.css', 'theme-dark.css'].map((n) => fs.readFileSync(path.resolve('src/styles', n), 'utf8')).join('\n');
const built = await build({ stdin: { contents: `
import { createElement } from 'react'; import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
import { PageData } from './src/app/components/PageData'; import { dataState, uiState } from './src/core/state'; import { renderHistory, historyRenderCap } from './src/ui/history-render';
const day = '2026-12-23'; const bar = (id, i) => ({ code: '77' + id + i, cod: 5, dod: 1, locker: 'A1', isClosed: false, isDeducted: false, createdAt: Date.now(), time: '09:00:00 (' + day + ')' });
const item = (id, codes) => ({ id, phone: '09' + String(10000000 + id.length * 7), cod: 5, dod: 1, count: codes, isClosed: false, isCalled: false, createdAt: Date.now(), time: '09:00:00 (' + day + ')', scanDate: day, barcodes: Array.from({ length: codes }, (_, i) => bar(id, i)) });
let made = 0; let rows = Array.from({ length: 160 }, (_, i) => item('g' + String(i).padStart(4, '0'), i % 7 === 3 ? 3 : 1));
export function open() { dataState.exchangeRateRiel = 4100; flushSync(() => createRoot(document.getElementById('root')).render(createElement(PageData))); flushSync(() => { uiState.currentAppPage = 'data'; renderHistory(rows, 'k'); }); }
const show = () => renderHistory(rows, 'k');
export function arrive(n) { rows = rows.concat(Array.from({ length: n }, () => item('n' + String(++made).padStart(4, '0'), made % 5 === 2 ? 3 : 1))); show(); }
export function remove(id) { rows = rows.filter((r) => r.id !== id); show(); }
export function note(id) { rows = rows.map((r) => r.id === id ? { ...r, isCalled: !r.isCalled, callMark: r.callMark ? '' : 'no-answer', callMarkTime: Date.now(), callMarkBy: 'staff' } : r); show(); }
export function insert(before, id) { const at = rows.findIndex((r) => r.id === before); rows = [...rows.slice(0, at), item(id, 1), ...rows.slice(at)]; show(); }
export function close(id) { rows = rows.map((r) => r.id === id ? { ...r, isClosed: !r.isClosed, barcodes: r.barcodes.map((b) => ({ ...b, isClosed: !r.isClosed })) } : r); show(); }
export function ids() { return rows.map((r) => r.id).reverse(); }
export function cap() { return historyRenderCap(); }
`, resolveDir: ROOT, loader: 'ts' }, bundle: true, write: false, format: 'iife', globalName: 'lab', jsx: 'automatic', define: { __APP_VERSION__: '"t"', __CACHE_VERSION__: '"t"', __FCM_CONFIGURED__: 'false', 'import.meta.env': '{}' } });
const bundle = built.outputFiles[0].text; const browser = await chromium.launch({ args: ['--no-sandbox'] });
const UA = { android: 'Mozilla/5.0 (Linux; Android 14; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36', pc: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36' };
const TOL = Number(process.env.LIST_TOL || 3);
for (const who of (process.env.LIST_WHO || 'android,pc').split(',')) for (const seed of (process.env.LIST_SEEDS || '1,2,3').split(',').map(Number)) {
    let x = seed * 7919 + 17; const rnd = (n) => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor(x / 65536) % n; };
    const phone = who === 'android'; const ctx = await browser.newContext({ userAgent: UA[who], viewport: { width: phone ? 412 : 1100, height: 760 }, hasTouch: phone, isMobile: phone }); const page = await ctx.newPage(); const errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text().slice(0, 160)); });
    await page.route('http://127.0.0.1:38141/', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="km"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="root"></div></body></html>' }));
    await page.goto('http://127.0.0.1:38141/'); await page.addStyleTag({ content: css + '\n#tableResponsive{height:560px !important;max-height:560px !important;overflow-y:auto !important}' }); await page.addScriptTag({ content: bundle });
    await page.evaluate(() => lab.open()); await page.waitForTimeout(300);
    const settle = () => page.evaluate(() => new Promise((d) => { let n = 0; const t = () => (++n < 12 ? requestAnimationFrame(t) : d()); requestAnimationFrame(t); }));
    const look = () => page.evaluate(() => { const l = document.getElementById('tableResponsive'); const b = l.getBoundingClientRect(); const rows = [...l.querySelectorAll('tr[data-id]')].map((r) => ({ id: r.dataset.id, t: r.getBoundingClientRect() })).filter((r) => r.t.bottom > b.top + 32 && r.t.top < b.bottom); return { top: l.scrollTop, max: l.scrollHeight - l.clientHeight, cap: lab.cap(), rows: rows.map((r) => ({ id: r.id, y: Math.round(r.t.top * 10) / 10, h: Math.round(r.t.height) })) }; });
    const where = (ids) => page.evaluate((list) => list.map((id) => { const r = document.querySelector('#historyTableBody tr[data-id="' + id + '"]'); return r ? Math.round(r.getBoundingClientRect().top * 10) / 10 : null; }), ids);
    const bad = {}; let steps = 0; const count = {}; const samples = [];
    for (let k = 0; k < Number(process.env.LIST_OPS || 120); k++) {
        const a = await look(); const all = await page.evaluate(() => lab.ids()); const firstAt = all.indexOf(a.rows[0].id); const op = rnd(process.env.LIST_HIDE ? 14 : 12); let name, gone = null, changed = null, mover = 0;
        if (op < 3) { mover = [-900, -350, -120, 150, 420, 1100][rnd(6)]; name = 'scroll'; await page.evaluate((d) => { document.getElementById('tableResponsive').scrollTop += d; }, mover); }
        else if (op === 3) { name = 'bottom'; await page.evaluate(() => { const l = document.getElementById('tableResponsive'); l.scrollTop = l.scrollHeight; }); }
        else if (op < 6) { const n = [1, 1, 2, 5][rnd(4)]; name = 'arrive' + n; await page.evaluate((c) => lab.arrive(c), n); }
        else if (op === 6 && firstAt > 0) { gone = all[rnd(firstAt)]; name = 'remove above'; await page.evaluate((id) => lab.remove(id), gone); }
        else if (op === 7 && a.rows.length > 2) { gone = a.rows[1 + rnd(a.rows.length - 1)].id; name = 'remove in view'; await page.evaluate((id) => lab.remove(id), gone); }
        else if (op === 8) { gone = a.rows[0].id; name = 'remove first seen'; await page.evaluate((id) => lab.remove(id), gone); }
        else if (op === 9 && firstAt > 0) { changed = all[rnd(firstAt)]; name = 'change above'; await page.evaluate((id) => lab.note(id), changed); }
        else if (op === 10 && a.rows.length > 1) { changed = a.rows[1 + rnd(a.rows.length - 1)].id; name = 'change in view'; await page.evaluate(([id, c]) => c ? lab.close(id) : lab.note(id), [changed, rnd(2)]); }
        else if (op >= 12) { const n = [0, 0, 0, 1, 2][rnd(5)]; name = 'hide' + n; await page.evaluate(async (c) => { const r = document.getElementById('root'); const wait = (k) => new Promise((d) => { const t = () => (--k > 0 ? requestAnimationFrame(t) : d()); requestAnimationFrame(t); }); r.style.display = 'none'; await wait(8); if (c) { lab.arrive(c); await wait(6); } r.style.display = ''; }, n); if (n) { await settle(); const q = await look(); steps++; count[name] = (count[name] || 0) + 1; if (Math.abs(q.top - Math.min(a.top, q.max)) > TOL) { bad[name] = (bad[name] || 0) + 1; if (samples.length < 8) samples.push(`${name} top ${Math.round(a.top)}->${Math.round(q.top)} max ${q.max}`); } continue; } }
        else if (firstAt > 1) { name = 'insert above'; await page.evaluate(([b, id]) => lab.insert(b, id), [all[rnd(firstAt)], 'm' + k]); }
        else continue;
        await settle(); const b = await look(); steps++; count[name] = (count[name] || 0) + 1;
        const ids = a.rows.map((r) => r.id); const now = await where(ids); let worst = 0, lost = 0;
        const limit = b.top <= 0 || b.top >= b.max - 1 || a.top <= 0; const cut = ids.indexOf(gone ?? changed);
        ids.forEach((id, i) => { if (id === gone) return; if (cut >= 0 && i >= cut && name !== 'remove first seen') return; if (name === 'remove first seen') return; const want = a.rows[i].y - (b.top !== undefined && name === 'scroll' ? mover : 0); if (now[i] === null) { if (name !== 'scroll' && name !== 'bottom') lost++; return; } worst = Math.max(worst, Math.abs(now[i] - want)); });
        if (name === 'bottom') { worst = 0; if (b.cap > a.cap + 50) { samples.push(`cascade cap ${a.cap}->${b.cap} of ${all.length}, top ${Math.round(a.top)}->${Math.round(b.top)} max ${a.max}->${b.max}`); bad['cascade'] = (bad['cascade'] || 0) + 1; } if (b.top < a.top) worst = 0; }
        if (!limit && name !== 'bottom' && (worst > TOL || lost)) { bad[name] = (bad[name] || 0) + 1; if (samples.length < 6) samples.push(`${name} top ${Math.round(a.top)}->${Math.round(b.top)} worst ${worst.toFixed(1)}px lost ${lost}`); }
        const holes = await page.evaluate(() => { const l = document.getElementById('tableResponsive'); const b = l.getBoundingClientRect(); const r = [...l.querySelectorAll('tr[data-id]')].map((q) => q.getBoundingClientRect()); let n = 0; for (let i = 1; i < r.length; i++) if (Math.abs(r[i].top - r[i - 1].bottom) > 1.5) n++; const more = l.querySelector('.history-more-row')?.getBoundingClientRect(); const end = r.at(-1)?.bottom ?? 0; return { n, blank: r.length ? r[0].top > b.top + 40 && l.scrollTop > 2 ? 'above' : end < b.bottom - 2 && !more && l.scrollTop < l.scrollHeight - l.clientHeight - 70 ? 'below' : '' : 'all' }; });
        if ((holes.n || holes.blank) && samples.length < 14) samples.push('HOLE after ' + name + ' ' + JSON.stringify(await page.evaluate(() => { const l = document.getElementById('tableResponsive'); const b = l.getBoundingClientRect(); const r = [...l.querySelectorAll('tr[data-id]')]; const all = lab.ids(); const last = r.at(-1); const sp = [...l.querySelectorAll('#historyTableBody tr[aria-hidden]')].map((q) => Math.round(q.getBoundingClientRect().height)); return { top: Math.round(l.scrollTop), max: l.scrollHeight - l.clientHeight, under: Math.round(b.bottom - last.getBoundingClientRect().bottom), firstIndex: all.indexOf(r[0].dataset.id), lastIndex: all.indexOf(last.dataset.id), total: all.length, cap: lab.cap(), sp }; })));
        if (holes.n || holes.blank) { bad['hole ' + holes.blank + name] = (bad['hole ' + holes.blank + name] || 0) + 1; }
        const events = await page.evaluate(() => new Promise((d) => { let n = 0; const l = document.getElementById('tableResponsive'); const f = () => n++; l.addEventListener('scroll', f); let k = 0; const t = () => (++k < 12 ? requestAnimationFrame(t) : (l.removeEventListener('scroll', f), d(n))); requestAnimationFrame(t); })); if (events > 6) { bad.trembles = (bad.trembles || 0) + 1; if (samples.length < 12) samples.push('trembles after ' + name + ' events ' + events); }
        const order = await page.evaluate((c) => { const seen = [...document.querySelectorAll('#historyTableBody tr[data-id]')].map((r) => r.dataset.id); const all = lab.ids(); const at = all.indexOf(seen[0]); return seen.every((id, i) => all[at + i] === id); }); if (!order) bad.order = (bad.order || 0) + 1;
    }
    console.log(`${who} seed ${seed}: ${steps} steps · bad ${JSON.stringify(bad)} · errors ${JSON.stringify([...new Set(errors)]).slice(0, 300)}`); samples.forEach((q) => console.log('     ' + q)); if (process.env.LIST_COUNT) console.log('     ' + JSON.stringify(count));
    await ctx.close();
}
await browser.close();
