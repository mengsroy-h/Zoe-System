// Temporary QA lab: pictures of the parcel list with long row numbers on a tablet and a PC. Never merged.
import { bigSeed, closeAll, open } from './kit.mjs';
const OUT = process.env.LAB_OUT; const rows = Number(process.env.ROWS || 8010);
for (const [dev, w, h] of [['pc-chrome', 1024, 700], ['pc-chrome', 1366, 768], ['atab', 768, 900], ['android', 360, 740]]) {
    const seed = bigSeed(rows); Object.values(seed.zoew_scan_history_cod_dod).forEach((r, i) => { if (i % 3 === 0) { r.callMark = ['no-answer', 'no-connect', 'wrong-number'][(i / 3) % 3]; r.callMarkTime = Date.now(); r.isCalled = true; } });
    const s = await open(dev, { seed, w, h }); const p = s.page; p.setDefaultTimeout(20000); await p.evaluate(() => window.switchAppPage('data')); await p.waitForFunction(() => document.querySelectorAll('#historyTableBody tr[data-id]').length > 5); await p.waitForTimeout(900);
    console.log(dev, w, await p.evaluate(() => [...document.querySelectorAll('#historyTableBody tr[data-id] td:first-child')].slice(0, 6).map((c) => { const g = document.createRange(); g.selectNodeContents(c); return c.textContent.trim() + ':' + new Set([...g.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top / 6))).size; }).join(' ')));
    await p.screenshot({ path: OUT + '/' + dev + '-' + w + '.png' }); await s.ctx.close();
}
await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 2000))]); process.exit(0);
