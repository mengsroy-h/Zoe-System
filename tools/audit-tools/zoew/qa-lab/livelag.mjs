// Temporary QA lab: how long until the second phone shows what the first one wrote, on a slow line, in every browser engine. LAB_BACKEND · LAB_RTT · LAB_N · LAB_PAIR · LAB_ENGINE. Fake data only, never merged.
import { call, device, sleep, startWorld, stopWorld, until, world } from './world.mjs';
import { fire, fireDevice, startFire, stopFire } from './fire.mjs';
import { firebaseWrite, makeLine, ONLINE, port, supabaseWrite } from './net.mjs';
const KIND = process.env.LAB_BACKEND || 'supabase', E = process.env.LAB_ENGINE || 'chromium', RTT = Number(process.env.LAB_RTT || 300), N = Number(process.env.LAB_N || 12);
const PAIR = (process.env.LAB_PAIR || ({ chromium: 'android,pc-chrome', webkit: 'iphone,pc-safari', firefox: 'pc-firefox,pc-firefox' })[E]).split(',');
let pass = 0, fail = 0; const ok = (c, n, i) => { if (c) pass++; else { fail++; console.log('FAIL  ' + n + ' :: ' + String(typeof i === 'string' ? i : JSON.stringify(i)).slice(0, 1200)); } return c; };
const W = KIND === 'firebase' ? await startFire() : await startWorld(); const SERVER = KIND === 'firebase' ? String(fire.port) : port(world.fake.url); const T0 = Date.now(); const at = () => '+' + ((Date.now() - T0) / 1000).toFixed(1);
const make = async (d, user) => {
    const line = makeLine((u) => port(u) === SERVER, KIND === 'firebase' ? firebaseWrite : supabaseWrite, RTT); const log = [];
    const o = { user, init: ONLINE + `(() => { const N = window.WebSocket; window.__frames = []; if (!N) return; const o = N.prototype.addEventListener; const see = (e) => { const t = String(e.data || ''); window.__frames.push([Date.now(), t.length > 400 ? t.slice(0, 160) : t.slice(0, 260)]); }; window.WebSocket = new Proxy(N, { construct(T, a) { const w = new T(...a); window.__frames.push([Date.now(), 'open ' + String(a[0]).slice(0, 60)]); o.call(w, 'message', see); o.call(w, 'close', (e) => window.__frames.push([Date.now(), 'closed ' + e.code])); return w; } }); })();`,
        routes: async (r, u) => { if (port(u) === SERVER && /rpc\/zoe_pull/.test(u) && r.request().method() === 'POST') { const t = Date.now(); r.request().response().then(() => log.push('pull ' + ((t - T0) / 1000).toFixed(1) + '–' + ((Date.now() - T0) / 1000).toFixed(1))).catch(() => {}); } return line.routes(r, u); }, prepare: line.prepare };
    const s = await (KIND === 'firebase' ? fireDevice(d, o) : device(d, o)); s.line = line; s.log = log; s.page.setDefaultTimeout(9000); return s;
};
const a = await make(PAIR[0], 'sokha'), b = await make(PAIR[1], 'dara'); console.log('ready ' + KIND + ' ' + E + ' ' + PAIR.join('+') + ' rtt ' + RTT + ' ' + at());
const write = (s, v) => s.page.evaluate((x) => window.fb.set(window.fb.ref(window.db, 'zoew_settings/exchange_rate'), x).then(() => 'ok', (e) => String(e && e.message)), v); const shows = (s) => s.page.evaluate(() => Number(localStorage.getItem('zoew_exchange_rate')));
const slow = [];
for (let i = 1; i <= N; i++) {
    const [w, r] = i % 2 ? [a, b] : [b, a]; const v = 4100 + i * 5; const t = Date.now(); const said = await write(w, v); const wrote = Date.now() - t; ok(said === 'ok', 'write ' + i, said); const saw = await until(async () => (await shows(r)) === v, 90000, 100); const ms = Date.now() - t; slow.push(ms);
    console.log((ms > 6000 ? 'SLOW  ' : 'note  ') + i + ' ' + w.name + '/' + w.user + ' ➜ ' + r.name + '/' + r.user + ' wrote in ' + wrote + ' ms, seen after ' + (saw ? ms : 'never') + ' ms ' + at());
    if (!ok(saw && ms < 20000, 'write ' + i + ' is seen by the other phone within 20 s', { ms, frames: (await r.page.evaluate(() => window.__frames.slice(-14))).map(([q, x]) => '+' + ((q - T0) / 1000).toFixed(1) + ' ' + x), pulls: r.log.slice(-10), sockets: r.line.sockets && r.line.sockets.size })) await sleep(500);
    await sleep(i % 3 ? 400 : 2500);
}
for (const s of [a, b]) { const f = await s.page.evaluate(() => window.__frames.map(([q, x]) => [q, x])); console.log('frames ' + s.user + ' ' + f.length + ' · ' + JSON.stringify(f.filter(([, x]) => /open|closed|phx_reply|system|error/.test(x)).map(([q, x]) => '+' + ((q - T0) / 1000).toFixed(1) + ' ' + x.slice(0, 150)).slice(0, 14)).slice(0, 1700)); const bad = s.errors.filter((e) => !/ResizeObserver/.test(e)); ok(!bad.length, 'no error on ' + s.name, bad.slice(0, 3)); }
if (KIND === 'supabase') console.log('live log (event, join_ref, ref, join the server had) ' + JSON.stringify((world.liveLog || []).map(([q, ...x]) => ['+' + ((q - T0) / 1000).toFixed(2), ...x])).slice(0, 1500) + ' · stale leaves ' + (world.staleLeaves || 0)); slow.sort((x, y) => x - y); console.log('seen after: median ' + slow[slow.length >> 1] + ' ms · longest ' + slow[slow.length - 1] + ' ms');
for (const s of [a, b]) await s.ctx.close(); if (KIND === 'firebase') await stopFire(); else await stopWorld(); console.log('TOTAL livelag ' + KIND + ' ' + E + ' pass=' + pass + ' fail=' + fail); process.exit(fail ? 1 : 0);
