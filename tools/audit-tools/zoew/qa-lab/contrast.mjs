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
            const r = await p.evaluate(async (q) => { const e = document.querySelector(q); if (!e) return null; const x = await window.axe.run(e, { resultTypes: ['violations'], runOnly: { type: 'rule', values: ['color-contrast'] } }); return x.violations.flatMap((v) => v.nodes.map((n) => { const d = (n.any[0] || {}).data || {}; return { ratio: d.contrastRatio, need: d.expectedContrastRatio, fg: d.fgColor, bg: d.bgColor, size: d.fontSize, w: d.fontWeight, t: String(n.target[0]).slice(-60), s: (document.querySelector(n.target[0])?.textContent || '').trim().slice(0, 24) }; })); }, scope);
            if (!r) { console.log('note no ' + scope); continue; }
            for (const m of r) { const key = [m.fg, m.bg, m.size, m.w].join(' '); const o = all.get(key) || { ratio: m.ratio, need: m.need, n: 0, where: new Set(), t: m.t, s: m.s }; o.n++; o.where.add(name + (dark ? ' dark' : ' light') + ' ' + d); all.set(key, o); }
        } catch (e) { console.log('note ' + d + ' ' + name + ' ' + String(e.message).split('\n')[0]); }
    }
    await s.ctx.close();
}
for (const [k, o] of [...all].sort((a, b) => a[1].ratio - b[1].ratio)) console.log(o.ratio + '/' + o.need + ' · ' + o.n + 'x · ' + k + ' · «' + o.s + '» ' + o.t + ' · ' + [...o.where].slice(0, 2).join(' , '));
console.log('TOTAL a11y looks=' + looks + ' kinds=' + all.size + ' in ' + Math.round((Date.now() - T0) / 1000) + ' s'); await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 5000))]); process.exit(0);
