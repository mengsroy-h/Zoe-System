// Temporary QA lab: does the bottom bar hide or show by itself when parcels arrive while a finger is on the list. Never merged.
import { closeAll, open } from './kit.mjs';
import { heavySeed } from './recipes.mjs';
const DEV = process.env.LAB_DEV || 'android'; const s = await open(DEV, { seed: heavySeed() }); const p = s.page; const cdp = await p.context().newCDPSession(p);
await p.evaluate(() => { window.switchAppPage('data'); }); await p.waitForTimeout(700);
await p.evaluate(() => { window.__k = 0; window.__arrive = () => { const q = ++window.__k; const now = Date.now(); const day = new Date(now + 7 * 3600000).toISOString().slice(0, 10); const id = 'new' + q; window.firebaseSDK.set({ path: 'zoew_scan_history_cod_dod/' + id }, { id, phone: '0998877' + String(100 + q), cod: 5, dod: 0, price: 5, count: 1, isClosed: false, isCalled: false, barcodes: [{ code: 'NEWCODE' + q, cod: 5, dod: 0, locker: 'A1', isClosed: false, isDeducted: false, isFromDeletion: false, createdAt: now, time: '10:00:00 (' + day + ')' }], time: '10:00:00 (' + day + ')', scanDate: day, createdAt: now }); }; });
const box = await p.evaluate(() => { const b = document.getElementById('tableResponsive').getBoundingClientRect(); return { x: b.left + b.width / 2, top: b.top, bottom: Math.min(b.bottom, innerHeight - 70) }; });
const rowAt = (y) => p.evaluate(([x, yy]) => { const r = document.elementFromPoint(x, yy)?.closest('tr[data-id]'); return r ? { id: r.dataset.id, off: Math.round(yy - r.getBoundingClientRect().top) } : null; }, [box.x, y]);
const place = (id) => p.evaluate((k) => { const r = document.querySelector('tr[data-id="' + k + '"]'); return r ? Math.round(r.getBoundingClientRect().top) : null; }, id);
const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: box.x, y }] });
const top = () => p.evaluate(() => Math.round(document.getElementById('tableResponsive').scrollTop));
const reset = async (t) => { await p.evaluate((v) => { document.getElementById('tableResponsive').scrollTop = v; }, t); await p.waitForTimeout(500); };
const out = []; const hidden = () => p.evaluate(() => !!window.uiState.chromeHidden);
const drag = async (from, step, n, arrive) => { let y = from; await touch('touchStart', y); const seen = []; for (let i = 0; i < n; i++) { y += step; await touch('touchMove', y); if (arrive && i % 6 === 3) await p.evaluate(() => window.__arrive()); await p.waitForTimeout(16); seen.push(await hidden() ? 1 : 0); } await touch('touchEnd'); return seen.join('').replace(/(.)\1+/g, (q) => q[0] + 'x' + q.length + ' '); };
for (const arrive of [0, 1]) for (const start of [600, 1500]) {
    await reset(start); await p.evaluate(() => { window.uiState.chromeHidden = false; }); await p.waitForTimeout(1500);
    out.push(`arrivals ${arrive} start ${start} · finger up (list goes down): ${await drag(box.bottom - 80, -8, 30, arrive)} then ${await hidden() ? 'hidden' : 'shown'}`); await p.waitForTimeout(1500);
    out.push(`arrivals ${arrive} start ${start} · finger down (list goes up): ${await drag(box.top + 120, 8, 30, arrive)} then ${await hidden() ? 'hidden' : 'shown'}`); await p.waitForTimeout(1500);
    await touch('touchStart', box.top + 200); const still = []; for (let i = 0; i < 24; i++) { if (arrive && i % 6 === 3) await p.evaluate(() => window.__arrive()); await p.waitForTimeout(40); still.push(await hidden() ? 1 : 0); } await touch('touchEnd');
    out.push(`arrivals ${arrive} start ${start} · finger rests: ${still.join('').replace(/(.)\1+/g, (q) => q[0] + 'x' + q.length + ' ')}`);
    for (let i = 0; i < 30; i++) { if (arrive && i % 5 === 1) await p.evaluate(() => window.__arrive()); await p.waitForTimeout(40); still.push(await hidden() ? 1 : 0); }
    out.push(`arrivals ${arrive} start ${start} · no finger: ${still.slice(24).join('').replace(/(.)\1+/g, (q) => q[0] + 'x' + q.length + ' ')}`);
}
console.log(out.join('\n')); console.log('errors ' + JSON.stringify(s.errors || []).slice(0, 300));
await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 2000))]); process.exit(0);
