import { chromium } from 'playwright-core';
import { serveDir } from './serve.mjs';
import { assertCurrentBuild } from './assert-current-build.mjs';
import { seedTermsScript, termsSeed } from './terms-seed.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(ROOT, '../../../../ZoeW', 'dist');
assertCurrentBuild(path.join(ROOT, '../../../../ZoeW'), DIST);
/* ⛔ ការវាស់ boot ជាឧបករណ៍ដែលយល់ព្រមរួច (`terms-seed.mjs`) · ទិសផ្ទុយវាស់លើទំព័រថ្មីខាងក្រោម (គ្មាន key ➜ ផ្ទាំងលក្ខខណ្ឌ · គ្មាន navbar)។ */
const terms = termsSeed(path.join(ROOT, '../../../../ZoeW'));
const { server, port } = await serveDir(DIST);

const browser = await chromium.launch({ executablePath: process.env.ZOEW_TEST_BROWSER || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage();
/* smoke វាស់ boot ក្នុងស្រុក មិនវាស់បណ្ដាញខាងក្រៅ។ ផ្ដាច់សំណើខាងក្រៅឱ្យដូចគ្នាក្នុងស្រុក និង CI។ */
await page.route((u) => !/^http:\/\/127\.0\.0\.1:/.test(u.href), (route) => route.abort('internetdisconnected'));
const errors = [];
function isExpectedConsoleNetworkError(message, resourceUrl) {
    return /^Failed to load resource: net::ERR_INTERNET_DISCONNECTED(?:\s|$)/.test(message)
        && typeof resourceUrl === 'string' && /^https?:\/\//.test(resourceUrl) && !/^http:\/\/127\.0\.0\.1:/.test(resourceUrl);
}
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !isExpectedConsoleNetworkError(m.text(), m.location().url)) errors.push('console.error: ' + m.text()); });
await page.addInitScript(seedTermsScript(terms));
await page.addInitScript(() => {
    window.addEventListener('unhandledrejection', (e) => {
        (window.__rejections ||= []).push(String((e.reason && e.reason.message) || e.reason));
    });
});
await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load' });
await page.waitForTimeout(2500);

const info = await page.evaluate(() => ({
    ids: document.querySelectorAll('[id]').length,
    root: !!document.getElementById('root'),
    navbar: !!document.querySelector('.app-navbar'),
    pages: !!document.getElementById('appPages'),
    modals: document.querySelectorAll('.modal').length,
    drawerGroups: document.querySelectorAll('.drawer-group').length,
    rejections: window.__rejections || [],
    versionLabel: (document.querySelector('[data-app-version]') || {}).textContent || null,
    bodyChildren: document.body.children.length
}));

function smokeBootOk(state) {
    return !!(state.root && state.navbar && state.pages && state.modals > 0 && state.drawerGroups > 0
        && typeof state.versionLabel === 'string' && state.versionLabel.trim()
        && Array.isArray(state.rejections) && state.rejections.length === 0);
}
console.log(JSON.stringify(info, null, 2));
const bootOk = smokeBootOk(info);
const noisy = errors;
if (!bootOk) console.log('\n⛔ boot/DOM មិនទាន់រួច ឬមាន unhandled rejection');
if (noisy.length) { console.log('\n⛔ កំហុស runtime ៖'); noisy.forEach((e) => console.log('   ' + e)); }
else console.log('\n✅ គ្មានកំហុស runtime');

/* ⛔ bridge របស់ build វាស់ (`tools/audit-tools/zoew/runtime/expose-globals.ts` · `tools/audit-tools/zoew/runtime/audit-compat.ts` · plugin `zoew-audit-rebind`)
 *    មិនត្រូវចូល build ផលិតកម្មឡើយ ៖ បើ `VITE_EXPOSE_GLOBALS=1` ធ្លាក់ចូល env របស់ Netlify ➜ function ទាំងអស់
 *    លេចលើ `window` ហើយ `innerHTML`/`style.display` របស់ធាតុ React ប្រែឥរិយាបថ។ ការវាស់ ២ ជាន់ ៖
 *    (ក) ឥរិយាបថ ៖ export ពិតរបស់ module (ដេរីវេពីប្រភព) មិនលេចលើ `window`
 *    (ខ) ស្តាទិច ៖ គ្មានសញ្ញាសម្គាល់ bridge ក្នុង `dist/assets/*.js` (សញ្ញាដេរីវេពីប្រភពពិត) */
