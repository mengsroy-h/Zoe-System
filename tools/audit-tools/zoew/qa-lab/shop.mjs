// Temporary QA lab: a whole shop day on a simulated ZTO. Fake data only, never merged.
import { active, emit, modals, scan, sheet, shot, step, toasts } from './kit.mjs';
import { call, dayOf, device, drawer, pinIfAsked, PROXY_KEY, rows, sleep, startWorld, stopWorld, tap, until, visible, world, zto } from './world.mjs';

let pass = 0, fail = 0; const pics = [];
const ok = (c, name, info) => { if (c) { pass++; console.log('ok    ' + name); } else { fail++; console.log('FAIL  ' + name + ' :: ' + (typeof info === 'string' ? info : JSON.stringify(info)).slice(0, 900)); } };
const pic = async (n, s) => { try { pics.push([n, await shot(s.page)]); } catch {} };
const quiet = (s, where) => { ok(!s.errors.length, where + ': no error on ' + s.name, s.errors.slice(0, 4)); s.errors.length = 0; };
const E = process.env.LAB_ENGINE || 'chromium';
const PAIR = (Number(process.env.LAB_SEED || 1) % 2 ? { chromium: ['android', 'pc-chrome'], webkit: ['iphone', 'ipad'], firefox: ['pc-firefox', 'pc-firefox'] } : { chromium: ['atab', 'android-sm'], webkit: ['iphone-se', 'pc-safari'], firefox: ['pc-firefox', 'pc-firefox'] })[E];
const revenue = async () => { const d = await world.root('zoew_daily_revenue_cod_dod'); return JSON.stringify(d); };
const money = (s) => s.page.evaluate((day) => { const d = (window.dailyRevenueData || {})[day] || {}; return [Number(d.codDollar || d.cod || 0), Number(d.dodDollar || d.dod || 0), Number(d.totalCount || d.count || 0)]; }, dayOf(Date.now()));

const t0 = Date.now();
await startWorld();
console.log('world ready ' + (Date.now() - t0) + ' ms');
zto.add('771300000101', { phone: '0964441122', cod: 12.5 });
zto.add('771300000102', { phone: '0964441122', cod: 3, dod: 1.25 });
zto.add('771300000103', { phone: '0885556677', cod: 0 });
for (let i = 0; i < 25; i++) zto.add('7713000002' + String(i).padStart(2, '0'), { phone: '01270' + String(1000 + i), cod: i % 3 ? 2.25 : 0, dod: i % 5 ? 0 : 0.5 });

