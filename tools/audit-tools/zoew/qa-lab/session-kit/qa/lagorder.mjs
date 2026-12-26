// does the slow line of the labs (net.mjs) keep the order of the messages when the machine is busy? Reads the real function text.
import fs from 'node:fs';
const src = fs.readFileSync(process.argv[2], 'utf8'); const a = src.indexOf('const half = '), b = src.indexOf('\n', a); const line = src.slice(a, b);
const make = new Function('lag', line + '\nreturn later;'); const later = make(300);
let swaps = 0, total = 0; const spin = (ms) => { const t = Date.now() + ms; while (Date.now() < t) { /* busy */ } };
for (let round = 0; round < 60; round++) { const e = {}; const got = []; for (let i = 0; i < 6; i++) { const k = i; later(e, 'up', () => got.push(k)); spin(Math.random() * 6); if (Math.random() < 0.5) await new Promise((r) => setImmediate(r)); } await new Promise((r) => setTimeout(r, 260)); total += got.length; for (let i = 1; i < got.length; i++) if (got[i] < got[i - 1]) swaps++; }
console.log('messages ' + total + ' · swapped ' + swaps);
