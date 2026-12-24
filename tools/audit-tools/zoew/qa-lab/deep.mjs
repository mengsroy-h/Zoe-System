// Temporary QA lab: Excel import, phone notifications, label printing and opening without a line. Fake data only, never merged.
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { modals, scan, sheet, shot, step, toasts } from './kit.mjs';
import { fakePrinter } from './niimbot.mjs';
import { call, dayOf, device, drawer, pinIfAsked, REPO, rows, sleep, startWorld, stopWorld, tap, until, visible, world, zto } from './world.mjs';
const require = createRequire(import.meta.url);
const XLSX = require(path.join(REPO, 'ZoeW/public/vendor/xlsx.full.min.js'));
const fixtureOf = require(path.join(REPO, 'tools/audit-tools/zoew/tests/helpers/sheet-import-fixture.cjs'));

let pass = 0, fail = 0; const pics = [];
const ok = (c, name, info) => { if (c) { pass++; console.log('ok    ' + name); } else { fail++; console.log('FAIL  ' + name + ' :: ' + (typeof info === 'string' ? info : JSON.stringify(info) || '').slice(0, 1100)); } };
const pic = async (n, s) => { try { pics.push([n, await shot(s.page)]); } catch {} };
const quiet = (s, where) => { ok(!s.errors.length, where + ': no error on ' + s.name, s.errors.slice(0, 4)); s.errors.length = 0; };
const E = process.env.LAB_ENGINE || 'chromium';
const DEVS = { chromium: ['android', 'pc-chrome'], webkit: ['iphone', 'ipad-land'], firefox: ['pc-firefox', 'pc-firefox'] }[E];
await startWorld();

// ── Excel to the Sheet of the shop ──
const writer = fixtureOf(fs.readFileSync(path.join(REPO, 'tools/zto-import/Code.gs'), 'utf8')); writer.store.capacity = 6000;
const EXEC = 'https://script.google.com/macros/s/AKfycbLABLABLABLABLABLABLAB/exec'; const posts = []; let slow = 0;
const sheetRoute = async (r, u) => { if (!u.startsWith('https://script.google.com/')) return false;
    if (r.request().method() !== 'POST') { await r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'text/html', body: '' }); return true; }
    const body = JSON.parse(r.request().postData()); posts.push(body.action); if (slow) await sleep(slow); const out = writer.post(body);
    await r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json', body: JSON.stringify(out) }); return true; };
