// បណ្តោះអាសន្ន ៖ សំណើ update ច្រើនផ្លូវ ច្រើនក្នុងពេលតែមួយ ➜ emulator ពិនិត្យ rules ក្នុង batch តែមួយដោយ thread ច្រើន
import { createRequire } from 'node:module';
const R = '/tmp/claude-0/s/055719161725/scratchpad/pr510/ZoeW/'; const require = createRequire(R + 'package.json');
const { initializeApp } = require('firebase/app'); const { getDatabase, connectDatabaseEmulator, ref, update } = require('firebase/database');
const PORT = Number(process.env.PORT || 9100), N = Number(process.env.N || 4), T = Number(process.env.T || 30) * 1000, NS = 'demo-batch-' + process.pid;
const own = { Authorization: 'Bearer owner' };
const put = async (p, body) => { const r = await fetch(`http://127.0.0.1:${PORT}/${p}.json?ns=${NS}`, { method: 'PUT', headers: own, body }); if (!r.ok) throw new Error(p + ' ' + r.status + ' ' + (await r.text()).slice(0, 120)); };
await put('.settings/rules', JSON.stringify({ rules: { a: { $k: { '.read': true, '.write': 'newData.exists()', '.validate': "newData.hasChildren(['v'])" } } } }));
const dbs = []; for (let i = 0; i < N; i++) { const app = initializeApp({ projectId: NS, databaseURL: `http://127.0.0.1:${PORT}?ns=${NS}`, apiKey: 'x' }, 'd' + i); const db = getDatabase(app); connectDatabaseEmulator(db, '127.0.0.1', PORT); dbs.push(db); }
const t0 = Date.now(); let rounds = 0, ok = 0, bad = 0, crash = 0; let first = 0; const lat = [];
while (Date.now() - t0 < T) {
    const b0 = Date.now();
    const jobs = []; for (const db of dbs) for (let j = 0; j < 30; j++) { const u = {}; for (let k = 0; k < 25; k++) u['a/' + ((j * 25 + k) % 200)] = { v: rounds }; jobs.push(update(ref(db), u).then(() => { ok++; }, () => { bad++; })); }
    const done = await Promise.race([Promise.all(jobs).then(() => true), new Promise((r) => setTimeout(() => r(false), 4000))]);
    rounds++; lat.push(Date.now() - b0);
    const s = await fetch(`http://127.0.0.1:${PORT}/a/1.json?ns=${NS}`, { headers: own }); await s.text();
    if (s.status !== 200) { crash++; first ||= Date.now() - t0; if (process.env.ONCE) break; for (let i = 0; i < 70 && Date.now() - t0 < T; i++) { await new Promise((r) => setTimeout(r, 500)); const q = await fetch(`http://127.0.0.1:${PORT}/a/1.json?ns=${NS}`, { headers: own }); await q.text(); if (q.status === 200) break; } }
    void done;
}
lat.sort((a, b) => a - b);
console.log(JSON.stringify({ rounds, ok, bad, crash, firstCrashMs: first, medianRoundMs: lat[lat.length >> 1], ms: Date.now() - t0 })); process.exit(0);
