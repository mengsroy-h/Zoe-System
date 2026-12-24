// Temporary QA lab: the app is opened again while the sign-in server of Google does not answer (a line that hangs). The person must stay signed in. Firebase only. Never merged.
import { modals, toasts } from './kit.mjs';
import { sleep, until } from './world.mjs';
import { fire, fireDevice, startFire, stopFire } from './fire.mjs';
await startFire(); const DEVICE = process.env.LAB_DEV || 'atab'; const HANG = Number(process.env.LAB_HANG || 20000); const WHAT = process.env.LAB_WHAT || 'identitytoolkit|securetoken';
let hang = false; const held = []; const t0 = Date.now(); const at = () => ((Date.now() - t0) / 1000).toFixed(1);
const hold = async (r) => { const u = r.request().url(); if (!hang || r.request().method() === 'OPTIONS') { await r.fallback(); return; } console.log(at(), 'held', u.slice(0, 80)); await new Promise((f) => held.push(f)); await r.fallback().catch(() => {}); };
const s = await fireDevice(DEVICE); await s.ctx.route(new RegExp('^https://(' + WHAT + ')\\.googleapis\\.com/'), hold); const look = () => s.page.evaluate(() => ({ user: !!(window.firebaseState && window.firebaseState.auth && window.firebaseState.auth.currentUser), live: !!(window.firebaseState && window.firebaseState.isDatabaseInitialized), stack: window.uiState ? [...window.uiState.modalStack] : null, status: (document.getElementById('firebaseStatusText') || {}).textContent, flag: sessionStorage.getItem('zoe_auth_recovery_attempted') })).catch((e) => 'page is loading: ' + String(e.message).slice(0, 60));
await s.page.reload({ waitUntil: 'load' }); await until(async () => (await look()).live, 20000); console.log(at(), 'refresh with a good line', JSON.stringify(await look()));
s.page.on('load', () => console.log(at(), 'the page was loaded again'));
hang = true; await s.page.reload({ waitUntil: 'load' }); for (let i = 0; i < 14; i++) { await sleep(HANG / 10); console.log(at(), JSON.stringify(await look()), JSON.stringify(await toasts(s.page).catch(() => 0))); if (i === 9) { hang = false; for (const f of held.splice(0)) f(); console.log(at(), 'the line is back'); } }
await until(async () => (await look()).live, 15000); const end = await look(); console.log((end.user && end.live ? 'ok    ' : 'FAIL  ') + 'after the line came back the person is ' + (end.user ? 'signed in' : 'signed out') + ' ' + JSON.stringify(end));
await s.ctx.close(); await stopFire(); process.exit(end.user && end.live ? 0 : 1);
