// Temporary QA lab: a finger drag on the parcel list of a small phone — who moves? Never merged.
import { closeAll, open } from './kit.mjs';
import { heavySeed } from './recipes.mjs';
const DEV = process.env.LAB_DEV || 'android-sm'; const s = await open(DEV, { seed: heavySeed() }); const p = s.page; const cdp = await p.context().newCDPSession(p);
const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
const look = () => p.evaluate(() => { const l = document.getElementById('tableResponsive'), a = document.getElementById('appPages'); const L = l.getBoundingClientRect(); return { list: Math.round(l.scrollTop), pages: Math.round(a.scrollTop), box: [Math.round(L.top), Math.round(L.bottom)], open: window.uiState.historyExpanded, bar: window.uiState.chromeHidden }; });
await p.evaluate(() => window.switchAppPage('data')); await p.waitForTimeout(700);
for (const start of [0, 1500]) for (const dir of [-1, 1]) for (const from of ['upper', 'lower']) {
    await p.evaluate((v) => { window.switchAppPage('data'); document.getElementById('tableResponsive').scrollTop = v; }, start); await p.waitForTimeout(600); const a = await look();
    let y = from === 'upper' ? a.box[0] + 90 : Math.min(a.box[1], 560) - 20; await touch('touchStart', 180, y); for (let i = 0; i < 7; i++) { y += dir * 24; await touch('touchMove', 180, y); await p.waitForTimeout(16); } await touch('touchEnd'); await p.waitForTimeout(900); const b = await look();
    const back = await p.evaluate(() => { const u = window.uiState; if (u.historyExpanded && window.collapseHistoryPanel) window.collapseHistoryPanel(); return u.historyExpanded; });
    console.log(`${DEV} list at ${start}, finger ${dir < 0 ? 'up' : 'down'} from the ${from} part: ` + JSON.stringify(a) + ' ➜ ' + JSON.stringify(b));
}
await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 2000))]); process.exit(0);
