// Temporary QA lab: how the finger travels in the trash dialog on the smallest phone. Never merged.
import { closeAll, open } from './kit.mjs';
import { RECIPES, cleanUp, heavySeed } from './recipes.mjs';
import fs from 'node:fs';
const src = fs.readFileSync(new URL('./touch.mjs', import.meta.url), 'utf8'); const body = src.slice(src.indexOf('export async function drag'), src.indexOf('const BG =')).replace('export ', ''); const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const drag = new Function('sleep', body + '; return drag;')(sleep);
const s = await open(process.env.LAB_DEV || 'android-sm', { seed: heavySeed() }); const p = s.page; const cdp = await s.ctx.newCDPSession(p); const go = RECIPES.find(([n]) => n === 'recentlyDeletedModal')[1]; await cleanUp(p); await go(p); await p.waitForTimeout(600);
const see = () => p.evaluate(() => { const m = document.querySelector('#recentlyDeletedModal'); return [...m.querySelectorAll('*')].concat(m).filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 4).map((e) => { const r = e.getBoundingClientRect(); return (e.id || String(e.className)).slice(0, 34) + ' top=' + Math.round(e.scrollTop) + '/' + (e.scrollHeight - e.clientHeight) + ' box=' + Math.round(r.top) + '..' + Math.round(r.bottom) + ' ob=' + getComputedStyle(e).overscrollBehaviorY; }).join(' | ') + ' rows=' + m.querySelectorAll('tr, .trash-card, .trash-item').length; });
console.log('open  ' + await see());
for (let k = 0; k < Number(process.env.N || 26); k++) { const x = 180; await drag(cdp, [x, 494], [x, 124]); await p.waitForTimeout(120); const now = await see(); if (k < 4 || k % 5 === 0 || k > 21) console.log(String(k).padStart(2) + '    ' + now); }
await p.screenshot({ path: process.env.Q + '/trash2.png' }); await Promise.race([closeAll(), sleep(2000)]); process.exit(0);
