// Temporary QA lab: a PC window under 992px: the wheel hides the bottom bar; then the list becomes short. Can the mouse bring the bar back? Never merged.
import { closeAll, open } from './kit.mjs';
import { heavySeed } from './recipes.mjs';
const W = Number(process.env.LAB_W || 960), H = Number(process.env.LAB_H || 900);
const s = await open('pc-chrome', process.env.ROWS ? { rows: Number(process.env.ROWS), w: W, h: H } : { seed: heavySeed(), w: W, h: H }); const p = s.page;
const bar = () => p.evaluate(() => { const b = document.getElementById('pageTabBar').getBoundingClientRect(); const l = document.getElementById('tableResponsive'); return { hidden: document.body.classList.contains('chrome-hidden'), barTop: Math.round(b.top), shown: getComputedStyle(document.getElementById('pageTabBar')).display !== 'none' && b.top < innerHeight - 10, rows: document.querySelectorAll('#historyTableBody tr[data-id]').length, list: [Math.round(l.scrollTop), l.scrollHeight, l.clientHeight], pages: [Math.round(document.getElementById('appPages').scrollTop), document.getElementById('appPages').scrollHeight, document.getElementById('appPages').clientHeight] }; });
const wheel = async (dy, n = 1) => { for (let i = 0; i < n; i++) { await p.mouse.wheel(0, dy); await p.waitForTimeout(120); } await p.waitForTimeout(700); };
const keep = (n) => p.evaluate((left) => { const now = window.firebaseSDK; const rows = [...document.querySelectorAll('#historyTableBody tr[data-id]')].map((r) => r.dataset.id); return rows.length; }, n);
await p.evaluate(() => window.switchAppPage('data')); await p.waitForTimeout(600);
const box = await p.evaluate(() => { const l = document.getElementById('tableResponsive').getBoundingClientRect(); return [l.left + l.width / 2, Math.min(l.top + 200, innerHeight - 120)]; }); await p.mouse.move(...box);
console.log('start   ', JSON.stringify(await bar()));
await wheel(120, 8); console.log('wheeled ', JSON.stringify(await bar()));
const ids = await p.evaluate(() => [...document.querySelectorAll('#historyTableBody tr[data-id]')].map((r) => r.dataset.id));
const how = process.env.HOW || 'remote'; const left = Number(process.env.LEFT || 2);
if (how === 'remote') await p.evaluate((gone) => Promise.all(gone.map((id) => window.firebaseSDK.set({ path: 'zoew_scan_history_cod_dod/' + id }, null))), ids.slice(left));
if (how === 'close') for (const id of ids) { await p.evaluate((q) => document.querySelector(`tr[data-id="${q}"] .close-btn`)?.click(), id); await p.waitForTimeout(160); }
if (how === 'search') { await p.fill('#phoneSearchInput', '0998877').catch((e) => console.log('search', String(e.message).split('\n')[0])); }
await p.waitForTimeout(1500); console.log('short   ', JSON.stringify(await bar()));
await wheel(-120, 6); console.log('wheel up', JSON.stringify(await bar()));
await wheel(120, 3); await wheel(-120, 3); console.log('down+up ', JSON.stringify(await bar()));
await p.mouse.move(W / 2, 120); await wheel(-120, 4); console.log('over top', JSON.stringify(await bar()));
await p.keyboard.press('PageUp'); await p.waitForTimeout(500); console.log('PageUp  ', JSON.stringify(await bar()));
await p.mouse.click(W / 2, 700); await p.waitForTimeout(500); console.log('click   ', JSON.stringify(await bar()));
await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 2000))]); process.exit(0);
