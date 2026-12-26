// Temporary QA lab: how well can the focus be seen? Every control of every window and page, light and dark: the contrast of what changes when it gets the focus (outline, border, ring, background) against what lies behind it. WCAG 1.4.11 asks 3:1. Never merged.
import fs from 'node:fs';
import { DEV, closeAll, open } from './kit.mjs';
import { RECIPES, cleanUp, heavySeed } from './recipes.mjs';
const E = process.env.LAB_ENGINE || 'chromium'; const list = (process.env.LAB_DEVICES || ({ webkit: 'pc-safari,iphone', firefox: 'pc-firefox' })[E] || 'pc-chrome,android').split(',').filter((d) => DEV[d].b === E); const ONLY = (process.env.LAB_ONLY || '').split(',').filter(Boolean);
let pass = 0, fail = 0; const weak = new Map();
const measure = (p, sel) => p.evaluate(async (q) => {
    const root = document.querySelector(q); if (!root) return [];
    const cv = document.createElement('canvas'); cv.width = cv.height = 1; const g = cv.getContext('2d', { willReadFrequently: true });
    const rgba = (c) => { g.clearRect(0, 0, 1, 1); g.fillStyle = '#000'; g.fillStyle = c; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; const m = /rgba?\(([^)]+)\)/.exec(c); const a = m ? m[1].split(/[ ,/]+/).map(Number)[3] : undefined; return m ? [...m[1].split(/[ ,/]+/).map(Number).slice(0, 3), a === undefined ? 1 : a] : [d[0], d[1], d[2], d[3] / 255]; };
    const over = (t, b) => [0, 1, 2].map((i) => t[i] * t[3] + b[i] * (1 - t[3])).concat(1); const behind = (e) => { const s = []; for (let n = e; n; n = n.parentElement) { const z = getComputedStyle(n); const im = /rgba?\([^)]*\)/.exec(z.backgroundImage); const c = im ? rgba(im[0]) : rgba(z.backgroundColor); if (c[3] > 0) s.push(c); if (c[3] === 1) break; } return s.reverse().reduce((b, c) => over(c, b), [255, 255, 255, 1]); };
    const lum = (c) => { const f = c.slice(0, 3).map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; }; const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
    const look = (e) => { const c = getComputedStyle(e); const sh = c.boxShadow === 'none' ? [] : c.boxShadow.split(/,(?![^(]*\))/).map((x) => x.trim()); return { outline: c.outlineStyle === 'none' || parseFloat(c.outlineWidth) === 0 ? null : [c.outlineStyle, c.outlineWidth, c.outlineColor, c.outlineOffset], border: parseFloat(c.borderTopWidth) && c.borderTopStyle !== 'none' ? c.borderTopColor : null, sh, bg: c.backgroundColor }; };
    const boxes = (e) => { const l = [e]; const w = e.closest('.trash-search-box, .search-box, .scan-remove-field, label, .cfg-choice-item, .cfg-manual-toggle'); if (w && w !== e) l.push(w, ...w.querySelectorAll('.cfg-switch, .cfg-mark')); return l; };
    if (!document.getElementById('lab-still')) { const st = document.createElement('style'); st.id = 'lab-still'; st.textContent = '*{transition:none!important}'; document.head.append(st); }
    const all = [...root.querySelectorAll('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], summary, [tabindex]:not([tabindex="-1"])')].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width > 3); const out = [];
    for (const e of all.slice(0, 60)) {
        if (document.activeElement) document.activeElement.blur(); const l = boxes(e); const a = l.map(look); e.focus({ preventScroll: true, focusVisible: true }); if (document.activeElement !== e) continue; await new Promise((r) => requestAnimationFrame(r)); const b = l.map(look); let best = 0, by = 'nothing';
        l.forEach((n, i) => { const back = behind(n.parentElement || n), inner = behind(n), x = a[i], y = b[i]; const note = (v, what) => { if (v > best) { best = v; by = what; } };
            if (y.outline && JSON.stringify(x.outline) !== JSON.stringify(y.outline)) { const c = over(rgba(y.outline[2]), back); note(y.outline[0] === 'auto' ? 21 : Math.max(ratio(c, back), parseFloat(y.outline[3]) < 0 ? ratio(c, inner) : 0), 'outline ' + y.outline.join(' ')); }
            if (y.border && x.border !== y.border) { const c = over(rgba(y.border), back); note(Math.min(Math.max(ratio(c, back), ratio(c, inner)), 21), 'border ' + y.border); }
            const fresh = y.sh.filter((s) => !x.sh.includes(s)); for (const s of fresh) { const c = /^(rgba?\([^)]*\)|#\w+|\w+)/.exec(s); if (c) note(ratio(over(rgba(c[1]), back), back), 'ring ' + s); } if (x.bg !== y.bg) note(ratio(over(rgba(y.bg), back), over(rgba(x.bg), back)), 'background ' + y.bg); });
        out.push({ name: e.id || (typeof e.className === 'string' ? e.className.split(' ').slice(0, 2).join('.') : '') || e.tagName, kind: e.tagName === 'INPUT' ? 'input:' + e.type : e.tagName.toLowerCase(), best: Math.round(best * 100) / 100, by }); }
    if (document.activeElement) document.activeElement.blur(); return out;
}, sel);
for (const d of list) for (const dark of [false, true]) {
    const s = await open(d, { seed: heavySeed(), dark }); const p = s.page; p.setDefaultTimeout(8000); const where = d + (dark ? ' dark' : ' light'); const take = async (name, sel) => { for (const r of await measure(p, sel)) { if (r.best >= 3) pass++; else { const k = [dark ? 'dark' : 'light', r.kind, r.by, r.best].join(' | '); if (!weak.has(k)) weak.set(k, new Set()); weak.get(k).add(name + ' ' + r.name + ' (' + d + ')'); fail++; } } };
    if (!ONLY.length) for (const page of ['data', 'entry']) { await cleanUp(p); await p.evaluate((x) => window.switchAppPage(x), page); await p.waitForTimeout(300); await take('page ' + page, '#page' + page[0].toUpperCase() + page.slice(1)); if (page === 'data') await take('header', 'header, .app-navbar, .navbar'); }
    for (const [name, go] of RECIPES) { if (ONLY.length && !ONLY.some((x) => name.includes(x))) continue; try { await cleanUp(p); await go(p); await p.waitForTimeout(420); await take(name, '#' + name.split(':')[0]); } catch (e) { console.log('note ' + where + ' ' + name + ' ' + String(e.message || e).split('\n')[0].slice(0, 120)); } }
    await s.ctx.close();
}
for (const [k, v] of [...weak].sort((a, b) => b[1].size - a[1].size)) console.log('WEAK ' + v.size + '× ' + k + ' :: ' + [...v].slice(0, 6).join(' · '));
if (process.env.LAB_OUTFILE) fs.writeFileSync(process.env.LAB_OUTFILE, JSON.stringify([...weak].map(([k, v]) => [k, [...v]]), null, 1)); console.log('TOTAL ringlook ' + E + ' pass=' + pass + ' fail=' + fail); await closeAll(); process.exit(0);
