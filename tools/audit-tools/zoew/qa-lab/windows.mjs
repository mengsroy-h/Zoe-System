// Temporary QA lab: one picture of every page, drawer and window, with long realistic fake content and the app's own font, for reading by eye. Never merged.
//   LAB_DEVICES=android LAB_DARK=1 LAB_SHOTS=/tmp/shots node windows.mjs
import { closeAll, modals, open, shot } from './kit.mjs'; import { RECIPES, cleanUp, heavySeed } from './recipes.mjs'; import { served } from './fonts.mjs';
const dark = process.env.LAB_DARK === '1'; const OUT = process.env.LAB_SHOTS || '/tmp/shots'; let pass = 0, fail = 0, i = 0;
const check = (ok, what, got) => { ok ? pass++ : fail++; if (!ok) console.log('FAIL ' + what + ' :: ' + JSON.stringify(got).slice(0, 500)); };
for (const d of (process.env.LAB_DEVICES || 'android').split(/[;,]/)) {
    const s = await open(d, { seed: heavySeed(), dark }); const p = s.page; p.setDefaultTimeout(8000); const pic = async (name) => { i++; await p.evaluate(() => document.fonts.ready); await shot(p, { path: OUT + '/' + d + (dark ? '-dark-' : '-light-') + String(i).padStart(2, '0') + '-' + name.replace(/\W/g, '_') + '.jpg', quality: 82 }); };
    const LAYERS = [['data', () => p.evaluate(() => window.switchAppPage('data'))], ...['parcel', 'locker', 'remove', 'phone'].map((m) => ['entry_' + m, () => p.evaluate((x) => { window.switchAppPage('entry'); window.setEntryScanMode(x); }, m)]),
        ['menu', () => p.evaluate(() => { window.switchAppPage('data'); window.openSideDrawer(); })], ['menu_open', () => p.evaluate(() => { for (const g of ['drawerGroupConnect', 'drawerGroupZto', 'drawerGroupLock', 'drawerGroupTools']) if (!window.viewState.drawerGroupsOpen.includes(g)) window.toggleDrawerGroup(g); })], ['bell', () => p.evaluate(() => { window.closeSideDrawer(); window.openNotifyDrawer(); })]];
    for (const [name, go] of LAYERS) { try { await go(); await p.waitForTimeout(500); await pic(name); check(true, name); } catch (e) { check(false, d + ' ' + name, String(e.message).split('\n')[0]); } }
    await p.evaluate(() => { window.closeSideDrawer(); }); await p.waitForTimeout(400);
    for (const [name, go] of RECIPES) { try { await cleanUp(p); await go(p); await p.waitForTimeout(550); const up = await modals(p); if (!up.includes(name.split(':')[0])) { console.log('note not shown ' + name + ' ' + up); continue; } await pic(name); check(true, name); } catch (e) { check(false, d + ' ' + name, String(e.message).split('\n')[0]); } }
    check(!s.errors.length, d + ' no program error', s.errors); const kh = await p.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, ''))); check(kh.includes('Kantumruy Pro'), d + ' the font of the app is loaded', kh); await s.ctx.close();
}
check(!served.missing.length, 'every font file is there', served.missing); console.log('TOTAL windows pass=' + pass + ' fail=' + fail + ' pictures=' + i); await closeAll(); process.exit(fail ? 1 : 0);
