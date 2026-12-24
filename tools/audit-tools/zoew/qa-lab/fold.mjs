// Temporary QA lab: is the closing button of every dialog on the screen when it opens? Never merged.
import { closeAll, open } from './kit.mjs';
import { RECIPES, cleanUp, heavySeed } from './recipes.mjs';
const SIZES = (process.env.LAB_SIZES || '360x640,360x720,360x780,375x667,393x852,412x915').split(','); const only = process.env.LAB_ONLY ? new RegExp(process.env.LAB_ONLY) : null; const fs = Number(process.env.LAB_FONT || 0);
for (const wh of SIZES) { const [w, h] = wh.split('x').map(Number); const s = await open('android', { seed: heavySeed(), w, h }); const p = s.page; p.setDefaultTimeout(6000); if (fs) await p.evaluate((k) => { document.documentElement.style.fontSize = k + '%'; }, fs); const out = [];
    for (const [name, go] of RECIPES.filter((x) => !only || only.test(x[0]))) { try { await cleanUp(p); await go(p); await p.waitForTimeout(330);
        const r = await p.evaluate((id) => { const m = document.getElementById(id); const c = m.querySelector('.modal-content') || m; const o = c.getBoundingClientRect(); const q = [...m.querySelectorAll('button')].filter((x) => x.getBoundingClientRect().height > 5 && /^(បិទ|បោះបង់|រំលង|យល់ព្រម|រក្សាទុក|ចាកចេញ)/.test(x.innerText.trim())).pop(); if (!q) return null; const b = q.getBoundingClientRect(); return { t: q.innerText.trim(), under: Math.round(b.bottom - Math.min(o.bottom, innerHeight)) }; }, name.split(':')[0]); if (r && r.under > 0) out.push(name + ' «' + r.t + '» ' + r.under + 'px under'); } catch (e) { out.push(name + ' threw'); } }
    console.log(wh + ' :: ' + (out.join(' ; ') || 'all shown')); await s.ctx.close(); }
await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 2500))]); process.exit(0);
