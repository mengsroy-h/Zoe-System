import { closeAll, open } from './kit.mjs';
import { heavySeed } from './recipes.mjs';
const s = await open(process.env.LAB_DEV || 'android', { seed: heavySeed() }); const p = s.page; const cdp = await s.ctx.newCDPSession(p); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await p.evaluate(() => { window.switchAppPage('entry'); }); await sleep(500);
await p.evaluate(() => { window.__t = []; const n = (t) => (t && t.closest && (t.closest('button') || t).innerText || '').trim().slice(0, 20) + '/' + ((t && t.closest && t.closest('.modal') || {}).id || 'page'); for (const k of ['pointerdown', 'pointerup', 'mousedown', 'click', 'pointercancel']) document.addEventListener(k, (e) => window.__t.push(k + ' ' + Math.round(e.timeStamp) + ' ' + n(e.target)), true); window.uiState.subscribe(() => window.__t.push('ui ' + Math.round(performance.now()) + ' ' + window.uiState.modalStack.join())); });
const b = await p.evaluate(() => { const q = [...document.querySelectorAll('button')].find((x) => /បញ្ចូលច្រើន/.test(x.innerText) && x.getBoundingClientRect().height > 5); const r = q.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
for (let i = 0; i < 2; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...b, id: 1 }] }); await sleep(35); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); if (!i) await sleep(95); }
await sleep(500); console.log((await p.evaluate(() => window.__t)).join('\n')); console.log(await p.evaluate(() => window.openModalIds().filter((i) => window.modalIsOpen(i)).join() + ' at point: ' + (document.elementFromPoint(206, 300) || {}).className));
await s.ctx.close(); await Promise.race([closeAll(), sleep(1500)]); process.exit(0);
