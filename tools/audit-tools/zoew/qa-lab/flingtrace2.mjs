// Temporary QA lab: how far a fling goes when ONE parcel arrives in the middle of it. Never merged.
import { closeAll, open } from './kit.mjs';
import { heavySeed } from './recipes.mjs';
const DEV = process.env.LAB_DEV || 'android'; const s = await open(DEV, { seed: heavySeed() }); const p = s.page; const cdp = await p.context().newCDPSession(p);
await p.evaluate(() => { window.switchAppPage('data'); }); await p.waitForTimeout(700);
await p.evaluate(() => { window.__k = 0; window.__arrive = () => { const q = ++window.__k; const now = Date.now(); const day = new Date(now + 7 * 3600000).toISOString().slice(0, 10); const id = 'new' + q; window.firebaseSDK.set({ path: 'zoew_scan_history_cod_dod/' + id }, { id, phone: '0998877' + String(100 + q), cod: 5, dod: 0, price: 5, count: 1, isClosed: false, isCalled: false, barcodes: [{ code: 'NEWCODE' + q, cod: 5, dod: 0, locker: 'A1', isClosed: false, isDeducted: false, isFromDeletion: false, createdAt: now, time: '10:00:00 (' + day + ')' }], time: '10:00:00 (' + day + ')', scanDate: day, createdAt: now }); }; });
const box = await p.evaluate(() => { const b = document.getElementById('tableResponsive').getBoundingClientRect(); return { x: b.left + b.width / 2, top: b.top, bottom: Math.min(b.bottom, innerHeight - 70) }; });
const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: box.x, y }] });
// all rows measured first, as after a person scrolled through the list
await p.evaluate(async () => { const l = document.getElementById('tableResponsive'); for (let t = 0; t < l.scrollHeight; t += 300) { l.scrollTop = t; await new Promise((r) => setTimeout(r, 30)); } });
for (const dir of [-1, 1]) for (const start of dir < 0 ? [300, 900] : [1400]) for (const at of [120, 120, 250, 250, 250]) {
    await p.evaluate((v) => { document.getElementById('tableResponsive').scrollTop = v; }, start); await p.waitForTimeout(600);
    await p.evaluate((ms) => { const l = document.getElementById('tableResponsive'); window.__trace = []; const t0 = performance.now(); let row = null; const tick = () => { const now = performance.now() - t0; const rows = [...l.querySelectorAll('tr[data-id]')]; const r = row && l.querySelector('tr[data-id="' + row + '"]'); window.__trace.push([Math.round(now), Math.round(l.scrollTop), r ? Math.round(r.getBoundingClientRect().top) : null]); const L = l.getBoundingClientRect(); const next = rows.find((q) => q.getBoundingClientRect().top >= L.top + 150); row = next ? next.dataset.id : null; window.__trace[window.__trace.length - 1].push(row, row ? Math.round(next.getBoundingClientRect().top) : null); if (now < 2600) requestAnimationFrame(tick); }; requestAnimationFrame(tick); window.__at = ms; }, at);
    let y = dir < 0 ? box.bottom - 60 : box.top + 90; await touch('touchStart', y); for (let i = 0; i < 7; i++) { y += dir * 34; await touch('touchMove', y); } await touch('touchEnd');
    if (at) await p.evaluate((ms) => { setTimeout(() => { window.__trace.push(['arrive']); window.__arrive(); }, ms); }, at);
    await p.waitForTimeout(2700); const tr = await p.evaluate(() => window.__trace);
    // distance of the content under the eye = sum of the per-frame moves of the followed row
    let moved = 0, before = 0, after = 0, seen = false, biggest = 0; let last = null; for (const f of tr) { if (f[0] === 'arrive') { seen = true; continue; } if (last && f[2] !== null && last[4] !== null) { const d = f[2] - last[4]; moved += d; if (seen) after += d; else before += d; if (seen && d * dir < biggest) biggest = d * dir; } last = f; }
    const i = tr.findIndex((f) => f[0] === 'arrive'); const steps = []; for (let j = i - 3; j < i + 7; j++) { if (j < 1 || j === i) { steps.push('|'); continue; } const f = tr[j], q = tr[j - 1][0] === 'arrive' ? tr[j - 2] : tr[j - 1]; steps.push(f && q && f[2] !== null && q[4] !== null ? f[2] - q[4] : '?'); } console.log('   steps ' + steps.join(' ') + '   scrollTop ' + tr.slice(i - 2, i + 6).map((f) => f[1] ?? '|').join(' '));
    console.log(`${dir < 0 ? 'down' : 'up  '} start=${start} parcel ${at ? 'at ' + at + 'ms' : 'none    '} content moved ${moved}px (before ${before}, after ${after}) biggest step against the fling ${biggest}px`);
}
await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 2000))]); process.exit(0);
