// Temporary QA lab: keyboard focus of every dialog: Tab circle, visible ring, Escape, press outside, where focus goes after closing. Never merged.
import { DEV, closeAll, modals, open } from './kit.mjs';
import { RECIPES, cleanUp, heavySeed } from './recipes.mjs';
const ENGINE = process.env.LAB_ENGINE || 'chromium'; const list = (process.env.LAB_DEVICES || 'pc-chrome,atab-desk,android').split(',').filter((d) => DEV[d].b === ENGINE); const ONLY = (process.env.LAB_ONLY || '').split(',').filter(Boolean);
const KEEP = ['configModal', 'lookupApiConfigModal', 'sheetImportModal', 'scanRemoveModal', 'batchScanModal', 'ztoListSyncModal', 'ztoPalmSignModal'];
let pass = 0, fail = 0; const bad = (d, n, what, info) => { fail++; console.log('FAIL ' + d + ' | ' + n + ' | ' + what + (info === undefined ? '' : ' :: ' + (typeof info === 'string' ? info : JSON.stringify(info)).slice(0, 420))); };
const ok = (c, d, n, what, info) => { if (c) pass++; else bad(d, n, what, info); };
const where = (p, id) => p.evaluate((i) => { const e = document.activeElement; const m = document.getElementById(i); const nm = (x) => !x || x === document.body ? 'body' : (x.id ? '#' + x.id : x.tagName.toLowerCase() + '.' + String(x.className).split(' ')[0]) + ' «' + (x.textContent || x.placeholder || x.value || '').trim().slice(0, 18) + '»'; const r = e && e.getBoundingClientRect(); const c = e && getComputedStyle(e);
    return { name: nm(e), inside: !!m && !!e && m.contains(e), toast: !!(e && e.closest && e.closest('.toast-container')), text: !!e && (/^(TEXTAREA)$/.test(e.tagName) || (e.tagName === 'INPUT' && !/button|checkbox|radio|file|range|submit/.test(e.type))), seen: !!r && r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth, ring: c ? [c.outlineStyle, c.outlineWidth, c.outlineColor, c.boxShadow, c.borderColor].join('|') : '' }; }, id);
