// Temporary QA lab: where the followed row is PAINTED in every frame while a parcel arrives (still list, and a slow finger). Never merged.
import { closeAll, open } from './kit.mjs';
import { heavySeed } from './recipes.mjs';
const DEV = process.env.LAB_DEV || 'android'; const s = await open(DEV, { seed: heavySeed() }); const p = s.page; const cdp = await p.context().newCDPSession(p);
await p.evaluate(() => { window.switchAppPage('data'); }); await p.waitForTimeout(700);
await p.evaluate(() => { window.__k = 0; window.__arrive = () => { const q = ++window.__k; const now = Date.now(); const day = new Date(now + 7 * 3600000).toISOString().slice(0, 10); const id = 'new' + q; window.firebaseSDK.set({ path: 'zoew_scan_history_cod_dod/' + id }, { id, phone: '0998877' + String(100 + q), cod: 5, dod: 0, price: 5, count: 1, isClosed: false, isCalled: false, barcodes: [{ code: 'NEWCODE' + q, cod: 5, dod: 0, locker: 'A1', isClosed: false, isDeducted: false, isFromDeletion: false, createdAt: now, time: '10:00:00 (' + day + ')' }], time: '10:00:00 (' + day + ')', scanDate: day, createdAt: now }); }; });
const box = await p.evaluate(() => { const b = document.getElementById('tableResponsive').getBoundingClientRect(); return { x: b.left + b.width / 2, top: b.top, bottom: Math.min(b.bottom, innerHeight - 70) }; });
const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: box.x, y }] });
for (const mode of ['still', 'finger']) for (const start of [300, 900, 1300, 2600]) for (let round = 0; round < 3; round++) {
    await p.evaluate((v) => { document.getElementById('tableResponsive').scrollTop = v; }, start); await p.waitForTimeout(400);
    await p.evaluate(() => { const l = document.getElementById('tableResponsive'); const L = l.getBoundingClientRect(); const row = [...l.querySelectorAll('tr[data-id]')].find((q) => q.getBoundingClientRect().top >= L.top + 260).dataset.id; window.__p = []; const n0 = window.__k; const at = performance.now(); const sample = () => { const r = l.querySelector('tr[data-id="' + row + '"]'); window.__p.push([r ? Math.round(r.getBoundingClientRect().top) : null, l.querySelector('tr[data-id="new' + (n0 + 1) + '"]') ? 1 : 0]); }; const tick = () => { const ch = new MessageChannel(); ch.port1.onmessage = sample; ch.port2.postMessage(0); if (performance.now() - at < 1500) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
    let y = box.bottom - 60; if (mode === 'finger') { await touch('touchStart', y); for (let i = 0; i < 6; i++) { y -= 4; await touch('touchMove', y); await p.waitForTimeout(16); } }
    await p.evaluate(() => window.__arrive());
    if (mode === 'finger') { for (let i = 0; i < 60; i++) { y -= 3; await touch('touchMove', y); await p.waitForTimeout(12); } await touch('touchEnd'); } else await p.waitForTimeout(1300);
    await p.waitForTimeout(300); const f = await p.evaluate(() => window.__p); const steps = []; for (let i = 1; i < f.length; i++) steps.push(f[i][0] === null || f[i - 1][0] === null ? NaN : f[i][0] - f[i - 1][0]);
    const odd = steps.map((d, i) => [d, i]).filter(([d]) => Number.isNaN(d) || Math.abs(d) > (mode === 'still' ? 1 : 25)); const inAt = f.findIndex((q) => q[1]);
    console.log(`${mode} start=${start} total=${f.at(-1)[0] - f[0][0]} odd steps ${JSON.stringify(odd.map(([d, i]) => d + '@' + (i + 1 - inAt)))}`);
}
await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 2000))]); process.exit(0);
