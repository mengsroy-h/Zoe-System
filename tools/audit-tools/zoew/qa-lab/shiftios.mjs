// Temporary QA lab: another device adds, closes or removes parcels while a person looks at one row of the list: how far does that row move? Every engine; OLD=1 plays a browser without scroll anchoring. Never merged.
import { closeAll, open } from './kit.mjs';
import { heavySeed } from './recipes.mjs';
// OLD=1: a browser without scroll anchoring that also says so (Safari 26 and older) · OLD=2: it only misbehaves
const NO_ANCHOR = `(() => { const real = CSS.supports.bind(CSS); CSS.supports = (...a) => (/overflow-anchor/.test(a.join(' ')) ? false : real(...a)); })();`;
const list = (process.env.LAB_DEV || ({ webkit: 'iphone,iphone-tab,ipad,pc-safari', firefox: 'pc-firefox' })[process.env.LAB_ENGINE] || 'pc-chrome,android').split(/[,;]/); let runs = 0, fails = 0; const T0 = Date.now();
const look = (p) => p.evaluate(() => { const l = document.getElementById('tableResponsive'); const L = l.getBoundingClientRect(), h = l.querySelector('thead th').getBoundingClientRect().bottom; const rows = [...l.querySelectorAll('tr[data-id]')].filter((r) => { const b = r.getBoundingClientRect(); return b.top >= h && b.bottom <= Math.min(L.bottom, innerHeight); }).map((r) => [r.dataset.id, Math.round(r.getBoundingClientRect().top)]); return { top: Math.round(l.scrollTop), rows, all: l.querySelectorAll('tr[data-id]').length }; });
let k = 0; const add = (p, n) => p.evaluate(([from, many]) => { const now = Date.now(); const day = new Date(now + 7 * 3600000).toISOString().slice(0, 10); for (let q = from; q < from + many; q++) { const id = 'new' + q; window.firebaseSDK.set({ path: 'zoew_scan_history_cod_dod/' + id }, { id, phone: '0998877' + String(100 + q), cod: 5, dod: 0, price: 5, count: 1, isClosed: false, isCalled: false, barcodes: [{ code: 'NEWCODE' + q, cod: 5, dod: 0, locker: 'A1', isClosed: false, isDeducted: false, isFromDeletion: false, createdAt: now, time: '10:00:00 (' + day + ')' }], time: '10:00:00 (' + day + ')', scanDate: day, createdAt: now }); } }, [k + 1, n]).then(() => { k += n; });
const drop = (p, id) => p.evaluate((q) => { window.firebaseSDK.set({ path: 'zoew_scan_history_cod_dod/' + q }, null); }, id);
for (const d of list) {
    const s = await open(d, { seed: heavySeed(), init: process.env.OLD === '1' ? NO_ANCHOR : undefined }); const p = s.page; await p.evaluate(() => { window.__scrolled = -1e9; document.addEventListener('scroll', (e) => { if (e.target.id === 'tableResponsive') window.__scrolled = performance.now(); }, true); window.switchAppPage('data'); }); await p.waitForTimeout(700);
    // the app leaves a list alone that moved within the last 150 ms ➜ the parcel arrives only after the list lay still for 300 ms by the page's own clock
    const still = () => p.waitForFunction(() => performance.now() - window.__scrolled > 300, null, { polling: 50, timeout: 15000 }); const age = () => p.evaluate(() => Math.round(performance.now() - window.__scrolled));
    if (/^[12]$/.test(process.env.OLD || '')) await p.addStyleTag({ content: '#tableResponsive, #tableResponsive * { overflow-anchor: none !important; }' });
    console.log('note ' + d + ' overflow-anchor ' + await p.evaluate(() => CSS.supports('overflow-anchor', 'auto')) + ' · ' + (await p.evaluate(() => navigator.userAgent)).slice(-60));
    for (const top of [0, 80, 400, 900, 1500, 2600]) for (const what of ['add 1', 'add 5', 'drop newest']) {
        await p.evaluate((t) => { document.getElementById('tableResponsive').scrollTop = t; }, top); await p.waitForTimeout(450); const late = await age(); await still(); const a = await look(p), rest = await age();
        if (what === 'drop newest') { await drop(p, 'new' + k); k--; } else await add(p, Number(what.slice(4)));
        await p.waitForTimeout(650); const b = await look(p); runs++; const was = new Map(a.rows), moved = b.rows.filter(([id]) => was.has(id)).map(([id, y]) => y - was.get(id)); const far = moved.length ? Math.max(...moved.map(Math.abs)) : -1;
        const bad = top === 0 ? (what !== 'drop newest' && !b.rows.some(([id]) => id === 'new' + k)) : a.rows.length > 0 && (far === -1 || far > 2); if (bad) fails++; console.log((bad ? 'FAIL ' : 'ok   ') + d + ' [' + a.all + '➜' + b.all + ']' + ' at ' + top + ' ' + what + ': same rows ' + moved.length + '/' + a.rows.length + ' moved ' + far + 'px · top ' + a.top + '➜' + b.top + (top ? ' · still ' + rest + ' ms' : '') + (late < 300 ? ' (after 450 ms only ' + late + ')' : ''));
    }
    await s.ctx.close();
}
console.log('TOTAL shiftios runs=' + runs + ' fail=' + fails + ' in ' + Math.round((Date.now() - T0) / 1000) + ' s'); await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 5000))]); process.exit(fails ? 1 : 0);
