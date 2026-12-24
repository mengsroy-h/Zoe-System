// How long until the second phone shows a parcel that the first one scanned (Supabase world)? Never merged.
import { scan } from './kit.mjs';
import { call, device, sleep, startWorld, stopWorld, tap, until, visible } from './world.mjs';
await startWorld(); const [d1, d2] = (process.env.LAB_PAIR || 'atab,android-sm').split(','); const a = await device(d1, { user: 'sokha' }), b = await device(d2, { user: 'dara' });
const n = (s) => s.page.evaluate(() => window.dataState.scanHistory.reduce((t, r) => t + (r.barcodes || []).length, 0)); const link = (s) => s.page.evaluate(() => { const f = window.firebaseState; return { kind: f.backendKind || f.kind, online: navigator.onLine, conn: window.uiState && window.uiState.connectionState, gen: f.authGeneration, hidden: document.hidden }; });
console.log('links ' + JSON.stringify([await link(a), await link(b)]));
for (let i = 1; i <= Number(process.env.LAB_N || 5); i++) { const s = i % 2 ? a : b, o = i % 2 ? b : a; const have = await n(s);
    await call(s, 'switchAppPage', 'entry'); await sleep(300); await scan(s.page, '771390000000' + i); await until(() => visible(s, 'phoneModal'), 6000); await s.page.fill('#modalPhoneInput', '0961230001'); await s.page.fill('#modalCodInput', '5'); const t0 = Date.now(); await tap(s, '#phoneModalConfirmBtn'); await until(async () => (await n(s)) > have, 9000, 40); const mine = Date.now() - t0; const seen = await until(async () => (await n(o)) > have, 40000, 40); console.log('#' + i + ' ' + s.name + ' shows its own after ' + mine + ' ms, ' + o.name + ' after ' + (seen ? Date.now() - t0 : 'never') + ' ms'); await sleep(300); }
console.log(JSON.stringify([a.logs.slice(-4), b.logs.slice(-4), a.errors, b.errors])); await Promise.race([stopWorld(), sleep(6000)]); process.exit(0);
