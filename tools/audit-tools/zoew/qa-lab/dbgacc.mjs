import { call, device, pinIfAsked, sleep, startWorld, stopWorld, tap, until, visible, world } from './world.mjs';
await startWorld();
const L = '/#setup=' + encodeURIComponent(Buffer.from(JSON.stringify({ ...world.config, invite: 'ABCD-ABCD-ABCD-ABCD-ABCD' }), 'utf8').toString('base64'));
const REC = "window.__t = []; const T0 = Date.now(); new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) { if (n.nodeType === 1 && n.closest && n.closest('[class*=toast]')) window.__t.push((Date.now() - T0) + ' ' + (n.textContent || '').trim().slice(0, 160)); } }).observe(document, { childList: true, subtree: true });";
const s = await device('pc-chrome', { user: 'sokha', init: REC });
if (process.env.LAB_PINFIRST) { await call(s, 'requestEditExchangeRate'); console.log('pin first', await pinIfAsked(s)); await sleep(300); }
s.accept = true; await call(s, 'logoutApp'); await until(() => visible(s, 'loginModal'), 10000); await sleep(500);
const again = await s.ctx.newPage(); const t = { ...s, page: again }; await again.goto(world.origin + L, { waitUntil: 'commit' });
let last = ''; const T = Date.now(); for (let i = 0; i < 160; i++) { await sleep(40); const v = JSON.stringify(await again.evaluate(() => ({ url: location.href.slice(-24), stack: window.uiState && window.uiState.modalStack, card: !!document.getElementById('configLinkConnectBtn'), login: getComputedStyle(document.getElementById('loginModal') || document.body).display })).catch((e) => String(e.message).slice(0, 80))); if (v !== last) { console.log(Date.now() - T, v); last = v; } }
console.log(JSON.stringify(await again.evaluate(() => window.__t)));
if (await visible(t, 'pinSetupModal') || await visible(t, 'pinModal')) { console.log('pin', await pinIfAsked(t)); await sleep(800); console.log(JSON.stringify(await again.evaluate(() => ({ stack: window.uiState.modalStack, card: !!document.getElementById('configLinkConnectBtn') })))); }
if (process.env.LAB_SHOTS) await again.screenshot({ path: process.env.LAB_SHOTS + '/dbgacc.png' });
await stopWorld(); process.exit(0);
