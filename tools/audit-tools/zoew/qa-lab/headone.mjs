// Temporary QA lab: how wide is the text of the first column head against its cell, on each phone width? Never merged.
import { bigSeed, closeAll, open } from './kit.mjs';
for (const w of (process.env.LAB_WIDTHS || '320,344,360,375,384,393,412,430,480,600,768,820,960').split(',').map(Number)) {
    const s = await open('android', { seed: bigSeed(Number(process.env.ROWS || 12)), w, h: 800 }); const p = s.page; p.setDefaultTimeout(7000); if (process.env.LAB_ADD) await p.addStyleTag({ content: process.env.LAB_ADD });
    await p.evaluate(() => window.switchAppPage('data')); await p.waitForTimeout(500);
    console.log(w, await p.evaluate(() => { const e = document.querySelector('#pageData .history-table th, #pageData table th'); const c = getComputedStyle(e); const g = document.createRange(); g.selectNodeContents(e); const t = document.createElement('span'); t.textContent = e.textContent; t.style.cssText = 'position:absolute;white-space:nowrap;font:' + c.font + ';letter-spacing:' + c.letterSpacing; document.body.append(t); const need = t.getBoundingClientRect().width; t.remove(); const num = [...document.querySelectorAll('#historyTableBody tr[data-id] td:first-child')].slice(0, 3).map((q) => { const n = document.createRange(); n.selectNodeContents(q); return q.textContent.trim() + ':' + Math.round(n.getBoundingClientRect().width); });
        return JSON.stringify({ cell: Math.round(e.getBoundingClientRect().width * 10) / 10, need: Math.round(need * 10) / 10, padL: c.paddingLeft, padR: c.paddingRight, size: c.fontSize, ls: c.letterSpacing, ws: c.whiteSpace, wb: c.wordBreak, ow: c.overflowWrap, lines: new Set([...g.getClientRects()].map((q) => Math.round(q.top))).size, h: Math.round(e.getBoundingClientRect().height), num, cls: e.className }); }));
    await s.ctx.close();
}
await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 2000))]); process.exit(0);
