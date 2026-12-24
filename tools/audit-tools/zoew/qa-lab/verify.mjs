import { DEV, active, closeAll, modals, open, press, scan, sheet, shot, toasts } from './kit.mjs';
const ENGINE = process.env.LAB_ENGINE; const TAG = process.env.LAB_TAG;
const ALL = ['pc-chrome', 'pc-1920', 'pc-firefox', 'pc-safari', 'iphone', 'iphone-se', 'iphone-land', 'iphone-tab', 'ipad', 'ipad-land', 'android', 'android-sm', 'android-land', 'atab', 'atab-land', 'atab-desk'].filter((n) => DEV[n].b === ENGINE);
const PC = ALL.filter((n) => n.startsWith('pc-'));
const val = (p, id) => p.evaluate((i) => (document.getElementById(i) || {}).value, id);
const shownCode = (p) => p.evaluate(() => { const m = document.getElementById('phoneModal'); return getComputedStyle(m).display === 'none' ? '' : document.getElementById('modalBarcodeText').textContent.trim(); });
const drawers = (p) => p.evaluate(() => [...document.querySelectorAll('.side-drawer.open')].map((d) => d.id));
const topAt = (p) => p.evaluate(() => { const e = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return e && e.closest('.modal') ? e.closest('.modal').id : (e ? e.id || e.className : ''); });
const blur = (p) => p.evaluate(() => document.activeElement && document.activeElement.blur());
// final round: digits, then letters with a hyphen; fast scanner
const C = '762018493357', N = 'KH-8291037465D';
let pass = 0, fail = 0; const held = new Map();
function ok(cond, name, dev, detail = '') { held.get(dev + '|' + held.tag(dev)).push([!!cond, name, dev, detail]); }
held.tags = new Map(); held.tag = (dev) => held.tags.get(dev);
const jobs = [];
const GAPS = `(() => { let last = 0; window.__slow = 0; addEventListener('keydown', (e) => { const g = e.timeStamp - last; last = e.timeStamp; if (g > 45 && g < 110) window.__slow++; }, true); })();`;
function check(devs, name, fn, opt) {
    for (const d of devs) jobs.push({ d, run: async () => {
        for (let go = 1; ; go++) {
            const out = []; held.tags.set(d, name); held.set(d + '|' + name, out); let s, slow = 0;
            try {
                s = await open(d, Object.assign({ rows: 30, init: GAPS }, opt)); s.page.setDefaultTimeout(8000);
                await Promise.race([fn(s, d, name), new Promise((_, no) => setTimeout(() => no(new Error('check timed out')), 40000))]);
                if (s.errors.filter((e) => !/ResizeObserver/.test(e)).length) out.push([false, name + ' page errors', d, s.errors]);
            } catch (e) { out.push([false, name + ' threw', d, String(e.message).split('\n').slice(0, 2)]); }
            if (s) { slow = await s.page.evaluate(() => window.__slow).catch(() => 0); await Promise.race([s.ctx.close(), new Promise((r) => setTimeout(r, 5000))]); }
            if (slow && go < 4 && out.some((x) => !x[0])) { console.log('RETRY ' + d + ' ' + name + ' (test machine paused ' + slow + ' keys)'); continue; }
            for (const [good, n, dev, detail] of out) { if (good) pass++; else fail++; console.log((good ? 'PASS ' : 'FAIL ') + TAG + ' ' + dev + ' | ' + n + (good ? '' : ' :: ' + JSON.stringify(detail))); }
            return;
        }
    } });
}
const entry = async (s) => { await press(s, '#pageTabEntry'); await s.page.waitForTimeout(450); };

