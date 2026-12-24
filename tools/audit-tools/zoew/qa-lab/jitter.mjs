// Temporary QA lab: does a row stand still? Never merged.
import { closeAll, open } from './kit.mjs';
import { cleanUp, heavySeed } from './recipes.mjs';
for (const d of (process.env.LAB_DEVICES || 'android-sm').split(',')) {
    const s = await open(d, { seed: heavySeed() }); const p = s.page; const W = s.dev.w, H = s.dev.h; await cleanUp(p);
    const still = (ms) => p.evaluate((t) => new Promise((done) => { const l = document.getElementById('tableResponsive'); const seen = []; const t0 = performance.now(); let n = 0; const tick = () => { n++; const row = [...l.querySelectorAll('tbody tr[data-id]')][8]; const r = row ? row.getBoundingClientRect() : { top: 0, height: 0 }; const v = [row ? row.dataset.id : '-', Math.round(r.top * 10) / 10, Math.round(r.height), Math.round(l.scrollTop), l.scrollHeight].join('|'); if (seen[seen.length - 1] !== v) seen.push(v); if (performance.now() - t0 < t) requestAnimationFrame(tick); else done({ frames: n, changes: seen.length - 1, seen: seen.slice(0, 12) }); }; tick(); }), ms);
    for (const [name, go] of [['at rest, top', async () => { await p.evaluate(() => window.switchAppPage('data')); }], ['scrolled 300', async () => { await p.evaluate(() => { document.getElementById('tableResponsive').scrollTop = 300; }); }],
        ['turned to landscape', async () => { await p.setViewportSize({ width: H, height: W }); }], ['turned back', async () => { await p.setViewportSize({ width: W, height: H }); }], ['scrolled 300 again', async () => { await p.evaluate(() => { document.getElementById('tableResponsive').scrollTop = 300; }); }], ['scrolled 1500', async () => { await p.evaluate(() => { document.getElementById('tableResponsive').scrollTop = 1500; }); }]]) { await go(); await p.waitForTimeout(700); console.log(d, name, JSON.stringify(await still(1200))); }
    const m = p.locator('#tableResponsive tbody tr[data-id] .more-btn').nth(8); const t = Date.now(); await m.scrollIntoViewIfNeeded({ timeout: 5000 }).then(() => console.log('scrolled into view after', Date.now() - t), (e) => console.log('NOT stable:', String(e.message).split('\n').slice(0, 9).join(' / '))); await s.ctx.close();
}
await closeAll(); process.exit(0);
