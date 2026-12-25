// Temporary QA lab: Tab / Shift+Tab over the edge of the visible part of the parcel list, from every start offset. Never merged.
import { closeAll, open } from './kit.mjs';
import { heavySeed } from './recipes.mjs';
let pass = 0, fail = 0; const DEV = process.env.LAB_DEV || 'pc-chrome'; const s = await open(DEV, { seed: heavySeed() }); const p = s.page;
await p.evaluate(() => window.switchAppPage('data')); await p.waitForTimeout(700); if (process.env.LAB_ADD) await p.addStyleTag({ content: process.env.LAB_ADD });
for (const key of (process.env.LAB_KEYS || 'Shift+Tab,Tab').split(',')) {
    let tried = 0, covered = 0, worst = 0; const say = [];
    for (let d = 0; d <= Number(process.env.LAB_TO || 156); d += 12) {
        const ok = await p.evaluate(async ([k, off]) => {
            const l = document.getElementById('tableResponsive'); const wait = (n) => new Promise((r) => { const t = () => (--n > 0 ? requestAnimationFrame(t) : r()); requestAnimationFrame(t); });
            l.scrollTop = 1600; await wait(12); const L = l.getBoundingClientRect(), head = l.querySelector('thead th').getBoundingClientRect(); const bar = document.getElementById('pageTabBar').getBoundingClientRect(); const low = Math.min(L.bottom, innerHeight, bar.height && bar.top > innerHeight / 2 ? bar.top : 1e9);
            const rows = [...l.querySelectorAll('tr[data-id]')]; const row = k === 'Tab' ? rows.filter((r) => r.getBoundingClientRect().bottom < low).pop() : rows.find((r) => r.getBoundingClientRect().top > head.bottom); const r = row.getBoundingClientRect();
            l.scrollTop += k === 'Tab' ? r.bottom - (low - off) : r.top - (head.bottom + off); await wait(12); const live = l.querySelector(`tr[data-id="${row.dataset.id}"]`); if (!live) return 'row gone'; const all = [...live.querySelectorAll('button, a[href], select')].filter((e) => e.offsetHeight); const e = k === 'Tab' ? all.pop() : all[0]; if (!e) return 'no button'; e.focus({ preventScroll: true }); return document.activeElement === e ? '' : 'no focus';
        }, [key, d]); if (ok) { say.push(ok); continue; }
        for (let i = 0; i < 6; i++) {
            const was = await p.evaluate(() => Math.round(document.getElementById('tableResponsive').scrollTop)); await p.keyboard.press(key); const trail = process.env.TRAIL ? await p.evaluate(async () => { const l = document.getElementById('tableResponsive'); const out = []; for (let k = 0; k < 14; k++) { const e = document.activeElement; out.push(Math.round(l.scrollTop) + '@' + Math.round(e.getBoundingClientRect().top)); await new Promise((r) => requestAnimationFrame(r)); } return out.join(' '); }) : ''; await p.waitForTimeout(120);
            const q = await p.evaluate(() => { const l = document.getElementById('tableResponsive'), e = document.activeElement; if (!l.contains(e)) return null; const r = e.getBoundingClientRect(), L = l.getBoundingClientRect(), h = l.querySelector('thead th').getBoundingClientRect(), bar = document.getElementById('pageTabBar').getBoundingClientRect(); const bottom = Math.min(L.bottom, innerHeight, bar.height && bar.top > innerHeight / 2 ? bar.top : 1e9); return { w: (e.textContent || '').trim().slice(0, 10), h: Math.round(r.height), over: Math.round(Math.max(0, h.bottom - r.top)), under: Math.round(Math.max(0, r.bottom - bottom)) }; });
            if (!q) break; tried++; if (process.env.TRAIL && d <= 12 && i < 3) console.log(`   +${d} press ${i} was ${was}: ${trail} · ${JSON.stringify(q)}`); const by = Math.min(q.h, Math.max(q.over, q.under)); if (by > 1) { covered++; if (by > worst) worst = by; if (say.length < 4) say.push(`+${d}:${q.w} ${by}/${q.h}`); }
        }
    }
    console.log(`${DEV} ${key}: ${tried} stops, covered ${covered}, worst ${worst}px · ${say.join(' · ')}`); if (!tried || worst > 12) fail++; else pass++;   /* Firefox itself leaves a control that is partly visible where it is */
}
console.log(`TOTAL tabedge pass=${pass} fail=${fail}`);
await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 2000))]); process.exit(fail ? 1 : 0);
