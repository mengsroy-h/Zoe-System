// Temporary QA lab: narrow phones: do the cells of the two lists overlap, and do money numbers break in two? Never merged.
import { closeAll, open } from './kit.mjs';
import { cleanUp, heavySeed } from './recipes.mjs';
const OUT = '/tmp/claude-0/s/055719161725/scratchpad/qa/shots/land/'; const WIDTHS = (process.env.WIDTHS || '280,320,344,360,390,412').split(',').map(Number); const TAG = process.env.TAG || '';
for (const w of WIDTHS) {
    const s = await open('android', { seed: heavySeed(), w, h: 720 }); const p = s.page; await cleanUp(p);
    for (const [page, sel] of [['entry', '#entryListResponsive, #entryTableResponsive, .entry-list'], ['data', '#tableResponsive']]) {
        await p.evaluate((q) => window.switchAppPage(q), page); await p.waitForTimeout(500);
        const r = await p.evaluate(() => {
            const shown = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
            const out = { rows: 0, overlap: [], split: [], wide: [] };
            const table = [...document.querySelectorAll('table')].filter((t) => shown(t) && t.querySelector('tbody tr') && t.closest('.app-page, #pageEntry, #pageData, main, section')).sort((a, b) => b.querySelectorAll('tbody tr').length - a.querySelectorAll('tbody tr').length)[0];
            if (!table) return null;
            for (const tr of [...table.querySelectorAll('tbody tr')].slice(0, 14)) { if (!shown(tr)) continue; out.rows++;
                const cells = [...tr.children].filter(shown); const boxes = cells.map((c) => { const range = document.createRange(); range.selectNodeContents(c); const rects = [...range.getClientRects()].filter((x) => x.width > 1); return { l: Math.min(...rects.map((x) => x.left)), r: Math.max(...rects.map((x) => x.right)), rects, t: c.innerText.trim().slice(0, 26) }; });
                for (let i = 0; i + 1 < boxes.length; i++) { const hit = boxes[i].rects.some((a) => boxes[i + 1].rects.some((b) => a.right > b.left + 1 && a.left < b.right - 1 && a.bottom > b.top + 1 && a.top < b.bottom - 1)); if (hit) out.overlap.push(boxes[i].t.replace(/\n/g, ' ') + ' ⟷ ' + boxes[i + 1].t); }
                const walk = document.createTreeWalker(tr, NodeFilter.SHOW_TEXT); while (walk.nextNode()) { const n = walk.currentNode; for (const m of n.data.matchAll(/\$?\d[\d,]*\.?\d*/g)) { const g = document.createRange(); g.setStart(n, m.index); g.setEnd(n, m.index + m[0].length); const lines = new Set([...g.getClientRects()].map((x) => Math.round(x.top))); if (lines.size > 1 && /\$/.test(m[0])) out.split.push(m[0]); } } }
            const box = table.parentElement; if (box.scrollWidth > box.clientWidth + 1) out.wide.push(box.scrollWidth + '>' + box.clientWidth);
            table.scrollIntoView({ block: 'start' }); return out; });
        console.log(w, page, JSON.stringify(r)); await p.waitForTimeout(200); await p.screenshot({ path: OUT + 'narrow' + TAG + '-' + w + '-' + page + '.png' });
    }
    await s.ctx.close();
}
await closeAll(); process.exit(0);
