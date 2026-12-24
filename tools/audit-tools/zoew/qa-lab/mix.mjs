// Temporary QA lab: the question box together with a scanner, Back, rotation, another device and a second box. Fake data only, never merged.
import { active, modals, scan, step, toasts } from './kit.mjs';
import { call, device, rows, sleep, startWorld, stopWorld, tap, until, visible, world } from './world.mjs';
const E = process.env.LAB_ENGINE || 'chromium';
const NAMES = { chromium: ['android', 'atab', 'pc-chrome'], webkit: ['iphone', 'ipad', 'pc-safari'], firefox: ['pc-firefox'] }[E];
let pass = 0, fail = 0; const ok = (c, name, info) => { if (c) { pass++; console.log('ok    ' + name); } else { fail++; console.log('FAIL  ' + name + ' :: ' + JSON.stringify(info === undefined ? '' : info).slice(0, 700)); } };
const REC = () => { window.__t = []; new MutationObserver(() => { document.querySelectorAll('.toast-container > *').forEach((e) => { const x = e.textContent.trim(); if (window.__t[window.__t.length - 1] !== x) window.__t.push(x); }); }).observe(document, { childList: true, subtree: true, characterData: true });
    window.__labBack = false; addEventListener('keydown', (e) => { if (window.__labBack) e.stopImmediatePropagation(); }, true); };