check(ALL, 'data page: scan after pressing a button', async (s, d, n) => {
    const box = await s.page.evaluate(() => { const b = [...document.querySelectorAll('#historyTableBody .close-btn')][0]; b.scrollIntoView({ block: 'center' }); b.focus(); return !!b; });
    for (const suffix of ['Enter', 'Tab']) {
        await s.page.evaluate(() => document.querySelector('#historyTableBody .close-btn').focus());
        const before = s.dialogs.length;
        await scan(s.page, C, { suffix }); await s.page.waitForTimeout(350);
        const t = await toasts(s.page);
        ok(box && s.dialogs.length === before && t.some((x) => x.includes(C)), n + ' (' + suffix + ')', d, [s.dialogs, t, await active(s.page)]);
    }
    await s.page.evaluate(() => document.querySelector('#historyTableBody .close-btn').focus()); const n0 = s.dialogs.length;
    await scan(s.page, N, { gap: 0 }); await s.page.keyboard.press('Enter'); await s.page.waitForTimeout(300);
    ok(s.dialogs.length === n0, 'data page: scanner that sends Enter twice', d, s.dialogs);
    await press(s, '#historyTableBody .close-btn'); await s.page.waitForTimeout(300);
    ok(s.dialogs.length > 0 || (await modals(s.page)).length > 0, 'data page: the button itself still works by hand', d, s.dialogs);
});
for (const [btn, id] of [['#navMenuBtn', 'sideDrawer'], ['#navNotifyBtn', 'notifyDrawer']]) {
    check(ALL, 'scan page, ' + id + ' open', async (s, d, n) => {
        await entry(s); await press(s, btn); await s.page.waitForTimeout(500);
        const was = await drawers(s.page);
        if (id === 'sideDrawer') { await press(s, '#drawerGroupHeadConnect'); await s.page.waitForTimeout(300); }
        await scan(s.page, C, { suffix: id === 'sideDrawer' ? 'Enter' : 'Tab' }); await s.page.waitForTimeout(500);
        const t1 = Date.now(); while (Date.now() - t1 < 4000 && await topAt(s.page) !== 'phoneModal') await s.page.waitForTimeout(100);
        const got = [was, await drawers(s.page), await shownCode(s.page), await topAt(s.page), Date.now() - t1];
        if (got[4] > 600) console.log('NOTE ' + d + ' ' + id + ' fade took ' + (got[4] + 500));
        ok(was[0] === id && !got[1].length && got[2] === C && got[3] === 'phoneModal', n, d, got);
    });
}
check(ALL, 'camera reads a parcel while a drawer is open', async (s, d, n) => {
    await entry(s); await press(s, '#navMenuBtn'); await s.page.waitForTimeout(500);
    if (!await s.page.evaluate(() => typeof window.processScannedCode === 'function')) { ok(false, n + ' (no hook)', d); return; }
    await s.page.evaluate((c) => window.processScannedCode(c), C); await s.page.waitForTimeout(300); const under = await shownCode(s.page);
    await s.page.evaluate(() => window.closeSideDrawer()); await s.page.waitForTimeout(400); await s.page.evaluate((c) => window.processScannedCode(c), C); await s.page.waitForTimeout(400);
    ok(under === '' && await shownCode(s.page) === C, n, d, [under, await shownCode(s.page)]);
});
check(ALL, 'leftover text', async (s, d, n) => {
    await entry(s); await s.page.locator('#hwScannerInput').focus(); await s.page.keyboard.type('77', { delay: 140 });
    await s.page.waitForTimeout(2600); await scan(s.page, C, { gap: 3 }); await s.page.waitForTimeout(400);
    ok(await shownCode(s.page) === C, n, d, await shownCode(s.page));
});
check(ALL, 'no suffix: told once, codes stay apart', async (s, d, n) => {
    await entry(s); await scan(s.page, C, { suffix: '', gap: 0 }); await s.page.waitForTimeout(1300);
    const t = (await toasts(s.page)).filter((x) => x.includes(C)).length;
    await s.page.waitForTimeout(1300); await scan(s.page, N, { suffix: '', gap: 0 }); await s.page.waitForTimeout(200);
    const v = await val(s.page, 'hwScannerInput'); ok(t === 1 && v === N, n, d, [t, v]);
    await s.page.keyboard.press('Enter'); await s.page.waitForTimeout(400);
    ok(await shownCode(s.page) === N, n + ' (Enter by hand)', d, await shownCode(s.page));
});
check(ALL, 'batch box, no suffix', async (s, d, n) => {
    await entry(s); await press(s, '#batchScanBtn'); await s.page.waitForTimeout(500); await s.page.locator('#batchBarcodeInput').focus();
    await scan(s.page, C, { suffix: '', gap: 0 }); await s.page.waitForTimeout(2600); await scan(s.page, N, { suffix: '', gap: 0 }); await s.page.waitForTimeout(200);
    const v = await val(s.page, 'batchBarcodeInput'); ok(v === C + '\n' + N, n, d, v);
});
check(ALL, 'normal scans keep working', async (s, d, n) => {
    await entry(s); await blur(s.page);
    await scan(s.page, C, { gap: 0 }); await s.page.keyboard.press('Enter');
    await scan(s.page, N, { gap: 0 }); await s.page.keyboard.press('Enter'); await s.page.waitForTimeout(500);
    const a = [await shownCode(s.page), await val(s.page, 'modalCodInput'), await val(s.page, 'modalPhoneInput'), await val(s.page, 'hwScannerInput')];
    s.page.__acceptDialogs = true; await s.page.locator('#phoneModalCancelBtn').click(); await s.page.waitForTimeout(300); if (await s.page.locator('#askYesBtn').isVisible()) await s.page.locator('#askYesBtn').click(); await s.page.waitForTimeout(900);
    ok(a[0] === C && !a[1] && !a[2] && !a[3] && await shownCode(s.page) === N, n, d, [a, await shownCode(s.page)]);
});
check(ALL, 'dialog open, nothing focused, scanner ends with Tab', async (s, d, n) => {
    await entry(s); await blur(s.page); await scan(s.page, C); await s.page.waitForTimeout(400); await blur(s.page);
    await scan(s.page, N, { suffix: 'Tab' }); await s.page.waitForTimeout(500);
    const t = await toasts(s.page); ok(t.some((x) => x.includes(N) && !x.includes('Enter/Tab')), n, d, t);
});
check(ALL, 'tap on the scan page', async (s, d, n) => {
    await entry(s); await blur(s.page);
    await press(s, '#pageEntry .card-title'); await s.page.waitForTimeout(150); const a = await active(s.page);
    await blur(s.page); await press(s, '#modeLockerBtn'); await s.page.waitForTimeout(200); const b = await active(s.page); await press(s, '#modeParcelBtn'); await s.page.waitForTimeout(200);
    const touch = !!s.dev.touch;
    ok(touch ? a !== '#hwScannerInput' && b !== '#hwScannerInput' : a === '#hwScannerInput' && b === '#hwScannerInput', touch ? n + ' does not focus the box (no keyboard)' : n + ' focuses the box', d, [a, b]);
    await scan(s.page, C); await s.page.waitForTimeout(400); ok(await shownCode(s.page) === C, 'scan after taps', d, await shownCode(s.page));
});
check(ALL, 'typing by hand in the barcode box', async (s, d, n) => {
    await entry(s); await press(s, '#hwScannerInput'); await s.page.waitForTimeout(400);
    await s.page.keyboard.type('66012', { delay: 120 }); await s.page.waitForTimeout(2600); await s.page.keyboard.type('3499', { delay: 120 }); await s.page.keyboard.press('Enter'); await s.page.waitForTimeout(500);
    ok(await shownCode(s.page) === '660123499', n, d, await shownCode(s.page));
});
check(PC.filter((x) => x !== 'pc-safari'), 'date typed in a dialog', async (s, d, n) => {
    await s.page.evaluate(() => window.openModalHelper('ztoListSyncModal')); await s.page.waitForTimeout(400);
    const box = await s.page.locator('#ztoListSyncFrom').boundingBox(); await s.page.locator('#ztoListSyncFrom').click({ position: { x: 14, y: box.height / 2 } });
    await s.page.keyboard.type('12202026', { delay: 130 }); await s.page.waitForTimeout(300);
    ok(await val(s.page, 'ztoListSyncFrom') === '2026-12-20', n, d, await val(s.page, 'ztoListSyncFrom'));
    await s.page.locator('#ztoListSyncModal button').first().focus(); const before = await modals(s.page);
    await scan(s.page, C, { gap: 0 }); await s.page.waitForTimeout(300); ok(JSON.stringify(before) === JSON.stringify(await modals(s.page)) && (await toasts(s.page)).some((x) => x.includes(C)), 'scan in that dialog is refused and told', d, await toasts(s.page));
});
check(PC, 'select text to copy', async (s, d, n) => {
    await entry(s); const b = await s.page.locator('#entryListTableBody tr:nth-child(3) td:nth-child(2)').boundingBox();
    await s.page.mouse.move(b.x + 4, b.y + 10); await s.page.mouse.down(); await s.page.mouse.move(b.x + 95, b.y + 12, { steps: 6 });
    const during = await s.page.evaluate(() => String(getSelection())); await s.page.mouse.up(); await s.page.waitForTimeout(150);
    const after = await s.page.evaluate(() => String(getSelection())); ok(during.length > 3 && after === during, n, d, [during, after]);
    await s.page.mouse.click(b.x + 4, b.y - 30); await s.page.waitForTimeout(200); await scan(s.page, C); await s.page.waitForTimeout(400);
    ok(await shownCode(s.page) === C, 'scan after selecting text', d, await shownCode(s.page));
});
check(PC, 'keyboard: Tab stays in the drawer, Esc closes the menu', async (s, d, n) => {
    for (const [btn, id] of [['#navMenuBtn', 'sideDrawer'], ['#navNotifyBtn', 'notifyDrawer']]) {
        await press(s, btn); await s.page.waitForTimeout(400); const path = [];
        for (let i = 0; i < 14; i++) { await s.page.keyboard.press(i > 10 ? 'Shift+Tab' : 'Tab'); path.push(await s.page.evaluate((x) => !!document.activeElement.closest('#' + x), id)); }
        ok(path.every(Boolean), n + ' ' + id, d, path);
        await s.page.keyboard.press('Escape'); await s.page.waitForTimeout(350); ok(!(await drawers(s.page)).length, 'Esc closes ' + id, d);
    }
    await press(s, '#historyTableBody .row-more-corner > .more-btn'); await s.page.waitForTimeout(300); await s.page.keyboard.press('Escape'); await s.page.waitForTimeout(250);
    ok(await s.page.evaluate(() => !document.getElementById('globalMoreMenu').classList.contains('show')), 'Esc closes the row menu', d);
});
const lanes = ENGINE === 'chromium' ? 4 : 3; const busy = new Set();
await Promise.all(Array.from({ length: lanes }, async () => {
    while (jobs.length) {
        const k = jobs.findIndex((x) => !busy.has(x.d));
        if (k < 0) { await new Promise((r) => setTimeout(r, 100)); continue; }
        const [job] = jobs.splice(k, 1); busy.add(job.d);
        try { await job.run(); } finally { busy.delete(job.d); }
    }
}));
if (ENGINE === 'chromium' && TAG === 'new') {
    const pics = [];
    for (const d of ['android-sm', 'atab', 'pc-chrome']) {
        let s = await open(d, { rows: 30, dark: d === 'atab' }); await s.page.evaluate(() => document.querySelector('#historyTableBody .close-btn').focus());
        await scan(s.page, C); await s.page.waitForTimeout(500); pics.push([d + ' data page scan', await shot(s.page)]);
        await s.page.waitForTimeout(4500); await entry(s); await press(s, '#navMenuBtn'); await s.page.waitForTimeout(400); await scan(s.page, C); await s.page.waitForTimeout(900); pics.push([d + ' scan with menu open', await shot(s.page)]);
        await s.ctx.close(); s = await open(d, { rows: 30 }); await entry(s); await scan(s.page, C, { suffix: '', gap: 0 }); await s.page.waitForTimeout(1500); pics.push([d + ' no Enter', await shot(s.page)]);
        await s.page.waitForTimeout(1500); await scan(s.page, N, { suffix: '', gap: 0 }); await s.page.waitForTimeout(400); pics.push([d + ' leftover replaced', await shot(s.page)]);
        await s.ctx.close();
    }
    await sheet('messages', pics, 4, 340);
}
console.log(`TOTAL ${TAG} ${ENGINE} pass=${pass} fail=${fail}`);
await closeAll(); process.exit(0);
