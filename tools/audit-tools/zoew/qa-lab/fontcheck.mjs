// Temporary QA lab: which font does the browser really draw with? Never merged.
import { closeAll, open } from './kit.mjs';
import { cleanUp, heavySeed } from './recipes.mjs';
import { served } from './fonts.mjs';
const s = await open('android', { seed: heavySeed() }); const p = s.page; await cleanUp(p); await p.evaluate(() => window.switchAppPage('data')); await p.waitForTimeout(900);
const cdp = await s.ctx.newCDPSession(p); await cdp.send('DOM.enable'); await cdp.send('CSS.enable'); const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
for (const q of ['h1', '#pageData h2, #pageData h3, .section-title', '.phone-clickable', '.price-figures', '.count-badge', '#btnFilterToday']) { const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: q }); if (!nodeId) { console.log(q, 'none'); continue; } const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId }); console.log(q, fonts.map((f) => f.familyName + (f.isCustomFont ? ' (web font)' : ' (system)') + ' ' + f.glyphCount).join(' + ')); }
console.log(JSON.stringify(served), await p.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family + ' ' + f.weight).join(', ')));
await p.screenshot({ path: '/tmp/claude-0/s/055719161725/scratchpad/qa/shots/land/font-android.png' }); await closeAll(); process.exit(0);
