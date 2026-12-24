// Temporary: real key presses at the screen level while the question is open. Fake data only.
import { execFileSync } from 'node:child_process';
import { closeAll, modals, open, press, toasts } from './kit.mjs';
const ENGINE = process.env.LAB_ENGINE; const D = ENGINE === 'chromium' ? 'pc-chrome' : 'pc-firefox';
const x = (...a) => execFileSync('xdotool', a, { encoding: 'utf8' }); const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const state = (s) => s.page.evaluate(() => { const rows = window.__fakeDump().zoew_scan_history_cod_dod || {}; return { rows: Object.keys(rows).length, closed: Object.values(rows).filter((r) => r && (r.isClosed || Object.values(r.barcodes || {}).some((b) => b && b.isClosed))).length }; });
let pass = 0, fail = 0;
for (const name of ['close', 'remove']) for (const suffix of ['Return', 'Tab', '', 'slow Return']) {
    const s = await open(D, { rows: 12 });
    try {
        await s.page.bringToFront(); const before = await state(s);
        if (name === 'close') await press(s, '#historyTableBody .is-close-action'); else { await press(s, '#historyTableBody .row-more-corner > .more-btn'); await wait(400); await press(s, '#globalMoreMenu button:has-text("លុប")'); }
        await wait(700); x('type', '--delay', '10', 'VN8812345678Q'); if (suffix === 'slow Return') await wait(700); if (suffix) x('key', suffix.replace('slow ', '')); await wait(1000);
        const after = await state(s); const good = JSON.stringify(before) === JSON.stringify(after) && !s.dialogs.length; if (good) pass++; else fail++;
        console.log((good ? 'PASS ' : 'FAIL ') + ENGINE + ' ' + name + ' + scan ending with ' + (suffix || 'nothing') + ' :: ' + JSON.stringify([before, after, await modals(s.page), (await toasts(s.page)).map((t) => t.slice(0, 60))]));
    } catch (e) { fail++; console.log('FAIL ' + ENGINE + ' ' + name + ' ' + suffix + ' threw ' + String(e.message).split('\n')[0]); }
    await Promise.race([s.ctx.close().catch(() => {}), wait(4000)]);
}
console.log(`TOTAL screen ${ENGINE} pass=${pass} fail=${fail}`); await Promise.race([closeAll(), wait(5000)]); process.exit(0);
