// Temporary QA lab: a scan while a date box or a list box has the focus. Never merged.
import { closeAll, open, toasts } from './kit.mjs';
import { RECIPES, cleanUp, heavySeed } from './recipes.mjs';
import { shoot } from './shoot.mjs';
const R = Object.fromEntries(RECIPES); const s = await open(process.env.LAB_DEV || 'pc-chrome', { seed: heavySeed() }); const p = s.page; const cdp = await s.ctx.newCDPSession(p); const today = await p.evaluate(() => window.getZoneDateKey ? window.getZoneDateKey(Date.now(), 0) : '2026-12-23');
const state = (sel) => p.evaluate((q) => { const e = document.querySelector(q); return { value: e && e.value, text: e && e.selectedOptions ? e.selectedOptions[0]?.textContent : undefined, rows: document.querySelectorAll('#historyTableBody tr').length, title: (document.querySelector('#historyTableBody') || {}).innerText?.replace(/\s+/g, ' ').slice(0, 60), focus: document.activeElement.id || document.activeElement.tagName }; }, sel);
for (const [name, go, sel] of [
    ['data page, date box', async () => { await p.evaluate((t) => { window.switchAppPage('data'); const e = document.getElementById('customDateInput'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, t); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); e.focus(); }, today); }, '#customDateInput'],
    ['monthly report, month box', async () => { await R.monthlyReportModal(p); await p.waitForTimeout(400); await p.focus('#monthlyReportMonthSel'); }, '#monthlyReportMonthSel'],
    ['ZTO list, from date', async () => { await R.ztoListSyncModal(p); await p.waitForTimeout(400); await p.evaluate((t) => { const e = document.getElementById('ztoListSyncFrom'); e.value = t; e.focus(); }, today); }, '#ztoListSyncFrom'],
    ['Excel import, how to add', async () => { await R.sheetImportModal(p); await p.waitForTimeout(400); await p.evaluate(() => { const e = document.getElementById('siModeSel'); if (e) e.focus(); }); }, '#siModeSel']
]) for (const suffix of ['Enter', 'Tab']) { await cleanUp(p); await go(); await p.waitForTimeout(300); const a = await state(sel); await shoot(cdp, '2026SPX031013' + (suffix === 'Tab' ? '77' : '36'), { gap: 4, suffix }); await p.waitForTimeout(400); console.log(name + ' + ' + suffix + '\n   before ' + JSON.stringify(a) + '\n   after  ' + JSON.stringify(await state(sel)) + '\n   said   ' + JSON.stringify((await toasts(p)).slice(-2))); }
await s.ctx.close(); await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 3000))]); process.exit(0);
