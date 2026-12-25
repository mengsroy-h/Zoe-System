// Temporary QA lab: text of two or more lines that is centred although it stands beside a check box, an icon or a label (its lines then start at different places). Every page, drawer and window. Never merged.
import { closeAll, open } from './kit.mjs';
import { RECIPES, cleanUp, heavySeed } from './recipes.mjs';
const seen = new Map(); let looks = 0;
const LAYERS = [['page data', (p) => p.evaluate(() => window.switchAppPage('data'))], ['page entry', (p) => p.evaluate(() => window.switchAppPage('entry'))], ['drawer', (p) => p.evaluate(() => { for (const g of ['drawerGroupConnect', 'drawerGroupZto', 'drawerGroupLock', 'drawerGroupTools']) if (!window.viewState.drawerGroupsOpen.includes(g)) window.toggleDrawerGroup(g); window.openSideDrawer(); })], ['bell', (p) => p.evaluate(() => window.openNotifyDrawer())], ...RECIPES];
for (const w of (process.env.LAB_WIDTHS || '320,360,412,1366').split(/[;,]/).map(Number)) {
    const s = await open(w > 900 && !process.env.LAB_DEV ? 'pc-chrome' : process.env.LAB_DEV || 'android', { seed: heavySeed(), w, h: 800 }); const p = s.page; p.setDefaultTimeout(9000);
    for (const [name, go] of LAYERS) {
        try {
            await cleanUp(p); await p.evaluate(() => window.closeSideDrawer()); await p.waitForTimeout(200); await go(p); await p.waitForTimeout(550); looks++;
            const scope = name.startsWith('page') ? (name.endsWith('data') ? '#pageData' : '#pageEntry') : name === 'drawer' ? '#sideDrawer' : name === 'bell' ? '#notifyDrawer' : '#' + name.split(':')[0];
            const r = await p.evaluate((q) => { const root = document.querySelector(q); if (!root) return null; const out = [];
                for (const e of root.querySelectorAll('*')) {
                    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 6)) continue; const cs = getComputedStyle(e); if (!/center/.test(cs.textAlign) || cs.visibility === 'hidden') continue;
                    const g = document.createRange(); g.selectNodeContents(e); const lines = new Map(); for (const c of g.getClientRects()) { if (c.width < 2) continue; const k = [...lines.keys()].find((t) => Math.abs(t - c.top) < 6); if (k === undefined) lines.set(c.top, c.left); else lines.set(k, Math.min(lines.get(k), c.left)); }
                    if (lines.size < 2) continue; const starts = [...lines.values()].map(Math.round); if (Math.max(...starts) - Math.min(...starts) < 4) continue;
                    const parent = e.parentElement; const pc = getComputedStyle(parent); const box = e.getBoundingClientRect(); const beside = [...parent.children].filter((x) => x !== e).some((x) => { const b = x.getBoundingClientRect(); return b.width > 4 && b.height > 4 && b.right <= box.left + 2 && b.bottom > box.top && b.top < box.bottom; });
                    if (/flex|grid/.test(pc.display) && beside) out.push({ e: e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + '.' + String(e.className).split(' ').join('.'), in: parent.tagName.toLowerCase() + '.' + String(parent.className).split(' ').join('.'), text: e.textContent.trim().slice(0, 60), starts });
                } return out; }, scope);
            for (const x of r || []) { const k = name + ' ' + x.in + ' > ' + x.e; if (!seen.has(k)) seen.set(k, []); seen.get(k).push(w + ':' + x.starts.join('/') + ' «' + x.text + '»'); }
        } catch (e) { console.log('note ' + w + ' ' + name + ' ' + String(e.message).split('\n')[0]); }
    }
    await s.ctx.close();
}
for (const [k, v] of seen) console.log(k + '\n    ' + v.slice(0, 4).join('\n    ')); console.log('TOTAL wrapcentre looks=' + looks + ' places=' + seen.size); await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 5000))]); process.exit(0);