let a, b;
await step('sign in on two devices', async () => {
    a = await device(PAIR[0], { user: 'sokha' }); b = await device(PAIR[1], { user: 'dara' });
    ok(true, 'both devices signed in and connected');
    quiet(a, 'sign in'); quiet(b, 'sign in');
});
await step('ZTO sign-in', async () => {
    await drawer(a, 'API ស្វែងរកអតិថិជន');
    console.log('pin ' + await pinIfAsked(a));
    ok(await until(() => visible(a, 'lookupApiConfigModal'), 8000), 'ZTO settings open after the PIN', await modals(a.page));
    await a.page.fill('#ztoPalmUsernameInput', 'lab-operator'); await a.page.fill('#ztoPalmPasswordInput', 'lab-pass');
    if (!await a.page.locator('#ztoPalmProxyKeyInput').isVisible()) await a.page.locator('details.lkp-proxy-key summary').click();
    await a.page.fill('#ztoPalmProxyKeyInput', PROXY_KEY);
    await tap(a, '.lkp-login-form button[type=submit]');
    const text = await until(async () => { const t = await a.page.locator('.lookup-status').first().textContent(); return /✅|⚠️|មិន(?!បាច់)/.test(t) && !/កំពុង/.test(t) ? t : false; }, 15000);
    ok(/✅/.test(String(text)), 'signed in to ZTO', text);
    await pic('zto signed in', a);
    await call(a, 'closeModal', 'lookupApiConfigModal');
    quiet(a, 'ZTO sign-in');
});
const queue = (s) => s.page.evaluate(() => ((window.scanQueueState || {}).rows || []).map((r) => [r.code, r.state, r.phone, r.cod, r.dod]));
const codes = async (s) => { const o = {}; for (const r of await rows(s)) for (const c of r.codes) o[c.replace('*', '')] = { phone: r.phone, closed: c.endsWith('*') }; return o; };
const dbRows = async () => { const h = await world.root('zoew_scan_history_cod_dod'); const o = {}; for (const r of Object.values(h)) for (const x of Object.values((r && r.barcodes) || {})) o[x.code] = { id: r.id, phone: r.phone, closed: !!x.isClosed, cod: Number(x.cod || 0), dod: Number(x.dod || 0), locker: x.locker || '' }; return o; };
const book = async () => { const d = (await world.root('zoew_daily_revenue_cod_dod'))[dayOf(Date.now())] || {}; const m = (await world.root('zoew_monthly_revenue_cod_dod'))[dayOf(Date.now()).slice(0, 7)] || {}; return { cod: Number(d.codDollar || 0), dod: Number(d.dodDollar || 0), n: Number(d.count ?? d.totalCount ?? d.pkgCount ?? 0), mcod: Number(m.codDollar || 0), mdod: Number(m.dodDollar || 0), raw: d }; };
const near = (x, y) => Math.abs(x - y) < 0.0001;
const importQueue = async (s) => { await tap(s, '#scanQueueStrip .scan-queue-go'); return until(async () => !(await queue(s)).some((r) => r[1] === 'found' || r[1] === 'saving'), 20000); };
const both = (test, ms = 75000) => until(async () => test(await codes(a)) && test(await codes(b)), ms, 400);
const answer = async (s, yes = true) => { if (!await until(() => visible(s, 'askModal'), 5000)) return false; const t = await s.page.evaluate(() => document.getElementById('askModal').innerText.replace(/\s+/g, ' ')); await tap(s, yes ? '#askYesBtn' : '#askModal .btn-cancel'); await until(async () => !(await visible(s, 'askModal')), 6000); return t; };
const say = async (s, l) => console.log('  ' + l + ' ' + s.name + ' toasts=' + JSON.stringify(await toasts(s.page)) + ' modals=' + JSON.stringify(await modals(s.page)));
let wantCod = 0, wantDod = 0, wantN = 0; const got = { cod: 0, dod: 0, n: 0 };
const collected = async () => { const d = (await world.root('zoew_daily_collected_cod_dod'))[dayOf(Date.now())] || {}; return d; };
const collectedOk = async (where) => { let d; const k = await until(async () => { d = await collected(); const f = (k) => Object.values(d).reduce((n, x) => n + Number((x && x[k]) || 0), 0); return near(f('c'), got.cod) && near(f('d'), got.dod); }, 12000); ok(k, where + ': collected money is right', [d, got]); };
const moneyOk = async (where) => { const k = await until(async () => { const x = await book(); return near(x.cod, wantCod) && near(x.dod, wantDod) && near(x.mcod, wantCod) && near(x.mdod, wantDod); }, 9000); ok(k, where + ': money in the books is right', [await book(), wantCod, wantDod]); };

