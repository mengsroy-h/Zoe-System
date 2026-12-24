// Temporary QA lab: how tall is the sticky head of the parcel list on every device, and would scroll-padding keep a focused button below it. Never merged.
import { closeAll, open } from './kit.mjs';
import { cleanUp, heavySeed } from './recipes.mjs';
for (const d of (process.env.LAB_DEVICES || 'pc-chrome,atab-desk,atab,android,tiny').split(',')) {
    const s = await open(d, { seed: heavySeed() }); const p = s.page; await cleanUp(p); await p.evaluate(() => window.switchAppPage('data')); await p.waitForTimeout(600);
    const m = await p.evaluate(() => { const l = document.getElementById('tableResponsive'); const th = l.querySelector('thead th'); const h = th ? th.getBoundingClientRect().height : 0; const cs = getComputedStyle(l); return { head: h, thead: !!th && getComputedStyle(l.querySelector('thead')).display, pad: cs.scrollPaddingTop, over: cs.overflowY, hover: matchMedia('(hover: hover) and (pointer: fine)').matches, w: innerWidth, scroller: l.scrollHeight > l.clientHeight }; });
    console.log(d, JSON.stringify(m));
    for (const fs of [0.8, 1.3]) { const h = await p.evaluate((f) => { document.documentElement.style.setProperty('--fs-unit', f + 'px'); const th = document.querySelector('#tableResponsive thead th'); return th ? th.getBoundingClientRect().height : 0; }, fs); console.log('   fs-unit', fs, h); }
    await s.ctx.close();
}
await closeAll(); process.exit(0);
