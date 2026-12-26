// Temporary QA lab: a real finger drags and flings the parcel list while parcels arrive from another device. Never merged.
import { closeAll, open } from './kit.mjs';
import { heavySeed } from './recipes.mjs';
const DEV = process.env.LAB_DEV || 'android'; const s = await open(DEV, { seed: heavySeed() }); const p = s.page; const cdp = await p.context().newCDPSession(p);
await p.evaluate(() => { window.switchAppPage('data'); }); await p.waitForTimeout(700);
await p.evaluate(() => { window.__k = 0; window.__arrive = () => { const q = ++window.__k; const now = Date.now(); const day = new Date(now + 7 * 3600000).toISOString().slice(0, 10); const id = 'new' + q; window.firebaseSDK.set({ path: 'zoew_scan_history_cod_dod/' + id }, { id, phone: '0998877' + String(100 + q), cod: 5, dod: 0, price: 5, count: 1, isClosed: false, isCalled: false, barcodes: [{ code: 'NEWCODE' + q, cod: 5, dod: 0, locker: 'A1', isClosed: false, isDeducted: false, isFromDeletion: false, createdAt: now, time: '10:00:00 (' + day + ')' }], time: '10:00:00 (' + day + ')', scanDate: day, createdAt: now }); }; });
// on a small phone the list lies below the totals: the finger first scrolls the page down to it, as a person does
const look = () => p.evaluate(() => { const b = document.getElementById('tableResponsive').getBoundingClientRect(); const x = b.left + b.width / 2; let y = Math.max(b.top, 0); while (y < innerHeight && !document.elementFromPoint(x, y + 1)?.closest('#tableResponsive')) y += 4; return { x, top: y, bottom: Math.min(b.bottom, innerHeight - 70) }; });
let box = await look(); if (box.bottom - box.top < 320) { await p.evaluate(() => document.getElementById('tableResponsive').scrollIntoView({ block: 'end' })); await p.waitForTimeout(500); box = await look(); } console.log('  note list on the screen ' + JSON.stringify(box));
const rowAt = (y) => p.evaluate(([x, yy]) => { const r = document.elementFromPoint(x, yy)?.closest('tr[data-id]'); return r ? { id: r.dataset.id, off: Math.round(yy - r.getBoundingClientRect().top) } : null; }, [box.x, y]);
const place = (id) => p.evaluate((k) => { const r = document.querySelector('tr[data-id="' + k + '"]'); return r ? Math.round(r.getBoundingClientRect().top) : null; }, id);
const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: box.x, y }] });
const top = () => p.evaluate(() => Math.round(document.getElementById('tableResponsive').scrollTop));
const reset = async (t) => { await p.evaluate((v) => { document.getElementById('tableResponsive').scrollTop = v; }, t); await p.waitForTimeout(500); };
const out = [];
for (const arrivals of [0, 6]) for (const start of [500, 1300, 3000]) {
    await reset(start); let y = box.bottom - 120; await touch('touchStart', y); for (let i = 0; i < 6; i++) { y -= 5; await touch('touchMove', y); await p.waitForTimeout(16); }
    const held = await rowAt(y); if (!held) { console.log('no row under the finger: ' + await p.evaluate(([x, yy]) => { const e = document.elementFromPoint(x, yy); return e ? e.tagName + '#' + e.id + '.' + e.className + ' in ' + (e.closest('[id]')?.id) : 'nothing'; }, [box.x, y]) + ' y=' + y + ' box=' + JSON.stringify(box)); process.exit(1); } for (let i = 0; i < 42; i++) { y -= 5; await touch('touchMove', y); if (arrivals && i % 7 === 3) await p.evaluate(() => window.__arrive()); await p.waitForTimeout(16); }
    await p.waitForTimeout(350); const now = await place(held.id); await touch('touchEnd'); await p.waitForTimeout(300);
    out.push(`drag start=${start} arrivals=${arrivals} row=${held.id} under the finger by ${now === null ? 'gone' : Math.round(y - now - held.off)}px`);
}
for (const dir of [-1, 1]) for (const arrivals of [0, 6]) for (const start of dir < 0 ? [300, 2500] : [1400, 4200]) {
    await reset(start); const a = await top(); let y = dir < 0 ? box.bottom - 60 : box.top + 90; const t0 = Date.now();
    await touch('touchStart', y); let last = 0; for (let i = 0; i < 7; i++) { y += dir * 34; last = Date.now(); await touch('touchMove', y); } await touch('touchEnd'); const lift = Date.now() - last;
    const lifted = await top(); const tops = []; let mark = null;
    for (let i = 0; i < 44; i++) { if (arrivals && i % 7 === 2 && i < 40) await p.evaluate(() => window.__arrive()); tops.push(await top()); if (i === 43) mark = await rowAt(box.top + 200); await p.waitForTimeout(30); }
    await p.waitForTimeout(300); const b = await top(); let back = 0; for (let i = 1; i < tops.length; i++) if ((tops[i] - tops[i - 1]) * dir > 2) back++;
    out.push(`fling ${dir < 0 ? 'down the list' : 'up the list'} start=${start} arrivals=${arrivals} finger=${lifted - a} glide=${b - lifted} steps against=${back} ms=${Date.now() - t0} last move to lift=${lift}ms row at 200px=${mark?.id}`);
}
console.log(out.join('\n')); let bad = 0; const say = (ok, what) => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + what); };
for (const l of out) { const d = /^drag (.*) under the finger by (gone|-?\d+)/.exec(l); if (d) { say(d[2] !== 'gone' && Math.abs(Number(d[2])) <= 3, 'the row stays under the finger: ' + d[1] + ' (' + d[2] + 'px)'); continue; } const f = /^fling (down|up).* arrivals=(\d) finger=(-?\d+) glide=(-?\d+) steps against=(\d+)/.exec(l); if (f && f[2] === '0') say(Number(f[5]) === 0 && Number(f[3]) * (f[1] === 'down' ? 1 : -1) > 100, 'a fling only goes on: ' + l); }
say(!(s.errors || []).length, 'no program error'); console.log('TOTAL fingerlist pass=' + (out.filter((l) => /^drag|arrivals=0/.test(l)).length + 1 - bad) + ' fail=' + bad); console.log('errors ' + JSON.stringify(s.errors || []).slice(0, 300));
await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 2000))]); process.exit(0);