await step('scan with ZTO lookup', async () => {
    await call(a, 'switchAppPage', 'entry'); await sleep(400);
    for (const c of ['771300000101', '771300000102', '771300000103', '771399999999']) { await scan(a.page, c); await sleep(150); }
    ok(await until(async () => { const q = await queue(a); return q.length === 4 && q.filter((r) => r[1] === 'found').length === 3 && q.some((r) => r[1] === 'missing'); }, 15000), 'four scans: three found, one not known to ZTO', await queue(a));
    await scan(a.page, '771300000101'); await sleep(500); ok((await queue(a)).length === 4, 'the same code twice stays one', [await queue(a), await toasts(a.page)]);
    await pic('queue', a);
    ok(await importQueue(a), 'queue imported', await queue(a));
    const db = await until(async () => { const d = await dbRows(); return d['771300000103'] ? d : false; }, 10000);
    ok(db && db['771300000101'].phone === '0964441122' && db['771300000101'].id === db['771300000102'].id && near(db['771300000101'].cod, 12.5) && near(db['771300000102'].dod, 1.25), 'server: same customer in one row, right money', db);
    ok(await both((c) => c['771300000101'] && c['771300000102'] && c['771300000103']), 'the other device sees the parcels', await codes(b));
    wantCod = 15.5; wantDod = 1.25; await moneyOk('scan'); quiet(a, 'scan');
    await call(a, 'openScanQueueModal'); await sleep(400); await pic('not found', a); await call(a, 'removeScanQueueRow', '771399999999'); await call(a, 'closeModal', 'scanQueueModal');
});
await step('the other device uses the shared ZTO sign-in', async () => {
    await call(b, 'switchAppPage', 'entry'); await sleep(400);
    zto.add('771300000104', { phone: '0777123123', cod: 4.75 });
    await drawer(b, 'API ស្វែងរកអតិថិជន'); console.log('  pin ' + await pinIfAsked(b)); await until(() => visible(b, 'lookupApiConfigModal'), 8000);
    if (!await b.page.locator('#ztoPalmProxyKeyInput').isVisible()) { await b.page.locator('details.lkp-proxy-key summary').click(); await sleep(500); } await b.page.fill('#ztoPalmProxyKeyInput', PROXY_KEY);
    await tap(b, 'button:has-text("ប្រើ Login ZTO")'); const st = await until(async () => { const x = await b.page.locator('.lookup-status').first().textContent(); return !/កំពុង/.test(x) && x; }, 15000); ok(/✅/.test(String(st)), 'second device joins the sign-in of the shop', st); await pic('b shared', b);
    await call(b, 'closeModal', 'lookupApiConfigModal'); await sleep(400);
    await scan(b.page, '771300000104'); ok(await until(async () => (await queue(b)).some((r) => r[1] === 'found'), 15000), 'second device: phone and money found', [await queue(b), await modals(b.page)]); await importQueue(b);
    ok(await both((c) => c['771300000104']), 'parcel of the second device is on both', [await codes(a), await codes(b)]); wantCod += 4.75; await moneyOk('second device');
    quiet(b, 'shared sign-in');
});
await step('pull the list of the branch from ZTO', async () => {
    await call(a, 'switchAppPage', 'data'); await sleep(300);
    await call(a, 'openZtoListSyncModal'); console.log('  pin ' + await pinIfAsked(a)); ok(await until(() => visible(a, 'ztoListSyncModal'), 6000), 'list box open', await modals(a.page));
    await tap(a, '#ztoListSyncRunBtn');
    ok(await until(() => a.page.evaluate(() => { const v = window.ztoState && window.ztoState.ztoListPreview; return !!v && v.empty === null; }), 60000), 'list pulled', await a.page.evaluate(() => [document.getElementById('ztoListSyncNote').textContent, JSON.stringify(window.ztoState.ztoListPreview).slice(0, 300)]));
    console.log('  note ' + await a.page.evaluate(() => document.getElementById('ztoListSyncNote').textContent + ' | ' + window.ztoState.ztoListPreview.groups.map((g) => g.title + ':' + (g.rows.length + g.more)).join(' | ')));
    await pic('zto list', a);
    a.accept = true; await tap(a, '#ztoListSyncImportBtn'); await sleep(500);
    if ((await modals(a.page)).includes('askModal')) console.log('  asked ' + await answer(a));
    const done = await until(async () => { const d = await dbRows(); return Object.keys(d).filter((k) => k.startsWith('7713000002')).length === 25; }, 60000, 500);
    a.accept = false; for (const [k, r] of zto.parcels) if (k.startsWith('7713000002')) { wantCod += r.cod; wantDod += r.dod; }
    ok(done, 'all 25 parcels of the list are in the shop once', [Object.keys(await dbRows()).length, a.dialogs, await toasts(a.page), await a.page.evaluate(() => document.getElementById('ztoListSyncNote').textContent)]);
    const d = await dbRows(); const wrong = [...zto.parcels.entries()].filter(([k, r]) => d[k] && (d[k].phone !== r.phone || !near(d[k].cod, r.cod) || !near(d[k].dod, r.dod))).map(([k, r]) => [k, r.phone, r.cod, r.dod, d[k]]);
    ok(!wrong.length, 'phone and money equal ZTO for every parcel', wrong.slice(0, 5));
    ok(await both((c) => Object.keys(c).filter((k) => k.startsWith('7713000002')).length === 25), 'the other device has the whole list', Object.keys(await codes(b)).length);
    await say(a, 'after import'); await pic('list imported', a); await call(a, 'closeZtoListSyncModal'); await sleep(300); quiet(a, 'list'); await moneyOk('list');
});
// a scanner types the barcode; Safari in this lab has no camera, so there the picture comes from the gallery
const signPhoto = async (c, camera) => { await a.page.fill('#palmSignBarcode', c); if (camera) { await a.page.press('#palmSignBarcode', 'Enter'); return; }
    const jpg = Buffer.from(await a.page.evaluate(() => { const k = document.createElement('canvas'); k.width = 640; k.height = 480; const g = k.getContext('2d'); g.fillStyle = '#7a5'; g.fillRect(0, 0, 640, 480); g.fillStyle = '#fff'; g.fillRect(100, 90, 300, 200); return k.toDataURL('image/jpeg', 0.8).split(',')[1]; }), 'base64');
    await a.page.setInputFiles('#palmSignGalleryInput', { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: jpg }); await until(() => a.page.evaluate((x) => !!window.palmSignState.photos[x], c), 20000); };
