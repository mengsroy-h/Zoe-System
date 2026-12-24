// Temporary QA lab: the internet breaks exactly when a scanned parcel is being saved. What do staff read, second by second, is the parcel saved in the end,
// and what happens when they simply scan the same parcel again? Never merged.
import { modals, scan, toasts } from './kit.mjs';
import { call, dayOf, device, pinIfAsked, sleep, startWorld, stopWorld, tap, until, visible, world } from './world.mjs';
import { fire, fireDevice, startFire, stopFire } from './fire.mjs';
import { ONLINE, firebaseWrite, makeLine, port, supabaseWrite } from './net.mjs';
const KIND = process.env.LAB_BACKEND || 'supabase', E = process.env.LAB_ENGINE || 'chromium', DEV = process.env.LAB_DEV || ({ chromium: 'android', webkit: 'iphone', firefox: 'pc-firefox' })[E];
let pass = 0, fail = 0; const ok = (c, name, info) => { if (c) { pass++; console.log('ok    ' + name); } else { fail++; console.log('FAIL  ' + name + ' :: ' + (typeof info === 'string' ? info : JSON.stringify(info)).slice(0, 1500)); } return c; };
const sheet = new Map(); const EXEC = 'https://script.google.com/macros/s/AKfycbLABLABLABLABLABLABLAB/exec';
const routes = async (r, u) => { if (!u.startsWith('https://script.google.com/')) return false; const c = new URL(u).searchParams.get('code'); const p = sheet.get(c); await r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json', body: JSON.stringify(p ? { found: true, phone: p.phone, cod: p.cod, dod: p.dod } : { found: false, error: 'not found' }) }); return true; };
const storage = { zoew_lookup_api_config: JSON.stringify({ enabled: true, url: EXEC + '?code={barcode}', phoneField: 'phone', codField: 'cod', dodField: 'dod' }) };
const W = KIND === 'firebase' ? await startFire() : await startWorld(); const root = (x) => W.root(x);
const init = `new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) if (n.nodeType === 1 && (n.classList.contains('toast') || (n.parentElement && n.parentElement.classList.contains('toast-container')))) { if (window.__labSay) window.__labSay(n.textContent.trim().slice(0, 420)); } }).observe(document, { childList: true, subtree: true });`;
const SERVER = KIND === 'firebase' ? String(fire.port) : port(world.fake.url);
const line = makeLine((u) => port(u) === SERVER, KIND === 'firebase' ? firebaseWrite : supabaseWrite, Number(process.env.LAB_RTT || 0)); const words = [];
const o = { user: 'sokha', storage, init: ONLINE + init, routes: async (r, u) => await routes(r, u) || await line.routes(r, u), prepare: async (ctx) => { await ctx.exposeBinding('__labSay', (_, t) => words.push([Date.now(), t])); await line.prepare(ctx); } };
const s = await (KIND === 'firebase' ? fireDevice(DEV, o) : device(DEV, o)); const TODAY = dayOf(Date.now());
const holds = async (k) => { const h = await root('zoew_scan_history_cod_dod'); let n = 0; for (const r of Object.values(h || {})) for (const c of Object.values(r.barcodes || {})) if (c.code === k) n++; return n; };
const day = async () => { const d = ((await root('zoew_daily_revenue_cod_dod')) || {})[TODAY] || {}; return [Number(d.codDollar || 0), Number(d.totalCount || 0)]; };
const strip = () => s.page.evaluate(() => ({ rows: (window.scanQueueState.rows || []).map((r) => r.code + ' ' + r.state + ' ' + (r.note || '')), strip: ((document.getElementById('scanQueueStrip') || {}).innerText || '').replace(/\s+/g, ' ').trim().slice(0, 240), evidence: Object.keys(localStorage).filter((k) => /scan_evidence/.test(k)).map((k) => k.split(':').slice(-2).join(':') + '=' + localStorage.getItem(k).length) }));
console.log('scanline ready ' + KIND + ' ' + E + ' ' + DEV);
let n = 0; const plan = (process.env.LAB_PLAN || 'down@1:3000,hang@1:3000,down@1:25000,hang@1:25000,lost@1:3000,losthang@1:3000,stall@1:3000').split(',');
for (const step of plan) {
    const [what, ms] = step.split(':'); const [mode, at] = what.split('@'); const k = '7713' + String(960000000 + (++n) * 17); sheet.set(k, { phone: '09612300' + String(10 + n), cod: 5.25, dod: 0 }); const label = mode + '@' + at + ' ' + ms + ' ms';
    if (await s.page.locator('#pageTabEntry').isVisible()) await tap(s, '#pageTabEntry'); await sleep(300); const before = await day();
    await scan(s.page, k); await until(() => s.page.evaluate((c) => (window.scanQueueState.rows || []).some((r) => r.code === c && r.state === 'found'), k), 8000); words.length = 0; const t0 = Date.now(); line.arm(mode, Number(at)); await tap(s, '#scanQueueStrip .scan-queue-go');
    let last = ''; const look = async () => { const v = await strip(); const x = JSON.stringify(v); if (x !== last) { console.log('  +' + ((Date.now() - t0) / 1000).toFixed(1) + ' s ' + x.slice(0, 700)); last = x; } };
    const back = t0 + Number(ms); let on = false; const end = t0 + Number(ms) + Number(process.env.LAB_WATCH || 75000); let done = 0;
    while (Date.now() < end) { if (!on && Date.now() >= back) { await line.set('ok'); on = true; console.log('  +' + ((Date.now() - t0) / 1000).toFixed(1) + ' s the line is back'); } await look(); if (on && await holds(k)) { done = done || Date.now(); if (Date.now() - done > 9000) break; } await sleep(700); }
    line.disarm(); const count = await holds(k); for (const [t, w] of words) console.log('  said +' + ((t - t0) / 1000).toFixed(1) + ' s ' + w); const v = await strip(); const after = await day();
    console.log('  ➜ ' + label + ': in the books ' + count + ' · day ' + JSON.stringify(before) + ' ➜ ' + JSON.stringify(after) + ' · ' + JSON.stringify(v).slice(0, 500)); ok(count <= 1 && after[1] - before[1] === count, label + ': at most once, money fits', [count, before, after]);
    ok(count === 1 || words.some(([, w]) => w.includes(k) || /មិនបាន|មិនទាន់|⏳|⚠️|❌/.test(w)), label + ': saved, or staff were told', words.map((x) => x[1]));
    if (!count) { ok(v.rows.some((r) => r.startsWith(k)), label + ': not saved, the parcel is back in the list of scans', v); ok(!v.evidence.length, label + ': not saved, nothing stays waiting for a proof', v.evidence); }
    if (!count) { // staff scan the same parcel again
        await s.page.keyboard.press('Escape'); words.length = 0; const t1 = Date.now(); const still = v.rows.some((r) => r.startsWith(k)); if (!still) await scan(s.page, k); await sleep(1800); const go = s.page.locator('#scanQueueStrip .scan-queue-go'); const can = await go.isVisible().catch(() => false); if (can) await tap(s, '#scanQueueStrip .scan-queue-go'); await until(async () => (await holds(k)) > 0, 20000, 700); await sleep(3000); const m = await day(); const c2 = await holds(k);
        for (const [t, w] of words) console.log('  again said +' + ((t - t1) / 1000).toFixed(1) + ' s ' + w); console.log('  ➜ again: row still there ' + still + ' · button ' + can + ' · in the books ' + c2 + ' · day ' + JSON.stringify(m) + ' · ' + JSON.stringify(await strip()).slice(0, 500) + ' · ' + JSON.stringify(await modals(s.page))); ok(c2 <= 1 && m[1] - before[1] === c2, label + ': scanned again: at most once, money fits', [c2, before, m]);
    }
    await s.page.keyboard.press('Escape'); await sleep(300); await s.page.evaluate(() => { if (window.clearScanQueue) window.clearScanQueue(); }).catch(() => {}); await sleep(400);
}
console.log(`TOTAL scanline ${KIND} ${E} pass=${pass} fail=${fail}`); await Promise.race([s.ctx.close(), sleep(4000)]).catch(() => {}); if (KIND === 'firebase') { await stopFire(); await Promise.race([import('./world.mjs').then((m) => m.browserOf(E)).then((x) => x.close()), sleep(3000)]); } else await Promise.race([stopWorld(), sleep(8000)]); process.exit(fail ? 1 : 0);
