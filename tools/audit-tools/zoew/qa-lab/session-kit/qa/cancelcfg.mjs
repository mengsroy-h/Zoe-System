// scratch: how often does the first tap on «បោះបង់» in Config (opened from the sign-in window) fail to close it, and what did the page get?
import { PIN, device, pinIfAsked, sleep, startWorld, stopWorld, tap, until, visible, world } from '/tmp/claude-0/s/055719161725/scratchpad/pr510/tools/audit-tools/zoew/qa-lab/world.mjs';
await startWorld(); const good = world.config; const N = +(process.env.LAB_TIMES || 6);
for (const d of (process.env.LAB_DEVICES || 'android-sm').split(';')) for (let i = 0; i < N; i++) {
    const s = await device(d, { login: false, storage: { zoew_firebase_config: JSON.stringify({ ...good, supabaseUrl: 'http://127.0.0.1:9' }) } }); const p = s.page; s.accept = true;
    await until(() => visible(s, 'loginModal'), 30000); await sleep(500);
    await p.fill('#loginEmailInput', 'sokha'); await p.fill('#loginPasswordInput', 'pass-sokha-1'); await tap(s, '#loginBtn'); await sleep(2500); await until(() => p.evaluate(() => !window.viewState.loginBusy), 40000);
    await p.evaluate(() => { window.__ev = []; for (const t of ['pointerdown', 'pointerup', 'pointercancel', 'touchstart', 'touchend', 'click', 'scroll', 'resize', 'focusin', 'focusout']) window.addEventListener(t, (e) => window.__ev.push([Math.round(performance.now()), t, (e.target && (e.target.id || e.target.className || e.target.nodeName)) + '', e.defaultPrevented, e.clientY || 0].join(' ')), true); });
    await tap(s, '#loginConfigBtn'); await pinIfAsked(s); const opened = await until(() => visible(s, 'configModal'), 8000);
    const wait = [0, 60, 150, 300, 500, 900][i % 6]; await sleep(wait);
    const box = () => p.evaluate(() => { const b = document.querySelector('#configModal .btn-cancel').getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; });
    const b0 = await box(); await tap(s, '#configModal .btn-cancel'); await sleep(600); const b1 = await box(); const still = await visible(s, 'configModal');
    console.log((still ? 'STILL-OPEN ' : 'closed     ') + d + ' wait=' + wait + ' opened=' + opened + ' box ' + JSON.stringify(b0) + ' -> ' + JSON.stringify(b1) + ' dialogs=' + JSON.stringify(s.dialogs.slice(-1)));
    if (still || process.env.LAB_VERBOSE) console.log('   ' + (await p.evaluate(() => window.__ev.slice(-24))).join('\n   '));
    await s.ctx.close();
}
await Promise.race([stopWorld(), sleep(6000)]); process.exit(0);