const book = (aoa, opt = {}) => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Sheet1'); if (opt.more) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(opt.more), 'ទីពីរ'); return Buffer.from(XLSX.write(wb, { type: 'array', bookType: opt.type || 'xlsx' })); };
const MIME = { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel', csv: 'text/csv', txt: 'text/plain' };
const view = (s) => s.page.evaluate(() => { const g = (i) => (document.getElementById(i) || {}).textContent || ''; const sel = (i) => { const e = document.getElementById(i); return e && e.selectedOptions && e.selectedOptions[0] ? e.selectedOptions[0].textContent : ''; };
    return { file: g('siFileMsg'), map: g('siMapMsg'), act: g('siActionMsg'), chips: g('siChips'), foot: g('siStatusFoot'), sel: ['siMapBarcode', 'siMapDod', 'siMapCod', 'siMapPhone'].map(sel), prev: [...document.querySelectorAll('#siPreviewBody tr')].slice(0, 4).map((t) => t.innerText.replace(/\s+/g, ' ')), off: (document.getElementById('siImportBtn') || {}).disabled }; });
const give = async (s, name, buf) => { await s.page.setInputFiles('#siFileInput', { name, mimeType: MIME[name.split('.').pop()] || '', buffer: buf }); await sleep(300); await until(async () => { const v = await view(s); return !/កំពុង/.test(v.file + v.map) && v.file; }, 30000); await sleep(200); return view(s); };
const load = async (s, mode) => { if (mode) await s.page.selectOption('#siModeSel', mode); await tap(s, '#siImportBtn'); if (await until(() => visible(s, 'askModal'), 900)) { console.log('  asked ' + await s.page.evaluate(() => document.getElementById('askModal').innerText.replace(/\s+/g, ' '))); await tap(s, '#askYesBtn'); } await sleep(300); await until(() => s.page.evaluate(() => !window.sheetImportState.sheetImportBusy), 60000); await sleep(300); return view(s); };

let a;
await step('Excel: connect the Sheet', async () => {
    a = await device(DEVS[0], { routes: sheetRoute }); a.accept = true;
    await drawer(a, 'Excel'); console.log('  pin ' + await pinIfAsked(a)); ok(await until(() => visible(a, 'sheetImportModal'), 8000), 'box open', [await modals(a.page), await toasts(a.page)]);
    await a.page.fill('#siApiUrlInput', EXEC); await a.page.fill('#siApiPasswordInput', 'wrong'); await tap(a, '#siConfigSaveBtn'); await sleep(900);
    ok(/ពាក្យសម្ងាត់/.test(await a.page.textContent('#siConfigMsg')), 'a wrong password is refused', await a.page.textContent('#siConfigMsg'));
    await a.page.fill('#siApiPasswordInput', 'synthetic-password'); await tap(a, '#siConfigSaveBtn');
    ok(await until(async () => /Synthetic Sheet/.test((await view(a)).foot), 15000), 'connected', [await view(a), await a.page.evaluate(() => (document.getElementById('siConfigMsg') || {}).textContent)]);
    await pic('excel connected', a); quiet(a, 'connect');
});
const day = [['លេខ Barcode', 'លេខទូរស័ព្ទ', 'COD', 'DOD'], [771300009001, 964441122, 12.5, 0], ['771300009002', '096 444 1122', '$3.25', '1.25'], [771300009003, '+855 88 555 6677', '1,250.50', ''], ['', '', '', ''], ['771300009004', '០១២៧០១០០០', '៤.៥០', 0], ['771300009002', '0964441122', 3.25, 1.25]];
await step('Excel: a Khmer file with numbers, spaces and Khmer digits', async () => {
    const v = await give(a, 'កញ្ចប់ថ្ងៃនេះ.xlsx', book(day)); console.log('  ' + JSON.stringify(v)); await pic('excel file', a);
    ok(/9001|Barcode/.test(JSON.stringify(v.sel) + JSON.stringify(v.prev)), 'columns were found', v);
    if (!v.off) { const r = await load(a); console.log('  ' + JSON.stringify([r.act, r.foot, a.dialogs])); console.log('  sheet ' + JSON.stringify(writer.rows())); }
    const got = Object.fromEntries(writer.rows().map((r) => [String(r[0]), r]));
    ok(got['771300009001'] && Number(got['771300009001'][2]) === 12.5 && Number(got['771300009002'][2]) === 3.25 && Number(got['771300009002'][1]) === 1.25 && Number(got['771300009003'][2]) === 1250.5 && writer.rows().length === 4, 'four parcels in the Sheet with the right money', [writer.rows(), v]);
    await pic('excel done', a); quiet(a, 'Khmer file');
});
await step('Excel: other kinds of files', async () => {
    const zh = [['运单号', '收件人手机', '代收货款', '到付金额'], ['771300009101', '0123456789', 7, 0], ['771300009102', '0123456780', 0, 2.5]];
    for (const [name, buf, want] of [['zto.xls', book(zh, { type: 'xls' }), '771300009101'], ['list.csv', Buffer.from('\ufeffBarcode;Phone;COD;DOD\n771300009201;0123000111;5,25;0\n771300009202;0123000112;1,75;0,5\n'), '771300009201'],
        ['title.xlsx', book([['បញ្ជីកញ្ចប់ ហាងសាក'], [], ['Barcode', 'Phone', 'COD', 'DOD'], ['771300009301', '0123000113', 1, 0]]), '771300009301']]) {
        const v = await give(a, name, buf); const r = v.off ? v : await load(a, undefined); console.log('  ' + name + ' ' + JSON.stringify([v.map, v.sel, v.chips, v.prev, r.act]));
        const row = writer.rows().find((x) => String(x[0]) === want); ok(!!row, name + ': parcel in the Sheet', [v, r.act]); if (row) console.log('  row ' + JSON.stringify(row));
    }
    const csv = writer.rows().find((x) => String(x[0]) === '771300009201'); ok(csv && Number(csv[2]) === 5.25, 'csv with a comma for cents: 5.25', csv);
    for (const [name, buf] of [['photo.xlsx', crypto.randomBytes(4000)], ['empty.xlsx', book([['']])], ['bad-money.xlsx', book([['Barcode', 'Phone', 'COD', 'DOD'], ['771300009401', '0123', 'ដប់', 0]])]]) {
        const n = writer.rows().length; const v = await give(a, name, buf); console.log('  ' + name + ' ' + JSON.stringify([v.file, v.map, v.chips, v.off])); ok((v.off || /មិន/.test(v.file)) && writer.rows().length === n, name + ': refused, nothing written', v); if (name === 'bad-money.xlsx') await pic('bad money', a);
    }
    quiet(a, 'files');
});
await step('Excel: 5,000 rows, and the box closed while it is loading', async () => {
    const big = [['Barcode', 'Phone', 'COD', 'DOD']]; for (let i = 0; i < 5000; i++) big.push(['77139' + String(1000000 + i), '09' + String(60000000 + i), i % 7, i % 11 ? 0 : 0.5]);
    const t = Date.now(); const v = await give(a, 'big.xlsx', book(big)); console.log('  read ' + (Date.now() - t) + ' ms ' + v.chips);
    slow = 400; const r = await load(a); slow = 0; console.log('  loaded ' + (Date.now() - t) + ' ms ' + JSON.stringify([r.act, r.foot]));
    const n = writer.rows().filter((x) => String(x[0]).startsWith('77139')).length; ok(n === 5000, 'all 5,000 rows in the Sheet', [n, r]); await pic('excel big', a);
    const again = await give(a, 'big.xlsx', book(big)); const r2 = await load(a); const all = writer.rows().map((x) => String(x[0])); ok(all.length === new Set(all).size, 'the same file twice makes no second row', [all.length, new Set(all).size, r2.act, again.map]);
    // the question before replacing the whole Sheet: a scanner beep must not answer it
    console.log('  mode ' + JSON.stringify(await a.page.evaluate(() => [...document.querySelectorAll('#siModeSel option')].map((o) => o.value + ':' + o.textContent))));
    quiet(a, 'big file'); await call(a, 'closeSheetImportModal').catch(() => {});
});

// ── notifications of the phone ──
await step('notifications', async () => {
    if (E !== 'chromium') { console.log('  only Chromium lets a test deliver a notification'); return; }
    const ua = crypto.createECDH('prime256v1'); ua.generateKeys(); const auth = crypto.randomBytes(16); const b64 = (b) => Buffer.from(b).toString('base64url');
    const vapid = crypto.createECDH('prime256v1'); vapid.generateKeys(); const priv = Buffer.alloc(32); const pk = vapid.getPrivateKey(); pk.copy(priv, 32 - pk.length);
    const core = await import(path.join(REPO, 'ZoeW/netlify/lib/push-core.mjs')); const data = new Map(); let n = 0; const sent = [];
    const store = { async getWithMetadata(k) { const h = data.get(k); return h ? { data: JSON.parse(h.value), etag: h.etag, metadata: {} } : null; }, async get(k) { const h = data.get(k); return h ? JSON.parse(h.value) : null; },
        async setJSON(k, v, o = {}) { const h = data.get(k); if (o.onlyIfNew && h) return { modified: false }; if (o.onlyIfMatch && (!h || h.etag !== o.onlyIfMatch)) return { modified: false }; const etag = '"p' + (++n) + '"'; data.set(k, { value: JSON.stringify(v), etag }); return { modified: true, etag }; },
        async delete(k) { data.delete(k); }, async list(o = {}) { return { blobs: [...data.keys()].filter((k) => k.startsWith(o.prefix || '')).map((k) => ({ key: k, etag: data.get(k).etag })), directories: [] }; } };
    const open = (body) => { const salt = body.subarray(0, 16), idlen = body[20], as = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen); const h = (i, s, info, l) => Buffer.from(crypto.hkdfSync('sha256', i, s, info, l));
        const ikm = h(ua.computeSecret(as), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), as]), 32); const d = crypto.createDecipheriv('aes-128-gcm', h(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), h(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
        d.setAuthTag(ct.subarray(ct.length - 16)); const p = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]); let e = p.length - 1; while (p[e] === 0) e--; return JSON.parse(p.subarray(0, e).toString('utf8')); };
    let clock = Date.now();
    const service = core.createPushService({ env: { ...process.env, VAPID_PUBLIC_KEY: b64(vapid.getPublicKey()), VAPID_PRIVATE_KEY: b64(priv), VAPID_SUBJECT: 'https://zoew.invalid' }, store, now: () => clock,
        fetch: async (u, init) => { if (String(u).startsWith('https://fcm.googleapis.com/fcm/send/lab')) { sent.push(open(Buffer.from(init.body))); return new Response('', { status: 201 }); } if (/firebase/.test(String(u))) return new Response('null'); return fetch(u, init); } });
    const pushRoute = async (r, u) => { const at = u.indexOf('/.netlify/functions/push'); if (at < 0) return false; const q = r.request(); const res = await core.handlePushRequest(new Request(u, { method: q.method(), headers: { 'content-type': 'text/plain' }, body: q.method() === 'POST' ? q.postData() : undefined }), service, () => clock); const body = await res.text(); console.log('  server ' + new URL(u).search + ' ' + res.status + ' ' + body.slice(0, 120)); await r.fulfill({ status: res.status, contentType: 'application/json', body }); return true; };
    const init = `(() => { const key = ${JSON.stringify(b64(ua.getPublicKey()))}, auth = ${JSON.stringify(b64(auth))}; const make = () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/lab-1', options: { applicationServerKey: null }, toJSON() { return { endpoint: this.endpoint, keys: { p256dh: key, auth } }; }, unsubscribe: async () => { localStorage.removeItem('lab_push'); return true; } });
        PushManager.prototype.subscribe = async function (o) { localStorage.setItem('lab_push', '1'); return make(); }; PushManager.prototype.getSubscription = async function () { return localStorage.getItem('lab_push') ? make() : null; }; })();`;
    const s = await device('android', { sw: 'allow', routes: pushRoute, init, user: 'dara', full: true });
    // a parcel that reaches its last day tomorrow
    await until(() => s.page.evaluate(() => navigator.serviceWorker.ready.then(() => true)), 30000);
    await call(s, 'openNotifyDrawer'); await sleep(500); console.log('  before ' + await s.page.textContent('#notifyPushStatus')); await s.page.locator('#notifyPushBtn').scrollIntoViewIfNeeded(); await tap(s, '#notifyPushBtn');
    ok(await until(() => s.page.evaluate(() => window.uiState.pushStatus === 'on'), 20000), 'notifications are on', await s.page.evaluate(() => [window.uiState.pushStatus, document.getElementById('notifyPushStatus').textContent, Notification.permission])); await pic('push on', s);
    await call(s, 'closeSideDrawer'); await sleep(400);
    const cdp = await s.ctx.newCDPSession(s.page); let reg = ''; cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => { for (const r of e.registrations) if (!r.isDeleted) reg = r.registrationId; }); await cdp.send('ServiceWorker.enable'); await until(() => reg, 5000);
    const push = (m) => cdp.send('ServiceWorker.deliverPushMessage', { origin: world.origin, registrationId: reg, data: typeof m === 'string' ? m : JSON.stringify(m) });
    const worker = () => s.ctx.serviceWorkers()[0]; const list = () => worker().evaluate(async () => (await self.registration.getNotifications()).map((x) => [x.title, x.body, x.tag, x.data]));
    await push({ title: 'ដំណឹងសាក', body: 'កញ្ចប់ ៣ ជិតដល់ពេលត្រឡប់', tag: 'lab-a', url: './?notify=1' }); ok(await until(async () => (await list()).some((x) => x[0] === 'ដំណឹងសាក'), 8000), 'the notification is shown', await list().catch((e) => String(e.message)));
    await push({ title: 'x'.repeat(500), body: 'y'.repeat(900), tag: 'lab-b', url: 'https://evil.example/steal' }); await push('not json'); await sleep(900); const l = await list(); console.log('  list ' + JSON.stringify(l.map((x) => [x[0].length, x[1].length, x[2], x[3]])));
    ok(l.length === 3 && l.every((x) => !JSON.stringify(x[3]).includes('evil')) && l.every((x) => x[0].length <= 120), 'a long or broken message is harmless and opens only the app', l);
    await worker().evaluate(async () => { const m = (await self.registration.getNotifications({ tag: 'lab-a' }))[0]; self.dispatchEvent(new NotificationEvent('notificationclick', { notification: m })); });
    ok(await until(() => s.page.evaluate(() => { const d = document.getElementById('notifyDrawer'); return !!d && getComputedStyle(d).visibility !== 'hidden' && d.getBoundingClientRect().left < innerWidth - 10; }), 6000), 'pressing it opens the notice list', await modals(s.page)); await pic('push pressed', s); await call(s, 'closeSideDrawer');
    // a daily reminder made by the real server code
    const cron = await core.runPushCron(service, () => clock); console.log('  cron ' + JSON.stringify(cron) + ' sent ' + JSON.stringify(sent)); console.log('  store ' + JSON.stringify([...data.keys()]));
    await call(s, 'openNotifyDrawer'); await sleep(400); await s.page.locator('#notifyPushBtn').scrollIntoViewIfNeeded(); await tap(s, '#notifyPushBtn'); ok(await until(() => s.page.evaluate(() => window.uiState.pushStatus === 'off'), 15000), 'notifications are off again', await s.page.evaluate(() => window.uiState.pushStatus)); ok(![...data.entries()].some(([k, v]) => k.startsWith('sub/') && JSON.parse(v.value).endpoint), 'the server forgot this phone', [...data.entries()].filter(([k]) => k.startsWith('sub/')).map(([k, v]) => v.value.slice(0, 120)));
    quiet(s, 'notifications');

    // opening with no line, from the copy kept on the phone
    await call(s, 'closeSideDrawer'); await s.ctx.setOffline(true); await s.page.reload({ waitUntil: 'load' }).catch((e) => console.log('  reload ' + String(e.message).split('\n')[0])); await sleep(4000);
    ok(await s.page.evaluate(() => !!document.getElementById('pageTabData') || !!document.getElementById('navMenuBtn')), 'the app opens without a line', await s.page.evaluate(() => document.body.innerText.slice(0, 200))); await pic('opened offline', s); console.log('  offline ' + JSON.stringify([await modals(s.page), await toasts(s.page), await s.page.evaluate(() => (document.getElementById('firebaseStatusText') || {}).textContent)]));
    await s.ctx.setOffline(false); ok(await until(() => s.page.evaluate(() => window.firebaseState.isDatabaseConnected && window.firebaseState.isDatabaseInitialized), 60000), 'connects again by itself, still signed in', [await modals(s.page), await toasts(s.page)]); quiet(s, 'offline open'); await s.ctx.close();
});