const back = async (s) => { await s.page.evaluate(() => { window.__labBack = true; }); await s.page.keyboard.press('Escape'); await s.page.evaluate(() => { window.__labBack = false; }); await sleep(450); };
const said = (s) => s.page.evaluate(() => window.__t.splice(0));
await startWorld(); let n = Number(process.env.LAB_SEED || 1) * 1000;
await world.query('select private.zoe_admin_restore_policy_write_v1($1, $2, $3, $4, 1)', [world.tenant, '200001', 'local', world.fake.url]).then(() => console.log('restore policy set'), (e) => console.log('!! restore policy ' + e.message));
const near = (x, y) => Math.abs(x - y) < 0.001; const dayBook = async () => { const d = Object.values(await world.root('zoew_daily_revenue_cod_dod'))[0] || {}; const m = Object.values(await world.root('zoew_monthly_revenue_cod_dod'))[0] || {}; return [Number(d.codDollar || 0), Number(m.codDollar || 0)]; };
const code = () => '7717' + String(40000000 + (++n) * 19);
const add = async (s, phone) => { const c = code(); await call(s, 'switchAppPage', 'entry'); await call(s, 'setEntryScanMode', 'parcel'); await sleep(350); await scan(s.page, c); await until(() => visible(s, 'phoneModal'), 6000); await s.page.fill('#modalPhoneInput', phone); await s.page.fill('#modalCodInput', '2.5'); await tap(s, '#phoneModalConfirmBtn'); await until(async () => (await rows(s)).some((r) => r.codes.some((x) => x.replace('*', '') === c)), 15000); await until(async () => !(await visible(s, 'phoneModal')), 6000); const r = (await rows(s)).find((x) => x.codes.some((y) => y.replace('*', '') === c)); return { c, id: r && r.id }; };
const closed = async (s, c) => { const r = (await rows(s)).find((x) => x.codes.some((y) => y.replace('*', '') === c)); return r ? r.codes.includes(c + '*') || r.closed : null; };
const phoneNo = () => '09' + String(61000000 + (++n) * 7);
for (const name of NAMES) {
    const s = await device(name, { user: 'sokha', init: REC }); const p = s.page; const isAndroid = /^a/.test(name);
    await step(name + ': a scan while the close question is up', async () => {
        const x = await add(s, phoneNo()); await call(s, 'switchAppPage', 'data'); await sleep(400); await said(s);
        await p.evaluate((id) => { window.toggleCloseStatus(id); }, x.id); ok(await until(() => visible(s, 'askModal'), 5000), 'question is up'); const y = code(); await scan(p, y); await sleep(700);
        ok(await visible(s, 'askModal') && await closed(s, x.c) === false, 'the scan answers nothing', [await modals(p), await closed(s, x.c)]); const t = await said(s); ok(t.some((q) => q.includes(y)) || t.length > 0, 'the scan is told', t);
        if (isAndroid) { await back(s); ok(!(await visible(s, 'askModal')) && await closed(s, x.c) === false && await p.evaluate(() => window.uiState.currentAppPage) === 'data', 'Back answers no and stays in the app', [await modals(p), await closed(s, x.c)]); }
        else { await p.keyboard.press('Escape'); await sleep(450); ok(!(await visible(s, 'askModal')) && await closed(s, x.c) === false, 'Escape answers no', [await modals(p)]); }
        // the question again, the screen turns, then yes
        await p.evaluate((id) => { window.toggleCloseStatus(id); }, x.id); await until(() => visible(s, 'askModal'), 5000); await p.setViewportSize({ width: s.dev.h, height: s.dev.w }); await sleep(600);
        const fit = await p.evaluate(() => { const r = document.querySelector('#askModal .modal-content').getBoundingClientRect(); const b = document.getElementById('askYesBtn').getBoundingClientRect(); return [r.top >= 0, r.bottom <= innerHeight + 1, r.left >= 0, r.right <= innerWidth + 1, b.bottom <= innerHeight + 1]; }); ok(fit.every(Boolean), 'turned: the whole question is on the screen', fit);
        await tap(s, '#askYesBtn'); ok(await until(async () => (await closed(s, x.c)) === true, 12000), 'yes closes it one time', await said(s)); await p.setViewportSize({ width: s.dev.w, height: s.dev.h }); await sleep(400);
    });
    await step(name + ': a parcel being typed, then a scan, Back and the second question', async () => {
        await call(s, 'switchAppPage', 'entry'); await sleep(350); const c1 = code(), c2 = code(); await scan(p, c1); await until(() => visible(s, 'phoneModal'), 6000); await p.fill('#modalPhoneInput', '0961234567'); await p.fill('#modalCodInput', '7.25'); await said(s);
        await scan(p, c2); await sleep(600); const v = await p.evaluate(() => [document.getElementById('modalPhoneInput').value, document.getElementById('modalCodInput').value, window.scanState.pendingBarcode]); ok(v[0] === '0961234567' && v[1] === '7.25' && v[2] === c1, 'the second scan changes nothing in the box', v);
        if (isAndroid) { await back(s); await back(s); const w = await p.evaluate(() => [document.getElementById('modalPhoneInput').value, document.getElementById('modalCodInput').value]); ok(await visible(s, 'phoneModal') && w[0] === '0961234567' && w[1] === '7.25', 'Back twice: the box and the numbers stay', [await modals(p), w]); }
        await tap(s, '#phoneModalCloseX'); await until(() => visible(s, 'askModal'), 3000); console.log('  asked ' + JSON.stringify(await modals(p)));
        if (await visible(s, 'askModal')) { if (isAndroid) await back(s); else await p.keyboard.press('Escape'); await sleep(400); ok(await visible(s, 'phoneModal') && !(await visible(s, 'askModal')), 'no: the parcel box is still there', await modals(p)); }
        await tap(s, '#phoneModalConfirmBtn'); ok(await until(async () => (await rows(s)).some((r) => r.codes.some((q) => q.startsWith(c1))), 15000), 'and it can be saved', await said(s));
        // what was scanned while the box was open
        await sleep(900); console.log('  after saving ' + JSON.stringify([await modals(p), await p.evaluate(() => window.scanState.pendingBarcode), await said(s)]).slice(0, 400)); if (await visible(s, 'phoneModal')) { ok(await p.evaluate(() => window.scanState.pendingBarcode) === c2, 'the waiting scan opens next'); await call(s, 'closeModal', 'phoneModal'); await p.evaluate(() => { window.scanState.pendingBarcode = ''; }); }
    });
    await step(name + ': another device deletes the row while the question is up', async () => {
        const x = await add(s, phoneNo()); await call(s, 'switchAppPage', 'data'); const o = await device(NAMES[NAMES.length - 1], { user: 'dara', init: REC }); await until(async () => (await rows(o)).some((r) => r.id === x.id), 75000); await call(o, 'switchAppPage', 'data'); await sleep(300);
        await p.evaluate((id) => { window.toggleCloseStatus(id); }, x.id); await until(() => visible(s, 'askModal'), 5000); await o.page.evaluate((id) => { window.deleteSingleItem(id); }, x.id); await until(() => visible(o, 'askModal'), 5000); await tap(o, '#askYesBtn'); const t0 = Date.now();
        const db = await until(async () => !(await world.root('zoew_scan_history_cod_dod'))[x.id], 45000); const gone = await until(async () => !(await rows(s)).some((r) => r.id === x.id), 75000); console.log('  gone in the book ' + db + ' ms, here after ' + (Date.now() - t0) + ' ms ' + JSON.stringify([await said(o), await p.evaluate(() => [document.visibilityState, window.firebaseState.isDatabaseConnected])]));
        ok(gone, 'the row is gone here too', await rows(s)); await said(s); await tap(s, '#askYesBtn').catch(() => {}); await sleep(1500); const t = await said(s); const h = await world.root('zoew_scan_history_cod_dod');
        ok(!h[x.id] && !(await visible(s, 'askModal')), 'yes on a row that is gone brings nothing back', [Object.keys(h).includes(x.id), t]); ok(t.some((q) => /⚠️/.test(q)), 'and it is told', t); await o.ctx.close();
    });
    await step(name + ': delete here, restore on the other device', async () => {
        const x = await add(s, phoneNo()); await call(s, 'switchAppPage', 'data'); await sleep(300); const before = await dayBook(); await p.evaluate((id) => { window.deleteSingleItem(id); }, x.id); await until(() => visible(s, 'askModal'), 5000); await tap(s, '#askYesBtn'); ok(await until(async () => !(await rows(s)).some((r) => r.id === x.id), 15000), 'deleted', await said(s));
        const mid = await dayBook(); const o = await device(NAMES[NAMES.length - 1], { user: 'dara', init: REC }); await call(o, 'openRecentlyDeletedModal'); const row = o.page.locator('#deletedTableBody tr', { hasText: x.c }).first(); await until(() => row.isVisible(), 45000); await until(async () => { await row.locator('button:has-text("🔄")').first().click({ timeout: 2000 }); return visible(o, 'restoreWarningModal'); }, 9000); await said(o); await tap(o, '#restoreConfirmBtn');
        const back1 = await until(async () => Object.values(await world.root('zoew_scan_history_cod_dod')).some((r) => Object.values(r.barcodes || {}).some((b) => b.code === x.c)), 20000); await sleep(700); ok(back1, 'restored in the book', [await said(o), await modals(o.page)]); const after = await dayBook();
        ok(near(after[0], before[0]) && near(after[1], before[1]), 'the money of the day and the month is as before the delete', [before, mid, after]); ok(await until(async () => (await rows(s)).some((r) => r.codes.some((q) => q.startsWith(x.c))), 45000), 'the first device has it again'); ok(!o.errors.length && !o.dialogs.length, 'no error on the other device', [o.errors, o.dialogs]); await o.ctx.close();
    });
    await step(name + ': the scan page after all of it', async () => {
        await call(s, 'switchAppPage', 'entry'); await sleep(350); await p.evaluate(() => { const e = document.activeElement; if (e && e !== document.body) e.blur(); }); const c = code(); await scan(p, c); ok(await until(async () => await p.evaluate((q) => window.scanState.pendingBarcode === q, c), 4000), 'a scan opens its box', [await modals(p), await active(p), await said(s)]);
        ok(!s.errors.filter((q) => !/ResizeObserver/.test(q)).length, 'no page error', s.errors.slice(0, 4)); ok(!s.dialogs.length, 'no dialog of the browser', s.dialogs.slice(0, 3));
    });
    await s.ctx.close();
}
console.log(`TOTAL mix ${E} pass=${pass} fail=${fail}`); await stopWorld(); process.exit(0);
