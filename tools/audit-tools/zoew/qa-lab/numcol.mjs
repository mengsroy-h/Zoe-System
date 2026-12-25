// Temporary QA lab: the number column of the scan list and the Locker list on every width: head and the widest numbers must fit on one line. Never merged.
import { bigSeed, closeAll, open } from './kit.mjs';
const DEV = process.env.LAB_DEV || 'android'; let pass = 0, fail = 0;
for (const w of (process.env.LAB_WIDTHS || '280,320,344,360,375,390,412,430,600,700,768,820,992,1024,1280,1440').split(/[;,]/).map(Number)) {
    const s = await open(DEV, { seed: bigSeed(8), w, h: 800 }); const p = s.page; p.setDefaultTimeout(9000); await p.addStyleTag({ content: '*{transition:none!important}' }); await p.evaluate(() => window.switchAppPage('entry')); await p.waitForTimeout(500);
    const r = await p.evaluate(() => {
        const inner = (e) => { const c = getComputedStyle(e); return e.getBoundingClientRect().width - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight); };
        const ruler = document.createElement('span'); ruler.style.cssText = 'position:absolute;white-space:nowrap;visibility:hidden'; document.body.append(ruler); const wide = (text, font) => { ruler.style.font = font; ruler.textContent = text; return Math.round(ruler.getBoundingClientRect().width * 100) / 100; }; const out = {};
        for (const t of document.querySelectorAll('#pageEntry table')) {
            const th = t.querySelector('th'); if (!th || th.getBoundingClientRect().width < 1 || th.textContent.trim() !== 'ល.រ') continue;
            const name = (t.querySelector('tbody') || {}).id; const body = t.querySelector('tbody'); const tr = document.createElement('tr'); const td = document.createElement('td'); td.style.cssText = 'text-align:center;font-weight:700'; td.textContent = '1'; tr.append(td); for (let i = 0; i < 3; i++) tr.append(document.createElement('td')); body.append(tr);
            out[name] = { head: [wide('ល.រ', getComputedStyle(th).font), Math.round(inner(th) * 100) / 100], three: [wide('900', getComputedStyle(td).font), Math.round(inner(td) * 100) / 100], four: [wide('8000', getComputedStyle(td).font), Math.round(inner(td) * 100) / 100] }; tr.remove();
        } ruler.remove(); return out;
    });
    const bad = Object.entries(r).flatMap(([n, v]) => Object.entries(v).filter(([, x]) => x[0] > x[1] + 0.05).map(([k, x]) => n + ' ' + k + ' ' + x.join('/')));
    if (bad.length || !Object.keys(r).length) { fail++; console.log('FAIL ' + w + ' :: ' + bad.join(' · ') + (Object.keys(r).length ? '' : 'no table')); } else { pass++; if (process.env.LAB_VERBOSE) console.log('PASS ' + w + ' ' + JSON.stringify(r)); }
    await s.ctx.close();
}
console.log(`TOTAL numcol ${DEV} pass=${pass} fail=${fail}`); await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 2000))]); process.exit(fail ? 1 : 0);
