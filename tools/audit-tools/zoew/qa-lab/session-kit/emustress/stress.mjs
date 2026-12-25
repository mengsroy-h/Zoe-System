// បណ្តោះអាសន្ន ៖ អតិថិជន SDK ពិត ៣ ប្រជែង transaction លើជួរដដែល ដើម្បីឃើញកំហុសខាងក្នុងរបស់ RTDB emulator
import fs from 'node:fs'; import { createRequire } from 'node:module';
const R = '/tmp/claude-0/s/055719161725/scratchpad/pr510/ZoeW/'; const require = createRequire(R + 'package.json');
const { initializeApp } = require('firebase/app'); const { getDatabase, connectDatabaseEmulator, ref, runTransaction, set, get, onValue } = require('firebase/database');
const PORT = Number(process.env.PORT || 9100), N = Number(process.env.N || 3), T = Number(process.env.T || 60) * 1000, NS = 'demo-stress-' + process.pid;
const rules = fs.readFileSync(R + '../firebase-database.rules.json', 'utf8'); const own = { Authorization: 'Bearer owner' };
const put = async (p, body) => { const r = await fetch(`http://127.0.0.1:${PORT}/${p}.json?ns=${NS}`, { method: 'PUT', headers: own, body }); if (!r.ok) throw new Error(p + ' ' + r.status + ' ' + (await r.text()).slice(0, 200)); };
await put('.settings/rules', rules);
const row = JSON.parse(fs.readFileSync('row.json', 'utf8')); const dbs = [];
for (let i = 0; i < N; i++) { const app = initializeApp({ projectId: NS, databaseURL: `http://127.0.0.1:${PORT}?ns=${NS}`, apiKey: 'x' }, 'd' + i); const db = getDatabase(app); connectDatabaseEmulator(db, '127.0.0.1', PORT, { mockUserToken: { sub: 'u' + i, user_id: 'u' + i } }); dbs.push(db); }
const t0 = Date.now(); let rounds = 0, commits = 0; const errs = {};
const watch = dbs.map((db) => onValue(ref(db, 'zoew_scan_history_cod_dod'), () => {}, (e) => { errs['listen ' + e.message] = 1; }));
while (Date.now() - t0 < T) {
    const id = 'id_' + Date.now() + '_' + Math.random().toString(36).slice(2, 11); const r = { ...row, id }; await put('zoew_scan_history_cod_dod/' + id, JSON.stringify(r));
    await Promise.all(dbs.map(async (db, i) => { try { const x = await runTransaction(ref(db, 'zoew_scan_history_cod_dod/' + id), (v) => { if (!v) return v; const b = Object.values(v.barcodes)[0]; if (b.trashClaim) return undefined; b.trashClaim = 'tc_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 12); b.trashClaimAt = Date.now(); return v; }); if (x.committed) { commits++; const g = await fetch(`http://127.0.0.1:${PORT}/zoew_recently_deleted_cod_dod/${id}.json?ns=${NS}`, { headers: own }); if (g.status !== 200) errs['get ' + g.status] = (errs['get ' + g.status] || 0) + 1; } else await fetch(`http://127.0.0.1:${PORT}/zoew_scan_history_cod_dod/${id}.json?ns=${NS}`, { headers: own }); } catch (e) { const m = String(e.message).slice(0, 120); errs[m] = (errs[m] || 0) + 1; } }));
    const s = await fetch(`http://127.0.0.1:${PORT}/zoew_scan_history_cod_dod/${id}.json?ns=${NS}`, { headers: own }); rounds++;
    if (s.status !== 200) { console.log('SERVER', s.status, (await s.text()).slice(0, 200), 'round', rounds, 'after', Date.now() - t0, 'ms'); break; }
    if (rounds % 40 === 0) await put('zoew_scan_history_cod_dod', 'null');
}
console.log(JSON.stringify({ rounds, commits, ms: Date.now() - t0, errs })); process.exit(0);
