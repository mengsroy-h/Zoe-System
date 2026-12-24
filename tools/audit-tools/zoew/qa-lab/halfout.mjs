// Temporary QA lab: the sign-out did not finish inside the phone (the SDK still knows the user, the app is signed out). Which buttons live? Never merged.
import { closeAll, open, press, toasts, url } from './kit.mjs';
const d = process.env.LAB_DEV || 'pc-chrome'; const PIN = '482915';
const NEW = { apiKey: 'k-new', databaseURL: 'https://new-shop.firebaseio.com', projectId: 'new-shop' };
const link = (o) => '#setup=' + encodeURIComponent(Buffer.from(JSON.stringify(o), 'utf8').toString('base64'));
const s = await open(d, { rows: 3, init: `(() => { let sdk; Object.defineProperty(window, 'firebaseSDK', { configurable: true, get: () => sdk, set: (v) => { if (localStorage.getItem('__lab_hang')) { v.getIdTokenResult = () => Promise.resolve({ token: 't', authTime: new Date(Date.now() - 5 * 3600000).toISOString(), claims: {} }); v.signOut = () => new Promise(() => {}); } sdk = v; } }); })();` });
const p = s.page; let loads = 0; p.on('load', () => loads++);
const stack = () => p.evaluate(() => ({ s: window.uiState.modalStack.slice(), check: window.firebaseState.sessionExpiryCheck, user: !!(window.firebaseState.auth || {}).currentUser }));
await p.evaluate(() => localStorage.setItem('__lab_hang', '1'));
await p.goto('about:blank'); await p.goto(url, { waitUntil: 'load' }); await p.waitForTimeout(3000);
console.log('five hours later, the sign-out hangs:', JSON.stringify(await stack()));
await p.waitForTimeout(14000); console.log('after the ceiling:', JSON.stringify(await stack()));
await p.evaluate((h) => { location.hash = h; }, link(NEW)); await p.waitForTimeout(800); console.log('link opened:', JSON.stringify(await stack()), await toasts(p));
const box = (await stack()).s.includes('pinSetupModal') ? 'setup' : 'verify';
loads = 0;
if (box === 'setup') { await p.fill('#newSecurityPinInput', PIN); await p.fill('#confirmSecurityPinInput', PIN); await p.focus('#confirmSecurityPinInput'); } else { await p.fill('#securityPinInput', PIN); await p.focus('#securityPinInput'); }
await p.keyboard.press('Enter'); await p.waitForTimeout(1500); console.log(box + ', Enter:', JSON.stringify(await stack()), 'page loads', loads, await p.evaluate(() => location.href));
await p.waitForTimeout(6000); console.log('later:', JSON.stringify(await stack()), 'page loads', loads, await toasts(p));
await s.ctx.close(); await closeAll();
