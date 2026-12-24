// Temporary QA lab: does the movable clock reach the emulator, Postgres and the browser? Never merged.
import { clockInit, freeBrowser, moveTo } from './clock.mjs';
import { sleep, device, startWorld, stopWorld, world } from './world.mjs';
import { fire, fireDevice, startFire, stopFire } from './fire.mjs';
const KIND = process.env.LAB_BACKEND || 'firebase'; const T0 = performance.now(); const say = (...a) => console.log(Math.round((performance.now() - T0) / 100) / 10 + 's', ...a); say('start', new Date().toISOString());
const W = KIND === 'firebase' ? await startFire() : await startWorld(); say('server up'); freeBrowser();
const s = KIND === 'firebase' ? await fireDevice('android', { init: clockInit }) : await device('android', { init: clockInit }); say('phone up');
const look = async (n) => { const p = await s.page.evaluate(() => [new Date(Date.now()).toISOString(), window.firebaseState.serverTimeOffset, new Date(window.getServerNow()).toISOString(), (() => { try { return window.cleanupClockIsTrustworthy(); } catch (e) { return String(e.message).slice(0, 60); } })()]); const srv = KIND === 'firebase' ? (await fire.owner('zoew_lab_clock.json', 'PUT', { '.sv': 'timestamp' }), new Date(await (await fire.owner('zoew_lab_clock.json')).json()).toISOString()) : (await world.pool.query('select now() n')).rows[0].n.toISOString(); say(n, 'node', new Date().toISOString(), 'phone', JSON.stringify(p), 'server', srv); };
await look('at the start'); await moveTo(3 * 3600e3, [s]); await look('+3h at once'); for (let i = 0; i < 5; i++) { await sleep(2000); await look('+3h later'); }
await s.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); for (let i = 0; i < 4; i++) { await sleep(2500); await look('+3h after waking'); }
await moveTo(24 * 3600e3, [s]); await s.page.reload(); await sleep(5000); await look('+1d, opened again'); console.log('errors', JSON.stringify(s.errors.slice(0, 4)));
console.log('TOTAL clocktry done'); await Promise.race([KIND === 'firebase' ? stopFire() : stopWorld(), sleep(5000)]); process.exit(0);
