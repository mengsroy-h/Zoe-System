// Temporary QA lab: does the browser itself give the list its position back after display:none? Component only. Never merged.
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const ROOT = path.resolve(process.env.LIST_ROOT || '../../../../ZoeW'); process.chdir(ROOT); const req = createRequire(ROOT + '/package.json');
const { build } = req('esbuild'); const { chromium } = createRequire('/opt/node-tools/node_modules/')('playwright');
const src = fs.readFileSync('/tmp/claude-0/s/055719161725/scratchpad/pr510/tools/audit-tools/zoew/qa-lab/listfuzz.mjs', 'utf8'); const contents = src.slice(src.indexOf('contents: `') + 11, src.indexOf('`, resolveDir'));
const css = ['app.css', 'react-root.css', 'native.css', 'theme-dark.css'].map((n) => fs.readFileSync(path.resolve('src/styles', n), 'utf8')).join('\n');
const first = contents.replace(/export function open\(\) \{[^\n]*/, (line) => line.replace(/flushSync\(\(\) => createRoot\(document\.getElementById\('root'\)\)\.render\(createElement\(PageData\)\)\);/, '').replace(/ \}\); \}\s*$/, ' }); flushSync(() => createRoot(document.getElementById(\'root\')).render(createElement(PageData))); }')); console.log(first.split('\n').find((q) => q.includes('function open')).slice(0, 420));
const built = await build({ stdin: { contents: first, resolveDir: ROOT, loader: 'ts' }, bundle: true, write: false, format: 'iife', globalName: 'lab', jsx: 'automatic', define: { __APP_VERSION__: '"t"', __CACHE_VERSION__: '"t"', __FCM_CONFIGURED__: 'false', 'import.meta.env': '{}' } });
const A = 'Mozilla/5.0 (Linux; Android 14; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36', P = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
const browser = await chromium.launch({ args: ['--no-sandbox'] });
for (const box of [560]) for (const how of ['root', 'store']) for (const poke of [0, 1]) {
    const ctx = await browser.newContext({ userAgent: A, viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true }); const page = await ctx.newPage();
    await page.route('http://127.0.0.1:38141/', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="km"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="root"></div></body></html>' }));
    await page.goto('http://127.0.0.1:38141/'); await page.addStyleTag({ content: css + `\n#tableResponsive{height:${box}px !important;max-height:${box}px !important;overflow-y:auto !important}` }); await page.addScriptTag({ content: built.outputFiles[0].text }); await page.evaluate(() => lab.open()); await page.waitForTimeout(400);
    const out = await page.evaluate(async ([how, poke]) => { const l = document.getElementById('tableResponsive'); const root = document.getElementById('root'); const wait = (n) => new Promise((d) => { const t = () => (--n > 0 ? requestAnimationFrame(t) : d()); requestAnimationFrame(t); }); const flip = (on) => { if (how === 'root') root.style.display = on ? '' : 'none'; else document.querySelector('.app-page').classList.toggle('active', on); };
        if (poke) { l.scrollTop = 0; await wait(30); } const res = []; for (let k = 0; k < 3; k++) { flip(false); await wait(30); flip(true); await wait(20); res.push(Math.round(l.scrollTop) + '/' + l.scrollHeight); } return res.join('  '); }, [how, poke]); console.log(`box ${box} ${how} poke ${poke}: ${out}`); await ctx.close();
}
await browser.close();
