// Temporary QA lab: in the Sign dialog, can the person SEE the answer to a scan that was not taken? Never merged.
import { DEV as KDEV, closeAll, open } from './kit.mjs';
Object.assign(KDEV, { tiny: { ...KDEV['android-sm'], w: 320, h: 568 } });
import { RECIPES, cleanUp, heavySeed } from './recipes.mjs';
const DEV = (process.env.LAB_DEVICES || 'tiny,android-sm,android,android-land,atab,pc-chrome').split(',');
const seen = (p, text) => p.evaluate((t) => { const el = [...document.querySelectorAll('#ztoPalmSignModal .palm-sign-status p')].find((x) => x.textContent.includes(t)); const toast = [...document.querySelectorAll('.toast-container *')].some((x) => x.textContent.includes(t) && x.getClientRects().length);
    if (!el) return { inDialog: false, toast }; const r = el.getBoundingClientRect(); let hit = 0; const n = 6; for (let i = 0; i < n; i++) { const y = r.top + (i + 0.5) * r.height / n; const h = document.elementFromPoint(r.left + Math.min(40, r.width / 2), y); if (h && (h === el || el.contains(h) || h.contains(el) && h.classList.contains('palm-sign-status'))) hit++; } return { inDialog: true, seen: Math.round(hit / n * 100) + '%', y: Math.round(r.top), toast }; }, text);
for (const d of DEV) {
    const s = await open(d, { seed: heavySeed() }); const p = s.page; await cleanUp(p); await RECIPES.find(([n]) => n === 'ztoPalmSignModal')[1](p); await p.waitForTimeout(400);
    for (const where of ['top', 'bottom']) {
        await p.evaluate((w) => { const c = document.querySelector('#ztoPalmSignModal .modal-content'); c.scrollTop = w === 'top' ? 0 : c.scrollHeight; window.palmSignState.message = ''; }, where); await p.waitForTimeout(150);
        await p.evaluate(() => document.activeElement && document.activeElement.blur());
        for (const ch of 'WRONG770001') await p.keyboard.press(ch, { delay: 0 }); await p.keyboard.press('Enter'); await p.waitForTimeout(250);
        const a = await seen(p, 'មិនមែន');
        console.log(d.padEnd(13), 'scan  ', where.padEnd(7), JSON.stringify(a));
    }
    await p.evaluate(() => { window.palmSignState.message = ''; const c = document.querySelector('#ztoPalmSignModal .modal-content'); c.scrollTop = c.scrollHeight; });
    const f = p.locator('#palmSignBarcode'); if (await f.isEnabled()) { await f.click(); await f.fill('WRONG770002'); await p.locator('#ztoPalmSignModal .palm-sign-scan button').click(); await p.waitForTimeout(250); console.log(d.padEnd(13), 'typed ', 'field  ', JSON.stringify(await seen(p, 'មិនមែន')), 'field now «' + await f.inputValue() + '»'); }
    await s.ctx.close().catch(() => {});
}
await closeAll(); process.exit(0);
