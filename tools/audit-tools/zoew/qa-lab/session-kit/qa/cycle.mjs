const run = (SEED) => { let r = SEED * 7919 + 17; const seen = new Map(); let n = 0; while (!seen.has(r)) { seen.set(r, n++); r = (r * 1103515245 + 12345) & 0x7fffffff; if (n > 3e6) return [n, 'no cycle yet']; } return [n, 'cycle', n - seen.get(r)]; };
for (const s of process.argv.slice(2).map(Number)) console.log(s, run(s).join(' '));
