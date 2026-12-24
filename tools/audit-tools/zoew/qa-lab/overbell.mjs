// Temporary QA lab: a push on the phone is pressed while a dialog is open -> the bell opens on top of it. The bell alone takes the keys, Back, the focus and the scanner; the dialog below keeps its place and its text. Never merged.
import { DEV, closeAll, modals, open, scan, toasts } from './kit.mjs';
import { RECIPES, cleanUp, heavySeed } from './recipes.mjs';
const ENGINE = process.env.LAB_ENGINE || 'chromium'; const list = (process.env.LAB_DEVICES || 'pc-chrome,android,android-sm,atab-land,pc-firefox,pc-safari,iphone,ipad').split(/[,;]/).filter((d) => DEV[d].b === ENGINE); const ONLY = (process.env.LAB_ONLY || '').split(/[,;]/).filter(Boolean); const V = !!process.env.LAB_VERBOSE;
let pass = 0, fail = 0; const count = {}; const ok = (c, d, n, what, info) => { if (c) pass++; else { fail++; count[what] = (count[what] || 0) + 1; if (V || count[what] <= 3) console.log('FAIL ' + d + ' | ' + n + ' | ' + what + (info === undefined ? '' : ' :: ' + (typeof info === 'string' ? info : JSON.stringify(info)).slice(0, 420))); } return c; };
const pressPush = (p) => p.evaluate(() => { const sw = navigator.serviceWorker; if (sw) sw.dispatchEvent(new MessageEvent('message', { data: { type: 'zoew-open-notify' } })); if (!window.uiState.notifyDrawerOpen) window.openNotifyDrawer(); });
const state = (p, id) => p.evaluate((i) => { const m = document.getElementById(i); const bell = document.getElementById('notifyDrawer'); const e = document.activeElement; const x = bell.querySelector('.drawer-close'); const b = x.getBoundingClientRect(); const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    const boxes = [m, ...m.querySelectorAll('*')].filter((y) => y.scrollHeight > y.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(y).overflowY)); const fields = [...m.querySelectorAll('input:not([type="file"]):not([type="hidden"]), textarea, select')].map((f) => (f.type === 'checkbox' || f.type === 'radio' ? f.checked : f.value));
    return { open: bell.getAttribute('aria-hidden') === 'false', top: !!(hit && bell.contains(hit)), inBell: bell.contains(e), inBase: m.contains(e), active: e && (e.id || e.className || e.tagName), tops: boxes.map((y) => Math.round(y.scrollTop)), fields }; }, id);
const wait = async (p, f, ms = 2500) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await p.waitForTimeout(40); } return false; };
async function run(d) {
    const s = await open(d, { seed: heavySeed() }); const p = s.page; p.setDefaultTimeout(8000); const touch = !!s.dev.touch;
    for (const [name, go] of RECIPES) {
        const id = name.split(':')[0]; if (ONLY.length && !ONLY.some((x) => name.includes(x))) continue;
        try {
            await cleanUp(p); await p.evaluate(() => { window.closeSideDrawer(); window.switchAppPage('data'); }); await go(p); await p.waitForTimeout(420); if (!ok((await modals(p)).includes(id), d, name, 'did not open')) continue;
            await p.evaluate((i) => { const m = document.getElementById(i); const f = [...m.querySelectorAll('input, textarea')].find((x) => x.checkVisibility() && !x.disabled && !x.readOnly && /^(text|tel|search|)$/.test(x.type) && !/pin/i.test(x.id)); if (f) { f.focus({ preventScroll: true }); const set = Object.getOwnPropertyDescriptor(f.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set; set.call(f, '0969'); f.dispatchEvent(new Event('input', { bubbles: true })); } }, id); await p.waitForTimeout(260);
            const before = await state(p, id); const same = (n) => JSON.stringify(n.fields) === JSON.stringify(before.fields); const windows = (await modals(p)).join();
            await pressPush(p); await p.waitForTimeout(520); let n = await state(p, id); if (!ok(n.open && n.top, d, name, 'the bell is not on top', n)) continue; ok(!n.inBase, d, name, 'the focus stays in the dialog under the bell', n.active);
            let out = null; for (let i = 0; i < 6; i++) { await p.keyboard.press(i < 4 ? 'Tab' : 'Shift+Tab'); await p.waitForTimeout(15); const w = await state(p, id); if (w.inBase) out = out || w.active; } ok(!out, d, name, 'Tab goes into the dialog under the bell', out);
            await p.keyboard.type('77'); await p.waitForTimeout(60); n = await state(p, id); ok(same(n), d, name, 'typed keys go into the dialog under the bell', [before.fields, n.fields]);
            await scan(p, '77135550001', { gap: 3 }); await p.waitForTimeout(260); n = await state(p, id); ok(same(n), d, name, 'a scan goes into the dialog under the bell', [before.fields, n.fields]); ok((await modals(p)).join() === windows, d, name, 'a scan changed the windows under the bell', [windows, await modals(p)]); if (V) console.log('note  ' + d + ' | ' + name + ' | after a scan: ' + JSON.stringify([n.open, await toasts(p)]));
            if (!n.open) { await pressPush(p); await p.waitForTimeout(420); }
            await p.keyboard.press('Escape'); await p.waitForTimeout(420); n = await state(p, id); const left = (await modals(p)).join(); ok(left === windows, d, name, 'Back closed the dialog under the bell', [windows, left, 'bell open: ' + n.open]); ok(!n.open, d, name, 'Back did not close the bell'); ok(left !== windows || same(n), d, name, 'the dialog lost its text', [before.fields, n.fields]);
            if (n.open) await p.evaluate(() => window.closeSideDrawer()); if (left !== windows) { await p.waitForTimeout(300); continue; }
            await p.waitForTimeout(380); await pressPush(p); await p.waitForTimeout(520); if (touch) await p.touchscreen.tap(6, 200); else await p.mouse.click(6, 200); await p.waitForTimeout(420); n = await state(p, id); ok(!n.open && (await modals(p)).join() === windows && same(n), d, name, 'a tap beside the bell', [n.open, windows, await modals(p)]); await p.waitForTimeout(300);
        } catch (e) { ok(false, d, name, 'threw', String(e.message).split('\n')[0]); }
    }
    const errs = s.errors.filter((e) => !/ResizeObserver/.test(e)); ok(!errs.length, d, 'page', 'errors', [...new Set(errs)].slice(0, 4)); await s.ctx.close();
}
const t0 = Date.now(); await Promise.all(list.map((d) => run(d).catch((e) => ok(false, d, '-', 'device failed', String(e.message)))));
for (const [k, v] of Object.entries(count)) console.log('  ' + v + ' x ' + k);
console.log(`TOTAL overbell ${ENGINE} pass=${pass} fail=${fail} in ${Math.round((Date.now() - t0) / 1000)} s`); await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 4000))]); process.exit(fail ? 1 : 0);