const SRC = path.join(ROOT, '../../../../ZoeW', 'src');
const bridgeMarkers = [];
const exposeSrc = fs.readFileSync(path.join(ROOT, '../runtime/expose-globals.ts'), 'utf8');
const viteSrc = fs.readFileSync(path.join(ROOT, '../../../../ZoeW', 'vite.config.mts'), 'utf8');
for (const m of ['__auditOrig']) if (exposeSrc.includes(m)) bridgeMarkers.push(m);
for (const m of ['__auditRebind']) if (viteSrc.includes(m)) bridgeMarkers.push(m);
const probeNames = ['features/scan-action.ts', 'core/actions.ts'].map((rel) => {
    const hit = fs.readFileSync(path.join(SRC, rel), 'utf8').match(/^export (?:async )?function (\w+)/m);
    return hit && hit[1];
}).filter(Boolean);
const leakedOnWindow = await page.evaluate((names) => names.filter((n) => typeof window[n] !== 'undefined'), probeNames);
const ASSETS = path.join(DIST, 'assets');
const bundleHits = fs.readdirSync(ASSETS).filter((f) => f.endsWith('.js')).flatMap((f) => {
    const text = fs.readFileSync(path.join(ASSETS, f), 'utf8');
    return bridgeMarkers.filter((m) => text.includes(m)).map((m) => f + ' ⊃ ' + m)
        .concat(/expose-globals|audit-compat/.test(f) ? [f] : []);
});
const bridgeOk = bridgeMarkers.length === 2 && probeNames.length === 2 && !leakedOnWindow.length && !bundleHits.length;
if (bridgeOk) console.log(`✅ build ផលិតកម្មគ្មាន bridge វាស់ (សញ្ញា ${bridgeMarkers.length} · probe ${probeNames.join('/')})`);
else console.log('⛔ bridge វាស់ចូល build ផលិតកម្ម ឬវាស់មិនបាន ៖ ' + JSON.stringify({ bridgeMarkers, probeNames, leakedOnWindow, bundleHits }));

/* ⛔ syntax ដែល toolchain ចេញ ត្រូវស្ថិតក្នុង `build.target` ៖ ការឡើង Vite/minifier អាចបញ្ចេញ syntax ថ្មីជាង
 *    ដែល browser ចាស់ (iPhone ចាស់) parse មិនបាន ➜ អេក្រង់ស ខណៈ Chromium ក្នុង checker ដើរធម្មតា។
 *    កម្រិតដេរីវេពី `target` ពិតក្នុង `vite.config.mts` (App · Service Worker) មិនមែនលេខថេរ។ */
const { parse } = await import('acorn');
const targetYears = [...viteSrc.matchAll(/\btarget:\s*'es(\d{4})'/g)].map((m) => Number(m[1]));
const ecmaVersion = targetYears.length ? Math.min(...targetYears) : 0;
const syntaxFiles = fs.readdirSync(ASSETS).filter((f) => f.endsWith('.js')).map((f) => ['assets/' + f, 'module'])
    .concat(fs.existsSync(path.join(DIST, 'sw.js')) ? [['sw.js', 'script']] : []);
const syntaxBad = syntaxFiles.flatMap(([rel, sourceType]) => {
    try { parse(fs.readFileSync(path.join(DIST, rel), 'utf8'), { ecmaVersion, sourceType }); return []; }
    catch (e) { return [rel + ' ៖ ' + e.message]; }
});
const syntaxOk = targetYears.length >= 2 && ecmaVersion >= 2015 && syntaxFiles.length >= 4 && !syntaxBad.length;
if (syntaxOk) console.log(`✅ syntax ក្នុង build ស្ថិតក្នុង ES${ecmaVersion} (${syntaxFiles.length} ឯកសារ)`);
else console.log('⛔ syntax ក្នុង build លើស target ឬវាស់មិនបាន ៖ ' + JSON.stringify({ targetYears, syntaxFiles: syntaxFiles.length, syntaxBad }));

