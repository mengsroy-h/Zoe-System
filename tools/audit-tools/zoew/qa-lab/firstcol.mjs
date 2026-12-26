// Temporary QA lab: the first column of the parcel list on every engine: the head and the widest row numbers (1–4 digits, plain and marked) must fit on one line. Never merged.
import { bigSeed, closeAll, open } from './kit.mjs';
const DEV = process.env.LAB_DEV || 'android'; let pass = 0, fail = 0;
for (const w of (process.env.LAB_WIDTHS || '280,320,344,360,375,390,393,402,412,430,440,480,600,768,820,1024').split(/[;,]/).map(Number)) {
    const s = await open(DEV, { seed: bigSeed(8), w, h: 800, dpr: w < 700 ? 3 : w < 1024 ? 2 : 1 }); const p = s.page; p.setDefaultTimeout(9000); await p.addStyleTag({ content: '*{transition:none!important}' }); await p.evaluate(() => window.switchAppPage('data')); await p.waitForTimeout(700);
    const r = await p.evaluate(() => {
        const cell = document.querySelector('#historyTableBody tr[data-id] td:first-child'); const inner = (e) => { const c = getComputedStyle(e); return e.getBoundingClientRect().width - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight) - parseFloat(c.borderLeftWidth) - parseFloat(c.borderRightWidth); };
        const ruler = document.createElement('span'); ruler.style.cssText = 'position:absolute;white-space:nowrap;visibility:hidden'; document.body.append(ruler);
        const widest = (from, to) => { let m = 0, who = 0; for (let n = from; n <= to; n++) { ruler.textContent = n; const x = ruler.getBoundingClientRect().width; if (x > m) { m = x; who = n; } } return [who, Math.round(m * 100) / 100]; };
        const look = (long, mark) => { const old = cell.className; cell.className = long ? 'row-num-long' : ''; let e = cell; let made = null; if (mark) { made = document.createElement('span'); made.className = 'row-num-mark'; made.textContent = '1'; cell.append(made); e = made; } const c = getComputedStyle(e); ruler.style.font = c.font; const room = Math.round((mark ? inner(cell) - (made.getBoundingClientRect().width - inner(made)) : inner(cell)) * 100) / 100; const w = long ? widest(1000, 9999) : widest(1, 999); if (made) made.remove(); cell.className = old; return { widest: w[0], need: w[1], room, font: c.fontSize, family: c.fontFamily.slice(0, 24) }; };
        const head = [...document.querySelectorAll('#pageData table th')].find((x) => x.getBoundingClientRect().width > 0); const hc = getComputedStyle(head); ruler.style.font = hc.font; ruler.textContent = head.textContent.trim(); const h = { text: ruler.textContent, need: Math.round(ruler.getBoundingClientRect().width * 100) / 100, room: Math.round(inner(head) * 100) / 100, high: Math.round(head.getBoundingClientRect().height) };
        const out = { head: h, plain: look(false, false), long: look(true, false), marked: look(false, true), 'long marked': look(true, true) }; ruler.remove(); return out;
    });
    const loaded = await p.evaluate(() => document.fonts.check('12px "Kantumruy Pro"', '900'));
    const bad = Object.entries(r).filter(([, v]) => v.need > v.room + 0.05); if (bad.length || !loaded) { fail++; console.log('FAIL ' + w + ' font=' + loaded + ' :: ' + JSON.stringify(Object.fromEntries(bad))); } else { pass++; if (process.env.LAB_VERBOSE) console.log('PASS ' + w + ' ' + JSON.stringify(r)); }
    await s.ctx.close();
}
console.log(`TOTAL firstcol ${DEV} pass=${pass} fail=${fail}`); await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 2000))]); process.exit(fail ? 1 : 0);
