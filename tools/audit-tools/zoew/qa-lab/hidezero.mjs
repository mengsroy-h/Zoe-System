// Temporary QA lab: does the browser itself give the list its position back after display:none? Component only. Never merged.
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const ROOT = path.resolve(process.env.LIST_ROOT || '../../../../ZoeW'); process.chdir(ROOT); const req = createRequire(ROOT + '/package.json');
const { build } = req('esbuild'); const { chromium } = createRequire('/opt/node-tools/node_modules/')('playwright');
const src = fs.readFileSync('/tmp/claude-0/s/055719161725/scratchpad/pr510/tools/audit-tools/zoew/qa-lab/listfuzz.mjs', 'utf8'); const contents = src.slice(src.indexOf('contents: `') + 11, src.indexOf('`, resolveDir'));
const css = ['app.css', 'react-root.css', 'native.css', 'theme-dark.css'].map((n) => fs.readFileSync(path.resolve('src/styles', n), 'utf8')).join('\n');
const built = await build({ stdin: { contents, resolveDir: ROOT, loader: 'ts' }, bundle: true, write: false, format: 'iife', globalName: 'lab', jsx: 'automatic', define: { __APP_VERSION__: '"t"', __CACHE_VERSION__: '"t"', __FCM_CONFIGURED__: 'false', 'import.meta.env': '{}' } });
const A = 'Mozilla/5.0 (Linux; Android 14; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36', P = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
const browser = await chromium.launch({ args: ['--no-sandbox'] });
for (const [name, userAgent, isMobile] of [['windowed, mobile', A, true]]) {
    const ctx = await browser.newContext({ userAgent, viewport: { width: 412, height: 760 }, isMobile, hasTouch: isMobile }); const page = await ctx.newPage();
    await page.route('http://127.0.0.1:38141/', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="km"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="root"></div></body></html>' }));
    await page.goto('http://127.0.0.1:38141/'); await page.addStyleTag({ content: css + '\n#tableResponsive{height:560px !important;max-height:560px !important;overflow-y:auto !important}' }); await page.addScriptTag({ content: built.outputFiles[0].text }); await page.evaluate(() => lab.open()); await page.waitForTimeout(300);
    for (const frames of [8, 30]) for (const warm of [0, 1]) for (const top of [0]) {
        const out = await page.evaluate(async ([y, FR, warm]) => { if (warm) { const q = document.getElementById('tableResponsive'); q.scrollTop = 40; await new Promise((r) => setTimeout(r, 300)); } const l = document.getElementById('tableResponsive'); const root = document.getElementById('root'); const wait = (n) => new Promise((d) => { const t = () => (--n > 0 ? requestAnimationFrame(t) : d()); requestAnimationFrame(t); }); l.scrollTop = y; await wait(15); const before = Math.round(l.scrollTop); root.style.display = 'none'; await wait(FR); root.style.display = ''; const sync = Math.round(l.scrollTop); await wait(1); const f1 = Math.round(l.scrollTop); await wait(15); return `before ${before} ➜ shown: at once ${sync}, next frame ${f1}, later ${Math.round(l.scrollTop)} (max ${l.scrollHeight - l.clientHeight})`; }, [top, frames, warm]); console.log(`${name}, hidden ${frames} frames, scrolled before ${warm}: ${out}`);
    }
    await ctx.close();
}
await browser.close();
