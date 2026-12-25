// Temporary QA lab: does the row number of a busy day (100+, 1000+) break into two lines in its narrow column? Never merged.
import fs from 'node:fs';
import { bigSeed, closeAll, open } from './kit.mjs';
const OUT = process.env.LAB_OUT; if (OUT) fs.mkdirSync(OUT, { recursive: true });
for (const rows of (process.env.ROWS || '130,1150').split(',').map(Number)) for (const w of (process.env.LAB_WIDTHS || '360,393,412,430,820').split(',').map(Number)) {
    const seed = bigSeed(rows); Object.values(seed.zoew_scan_history_cod_dod).forEach((r, i) => { if (process.env.LAB_MARKS && i % 3 === 0) { r.callMark = ['no-answer', 'no-connect', 'wrong-number'][(i / 3) % 3]; r.callMarkTime = Date.now(); r.isCalled = true; } }); const s = await open('android', { seed, w, h: 800 }); const p = s.page; p.setDefaultTimeout(9000); if (process.env.LAB_ADD) await p.addStyleTag({ content: process.env.LAB_ADD });
    await p.evaluate(() => window.switchAppPage('data')); await p.waitForTimeout(900);
    console.log(rows, w, await p.evaluate(() => { const lines = (e) => { const g = document.createRange(); g.selectNodeContents(e); return new Set([...g.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top))).size; };
        const th = document.querySelector('#pageData table th'); const cells = [...document.querySelectorAll('#historyTableBody tr[data-id] td:first-child')].slice(0, 4); const over = cells.map((c) => { const g = document.createRange(); g.selectNodeContents(c); const r = g.getBoundingClientRect(), q = c.getBoundingClientRect(); return Math.round(Math.max(r.right - q.right, q.left - r.left)); });
        return JSON.stringify({ head: lines(th), headH: Math.round(th.getBoundingClientRect().height), nums: cells.map((c) => c.textContent.trim() + ' ➜ ' + lines(c) + ' line(s)'), over, cellW: Math.round(cells[0].getBoundingClientRect().width * 10) / 10, font: getComputedStyle(cells[0]).fontSize, pad: getComputedStyle(cells[0]).paddingLeft }); }));
    if (OUT) { await p.evaluate(() => { document.getElementById('tableResponsive').scrollIntoView(); }); await p.screenshot({ path: `${OUT}/${rows}-${w}.png` }); }
    await s.ctx.close();
}
await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 2000))]); process.exit(0);
