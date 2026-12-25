// Temporary QA lab: a computer whose keyboard is set to Khmer: scans and typing in every search box. Fake data only, never merged.
import { DEV, closeAll, open, press } from './kit.mjs';
import { cleanUp, heavySeed } from './recipes.mjs';
const ALL = (process.env.LAB_DEVICES || 'pc-chrome').split(/[;,]/); let pass = 0, fail = 0;
const KH = { 0: '០', 1: '១', 2: '២', 3: '៣', 4: '៤', 5: '៥', 6: '៦', 7: '៧', 8: '៨', 9: '៩' };
const low = { q: 'ឆ', w: 'ឹ', e: 'េ', r: 'រ', t: 'ត', y: 'យ', u: 'ុ', i: 'ិ', o: 'ោ', p: 'ផ', a: 'ា', s: 'ស', d: 'ដ', f: 'ថ', g: 'ង', h: 'ហ', j: '្', k: 'ក', l: 'ល', z: 'ឋ', x: 'ខ', c: 'ច', v: 'វ', b: 'ប', n: 'ន', m: 'ម' };
const up = { Q: 'ឈ', W: 'ឺ', E: 'ែ', R: 'ឬ', T: 'ទ', Y: 'ួ', U: 'ូ', I: 'ី', O: 'ៅ', P: 'ភ', A: 'ាំ', S: 'ៃ', D: 'ឌ', F: 'ធ', G: 'អ', H: 'ះ', J: 'ញ', K: 'គ', L: 'ឡ', Z: 'ឍ', X: 'ឃ', C: 'ជ', V: 'េះ', B: 'ព', N: 'ណ', M: 'ំ' };
for (const d of ALL) {
    const ok = (cond, name, extra = '') => { if (cond) pass++; else fail++; console.log((cond ? 'PASS ' : 'FAIL ') + d + ' | ' + name + (cond ? '' : ' :: ' + JSON.stringify(extra).slice(0, 420))); };
    try {
        const seed = heavySeed(); const H = seed.zoew_scan_history_cod_dod; const today = Object.values(H)[0].scanDate; const now = Date.now();
        const row = (id, phone, code) => { H[id] = { ...Object.values(H)[0], id, phone, cod: 1, dod: 0, price: 1, count: 1, scanDate: today, createdAt: now - 1000, barcodes: [{ code, cod: 1, dod: 0, locker: 'B7', isClosed: false, isDeducted: false, isFromDeletion: false, createdAt: now - 1000 }] }; };
        row('KH1', '0961112233', '77161234567890'); row('KH2', '0964445566', 'SPXKH0277100555');
        const T = seed.zoew_recently_deleted_cod_dod; T.tk1 = { ...H.KH1, id: 'tk1', deletedAt: now - 5000, trashReason: 'delete', isFromDeletion: true, barcodes: [{ ...H.KH1.barcodes[0], code: '77169999888877' }] }; T.tk2 = { ...H.KH2, id: 'tk2', deletedAt: now - 5000, trashReason: 'delete', isFromDeletion: true, barcodes: [{ ...H.KH2.barcodes[0], code: 'JTKH99998888' }] };
        const s = await open(d, { seed }); const p = s.page; p.setDefaultTimeout(7000); const c = DEV[d].b === 'chromium' ? await s.ctx.newCDPSession(p) : null;
        const key = async (ch, kh, gap) => { const digit = /[0-9]/.test(ch); const code = digit ? 'Digit' + ch : 'Key' + ch.toUpperCase(); const shift = /[A-Z]/.test(ch); const k = kh ? (digit ? KH[ch] : (shift ? up[ch] : low[ch])) : ch; const vk = ch.toUpperCase().charCodeAt(0);
            // Safari and Firefox: no way to send a Khmer key with its place on the keyboard, so the page gets the same events and the engine's own text insertion
            if (!c) { await p.evaluate(({ k, code, shift }) => { const at = document.activeElement; const up = (type) => at.dispatchEvent(new KeyboardEvent(type, { key: k, code, shiftKey: shift, bubbles: true, cancelable: true, composed: true })); if (up('keydown')) document.execCommand('insertText', false, k); up('keyup'); }, { k, code, shift }); if (gap) await p.waitForTimeout(gap); return; }
             if (shift) await c.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16, modifiers: 8 }); await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, text: k, windowsVirtualKeyCode: vk, modifiers: shift ? 8 : 0 }); await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers: shift ? 8 : 0 }); if (shift) await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 }); if (gap) await p.waitForTimeout(gap); };
        const enter = () => p.keyboard.press('Enter'); const scan = async (code, kh = true) => { for (const x of code) await key(x, kh, 4); await enter(); await p.waitForTimeout(500); }; const type = async (text, kh = true) => { for (const x of text) await key(x, kh, 130); await p.waitForTimeout(500); };
        const boxes = [
            ['entry list', async () => { await cleanUp(p); await p.evaluate(() => window.switchAppPage('entry')); await p.waitForTimeout(300); await p.evaluate(() => { window.uiState.entryPanelCollapsed = true; }); await p.waitForTimeout(400); }, '#entryListSearchInput', '#entryListTableBody', '77161234567890', 'SPXKH0277100555', '0961112233', '0964445566'],
            ['trash', async () => { await cleanUp(p); await p.evaluate(() => window.openRecentlyDeletedModal ? window.openRecentlyDeletedModal() : window.openModalHelper('recentlyDeletedModal')); await p.waitForTimeout(500); }, '#deletedSearchInput', '#deletedTableBody', '77169999888877', 'JTKH99998888', '0961112233', '0964445566']
        ];
        for (const [name, go, box, list, digits, letters, phone1, phone2] of boxes) {
            const text = () => p.evaluate((l) => (document.querySelector(l)?.innerText || '').replace(/\s+/g, ' ').slice(0, 300), list); const value = () => p.evaluate((b) => document.querySelector(b).value, box);
            const has = (t, phone) => t.replace(/[ -]/g, '').includes(phone);
            for (const [how, run, want] of [['scan, digits', () => scan(digits), [digits, phone1]], ['scan, letters', () => scan(letters), [letters, phone2]], ['English keyboard, letters', () => scan(letters, false), [letters, phone2]], ['a person types the last digits', () => type(digits.slice(-6)), [null, phone1]]]) {
                await go(); await p.evaluate((b) => { const e = document.querySelector(b); e.focus(); }, box); await p.evaluate((b) => document.querySelector(b).select(), box); await p.keyboard.press('Delete'); await p.waitForTimeout(250); await run(); const t = await text(); const v = await value();
                ok(has(t, want[1]), name + ' | ' + how + ': the parcel is found', [v, t.slice(0, 160)]); if (want[0]) ok(v === want[0], name + ' | ' + how + ': the box shows the code of the label', v);
            }
            await p.evaluate((b) => document.querySelector(b).select(), box); await p.keyboard.press('Delete'); await type('sakha'); ok(/ស/.test(await value()), name + ' | a person typing Khmer letters keeps them', await value());
        }
        await s.ctx.close();
    } catch (e) { fail++; console.log('FAIL ' + d + ' threw :: ' + String(e && e.message).split('\n').slice(0, 4).join(' | ')); }
}
console.log(`TOTAL khfind pass=${pass} fail=${fail}`); await closeAll(); process.exit(fail ? 1 : 0);
