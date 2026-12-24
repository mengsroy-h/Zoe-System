// Temporary QA lab: one scan with nothing focused, watched step by step on each layout. Fake data only, never merged.
import { DEV, active, modals, scan } from './kit.mjs';
import { call, device, signIn, sleep, startWorld, stopWorld, until, world, zto } from './world.mjs';
const E = process.env.LAB_ENGINE || 'chromium';
await startWorld();
const REC = () => { window.__t = []; new MutationObserver(() => { document.querySelectorAll('.toast-container > *').forEach((e) => { const x = e.textContent.trim(); if (!window.__t.includes(x)) window.__t.push(x); }); }).observe(document, { childList: true, subtree: true, characterData: true });
    window.__f = []; addEventListener('focusin', (e) => window.__f.push('+' + (e.target.id || e.target.tagName)), true); addEventListener('focusout', (e) => window.__f.push('-' + (e.target.id || e.target.tagName)), true);
    addEventListener('keydown', (e) => window.__f.push(e.key + '>' + ((e.target && e.target.id) || (e.target && e.target.tagName))), true); };
let n = Number(process.env.LAB_SEED || 1) * 1000;
for (const name of Object.keys(DEV).filter((x) => DEV[x].b === E)) {
    const s = await device(name, { init: REC }); const p = s.page; await sleep(600);
    const side = () => p.evaluate(() => { const e = document.getElementById('entrySideSection'); return [getComputedStyle(e).visibility, window.uiState.entryPanelCollapsed]; });
    for (const way of ['nothing special', 'text left in the list search', 'list pulled up by hand', 'list pulled up, slow scanner', 'list pulled up, Tab scanner', 'list pulled up, drawer open', 'list pulled up, number mode', 'list pulled up, locker mode']) {
        const c = '7716' + String(30000000 + (++n) * 17); const phone = s.dev.w < 992;
        await call(s, 'switchAppPage', 'entry'); await call(s, 'setEntryScanMode', /number/.test(way) ? 'phone' : /locker/.test(way) ? 'locker' : 'parcel'); await sleep(400);
        const box = /locker/.test(way) ? '#lockerListSearchInput' : '#entryListSearchInput';
        if (/text left/.test(way)) { await p.fill(box, '4100'); await sleep(300); } else if (/pulled up/.test(way)) await p.evaluate(() => { window.uiState.entryPanelCollapsed = true; });
        if (/drawer/.test(way)) await call(s, 'openSideDrawer');
        await p.evaluate(() => { const e = document.activeElement; if (e && e !== document.body) e.blur(); window.__t.length = 0; window.__f.length = 0; }); await sleep(450); const before = await side();
        await scan(p, c, { gap: /slow/.test(way) ? 45 : 5, suffix: /Tab/.test(way) ? 'Tab' : 'Enter' });
        const took = await until(() => p.evaluate((x) => (window.scanState || {}).pendingBarcode === x || window.__t.some((y) => y.includes(x)) || document.body.innerText.includes(x), c), 2500); await sleep(500); const after = await side();
        const m = await modals(p); const said = await p.evaluate(() => window.__t); const hid = phone && !/nothing/.test(way);
        const fine = took && (!hid || (before[0] === 'hidden' && after[0] === 'visible')); if (!fine) globalThis.__bad = (globalThis.__bad || 0) + 1; console.log((took && (!hid || (before[0] === 'hidden' && after[0] === 'visible')) ? 'ok    ' : 'FAIL  ') + name + ' · ' + way + ' ' + JSON.stringify([before, after, m, said.slice(0, 2), await active(p)]).slice(0, 330));
        if (m.includes('phoneModal')) await call(s, 'closeModal', 'phoneModal').catch(() => {}); await p.evaluate(() => { const e = document.getElementById('entryListSearchInput'); if (e && e.value) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ''); e.dispatchEvent(new Event('input', { bubbles: true })); } window.uiState.entryPanelCollapsed = false; }); await sleep(250);
    }
    console.log('  errors ' + JSON.stringify(s.errors)); await s.ctx.close();
}
console.log('TOTAL probe ' + E + ' fail=' + (globalThis.__bad || 0)); await stopWorld(); process.exit(0);
