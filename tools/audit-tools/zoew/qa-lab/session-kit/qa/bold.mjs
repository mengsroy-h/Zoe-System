import { createRequire } from 'node:module';
const require = createRequire('/tmp/claude-0/s/055719161725/scratchpad/pr510/ZoeW/package.json');
const { chromium } = require('playwright-core');
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const p = await b.newPage(); await p.setContent('<span id="t" style="position:absolute;white-space:nowrap"></span>');
console.log(await p.evaluate(() => { const t = document.getElementById('t'); const out = {}; for (const w of [400, 500, 600, 700]) { t.style.font = `${w} 100px "Kantumruy Pro"`; const m = {}; for (const d of '0123456789') { t.textContent = d.repeat(10); m[d] = Math.round(t.getBoundingClientRect().width) / 1000; } out[w] = JSON.stringify(m); } return out; }));
await b.close();
