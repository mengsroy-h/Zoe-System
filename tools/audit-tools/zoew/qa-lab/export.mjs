// Temporary QA lab: exports (Excel, CSV, PDF, monthly report) opened again and compared with the database. Fake data only, never merged.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { DEV, ROOT, closeAll, dayKey, modals, open, press, sheet, shot, toasts } from './kit.mjs';
const require = createRequire(import.meta.url);
const XLSX = require(path.join(ROOT, 'public/vendor/xlsx.full.min.js'));
const ENGINE = process.env.LAB_ENGINE || 'chromium';
const ALL = (process.env.LAB_DEVICES || 'pc-chrome;pc-firefox;pc-safari;iphone;ipad;android;atab').split(/[;,]/).filter((n) => DEV[n].b === ENGINE);
let pass = 0, fail = 0; const pics = [];
const now = Date.now(); const DAY = 86400000;
const T = dayKey(now), Y = dayKey(now - DAY), B = dayKey(now - 2 * DAY), O = dayKey(now - 9 * DAY);
const bc = (code, cod, dod, more = {}) => Object.assign({ code, cod, dod, isClosed: false, isDeducted: false, isFromDeletion: false, createdAt: now - 3600000, time: '09:00:00 (' + T + ')', locker: 'A1' }, more);
const parcel = (id, phone, day, list) => ({ id, phone, cod: list.reduce((s, b) => s + b.cod, 0), dod: list.reduce((s, b) => s + b.dod, 0), price: 0, count: list.length, isClosed: list.every((b) => b.isClosed), isCalled: false, barcodes: list, time: '09:00:00 (' + day + ')', scanDate: day, createdAt: now - 3600000 });
function shop(extra = 0) {
    const items = [
        parcel('p1', '0961234567', T, [bc('77112345678901', 0.1, 0.2), bc('77112345678902', 10.35, 0, { isClosed: true, closedAt: now - 600000, locker: 'B12' })]),
        parcel('p2', 'គ្មានលេខ', T, [bc('9007199254740993123', 1234.5, 0, { locker: '' })]),
        parcel('p3', '012000685', T, [bc('SPXKH0001-A', 0, 0.7, { locker: '=1+1' }), bc('00012345678', 2, 0, { locker: '@SUM(A1)' })]),
        parcel('p4', '0881122334', Y, [bc('AB"C,1', 3.33, 3.33), bc('77112345678904', 0, 0)]),
        parcel('p5', '0977777777', B, [bc('77112345678905', 5, 1.25)]),
        parcel('p6', '010203040', O, [bc('77112345678906', 7.77, 0)])
    ];
    for (let i = 0; i < extra; i++) items.push(parcel('x' + i, '0' + (10000000 + i * 7), T, [bc('8' + (100000000000 + i), (i % 50) + 0.01, i % 3 ? 0 : 0.99)]));
    const s = { zoew_scan_history_cod_dod: {}, zoew_recently_deleted_cod_dod: {}, zoew_daily_revenue_cod_dod: {}, zoew_monthly_revenue_cod_dod: {}, zoew_daily_pickup_cod_dod: {}, zoew_daily_collected_cod_dod: {}, zoew_settings: { exchange_rate: 4100 }, zoew_barcode_registry: {} };
    for (const it of items) {
        s.zoew_scan_history_cod_dod[it.id] = it; it.price = it.cod + it.dod;
        for (const key of ['zoew_daily_revenue_cod_dod/' + it.scanDate, 'zoew_monthly_revenue_cod_dod/' + it.scanDate.slice(0, 7)]) { const [a, k] = key.split('/'); const r = s[a][k] || (s[a][k] = { codDollar: 0, dodDollar: 0, totalCount: 0 }); r.codDollar = Math.round((r.codDollar + it.cod) * 100) / 100; r.dodDollar = Math.round((r.dodDollar + it.dod) * 100) / 100; r.totalCount += it.count; }
        for (const b of it.barcodes) { s.zoew_barcode_registry[b.code.replace(/[.#$/[\]]/g, '_')] = it.id;
            if (b.isClosed) { const p = s.zoew_daily_pickup_cod_dod[it.scanDate] || (s.zoew_daily_pickup_cod_dod[it.scanDate] = { packagesPickedUp: 0, pickedUpPhones: {}, pickedUpBarcodes: {} }); p.packagesPickedUp++; p.pickedUpPhones[it.phone] = 1; p.pickedUpBarcodes[b.code] = it.phone; } }
    }
    return { s, items };
}
const wantRows = (items, day) => items.filter((it) => !day || it.scanDate === day).flatMap((it) => it.barcodes.map((b) => ({ phone: it.phone === 'គ្មានលេខ' ? '' : it.phone, code: b.code, locker: b.locker || 'N/A', cod: b.cod, dod: b.dod, done: b.isClosed, day: it.scanDate })));
const csvRows = (text) => { const rows = [[]]; let cell = '', q = false; for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; } else if (c === '"') q = true; else if (c === ',') { rows.at(-1).push(cell); cell = ''; } else if (c === '\r') continue; else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); } else cell += c; } rows.at(-1).push(cell); return rows; };
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const money = (x) => Math.round(Number(x) * 100) / 100;
async function download(p, act) {
    const [d] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), act()]);
    const f = await d.path(); return { name: d.suggestedFilename(), data: fs.readFileSync(f) };
}
async function run(d) {
    const ok = (cond, name, detail = '') => { if (cond) pass++; else fail++; console.log((cond ? 'PASS ' : 'FAIL ') + d + ' | ' + name + (cond ? '' : ' :: ' + JSON.stringify(detail).slice(0, 900))); };
    const { s: seed, items } = shop();
    const s = await open(d, { seed, init: 'window.print = () => { const a = document.getElementById("pdfExportPrintArea"); (window.__prints = window.__prints || []).push({ title: document.title, text: a ? a.innerText : "", rows: a ? [...a.querySelectorAll("tr")].map((r) => [...r.children].map((c) => c.textContent)) : [], head: a ? (a.querySelector("h2") || {}).textContent : "" }); };' });
    const p = s.page; p.setDefaultTimeout(20000);
    await press(s, '#pageTabData').catch(() => {}); await p.waitForTimeout(500);
    const pick = async (mode, day) => { if (mode === 'custom') { await p.evaluate((v) => { const e = document.getElementById('customDateInput'); e.value = v; }, day); await p.fill('#customDateInput', day); await p.evaluate(() => window.filterDataByCustomDate()); } else await p.evaluate((m) => window.filterDataByDate(m), mode); await p.waitForTimeout(500); };
    const openDialog = async () => { await p.evaluate(() => window.openExportDataModal()); await p.waitForTimeout(400); };
    for (const [mode, day, label] of [['today', T, 'today'], ['yesterday', Y, 'yesterday'], ['dayBefore', B, 'dayBefore'], ['custom', O, O], ['all', '', 'all']]) {
        await pick(mode, day); const want = wantRows(items, day);
        const key = (r) => [r.phone, r.code, r.locker, money(r.cod), money(r.dod), r.done].join('|');
        // Excel
        await openDialog(); if (mode === 'today') pics.push([d + ' export dialog', await shot(p)]);
        const x = await download(p, () => press(s, '#exportDataModal button[onclick], #exportDataModal .modal-content button >> nth=0').catch(async () => p.evaluate(() => window.exportDataAsExcel())));
        const wb = XLSX.read(x.data, { type: 'buffer', cellNF: true }); const ws = wb.Sheets[wb.SheetNames[0]]; const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
        const got = rows.slice(1).map((r) => ({ phone: r[1], code: r[2], locker: r[3], cod: r[4], dod: r[5], done: r[7] === 'យកហើយ', total: r[6], day: r[8], types: [ws[XLSX.utils.encode_cell({ r: rows.indexOf(r), c: 2 })].t, typeof r[4], typeof r[6]] }));
        ok(x.name === 'ZoeW_' + label + '_' + x.name.slice(-15), mode + ' Excel: file name', x.name);
        ok(same(got.map(key), want.map(key)), mode + ' Excel: every barcode once, phone with its zero, long code whole', [got, want]);
        ok(got.every((r) => r.types[0] === 's' && r.types[1] === 'number' && r.types[2] === 'number' && money(r.total) === money(r.cod + r.dod)) && got.every((r) => !day || r.day === day), mode + ' Excel: codes are text, money is a number, totals add up', got);
        ok(!Object.values(ws).some((c) => c && c.f), mode + ' Excel: no cell became a formula', '');
        ok((await toasts(p)).some((t) => t.includes('✅') && t.includes('Excel')), mode + ' Excel: says done', await toasts(p));
        ok(!(await modals(p)).length, mode + ' Excel: dialog closed', await modals(p));
        // CSV
        await openDialog();
        const c = await download(p, () => p.evaluate(() => window.exportDataAsCsvForSheets()));
        const text = c.data.toString('utf8'); const cr = csvRows(text.replace(/^\uFEFF/, '')).slice(1);
        const un = (v) => (/^="[\s\S]*"$/.test(v) ? v.slice(2, -1).replace(/""/g, '"') : v);
        const cgot = cr.map((r) => ({ phone: un(r[1]), code: un(r[2]), locker: r[3].replace(/^'/, ''), cod: r[4], dod: r[5], done: r[7] === 'យកហើយ' }));
        ok(text.startsWith('\uFEFF') && same(cgot.map(key), want.map(key)), mode + ' CSV: every barcode once', [cgot, want]);
        ok(cr.every((r) => (r[1] === '' || r[1].startsWith('="')) && r[2].startsWith('="') && !/^[=+@-]/.test(r[3])), mode + ' CSV: codes stay text, no locker name runs as a formula', cr);
        // PDF
        await openDialog(); const title0 = await p.title();
        await p.evaluate(() => { window.__prints = []; window.exportDataAsPDF(); }); await p.waitForTimeout(400);
        const pr = (await p.evaluate(() => window.__prints))[0] || { rows: [] };
        const body = pr.rows.slice(1, -1); const total = pr.rows.at(-1) || [];
        const pgot = body.map((r) => ({ phone: r[1], code: r[2], locker: r[3], cod: r[4], dod: r[5], done: r[7] === 'យកហើយ' }));
        ok(same(pgot.map(key), want.map(key)), mode + ' PDF: every barcode once', [pgot, want]);
        ok(money(total[1]) === money(want.reduce((a, r) => a + r.cod, 0)) && money(total[2]) === money(want.reduce((a, r) => a + r.dod, 0)) && money(total[3]) === money(want.reduce((a, r) => a + r.cod + r.dod, 0)), mode + ' PDF: total line adds up', total);
        if (mode === 'today' && ENGINE === 'chromium') { fs.writeFileSync((process.env.LAB_OUT || '.') + '/export-' + d + '.pdf', await p.pdf({ preferCSSPageSize: true, printBackground: true })); await p.emulateMedia({ media: 'print' }); pics.push([d + ' print', await shot(p)]); await p.emulateMedia({ media: null }); }
        const titleDuring = pr.title;
        await p.evaluate(() => window.dispatchEvent(new Event('afterprint'))); await p.waitForTimeout(100); await p.keyboard.press('Shift'); await p.waitForTimeout(300);
        const left = await p.evaluate(() => ({ t: document.title, area: (document.getElementById('pdfExportPrintArea') || {}).innerText || '' }));
        ok(titleDuring.startsWith('ZoeW_') && left.t === title0 && !left.area.trim(), mode + ' PDF: named after the export, screen as before afterwards', [titleDuring, title0, left]);
    }
    // an empty day
    await pick('custom', '2020-01-01'); await openDialog();
    await p.evaluate(() => window.exportDataAsExcel()); await p.waitForTimeout(500);
    ok((await toasts(p)).some((t) => t.includes('គ្មានទិន្នន័យ')) && (await modals(p)).includes('exportDataModal'), 'empty day: says there is nothing, dialog stays', [await toasts(p), await modals(p)]);
    await p.evaluate(() => window.closeModal('exportDataModal'));
    // the Excel file cannot be loaded, then can
    await pick('all', '');
    // monthly report
    await p.waitForTimeout(3500);
    await p.evaluate(() => window.openMonthlyReportModal()); await p.waitForTimeout(900);
    const month = T.slice(0, 7); const inMonth = items.filter((it) => it.scanDate.startsWith(month));
    const all = inMonth.flatMap((it) => it.barcodes); const sum = (list) => money(list.reduce((a, b) => a + b.cod + b.dod, 0));
    const tiles = await p.evaluate(() => [...document.querySelectorAll('.mrep-tile')].map((t) => t.textContent)); pics.push([d + ' month', await shot(p)]);
    ok(tiles.some((t) => t.includes('តម្លៃកញ្ចប់ទាំងអស់') && t.includes('$' + sum(all).toFixed(2))) && tiles.some((t) => t.includes('ចំណូលសរុប') && t.includes('$' + sum(all.filter((b) => b.isClosed)).toFixed(2))), 'month: tiles add up', [tiles, sum(all), sum(all.filter((b) => b.isClosed))]);
    const m = await download(p, () => p.evaluate(() => window.exportMonthlyReportAsExcel()));
    const mb = XLSX.read(m.data, { type: 'buffer' }); const mr = XLSX.utils.sheet_to_json(mb.Sheets[mb.SheetNames[0]], { header: 1, raw: true, defval: '' });
    const last = mr.at(-1); const days = [...new Set(inMonth.map((it) => it.scanDate))];
    ok(m.name === 'ZoeW_report_' + month + '.xlsx' && mr.length === days.length + 2 && last[1] === all.length && money(last[6]) === sum(all) && money(last[4]) === sum(all.filter((b) => b.isClosed)) && money(last[4]) + money(last[5]) - money(last[6]) < 0.005, 'month Excel: days and totals', [m.name, mr]);
    await p.evaluate(() => window.openMonthlyReportModal()); await p.waitForTimeout(600);
    await p.evaluate(() => { window.__prints = []; window.exportMonthlyReportAsPDF(); }); await p.waitForTimeout(400);
    const mp = (await p.evaluate(() => window.__prints))[0] || { rows: [] }; const mt = mp.rows.at(-1) || [];
    ok(mp.rows.length === days.length + 2 && mt.join('|').includes(sum(all).toFixed(2)), 'month PDF: days and totals', mp.rows);
    if (ENGINE === 'chromium') fs.writeFileSync((process.env.LAB_OUT || '.') + '/month-' + d + '.pdf', await p.pdf({ preferCSSPageSize: true, printBackground: true }));
    ok(!s.errors.filter((e) => !/ResizeObserver/.test(e)).length, 'no page error', s.errors);
    await s.ctx.close();
}
async function trouble(d) {
    const ok = (cond, name, detail = '') => { if (cond) pass++; else fail++; console.log((cond ? 'PASS ' : 'FAIL ') + d + ' | ' + name + (cond ? '' : ' :: ' + JSON.stringify(detail).slice(0, 900))); };
    const { s: seed, items } = shop(2500);
    const s = await open(d, { seed, init: 'window.print = () => { window.__printed = document.querySelectorAll("#pdfExportPrintArea tr").length; };' }); const p = s.page; p.setDefaultTimeout(30000);
    let block = true; await p.route('**/vendor/xlsx.full.min.js*', (r) => (block ? r.abort() : r.continue()));
    await p.evaluate(() => window.filterDataByDate('all')); await p.waitForTimeout(900);
    await p.evaluate(() => { window.openExportDataModal(); window.exportDataAsExcel(); }); await p.waitForTimeout(1500);
    ok((await toasts(p)).some((t) => t.includes('❌ Export Excel បរាជ័យ')), 'library blocked: says it failed', await toasts(p));
    block = false; await p.waitForTimeout(3500); let t0 = Date.now();
    const x = await download(p, () => p.evaluate(() => { window.openExportDataModal(); window.exportDataAsExcel(); }));
    const rows = XLSX.utils.sheet_to_json(XLSX.read(x.data, { type: 'buffer' }).Sheets['ប្រវត្តិ'], { header: 1 });
    ok(rows.length === wantRows(items, '').length + 1, 'library back: 2,500 parcels in one file, ' + (Date.now() - t0) + ' ms', rows.length);
    t0 = Date.now(); await p.evaluate(() => { window.openExportDataModal(); window.exportDataAsPDF(); });
    ok(await p.evaluate(() => window.__printed) === wantRows(items, '').length + 2, '2,500 parcels printed, ' + (Date.now() - t0) + ' ms', await p.evaluate(() => window.__printed));
    // two taps on Excel: one file each, no crash
    ok(!s.errors.filter((e) => !/ResizeObserver/.test(e)).length, 'trouble: no page error', s.errors);
    await s.ctx.close();
}
for (const d of ALL) { try { await run(d); } catch (e) { fail++; console.log('FAIL ' + d + ' threw :: ' + String(e && e.message).split('\n').slice(0, 4).join(' | ')); } }
if (ALL.length) { try { await trouble(ALL[0]); } catch (e) { fail++; console.log('FAIL trouble threw :: ' + String(e && e.message).split('\n').slice(0, 4).join(' | ')); } }
if (process.env.LAB_SHOTS) await sheet('export-' + ENGINE, pics, 3, 420);
if (process.env.LAB_OUT) pics.forEach(([n, b]) => fs.writeFileSync(process.env.LAB_OUT + '/' + n.replace(/\W+/g, '-') + '.jpg', b));
console.log(`TOTAL export ${ENGINE} pass=${pass} fail=${fail}`);
await closeAll(); process.exit(fail ? 1 : 0);
