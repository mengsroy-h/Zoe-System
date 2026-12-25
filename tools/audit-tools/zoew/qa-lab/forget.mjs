// Temporary QA lab: «forgot PIN» asks inside the lock card: look, double tap, hardware scanner, keyboard, yes. Fake data only, never merged.
import { DEV, closeAll, modals, open, press, sheet, shot } from './kit.mjs';
import { cleanUp } from './recipes.mjs';
import { shoot } from './shoot.mjs';
const ALL = (process.env.LAB_DEVICES || 'pc-chrome;android;android-sm;android-land;atab').split(/[;,]/);
const DARK = process.env.LAB_DARK === '1'; let pass = 0, fail = 0; const pics = []; const PIN = '482951';
for (const d of ALL) {
    const ok = (cond, name, extra = '') => { if (cond) pass++; else fail++; console.log((cond ? 'PASS ' : 'FAIL ') + d + ' | ' + name + (cond ? '' : ' :: ' + JSON.stringify(extra).slice(0, 700))); };
    try {
        const s = await open(d, { rows: 12, dark: DARK }); const p = s.page; await cleanUp(p);
        const cdp = DEV[d].b === 'chromium' ? await s.ctx.newCDPSession(p) : p;
        if (DARK) await p.evaluate(() => { document.documentElement.setAttribute('data-theme', 'dark'); });
        await p.evaluate(async (pin) => { const h = await (window.hashPin || window.createPinHash)(pin); localStorage.setItem('zoew_security_pin_hash', h); localStorage.setItem('zoew_app_lock_v1', '1'); window.showAppLockScreen(); }, PIN);
        await p.waitForTimeout(600);
        const look = () => p.evaluate(() => {
            const seen = (e) => !!e && e.getClientRects().length > 0; const box = (e) => { const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), b: Math.round(b.bottom), r: Math.round(b.right) }; };
            const card = document.querySelector('[data-forgot-pin]'); const yes = document.getElementById('appLockForgetYesBtn'); const back = document.getElementById('appLockForgetBackBtn'); const forgot = [...document.querySelectorAll('.app-lock-card:not([data-forgot-pin]) .app-lock-forgot')].find(seen);
            return { asked: seen(card), pinBox: seen(document.getElementById('appLockPinInput')), focus: document.activeElement && (document.activeElement.id || document.activeElement.tagName), locked: window.securityState.appIsLocked, busy: window.securityState.appLockBusy, msg: window.viewState.appLockMessage,
                pin: !!localStorage.getItem('zoew_security_pin_hash'), fails: localStorage.getItem('zoew_pin_fail_count'), user: !!(window.firebaseState.auth && window.firebaseState.auth.currentUser),
                card: card && box(card), yes: yes && box(yes), back: back && box(back), forgot: forgot && box(forgot), view: { w: innerWidth, h: innerHeight }, scroll: (() => { const l = document.getElementById('appLockScreen'); return [l.scrollHeight, l.clientHeight, l.scrollWidth, l.clientWidth]; })(),
                clip: card ? [...card.querySelectorAll('*')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => e.className) : [] };
        });
        let a = await look(); ok(a.locked && a.pinBox && !a.asked, 'locked, PIN box shown', a); pics.push([d + ' lock', await shot(p)]);
        const spot = { x: a.forgot.x + a.forgot.w / 2, y: a.forgot.y + a.forgot.h / 2 };
        const tapAt = async (x, y) => { if (s.dev.touch) await p.touchscreen.tap(x, y); else await p.mouse.click(x, y); };
        // one tap asks; nothing else changes
        await tapAt(spot.x, spot.y); await p.waitForTimeout(500); a = await look(); pics.push([d + ' question', await shot(p)]);
        ok(a.asked && !a.pinBox && a.pin && a.user && a.locked, 'one tap on «forgot» only asks', a);
        ok(a.focus === 'appLockForgetBackBtn', 'the focus is on «back»', a.focus);
        ok(a.back.h >= 44 && a.yes.h >= 44, 'buttons are big enough for a finger', [a.back, a.yes]);
        ok(a.card.x >= 0 && a.card.r <= a.view.w && !a.clip.length && a.scroll[2] <= a.scroll[3], 'nothing is cut off at the sides', [a.card, a.clip, a.scroll]);
        const reach = await p.evaluate(() => { const e = document.getElementById('appLockForgetYesBtn'); e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect(); const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); const okYes = !!hit && e.contains(hit); const t = document.querySelector('[data-forgot-pin] .app-lock-title'); t.scrollIntoView({ block: 'nearest' }); const c = t.getBoundingClientRect(); return [okYes, c.top >= 0 && c.bottom <= innerHeight]; });
        ok(reach[0] && reach[1], 'title and both buttons can be reached', reach);
        await p.evaluate(() => { document.getElementById('appLockScreen').scrollTop = 0; });
        // a scanner with the question open: nothing happens
        for (const suffix of ['Enter', 'Tab']) { for (let i = 0; i < 3; i++) { await shoot(cdp, 'SPXKH03558800' + i, { gap: 3, suffix }); await p.waitForTimeout(450); } await shoot(cdp, '771399140000' + (suffix === 'Tab' ? 4 : 5), { gap: 3, suffix }); await p.waitForTimeout(80); if (DEV[d].b === 'chromium') await p.keyboard.press('Enter'); await p.waitForTimeout(700); }
        a = await look(); ok(a.asked && a.pin && a.user && a.locked && !a.fails, 'eight scans with the question open: nothing pressed', a); pics.push([d + ' after a scan', await shot(p)]);
        // a person's Enter goes back to the PIN box; the PIN still opens
        await p.waitForTimeout(1200); await p.evaluate(() => document.getElementById('appLockForgetBackBtn').focus()); await p.keyboard.press('Enter'); await p.waitForTimeout(400); a = await look();
        ok(!a.asked && a.pinBox && a.pin && a.user, 'Enter by a person = back to the PIN box', a); ok(a.focus === 'appLockPinInput', 'the PIN box has the focus again', a.focus);
        // a double tap on the link must not reach «delete the PIN»
        for (const gap of [40, 90, 160, 260]) {
            await p.waitForTimeout(700); await p.evaluate(() => { document.getElementById('appLockScreen').scrollTop = 0; }); const f = (await look()).forgot; const x = f.x + f.w / 2, y = f.y + f.h / 2;
            await tapAt(x, y); await p.waitForTimeout(gap); await tapAt(x, y); await p.waitForTimeout(500); a = await look();
            ok(a.pin && a.user && a.locked && !a.busy, 'double tap on «forgot» (' + gap + ' ms) deletes nothing', a);
            if (a.asked) { await press(s, '#appLockForgetBackBtn'); await p.waitForTimeout(300); }
        }
        a = await look(); ok(!a.asked && a.pinBox, 'back button by finger', a);
        // yes: the PIN goes, the person is signed out, once
        await p.waitForTimeout(700); await press(s, '.app-lock-card:not([data-forgot-pin]) .app-lock-forgot'); await p.waitForTimeout(600); await press(s, '#appLockForgetYesBtn'); await p.waitForTimeout(1800); a = await look();
        ok(!a.pin && !a.user && !a.locked && !a.asked, 'yes: PIN deleted, signed out', a); ok((await modals(p)).includes('loginModal'), 'the login window is open', await modals(p)); pics.push([d + ' after yes', await shot(p)]);
        ok(!s.dialogs.length, 'no browser box at all', s.dialogs); ok(!s.errors.filter((e) => !/ResizeObserver/.test(e)).length, 'no page error', s.errors);
        await s.ctx.close();
    } catch (e) { fail++; console.log('FAIL ' + d + ' threw :: ' + String(e && e.message).split('\n').slice(0, 4).join(' | ')); }
}
if (process.env.LAB_OUT) { const fs = await import('node:fs'); pics.forEach(([n, b]) => fs.writeFileSync(process.env.LAB_OUT + '/' + n.replace(/\W+/g, '-') + (DARK ? '-dark' : '') + '.jpg', b)); } else if (process.env.LAB_SHEET !== '0') await sheet('forget', pics, 5, 300);
console.log(`TOTAL forget pass=${pass} fail=${fail}`); await closeAll(); process.exit(fail ? 1 : 0);
