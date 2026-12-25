// Temporary QA lab: widest three- and four-digit row number of the parcel list against its cell, per phone width. Never merged.
import { bigSeed, closeAll, open } from './kit.mjs';
for (const w of (process.env.LAB_WIDTHS || '280,320,344,360,375,393,412,430,480,600').split(',').map(Number)) {
    const s = await open('android', { seed: bigSeed(8), w, h: 800 }); const p = s.page; p.setDefaultTimeout(9000); if (process.env.LAB_ADD) await p.addStyleTag({ content: process.env.LAB_ADD });
    await p.evaluate(() => window.switchAppPage('data')); await p.waitForTimeout(600);
    console.log(w, await p.evaluate(() => { const c = document.querySelector('#historyTableBody tr[data-id] td:first-child'); const st = getComputedStyle(c); const t = document.createElement('span'); t.style.cssText = 'position:absolute;white-space:nowrap;font:' + st.font; document.body.append(t); const wide = (from, to) => { let m = 0, who = 0; for (let n = from; n <= to; n++) { t.textContent = n; const x = t.getBoundingClientRect().width; if (x > m) { m = x; who = n; } } return who + ':' + Math.round(m * 100) / 100; };
        const at = (f) => { t.style.fontSize = f + 'px'; return [wide(100, 999), wide(1000, 9999)]; }; const unit = parseFloat(st.fontSize) / 9.5; return JSON.stringify({ cell: Math.round(c.getBoundingClientRect().width * 100) / 100, now: st.fontSize, 'at 9.5': at(9.5 * unit), 'at 8.5': at(8.5 * unit), 'at 8': at(8 * unit) }); }));
    await s.ctx.close();
}
await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 2000))]); process.exit(0);
