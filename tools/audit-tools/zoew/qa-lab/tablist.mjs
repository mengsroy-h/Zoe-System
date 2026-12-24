// Temporary QA lab: Tab and Shift+Tab through the parcel lists: is the focused button covered by the table head or the bottom bar? Never merged.
import { closeAll, open } from './kit.mjs';
import { heavySeed } from './recipes.mjs';
const DEV = process.env.LAB_DEV || 'pc-chrome'; const s = await open(DEV, { seed: heavySeed() }); const p = s.page;
for (const [page, list] of [['data', 'tableResponsive'], ['entry', 'entryTableResponsive']]) {
    await p.evaluate((q) => window.switchAppPage(q), page); await p.waitForTimeout(700);
    for (const key of ['Shift+Tab', 'Tab']) {
        const ok = await p.evaluate(([id, k]) => { const l = document.getElementById(id); if (!l || !l.offsetHeight) return 'no list'; const rows = [...l.querySelectorAll('tr[data-id], tbody tr')].filter((r) => r.querySelector('button, a, select')); if (rows.length < 4) return 'rows ' + rows.length; const r = rows[k === 'Tab' ? 0 : Math.min(rows.length - 1, 20)]; r.scrollIntoView({ block: 'center' }); const b = r.querySelector('button, a[href], select'); b.focus({ preventScroll: true }); return ''; }, [list, key]);
        if (ok) { console.log(`${DEV} ${page} ${key}: ${ok}`); continue; }
        await p.waitForTimeout(400); let covered = 0, worst = 0, n = 0; const say = [];
        for (let i = 0; i < 60; i++) {
            await p.keyboard.press(key); await p.waitForTimeout(40);
            const q = await p.evaluate((id) => { const l = document.getElementById(id), e = document.activeElement; if (!l.contains(e)) return null; const r = e.getBoundingClientRect(), L = l.getBoundingClientRect(), h = l.querySelector('thead th')?.getBoundingClientRect(); const bar = document.getElementById('pageTabBar')?.getBoundingClientRect(); const top = h ? h.bottom : L.top; const shownBar = bar && bar.height && bar.top > innerHeight / 2 && bar.top < innerHeight - 4 && getComputedStyle(document.getElementById('pageTabBar')).display !== 'none'; const bottom = Math.min(L.bottom, innerHeight, shownBar ? bar.top : 1e9); const over = Math.max(0, top - r.top), under = Math.max(0, r.bottom - bottom); return { tag: e.tagName + ' ' + (e.textContent || '').trim().slice(0, 14), h: Math.round(r.height), over: Math.round(over), under: Math.round(under), head: h ? Math.round(h.height) : 0 }; }, list);
            if (!q) break; n++; const by = Math.max(q.over, q.under); if (by > 1) { covered++; if (by > worst) worst = by; if (say.length < 3) say.push(JSON.stringify(q)); }
        }
        console.log(`${DEV} ${page} ${key}: ${n} stops, covered ${covered}, worst ${worst}px ${say.join(' ')}`);
    }
}
await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 2000))]); process.exit(0);
