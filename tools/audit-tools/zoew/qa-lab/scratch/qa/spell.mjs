// Collects every Khmer text the app can show, cuts it into words with the ICU Khmer dictionary and prints rare or broken pieces.
import fs from 'node:fs'; import path from 'node:path';
const roots = process.argv.slice(2); const files = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (!/node_modules|lab-|dist|vendor|\.git$/.test(e.name)) walk(p); } else if (/\.(ts|tsx|js|mjs|cjs|html|json|sql|xml|gs|webmanifest)$/.test(e.name) && !/package-lock|\.min\./.test(e.name)) files.push(p); } };
for (const r of roots) fs.statSync(r).isDirectory() ? walk(r) : files.push(r);
const seg = new Intl.Segmenter('km', { granularity: 'word' }); const words = new Map(); const runs = new Map();
for (const f of files) { const t = fs.readFileSync(f, 'utf8'); let m; const re = /[\u1780-\u17d3\u17dc\u17dd\u200b\u200c\u200d]+/g; while ((m = re.exec(t))) { const line = t.slice(0, m.index).split('\n').length; if (!runs.has(m[0])) runs.set(m[0], []); runs.get(m[0]).push(f + ':' + line); for (const s of seg.segment(m[0])) { const w = s.segment; if (!words.has(w)) words.set(w, { n: 0, at: [] }); const x = words.get(w); x.n++; if (x.at.length < 3) x.at.push([m[0], path.basename(f) + ':' + line, s.index]); } } }
console.error('files ' + files.length + ' runs ' + runs.size + ' words ' + words.size);
fs.writeFileSync(process.env.OUT || '/dev/stdout', JSON.stringify({ words: [...words].map(([w, x]) => [w, x.n, x.at]), runs: [...runs] }));
