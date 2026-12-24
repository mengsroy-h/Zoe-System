// Temporary: what happens to the first tab when a second tab of the same browser opens the app (Firebase)
import { modals, toasts } from './kit.mjs';
import { sleep, tabOf } from './world.mjs';
import { fire, fireDevice, startFire, stopFire } from './fire.mjs';
await startFire();
const init = `window.__said = []; new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) if (n.nodeType === 1 && (n.classList.contains('toast') || (n.parentElement && n.parentElement.classList.contains('toast-container')))) window.__said.push(Math.round(performance.now()) + ' ' + n.textContent.trim().slice(0, 170)); }).observe(document, { childList: true, subtree: true });`;
const a = await fireDevice(process.env.LAB_DEV || 'atab', { init }); const look = (s) => s.page.evaluate(() => [window.__said, [...window.uiState.modalStack], window.firebaseState.isDatabaseConnected, !!window.firebaseState.auth?.currentUser, Object.keys(localStorage).filter((k) => /firebase|session|login|auth/i.test(k)).map((k) => k + '=' + String(localStorage.getItem(k)).slice(0, 60))]);
console.log('A before', JSON.stringify(await look(a))); a.page.on('request', (r) => { if (/googleapis/.test(r.url())) console.log('A req', r.url().slice(0, 90)); });
let b; try { b = await tabOf(a, fire.origin); } catch (e) { console.log(String(e.message).slice(0, 300)); }
for (const t of [500, 3000, 8000]) { await sleep(t); console.log('A', JSON.stringify(await look(a)).slice(0, 1500)); if (b) console.log('B', JSON.stringify(await look(b)).slice(0, 1500)); }
console.log(a.errors, b && b.errors, a.logs.slice(0, 5));
await a.ctx.close(); await stopFire(); process.exit(0);
