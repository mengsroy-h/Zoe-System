// Temporary QA lab: Shift+Tab over the top edge of the parcel list on a phone, with the rows above already seen (WALK=1) or never drawn (WALK=0). Never merged.
import { closeAll, open } from './kit.mjs';
import { heavySeed } from './recipes.mjs';
const DEV = process.env.LAB_DEV || 'android'; const s = await open(DEV, { seed: heavySeed() }); const p = s.page;
await p.evaluate(() => window.switchAppPage('data')); await p.waitForTimeout(700); if (process.env.LAB_ADD) await p.addStyleTag({ content: process.env.LAB_ADD });
if (process.env.FULL) { await p.evaluate(() => { document.getElementById('appPages').scrollTop = 99999; }); await p.waitForTimeout(500); }
const walk = process.env.WALK !== '0'; let tried = 0, covered = 0, worst = 0; const say = [];
if (walk) await p.evaluate(async () => { const l = document.getElementById('tableResponsive'); const frame = () => new Promise((r) => requestAnimationFrame(r)); for (let y = 0; y <= 2600; y += 60) { l.scrollTop = y; await frame(); await frame(); } });
for (let d = 0; d <= 144; d += 12) {
    const from = await p.evaluate(async (off) => {
        const l = document.getElementById('tableResponsive'); const frame = () => new Promise((r) => requestAnimationFrame(r)); const wait = async (n) => { while (n--) await frame(); };
        l.scrollTop = 1600; await wait(12); const head = l.querySelector('thead th').getBoundingClientRect();
        const row = [...l.querySelectorAll('tr[data-id]')].find((r) => r.getBoundingClientRect().top > head.bottom); l.scrollTop += row.getBoundingClientRect().top - (head.bottom + off); await wait(12);
        const live = l.querySelector(`tr[data-id="${row.dataset.id}"]`); const e = live.querySelector('button, a[href]'); e.focus({ preventScroll: true }); return { row: row.dataset.id, top: Math.round(l.scrollTop) };
    }, d);
    await p.evaluate(() => { const l = document.getElementById('tableResponsive'); window.__trail = []; const t = () => { const e = document.activeElement; window.__trail.push([Math.round(l.scrollTop), Math.round(e.getBoundingClientRect().top), Math.round(l.scrollHeight), document.body.classList.contains('chrome-hidden') ? 1 : 0].join('/')); if (window.__trail.length < 30) requestAnimationFrame(t); }; requestAnimationFrame(t); });
    await p.keyboard.press('Shift+Tab'); await p.waitForTimeout(700);
    const q = await p.evaluate(() => { const l = document.getElementById('tableResponsive'), e = document.activeElement; const r = e.getBoundingClientRect(), L = l.getBoundingClientRect(), h = l.querySelector('thead th').getBoundingClientRect(), bar = document.getElementById('pageTabBar').getBoundingClientRect(); const bottom = Math.min(L.bottom, innerHeight, bar.height && bar.top > innerHeight / 2 ? bar.top : 1e9); const t = window.__trail.filter((x, i, a) => !i || x !== a[i - 1]); return { row: e.closest('tr')?.dataset.id, w: (e.textContent || '').trim().slice(0, 10), h: Math.round(r.height), at: Math.round(r.top), over: Math.round(Math.max(0, h.bottom - r.top)), under: Math.round(Math.max(0, r.bottom - bottom)), trail: t.join(' ') }; });
    tried++; const by = Math.min(q.h, Math.max(q.over, q.under)); if (by > 1) { covered++; if (by > worst) worst = by; }
    say.push(`+${d} ${from.row}@${from.top} ➜ ${q.row} ${q.w} ${by}/${q.h} · ${q.trail}`);
}
console.log(await p.evaluate(() => { const l = document.getElementById('tableResponsive').getBoundingClientRect(), b = document.getElementById('pageTabBar').getBoundingClientRect(); return `list ${Math.round(l.top)}..${Math.round(l.bottom)} bar ${Math.round(b.top)} pages ${document.getElementById('appPages').scrollTop}`; }));
console.log(`${DEV} walk=${walk}: ${tried} stops, covered ${covered}, worst ${worst}px`); if (process.env.SAY) console.log(say.join('\n'));
await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 2000))]); process.exit(0);
