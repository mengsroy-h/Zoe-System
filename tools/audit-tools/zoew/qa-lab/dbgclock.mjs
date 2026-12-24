// Temporary QA lab: one Supabase phone, the clock jumps by LAB_HOURS, the app is opened again and staff sign in: does the sign-in hold? Never merged.
import { clockInit, freeBrowser, moveTo, shiftNow } from './clock.mjs';
import { call, device, sleep, signIn, startWorld, stopWorld, until, visible, world } from './world.mjs';
import { toasts } from './kit.mjs';
await startWorld(); freeBrowser(); const t0 = Date.now(); const SAID = `window.__said = []; new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) if (n.nodeType === 1 && (n.classList.contains('toast') || (n.parentElement && n.parentElement.classList.contains('toast-container')))) window.__said.push(n.textContent.trim().slice(0, 170)); }).observe(document, { childList: true, subtree: true });`;
for (const h of (process.env.LAB_HOURS || '49,170,745').split(',').map(Number)) {
    const s = await device(process.env.LAB_DEV || 'android', { user: process.env.LAB_USER || 'sokha', init: clockInit + SAID });
    const from = world.fake.requests.length; const calls = []; s.page.on('request', (r) => { if (/auth\/v1|rpc/.test(r.url())) calls.push(Math.round(performance.now()) + ' ' + r.url().split('/').slice(-1)[0].slice(0, 60)); }); const plan = process.env.LAB_EXPIRE; await moveTo(shiftNow() + h * 3600e3, [s]);
    if (plan) await world.pool.query("update public.tenants set expires_at = now() - interval '1 day'"); await s.page.reload(); await sleep(800); await until(() => visible(s, 'loginModal'), 20000); const seen = [];
    let ok = true; try { await signIn(s); } catch (e) { ok = false; } for (let i = 0; i < 20; i++) { seen.push(...await toasts(s.page)); await sleep(200); }
    const st = await s.page.evaluate(() => { const f = window.firebaseState; return { c: f.isDatabaseConnected, i: f.isDatabaseInitialized, u: !!(f.auth && f.auth.currentUser), check: f.sessionExpiryCheck, now: new Date().toISOString(), server: new Date(window.getServerNow()).toISOString() }; });
    console.log((ok ? 'ok   ' : 'FAIL ') + h + ' h ' + JSON.stringify(st) + ' toasts ' + JSON.stringify([...new Set(seen)]).slice(0, 400));
    if (!ok || process.env.LAB_VERBOSE) { console.log('  requests ' + JSON.stringify(world.fake.requests.slice(from).map((r) => typeof r === 'string' ? r : [r.method, String(r.path || r.url).replace('/rest/v1/rpc/', ''), r.status])).slice(0, 1500)); console.log('  failed ' + JSON.stringify(s.failed.slice(0, 6)) + ' logs ' + JSON.stringify(s.logs.slice(0, 4)).slice(0, 700)); }
    console.log('  calls ' + JSON.stringify(calls)); if (!ok) { console.log('  said ' + JSON.stringify(await s.page.evaluate(() => window.__said))); console.log('  window ' + (await s.page.evaluate(() => (document.getElementById('loginModal') || {}).innerText || '')).replace(/\s+/g, ' ').slice(0, 600)); await s.page.screenshot({ path: '/tmp/claude-0/s/055719161725/scratchpad/qa/shots/shop-expired.png' }); }
    await s.ctx.close();
}
console.log('TOTAL dbgclock'); await Promise.race([stopWorld(), sleep(6000)]); process.exit(0);
