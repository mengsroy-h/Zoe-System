// Temporary QA lab: go from the list to the scan page and back, several times, with no change of data. Never merged.
import { closeAll, open } from './kit.mjs';
import { heavySeed } from './recipes.mjs';
const DEV = process.env.LAB_DEV || 'android'; const s = await open(DEV, { seed: heavySeed() }); const p = s.page;
await p.evaluate(() => { const d = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop'); window.__w = []; const l = document.getElementById('tableResponsive'); window.__raw = () => d.get.call(l); Object.defineProperty(l, 'scrollTop', { configurable: true, get() { return d.get.call(this); }, set(v) { const was = d.get.call(this); d.set.call(this, v); window.__w.push(`${Math.round(performance.now())} write ${Math.round(v)} (was ${Math.round(was)}, now ${Math.round(d.get.call(this))})`); } }); l.addEventListener('scroll', () => window.__w.push(`${Math.round(performance.now())} scroll event ${Math.round(d.get.call(l))}`)); });
const look = () => p.evaluate(() => { const l = document.getElementById('tableResponsive'); const L = l.getBoundingClientRect(); const rows = [...l.querySelectorAll('tr[data-id]')].map((r) => ({ id: r.dataset.id, t: Math.round(r.getBoundingClientRect().top) })); return `top ${Math.round(l.scrollTop)} height ${l.scrollHeight} mounted ${rows.length} first seen ${rows.find((r) => r.t >= L.top)?.id}`; });
console.log('at start: page ' + await p.evaluate(() => window.uiState.currentAppPage) + ' ' + await look());
const steps = (process.env.STEPS || '0,0,0,700,700,2500,2500').split(',').map(Number); if (process.env.TRACE) await p.evaluate(() => { window.__w = []; });
for (const top of steps) {
    await p.evaluate(() => window.switchAppPage('data')); await p.waitForTimeout(500); await p.evaluate((v) => { window.__w.push('set'); document.getElementById('tableResponsive').scrollTop = v; }, top); await p.waitForTimeout(400); const a = await look(); await p.evaluate(() => window.__w.push('==== hide')); await p.evaluate(() => window.switchAppPage('entry')); await p.waitForTimeout(500);
    const now = await p.evaluate(() => { window.__w.push('==== back'); window.switchAppPage('data'); return null; }); await p.waitForTimeout(700); console.log(`set ${top}: ${a}   ➜ back: ${await look()}`); if (process.env.TRACE) console.log((await p.evaluate(() => window.__w.splice(0))).map((q) => '     ' + q).join('\n'));
}
await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 2000))]); process.exit(0);
