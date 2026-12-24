// Temporary: shop functions after the fixes, on every size. Fake data only.
import { DEV, closeAll, dayKey, modals, open, press, scan, sheet, shot, toasts } from './kit.mjs';
const ENGINE = process.env.LAB_ENGINE;
const ALL = ['pc-chrome', 'pc-1920', 'pc-firefox', 'pc-safari', 'iphone', 'iphone-se', 'iphone-land', 'iphone-tab', 'ipad', 'ipad-land', 'android', 'android-sm', 'android-land', 'atab', 'atab-land', 'atab-desk'].filter((n) => DEV[n].b === ENGINE);
const K = (t) => t.replace(/[0-9]/g, (x) => String.fromCharCode(0x17E0 + Number(x)));
let pass = 0, fail = 0; const pics = [];
const dump = (p) => p.evaluate(() => window.__fakeDump());
const shown = (p, sel) => p.evaluate((q) => [...document.querySelectorAll(q)].filter((e) => e.getClientRects().length).map((e) => e.textContent.replace(/\s+/g, ' ').trim()), sel);
// everything in the open dialog a finger needs must be on screen or reachable by scrolling, and nothing may be cut sideways
const fits = (p, id, ids) => p.evaluate(([m, list]) => { const bad = []; const box = document.querySelector('#' + m + ' .modal-content').getBoundingClientRect();
    if (box.left < -0.5 || box.right > innerWidth + 0.5) bad.push('sideways ' + Math.round(box.left) + '-' + Math.round(box.right));
    for (const s of list) { const e = document.querySelector(s); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (!top || !(e === top || e.contains(top))) bad.push(s + ' covered by ' + (top && (top.id || top.className))); if (r.height < 28) bad.push(s + ' small ' + Math.round(r.height)); }
    return bad; }, [id, ids]);
