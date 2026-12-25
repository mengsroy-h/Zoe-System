// Temporary QA lab: every rule of the standard accessibility checker except colour contrast (names, labels, roles, order) on every page, drawer and window. Never merged.
import fs from 'node:fs';
import { closeAll, open } from './kit.mjs';
import { RECIPES, cleanUp, heavySeed } from './recipes.mjs';
const src = fs.readFileSync(process.env.LAB_AXE, 'utf8'); const devs = (process.env.LAB_DEVICES || 'android,pc-chrome').split(','); const PART = (process.env.LAB_PART || '0/1').split('/').map(Number); const T0 = Date.now(); const all = new Map(); let looks = 0;
const LAYERS = [['page data', (p) => p.evaluate(() => window.switchAppPage('data'))], ['page entry', (p) => p.evaluate(() => window.switchAppPage('entry'))], ['drawer', (p) => p.evaluate(() => { for (const g of ['drawerGroupConnect', 'drawerGroupZto', 'drawerGroupLock', 'drawerGroupTools']) if (!window.viewState.drawerGroupsOpen.includes(g)) window.toggleDrawerGroup(g); window.openSideDrawer(); })], ['bell', (p) => p.evaluate(() => window.openNotifyDrawer())], ...RECIPES];
for (const d of devs) for (const dark of [false]) {
    const s = await open(d, { seed: heavySeed(), dark }); const p = s.page; await p.evaluate(src); let n = 0;
    for (const [name, go] of LAYERS) {
        if (n++ % PART[1] !== PART[0]) continue;
        try {
            await cleanUp(p); await p.evaluate(() => window.closeSideDrawer()); await p.waitForTimeout(200); await go(p); await p.waitForTimeout(550); looks++;
            const scope = name.startsWith('page') ? (name.endsWith('data') ? '#pageData' : '#pageEntry') : name === 'drawer' ? '#sideDrawer' : name === 'bell' ? '#notifyDrawer' : '#' + name.split(':')[0];
            const r = await p.evaluate(async (q) => { const e = document.querySelector(q); if (!e) return null; const x = await window.axe.run(e, { resultTypes: ['violations', 'incomplete'], rules: { 'color-contrast': { enabled: false }, 'color-contrast-enhanced': { enabled: false } } }); const out = []; for (const [k, list] of [['bad', x.violations], ['look', x.incomplete]]) for (const v of list) for (const nd of v.nodes) out.push({ k, id: v.id, impact: v.impact, tags: v.tags.filter((t) => /wcag|best/.test(t)).join('+'), t: nd.target.join(' ').slice(0, 90), s: (nd.any.concat(nd.all, nd.none)[0]?.message || '').slice(0, 130) }); return out; }, scope);
            if (!r) { console.log('note no ' + scope); continue; }
            for (const m of r) { const key = [m.k, m.impact, m.id, m.tags].join(' '); const o = all.get(key) || { n: 0, where: new Map(), s: m.s }; o.n++; o.where.set(m.t, (o.where.get(m.t) || '') + (o.where.has(m.t) ? '' : name)); all.set(key, o); }
        } catch (e) { console.log('note ' + d + ' ' + name + ' ' + String(e.message).split('\n')[0]); }
    }
    await s.ctx.close();
}
for (const [k, o] of [...all].sort((a, b) => a[0].localeCompare(b[0]))) { console.log('\n' + k + ' · ' + o.n + 'x · ' + o.s); for (const [t, w] of [...o.where].slice(0, Number(process.env.LAB_SHOW || 12))) console.log('    ' + w + ' :: ' + t); }
console.log('TOTAL a11y looks=' + looks + ' kinds=' + all.size + ' in ' + Math.round((Date.now() - T0) / 1000) + ' s'); await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 5000))]); process.exit(0);
