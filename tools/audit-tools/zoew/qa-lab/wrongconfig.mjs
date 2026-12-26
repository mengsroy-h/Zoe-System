// Temporary QA lab: a signed-out phone whose Config is wrong or old: can a person reach Config from the sign-in window, cancel, connect the right shop, sign in? Fake data only, never merged.
import fs from 'node:fs';
import { PIN, call, device, pinIfAsked, sleep, startWorld, stopWorld, tap, until, visible, world } from './world.mjs';
const OUT = process.env.LAB_OUT || ''; const DEVS = (process.env.LAB_DEVICES || 'android;iphone').split(/[;,]/); let pass = 0, fail = 0; const LINK = '#loginConfigBtn';
await startWorld();
const dead = 'http://127.0.0.1:9'; const good = world.config; const link = (c) => 'https://zoew.example/#setup=' + encodeURIComponent(Buffer.from(JSON.stringify(c), 'utf8').toString('base64'));
const WRONG = { 'server that does not answer': { ...good, supabaseUrl: dead }, 'shop without this account': { ...good, loginDomain: 'other.zoew.invalid' } };
for (const d of DEVS) for (const [kind, config] of Object.entries(WRONG)) {
    const at = d + ' | ' + kind; const ok = (cond, name, extra = '') => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + at + ' | ' + name + (cond ? '' : ' :: ' + JSON.stringify(extra).slice(0, 600))); };
    try {
        const s = await device(d, { login: false, storage: { zoew_firebase_config: JSON.stringify(config) } }); const p = s.page; s.accept = true;
        const pic = async (n) => { if (OUT) fs.writeFileSync(OUT + '/' + (d + '-' + kind + '-' + n).replace(/\W+/g, '-') + '.png', await p.screenshot()); };
        ok(await until(() => visible(s, 'loginModal'), 30000), 'the sign-in window opens'); await sleep(500);
        await p.fill('#loginEmailInput', 'sokha'); await p.fill('#loginPasswordInput', 'pass-sokha-1'); await tap(s, '#loginBtn'); await sleep(2500); await until(() => p.evaluate(() => !window.viewState.loginBusy), 40000);
        ok(!(await p.evaluate(() => !!(window.firebaseState.auth && window.firebaseState.auth.currentUser))), 'sign-in does not work with this Config', s.dialogs); console.log('note ' + at + ' | the screen says ' + JSON.stringify(s.dialogs.slice(-1)).slice(0, 200)); await pic('signin');
        // what can a finger reach on this screen?
        const reach = await p.evaluate(() => { const out = new Map(); for (let y = 4; y < innerHeight; y += 8) for (let x = 4; x < innerWidth; x += 8) { const e = document.elementFromPoint(x, y); const b = e && e.closest('button, a, input, label, [role=button]'); if (b) out.set(b.id || b.textContent.trim().slice(0, 40), 1); } return [...out.keys()]; });
        console.log('note ' + at + ' | reachable ' + JSON.stringify(reach)); const has = await p.locator(LINK).count(); ok(has === 1, 'a way to Config from the sign-in window', reach);
        if (!has) { await s.ctx.close(); continue; }
        const size = await p.locator(LINK).boundingBox(); ok(size.height >= 44 && size.x >= 0 && size.x + size.width <= s.dev.w, 'big enough for a finger, not cut off', size);
        // first time: a PIN is set; then cancel Config: the sign-in window is back with what was typed
        await p.fill('#loginEmailInput', 'sokha'); await tap(s, LINK); const how = await pinIfAsked(s); ok(how === 'setup', 'the first time a PIN is asked for', how); ok(await until(() => visible(s, 'configModal'), 8000), 'Config opens'); await sleep(600); await pic('config'); // a tap within 0.5 s of the one before, at the same place, is swallowed on purpose (second-tap.ts)
        await tap(s, '#configModal .btn-cancel'); await sleep(600); ok(!(await visible(s, 'configModal')) && await visible(s, 'loginModal'), 'cancel: the sign-in window is still there'); ok(await p.inputValue('#loginEmailInput') === 'sokha', 'the typed name is still there');
        // cancel at the PIN
        await tap(s, LINK); ok(await until(() => visible(s, 'pinModal'), 6000), 'the PIN is asked again'); await sleep(400); await pic('pin'); await tap(s, '#pinModal .btn-cancel'); await sleep(500); ok(!(await visible(s, 'pinModal')) && !(await visible(s, 'configModal')) && await visible(s, 'loginModal'), 'cancel at the PIN: only the sign-in window');
        // a wrong PIN does not open Config
        await tap(s, LINK); await until(() => visible(s, 'pinModal'), 6000); await p.fill('#securityPinInput', '111111'); await tap(s, '#pinConfirmBtn'); await sleep(1500); ok(!(await visible(s, 'configModal')), 'a wrong PIN does not open Config'); await p.fill('#securityPinInput', PIN); await tap(s, '#pinConfirmBtn'); ok(await until(() => visible(s, 'configModal'), 12000), 'the right PIN opens Config'); await sleep(600);
        // two quick taps open one window
        await tap(s, '#configModal .btn-cancel'); await sleep(500); const b = await p.locator(LINK).boundingBox(); for (let i = 0; i < 2; i++) { if (s.dev.touch) await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); else await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await sleep(90); } await sleep(700);
        ok(await visible(s, 'pinModal') && !s.errors.filter((e) => !/ResizeObserver/.test(e)).length, 'two quick taps: one PIN window', s.errors); await p.fill('#securityPinInput', PIN); await tap(s, '#pinConfirmBtn'); await until(() => visible(s, 'configModal'), 12000); await sleep(600);
        // the right shop
        await p.fill('#setupLinkInput', link(good)); await tap(s, '#setupLinkApplyBtn'); await sleep(1500); ok(await until(() => visible(s, 'loginModal'), 20000), 'the sign-in window of the right shop'); await sleep(600);
        await p.fill('#loginEmailInput', 'sokha'); await p.fill('#loginPasswordInput', 'pass-sokha-1'); await tap(s, '#loginBtn');
        ok(await until(() => p.evaluate(() => window.firebaseState.isDatabaseConnected && window.firebaseState.isDatabaseInitialized && !!window.firebaseState.auth.currentUser), 30000), 'sign-in works', s.dialogs.slice(-2)); await sleep(800); ok(!(await visible(s, 'loginModal')), 'the sign-in window closes');
        ok(!s.errors.filter((e) => !/ResizeObserver|update/.test(e)).length, 'no page error', s.errors); await pic('done'); await s.ctx.close();
    } catch (e) { fail++; console.log('FAIL ' + at + ' threw :: ' + String(e && e.message).split('\n').slice(0, 3).join(' | ').slice(0, 700)); }
}
console.log('TOTAL wrongconfig pass=' + pass + ' fail=' + fail); await Promise.race([stopWorld(), sleep(6000)]); process.exit(fail ? 1 : 0);