async function run(d) {
    const ok = (cond, name, detail = '') => { if (cond) pass++; else fail++; console.log((cond ? 'PASS ' : 'FAIL ') + d + ' | ' + name + (cond ? '' : ' :: ' + JSON.stringify(detail).slice(0, 700))); };
    const s = await open(d, { rows: 12, dark: d === 'atab' || d === 'iphone-se' }); const p = s.page; p.setDefaultTimeout(20000);
    const photo = ['pc-chrome', 'android-sm', 'android-land', 'iphone-se', 'iphone-land', 'ipad', 'pc-firefox', 'pc-safari', 'atab'].includes(d);
    const today = dayKey(Date.now()); const month = today.slice(0, 7);

    // exchange rate
    const RATE = '#exchangeRateModal .btn-confirm';
    await p.evaluate(() => window.openExchangeRateModal()); await p.waitForTimeout(500);
    const bad = await fits(p, 'exchangeRateModal', ['#exchangeRateInput', RATE]); ok(!bad.length, 'rate: dialog fits', bad);
    const rate0 = ((await dump(p)).zoew_settings || {}).exchange_rate;
    for (const v of ['', '3500', '5000', '0', '-4100']) {
        await p.fill('#exchangeRateInput', v); await press(s, RATE); await p.waitForTimeout(400);
        const t = await toasts(p);
        ok((await modals(p)).includes('exchangeRateModal') && t.some((x) => x.includes('4,000') && x.includes('4,200')) && ((await dump(p)).zoew_settings || {}).exchange_rate === rate0, 'rate «' + v + '» refused, old rate stays', [await modals(p), t]);
    }
    if (photo) pics.push([d + ' rate refused', await shot(p)]);
    await p.fill('#exchangeRateInput', '4077'); await press(s, RATE); await p.waitForTimeout(900);
    ok(!(await modals(p)).includes('exchangeRateModal') && (await dump(p)).zoew_settings.exchange_rate === 4077, 'rate 4077 saved', [await modals(p), (await dump(p)).zoew_settings]);

    const day = async () => { const x = (await dump(p)).zoew_daily_revenue_cod_dod || {}; return Number((x[today] || {}).codDollar || 0); };
    const c1 = await day();

    // a phone number typed in Khmer digits: the simple lab server does not keep new scans, so look at the customer key the app sends
    await press(s, '#pageTabEntry'); await p.waitForTimeout(500);
    const rowsOf = async (phone) => Object.values((await dump(p)).zoew_scan_history_cod_dod || {}).filter((r) => r && r.phone === phone);
    for (const [code, typed] of [['533888005001', K('0881122334')], ['533888005002', '+' + K('855881122334')], ['533888005003', '0881122334']]) {
        await p.evaluate(() => { window.__writeLog.length = 0; }); await scan(p, code); await p.waitForTimeout(600);
        await press(s, '#modalPhoneInput'); await p.keyboard.insertText(typed); await p.fill('#modalCodInput', '2'); await press(s, '#phoneModalConfirmBtn'); await p.waitForTimeout(1500);
        const keys = await p.evaluate(() => window.__writeLog.map((w) => w.path).filter((x) => x.includes('_o_')));
        ok(keys.length > 0 && keys.every((x) => x.endsWith('_o_0881122334')), 'phone typed «' + typed + '»: the same customer', keys);
    }
    const mine = await rowsOf('012000685');

    // search the list and the bin with every way to write a number
    await press(s, '#pageTabData').catch(() => {}); await p.waitForTimeout(500);
    for (const q of ['012000685', K('012000685')]) { await p.fill('#searchPhoneInput', q); await p.waitForTimeout(700); const r = await shown(p, '#historyTableBody tr'); ok(r.length === 1 && r[0].includes('012000685'), 'list search «' + q + '»', r.slice(0, 3)); }
    await p.fill('#searchPhoneInput', ''); await p.waitForTimeout(500);
    const id = mine[0] && mine[0].id;
    p.evaluate((x) => { window.deleteSingleItem(x); }, id).catch(() => {}); await p.waitForTimeout(700);
    if ((await modals(p)).includes('askModal')) await press(s, '#askYesBtn'); await p.waitForTimeout(1300);
    ok(mine.length === 1 && !(await rowsOf('012000685')).length && Math.abs(await day() - c1) < 0.001, 'delete: row gone, money stays', [await rowsOf('012000685'), await day(), c1]);
    await p.evaluate(() => window.openRecentlyDeletedModal()); await p.waitForTimeout(700);
    for (const q of ['+855 12 000 685', '012-000-685', K('012000685'), '77100001005']) { await p.fill('#deletedSearchInput', q); await p.waitForTimeout(600); const r = await shown(p, '#deletedTableBody tr'); ok(r.length >= 1 && r[0].includes('012000685'), 'bin search «' + q + '»', r.slice(0, 3)); }
    await p.fill('#deletedSearchInput', '0999999'); await p.waitForTimeout(600); ok(!(await shown(p, '#deletedTableBody tr')).some((x) => x.includes('012000685')), 'bin search: another number finds nothing', await shown(p, '#deletedTableBody tr'));
    await p.fill('#deletedSearchInput', '+855 12 000 685'); await p.waitForTimeout(600); if (photo) pics.push([d + ' bin +855', await shot(p)]);
    await p.evaluate(() => window.closeRecentlyDeletedModal()); await p.waitForTimeout(300);
    await p.evaluate(() => window.openMonthlyReportModal()); await p.waitForTimeout(700);
    const rep = await p.evaluate(() => [document.getElementById('monthlyReportMonthSel').value, document.querySelector('#monthlyReportModal .modal-content').scrollWidth <= document.querySelector('#monthlyReportModal .modal-content').clientWidth + 1]);
    ok(rep[0] === month && rep[1], 'monthly report opens on this month and fits', rep); if (photo) pics.push([d + ' month', await shot(p)]);
    ok(!s.errors.filter((e) => !/ResizeObserver/.test(e)).length, 'no page error', s.errors);
    await Promise.race([s.ctx.close(), new Promise((r) => setTimeout(r, 4000))]);
}
// a shop with a Sheet lookup may change the money of a day by hand
async function money(d) {
    const ok = (cond, name, detail = '') => { if (cond) pass++; else fail++; console.log((cond ? 'PASS ' : 'FAIL ') + d + ' | ' + name + (cond ? '' : ' :: ' + JSON.stringify(detail).slice(0, 700))); };
    const s = await open(d, { rows: 12, storage: { zoew_lookup_api_config: JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/TEST/exec?code={barcode}' }) } }); const p = s.page; p.setDefaultTimeout(20000);
    const photo = ['pc-chrome', 'android-sm', 'iphone-land', 'ipad', 'pc-firefox'].includes(d);
    const today = dayKey(Date.now()); const month = today.slice(0, 7);
    // hand change of the money of a day
    const books = async () => { const x = await dump(p); return JSON.stringify([x.zoew_daily_revenue_cod_dod, x.zoew_monthly_revenue_cod_dod]); };
    const day = async () => { const x = (await dump(p)).zoew_daily_revenue_cod_dod || {}; return Number((x[today] || {}).codDollar || 0); };
    const b0 = await books(); const c0 = await day();
    await p.evaluate(() => window.openManualAdjustModal()); await p.waitForTimeout(500);
    const bad2 = await fits(p, 'manualAdjustModal', ['#manualDateInput', '#manualCodChangeInput', '#manualDodChangeInput', '#manualCountChangeInput', '#manualAdjustSubmitBtn']); ok(!bad2.length, 'adjust: dialog fits', bad2);
    p.__acceptDialogs = true;
    await p.fill('#manualDateInput', '2031' + today.slice(4)); await p.fill('#manualCodChangeInput', '5'); await press(s, '#manualAdjustSubmitBtn'); await p.waitForTimeout(900);
    ok(s.dialogs.some((x) => x.includes('2031')) && (await modals(p)).includes('manualAdjustModal') && await books() === b0, 'adjust: a day in 2031 is refused, books unchanged', [s.dialogs, await modals(p)]);
    if (photo) pics.push([d + ' adjust', await shot(p)]);
    await p.fill('#manualDateInput', today); await press(s, '#manualAdjustSubmitBtn'); await p.waitForTimeout(1300);
    const c1 = await day(); const mon = ((await dump(p)).zoew_monthly_revenue_cod_dod || {})[month];
    ok(!(await modals(p)).includes('manualAdjustModal') && Math.abs(c1 - c0 - 5) < 0.001, 'adjust: today takes 5 dollars once', [c0, c1, mon, s.dialogs, await toasts(p)]);

    ok(!s.errors.filter((e) => !/ResizeObserver/.test(e)).length, 'adjust: no page error', s.errors);
    await Promise.race([s.ctx.close(), new Promise((r) => setTimeout(r, 4000))]);
}
// the page opens 25 seconds before midnight in Phnom Penh and nobody touches it
async function midnight(d) {
    const ok = (cond, name, detail = '') => { if (cond) pass++; else fail++; console.log((cond ? 'PASS ' : 'FAIL ') + d + ' | ' + name + (cond ? '' : ' :: ' + JSON.stringify(detail).slice(0, 700))); };
    const now = Date.now(); const next = Date.parse(dayKey(now) + 'T00:00:00+07:00') + 86400000;
    const init = `(() => { const S = ${next - 25000} - Date.now(); const R = Date; const f = R.now.bind(R); window.Date = new Proxy(R, { construct: (t, a) => (a.length ? new R(...a) : new R(f() + S)), apply: () => new R(f() + S).toString(), get: (t, k) => (k === 'now' ? () => f() + S : (typeof t[k] === 'function' && k !== 'prototype' ? t[k].bind(t) : t[k])) }); })();`;
    const s = await open(d, { rows: 6, init }); const p = s.page; p.setDefaultTimeout(20000);
    const before = [await shown(p, '#historyTableBody tr'), await p.evaluate(() => window.getFormattedDate())];
    await p.waitForTimeout(95000);
    const after = [await shown(p, '#historyTableBody tr'), await p.evaluate(() => window.getFormattedDate())];
    ok(before[0].filter((x) => x.includes('012')).length >= 5 && before[1] !== after[1] && !after[0].some((x) => x.includes('01200')), 'midnight: today is empty again by itself', [before[0].length, before[1], after[0].slice(0, 2), after[1], s.errors]);
    pics.push([d + ' after midnight', await shot(p)]);
    await Promise.race([s.ctx.close(), new Promise((r) => setTimeout(r, 4000))]);
}
const guard = async (d, fn) => { try { await fn(d); } catch (e) { fail++; console.log('FAIL ' + d + ' threw :: ' + String(e.message).split('\n').slice(0, 3).join(' ')); } };
const list = ALL.slice();
await Promise.all([guard(ALL[0], midnight), ...[0, 1, 2].map(async () => { while (list.length) { const d = list.shift(); await guard(d, run); await guard(d, money); } })]);
await sheet('func-' + ENGINE, pics, 5, 270);
console.log(`TOTAL func ${ENGINE} pass=${pass} fail=${fail}`);
await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 5000))]); process.exit(0);
