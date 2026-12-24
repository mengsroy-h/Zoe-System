// បញ្ជី «📋 បញ្ចូលច្រើន» ៖ ចុច (ម្រាមដៃ/mouse ពិត) ត្រង់កន្លែងណាមួយក្នុងអត្ថបទ រួចស្កេន ➜ លេខចាស់ និងលេខថ្មីនៅបន្ទាត់រៀងខ្លួន
import { closeAll, open } from './kit.mjs';
import { RECIPES } from './recipes.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DEV = (process.env.LAB_DEV || 'atab').split(',');
let bad = 0; let tried = 0;
for (const dev of DEV) {
    const s = await open(dev, { rows: 3 }); const p = s.page;
    const touch = await p.evaluate(() => navigator.maxTouchPoints > 0);
    await p.evaluate(() => { window.__said = []; new MutationObserver((l) => { for (const m of l) for (const e of m.addedNodes) if (e.nodeType === 1 && e.parentElement && e.parentElement.classList.contains('toast-container')) window.__said.push(e.textContent.trim().slice(0, 90)); }).observe(document, { childList: true, subtree: true }); });
    const scan = async (code, gap = 6) => { for (const c of code) { await p.keyboard.press(/[A-Z]/.test(c) ? 'Shift+Key' + c : c); if (gap) await sleep(gap); } await p.keyboard.press('Enter'); };
    for (const next of ['88200000419862', 'SPXKH071234567']) for (const line of [0, 1, 2]) for (const x of [0.02, 0.12, 0.8]) for (const pause of [500, 2600]) {
        tried++;
        await p.evaluate(() => { window.closeAllModals?.(); for (const id of [...window.uiState.modalStack]) window.closeModal(id); window.switchAppPage('entry'); window.__said.length = 0; });
        await sleep(150);
        await RECIPES.find((r) => r[0].startsWith('batchScanModal'))[1](p); await sleep(400);
        await p.evaluate(() => { window.setFieldValue('batchBarcodeInput', ''); document.getElementById('batchBarcodeInput').focus(); });
        const first = ['ZT000011112222', '77100000308751', 'KH000099998888'];
        for (const c of first) await scan(c);
        const box = await p.evaluate(() => { const e = document.getElementById('batchBarcodeInput'); const r = e.getBoundingClientRect(); const c = getComputedStyle(e); return { x: r.x, y: r.y, w: r.width, pad: parseFloat(c.paddingTop) + parseFloat(c.borderTopWidth), lh: parseFloat(c.lineHeight) || parseFloat(c.fontSize) * 1.2, st: e.scrollTop }; });
        await sleep(pause);
        const at = [box.x + 12 + (box.w - 40) * x, box.y + box.pad + box.lh * (line + 0.5) - box.st];
        if (touch) await p.touchscreen.tap(...at); else await p.mouse.click(...at);
        await sleep(200);
        const caret = await p.evaluate(() => document.getElementById('batchBarcodeInput').selectionStart);
        await scan(next);
        await sleep(60);
        const [value, count, said] = await p.evaluate(() => [document.getElementById('batchBarcodeInput').value, document.getElementById('batchScanCount').textContent, window.__said.slice()]);
        const want = [...first, next].join('\n') + '\n';
        if (value !== want || !count.startsWith('4 ')) { bad++; console.log('  BAD', dev, next, 'line', line, 'x', x, 'pause', pause, 'caret', caret, JSON.stringify(value), count, JSON.stringify(said)); } else if (process.env.LAB_VERBOSE) console.log('  ok', dev, next, line, x, pause, caret, count);
    }
    console.log(dev, 'errors', s.errors ? s.errors.length : 0);
}
console.log(`TOTAL batchbox tried=${tried} FAIL=${bad}`);
await closeAll(); process.exit(bad ? 1 : 0);
