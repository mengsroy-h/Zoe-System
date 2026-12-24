// Temporary QA lab: does this browser call a refusal «unhandled» when the refusal comes out of a browser lock and the caller catches it? Never merged.
import http from 'node:http';
import { pw } from './kit.mjs';
const E = process.env.LAB_ENGINE || 'chromium'; const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<!doctype html><title>x</title>'); }); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const b = await pw[E].launch(); const p = await b.newPage(); const heard = []; p.on('pageerror', (e) => heard.push(String(e.message || e))); await p.goto('http://127.0.0.1:' + srv.address().port + '/');
const out = await p.evaluate(async () => {
    const events = []; window.addEventListener('unhandledrejection', (e) => events.push(e.reason && e.reason.message)); window.addEventListener('error', (e) => events.push('error event: ' + (e.message || (e.error && e.error.message)))); const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const res = {};
    const run = async (name, fn) => { let caught = null; try { await fn(name); } catch (e) { caught = e.message; } await wait(250); res[name] = { caught, unhandled: events.splice(0) }; };
    const bad = (n) => async () => { await wait(10); throw new Error(n); };
    await run('plain', (n) => bad(n)()); await run('lock', (n) => navigator.locks.request('a', bad(n))); await run('lock ifAvailable', (n) => navigator.locks.request('a', { ifAvailable: true }, bad(n)));
    await run('lock rejected at once', (n) => navigator.locks.request('a', () => Promise.reject(new Error(n)))); await run('lock async throws at once', (n) => navigator.locks.request('a', async () => { throw new Error(n); }));
    await run('Promise.resolve(lock)', (n) => Promise.resolve(navigator.locks.request('a', {}, (l) => (l ? bad(n)() : null)))); await run('inner awaits a refused promise', (n) => navigator.locks.request('a', async () => { const x = Promise.reject(new Error(n)); x.then(() => {}, () => {}); return await x; }));
    await run('nobody catches', async (n) => { void bad(n)(); });
    return res;
});
await new Promise((r) => setTimeout(r, 500)); for (const [k, v] of Object.entries(out)) console.log(k.padEnd(34) + JSON.stringify(v)); console.log('playwright heard ' + JSON.stringify(heard)); console.log('TOTAL fxlock ' + E); await b.close(); srv.close(); process.exit(0);
