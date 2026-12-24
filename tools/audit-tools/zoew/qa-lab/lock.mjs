// Temporary QA lab: a hardware scanner while the app is locked, right after unlocking, and while the Internet is gone. Never merged.
import { closeAll, open } from './kit.mjs';
import { cleanUp, heavySeed } from './recipes.mjs';
import { shoot } from './shoot.mjs';
let bad = 0, pass = 0; const check = (name, ok, extra) => { if (ok) pass++; else { bad++; console.log('FAIL', name, JSON.stringify(extra)); } };
const PIN = '482951';
for (const d of (process.env.LAB_DEVICES || 'pc-chrome,android-sm,atab-desk').split(',')) {
    const s = await open(d, { seed: heavySeed() }); const p = s.page; const cdp = await s.ctx.newCDPSession(p); await cleanUp(p);
    const hash = await p.evaluate(async (pin) => { const make = window.hashStoredPin || window.hashPin || window.createPinHash; return make ? await make(pin) : null; }, PIN);
    if (!hash) { console.log(d, 'no hash function', await p.evaluate(() => Object.keys(window).filter((k) => /pin/i.test(k)).slice(0, 60).join(' '))); break; }
    await p.evaluate((h) => { localStorage.setItem('zoew_security_pin_hash', h); localStorage.setItem('zoew_app_lock_v1', '1'); }, hash);
    const look = () => p.evaluate(() => ({ locked: window.securityState.appIsLocked, msg: window.viewState.appLockMessage, field: (document.getElementById('appLockPinInput') || {}).value, focus: document.activeElement && (document.activeElement.id || document.activeElement.tagName), fails: localStorage.getItem('zoew_pin_fail_count'), until: localStorage.getItem('zoew_pin_lockout_until'), pending: window.scanState.pendingBarcode, hw: (document.getElementById('hwScannerInput') || {}).value, modals: window.uiState.modalStack.slice(), rows: window.dataState.scanHistory.length }));
    const before = await look();
    for (const suffix of ['Enter', 'Tab']) {
        await p.evaluate(() => { localStorage.removeItem('zoew_pin_fail_count'); localStorage.removeItem('zoew_pin_lockout_until'); window.showAppLockScreen(); }); await p.waitForTimeout(400);
        for (let i = 1; i <= 5; i++) { await shoot(cdp, 'SPXKH0355' + (suffix === 'Tab' ? '7' : '6') + '00' + i, { gap: 3, suffix }); await p.waitForTimeout(700); console.log(d.padEnd(11), suffix.padEnd(5), 'scan ' + i, JSON.stringify(await look())); }
        const a = await look(); check(d + ' ' + suffix + ' locked: nothing entered', a.locked && a.rows === before.rows && !a.pending && a.modals.length === 0 && !a.hw, a);
    }
    await p.evaluate(() => { localStorage.removeItem('zoew_pin_fail_count'); localStorage.removeItem('zoew_pin_lockout_until'); window.showAppLockScreen(); }); await p.waitForTimeout(300);
    await p.locator('#appLockPinInput').fill(PIN); await p.locator('#appLockPinInput').press('Enter'); await p.waitForTimeout(1500);
    let a = await look(); check(d + ' the right PIN opens', !a.locked, a);
    await p.evaluate(() => window.switchAppPage('entry')); await p.waitForTimeout(500); await shoot(cdp, 'SPXKH035900001', { gap: 3 }); await p.waitForTimeout(900); a = await look(); check(d + ' first scan after unlock is taken', a.pending === 'SPXKH035900001' || a.modals.includes('phoneModal'), a); console.log(d.padEnd(11), 'after unlock', JSON.stringify(a));
    if (s.errors.length) console.log(d, 'page errors', s.errors.slice(0, 5));
    await s.ctx.close().catch(() => {});
}
console.log('TOTAL lock pass=' + pass + ' fail=' + bad); await closeAll(); process.exit(0);
