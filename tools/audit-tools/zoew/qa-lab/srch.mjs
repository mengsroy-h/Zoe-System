// ប្រអប់ស្វែងរក Barcode ៣ ៖ ស្កេនជាប់គ្នា ➜ លេខថ្មីជំនួសលេខមុន · focus នៅដដែល · គ្មានកញ្ចប់ចុះបញ្ជី
import { closeAll, open } from './kit.mjs';
import { cleanUp } from './recipes.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; let tried = 0;
for (const dev of (process.env.LAB_DEV || 'atab,pc-chrome').split(',')) for (const suffix of ['Enter', 'Tab']) {
    const s = await open(dev, { rows: 6 }); const p = s.page;
    const scan = async (code) => { for (const c of code) await p.keyboard.press(/[A-Z]/.test(c) ? 'Shift+Key' + c : c); await p.keyboard.press(suffix); };
    for (const [name, sel, go] of [
        ['entry list', '#entryListSearchInput', () => p.evaluate(() => window.switchAppPage('entry'))],
        ['bin', '#deletedSearchInput', () => p.evaluate(() => { window.switchAppPage('data'); window.openModalHelper('recentlyDeletedModal'); })],
        ['customer table', '#customerDataTableSearchInput', () => p.evaluate(() => { window.switchAppPage('data'); window.openModalHelper('customerDataTableModal'); })]
    ]) {
        await cleanUp(p); await go(); await sleep(500);
        const before = await p.evaluate(() => window.dataState.scanHistory.length);
        await p.evaluate((q) => { const e = document.querySelector(q); e.value = ''; e.focus(); }, sel);
        for (const [code, rest] of [['77100000308751', 400], ['SPXKH071234567', 1300], ['88200000419862', 2500], ['77100000308751', 100]]) {
            tried++;
            await scan(code); await sleep(60);
            const got = await p.evaluate((q) => { const e = document.querySelector(q); return [e.value, document.activeElement === e, window.uiState.modalStack.slice(), window.dataState.scanHistory.length]; }, sel);
            if (got[0] !== code || !got[1] || got[3] !== before) { bad++; console.log('  BAD', dev, name, suffix, code, JSON.stringify(got)); }
            await sleep(rest);
        }
    }
    await s.ctx?.close?.();
}
console.log(`TOTAL srch tried=${tried} FAIL=${bad}`);
await closeAll(); process.exit(bad ? 1 : 0);
