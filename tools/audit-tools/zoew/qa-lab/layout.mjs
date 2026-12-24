// Temporary QA lab: size, text, colour and reach of every page and dialog. Never merged.
import fs from 'node:fs';
import { DEV, closeAll, modals, open, sheet } from './kit.mjs';
import { RECIPES, cleanUp, heavySeed } from './recipes.mjs';
import { measureLayer } from './measure.mjs';
DEV['tiny'] = { ...DEV['android-sm'], w: 320, h: 568 }; DEV['fold'] = { ...DEV['android-sm'], w: 280, h: 653 };
const ENGINE = process.env.LAB_ENGINE || 'chromium'; const OUT = process.env.LAB_OUT || ''; const ONLY = (process.env.LAB_ONLY || '').split(',').filter(Boolean);
const list = (process.env.LAB_DEVICES || 'android,android-sm,android-land,atab,pc-chrome,tiny').split(',').filter((d) => DEV[d].b === ENGINE); const darks = (process.env.LAB_DARK || '0,1').split(',').map(Number);
const all = new Map(); const jobs = []; for (const d of list) for (const k of darks) jobs.push([d, k]);
async function run(d, dark) {
    const Z = Number(process.env.LAB_ZOOM || 0); const tag = d + (dark ? '-dark' : '') + (Z ? '-z' + Z : ''); const s = await open(d, { dark: !!dark, seed: heavySeed() }); const p = s.page; p.setDefaultTimeout(8000); const pics = []; if (Z) await p.addStyleTag({ content: `*{-webkit-text-size-adjust:${Z}% !important;text-size-adjust:${Z}% !important}` });
    const look = async (name, sel) => {
        if (OUT) { const f = `${OUT}/${tag}--${name.replace(/[^a-z0-9]+/gi, '_')}.jpg`; fs.writeFileSync(f, await p.screenshot({ type: 'jpeg', quality: 72 })); }
        const found = await p.evaluate(measureLayer, { sel, touch: !!s.dev.touch }); for (const [kind, what] of found) { const key = kind + ' | ' + name + ' | ' + what.replace(/\d+px/g, 'px'); if (!all.has(key)) all.set(key, [what, []]); all.get(key)[1].push(tag); }
    };
    const pages = [['page data', async () => p.evaluate(() => window.switchAppPage('data'))], ...['parcel', 'locker', 'remove', 'phone'].map((m) => ['page entry ' + m, async () => p.evaluate((x) => { window.switchAppPage('entry'); window.setEntryScanMode(x); }, m)]),
        ['menu ☰', async () => { await p.evaluate(() => { window.switchAppPage('data'); window.openSideDrawer(); }); }], ['bell 🔔', async () => { await p.evaluate(() => { window.closeSideDrawer(); window.openNotifyDrawer(); }); }]];
    for (const [name, go] of pages) { if (ONLY.length && !ONLY.some((x) => name.includes(x))) continue; try { await go(); await p.waitForTimeout(420); await look(name, name.startsWith('menu') ? '#sideDrawer' : name.startsWith('bell') ? '#notifyDrawer' : null); } catch (e) { console.log('!! ' + tag + ' ' + name + ' ' + String(e.message).split('\n')[0]); } }
    await p.evaluate(() => { window.closeSideDrawer(); });
    for (const [name, go] of RECIPES) {
        if (ONLY.length && !ONLY.some((x) => name.includes(x))) continue; const id = name.split(':')[0];
        try { await cleanUp(p); await go(p); await p.waitForTimeout(430); const now = await modals(p); if (!now.includes(id)) { console.log('!! ' + tag + ' ' + name + ' did not open: ' + now); continue; } await look(name, '#' + id); } catch (e) { console.log('!! ' + tag + ' ' + name + ' ' + String(e.message).split('\n')[0]); }
    }
    const errs = s.errors.filter((e) => !/ResizeObserver/.test(e)); if (errs.length) console.log('!! ' + tag + ' page errors ' + JSON.stringify([...new Set(errs)].slice(0, 5)));
    await s.ctx.close();
}
const t0 = Date.now(); await Promise.all(Array.from({ length: Number(process.env.LAB_JOBS || 3) }, async () => { while (jobs.length) { const [d, k] = jobs.shift(); try { await run(d, k); } catch (e) { console.log('!! ' + d + ' ' + String(e.message).split('\n')[0]); } } }));
const groups = {}; for (const [key, [what, where]] of all) { const [kind, name] = key.split(' | '); (groups[kind] = groups[kind] || []).push([name, what, [...new Set(where)]]); }
for (const kind of Object.keys(groups).sort()) { console.log('\n# ' + kind + ' (' + groups[kind].length + ')'); for (const [n, w, d] of groups[kind]) console.log('  ' + n + ' | ' + w + ' | ' + d.join(' ')); }
console.log('done in ' + Math.round((Date.now() - t0) / 1000) + ' s'); await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 4000))]); process.exit(0);
