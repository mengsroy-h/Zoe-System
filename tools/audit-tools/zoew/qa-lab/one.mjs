// Temporary QA lab: small one-off questions on one device. Never merged.
import { closeAll, open } from './kit.mjs';
import { RECIPES, heavySeed } from './recipes.mjs';
const s = await open('pc-chrome', { seed: heavySeed() }); const p = s.page; const R = Object.fromEntries(RECIPES);
const st = () => p.evaluate(() => { const e = document.activeElement; const r = e.getBoundingClientRect(); const box = e.closest('.modal-content'); return { focus: (e.id || e.className || e.tagName) + ' «' + (e.textContent || '').trim().slice(0, 20) + '»', top: Math.round(r.top), bottom: Math.round(r.bottom), screen: innerHeight, scroll: box ? [Math.round(box.scrollTop), box.scrollHeight, box.clientHeight] : null }; });
await R['healthCheckModal'](p); await p.waitForTimeout(1500);
for (const k of ['Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab']) { await p.keyboard.press(k); await p.waitForTimeout(80); console.log('health ' + k, JSON.stringify(await st())); }
await p.evaluate(() => window.closeModal('healthCheckModal')); await R['configQrScanModal'](p); await p.waitForTimeout(500);
for (const k of ['Tab', 'Tab']) { await p.keyboard.press(k); await p.waitForTimeout(80); console.log('qr ' + k, JSON.stringify(await st())); }
await p.evaluate(() => window.closeModal('configQrScanModal')); await R['recentlyDeletedModal'](p); await p.waitForTimeout(500);
await p.focus('#deletedSearchInput'); await p.waitForTimeout(200); console.log(JSON.stringify(await p.evaluate(() => { const out = []; for (let n = document.getElementById('deletedSearchInput'), i = 0; n && i < 4; n = n.parentElement, i++) { const c = getComputedStyle(n); out.push([n.id || n.className, c.outline, c.boxShadow, c.borderColor]); } return out; })));
await s.ctx.close(); await closeAll(); process.exit(0);
