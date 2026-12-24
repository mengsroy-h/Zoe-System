// Temporary QA lab: a phone in use goes from the live version to the new one. Fake data only, never merged.
import path from 'node:path';
import { active, modals, scan, step, toasts } from './kit.mjs';
import { call, device, REPO, rows, sleep, startWorld, stopWorld, tap, until, visible, world } from './world.mjs';
const E = process.env.LAB_ENGINE || 'chromium';
const EVERY = { chromium: ['android', 'atab', 'pc-chrome'], webkit: ['iphone', 'ipad'], firefox: ['pc-firefox'] }[E]; const NAMES = process.env.LAB_DEV ? EVERY.filter((x) => process.env.LAB_DEV.split(',').includes(x)) : EVERY;
const OLD = path.join(REPO, 'ZoeW/lab-old'), NEW = path.join(REPO, 'ZoeW/lab-dist');
let pass = 0, fail = 0; const ok = (c, name, info) => { if (c) { pass++; console.log('ok    ' + name); } else { fail++; console.log('FAIL  ' + name + ' :: ' + JSON.stringify(info === undefined ? '' : info).slice(0, 900)); } };
await startWorld(); let n = Number(process.env.LAB_SEED || 1) * 1000;
const code = () => '7718' + String(40000000 + (++n) * 19); const phoneNo = () => '09' + String(61000000 + (++n) * 7);
const near = (x, y) => Math.abs(x - y) < 0.001; const book = async () => { const d = Object.values(await world.root('zoew_daily_revenue_cod_dod'))[0] || {}; return Number(d.codDollar || 0); };
const has = async (s, c) => (await rows(s)).some((r) => r.codes.some((q) => q.replace('*', '') === c));
const closed = async (s, c) => { const r = (await rows(s)).find((x) => x.codes.some((y) => y.replace('*', '') === c)); return r ? r.codes.includes(c + '*') || r.closed : null; };
const dbClosed = async (c) => { for (const r of Object.values(await world.root('zoew_scan_history_cod_dod'))) for (const b of Object.values(r.barcodes || {})) if (b.code === c) return !!(b.isClosed || r.isClosed); return null; };
const version = async (s) => { const t = await s.page.evaluate(() => (window.viewState && window.viewState.appVersionLabel) || document.body.textContent.match(/2\.50\.\d+/)?.[0] || ''); return (String(t).match(/2\.50\.\d+/) || [''])[0]; };
const caches = (s) => s.page.evaluate(async () => (await window.caches.keys()).filter((k) => k.startsWith('zoew-')).sort());
const store = (s) => s.page.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } return o; });
const ready = (s, ms = 60000) => until(() => s.page.evaluate(() => window.firebaseState && window.firebaseState.isDatabaseConnected && window.firebaseState.isDatabaseInitialized && Array.isArray(window.scanHistory)), ms);
const type = async (s, c, phone, cod) => { await call(s, 'switchAppPage', 'entry'); await call(s, 'setEntryScanMode', 'parcel'); await sleep(350); await scan(s.page, c); if (!await until(() => visible(s, 'phoneModal'), 6000)) return false; await s.page.fill('#modalPhoneInput', phone); await s.page.fill('#modalCodInput', cod); return true; };
const save = async (s, c) => { await tap(s, '#phoneModalConfirmBtn'); return until(() => has(s, c), 20000); };
const yes = async (s) => { if (await until(() => visible(s, 'askModal'), 5000)) await tap(s, '#askYesBtn'); };
const line = async (s, on) => { world.offline = !on; world.fake.setMode(on ? 'ok' : 'down'); if (E === 'chromium') await s.ctx.setOffline(!on); };
let want = 0;
for (const name of NAMES) {
    let s, o; const A = code(), B = code(), C = code(), D = code(), F = code(), G = code();
    world.dist = OLD;
    await step(name + ': a day begun on the live version', async () => {
        s = await device(name, { user: 'sokha', sw: 'allow', full: E === 'chromium' }); o = await device(EVERY[EVERY.length - 1], { user: 'dara' });
        ok(await until(() => s.page.evaluate(() => !!navigator.serviceWorker.controller), 40000), 'the live version is kept on the device', await s.page.evaluate(() => !!navigator.serviceWorker)); await sleep(800);
        const v = await version(s); ok(v === '2.50.300', 'starts on the live version', v); console.log('  caches ' + JSON.stringify(await caches(s))); ok(!(await s.page.locator('#zoeUpdateBanner').isVisible()), 'no update line on a first visit');
        for (const c of [A, B]) { ok(await type(s, c, phoneNo(), '2.5') && await save(s, c), 'saved ' + c, [await modals(s.page), await toasts(s.page)]); want += 2.5; }
        ok(await until(async () => await has(o, A) && await has(o, B), 75000), 'the other device has both');
        await s.page.evaluate(() => { localStorage.setItem('zoe_active_locker', 'B7'); window.__mark = 'same page'; });
    });
    await step(name + ': the new version comes out while a parcel is being typed', async () => {
        ok(await type(s, C, '0961234567', '7.25'), 'the parcel box is open'); const f0 = await active(s.page);
        world.dist = NEW; await s.page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()).then(() => true));
        ok(await until(() => s.page.locator('#zoeUpdateBanner').isVisible(), 60000), 'the update line shows', await caches(s)); await sleep(700);
        const st = await s.page.evaluate(() => [window.__mark, document.getElementById('modalPhoneInput').value, document.getElementById('modalCodInput').value]); ok(st[0] === 'same page' && st[1] === '0961234567' && st[2] === '7.25' && await visible(s, 'phoneModal'), 'nothing reloads by itself and the numbers stay', st); console.log('  focus ' + JSON.stringify([f0, await active(s.page)]));
        const box = await s.page.evaluate(() => { const a = document.getElementById('phoneModalConfirmBtn').getBoundingClientRect(); const e = document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2); return [!!(e && e.closest('#phoneModalConfirmBtn')), Math.round(a.top), innerHeight]; }); ok(box[0], 'the save button is not covered', box);
        ok(await save(s, C), 'the old page still saves it', [await toasts(s.page), s.errors]); want += 7.25; ok(await version(s) === '2.50.300', 'still the old page');
    });
    await step(name + ': closed with no line, then Refresh', async () => {
        await call(s, 'switchAppPage', 'data'); await sleep(400); const id = (await rows(s)).find((r) => r.codes.some((c) => c.startsWith(A))).id;
        await line(s, false); await sleep(500); await s.page.evaluate((x) => { window.toggleCloseStatus(x); }, id); await yes(s); await sleep(1500); console.log('  offline close ' + JSON.stringify([await closed(s, A), await toasts(s.page)]));
        const before = await store(s); if (!(await s.page.locator('#zoeUpdateBanner').isVisible())) console.log('  (line hidden)');
        // the page is opened again without a line: the new version must already be on the device
        await s.page.reload({ waitUntil: 'load' }).catch((e) => console.log('  reload ' + String(e.message).split('\n')[0])); await sleep(2500);
        const v = await version(s); ok(v === '2.50.301', 'opens as the new version even with no line', [v, await s.page.evaluate(() => document.body.innerText.slice(0, 160))]);
        await line(s, true); ok(await ready(s), 'connects again, still signed in', [await modals(s.page), await toasts(s.page)]); ok(!(await visible(s, 'loginModal')), 'no sign-in box');
        const after = await store(s); const lost = Object.keys(before).filter((k) => !(k in after)); const changed = Object.keys(before).filter((k) => k in after && after[k] !== before[k]); console.log('  kept ' + Object.keys(before).length + ' lost ' + JSON.stringify(lost) + ' changed ' + JSON.stringify(changed) + ' new ' + JSON.stringify(Object.keys(after).filter((k) => !(k in before))));
        ok(after.zoe_active_locker === 'B7', 'the locker is kept', after.zoe_active_locker); ok(JSON.stringify(await caches(s)) === '["zoew-v565"]', 'only the new copy is kept on the device', await caches(s));
        const done = await until(async () => await dbClosed(A) === true, 45000); const state = [await dbClosed(A), await closed(s, A)]; console.log('  close after the update ' + JSON.stringify([done, state])); ok(state[0] === state[1], 'the row says the same here and in the book', state);
        if (state[0] !== true) { await call(s, 'switchAppPage', 'data'); await sleep(400); await s.page.evaluate((x) => { window.toggleCloseStatus(x); }, id); await yes(s); ok(await until(async () => await dbClosed(A) === true, 20000), 'and it can be closed now', await toasts(s.page)); }
        for (const c of [A, B, C]) ok(await until(() => has(s, c), 20000), 'still there ' + c); ok(near(await book(), want), 'the money is the same', [await book(), want]);
    });
    await step(name + ': new version here, old version on the other device', async () => {
        ok(await version(o) === '2.50.300', 'the other device still runs the old page', await version(o));
        ok(await type(s, D, phoneNo(), '1.5') && await save(s, D), 'new saves', await toasts(s.page)); want += 1.5; ok(await type(o, F, phoneNo(), '3') && await save(o, F), 'old saves', await toasts(o.page)); want += 3;
        ok(await until(async () => await has(o, D) && await has(s, F), 75000), 'each sees the other'); await sleep(500);
        await call(o, 'switchAppPage', 'data'); await sleep(300); const id = (await rows(o)).find((r) => r.codes.some((c) => c.startsWith(D))).id; await o.page.evaluate((x) => { window.toggleCloseStatus(x); }, id); await yes(o); ok(await until(async () => await closed(s, D) === true, 75000), 'closed by the old page, seen by the new one', await toasts(o.page));
        await call(s, 'switchAppPage', 'data'); await sleep(300); const id2 = (await rows(s)).find((r) => r.codes.some((c) => c.startsWith(F))).id; await s.page.evaluate((x) => { window.deleteSingleItem(x); }, id2); await yes(s); ok(await until(async () => !(await has(o, F)), 75000), 'deleted by the new page, gone on the old one', await toasts(s.page)); want = await book(); console.log('  book ' + want);
        // Safari reports a request that fails without a line as a page error; Chrome and Firefox do not. The script itself did not fail, so it is only shown.
        const net = [s, o].flatMap((x) => x.errors.filter((e) => /^Response served by service worker is an error/.test(e))); if (net.length) console.log('  without a line: ' + JSON.stringify(net) + ' ' + JSON.stringify((s.failed || []).slice(-6)));
        const real = [s, o].map((x) => x.errors.filter((e) => !(E === 'webkit' && /^Response served by service worker is an error/.test(e)))); ok(!real[0].length && !real[1].length, 'no page error', real.map((x) => x.slice(0, 3)));
    });
    await step(name + ': the new things work after the update', async () => {
        await call(s, 'switchAppPage', 'entry'); await sleep(400); if (s.dev.w < 992) { const up = await s.page.evaluate(() => { const l = document.querySelector('.page-side'); return !!l; }); console.log('  panel ' + up); }
        ok(await type(s, G, phoneNo(), '1') && await save(s, G), 'a scan is saved', await toasts(s.page)); want += 1;
        await s.page.reload({ waitUntil: 'load' }); ok(await ready(s), 'opened again'); await sleep(1500); ok(await version(s) === '2.50.301' && !(await s.page.locator('#zoeUpdateBanner').isVisible()), 'stays on the new version with no update line', await version(s)); ok(await until(() => has(s, G), 20000), 'and the parcel is there'); ok(!s.dialogs.length, 'no dialog of the browser', s.dialogs.slice(0, 3));
    });
    await s?.ctx.close(); await o?.ctx.close();
}
console.log(`TOTAL upgrade ${E} pass=${pass} fail=${fail}`); await stopWorld(); process.exit(0);