/* ⛔ chunk `supabase-backend` (~២៤០ KB) ទាញតែលើឧបករណ៍ដែលប្រើ Supabase (សេចក្តីសម្រេចម្ចាស់គម្រោង) ៖ build ផលិតកម្មពិតត្រូវដាក់វាក្នុងក្រុម
 *    `__BACKEND_SHELL__` (មិនមែន `CORE_SHELL`) ហើយគ្មាន chunk ណា import វាដោយផ្ទាល់ (ហាង Firebase ក្រៅបណ្តាញមិនត្រូវការវា)។
 *    build វាស់ (expose-globals import វាដោយផ្ទាល់) ដាក់វាក្នុង core ដោយត្រឹមត្រូវ ➜ ការចាក់សោនេះរស់តែលើ build ផលិតកម្ម។ */
const backendFiles = fs.readdirSync(ASSETS).filter((f) => /^supabase-backend-[^/]+\.js$/.test(f));
const swArrays = [];
(function walkSw(n) {
    if (!n || typeof n.type !== 'string') return;
    if (n.type === 'ArrayExpression' && n.elements.length && n.elements.every((e) => e && e.type === 'Literal' && typeof e.value === 'string')) swArrays.push(n.elements.map((e) => e.value));
    for (const v of Object.values(n)) {
        if (Array.isArray(v)) v.forEach(walkSw);
        else if (v && typeof v === 'object' && typeof v.type === 'string') walkSw(v);
    }
})(fs.existsSync(path.join(DIST, 'sw.js')) ? parse(fs.readFileSync(path.join(DIST, 'sw.js'), 'utf8'), { ecmaVersion: 'latest' }) : null);
const swCore = swArrays.find((a) => a.includes('./index.html')) || [];
const swBackend = swArrays.find((a) => a.length === backendFiles.length && a.every((u) => backendFiles.includes(u.replace(/^\.\/assets\//, '')))) || [];
const staticBackendImporters = fs.readdirSync(ASSETS).filter((f) => f.endsWith('.js')).filter((f) => {
    const text = fs.readFileSync(path.join(ASSETS, f), 'utf8');
    return backendFiles.some((b) => new RegExp('(?:from|import)\\s*["\'`]\\./' + b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '["\'`]').test(text));
});
const swSplitOk = backendFiles.length === 1 && swCore.length >= 5 && swBackend.length === 1
    && !swCore.some((u) => /supabase-backend-/.test(u)) && staticBackendImporters.length === 0;
if (swSplitOk) console.log('✅ chunk Supabase នៅក្រុម install ដាច់ (ហាង Firebase មិនទាញ) · គ្មាន import ផ្ទាល់ ៖ ' + backendFiles[0]);
else console.log('⛔ chunk Supabase ចូល CORE_SHELL ឬមាន import ផ្ទាល់ ៖ ' + JSON.stringify({ backendFiles, core: swCore.filter((u) => /supabase/.test(u)), swBackend, staticBackendImporters }));

/* ⛔ design token CSS (`--x: value`) ត្រូវទៅដល់ browser ដូចដែលសរសេរ ៖ minifier ខ្លះ (Lightning CSS ដែលជា
 *    លំនាំដើមរបស់ Vite) សរសេរតម្លៃឡើងវិញ (`#0066FF` ➜ `#06f` · `rgba(…)` ➜ `#0000000d`) និងរៀបលំដាប់
 *    declaration — ក្នុង CSS ដែលគ្រប PTR · ចលនាផ្ទាំង ខណៈ checker CSS វាស់ CSS **ប្រភព** មិនមែន CSS ដែល ship។
 *    ការប្រៀបធៀបលុបតែចន្លោះ និង `0` មុខចំណុចទសភាគ (អ្វីដែល minify ដោយមិនប្តូរតម្លៃ)។ */
const cssImports = [...fs.readFileSync(path.join(SRC, 'main.tsx'), 'utf8').matchAll(/^import\s+['"](\.[^'"]+\.css)['"]/gm)].map((m) => m[1]);
const cssSource = cssImports.map((rel) => fs.readFileSync(path.join(SRC, rel), 'utf8')).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
const shippedCss = fs.readdirSync(ASSETS).filter((f) => f.endsWith('.css')).map((f) => fs.readFileSync(path.join(ASSETS, f), 'utf8')).join('\n');
const tokenNorm = (v) => v.replace(/\s+/g, '').replace(/(^|[^\d.])0+\.(\d)/g, '$1.$2');
const authoredTokens = [...cssSource.matchAll(/(--[\w-]+)\s*:\s*([^;{}]+);/g)].map((m) => [m[1], tokenNorm(m[2])]);
const shippedTokens = new Set([...shippedCss.matchAll(/(--[\w-]+)\s*:\s*([^;{}]+)[;}]/g)].map((m) => m[1] + ':' + tokenNorm(m[2])));
const tokenLost = authoredTokens.filter(([n, v]) => !shippedTokens.has(n + ':' + v)).map(([n, v]) => n + ':' + v);
const tokenOk = cssImports.length >= 1 && authoredTokens.length >= 20 && !tokenLost.length;
if (tokenOk) console.log(`✅ design token CSS ទៅដល់ build ដូចដែលសរសេរ (${authoredTokens.length} token · ${cssImports.length} ឯកសារ)`);
else console.log('⛔ minifier CSS សរសេរ design token ឡើងវិញ ឬវាស់មិនបាន ៖ ' + JSON.stringify({ files: cssImports.length, tokens: authoredTokens.length, lost: tokenLost.slice(0, 8), lostCount: tokenLost.length }));

/* ⛔ ហាង Supabase មិនទាញ SDK Firebase ៖ `firebase-loader.js` សម្រេចតាម Config តែ `<link rel="modulepreload">` ក្នុង
 *    `index.html` ទាញ module ទាំង ៣ ដោយឥតលក្ខខណ្ឌ (ការវាស់ក្នុង Chromium ៖ Config Supabase ➜ ៣ សំណើ) ➜ វាស់សំណើពិតពី
 *    build ផលិតកម្ម ៖ Config Supabase ➜ ០ · ទិសផ្ទុយ ៖ Config Firebase ➜ module ទាំង ៣ នៅតែទាញ។ */
const FIREBASE_SDK_RE = /^https:\/\/www\.gstatic\.com\/firebasejs\//;
async function firebaseSdkRequestsFor(config) {
    const ctx = await browser.newContext();
    const probe = await ctx.newPage();
    const hits = [];
    await probe.route((u) => !/^http:\/\/127\.0\.0\.1:/.test(u.href), (route) => {
        if (FIREBASE_SDK_RE.test(route.request().url())) hits.push(route.request().url());
        return route.abort('internetdisconnected');
    });
    await probe.addInitScript(seedTermsScript(terms));
    await probe.addInitScript((cfg) => { try { localStorage.setItem('zoew_firebase_config', JSON.stringify(cfg)); } catch (e) {} }, config);
    await probe.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load' });
    await probe.waitForTimeout(1500);
    await ctx.close();
    return hits.length;
}
const sdkOnSupabase = await firebaseSdkRequestsFor({ supabaseUrl: 'https://abcdefghijklmnopqrst.supabase.co', supabaseKey: 'sb_publishable_smoke' });
const sdkOnFirebase = await firebaseSdkRequestsFor({ apiKey: 'smoke', databaseURL: 'https://smoke-default-rtdb.firebaseio.com', projectId: 'smoke' });
const sdkGateOk = sdkOnSupabase === 0 && sdkOnFirebase >= 3;
if (sdkGateOk) console.log(`✅ Config Supabase ➜ គ្មានសំណើ SDK Firebase · Config Firebase ➜ ${sdkOnFirebase} សំណើ`);
else console.log('⛔ SDK Firebase ៖ ' + JSON.stringify({ sdkOnSupabase, sdkOnFirebase }) + ' (ត្រូវ ០ សម្រាប់ Supabase · ≥ ៣ សម្រាប់ Firebase)');

const freshCtx = await browser.newContext();
const fresh = await freshCtx.newPage();
await fresh.route((u) => !/^http:\/\/127\.0\.0\.1:/.test(u.href), (route) => route.abort('internetdisconnected'));
await fresh.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load' });
await fresh.waitForTimeout(1500);
const freshInfo = await fresh.evaluate(() => ({
    gate: !!document.getElementById('termsGate'),
    navbar: !!document.querySelector('.app-navbar'),
    agreeDisabled: !!(document.getElementById('termsAgreeBtn') || {}).disabled
}));
await freshCtx.close();
const termsOk = freshInfo.gate && !freshInfo.navbar && freshInfo.agreeDisabled;
if (termsOk) console.log('✅ ឧបករណ៍ថ្មី ➜ ផ្ទាំងលក្ខខណ្ឌគ្របមុន App boot (គ្មាន navbar · «យល់ព្រម» បិទរហូតអានដល់ចប់)');
else console.log('⛔ ផ្ទាំងលក្ខខណ្ឌ ៖ ' + JSON.stringify(freshInfo));

/* ⛔ ផ្ទាំងដែល App ផ្ទុកពេលក្រោយ (`src/app/later-screens.ts`) លើ build ផលិតកម្មពិត ៖
 *    (ក) ដំឡើង Service Worker រួច ➜ ផ្តាច់បណ្តាញ ➜ បើក App ឡើងវិញ ➜ ផ្ទាំងបើកបាន · (ខ) ឯកសាររបស់ផ្ទាំងបាត់ (deploy ថ្មី)
 *    ➜ សារប្រាប់ម្តង ហើយ App នៅដើរ · (គ) ផ្ទាំងមិនត្រូវបានទាញមុន App បង្ហាញ។ */
const HEALTH_LABEL = 'ពិនិត្យសុខភាពប្រព័ន្ធ';
const pressHealth = (target) => target.evaluate((label) => {
    const button = [...document.querySelectorAll('button.drawer-item')].find((one) => one.textContent.includes(label));
    if (button) button.click();
    return !!button;
}, HEALTH_LABEL);
const healthShown = () => {
    const modal = document.getElementById('healthCheckModal');
    return !!modal && getComputedStyle(modal).display !== 'none' && modal.getBoundingClientRect().height > 0;
};
const later = { offline: false, missing: false, order: [] };
{
    const ctx = await browser.newContext();
    const app = await ctx.newPage();
    await app.addInitScript(seedTermsScript(terms));
    const seen = [];
    app.on('request', (request) => { const hit = /\/assets\/(health-check|sheet-import)-/.exec(request.url()); if (hit) seen.push(hit[1]); });
    await app.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load' });
    await app.waitForSelector('.app-navbar', { timeout: 15000 });
    await app.waitForFunction(() => navigator.serviceWorker.ready.then(() => !!navigator.serviceWorker.controller), null, { timeout: 45000 });
    later.order = seen.slice();
    await ctx.setOffline(true);
    await app.reload({ waitUntil: 'load' });
    await app.waitForSelector('.app-navbar', { timeout: 15000 });
    later.offline = await pressHealth(app) && await app.waitForFunction(healthShown, null, { timeout: 10000 }).then(() => true, () => false);
    await ctx.close();
}
{
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    const app = await ctx.newPage();
    const broken = [];
    app.on('pageerror', (error) => broken.push(error.message));
    await app.route((u) => !/^http:\/\/127\.0\.0\.1:/.test(u.href) || /\/assets\/health-check-/.test(u.pathname), (route) => route.abort('internetdisconnected'));
    await app.addInitScript(seedTermsScript(terms));
    await app.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load' });
    await app.waitForSelector('.app-navbar', { timeout: 15000 });
    const pressed = await pressHealth(app);
    const told = await app.waitForFunction(() => document.body.innerText.includes('ផ្ទុកផ្ទាំងនេះមិនបាន'), null, { timeout: 10000 }).then(() => true, () => false);
    later.missing = pressed && told && !(await app.evaluate(healthShown)) && !broken.length && !!(await app.$('.app-navbar'));
    await ctx.close();
}
const laterOk = later.offline && later.missing;
if (laterOk) console.log('✅ ផ្ទាំងផ្ទុកពេលក្រោយ ៖ បើកបានពេលគ្មានបណ្តាញ · ឯកសារបាត់ ➜ សារម្តង App នៅដើរ (' + later.order.join(' · ') + ')');
else console.log('⛔ ផ្ទាំងផ្ទុកពេលក្រោយ ៖ ' + JSON.stringify(later));

await browser.close();
server.close();
process.exit(noisy.length || !bootOk || !bridgeOk || !syntaxOk || !swSplitOk || !tokenOk || !sdkGateOk || !termsOk || !laterOk ? 1 : 0);
