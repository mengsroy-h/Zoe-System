// Temporary QA lab: phone in landscape: what scrolls, and can a finger reach the last row and its buttons? Never merged.
import { closeAll, open } from './kit.mjs';
import { cleanUp, heavySeed } from './recipes.mjs';
const DEV = process.env.LAB_DEV || 'android-land', OUT = '/tmp/claude-0/s/055719161725/scratchpad/qa/shots/land/';
const s = await open(DEV, { seed: heavySeed() }); const p = s.page; const cdp = await s.ctx.newCDPSession(p);
const P = (x, y) => [{ x: Math.round(x), y: Math.round(y), id: 1, radiusX: 4, radiusY: 4, force: 1 }]; const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts }); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function drag(a, b) { await T('touchStart', P(...a)); for (let i = 1; i <= 7; i++) { await T('touchMove', P(a[0] + (b[0] - a[0]) * i / 7, a[1] + (b[1] - a[1]) * i / 7)); await sleep(9); } await sleep(45); await T('touchEnd', []); await sleep(60); }
await cleanUp(p); await p.evaluate(() => window.switchAppPage('data')); await p.waitForTimeout(600);
const look = () => p.evaluate(() => { const l = document.getElementById('tableResponsive'); const chain = []; for (let n = l; n; n = n.parentElement) { const c = getComputedStyle(n); const r = n.getBoundingClientRect(); if (/(auto|scroll)/.test(c.overflowY) || n === l || n.id) chain.push((n.id || n.className || n.tagName).toString().slice(0, 30) + ' ov=' + c.overflowY + ' osb=' + c.overscrollBehaviorY + ' top=' + Math.round(r.top) + ' h=' + Math.round(r.height) + ' st=' + Math.round(n.scrollTop) + '/' + (n.scrollHeight - n.clientHeight)); } return chain; });
console.log('start', JSON.stringify(await look(), null, 1)); await p.screenshot({ path: OUT + DEV + '-0.png' });
const W = s.dev.w, H = s.dev.h; await p.evaluate(() => { const l = document.getElementById('tableResponsive'); l.scrollTop = l.scrollHeight; }); await sleep(300);
for (let i = 0; i < 34; i++) { await drag([W / 2, H * 0.75], [W / 2, H * 0.35]); const a = await look(); if (i % 6 === 0 || i > 31) console.log(i, a[0], a.find((x) => x.startsWith("appPages"))); }
await p.screenshot({ path: OUT + DEV + '-end.png' });
const z = await p.evaluate(() => { const rows = [...document.querySelectorAll('#tableResponsive tbody tr[data-id]')]; const r = rows[rows.length - 1].getBoundingClientRect(); return { n: rows.length, top: r.top, bottom: r.bottom, H: innerHeight }; }); console.log('last row', JSON.stringify(z)); await s.ctx.close(); await closeAll(); process.exit(0);
