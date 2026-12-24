// Temporary QA lab: the Supabase shop ends (or is closed) while a device works, then the seller extends it. Fake data only, never merged.
import { scan, shot, toasts } from './kit.mjs';
import { call, device, rows, sleep, startWorld, stopWorld, tap, until, visible, world } from './world.mjs';
const ONLY = (process.env.LAB_DEVICES || 'pc-chrome').split(/[;,]/); const SHOTS = process.env.LAB_SHOTS || '';
let pass = 0, fail = 0;
const cut = (x) => (typeof x === 'string' ? x : JSON.stringify(x) || '').slice(0, 1100);
const check = (ok, name, detail) => { if (ok) pass++; else fail++; if (!ok || process.env.LAB_VERBOSE) console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' :: ' + cut(detail))); return ok; };
await startWorld();
const history = async () => { const h = await world.root('zoew_scan_history_cod_dod') || {}; return Object.values(h).flatMap((r) => Object.values(r.barcodes || {}).map((b) => b.code || b.barcode || b)); };
for (const d of ONLY) for (const how of ['expired', 'closed']) {
    const n = (t) => d + ' | ' + how + ' | ' + t; const u = String(600 + ONLY.indexOf(d) * 2 + (how === 'closed' ? 1 : 0)); const C = (i) => '88' + u + '00000' + String(i).padStart(2, '0');
    const s = await device(d, { user: 'sokha' }); const p = s.page; const said = []; await p.exposeFunction('labSaid', (t) => said.push(t)).catch(() => {});
    await p.evaluate(() => { const seen = new Set(); new MutationObserver(() => { for (const t of document.querySelectorAll('.toast, [class*=toast]')) { const x = t.innerText.replace(/\s+/g, ' ').trim(); if (x && !seen.has(x)) { seen.add(x); window.labSaid(x); } } }).observe(document.body, { childList: true, subtree: true, characterData: true }); });
    const state = () => p.evaluate(() => ({ stack: window.uiState.modalStack, user: !!window.firebaseState.auth?.currentUser, init: window.firebaseState.isDatabaseInitialized, conn: window.firebaseState.isDatabaseConnected, cover: document.body.className, head: (document.querySelector('.connection-status, #connectionStatus, [id*=onnection]') || {}).innerText }));
    const save = async (c, phone, cod) => { await call(s, 'switchAppPage', 'entry'); await scan(p, c); if (!await until(() => visible(s, 'phoneModal'), 6000)) return 'no window'; await sleep(450); await p.fill('#modalPhoneInput', phone); await p.fill('#modalCodInput', String(cod)); await tap(s, '#phoneModal .btn-confirm'); await sleep(2500); return 'pressed'; };
    try {
        await save(C(1), '0961112233', 5); check(await until(async () => (await rows(s)).some((r) => r.codes.includes(C(1))), 8000), n('a parcel is saved while the shop is open'), await rows(s));
        await world.query(how === 'expired' ? "update public.tenants set expires_at = now() - interval '1 minute'" : 'update public.tenants set revoked = true'); const t = Date.now(); said.length = 0;
        const r1 = await save(C(2), '0962223344', 7); console.log('note  ' + n('a save after the end: ' + r1 + ' · said ' + JSON.stringify(said) + ' · ' + JSON.stringify(await state()))); if (SHOTS) await shot(p, { path: SHOTS + '/shopend-' + d + '-' + how + '-1.jpg' });
        const db = await world.query("select count(*)::int as n from public.zoe_nodes where path like '%'").catch(() => null); void db;
        const out = await until(() => visible(s, 'loginModal'), 100000, 250); console.log('note  ' + n('signed out after ' + (out ? Date.now() - t + ' ms' : 'never') + ' · said ' + JSON.stringify(said) + ' · ' + JSON.stringify(await state()))); if (SHOTS) await shot(p, { path: SHOTS + '/shopend-' + d + '-' + how + '-2.jpg' });
        check(out, n('the device tells and closes the shop'), await state()); check(said.some((x) => /ផុតកំណត់|បិទ/.test(x)), n('it says why'), said);
        await world.query("update public.tenants set expires_at = now() + interval '400 days', revoked = false"); said.length = 0;
        if (out) { await sleep(500); await p.fill('#loginEmailInput', s.user); await p.fill('#loginPasswordInput', 'pass-' + s.user + '-1'); await tap(s, '#loginBtn'); }
        check(await until(() => p.evaluate(() => window.firebaseState.isDatabaseConnected && window.firebaseState.isDatabaseInitialized), 60000), n('extended: the shop opens again'), await state());
        const list = await rows(s); check(list.some((r) => r.codes.includes(C(1))), n('the parcel saved before is there'), list); check(!list.some((r) => r.codes.includes(C(2))), n('the parcel of the closed shop was not saved behind the back'), list);
        console.log('note  ' + n('after it is open again: said ' + JSON.stringify(said) + ' · queue ' + JSON.stringify(await p.evaluate(() => ((window.scanQueueState || {}).rows || []).map((r) => r.code + ' ' + r.state)))));
        const r2 = await save(C(2), '0962223344', 7); check(await until(async () => (await rows(s)).filter((r) => r.codes.includes(C(2))).length === 1, 9000), n('the same parcel is saved once when scanned again'), [r2, said, await rows(s)]);
        const rev = await world.root('zoew_daily_revenue_cod_dod'); console.log('note  ' + n('revenue ' + JSON.stringify(rev).slice(0, 300)));
    } catch (e) { check(false, n('stopped'), String(e.message).split('\n').slice(0, 3).join(' | ')); }
    check(!s.errors.length, n('no program error'), s.errors.splice(0)); await world.query("update public.tenants set expires_at = now() + interval '400 days', revoked = false"); await s.ctx.close();
}
await stopWorld(); console.log('TOTAL pass=' + pass + ' fail=' + fail); process.exit(fail ? 1 : 0);
