// Temporary QA lab: a real tap (or mouse click) lands while the hardware scanner is still sending. The number must stay whole, in the place where the scan began. Never merged.
import { closeAll, open, press } from './kit.mjs';
import { RECIPES, cleanUp } from './recipes.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DEV = (process.env.LAB_DEV || 'atab').split(','); const only = process.env.LAB_ONLY ? process.env.LAB_ONLY.split(',') : null;
const CUTS = (process.env.LAB_AT || '1,2,3,5,8,13,14').split(',').map(Number); const SUFFIXES = (process.env.LAB_SUFFIX || 'Enter,Tab').split(',');
const CODE = '77100000308751'; const LIST = 'ZT000011112222\nKH000099998888\n';
let bad = 0, tried = 0, slow = 0;
for (const dev of DEV) {
    const s = await open(dev, { rows: 12 }); const p = s.page; p.setDefaultTimeout(8000);
    const touch = await p.evaluate(() => navigator.maxTouchPoints > 0);
    await p.evaluate(() => { window.__said = []; window.__took = []; window.__at = []; new MutationObserver((l) => { for (const m of l) for (const e of m.addedNodes) if (e.nodeType === 1 && e.parentElement && e.parentElement.classList.contains('toast-container')) window.__said.push(e.textContent); }).observe(document.body, { childList: true, subtree: true });
        window.addEventListener('keydown', (e) => window.__at.push(['k', Math.round(e.timeStamp)]), true); window.addEventListener('click', (e) => window.__at.push(['c', Math.round(e.timeStamp)]), true); });
    const hit = async (x, y) => { if (touch) await p.touchscreen.tap(x, y); else await p.mouse.click(x, y); };
    const middle = async (sel, text) => p.evaluate(([q, t]) => { const e = [...document.querySelectorAll(q)].find((n) => n.getClientRects().length && (!t || (n.textContent || '').includes(t))); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, [sel, text || '']);
    const clean = async (page) => { await cleanUp(p); await p.evaluate((x) => { window.stopBatchScan?.(); window.uiState.drawerOpen = false; window.uiState.notifyDrawerOpen = false; window.switchAppPage(x); window.setFieldValue('hwScannerInput', ''); window.setFieldValue('entryListSearchInput', ''); window.resetScanQueue?.(); document.activeElement && document.activeElement.blur(); }, page); await sleep(250); };
    const phone = async () => { await clean('entry'); await p.evaluate(() => window.triggerScanAction('KH55512399')); await sleep(400); await p.locator('#modalCodInput').focus(); };
    const batch = async () => { await clean('entry'); await RECIPES.find((r) => r[0].startsWith('batchScanModal'))[1](p); await sleep(900); await p.evaluate((l) => { window.setFieldValue('batchBarcodeInput', l); const f = document.getElementById('batchBarcodeInput'); f.focus(); f.setSelectionRange(l.length, l.length); f.dispatchEvent(new Event('input', { bubbles: true })); }, LIST); };
    const line = async (n, x) => p.evaluate(([k, w]) => { const e = document.getElementById('batchBarcodeInput'); const r = e.getBoundingClientRect(); const c = getComputedStyle(e); const lh = parseFloat(c.lineHeight) || parseFloat(c.fontSize) * 1.2; return [r.x + 14 + (r.width - 40) * w, r.y + parseFloat(c.paddingTop) + lh * (k + 0.5) - e.scrollTop]; }, [n, x]);
    const state = () => p.evaluate(() => ({ code: getComputedStyle(document.getElementById('phoneModal')).display === 'none' ? '' : document.getElementById('modalBarcodeText').textContent.trim(), pending: window.scanState.pendingBarcode || '', cod: document.getElementById('modalCodInput').value, box: document.getElementById('hwScannerInput').value, search: document.getElementById('entryListSearchInput').value, batch: document.getElementById('batchBarcodeInput').value, count: document.getElementById('batchScanCount').textContent, open: [...window.uiState.modalStack], said: window.__said.slice() }));
    const whole = (z) => z.code.includes(CODE) || z.pending === CODE;
    const PLACES = {
        'scan page · tap on the page': [() => clean('entry'), () => middle('#hardwareScannerLabel'), (z) => whole(z) && !z.box],
        'scan page · tap on «បញ្ជូន»': [() => clean('entry'), () => middle('.btn-submit-barcode'), (z) => whole(z) && !z.box],
        'scan page · tap on the search box': [() => clean('entry'), () => middle('#entryListSearchInput'), (z) => whole(z) && !z.box && !z.search],
        'search box · tap on the page': [async () => { await clean('entry'); await p.locator('#entryListSearchInput').focus(); }, () => middle('#hardwareScannerLabel'), (z) => !whole(z) && !z.box && z.search === CODE],
        'phone window (COD) · tap on the title': [phone, () => middle('#phoneModal h3'), (z) => z.said.some((t) => t.includes('(' + CODE + ')')) && z.cod === '' && z.open.includes('phoneModal')],
        'phone window (COD) · tap on the phone box': [phone, () => middle('#modalPhoneInput'), (z) => z.said.some((t) => t.includes('(' + CODE + ')')) && z.cod === '' && z.open.includes('phoneModal')],
        '☰ open · tap beside it': [async () => { await clean('entry'); await press(s, '#navMenuBtn'); await sleep(450); }, async () => { const v = p.viewportSize(); return [v.width - 12, v.height / 2]; }, (z) => whole(z) && !z.box],
        'batch · tap in line 1': [batch, () => line(0, 0.1), (z) => z.batch === LIST + CODE + '\n' && z.count.startsWith('3 ')],
        'batch · tap in line 2': [batch, () => line(1, 0.05), (z) => z.batch === LIST + CODE + '\n' && z.count.startsWith('3 ')],
        'batch · tap on «▶️ ចាប់ផ្តើម»': [batch, () => middle('#batchScanModal button', 'ចាប់ផ្តើម'), (z) => (z.batch === LIST + CODE + '\n' && z.open.includes('batchScanModal')) || (!z.batch && z.said.concat(z.code, z.pending).join().includes('ZT000011112222'))],
    };
    for (const [place, [go, where, ok]] of Object.entries(PLACES)) {
        if (only && !only.some((x) => place.includes(x))) continue; const out = [];
        for (const suffix of SUFFIXES) for (const cut of CUTS) {
            await go(); const at = await where(); if (!at) { console.log('  no target', place); break; }
            await p.evaluate(() => { window.__said.length = 0; window.__at.length = 0; });
            for (let i = 0; i < CODE.length; i++) { await p.keyboard.press('Digit' + CODE[i]); if (i + 1 === cut) await hit(...at); else await sleep(4); }
            await p.keyboard.press(suffix); await sleep(350); const z = await state(); const ev = await p.evaluate(() => window.__at.slice()); tried++;
            const keys = ev.filter((e) => e[0] === 'k').map((e) => e[1]); const gap = Math.max(...keys.slice(1).map((t, i) => t - keys[i])); const tap = ev.find((e) => e[0] === 'c');
            const good = ok(z); if (good) out.push('W'); else if (gap > 60 && z.said.some((t) => t.includes('ស្កេនម្ដងទៀត'))) { out.push('t' + gap); slow++; } else { out.push('BAD'); bad++; console.log('  BAD', dev, place, suffix, 'cut', cut, 'gap', gap, 'tap after key', tap ? tap[1] - keys[cut - 1] : 'none', JSON.stringify(z).slice(0, 420)); }
        }
        console.log(dev.padEnd(10), place.padEnd(44), out.join(','));
    }
    if ((!only || only.includes('select')) && DEV.length) for (const pause of [400, 2600]) for (const n of [0, 1]) {
        await batch(); await sleep(pause); const at = await line(n, 0.05); if (touch) { const f = await p.evaluate((k) => { const e = document.getElementById('batchBarcodeInput'); e.setSelectionRange(k * 15, k * 15 + 14); return 1; }, n); if (!f) break; } else await p.mouse.dblclick(...at);
        await sleep(300); const sel = await p.evaluate(() => { const e = document.getElementById('batchBarcodeInput'); return e.value.slice(e.selectionStart, e.selectionEnd); });
        for (const c of CODE) { await p.keyboard.press('Digit' + c); await sleep(4); } await p.keyboard.press('Enter'); await sleep(200); const z = await state(); tried++;
        if (z.batch !== LIST + CODE + '\n' || !z.count.startsWith('3 ')) { bad++; console.log('  BAD', dev, 'selected', sel, JSON.stringify(z.batch), z.count); } else console.log(dev.padEnd(10), 'batch · selected ' + sel + ' then scan', 'W');
    }
    console.log(dev, 'errors', s.errors ? s.errors.length : 0);
}
console.log(`TOTAL midtap tried=${tried} told=${slow} FAIL=${bad}`);
await closeAll(); process.exit(bad ? 1 : 0);
