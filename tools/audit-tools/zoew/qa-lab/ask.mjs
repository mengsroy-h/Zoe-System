// Temporary: ZoeW's own question dialog on every size. Fake data only.
import { DEV, closeAll, modals, open, press, scan, sheet, shot, toasts } from './kit.mjs';
const ENGINE = process.env.LAB_ENGINE;
const ALL = ['pc-chrome', 'pc-1920', 'pc-firefox', 'pc-safari', 'iphone', 'iphone-se', 'iphone-land', 'iphone-tab', 'ipad', 'ipad-land', 'android', 'android-sm', 'android-land', 'atab', 'atab-land', 'atab-desk'].filter((n) => DEV[n].b === ENGINE);
const C = '215906837742', N = 'QXTB-39508R';
let pass = 0, fail = 0; const pics = [];
const state = (p) => p.evaluate(() => { const rows = window.__fakeDump().zoew_scan_history_cod_dod || {}; return { rows: Object.keys(rows).length, closed: Object.values(rows).filter((r) => r && (r.isClosed || Object.values(r.barcodes || {}).some((b) => b && b.isClosed))).length }; });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const asked = async (p) => (await modals(p)).includes('askModal');
const code = (p) => p.evaluate(() => { const m = document.getElementById('phoneModal'); return getComputedStyle(m).display === 'none' ? '' : document.getElementById('modalBarcodeText').textContent.trim(); });
// every part of the dialog must be on screen, on top and big enough for a finger
const fits = (p) => p.evaluate(() => { const box = document.querySelector('#askModal .modal-content').getBoundingClientRect(); const bad = []; const look = getComputedStyle(document.getElementById('askModal')); if (look.opacity !== '1' || look.visibility !== 'visible') bad.push('see-through ' + look.opacity + ' ' + look.visibility);
    if (box.left < 0 || box.right > innerWidth + 0.5 || box.top < -0.5 || box.bottom > innerHeight + 0.5) bad.push('outside ' + [box.left, box.top, box.right, box.bottom].map(Math.round));
    for (const id of ['askYesBtn', 'askCancelBtn']) { const r = document.getElementById(id).getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!top || top.id !== id) bad.push(id + ' covered by ' + (top && (top.id || top.className))); if (r.height < 28 || r.width < 60) bad.push(id + ' small ' + Math.round(r.width) + 'x' + Math.round(r.height)); if (document.getElementById(id).scrollWidth > document.getElementById(id).offsetWidth + 1) bad.push(id + ' text cut ' + document.getElementById(id).scrollWidth + '>' + Math.round(r.width) + ' vs ' + document.getElementById(id).offsetWidth); }
    return bad; });
async function run(d) {
    const ok = (cond, name, detail = '') => { if (cond) pass++; else fail++; console.log((cond ? 'PASS ' : 'FAIL ') + d + ' | ' + name + (cond ? '' : ' :: ' + JSON.stringify(detail))); };
    const s = await open(d, { rows: 12, dark: d === 'atab' || d === 'iphone-se' }); const p = s.page; p.setDefaultTimeout(8000);
    const openers = {
        'close row': () => press(s, '#historyTableBody .is-close-action'),
        'delete row': async () => { await press(s, '#historyTableBody .row-more-corner > .more-btn'); await p.waitForTimeout(350); await press(s, '#globalMoreMenu button:has-text("លុប")'); }
    };
    for (const [name, go] of Object.entries(openers)) {
        const before = await state(p);
        await go(); await p.waitForFunction(() => { const m = document.getElementById('askModal'); return getComputedStyle(m).display !== 'none' && getComputedStyle(m).opacity === '1'; }, null, { timeout: 6000 }).catch(() => {}); await p.waitForTimeout(300);
        ok(await asked(p) && !s.dialogs.length, name + ': own dialog, no browser dialog', [await modals(p), s.dialogs]);
        const bad = await fits(p); ok(!bad.length, name + ': on screen, on top, finger size', bad);
        if (['pc-chrome', 'android-sm', 'android-land', 'atab', 'iphone-se', 'iphone-land', 'ipad', 'pc-firefox', 'pc-safari'].includes(d)) { pics.push([d + ' ' + name, await shot(p)]); if (d === 'pc-safari') { await p.waitForTimeout(400); pics.push([d + ' ' + name + ' again', await shot(p)]); } }
        for (const suffix of ['Enter', 'Tab']) { await scan(p, C, { suffix }); await p.waitForTimeout(350); }
        ok(await asked(p) && same(before, await state(p)) && (await toasts(p)).some((x) => x.includes('ស្កេន')), name + ': a scan does not answer', [await asked(p), before, await state(p), await toasts(p)]);
        await press(s, '#askCancelBtn'); await p.waitForTimeout(350);
        ok(!await asked(p) && same(before, await state(p)), name + ': go back changes nothing', await state(p));
        await go(); await p.waitForTimeout(350); await p.keyboard.press('Enter'); await p.waitForTimeout(350);
        ok(!await asked(p) && same(before, await state(p)), name + ': Enter by hand goes back', [await asked(p), await state(p)]);
        await go(); await p.waitForTimeout(350); if (s.dev.touch) await p.touchscreen.tap(4, 4); else await p.mouse.click(4, 4); await p.waitForTimeout(350);
        ok(!await asked(p) && same(before, await state(p)), name + ': press outside goes back', [await asked(p), await state(p)]);
        await go(); await p.waitForTimeout(350); await press(s, '#askYesBtn'); await p.waitForTimeout(1300);
        const after = await state(p); ok(name === 'close row' ? after.closed === before.closed + 1 : after.rows === before.rows - 1, name + ': the button does it once', [before, after]);
    }
    await press(s, '#pageTabEntry'); await p.waitForTimeout(500); await scan(p, C); await p.waitForTimeout(600);
    await press(s, '#phoneModalCloseX'); await p.waitForTimeout(1200);
    const bad = await fits(p); ok(await asked(p) && !bad.length, 'drop parcel: dialog above the parcel dialog', [await modals(p), bad]);
    if (['pc-chrome', 'android-sm', 'iphone', 'ipad'].includes(d)) pics.push([d + ' drop parcel', await shot(p)]);
    await scan(p, N); await p.waitForTimeout(400); ok(await asked(p) && await code(p) === C, 'drop parcel: the next scan waits, first parcel stays', [await modals(p), await code(p)]);
    await p.keyboard.press('Escape'); await p.waitForTimeout(350); ok(!await asked(p) && await code(p) === C, 'drop parcel: Escape goes back to the parcel', [await modals(p), await code(p)]);
    await press(s, '#phoneModalCloseX'); await p.waitForTimeout(400); await press(s, '#askYesBtn'); await p.waitForTimeout(900);
    ok(await code(p) === N, 'drop parcel: yes drops it and opens the next one', await code(p));
    ok(!s.dialogs.length && !s.errors.filter((e) => !/ResizeObserver/.test(e)).length, 'no browser dialog, no page error', [s.dialogs, s.errors]);
    await Promise.race([s.ctx.close(), new Promise((r) => setTimeout(r, 4000))]);
}
const list = ALL.slice(); await Promise.all([0, 1, 2].map(async () => { while (list.length) { const d = list.shift(); try { await run(d); } catch (e) { fail++; console.log('FAIL ' + d + ' threw :: ' + String(e.message).split('\n').slice(0, 2).join(' ')); } } }));
await sheet('ask-' + ENGINE, pics, 4, 330);
console.log(`TOTAL ask ${ENGINE} pass=${pass} fail=${fail}`);
await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 5000))]); process.exit(0);
