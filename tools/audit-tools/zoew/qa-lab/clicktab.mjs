// Temporary QA lab: click a control with the mouse (its action muted), then Tab and Shift+Tab: the focus must reach the neighbour, inside the window and in sight. Never merged.
import { closeAll, open } from './kit.mjs';
import { RECIPES, cleanUp, heavySeed } from './recipes.mjs';
const dev = process.env.LAB_DEVICES || ({ webkit: 'pc-safari', firefox: 'pc-firefox' })[process.env.LAB_ENGINE] || 'pc-chrome'; const ONLY = (process.env.LAB_ONLY || '').split(',').filter(Boolean); const PART = (process.env.LAB_PART || '0/1').split('/').map(Number); const LIMIT = Number(process.env.LAB_LIMIT || 9); const T0 = Date.now(); let pass = 0, fail = 0, skipped = 0;
const FOCUS = 'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], summary, [tabindex]:not([tabindex="-1"])';
const s = await open(dev, { seed: heavySeed(), h: 520 }); const p = s.page; p.setDefaultTimeout(7000);
await p.evaluate(() => { for (const t of ['click', 'dblclick']) window.addEventListener(t, (e) => { if (window.__mute) { e.stopImmediatePropagation(); e.preventDefault(); } }, true); });
const items = (sel) => p.evaluate(([q, f]) => { const layer = document.querySelector(q); return [...layer.querySelectorAll(f)].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && !(e.closest('details:not([open])') && e.closest('summary')?.parentElement !== e.closest('details:not([open])'))).map((e) => { if (!e.dataset.labKey) e.dataset.labKey = String((window.__k = (window.__k || 0) + 1)); return { key: e.dataset.labKey, tag: e.tagName, type: e.type || '', name: (e.id ? '#' + e.id : e.tagName.toLowerCase()) + '«' + (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 14) + '»' }; }); }, [sel, FOCUS]);
const state = (sel) => p.evaluate((q) => { const layer = document.querySelector(q); const e = document.activeElement; const r = e.getBoundingClientRect(); let top = 0, bottom = innerHeight; for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) { if (/(auto|scroll)/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 1) { const b = n.getBoundingClientRect(); top = Math.max(top, b.top); bottom = Math.min(bottom, b.bottom); } }
    const h = Math.min(r.bottom, bottom) - Math.max(r.top, top); return { key: e.dataset ? e.dataset.labKey || '' : '', inside: !!layer && layer.contains(e), shown: Math.round(100 * Math.max(0, h) / Math.max(1, Math.min(r.height, bottom - top))), name: e.id || e.tagName }; }, sel);
let n = 0;
for (const [name, go] of RECIPES) {
    if (n++ % PART[1] !== PART[0] || (ONLY.length && !ONLY.some((x) => name.includes(x)))) continue; const sel = '#' + name.split(':')[0];
    try {
        await cleanUp(p); await p.waitForTimeout(250); await go(p); await p.waitForTimeout(450); const all = await items(sel); if (all.length < 2) { console.log('note ' + name + ' has ' + all.length + ' controls'); continue; }
        const step = Math.max(1, Math.floor(all.length / LIMIT)); const picks = all.filter((_, i) => i % step === 0).slice(0, LIMIT + 1);
        for (const it of picks) for (const key of ['Shift+Tab', 'Tab']) {
            const at = all.indexOf(it); const want = key === 'Tab' ? all[at + 1] || all[0] : all[at - 1] || all[all.length - 1]; if (['date', 'month', 'time', 'radio', 'select-one'].includes(it.type)) { skipped++; continue; }
            const good = (w) => w.inside && w.shown >= 95 && w.key !== it.key && (w.key === want.key || !all.some((x) => x.key === w.key) || want.type === 'radio' && all.find((x) => x.key === w.key)?.type === 'radio');
            await p.evaluate(() => { window.__mute = true; document.activeElement && document.activeElement.blur(); }); const l = p.locator(`${sel} [data-lab-key="${it.key}"]`).first(); await l.scrollIntoViewIfNeeded().catch(() => {}); const b = await l.boundingBox(); if (!b) { skipped++; continue; }
            await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await p.waitForTimeout(60); const a = await state(sel); if (a.key !== it.key) { skipped++; continue; }
            await p.keyboard.press(key); let w; for (let t = 0; t < 14; t++) { await p.waitForTimeout(t ? 45 : 25); w = await state(sel); if (good(w)) break; }
            if (good(w)) pass++; else { fail++; console.log('FAIL ' + name + ' | clicked ' + it.name + ' then ' + key + ' ➜ ' + w.name + ' ' + (all.find((x) => x.key === w.key)?.name || '') + ' shown ' + w.shown + '% inside ' + w.inside + ' wanted ' + want.name); }
        }
    } catch (e) { fail++; console.log('FAIL ' + name + ' threw ' + String(e.message).split('\n')[0]); } finally { await p.evaluate(() => { window.__mute = false; }); }
}
console.log('TOTAL clicktab ' + dev + ' pass=' + pass + ' fail=' + fail + ' not focusable by mouse=' + skipped + ' in ' + Math.round((Date.now() - T0) / 1000) + ' s'); await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 5000))]); process.exit(fail ? 1 : 0);
