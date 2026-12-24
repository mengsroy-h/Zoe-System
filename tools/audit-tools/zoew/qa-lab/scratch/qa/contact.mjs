import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const require = createRequire('/tmp/claude-0/s/055719161725/scratchpad/pr510/ZoeW/package.json'); const pw = require('playwright-core');
const [dir, re, out, cols = '6', cell = '300', from = '0', to = '999'] = process.argv.slice(2);
const files = fs.readdirSync(dir).filter((f) => new RegExp(re).test(f)).sort().slice(+from, +to);
const b = await pw.chromium.launch({ args: ['--no-sandbox'] }); const p = await b.newPage({ viewport: { width: +cols * (+cell + 8) + 8, height: 600 } });
await p.setContent('<body style="margin:0;background:#555;font:12px sans-serif"><div style="display:flex;flex-wrap:wrap;gap:8px;padding:8px;align-items:flex-start">' + files.map((f) => `<div style="width:${cell}px;background:#ff9"><b>${f.replace(/\.jpg$/, '')}</b><img style="width:100%;display:block" src="data:image/jpeg;base64,${fs.readFileSync(path.join(dir, f)).toString('base64')}"></div>`).join('') + '</div></body>');
await p.waitForTimeout(150); await p.screenshot({ path: out, fullPage: true, type: 'jpeg', quality: 80 }); console.log(files.length + ' pictures'); await b.close();
