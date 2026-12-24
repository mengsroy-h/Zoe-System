// Temporary QA lab: the standard accessibility checker (axe-core, from LAB_AXE) on every page, drawer and window, light and dark. Never merged.
import fs from 'node:fs';
import { closeAll, open } from './kit.mjs';
import { RECIPES, cleanUp, heavySeed } from './recipes.mjs';
const src = fs.readFileSync(process.env.LAB_AXE, 'utf8'); const devs = (process.env.LAB_DEVICES || 'android,pc-chrome').split(','); const PART = (process.env.LAB_PART || '0/1').split('/').map(Number); const T0 = Date.now(); const all = new Map(); let looks = 0;
const LAYERS = [['page data', (p) => p.evaluate(() => window.switchAppPage('data'))], ['page entry', (p) => p.evaluate(() => window.switchAppPage('entry'))], ['drawer', (p) => p.evaluate(() => { for (const g of ['drawerGroupConnect', 'drawerGroupZto', 'drawerGroupLock', 'drawerGroupTools']) if (!window.viewState.drawerGroupsOpen.includes(g)) window.toggleDrawerGroup(g); window.openSideDrawer(); })], ['bell', (p) => p.evaluate(() => window.openNotifyDrawer())], ...RECIPES];
for (const d of devs) for (const dark of [false, true]) {
    const s = await open(d, { seed: heavySeed(), dark }); const p = s.page; await p.evaluate(src); let n = 0;
    for (const [name, go] of LAYERS) {
        if (n++ % PART[1] !== PART[0]) continue;
        try {
            await cleanUp(p); await p.evaluate(() => window.closeSideDrawer()); await p.waitForTimeout(200); await go(p); await p.waitForTimeout(550); looks++;
            const scope = name.startsWith('page') ? (name.endsWith('data') ? '#pageData' : '#pageEntry') : name === 'drawer' ? '#sideDrawer' : name === 'bell' ? '#notifyDrawer' : '#' + name.split(':')[0];
            const r = await p.evaluate(async (q) => { const e = document.querySelector(q); if (!e) return null; const x = await window.axe.run(e, { resultTypes: ['violations'], rules: { region: { enabled: false } } }); return x.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((m) => ({ t: m.target.join(' ').slice(0, 110), s: (m.any[0] || m.all[0] || m.none[0] || {}).message || '' })) })); }, scope);
            if (!r) { console.log('note no ' + scope); continue; }
            for (const v of r) for (const m of v.nodes) { const key = v.id + ' | ' + m.t.replace(/nth-child\(\d+\)/g, 'nth'); const o = all.get(key) || { impact: v.impact, n: 0, where: new Set(), s: m.s }; o.n++; o.where.add(name + (dark ? ' dark' : ' light') + ' ' + d); all.set(key, o); }
        } catch (e) { console.log('note ' + d + ' ' + name + ' ' + String(e.message).split('\n')[0]); }
    }
    await s.ctx.close();
}
const by = {}; for (const [k, o] of all) { const id = k.split(' | ')[0]; (by[id] = by[id] || []).push([k, o]); }
for (const [id, list] of Object.entries(by)) { console.log('RULE ' + id + ' (' + list[0][1].impact + ') ' + list.length + ' kinds'); for (const [k, o] of list.sort((a, b) => b[1].n - a[1].n).slice(0, Number(process.env.LAB_LIMIT || 14))) console.log('   ' + o.n + 'x ' + k.split(' | ')[1] + ' :: ' + o.s.slice(0, 190) + ' :: ' + [...o.where].slice(0, 2).join(', ')); }
console.log('TOTAL a11y looks=' + looks + ' rules broken=' + Object.keys(by).length + ' in ' + Math.round((Date.now() - T0) / 1000) + ' s'); await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 5000))]); process.exit(0);
