// Temporary QA lab: «lock when the app opens»: the phone closes the page in the background, a long absence after a call, a pull to refresh. Fake data only, never merged.
import { DEV, closeAll, open } from './kit.mjs';
import { cleanUp } from './recipes.mjs';
const ALL = (process.env.LAB_DEVICES || 'android').split(/[;,]/); let pass = 0, fail = 0; const PIN = '482951';
for (const d of ALL) {
    const ok = (cond, name, extra = '') => { if (cond) pass++; else fail++; console.log((cond ? 'PASS ' : 'FAIL ') + d + ' | ' + name + (cond ? '' : ' :: ' + JSON.stringify(extra).slice(0, 500))); };
    try {
        // the page says «hidden» the way the browser does: only while __away is set
        const s = await open(d, { rows: 5, init: `(() => { window.__seen = JSON.stringify({ ...sessionStorage }); const h = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden').get; const v = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState').get; Object.defineProperty(document, 'hidden', { configurable: true, get() { return window.__away === true || h.call(document); } }); Object.defineProperty(document, 'visibilityState', { configurable: true, get() { return window.__away === true ? 'hidden' : v.call(document); } }); const now = Date.now.bind(Date); Date.now = () => now() + Number(localStorage.getItem('__later') || 0); })();` });
        const p = s.page; p.setDefaultTimeout(8000); await cleanUp(p);
        const state = () => p.evaluate(() => ({ locked: window.securityState.appIsLocked, open: window.viewState.appLockOpen, flag: sessionStorage.getItem('zoew_app_unlocked'), rows: (window.dataState.scanHistory || []).length }));
        const leave = async (yes) => { await p.evaluate((x) => { window.__away = x; document.dispatchEvent(new Event('visibilitychange')); }, yes); await p.waitForTimeout(250); };
        const unlock = async () => { await p.fill('#appLockPinInput', PIN); await p.keyboard.press('Enter'); await p.waitForFunction(() => !window.securityState.appIsLocked, null, { timeout: 8000 }); await p.waitForTimeout(300); };
        const later = (ms) => p.evaluate((x) => localStorage.setItem('__later', String(Number(localStorage.getItem('__later') || 0) + x)), ms);
        await p.evaluate(async (pin) => { const h = await window.hashPin(pin); localStorage.setItem('zoew_security_pin_hash', h); localStorage.setItem('zoew_app_lock_v1', '1'); }, PIN);
        const wait = () => p.waitForFunction(() => window.securityState && window.viewState && document.getElementById('appLockScreen'), null, { timeout: 15000 }).then(() => p.waitForTimeout(1500));
        await p.evaluate(() => sessionStorage.clear()); await p.reload(); await wait(); ok((await state()).locked, 'a new start is locked', await state()); await unlock();
        // pull to refresh: a real reload, never a PIN
        await p.reload(); await wait(); ok(!(await state()).locked, 'pull to refresh: no PIN', await state());
        // left by itself, page killed after 1 s and after 30 minutes
        for (const [name, ms] of [['1 second', 1000], ['30 minutes', 1800000]]) {
            await leave(true); const keep = await p.evaluate(() => JSON.stringify({ ...sessionStorage })); await later(ms);
            // the same tab storage as at the moment of the kill
            await p.reload(); await wait(); const mark = await state(); ok(mark.locked, 'left, page killed, back after ' + name + ': PIN', [mark, keep.slice(0, 200)]); if (mark.locked) await unlock();
        }
        // a call: back within the time, and much later
        const call = async () => { await p.evaluate(() => { const a = document.createElement('a'); a.href = 'tel:012'; a.id = 'labcall'; a.addEventListener('click', (e) => e.preventDefault()); document.body.append(a); a.click(); a.remove(); }); };
        for (const [name, ms, pin, kill] of [['a call of 2 minutes', 120000, false, false], ['a call of 2 minutes, page killed', 120000, false, true], ['a call, back after 40 minutes', 2400000, true, false], ['a call, page killed, back after 40 minutes', 2400000, true, true]]) {
            await call(); await leave(true); ok(!(await state()).locked, name + ': no lock while leaving', await state()); await later(ms); if (kill) { await p.reload(); await wait(); } else await leave(false);
            const now = await state(); ok(now.locked === pin, name + ': ' + (pin ? 'PIN' : 'no PIN'), now); if (now.locked) await unlock(); await p.waitForTimeout(200);
        }
        // the next absence without a call is locked as always
        await leave(true); await leave(false); ok((await state()).locked, 'the next absence without a call: PIN', await state()); await unlock(); ok(!s.errors.filter((e) => !/ResizeObserver|reading 'update'|\.update'?\)|property "update"/.test(e)).length, 'no page error', s.errors);
        // the real thing (Chromium only): the renderer process is killed while the page is away, then the browser loads the tab again
        const browser = s.ctx.browser(); if (browser && browser.browserType().name() === 'chromium') for (const [name, go, ms, pin] of [[['left, renderer killed', false, 1000, true], ['a call, renderer killed, back after 2 minutes', true, 120000, false], ['a call, renderer killed, back after 40 minutes', true, 2400000, true]][Number(process.env.LAB_KILL || 0)]]) {
            const q = await s.ctx.newPage(); q.setDefaultTimeout(8000); await q.goto(p.url()); await q.waitForFunction(() => window.securityState && document.getElementById('appLockScreen')); await q.waitForTimeout(1200);
            if (await q.evaluate(() => window.securityState.appIsLocked)) { await q.fill('#appLockPinInput', PIN); await q.keyboard.press('Enter'); await q.waitForFunction(() => !window.securityState.appIsLocked); await q.waitForTimeout(300); }
            if (go) await q.evaluate(() => { const a = document.createElement('a'); a.href = 'tel:012'; a.addEventListener('click', (e) => e.preventDefault()); document.body.append(a); a.click(); a.remove(); });
            // this page has no init script (the reload after a kill would lose it): it is hidden by hand and the stored mark is made older instead of the clock
            await q.evaluate((x) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); const m = sessionStorage.getItem('zoew_app_away_v1'); if (m) { const [at, max] = m.split(':').map(Number); sessionStorage.setItem('zoew_app_away_v1', (at - x) + ':' + max); } }, ms); await q.waitForTimeout(400); if (process.env.LAB_SAY) console.log('note  before the kill', JSON.stringify(await q.evaluate(() => ({ ...sessionStorage, locked: window.securityState.appIsLocked, veiled: window.securityState.appLockVeiled, pref: localStorage.getItem('zoew_app_lock_v1'), pin: !!localStorage.getItem('zoew_security_pin_hash') }))));
            const c = await s.ctx.newCDPSession(q); const { targetInfo } = await c.send('Target.getTargetInfo'); const top = await browser.newBrowserCDPSession();
            const { result } = await c.send('Runtime.evaluate', { expression: 'performance.timeOrigin', returnByValue: true }); const { processInfo } = await top.send('SystemInfo.getProcessInfo'); const kids = processInfo.filter((x) => x.type === 'renderer').map((x) => x.id);
            for (const id of kids) { try { process.kill(id, 'SIGKILL'); } catch {} } await new Promise((r) => setTimeout(r, 700));
            const { sessionId } = await top.send('Target.attachToTarget', { targetId: targetInfo.targetId, flatten: false }); let n = 0; const wait = new Map(); top.on('Target.receivedMessageFromTarget', (m) => { const x = JSON.parse(m.message); if (wait.has(x.id)) { wait.get(x.id)(x.result || x.error); wait.delete(x.id); } });
            const send = (method, params = {}) => new Promise((r) => { const id = ++n; wait.set(id, r); top.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id, method, params }) }).catch(() => r(null)); setTimeout(() => r(null), 5000); });
            await send('Page.reload'); await new Promise((r) => setTimeout(r, 4000)); const got = await send('Runtime.evaluate', { expression: 'JSON.stringify({ locked: window.securityState && window.securityState.appIsLocked, open: window.viewState && window.viewState.appLockOpen, flag: sessionStorage.getItem("zoew_app_unlocked"), mark: sessionStorage.getItem("zoew_app_away_v1"), pref: localStorage.getItem("zoew_app_lock_v1"), pin: !!localStorage.getItem("zoew_security_pin_hash"), nav: performance.getEntriesByType("navigation")[0].type, seen: window.__seen, born: performance.timeOrigin })', returnByValue: true });
            const st = JSON.parse((got && got.result && got.result.value) || '{}'); ok(st.locked === pin && st.born > result.value, name + ': ' + (pin ? 'PIN' : 'no PIN'), st); await top.detach().catch(() => {}); await q.close().catch(() => {});
        }
        await s.ctx.close();
    } catch (e) { fail++; console.log('FAIL ' + d + ' threw :: ' + String(e && e.message).split('\n').slice(0, 4).join(' | ')); }
}
console.log(`TOTAL lockkill pass=${pass} fail=${fail}`); await closeAll(); process.exit(fail ? 1 : 0);