// ── labels ──
await step('label printer', async () => {
    zto.add('771300000501', { phone: '0964441122', cod: 12.5, dod: 1.25 });
    const s = await device(DEVS[1], { init: '(' + fakePrinter.toString() + ')();', user: 'dara' }); const P = (f) => s.page.evaluate(f);
    await call(s, 'switchAppPage', 'entry'); await sleep(300);
    // three parcels saved by hand first
    for (const [c, ph, cod, dod] of [['771300000501', '0964441122', '12.5', '1.25'], ['771300000502', '0885556677', '0', '0'], ['771300000503', '01234567890123', '1234.5', '0.25']]) {
        await scan(s.page, c); if (!await until(() => visible(s, 'phoneModal'), 5000)) { console.log('  no phone box for ' + c + JSON.stringify(await toasts(s.page))); continue; }
        await s.page.fill('#modalPhoneInput', ph); await s.page.fill('#modalCodInput', cod); await s.page.fill('#modalDodInput', dod).catch(() => {}); await tap(s, '#phoneModalConfirmBtn'); await until(async () => (await rows(s)).some((r) => r.codes.includes(c)), 9000); await sleep(300);
    }
    console.log('  saved ' + JSON.stringify((await rows(s)).map((r) => [r.phone, r.codes])) + JSON.stringify(await toasts(s.page)));
    await call(s, 'setEntryScanMode', 'phone'); await sleep(400);
    await P(() => { window.__printer.cancel = true; }); await tap(s, '#labelPrinterConnectBtn'); await sleep(700); console.log('  cancelled ' + await s.page.textContent('#labelPrinterBar')); ok(await P(() => window.labelPrinterState.status) === 'off', 'choosing no printer leaves it off', await P(() => JSON.stringify(window.labelPrinterState))); await P(() => { window.__printer.cancel = false; });
    await tap(s, '#labelPrinterConnectBtn'); ok(await until(() => P(() => window.labelPrinterState.status === 'ready'), 25000), 'printer connected', await P(() => JSON.stringify([window.labelPrinterState, window.__printer.log.slice(-12)]))); await pic('printer ready', s);
    const labels = () => P(() => window.__printer.labels.length);
    await scan(s.page, '771300000501'); ok(await until(async () => await labels() === 1, 15000), 'one scan, one label', await P(() => JSON.stringify([window.labelPrinterState, window.__printer.labels.length, window.__printer.log.slice(-12)])));
    await scan(s.page, '771300000501'); await sleep(2500); console.log('  same code again: labels ' + await labels());
    const n0 = await labels(); await scan(s.page, '771300000502'); await sleep(60); await scan(s.page, '771300000503'); await sleep(60); await scan(s.page, '771399999998'); ok(await until(async () => await labels() >= n0 + 2, 20000), 'two fast scans, two labels', [n0, await labels(), await P(() => JSON.stringify(window.labelPrinterState))]); await sleep(2500);
    console.log('  labels ' + JSON.stringify(await P(() => window.__printer.dots)) + ' state ' + await P(() => JSON.stringify(window.labelPrinterState)));
    ok(await s.page.locator('#labelPrintAgainBtn').isDisabled(), 'print again waits while the last scan is unknown'); await scan(s.page, '771300000501'); await sleep(1500);
    const n1 = await labels(); await tap(s, '#labelPrintAgainBtn').catch((e) => console.log('  again ' + String(e.message).split('\n')[0])); ok(await until(async () => await labels() === n1 + 1, 12000), 'print again prints one', [n1, await labels()]);
    ok((await P(() => window.__printer.dots)).every((d) => d[2] > 200 && d[3] < d[0]), 'ink on every label, nothing past the edge', await P(() => window.__printer.dots));
    for (const [i, u] of (await P(() => window.__printer.labels)).entries()) pics.push(['label ' + (i + 1), Buffer.from(u.split(',')[1], 'base64')]);
    await pic('phone view', s);
    // paper error, then the printer walks away in the middle, then comes back
    await sleep(2500); await P(() => { window.__printer.fail = 1; }); await tap(s, '#labelPrintAgainBtn'); await sleep(3000); console.log('  error ' + await P(() => JSON.stringify(window.labelPrinterState))); await pic('printer error', s);
    const n2 = await labels(); await P(() => { window.__printer.fail = 0; }); await tap(s, '#labelPrintAgainBtn').catch(() => {}); const n3 = await until(async () => await labels() > n2, 12000); ok(n3, 'prints again after the error', await P(() => JSON.stringify(window.labelPrinterState)));
    await sleep(1500); await P(() => { window.__printer.gatt.drop(); }); await sleep(900); ok(await P(() => window.labelPrinterState.status) === 'off', 'printer gone: shown as off', await P(() => JSON.stringify(window.labelPrinterState)));
    await tap(s, '#labelPrinterConnectBtn'); ok(await until(() => P(() => window.labelPrinterState.status === 'ready'), 25000), 'connects again', await P(() => JSON.stringify(window.labelPrinterState)));
    await sleep(400); console.log('  focus ' + await s.page.evaluate(() => document.activeElement && document.activeElement.id)); const n4 = await labels(); await scan(s.page, '771300000502'); await sleep(3000); console.log('  after reconnect labels ' + n4 + ' -> ' + await labels()); quiet(s, 'labels');
});
if (pics.length) await sheet('deep-' + E, pics, 5, 300);
console.log(`TOTAL deep ${E} pass=${pass} fail=${fail}`);
if (a) console.log('dialogs ' + JSON.stringify(a.dialogs));
await stopWorld(); process.exit(0);
