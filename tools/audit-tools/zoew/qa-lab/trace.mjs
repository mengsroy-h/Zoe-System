// Temporary QA lab: print every Tab stop of one dialog. Never merged.
import { closeAll, open } from './kit.mjs';
import { RECIPES, heavySeed } from './recipes.mjs';
const R = Object.fromEntries(RECIPES); const names = (process.env.LAB_ONLY || 'monthlyReportModal').split(','); const N = Number(process.env.LAB_N || 12); const keys = (process.env.LAB_KEYS || 'Tab').split(',');
await Promise.all(names.flatMap((name) => keys.map(async (key) => {
    const s = await open(process.env.LAB_DEV || 'pc-chrome', { seed: heavySeed(), h: Number(process.env.LAB_H || 520) }); const p = s.page; p.setDefaultTimeout(6000); const out = [];
    await p.evaluate(() => { document.activeElement && document.activeElement.blur(); }); await R[name](p); await p.waitForTimeout(500);
    for (let i = 0; i < N; i++) { const before = await p.evaluate(() => performance.now()); await p.keyboard.press(key); await p.waitForTimeout(40); out.push(await p.evaluate(() => { const e = document.activeElement; const r = e.getBoundingClientRect(); return (e.id ? '#' + e.id : e.tagName.toLowerCase() + '.' + String(e.className).split(' ').slice(0, 2).join('.')) + ' «' + (e.textContent || e.placeholder || '').trim().replace(/\s+/g, ' ').slice(0, 14) + '» ' + Math.round(r.top) + '..' + Math.round(r.bottom); })); }
    console.log('== ' + name + ' ' + key + ' (screen ' + (process.env.LAB_H || 520) + ')\n   ' + out.join('\n   ')); await s.ctx.close();
}))); await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 3000))]); process.exit(0);
