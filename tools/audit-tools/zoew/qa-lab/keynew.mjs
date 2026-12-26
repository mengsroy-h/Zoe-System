// keynew.mjs : «🔒 ចាក់សោពេលបើក App» on — an answer of ZTO is on its way, the app locks, the person types the same PIN: is the answer used?
//   LAB_DEVICES=android,pc-chrome node keynew.mjs
import { modals, scan, shot, toasts } from './kit.mjs';
import { call, device, drawer, PIN, pinIfAsked, PROXY_KEY, rows, sleep, startWorld, stopWorld, tap, until, visible, zto } from './world.mjs';
const SHOTS = process.env.LAB_SHOTS || ''; let pass = 0, fail = 0; const check = (ok, what, got) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + what + (ok ? '' : ' :: ' + JSON.stringify(got).slice(0, 900))); };
await startWorld(); const DEVS = (process.env.LAB_DEVICES || 'android').split(',');
for (const d of DEVS) {
    const n = (t) => d + ' | ' + t; const s = await device(d, { user: 'sokha' }); const p = s.page; const at = DEVS.indexOf(d);
    const hide = (v) => p.evaluate((h) => { Object.defineProperty(document, 'hidden', { get: () => h, configurable: true }); Object.defineProperty(document, 'visibilityState', { get: () => (h ? 'hidden' : 'visible'), configurable: true }); document.dispatchEvent(new Event('visibilitychange')); if (!h) window.dispatchEvent(new Event('focus')); }, v);
    const away = async (stay = 0, again = false) => { await hide(true); await sleep(400); await hide(false); if (again) { await sleep(300); await hide(true); await sleep(400); await hide(false); } if (stay) await sleep(stay); const asked = await until(() => p.evaluate(() => window.securityState.appIsLocked), 3000); await p.fill('#appLockPinInput', PIN); await p.keyboard.press('Enter'); const open = await until(() => p.evaluate(() => !window.securityState.appIsLocked), 8000); check(asked && open, n('the PIN was asked and opens the app')); return Date.now(); };
    await drawer(s, 'API ស្វែងរកអតិថិជន'); await pinIfAsked(s); await until(() => visible(s, 'lookupApiConfigModal'), 8000); await p.fill('#ztoPalmUsernameInput', 'lab-operator'); await p.fill('#ztoPalmPasswordInput', 'lab-pass'); if (!await p.locator('#ztoPalmProxyKeyInput').isVisible()) { await p.locator('details.lkp-proxy-key summary').click(); await sleep(500); } await p.fill('#ztoPalmProxyKeyInput', PROXY_KEY); await tap(s, '.lkp-login-form button[type=submit]'); await until(async () => /✅/.test(await p.locator('.lookup-status').first().textContent()), 15000); await call(s, 'closeModal', 'lookupApiConfigModal'); await sleep(400);
    await p.evaluate(() => { window.localStorage.setItem('zoew_app_lock_v1', '1'); if (window.setAppLockPref) window.setAppLockPref(true); });
    const C = (i) => '7715' + (1 + at) + String(i).padStart(7, '0');
    // 1. the queue «📥»
    await call(s, 'switchAppPage', 'entry'); await sleep(300); zto.add(C(1), { phone: '0965550001', cod: 1 }); zto.delay = (b) => (b.includes(C(1)) ? 2500 : 0); await scan(p, C(1)); await until(() => p.evaluate((c) => (window.scanQueueState.rows || []).some((r) => r.code === c && r.state === 'looking'), C(1)), 5000); await sleep(300);
    let t = await away(); const said = []; const got = await until(async () => { const r = await p.evaluate((c) => { const x = (window.scanQueueState.rows || []).find((y) => y.code === c); return x ? [x.state, x.note] : null; }, C(1)); if (r && JSON.stringify(said.at(-1)) !== JSON.stringify(r)) said.push(r); return r && r[0] === 'found'; }, 40000, 100); console.log('  queue: ' + (Date.now() - t) + ' ms after the PIN · ' + JSON.stringify(said));
    check(got && !said.some((x) => /កំណត់ឡើងវិញ/.test(x[1])), n('queue «📥»: the answer is used, nothing false is said'), said); zto.delay = 0;
    // 2. «🔎 មើលលេខ»
    await tap(s, '#modePhoneBtn'); await sleep(500); zto.add(C(2), { phone: '0965550002', cod: 2 }); zto.delay = (b) => (b.includes(C(2)) ? 2500 : 0); await scan(p, C(2)); await sleep(500); t = await away(); let v; const seen = [];
    const ok = await until(async () => { v = await p.evaluate(() => document.getElementById('phoneViewCurrent')?.innerText.replace(/\s+/g, ' ').trim()); if (v && seen.at(-1) !== v) seen.push(v); return /0965550002/.test(v || ''); }, 15000, 100); console.log('  phone view: ' + JSON.stringify(seen)); if (SHOTS) await shot(p, { path: SHOTS + '/keynew-' + d + '-phone.jpg' }).catch(() => {}); check(ok, n('«🔎»: the number comes after the PIN'), seen); zto.delay = 0;
    // 3. a Sign job on its way
    const toSign = async (code, phone, cod) => {
    await tap(s, '#modeParcelBtn').catch(() => {}); await sleep(400); zto.add(code, { phone: phone, cod }); await scan(p, code); await until(() => p.evaluate((xs) => xs.every((c) => (window.scanQueueState.rows || []).some((r) => r.code === c && r.state === 'found')), [code]), 15000); await tap(s, '#scanQueueStrip .scan-queue-go'); await until(async () => (await rows(s)).some((r) => r.codes.includes(code)), 20000);
        const id = (await rows(s)).find((r) => r.codes.includes(code)).id; await call(s, 'openZtoPalmSign', id); await until(() => visible(s, 'ztoPalmSignModal'), 10000); await until(() => p.evaluate(() => { const w = window.palmSignState; return w && !w.checking && w.codes.length && w.codes.every((x) => w.checked[x]); }), 20000); await until(() => p.evaluate(() => { const w = document.getElementById('palmSignVideo'); return !!w && w.videoWidth > 0 && !w.paused; }), 15000);
        await p.fill('#palmSignName', 'សុខា'); await p.fill('#palmSignBarcode', code); await p.press('#palmSignBarcode', 'Enter'); await until(() => p.evaluate(() => { const b = document.querySelector('.palm-sign-submit'); return b && !b.disabled; }), 12000);
    };
    await toSign(C(3), '0965550003', 3);
    const signs = (c) => zto.calls.filter((x) => x.path.endsWith('saveScanInfo') && JSON.stringify(x.body).includes(c) && JSON.stringify(x.body).includes('"05"')).length;
    zto.delay = (b) => (b.includes(C(3)) && b.includes('"05"') ? 2500 : 0); await tap(s, '.palm-sign-submit'); await until(() => signs(C(3)) > 0, 20000, 50); t = await away(3500, process.env.LAB_AGAIN === '1'); zto.delay = 0;
    const closed = await until(async () => (await rows(s)).some((r) => r.codes.includes(C(3) + '*')), 150000, 250); console.log('  Sign queue: closed in ZoeW ' + (Date.now() - t) + ' ms after the PIN'); check(closed && Date.now() - t < 10000, n('Sign queue: the job goes on after the PIN, not after a 90 s wait'), [closed, Date.now() - t, await toasts(p)]);
    const n5 = signs(C(3)); check(n5 === 1, n('Sign queue: signed one time only'), n5);
    // 4. the app locks before the 05 was sent
    await toSign(C(4), '0965550004', 4); const seen4 = zto.calls.length; zto.delay = (b) => (b.includes(C(4)) && b.includes('mailNos') ? 2500 : 0); await tap(s, '.palm-sign-submit');
    await until(() => zto.calls.slice(seen4).some((x) => x.path.endsWith('queryTrackInfo') && JSON.stringify(x.body).includes(C(4))), 20000, 50); check(signs(C(4)) === 0, n('Sign queue: the 05 is not sent yet when the app locks'), signs(C(4))); t = await away(3500, process.env.LAB_AGAIN === '1'); zto.delay = 0;
    const closed4 = await until(async () => (await rows(s)).some((r) => r.codes.includes(C(4) + '*')), 150000, 250); console.log('  Sign queue, 05 not sent before the lock: closed in ZoeW ' + (Date.now() - t) + ' ms after the PIN'); check(closed4 && Date.now() - t < 10000 && signs(C(4)) === 1, n('Sign queue: the 05 goes out soon after the PIN, one time'), [closed4, Date.now() - t, signs(C(4)), await toasts(p)]);
    check(!s.errors.length, n('no program error'), s.errors.slice(0, 4)); await s.ctx.close();
}
console.log('\nTOTAL keynew pass=' + pass + ' fail=' + fail); await stopWorld(); process.exit(fail ? 1 : 0);
