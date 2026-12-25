// Temporary QA lab: axe colour contrast of what the page look leaves out: navbar, tab bar, badges, every toast kind, connection states, lock screen. Never merged.
import fs from 'node:fs';
import { closeAll, open } from './kit.mjs';
import { heavySeed } from './recipes.mjs';
const src = fs.readFileSync(process.env.LAB_AXE, 'utf8'); const devs = (process.env.LAB_DEVICES || 'android,pc-chrome').split(','); const all = new Map(); let looks = 0;
const measure = (p, q) => p.evaluate(async (s) => { const e = document.querySelector(s); if (!e) return null; const x = await window.axe.run(e, { resultTypes: ['violations'], runOnly: { type: 'rule', values: ['color-contrast'] } }); return x.violations.flatMap((v) => v.nodes.map((n) => { const d = (n.any[0] || {}).data || {}; return { ratio: d.contrastRatio, need: d.expectedContrastRatio, fg: d.fgColor, bg: d.bgColor, size: d.fontSize, w: d.fontWeight, t: String(n.target[0]).slice(-60), s: (document.querySelector(n.target[0])?.textContent || '').trim().slice(0, 28) }; })); }, q);
for (const d of devs) for (const dark of [false, true]) {
    const s = await open(d, { seed: heavySeed(), dark }); const p = s.page; await p.evaluate(src);
    const look = async (name, q) => { const r = await measure(p, q); looks++; if (!r) { console.log('note no ' + q); return; } for (const m of r) { const key = [m.fg, m.bg, m.size, m.w].join(' '); const o = all.get(key) || { ratio: m.ratio, need: m.need, n: 0, where: new Set(), t: m.t, s: m.s }; o.n++; o.where.add(name + (dark ? ' dark' : ' light') + ' ' + d); all.set(key, o); } };
    await p.evaluate(() => window.switchAppPage('data')); await p.waitForTimeout(500); await look('body data', 'body'); await p.evaluate(() => window.switchAppPage('entry')); await p.waitForTimeout(500); await look('body entry', 'body');
    for (const kind of ['success', 'error', 'warn', 'info']) { await p.evaluate((k) => window.showToast('សាកល្បងអក្សរ ' + k + ' (771900000011)', k), kind); await p.waitForTimeout(700); await look('toast ' + kind, '.toast-container'); await p.waitForTimeout(3300); }
    for (const st of ['is-connecting', 'is-offline', 'is-online', 'is-error']) { await p.evaluate((c) => { const e = document.querySelector('#firebaseStatusText'); if (e) { e.className = c; e.textContent = 'សាក ' + c; } }, st); await look('status ' + st, '.brand-info'); }
    await s.ctx.close();
}
for (const [k, o] of [...all].sort((a, b) => a[1].ratio - b[1].ratio)) console.log(o.ratio + '/' + o.need + ' · ' + o.n + 'x · ' + k + ' · «' + o.s + '» ' + o.t + ' · ' + [...o.where].slice(0, 3).join(' , '));
console.log('TOTAL contrastbar looks=' + looks + ' kinds=' + all.size); await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 5000))]); process.exit(0);