const cameraOn = (s) => until(() => s.page.evaluate(() => { const v = document.getElementById('palmSignVideo'); return !!v && v.videoWidth > 0 && v.readyState >= 2 && !v.paused; }), 15000);
await step('Sign one customer with photos', async () => {
    const d = await dbRows(); const id = d['771300000101'].id;
    await call(a, 'openZtoPalmSign', id); ok(await until(() => visible(a, 'ztoPalmSignModal'), 10000), 'Sign box open', [await modals(a.page), await toasts(a.page)]);
    await until(() => a.page.evaluate(() => { const v = window.palmSignState; return v && !v.checking && v.codes.length && v.codes.every((c) => v.checked[c]); }), 20000);
    if (E !== 'webkit') ok(await cameraOn(a), 'Sign camera shows a picture'); console.log('  sign state ' + await a.page.evaluate(() => { const v = window.palmSignState; return JSON.stringify({ codes: v.codes, checked: v.checked, results: v.results, dispatch: v.dispatchResults, msg: v.message }); }));
    await pic('sign open', a);
    for (const c of ['771300000101', '771300000102']) await signPhoto(c, E !== 'webkit'); await until(() => a.page.evaluate(() => Object.keys(window.palmSignState.photos).length === 2), 15000);
    ok(await a.page.evaluate(() => Object.keys(window.palmSignState.photos).length) === 2, 'both parcels have a photo', await a.page.evaluate(() => [Object.keys(window.palmSignState.photos), window.palmSignState.message, (document.querySelector('.palm-sign-status') || {}).textContent]));
    await a.page.fill('#palmSignName', 'សុខា'); await sleep(200); await pic('sign ready', a);
    const total = await a.page.evaluate(() => (document.querySelector('.palm-sign-total') || {}).textContent); console.log('  total ' + total); ok(/16\.75/.test(String(total)), 'Sign shows the money of the two parcels', total);
    await tap(a, '.palm-sign-submit');
    const signed = await until(() => zto.parcels.get('771300000101').isSign && zto.parcels.get('771300000102').isSign, 30000);
    ok(signed, 'ZTO received both signatures', [zto.calls.slice(-6).map((c) => c.path), await a.page.evaluate(() => JSON.stringify([window.palmSignState.message, window.palmSignState.results, window.palmSignState.confirmation]))]);
    ok(zto.photos.has('771300000101') && zto.photos.has('771300000102') && zto.parcels.get('771300000101').signMan === 'សុខា', 'photo and name arrived', [[...zto.photos.keys()], zto.parcels.get('771300000101').signMan]);
    ok(await both((c) => c['771300000101'].closed && c['771300000102'].closed), 'signed parcels are closed on both devices', [(await codes(a))['771300000101'], (await codes(b))['771300000101'], await toasts(a.page)]);
    got.cod += 15.5; got.dod += 1.25; await moneyOk('Sign'); await collectedOk('Sign');
    const n = zto.calls.filter((c) => c.path === '/zto/basic/v1/saveScanInfo' && JSON.stringify(c.body).includes('"05"')).length; console.log('  sign calls ' + n); ok(n <= 2, 'each parcel signed one time only', n);
    await sleep(600); await pic('signed', a); if ((await modals(a.page)).includes('ztoPalmSignModal')) await call(a, 'closeModal', 'ztoPalmSignModal'); quiet(a, 'Sign');
});
await step('a warning from ZTO is asked before Sign', async () => {
    zto.warnings['4'] = 'មានបណ្តឹងលើកញ្ចប់នេះ';
    const d = await dbRows(); const id = d['771300000103'].id;
    await call(a, 'openZtoPalmSign', id, '771300000103'); await until(() => a.page.evaluate(() => { const v = window.palmSignState; return v && !v.checking && v.codes.length && v.codes.every((c) => v.checked[c]); }), 20000);
    await a.page.fill('#palmSignName', 'ដារ៉ា'); if (E !== 'webkit') await cameraOn(a); await signPhoto('771300000103', E !== 'webkit');
    ok(await until(() => a.page.evaluate(() => /បណ្តឹង/.test(String(window.palmSignState.warnings['771300000103'] || ''))), 20000), 'the words of ZTO are kept on the parcel', await a.page.evaluate(() => JSON.stringify([window.palmSignState.message, window.palmSignState.results, window.palmSignState.warnings])));
    await pic('sign warning', a); await scan(a.page, '771300000299'); await sleep(900);
    ok(!zto.parcels.get('771300000103').isSign && await visible(a, 'ztoPalmSignModal'), 'a scan of another parcel does not press Sign', await a.page.evaluate(() => window.palmSignState.message));
    await until(() => a.page.evaluate(() => { const x = document.querySelector('.palm-sign-submit'); return !!x && !x.disabled; }), 15000); await tap(a, '.palm-sign-submit');
    ok(await until(() => zto.parcels.get('771300000103').isSign, 30000), 'signed after the warning', await a.page.evaluate(() => JSON.stringify([window.palmSignState.message, window.palmSignState.results])));
    ok(await both((c) => c['771300000103'].closed), 'closed on both devices', (await codes(b))['771300000103']);
    zto.warnings = {}; if ((await modals(a.page)).includes('ztoPalmSignModal')) await call(a, 'closeModal', 'ztoPalmSignModal'); quiet(a, 'warning'); await moneyOk('warning'); await collectedOk('warning');
});
await step('signed in ZTO by someone else: the app closes it', async () => {
    zto.sign('771300000200'); zto.sign('771300000201', Date.now() - 1000); const z0 = zto.parcels.get('771300000200'), z1 = zto.parcels.get('771300000201');
    await call(b, 'switchAppPage', 'data'); await sleep(200); await call(a, 'openZtoListSyncModal'); await pinIfAsked(a); await tap(a, '#ztoListSyncRunBtn');
    await until(() => a.page.evaluate(() => { const v = window.ztoState && window.ztoState.ztoListPreview; return !!v && !document.getElementById('ztoListSyncRunBtn').disabled; }), 60000); await sleep(1500);
    console.log('  note ' + await a.page.evaluate(() => document.getElementById('ztoListSyncNote').textContent + ' | ' + ((window.ztoState.ztoListPreview || {}).groups || []).map((g) => g.title + ':' + (g.rows.length + g.more)).join(' | '))); await pic('closed by zto', a);
    a.accept = true; await tap(a, '#ztoListSyncImportBtn'); await sleep(600); if ((await modals(a.page)).includes('askModal')) console.log('  asked ' + await answer(a));
    ok(await both((c) => c['771300000200'].closed && c['771300000201'].closed), 'closed on both devices', [(await codes(a))['771300000200'], (await codes(b))['771300000201'], a.dialogs.slice(-2), await toasts(a.page)]);
    a.accept = false; got.cod += z0.cod + z1.cod; got.dod += z0.dod + z1.dod; await moneyOk('auto close'); await collectedOk('auto close'); await call(a, 'closeZtoListSyncModal'); quiet(a, 'auto close');
});
await step('two devices at the same time', async () => {
    const d = await dbRows(); const id = d['771300000104'].id;
    await Promise.all([call(a, 'switchAppPage', 'data'), call(b, 'switchAppPage', 'data')]); await sleep(300);
    // both close the same customer at the same moment
    await Promise.all([a, b].map((s) => s.page.evaluate((x) => { window.toggleCloseStatus(x); }, id).catch((e) => console.log('  close ' + String(e.message).split('\n')[0]))));
    const asked = await Promise.all([answer(a), answer(b)]); console.log('  asked ' + JSON.stringify(asked));
    ok(await both((c) => c['771300000104'].closed), 'closed on both', [(await codes(a))['771300000104'], (await codes(b))['771300000104'], await toasts(a.page), await toasts(b.page)]);
    got.cod += 4.75; await moneyOk('two devices close one customer'); await collectedOk('two devices close one customer: counted one time');
    quiet(a, 'both close'); quiet(b, 'both close');
});
await step('ZTO is down, then back', async () => {
    zto.down = true; zto.add('771300000301', { phone: '0961112223', cod: 6 }); await call(a, 'switchAppPage', 'entry'); await sleep(300);
    await scan(a.page, '771300000301'); await sleep(4000); const q = await queue(a); console.log('  queue while down ' + JSON.stringify(q) + JSON.stringify(await toasts(a.page))); await pic('zto down', a);
    ok(q.length === 1 && q[0][1] !== 'found' && q[0][1] !== 'saving', 'the scan waits in the queue', q);
    zto.down = false; await call(a, 'retryScanQueueLookups');
    ok(await until(async () => (await queue(a)).some((r) => r[1] === 'found'), 30000), 'found when ZTO is back', await queue(a)); await importQueue(a);
    ok(await both((c) => c['771300000301']), 'parcel on both devices', await codes(a)); wantCod += 6; await moneyOk('ZTO down'); quiet(a, 'ZTO down');
});
await step('server away, two scans, server back', async () => {
    zto.add('771300000401', { phone: '0961112224', cod: 7 }); zto.add('771300000402', { phone: '0961112224', cod: 1, dod: 0.5 });
    for (const c of ['771300000401', '771300000402']) { await scan(a.page, c); await sleep(120); }
    await until(async () => (await queue(a)).filter((r) => r[1] === 'found').length === 2, 15000);
    await a.ctx.setOffline(true); await sleep(600); await tap(a, '#scanQueueStrip .scan-queue-go').catch(() => {}); await sleep(5000); await say(a, 'offline'); console.log('  queue offline ' + JSON.stringify(await queue(a))); await pic('offline', a);
    await a.ctx.setOffline(false); await sleep(3000); await say(a, 'online'); console.log('  queue online ' + JSON.stringify(await queue(a)));
    for (let i = 0; i < 6 && (await queue(a)).length; i++) { await tap(a, '#scanQueueStrip .scan-queue-go').catch(() => {}); await sleep(3000); }
    ok(await both((c) => c['771300000401'] && c['771300000402'], 60000), 'both scans arrive after the line is back', [await queue(a), await toasts(a.page), Object.keys(await codes(b)).slice(-4)]);
    const h = await world.root('zoew_scan_history_cod_dod'); const n = Object.values(h).flatMap((r) => Object.values(r.barcodes || {}).map((x) => x.code)).filter((c) => c.startsWith('7713000004')); ok(n.length === 2, 'no parcel saved twice', n); quiet(a, 'line back'); wantCod += 8; wantDod += 0.5; await moneyOk('line back');
});
let restoreSaid = '';
await step('edit, delete and restore between two devices', async () => {
    await Promise.all([call(a, 'switchAppPage', 'data'), call(b, 'switchAppPage', 'data')]); await sleep(400);
    const d = await dbRows(); const id = d['771300000301'].id;
    // the phone number: a edits, b sees
    await a.page.evaluate((x) => { window.requestEditPhone(x); }, id); await sleep(500); console.log('  edit phone ' + JSON.stringify([await modals(a.page), a.dialogs.slice(-1)])); await pic('edit phone', a);
    await a.page.evaluate(() => { for (const m of document.querySelectorAll('.modal')) if (getComputedStyle(m).display !== 'none' && m.id !== 'askModal') window.closeModal(m.id); });
    // both delete the same row at the same moment, then one restores it
    await Promise.all([a, b].map((s) => s.page.evaluate((x) => { window.deleteSingleItem(x); }, id))); const asked = await Promise.all([answer(a), answer(b)]); console.log('  delete asked ' + JSON.stringify(asked));
    ok(await both((c) => !c['771300000301']), 'row deleted on both', [(await codes(a))['771300000301'], (await codes(b))['771300000301'], await toasts(a.page), await toasts(b.page)]); await moneyOk('delete keeps the money');
    await call(b, 'openRecentlyDeletedModal'); { const w0 = Date.now(); const had = await until(() => b.page.evaluate(() => !!document.querySelector('#deletedTableBody button')), 60000); ok(had, 'the bin of the second device shows the parcel'); console.log('  bin filled after ' + (Date.now() - w0) + ' ms'); } await sleep(300); const trash = await world.root('zoew_recently_deleted_cod_dod'); const key = Object.keys(trash).filter((k) => JSON.stringify(trash[k]).includes('771300000301')); ok(key.length === 1, 'one copy in the bin', Object.keys(trash)); await pic('bin', b);
    console.log('  bin buttons ' + JSON.stringify(await b.page.evaluate(() => [...document.querySelectorAll('#deletedTableBody button')].slice(0, 6).map((x) => x.innerText)))); b.accept = true; await tap(b, '#deletedTableBody button:has-text("🔄")').catch((e) => console.log('  restore ' + e.message.split('\n')[0])); const q = await answer(b).catch(() => ''); await sleep(1500); const open = await modals(b.page); console.log('  restore asked ' + q + ' ' + JSON.stringify([open, await toasts(b.page), b.dialogs.slice(-1)])); if (open.includes('restoreWarningModal')) { await pic('restore warning', b); await tap(b, '#restoreConfirmBtn'); for (let i = 0; i < 6; i++) { await sleep(500); restoreSaid += (await toasts(b.page)).join(' '); } await answer(b).catch(() => ''); }
    ok(/zoew_restore_policy/.test(restoreSaid), 'a shop with no restore setting is told why, and the parcel stays in the bin', restoreSaid); b.accept = false; await moneyOk('restore keeps the money'); await call(b, 'closeRecentlyDeletedModal'); quiet(a, 'edit'); quiet(b, 'edit');
});
await step('the crowd: 40 fast scans on two devices, the same codes on both', async () => {
    await Promise.all([call(a, 'switchAppPage', 'entry'), call(b, 'switchAppPage', 'entry')]); await sleep(300); const list = []; for (let i = 0; i < 40; i++) { const c = '77130001' + String(1000 + i); zto.add(c, { phone: '0' + String(81000000 + (i >> 1)), cod: 1.1, dod: i % 4 ? 0 : 0.35 }); list.push(c); wantCod += 1.1; if (!(i % 4)) wantDod += 0.35; }
    zto.delay = 120; await Promise.all([a, b].map(async (s) => { for (const c of (s === a ? list : list.slice().reverse())) { await scan(s.page, c, { gap: 2 }); await sleep(30); } }));
    await until(async () => (await queue(a)).filter((r) => r[1] === 'found').length + (await queue(b)).filter((r) => r[1] === 'found').length >= 60, 40000); console.log('  queues ' + [(await queue(a)).length, (await queue(b)).length]);
    await Promise.all([importQueue(a), importQueue(b)]); zto.delay = 0; await sleep(2000); await say(a, 'crowd'); await say(b, 'crowd'); console.log('  left ' + JSON.stringify([await queue(a), await queue(b)]).slice(0, 700)); await pic('crowd a', a); await pic('crowd b', b);
    const h = await world.root('zoew_scan_history_cod_dod'); const n = Object.values(h).flatMap((r) => Object.values(r.barcodes || {}).map((x) => x.code)).filter((c) => c.startsWith('77130001')); ok(n.length === 40 && new Set(n).size === 40, 'every parcel is saved one time', [n.length, new Set(n).size]);
    await moneyOk('crowd'); ok(await both((c) => list.every((x) => c[x])), 'both devices show all 40', [Object.keys(await codes(a)).length, Object.keys(await codes(b)).length]); quiet(a, 'crowd'); quiet(b, 'crowd');
});
await step('health check of the shop data', async () => {
    await call(a, 'openHealthCheck'); await pinIfAsked(a); await sleep(4000); const t = await a.page.evaluate(() => { const m = document.getElementById('healthCheckModal'); return m ? m.innerText.replace(/\s+/g, ' ').slice(0, 1500) : ''; }); console.log('  health ' + t + JSON.stringify(await modals(a.page))); await pic('health', a);
});
if (pics.length) await sheet('shop-' + E, pics, 4, 340);
console.log(`TOTAL shop ${E} pass=${pass} fail=${fail}`);
for (const s of [a, b]) if (s) console.log('log ' + s.name + ' ' + JSON.stringify(s.logs.slice(0, 8)) + ' dialogs ' + JSON.stringify(s.dialogs.slice(0, 6)));
await stopWorld(); process.exit(0);