async function run(d) {
    const s = await open(d, { seed: heavySeed() }); const p = s.page; p.setDefaultTimeout(8000); const touch = !!s.dev.touch;
    for (const [name, go] of RECIPES) {
        if (ONLY.length && !ONLY.some((x) => name.includes(x))) continue; const id = name.split(':')[0];
        try {
            await cleanUp(p); await p.evaluate(() => { window.switchAppPage('data'); const b = document.querySelector('.menu-btn, .nav-menu-btn, #navMenuBtn') || document.querySelector('button'); b.focus(); }); await go(p); await p.waitForTimeout(420);
            const start = await where(p, id);
            if (touch && start.inside && start.text) console.log('note ' + d + ' | ' + name + ' | opens with a text field focused (keyboard comes up): ' + start.name);
            const count = await p.evaluate((i) => { const m = document.getElementById(i); return [...m.querySelectorAll('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], summary, [tabindex]:not([tabindex="-1"])')].filter((e) => e.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true })).length; }, id);
            const seen = []; let left = null, hidden = null, noRing = [];
            for (let n = 0; n < Math.min(count + 3, 40); n++) { await p.keyboard.press('Tab'); await p.waitForTimeout(12); const w = await where(p, id); if (!w.inside && !w.toast) { left = left || w.name; } if (w.inside && !w.seen) hidden = hidden || w.name; if (!seen.includes(w.name)) seen.push(w.name); }
            ok(!left, d, name, 'Tab leaves the dialog', left); ok(!hidden, d, name, 'focus goes to something out of sight', hidden);
            const reach = await p.evaluate((i) => { const m = document.getElementById(i); const all = [...m.querySelectorAll('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], summary')].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })); return all.length; }, id);
            if (count <= 37) ok(new Set(seen).size >= Math.min(reach, 1), d, name, 'nothing can be reached with Tab', [seen.length, reach]);
            // ring: compare the focused look with the plain look of the same element
            const rings = await p.evaluate(async (i) => { const m = document.getElementById(i); const out = []; const list = [...m.querySelectorAll('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], summary')].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })).slice(0, 25); const look = (e) => { const c = getComputedStyle(e); const w = e.closest('.trash-search-box'); return [w ? getComputedStyle(w).borderColor + getComputedStyle(w).boxShadow : '', c.outlineStyle === 'none' || c.outlineWidth === '0px' ? '' : c.outlineStyle + c.outlineWidth + c.outlineColor, c.boxShadow, c.borderColor, c.backgroundColor].join('|'); }; for (const e of list) { document.activeElement && document.activeElement.blur(); const a = look(e); e.focus({ preventScroll: true, focusVisible: true }); await new Promise((r) => requestAnimationFrame(r)); const b = look(e); if (a === b && document.activeElement === e) out.push((e.id || e.className || e.tagName) + ' «' + (e.textContent || e.placeholder || '').trim().slice(0, 14) + '»'); } return out; }, id);
            ok(!rings.length, d, name, 'no visible focus ring', rings.slice(0, 5));
            await p.keyboard.press('Shift+Tab'); await p.waitForTimeout(12); const back = await where(p, id); ok(back.inside || back.toast, d, name, 'Shift+Tab leaves the dialog', back.name);
            const no = await p.evaluate((i) => { const m = window.modalMeta(i); return !!(m && m.noDismiss); }, id);
            // press outside
            const outside = await p.evaluate((i) => { const m = document.getElementById(i); const b = m.querySelector('.modal-content').getBoundingClientRect(); for (const [x, y] of [[4, 4], [innerWidth - 4, innerHeight - 4], [b.left / 2, innerHeight / 2], [innerWidth / 2, b.top / 2]]) if (document.elementFromPoint(x, y) === m) return [x, y]; return null; }, id);
            if (outside) { if (touch) await p.touchscreen.tap(outside[0], outside[1]); else await p.mouse.click(outside[0], outside[1]); await p.waitForTimeout(260); const open2 = (await modals(p)).includes(id); const stay = no || KEEP.includes(id); ok(open2 === stay, d, name, stay ? 'press outside closed a dialog that must stay' : 'press outside did not close', await modals(p)); if (!open2) { await cleanUp(p); await go(p); await p.waitForTimeout(350); } }
            else console.log('note ' + d + ' | ' + name + ' | no free place outside to press');
            // Escape
            await p.evaluate(() => { document.activeElement && document.activeElement.blur(); }); await p.keyboard.press('Escape'); await p.waitForTimeout(260); const after = await modals(p); ok(after.includes(id) === no, d, name, no ? 'Escape closed a dialog that must stay' : 'Escape did not close', after);
            if (!after.length) { const w = await where(p, id); const lost = await p.evaluate(() => { const e = document.activeElement; return e && e !== document.body && !e.checkVisibility({ visibilityProperty: true }) ? (e.id || e.className) : ''; }); ok(!lost, d, name, 'focus stays on something hidden after closing', [lost, w.name]); }
        } catch (e) { bad(d, name, 'threw', String(e.message).split('\n')[0]); }
    }
    const errs = s.errors.filter((e) => !/ResizeObserver/.test(e)); ok(!errs.length, d, 'page', 'errors', [...new Set(errs)].slice(0, 4)); await s.ctx.close();
}
const t0 = Date.now(); await Promise.all(list.map((d) => run(d).catch((e) => bad(d, '-', 'device failed', String(e.message)))));
console.log(`TOTAL focus ${ENGINE} pass=${pass} fail=${fail} in ${Math.round((Date.now() - t0) / 1000)} s`); await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 4000))]); process.exit(0);
