// Temporary QA lab: pictures of the texts with the weakest contrast, at phone size. Never merged.
import { closeAll, open } from './kit.mjs';
import { cleanUp, heavySeed, RECIPES } from './recipes.mjs';
const out = '/tmp/claude-0/s/055719161725/scratchpad/qa/shots/colors-'; const s = await open('android', { seed: heavySeed() }); const p = s.page;
await p.evaluate(() => window.switchAppPage('data')); await p.waitForTimeout(700); await p.screenshot({ path: out + 'data.png' });
await p.evaluate(() => window.switchAppPage('entry')); await p.waitForTimeout(700); await p.screenshot({ path: out + 'entry.png' });
await closeAll(); process.exit(0);
