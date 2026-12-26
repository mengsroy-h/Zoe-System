// notes which functions of ZoeW/src ran in this test file (name + line in the file as run); written per worker file, read by ucov.py
import { Session } from 'node:inspector'; import fs from 'node:fs'; import { afterAll } from 'vitest';
const s = new Session(); s.connect(); const post = (m, p) => { let out, err; s.post(m, p, (e, r) => { err = e; out = r; }); if (err) throw err; return out; };
post('Profiler.enable'); post('Profiler.startPreciseCoverage', { callCount: true, detailed: false });
const seen = new Set();
afterAll(() => { const { result } = post('Profiler.takePreciseCoverage'); for (const f of result) { const i = f.url.indexOf('/ZoeW/src/'); if (i < 0) continue; const file = f.url.slice(i + 6).split('?')[0]; for (const fn of f.functions) if (fn.functionName && fn.ranges[0].count > 0) seen.add(file + ':' + fn.functionName); } fs.appendFileSync(process.env.UCOV_OUT + '/' + process.pid + '-' + Math.random().toString(36).slice(2) + '.txt', [...seen].join('\n') + '\n'); });
