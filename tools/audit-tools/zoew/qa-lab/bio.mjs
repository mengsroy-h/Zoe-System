// Temporary QA lab: finger/face unlock with the browser's own virtual authenticator. Fake data only, never merged.
import { DEV, closeAll, modals, open, press, sheet, shot, toasts } from './kit.mjs';
const ALL = (process.env.LAB_DEVICES || 'pc-chrome;android;atab').split(/[;,]/).filter((n) => DEV[n].b === 'chromium');
let pass = 0, fail = 0; const pics = [];
const PIN = '482915';
const store = (p, k) => p.evaluate((x) => localStorage.getItem(x), k);
const until = async (f, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
async function finger(page, { prf = true, verified = true, present = true } = {}) {
    const c = await page.context().newCDPSession(page); await c.send('WebAuthn.enable');
    const { authenticatorId } = await c.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, hasPrf: prf, automaticPresenceSimulation: present, isUserVerified: verified } });
    const put = (v) => page.evaluate((x) => { sessionStorage.setItem('__refuse', x ? '' : '1'); localStorage.setItem('__refuse', x ? '' : '1'); }, v);
    return { verified: put, present: (v) => c.send('WebAuthn.setAutomaticPresenceSimulation', { authenticatorId, enabled: v }), forget: () => c.send('WebAuthn.clearCredentials', { authenticatorId }), list: async () => (await c.send('WebAuthn.getCredentials', { authenticatorId })).credentials.length };
}
const drawerRow = (p, act) => p.evaluate((a) => window[a](), act);
async function setPin(s, pin = PIN) {
    const p = s.page; await p.fill('#newSecurityPinInput', pin); await p.fill('#confirmSecurityPinInput', pin); await press(s, '#pinSetupSaveBtn');
    return until(async () => !(await modals(p)).includes('pinSetupModal'), 9000);
}
async function run(d) {
    const ok = (cond, name, detail = '') => { if (cond) pass++; else fail++; console.log((cond ? 'PASS ' : 'FAIL ') + d + ' | ' + name + (cond ? '' : ' :: ' + JSON.stringify(detail).slice(0, 700))); };
    const s = await open(d, { rows: 6, init: "const real = navigator.credentials.get.bind(navigator.credentials); navigator.credentials.get = (o) => window.__hold ? new Promise((r) => { window.__go = r; }).then(() => real(o)) : (localStorage.getItem('__refuse') === '1' ? Promise.reject(new DOMException('The operation either timed out or was not allowed.', 'NotAllowedError')) : real(o));" }); const p = s.page; p.setDefaultTimeout(15000); p.__acceptDialogs = true;
    const f = await finger(p);
    const label = () => p.evaluate(() => { const v = [...document.querySelectorAll('[class*=drawer]')].map((e) => e.textContent).find((t) => t.includes('ក្រយៅដៃ')) || ''; return v.slice(0, 400); });
    await p.reload(); await p.waitForTimeout(2200);
    // switch it on: no PIN yet, so the app asks for one first
    await drawerRow(p, 'drawerBiometricFlow'); await p.waitForTimeout(700);
    ok((await modals(p)).includes('pinSetupModal'), 'no PIN yet: asks to set one first', await modals(p));
    ok(await setPin(s), 'PIN set', [await modals(p), await toasts(p)]);
    ok(await until(async () => !!(await store(p, 'zoew_biometric_unlock_v1')) || Object.keys(await p.evaluate(() => ({ ...localStorage }))).some((k) => /biometric/i.test(k)), 8000), 'finger linked after the PIN', [await toasts(p), Object.keys(await p.evaluate(() => ({ ...localStorage })))]);
    ok((await toasts(p)).some((t) => t.includes('✅ បើករួច')), 'says it is on', await toasts(p));
    const KEY = (await p.evaluate(() => Object.keys(localStorage).find((k) => /biometric/i.test(k)))) || '';
    const rec = JSON.parse((await store(p, KEY)) || '{}');
    ok(rec.mode === 'prf' && !JSON.stringify(rec).includes(PIN) && await f.list() === 1, 'the saved record does not hold the PIN', rec);
    // a protected action opens by finger alone
    await p.waitForTimeout(400); await p.evaluate(() => window.requestEditExchangeRate());
    const names = await p.evaluate(() => Object.keys(window).filter((k) => /xchangeRate/.test(k)));
    const opened = await until(async () => (await modals(p)).includes('exchangeRateModal'), 5000);
    ok(opened, 'exchange rate opens by finger, no PIN typed', [await modals(p), names, await toasts(p)]);
    await p.evaluate(() => window.closeModal && window.closeModal('exchangeRateModal')); await p.waitForTimeout(300);
    // the finger is refused: the PIN box stays and the PIN still works; one more try with the button works too
    await f.verified(false);
    await p.evaluate(() => window.requestEditExchangeRate()); await p.waitForTimeout(1500);
    ok((await modals(p)).includes('pinModal') && !(await modals(p)).includes('exchangeRateModal'), 'finger refused: the PIN box stays', await modals(p));
    pics.push([d + ' PIN box with finger button', await shot(p)]);
    const btn = await p.evaluate(() => { const b = document.getElementById('pinBiometricBtn'); return b ? [b.disabled, b.textContent.trim(), b.getClientRects().length] : null; });
    ok(btn && !btn[0] && btn[2] === 1, 'finger button ready for another try', btn);
    await f.verified(true); await press(s, '#pinBiometricBtn');
    ok(await until(async () => (await modals(p)).includes('exchangeRateModal'), 5000), 'second try with the button opens it', [await modals(p), await toasts(p)]);
    await p.evaluate(() => window.closeModal('exchangeRateModal')); await p.waitForTimeout(300);
    // refused, then the PIN typed by hand
    await f.verified(false); await p.evaluate(() => window.requestEditExchangeRate()); await p.waitForTimeout(1200);
    await p.fill('#securityPinInput', PIN); await press(s, '#pinConfirmBtn');
    ok(await until(async () => (await modals(p)).includes('exchangeRateModal'), 8000), 'finger refused, PIN typed: opens', [await modals(p), s.dialogs]);
    await p.evaluate(() => window.closeModal('exchangeRateModal')); await p.waitForTimeout(300);
    // the box is closed while the finger prompt is still waiting: a finger that comes later opens nothing
    await f.verified(true); await p.evaluate(() => { window.__hold = true; });
    await p.evaluate(() => window.requestEditExchangeRate()); await p.waitForTimeout(700);
    await press(s, '#pinModal .btn-cancel'); await p.waitForTimeout(400); await p.evaluate(() => { window.__hold = false; window.__go(); }); await p.waitForTimeout(1500);
    ok(!(await modals(p)).length, 'box closed while the prompt waits: a late finger opens nothing', await modals(p));
    // app lock: switch on, reload, unlock by finger
    await p.waitForTimeout(300); await drawerRow(p, 'drawerAppLockFlow');
    ok(await until(async () => p.evaluate(() => Object.keys(localStorage).some((k) => /app_lock/i.test(k) && localStorage.getItem(k) === '1')), 8000), 'app lock switched on by finger', [await modals(p), await toasts(p), await p.evaluate(() => Object.keys(localStorage))]);
    const lock = () => p.evaluate(() => { const i = document.getElementById('appLockPinInput'); return !!(i && i.getClientRects().length); });
    await p.evaluate(() => sessionStorage.clear()); await f.verified(false); await p.reload(); await p.waitForTimeout(2600);
    ok(await lock(), 'after a restart the app is locked', [await lock()]); pics.push([d + ' lock screen', await shot(p)]);
    const body = await p.evaluate(() => [...document.querySelectorAll('#historyTableBody tr')].filter((r) => { const b = r.getBoundingClientRect(); const e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return e && r.contains(e); }).length);
    ok(body === 0, 'nothing of the shop can be reached behind the lock', body);
    await f.verified(true);
    const lb = await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.getClientRects().length && /ក្រយៅដៃ|មុខ/.test(x.textContent)); if (b) b.setAttribute('data-lab', 'finger'); return b ? b.textContent.trim() : null; });
    ok(!!lb, 'the lock screen offers the finger', lb); await press(s, '[data-lab=finger]');
    ok(await until(async () => !(await lock()), 8000), 'unlocked by finger', [await lock()]);
    // restart with a good finger: opens by itself
    await p.evaluate(() => sessionStorage.clear()); await p.reload();
    ok(await until(async () => (await p.evaluate(() => !!document.getElementById('historyTableBody'))) && !(await lock()), 9000), 'a restart with a good finger opens by itself', await lock());
    // five wrong PINs on the lock screen, then the finger must wait too
    await f.verified(false); await p.evaluate(() => sessionStorage.clear()); await p.reload(); await p.waitForTimeout(2600);
    for (let i = 0; i < 5; i++) { await p.fill('#appLockPinInput', '000000'); await p.keyboard.press('Enter'); await p.waitForTimeout(900); }
    await f.verified(true); await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.getClientRects().length && /ក្រយៅដៃ|មុខ/.test(x.textContent)); if (b) b.click(); }); await p.waitForTimeout(1200);
    const msg = await p.evaluate(() => document.body.innerText.match(/[^\n]*រង់ចាំ[^\n]*/g) || []);
    ok(await lock() && msg.some((m) => /រង់ចាំ/.test(m)), 'five wrong PINs: one minute wait, the finger does not go around it', [await lock(), msg]);
    await p.evaluate(() => localStorage.setItem('zoew_pin_lockout_until', '0')); await p.fill('#appLockPinInput', PIN); await p.keyboard.press('Enter');
    ok(await until(async () => !(await lock()), 8000), 'after the wait the PIN opens it', [await lock(), msg]);
    // the PIN is changed: the finger link must go, never open with the old PIN
    await drawerRow(p, 'drawerChangePinFlow'); await p.waitForTimeout(1800);
    if ((await modals(p)).includes('pinModal')) { await p.fill('#securityPinInput', PIN); await press(s, '#pinConfirmBtn'); await until(async () => (await modals(p)).includes('changePinModal'), 8000); }
    ok((await modals(p)).includes('changePinModal'), 'change PIN: asks for the new one', await modals(p)); pics.push([d + ' change PIN', await shot(p)]);
    for (const [x, y, say] of [['77', '77', '៦ ខ្ទង់'], ['775533', '775534', 'មិនដូចគ្នា']]) { await p.fill('#changePinNewInput', x); await p.fill('#changePinConfirmInput', y); await press(s, '#changePinSaveBtn'); await p.waitForTimeout(400); const e = await p.evaluate(() => (document.getElementById('changePinError') || {}).textContent || ''); ok(e.includes(say), 'change PIN «' + x + ' / ' + y + '» refused', e); }
    const hash0 = await store(p, 'zoew_security_pin_hash');
    await p.fill('#changePinNewInput', '775533'); await p.fill('#changePinConfirmInput', '775533'); await press(s, '#changePinSaveBtn');
    ok(await until(async () => !(await modals(p)).length && await store(p, 'zoew_security_pin_hash') !== hash0, 9000), 'new PIN set', [await modals(p), await toasts(p)]); await p.waitForTimeout(800);
    ok(!(await store(p, KEY)), 'new PIN: the old finger link is gone', await store(p, KEY));
    // link again, then switch off
    await drawerRow(p, 'drawerBiometricFlow'); await p.waitForTimeout(700); await p.fill('#securityPinInput', '775533'); await press(s, '#pinConfirmBtn');
    ok(await until(async () => !!(await store(p, KEY)), 8000), 'linked again with the new PIN', [await toasts(p), await modals(p)]);
    // the key is wiped from the phone: PIN still works
    await f.forget(); await p.evaluate(() => window.requestEditExchangeRate()); await p.waitForTimeout(1500);
    ok((await modals(p)).includes('pinModal'), 'finger key wiped from the phone: PIN box stays', await modals(p));
    await p.fill('#securityPinInput', '775533'); await press(s, '#pinConfirmBtn'); ok(await until(async () => (await modals(p)).includes('exchangeRateModal'), 8000), 'and the PIN opens it', await modals(p));
    await p.evaluate(() => window.closeModal('exchangeRateModal')); await p.waitForTimeout(300);
    await drawerRow(p, 'drawerBiometricFlow'); await p.waitForTimeout(700);
    if ((await modals(p)).includes('askModal')) await press(s, '#askYesBtn'); await p.waitForTimeout(500);
    ok(!(await store(p, KEY)) && (await toasts(p)).some((t) => t.includes('បានបិទ')), 'switched off', [await store(p, KEY), await toasts(p)]);
    ok(!s.errors.filter((e) => !/ResizeObserver/.test(e)).length, 'no page error', s.errors);
    await s.ctx.close();
}
async function none(d) {
    const ok = (cond, name, detail = '') => { if (cond) pass++; else fail++; console.log((cond ? 'PASS ' : 'FAIL ') + d + ' | ' + name + (cond ? '' : ' :: ' + JSON.stringify(detail).slice(0, 700))); };
    // a phone whose browser has a finger reader but cannot protect the PIN with it (no PRF)
    const s = await open(d, { rows: 3 }); const p = s.page; p.__acceptDialogs = true; await finger(p, { prf: false }); await p.reload(); await p.waitForTimeout(2200);
    await drawerRow(p, 'drawerBiometricFlow'); await p.waitForTimeout(500); await setPin(s); await p.waitForTimeout(2500);
    const keys = await p.evaluate(() => Object.keys(localStorage).filter((k) => /biometric/i.test(k)));
    ok(!keys.length && (await toasts(p)).some((t) => t.includes('❌')), 'reader without key protection: refused, says so', [keys, await toasts(p)]);
    ok(!!(await store(p, 'zoew_security_pin_hash')), 'the PIN just set stays', ''); await s.ctx.close();
}
for (const d of ALL) { try { await run(d); } catch (e) { fail++; console.log('FAIL ' + d + ' threw :: ' + String(e && e.message).split('\n').slice(0, 4).join(' | ')); } }
if (ALL.length) try { await none(ALL[0]); } catch (e) { fail++; console.log('FAIL none threw :: ' + String(e && e.message).split('\n').slice(0, 3).join(' | ')); }
if (process.env.LAB_OUT) { const fs = await import('node:fs'); pics.forEach(([n, b]) => fs.writeFileSync(process.env.LAB_OUT + '/' + n.replace(/\W+/g, '-') + '.jpg', b)); }
console.log(`TOTAL bio pass=${pass} fail=${fail}`);
await closeAll(); process.exit(fail ? 1 : 0);
