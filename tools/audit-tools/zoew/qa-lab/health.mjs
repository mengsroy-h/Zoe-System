// Temporary QA lab: 🩺 in depth - ZTO verified / down / slow / signed out / locked, line cut in the middle, storage refused, shop near its end, quick taps. Fake data only, never merged.
import { shot, toasts } from './kit.mjs';
import { PIN, PROXY_KEY, call, device, drawer, pinIfAsked, sleep, startWorld, stopWorld, tap, until, visible, world, zto } from './world.mjs';
const ONLY = (process.env.LAB_DEVICES || 'pc-chrome;android').split(/[;,]/); const SHOTS = process.env.LAB_SHOTS || ''; const PARTS = (process.env.LAB_ONLY || '').split(/[;,]/).filter(Boolean);
let pass = 0, fail = 0;
const cut = (x) => (typeof x === 'string' ? x : JSON.stringify(x) || '').slice(0, 1100);
const check = (ok, name, detail) => { if (ok) pass++; else fail++; if (!ok || process.env.LAB_VERBOSE) console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' :: ' + cut(detail))); return ok; };
await startWorld();
for (const d of ONLY) {
    const n = (t) => d + ' | ' + t; const s = await device(d, { user: ONLY.indexOf(d) % 2 ? 'dara' : 'sokha' }); const p = s.page;
    const step = async (id, name, f) => { if (PARTS.length && !PARTS.includes(id) && id !== 'zto') return; const t = Date.now(); try { await f(); } catch (e) { check(false, n(name + ' stopped'), String(e.message).split('\n').slice(0, 3).join(' | ')); } console.log('· ' + n(name) + ' ' + (Date.now() - t) + ' ms'); check(!s.errors.length, n(name + ': no program error'), s.errors.splice(0)); };
    const pic = async (name) => { if (SHOTS) await shot(p, { path: SHOTS + '/health-' + d + '-' + name + '.jpg' }).catch((e) => console.log('note  no picture ' + e.message)); };
    const list = () => p.evaluate(() => [...document.querySelectorAll('#healthCheckList > *')].map((x) => x.innerText.replace(/\s+/g, ' ').trim()));
    const busy = () => p.evaluate(() => { const b = document.getElementById('healthRecheckBtn'); return !b || b.disabled; });
    const waiting = (l) => l.some((x) => /⏳|កំពុង(ពិនិត្យ|ផ្ទៀង|វាស់)/.test(x));
    const done = async (ms = 30000) => { let l = []; const t = Date.now(); const ok = await until(async () => { l = await list(); return l.length > 5 && !waiting(l) && !(await busy()); }, ms, 100); return [ok, l, Date.now() - t]; };
    const openIt = async () => { if (!(await visible(s, 'healthCheckModal'))) { await call(s, 'openHealthCheck'); await until(() => visible(s, 'healthCheckModal'), 5000); await sleep(450); } };
    const again = async () => { await until(async () => !(await busy()), 30000); await sleep(200); await tap(s, '#healthRecheckBtn'); await sleep(150); };
    const row = (l, re) => l.find((x) => re.test(x)) || ''; const ZTO = /ZTO/;
    const advice = () => p.evaluate(() => { const a = document.querySelector('#healthCheckModal .health-advice, [id^=healthAdvice]'); return a ? a.innerText.replace(/\s+/g, ' ').slice(0, 500) : ''; });
    await step('zto', 'sign in to ZTO', async () => {
        await drawer(s, 'API ស្វែងរកអតិថិជន'); await pinIfAsked(s); if (!await until(() => visible(s, 'lookupApiConfigModal'), 8000)) throw new Error('no lookup window');
        await p.fill('#ztoPalmUsernameInput', 'lab-operator'); await p.fill('#ztoPalmPasswordInput', 'lab-pass'); if (!await p.locator('#ztoPalmProxyKeyInput').isVisible()) await p.locator('details.lkp-proxy-key summary').click();
        await p.fill('#ztoPalmProxyKeyInput', PROXY_KEY); await tap(s, '.lkp-login-form button[type=submit]'); check(await until(async () => /✅/.test(await p.locator('.lookup-status').first().textContent()), 15000), n('signed in to ZTO')); await call(s, 'closeModal', 'lookupApiConfigModal'); await sleep(300);
    });
    await step('good', 'everything works', async () => {
        await openIt(); let r = await done(); check(r[0], n('the first look ends'), r[1]); console.log('note  ' + n('first look ' + r[2] + ' ms · ' + JSON.stringify(r[1]).slice(0, 1500))); check(new Set(r[1].map((x) => x.slice(0, 14))).size === r[1].length, n('no row twice'), r[1]); await pic('1-open');
        await again(); r = await done(); check(r[0], n('«check again» ends'), r[1]); console.log('note  ' + n('with ZTO ' + r[2] + ' ms · ' + row(r[1], ZTO))); check(/✅/.test(row(r[1], ZTO)), n('ZTO is green after «check again»'), row(r[1], ZTO)); check(!r[1].some((x) => /❌/.test(x)), n('nothing is red'), r[1]); await pic('2-zto');
        const fits = await p.evaluate(() => { const m = document.querySelector('#healthCheckModal .modal-content'), r = m.getBoundingClientRect(); const b = [...m.querySelectorAll('button')].filter((x) => /បិទ|✕|✖/.test(x.textContent + (x.getAttribute('aria-label') || ''))); return { top: r.top, bottom: r.bottom, h: innerHeight, wide: m.scrollWidth - m.clientWidth, close: b.map((x) => { const q = x.getBoundingClientRect(); return [Math.round(q.top), Math.round(q.bottom)]; }) }; });
        check(fits.wide <= 1 && fits.top >= -1 && fits.bottom <= fits.h + 1, n('the window fits the screen'), fits); const box = await p.evaluate(() => { const m = document.querySelector('#healthCheckModal .modal-content'); m.scrollTop = 99999; const b = [...m.querySelectorAll('.modal-btns button')].map((x) => { const q = x.getBoundingClientRect(); return [Math.round(q.top), Math.round(q.bottom)]; }); m.scrollTop = 0; return b; }); check(box.length === 2 && box.every((x) => x[0] >= 0 && x[1] <= fits.h), n('both buttons can be reached by scrolling the window'), [fits, box]); console.log('note  ' + n('buttons without scrolling ' + JSON.stringify(fits.close) + ' screen ' + fits.h));
    });
    await step('quick', 'quick taps, closing and opening during a check', async () => {
        await openIt(); await done(); zto.delay = 700; await p.evaluate(() => { const b = document.getElementById('healthRecheckBtn'); for (let i = 0; i < 6; i++) b.click(); }); await sleep(300);
        for (let i = 0; i < 4; i++) { await call(s, 'closeModal', 'healthCheckModal'); await sleep(120 + i * 90); await call(s, 'openHealthCheck'); await sleep(150 + i * 130); }
        const r = await done(45000); zto.delay = 0; check(r[0], n('after quick taps the list is complete'), [r[1], await busy()]); check(new Set(r[1].map((x) => x.slice(0, 14))).size === r[1].length, n('quick taps: no row twice'), r[1]);
    });
    await step('away', 'the person looks at another app for a moment', async () => {
        for (const [what, go] of [['another app', async () => { await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); }); await sleep(1500); await p.evaluate(() => { delete document.hidden; delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); }); }], ['the database reconnects', async () => { await p.evaluate(() => { window.firebaseState.isDatabaseConnected = false; }); await sleep(300); await p.evaluate(() => { window.firebaseState.isDatabaseConnected = true; }); }]]) {
            await openIt(); await again(); let r = await done(45000); await sleep(1500); await go(); const t = Date.now(); await sleep(400); const first = await list(); const on = !(await busy()); r = await done(45000); check(r[0], n(what + ': the rows come back'), r[1]); console.log('note  ' + n(what + ': meanwhile ' + JSON.stringify(first) + ' button ' + (on ? 'on' : 'off') + ' · rows after ' + (Date.now() - t) + ' ms')); if (what === 'another app') await pic('9-away');
        }
    });
    await step('down', 'ZTO does not answer', async () => {
        await openIt(); await done(); zto.down = true; await again(); let r = await done(60000); check(r[0], n('ZTO down: the check ends'), r[1]); console.log('note  ' + n('ZTO down ' + r[2] + ' ms · ' + row(r[1], ZTO))); check(/❌|⚠️/.test(row(r[1], ZTO)), n('ZTO down: the row is not green'), row(r[1], ZTO)); check(r[1].filter((x) => /❌/.test(x) && !ZTO.test(x)).length === 0, n('ZTO down: the other rows are not blamed'), r[1]);
        console.log('note  ' + n('advice: ' + await advice())); check(/ZTO/.test(await advice()), n('ZTO down: the advice speaks about ZTO'), await advice()); await pic('3-ztodown');
        zto.down = false; await again(); r = await done(40000); check(/✅/.test(row(r[1], ZTO)), n('ZTO back: green again'), row(r[1], ZTO));
        zto.delay = 5000; await again(); await sleep(600); const mid = await list(); check(mid.length > 0, n('slow ZTO: the list is not empty while it waits'), mid); r = await done(60000); check(r[0], n('slow ZTO: the check ends'), r[1]); console.log('note  ' + n('slow ZTO ' + r[2] + ' ms · ' + row(r[1], ZTO) + ' · meanwhile ' + JSON.stringify(mid).slice(0, 300))); zto.delay = 0;
    });
    await step('locked', 'the ZTO key is locked, then ZTO forgets the sign-in', async () => {
        await openIt(); await done(); await p.evaluate(() => { window.securityState.lookupSecretKey = null; }); await sleep(1200); let r = await done(45000); console.log('note  ' + n('locked · ' + row(r[1], ZTO))); check(r[0] && !/✅/.test(row(r[1], ZTO)), n('locked: the row is not green'), row(r[1], ZTO));
        await again(); await sleep(700); if (await visible(s, 'pinModal')) { await p.fill('#securityPinInput', PIN); await sleep(450); await tap(s, '#pinConfirmBtn'); await sleep(500); await openIt(); await again(); }
        r = await done(45000); console.log('note  ' + n('after «check again» · ' + row(r[1], ZTO) + ' · ' + JSON.stringify(await toasts(p)))); await pic('4-locked');
        await call(s, 'closeModal', 'healthCheckModal'); await drawer(s, 'API ស្វែងរកអតិថិជន'); await pinIfAsked(s); await until(() => visible(s, 'lookupApiConfigModal'), 8000); await sleep(400); await call(s, 'closeModal', 'lookupApiConfigModal'); await openIt(); await again(); r = await done(45000); check(/✅/.test(row(r[1], ZTO)), n('opened with the PIN: green again'), row(r[1], ZTO));
        if (zto.tokens && typeof zto.tokens.clear === 'function') { zto.tokens.clear(); await again(); r = await done(60000); console.log('note  ' + n('ZTO forgot the sign-in · ' + row(r[1], ZTO))); check(r[0], n('ZTO forgot the sign-in: the check ends'), r[1]); await pic('5-forgot'); }
    });
    await step('cut', 'the line is cut in the middle of a check', async () => {
        await openIt(); await done(); zto.delay = 1500; await again(); await sleep(250); world.fake.setMode('down'); await s.ctx.setOffline(true); await sleep(1500); let l = await list(); check(!l.some((x) => /✅/.test(x) && /Server|អ៊ីនធឺណិត/.test(x)), n('cut: the server and the internet are not green'), l);
        const r = await done(45000); console.log('note  ' + n('cut · ' + JSON.stringify(r[1]).slice(0, 700))); check(r[0] || (r[1].length > 0 && !waiting(r[1])), n('cut: no row keeps turning'), r[1]); await pic('6-cut'); console.log('note  ' + n('advice: ' + await advice()));
        zto.delay = 0; world.fake.setMode('ok'); await s.ctx.setOffline(false); const t = Date.now(); let got; check(await until(async () => { got = await list(); return got.length > 5 && got.some((x) => /✅/.test(x) && /Supabase/.test(x)) && got.some((x) => !/❌/.test(x) && /អ៊ីនធឺណិត/.test(x)) && !waiting(got); }, 60000, 200), n('the line is back: the rows recover by themselves'), got); console.log('note  ' + n('recovered after ' + (Date.now() - t) + ' ms'));
    });
    await step('storage', 'the device refuses to store', async () => {
        await openIt(); await done(); await p.evaluate(() => { const o = Storage.prototype.setItem; window.__labStore = o; Storage.prototype.setItem = function (k, v) { if (/health/.test(k)) throw new DOMException('full', 'QuotaExceededError'); return o.call(this, k, v); }; });
        await again(); const r = await done(45000); const bad = r[1].filter((x) => /❌|⚠️/.test(x)); console.log('note  ' + n('storage refused · ' + JSON.stringify(bad))); check(bad.length >= 1, n('storage refused: a row says so'), r[1]); await p.evaluate(() => { Storage.prototype.setItem = window.__labStore; }); await again(); await done(45000);
    });
    await step('shop', 'the shop ends soon, then is closed', async () => {
        await openIt(); await world.query("update public.tenants set expires_at = now() + interval '2 days'"); await again(); let r = await done(45000); const near = r[1].filter((x) => /⚠️/.test(x)); console.log('note  ' + n('2 days left · ' + JSON.stringify(near))); check(near.some((x) => /ផុត/.test(x)), n('2 days left: a warning about the end'), r[1]); await pic('7-soon');
        await world.query("update public.tenants set expires_at = now() - interval '1 hour'"); await again(); const out = await until(() => visible(s, 'loginModal'), 40000); console.log('note  ' + n('shop ended · signed out ' + out + ' · ' + JSON.stringify(await list()).slice(0, 500) + ' · ' + JSON.stringify(await toasts(p)))); if (out) check(!(await visible(s, 'healthCheckModal')), n('shop ended: 🩺 is not left above the sign-in window')); await pic('8-ended');
        await world.query("update public.tenants set expires_at = now() + interval '400 days'");
    });
    await s.ctx.close();
}
await stopWorld(); console.log('TOTAL pass=' + pass + ' fail=' + fail); process.exit(fail ? 1 : 0);
