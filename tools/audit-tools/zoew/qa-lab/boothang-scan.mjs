// Temporary QA lab: staff scan and work while the sign-in server does not answer yet after opening the app. Nothing may be lost silently or saved twice. Firebase only. Never merged.
import { modals, scan, toasts } from './kit.mjs'; import { sleep, until } from './world.mjs'; import { fire, fireDevice, startFire, stopFire } from './fire.mjs';
await startFire(); let hang = false; const held = []; const s = await fireDevice(process.env.LAB_DEV || 'atab', process.env.LAB_QUEUE ? { storage: { zoew_lookup_api_config: JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/AKfycbLABLABLABLABLABLABLAB/exec?code={barcode}', phoneField: 'phone', codField: 'cod', dodField: 'dod' }) } } : {});
await s.ctx.route(/^https:\/\/(identitytoolkit|securetoken)\.googleapis\.com\//, async (r) => { if (!hang || r.request().method() === 'OPTIONS') { await r.fallback(); return; } await new Promise((f) => held.push(f)); await r.fallback().catch(() => {}); });
const t0 = Date.now(); const at = () => ((Date.now() - t0) / 1000).toFixed(1); const p = s.page;
const look = () => p.evaluate(() => ({ user: !!(window.firebaseState.auth && window.firebaseState.auth.currentUser), live: !!window.firebaseState.isDatabaseInitialized, stack: [...window.uiState.modalStack], page: window.uiState.appPage, box: (document.getElementById('hwScannerInput') || {}).value, code: (document.getElementById('modalBarcodeText') || {}).textContent, queue: window.scanQueueState.rows.map((r) => r.code + ':' + r.state), pending: window.scanState.pendingBarcode || '', rows: (window.dataState.scanHistory || []).length }));
const tell = async (what) => console.log(at(), what, JSON.stringify(await look()), JSON.stringify(await toasts(p)), JSON.stringify(s.dialogs || []));
await until(async () => (await look()).live, 20000); const before = (await look()).rows;
hang = true; await p.reload({ waitUntil: 'load' }); await sleep(9500); await tell('waiting');
await p.evaluate(() => window.switchAppPage('entry')); await sleep(500); await scan(p, '771230000111'); await sleep(900); await tell('scanned one parcel');
if ((await look()).stack.includes('phoneModal')) { await p.locator('#modalPhoneInput').fill('096444555'); await p.keyboard.press('Enter'); await sleep(2500); await tell('phone typed and Enter'); }
await scan(p, '771230000112'); await sleep(900); await tell('scanned a second parcel');
await p.evaluate(() => { for (const id of [...window.uiState.modalStack]) window.closeModal(id); }); await sleep(300); await p.evaluate(() => window.switchAppPage('data')); await sleep(400);
await p.locator('#navMenuBtn').click().catch(() => {}); await sleep(600); await tell('☰'); console.log((await p.evaluate(() => (document.querySelector('.drawer, #sideDrawer, aside') || document.body).innerText)).replace(/\s+/g, ' ').slice(0, 260)); await p.keyboard.press('Escape'); await sleep(300);
hang = false; for (const f of held.splice(0)) f(); await until(async () => (await look()).live, 15000); await sleep(3500); await tell('the line is back'); console.log('rows before', before, 'errors', JSON.stringify(s.errors.slice(0, 5)));
await s.ctx.close(); await stopFire(); process.exit(0);
