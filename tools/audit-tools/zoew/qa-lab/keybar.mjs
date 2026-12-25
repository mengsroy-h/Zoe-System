// Temporary QA lab: a PC window under 992px, the wheel hid the bottom bar, then the list became short: which keys bring the bar back, and does Tab walk into a bar nobody sees? Never merged.
import { closeAll, open } from './kit.mjs';
import { heavySeed } from './recipes.mjs';
const W = Number(process.env.LAB_W || 960), H = Number(process.env.LAB_H || 900);
const HOW = process.env.HOW || 'remote', LEFT = Number(process.env.LEFT || 2);
const bar = (p) => p.evaluate(() => { const b = document.getElementById('pageTabBar').getBoundingClientRect(); const l = document.getElementById('tableResponsive'); const a = document.activeElement; const r = a.getBoundingClientRect(); return { hidden: document.body.classList.contains('chrome-hidden'), barTop: Math.round(b.top), screen: innerHeight, scroll: Math.round(l.scrollTop) + '/' + (l.scrollHeight - l.clientHeight), focus: (a.id || a.className || a.tagName).toString().slice(0, 40), focusTop: Math.round(r.top), focusSeen: r.top < innerHeight && r.bottom > 0 }; });
async function short() {
    const s = await open('pc-chrome', process.env.ROWS ? { rows: Number(process.env.ROWS), w: W, h: H } : { seed: heavySeed(), w: W, h: H }); const p = s.page; p.setDefaultTimeout(7000);
    await p.evaluate(() => window.switchAppPage('data')); await p.waitForTimeout(600);
    const box = await p.evaluate(() => { const l = document.getElementById('tableResponsive').getBoundingClientRect(); return [l.left + l.width / 2, Math.min(l.top + 200, innerHeight - 120)]; }); await p.mouse.move(...box);
    for (let i = 0; i < 8; i++) { await p.mouse.wheel(0, 120); await p.waitForTimeout(120); }
    await p.waitForTimeout(600);
    if (HOW === 'remote') {
        for (let n = 0; n < 12; n++) {
            const ids = await p.evaluate(() => [...document.querySelectorAll('#historyTableBody tr[data-id]')].map((r) => r.dataset.id));
            if (ids.length <= LEFT) break;
            await p.evaluate((gone) => Promise.all(gone.map((id) => window.firebaseSDK.set({ path: 'zoew_scan_history_cod_dod/' + id }, null))), ids.slice(LEFT));
            await p.waitForTimeout(900);
        }
        await p.waitForTimeout(700);
    }
    return p;
}
for (const key of (process.env.KEYS || 'PageUp,Home,ArrowUp,Control+Home,Shift+Space').split(',')) {
    const p = await short(); const before = await bar(p);
    for (let i = 0; i < 3; i++) { await p.keyboard.press(key); await p.waitForTimeout(300); }
    const after = await bar(p); console.log(key.padEnd(12), 'before', JSON.stringify(before), '\n             after ', JSON.stringify(after)); await p.context().close();
}
const p = await short(); console.log('Tab walk with the bar hidden'); const seen = [];
for (let i = 0; i < Number(process.env.TABS || 45); i++) { await p.keyboard.press(process.env.TABKEY || 'Tab'); await p.waitForTimeout(90); const now = await bar(p); if (now.focusTop >= now.screen - 5 || !now.focusSeen || /tab/i.test(now.focus)) seen.push(i + ' ' + JSON.stringify(now)); }
console.log(seen.join('\n') || 'focus never left the visible part');
await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 2000))]); process.exit(0);
