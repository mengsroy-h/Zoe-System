// Temporary QA lab: Tab and Shift+Tab over the pages themselves (no window open): every control that gets the focus must be on the screen and not under a bar. Never merged.
import { closeAll, open } from './kit.mjs';
import { cleanUp, heavySeed } from './recipes.mjs';
const list = (process.env.LAB_DEVICES || ({ webkit: 'pc-safari', firefox: 'pc-firefox' })[process.env.LAB_ENGINE] || 'pc-chrome,atab-desk').split(','); const NEED = Number(process.env.LAB_SHOWN || 80); const MAX = Number(process.env.LAB_MAX || 170); let runs = 0, fails = 0;
const probe = (p) => p.evaluate(() => {
    const e = document.activeElement; if (!e || e === document.body) return { body: true }; if (!e.dataset.labKey) e.dataset.labKey = String((window.__k = (window.__k || 0) + 1));
    const r = e.getBoundingClientRect(); const x0 = Math.max(0, r.left), x1 = Math.min(innerWidth, r.right), y0 = Math.max(0, r.top), y1 = Math.min(innerHeight, r.bottom);
    const name = (e.id ? '#' + e.id : e.tagName.toLowerCase() + '.' + String(e.className || '').split(' ').slice(0, 2).join('.')) + ' «' + (e.textContent || e.getAttribute('aria-label') || e.placeholder || '').trim().slice(0, 18) + '»'; const row = e.closest('tr[data-id]')?.dataset.id || '';
    let seen = 0, all = 0; const over = {}; if (x1 > x0 && y1 > y0) for (const fx of [0.15, 0.5, 0.85]) for (const fy of [0.15, 0.5, 0.85]) { all++; const x = r.left + r.width * fx, y = r.top + r.height * fy; if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue; const t = document.elementFromPoint(x, y); if (t && (e.contains(t) || t.contains(e) && !/(auto|scroll)/.test('') && t !== document.body && t !== document.documentElement && t.closest('button,a,label,input') === e || t.closest('label')?.contains(e))) seen++; else if (t) { const c = t.closest('[id]'); over[(c ? '#' + c.id : t.tagName) + ''] = 1; } }
    return { key: e.dataset.labKey, name, row, shown: all ? Math.round(100 * seen / 9) : 0, over: Object.keys(over).slice(0, 3), at: [Math.round(r.top), Math.round(r.bottom), innerHeight] }; });
async function run(d) {
    for (const [label, page, h] of [['entry', 'entry', 0], ['entry low', 'entry', 520], ['data', 'data', 0], ['data low', 'data', 520]]) {
        const s = await open(d, h ? { seed: heavySeed(), h } : { seed: heavySeed() }); const p = s.page; p.setDefaultTimeout(8000);
        try {
            await cleanUp(p); await p.evaluate((x) => window.switchAppPage(x), page); await p.waitForTimeout(700);
            for (const key of ['Tab', 'Shift+Tab']) {
                await p.evaluate(() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); }); const bad = new Map(); const seen = new Set(); let stuck = '', last = '', same = 0; runs++;
                for (let i = 0; i < MAX; i++) { await p.keyboard.press(key); let w; for (let t = 0; t < 10; t++) { await p.waitForTimeout(t ? 45 : 25); w = await probe(p); if (w.body || w.shown >= NEED) break; }
                    if (w.body) { if (seen.size > 3) break; continue; } if (w.key === last) { same++; if (same > 5) { stuck = w.name; break; } } else same = 0; last = w.key; seen.add(w.key); if (w.shown < NEED) { const g = w.name.replace(/«.*/, '') + '|' + w.over.join(','); const o = bad.get(g) || { n: 0, one: w }; o.n++; bad.set(g, o); } }
                if (stuck) { fails++; console.log('FAIL ' + d + ' | ' + label + ' | ' + key + ' | stuck on ' + stuck); }
                for (const [g, o] of bad) { if (s.dev.b !== 'chromium' && o.one.shown >= 55) { console.log('note ' + d + ' | ' + label + ' | ' + key + ' | the browser itself leaves a control that is seen for more than a half where it is: ' + o.n + ' × ' + o.one.name + ' ' + o.one.shown + '%'); continue; } fails++; console.log('FAIL ' + d + ' | ' + label + ' | ' + key + ' | ' + o.n + ' × ' + o.one.name + ' row ' + o.one.row + ' shown ' + o.one.shown + '% under ' + JSON.stringify(o.one.over) + ' at ' + JSON.stringify(o.one.at)); }
                console.log('note ' + d + ' | ' + label + ' | ' + key + ' reached ' + seen.size + ' controls');
            }
        } catch (e) { fails++; console.log('FAIL ' + d + ' | ' + label + ' | threw ' + String(e.message).split('\n')[0]); }
        await s.ctx.close();
    }
}
const t0 = Date.now(); await Promise.all(list.map(run)); console.log('TOTAL tabs runs=' + runs + ' fail=' + fails + ' in ' + Math.round((Date.now() - t0) / 1000) + ' s'); await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 6000))]); process.exit(fails ? 1 : 0);
