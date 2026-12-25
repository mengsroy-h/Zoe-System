// Temporary QA lab: a hardware scanner fires while the "checking the session" card or the lock card covers the app. Never merged.
import { DEV, closeAll, open } from './kit.mjs';
import { heavySeed } from './recipes.mjs';
import { shoot } from './shoot.mjs';
const list = (process.env.LAB_DEVICES || ({ webkit: 'pc-safari,iphone', firefox: 'pc-firefox' })[process.env.LAB_ENGINE] || 'pc-chrome,android').split(','); let pass = 0, fail = 0;
const ok = (d, n, good, info) => { good ? pass++ : fail++; console.log((good ? 'ok   ' : 'FAIL ') + d + ' | ' + n + ' :: ' + JSON.stringify(info).slice(0, 420)); };
const see = (p) => p.evaluate(() => { const nm = (e) => e === document.body ? 'body' : (e.id ? '#' + e.id : e.tagName.toLowerCase() + '«' + (e.textContent || '').trim().slice(0, 24) + '»'); return { focus: nm(document.activeElement), card: [...document.querySelectorAll('.app-lock-card')].filter((e) => e.checkVisibility()).map((e) => e.innerText.replace(/\s+/g, ' ').slice(0, 160)).join('|'), check: window.firebaseState.sessionExpiryCheck, trusted: window.firebaseState.serverClockTrusted, user: !!(window.firebaseState.auth && window.firebaseState.auth.currentUser), modals: [...window.openModalIds()], field: document.getElementById('hwScannerInput').value, toasts: [...document.querySelectorAll('.toast')].map((t) => t.textContent.trim().slice(0, 90)), pin: (document.getElementById('appLockPinInput') || {}).value, fails: localStorage.getItem('zoew_pin_fail_count'), until: localStorage.getItem('zoew_pin_lockout_until') }; });
async function hold(p) { await p.evaluate(() => { const f = window.firebaseState; const l = window.ZoeLicense; l.getServerTimeSample = () => null; l.syncServerTime = () => new Promise(() => {}); f.serverClockTrusted = false; }); await p.waitForTimeout(150); }
const HALF = process.env.LAB_HALF || '';
if (HALF !== 'hand') for (const d of list) {
    for (const [name, prep] of [['nothing touched', async () => {}], ['the person clicks the card', async (p) => { const b = await p.evaluate(() => { const r = [...document.querySelectorAll('.app-lock-card')].find((e) => e.checkVisibility()).querySelector('.app-lock-icon').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }); await p.mouse.click(b[0], b[1]); await p.waitForTimeout(80); }], ['the person presses Tab once', async (p) => { await p.keyboard.press('Tab'); await p.waitForTimeout(80); }]]) {
        for (const suffix of ['Enter', 'Tab']) {
            const s = await open(d, {}); const p = s.page; const cdp = DEV[d].b === 'chromium' ? await s.ctx.newCDPSession(p) : p; await p.evaluate(() => window.switchAppPage('entry')); await p.waitForTimeout(250);
            await hold(p); await prep(p); const a = await see(p); await shoot(cdp, '7713991400003', { suffix }); await p.waitForTimeout(200); await shoot(cdp, '7713991400004', { suffix }); await p.waitForTimeout(700); const b = await see(p);
            ok(d, 'session check + ' + name + ' + ' + suffix, b.check !== 'signed-out' && !b.modals.includes('loginModal') && b.toasts.some((t) => /ស្កេន/.test(t)) && !/ចាកចេញ/.test(name.startsWith('the person presses') ? '' : b.focus), { before: a.focus, card: a.card.slice(0, 60), after: b.focus, check: b.check, user: b.user, modals: b.modals, field: b.field, toasts: b.toasts }); await s.ctx.close();
        }
    }
}
const human = async (p, text, delay = 95) => { await p.waitForTimeout(1200); await p.keyboard.type(text, { delay }); };
if (HALF !== 'card') for (const d of list) {
    const s = await open(d, { seed: heavySeed() }); const p = s.page; const cdp = DEV[d].b === 'chromium' ? await s.ctx.newCDPSession(p) : p; const code = (i) => '77139914' + String(10000 + i);
    // the lock card: five scans, then the real PIN by hand, then a scan again
    await p.evaluate(async () => { window.localStorage.setItem('zoew_security_pin_hash', await window.hashPin('135790')); window.localStorage.setItem('zoew_app_lock_v1', '1'); window.switchAppPage('entry'); window.showAppLockScreen(); }); await p.waitForTimeout(300);
    const start = await see(p); for (let i = 0; i < 6; i++) { await shoot(cdp, code(i), { suffix: i % 2 ? 'Tab' : 'Enter', gap: [3, 12, 30, 50][i % 4] }); await p.waitForTimeout(260); }
    const five = await see(p); ok(d, 'lock card: six scans count as no wrong PIN', five.fails === null && five.until === null && five.pin === '' && /ម៉ាស៊ីនស្កេន/.test(five.card), { start: start.focus, after: five.focus, card: five.card.slice(-120), fails: five.fails });
    if (!(await p.evaluate(() => document.activeElement && document.activeElement.id === 'appLockPinInput'))) await p.evaluate(() => document.getElementById('appLockPinInput').focus());
    await human(p, '246810'); await p.keyboard.press('Enter'); await p.waitForTimeout(900); const wrong = await see(p); ok(d, 'lock card: a wrong PIN by hand still counts', wrong.fails === '1', { card: wrong.card.slice(-70), fails: wrong.fails });
    await human(p, '135790'); await p.keyboard.press('Enter'); await p.waitForTimeout(1200); const open1 = await see(p); ok(d, 'lock card: the real PIN by hand opens the app', open1.card === '' && open1.fails === null, open1);
    await shoot(cdp, code(9), {}); await p.waitForTimeout(500); const got = await see(p); ok(d, 'after the unlock a scan works', got.modals.includes('phoneModal'), got.modals); await p.evaluate(() => { window.closeModal('phoneModal'); });
    // a scan cut by the lock: the head is in the Barcode box, the tail and the suffix arrive on the lock card
    for (const [n, gap, suffix] of [[5, 12, 'Enter'], [9, 30, 'Tab'], [12, 45, 'Enter']]) {
        await p.evaluate(() => { for (const id of [...window.openModalIds()]) window.closeModal(id); const b = document.getElementById('hwScannerInput'); b.value = ''; b.focus(); }); await p.waitForTimeout(1300);
        await p.evaluate((k) => { const b = document.getElementById('hwScannerInput'); const go = () => { if (b.value.length >= k) { b.removeEventListener('input', go); window.showAppLockScreen(); } }; b.addEventListener('input', go); }, n);
        await shoot(cdp, code(30 + n), { suffix, gap }); await p.waitForTimeout(700); const c = await see(p); const box = await p.evaluate(() => document.getElementById('hwScannerInput').value);
        ok(d, 'a scan cut by the lock after ' + n + ' characters + ' + suffix, c.pin === '' && c.fails === null && box === '' && /ម៉ាស៊ីនស្កេន/.test(c.card) && !c.modals.length, { pin: c.pin, fails: c.fails, box, modals: c.modals, card: c.card.slice(-110) });
        await human(p, '135790'); await p.keyboard.press('Enter'); await p.waitForTimeout(1100); ok(d, 'the PIN by hand opens the app after it', (await see(p)).card === '', (await see(p)).card.slice(-60));
    }
    // typing by hand in the boxes that a scan may not touch
    for (const [name, go, box, text] of [['price', () => window.openModalHelper('editBarcodePriceModal'), 'editBcCodInput', '125.75'], ['phone', () => window.openEditModal('L1'), 'editPhoneInput', '0961234567'], ['rate', () => window.openExchangeRateModal(), 'exchangeRateInput', '4123'], ['adjust', () => window.openModalHelper('manualAdjustModal'), 'manualCodChangeInput', '-5.25'], ['adjust day', () => window.openModalHelper('manualAdjustModal'), 'manualDateInput', '2026-12-25'], ['lockers', () => window.openLockerSettingsModal(), 'lockerPrefixInput', 'KH-']]) {
        await p.evaluate(go).catch(() => {}); await p.waitForTimeout(350); const there = await p.evaluate((id) => { const e = document.getElementById(id); if (!e || !e.checkVisibility()) return false; e.focus(); if (e.select) e.select(); return document.activeElement === e; }, box); if (!there) { ok(d, 'by hand: ' + name + ' window opens', false, await p.evaluate(() => [...window.openModalIds()])); continue; }
        await p.keyboard.press('Backspace'); await human(p, text); const typed = await p.evaluate((id) => document.getElementById(id).value, box); await p.waitForTimeout(400); await shoot(cdp, code(20), { suffix: 'Enter' }); await p.waitForTimeout(250); const after = await p.evaluate((id) => document.getElementById(id).value, box); const t = (await see(p)).toasts;
        const L = await p.evaluate((id) => { const e = document.getElementById(id); e.value = ''; e.focus(); return e.type; }, box); await p.waitForTimeout(1300); await shoot(cdp, 'SPXKH0310' + (1000 + text.length), { suffix: 'Enter' }); await p.waitForTimeout(250); const left = await p.evaluate((id) => { const e = document.getElementById(id); return [e.value, e.validity.badInput]; }, box); ok(d, 'letters in the ' + L + ' box ' + name + ' leave nothing', left[0] === '' && !left[1], left);
        ok(d, 'by hand: ' + name + ' takes «' + text + '» and a scan leaves it', typed === text && after === text && t.some((x) => /ស្កេន/.test(x)), { typed, after, t: t.slice(-1) }); await p.evaluate(() => { for (const id of [...window.openModalIds()]) window.closeModal(id); }); await p.waitForTimeout(200);
    }
    const errs = s.errors.filter((e) => !/ResizeObserver/.test(e)); ok(d, 'no page errors', !errs.length, errs.slice(0, 3)); await s.ctx.close();
}
console.log(`TOTAL verifyscan pass=${pass} fail=${fail}`); await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 3000))]); process.exit(0);
