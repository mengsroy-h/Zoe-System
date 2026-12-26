// Temporary QA lab: the batch list without focus, Khmer keyboard layout, two scans one right after the other, suffix Tab or Enter. Never merged.
import { closeAll, open } from './kit.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let bad = 0;
for (const dev of (process.env.LAB_DEV || 'android,pc-chrome').split(',')) {
    const s = await open(dev, { rows: 3 }); const p = s.page; const cdp = await s.ctx.newCDPSession(p);
    for (const khmer of [true, false]) for (const suffix of ['Tab', 'Enter']) for (const focus of [false, true]) for (const second of ['7710', '88200000419862']) {
        await p.evaluate(() => { [...window.uiState.modalStack].forEach((id) => window.closeModal(id)); window.switchAppPage('entry'); window.openBatchScanModal(); }); await p.fill('#batchBarcodeInput', ''); await sleep(450);
        await p.evaluate((keep) => { if (!keep) document.activeElement.blur(); }, focus);
        const from = await p.evaluate(() => [document.activeElement.id || document.activeElement.tagName, document.getElementById('batchBarcodeInput').value]);
        const steps = [];
        for (const code of ['77100000308751', second]) { for (const c of code) { const key = khmer ? String.fromCharCode(0x17E0 + Number(c)) : c; const e = { key, code: 'Digit' + c, windowsVirtualKeyCode: 48 + Number(c) };
            await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', text: key, unmodifiedText: key, ...e }); await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...e }); }
            steps.push(await p.evaluate(() => document.getElementById('batchBarcodeInput').value)); await p.keyboard.press(suffix); steps.push(await p.evaluate(() => document.getElementById('batchBarcodeInput').value)); }
        await sleep(200); const value = await p.evaluate(() => document.getElementById('batchBarcodeInput').value); const good = value === '77100000308751\n' + second + '\n'; if (!good) bad++;
        console.log(good ? 'ok   ' : 'FAIL ', dev, khmer ? 'khmer' : 'latin', suffix, 'focus ' + focus, second, JSON.stringify(from), good ? '' : JSON.stringify(steps));
    }
}
console.log('TOTAL khbatch FAIL=' + bad); await closeAll(); process.exit(bad ? 1 : 0);
