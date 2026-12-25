// Temporary QA lab: do the table heads and large amounts wrap on phones, and how does it look? Never merged.
import fs from 'node:fs';
import { bigSeed, closeAll, open } from './kit.mjs';
let pass = 0, fail = 0; const OUT = process.env.LAB_OUT; if (OUT) fs.mkdirSync(OUT, { recursive: true });
for (const dev of (process.env.LAB_DEVICES || 'android,android-sm,pc-chrome').split(',')) {
    const seed = bigSeed(12); const rows = Object.values(seed.zoew_scan_history_cod_dod); const big = [[1234.5, 0], [99999.99, 0], [12345.67, 1234.5], [250, 10.25], [88888.88, 88888.88]];
    (process.env.LAB_TOP ? rows.slice(-5) : rows.slice(0, 5)).forEach((r, i) => { [r.cod, r.dod] = big[i]; r.price = r.cod + r.dod; Object.assign(r.barcodes[0], { cod: r.cod, dod: r.dod }); });
    const s = await open(dev, { seed }); const p = s.page; p.setDefaultTimeout(7000);
    for (const page of ['data', 'entry']) {
        await p.evaluate((q) => window.switchAppPage(q), page); await p.waitForTimeout(700);
        const r = await p.evaluate(() => { const lines = (e) => { const g = document.createRange(); g.selectNodeContents(e); return new Set([...g.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top))).size; }; const seen = (e) => { const q = e.getBoundingClientRect(); return q.width > 0 && q.height > 0; };
            return [...document.querySelectorAll('.app-page th')].filter(seen).map((e) => `${e.textContent.trim()}: ${Math.round(e.getBoundingClientRect().width)}px ${lines(e)} line(s)`).join(' · '); });
        if (process.env.LAB_TOP) await p.evaluate(() => document.getElementById('tableResponsive').scrollIntoView()); console.log(dev, page, r); for (const cell of r.split(' · ')) { const n = Number((/ (\d+) line/.exec(cell) || [])[1]); if (n <= (cell.startsWith('Locker') ? 2 : 1)) pass++; else { fail++; console.log('FAIL  ' + dev + ' ' + page + ' ' + cell); } } if (OUT) await p.screenshot({ path: `${OUT}/${dev}-${page}.png` });
    }
    await s.ctx.close();
}
console.log(`TOTAL headwrap pass=${pass} fail=${fail}`);
await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 2000))]); process.exit(fail ? 1 : 0);
