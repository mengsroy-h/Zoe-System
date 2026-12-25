// Temporary QA lab: the questions «replace the broken device key» and «adjust an old month» in the real app. Fake data only, never merged.
import { DEV, bigSeed, closeAll, modals, open, press, sheet, shot, toasts } from './kit.mjs';
import { cleanUp } from './recipes.mjs';
import { shoot } from './shoot.mjs';
const ALL = (process.env.LAB_DEVICES || 'pc-chrome;android-sm;android-land;atab').split(/[;,]/); let pass = 0, fail = 0; const pics = [];
const fits = (p) => p.evaluate(() => { const box = document.querySelector('#askModal .modal-content').getBoundingClientRect(); const bad = []; if (box.left < 0 || box.right > innerWidth + 0.5 || box.top < -0.5 || box.bottom > innerHeight + 0.5) bad.push('outside ' + [box.left, box.top, box.right, box.bottom].map(Math.round));
    for (const id of ['askYesBtn', 'askCancelBtn']) { const e = document.getElementById(id); const r = e.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (!top || !e.contains(top)) bad.push(id + ' covered by ' + (top && (top.id || top.className))); if (r.height < 44) bad.push(id + ' small ' + Math.round(r.height)); if (e.scrollWidth > e.offsetWidth) bad.push(id + ' cut'); } return bad; });
for (const d of ALL) {
    const ok = (cond, name, extra = '') => { if (cond) pass++; else fail++; console.log((cond ? 'PASS ' : 'FAIL ') + d + ' | ' + name + (cond ? '' : ' :: ' + JSON.stringify(extra).slice(0, 700))); };
    try {
        const seed = bigSeed(8); const day = '2020-01-15';
        seed.zoew_daily_revenue_cod_dod = Object.assign({}, seed.zoew_daily_revenue_cod_dod, { [day]: { codDollar: 10, dodDollar: 2, totalCount: 2 } });
        seed.zoew_monthly_revenue_cod_dod = Object.assign({}, seed.zoew_monthly_revenue_cod_dod, { '2020-08': { codDollar: 1, dodDollar: 0, totalCount: 1 }, '2020-09': { codDollar: 1, dodDollar: 0, totalCount: 1 }, '2020-10': { codDollar: 1, dodDollar: 0, totalCount: 1 } });
        const s = await open(d, { seed, storage: { zoew_lookup_api_config: JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/TEST/exec?code={barcode}' }) } }); const p = s.page; p.setDefaultTimeout(7000); await cleanUp(p);
        // both windows sit behind the PIN
        const pin = async () => { await p.waitForTimeout(600); const m = await modals(p); if (m.includes('pinSetupModal')) { await p.fill('#newSecurityPinInput', '482951'); await p.fill('#confirmSecurityPinInput', '482951'); await press(s, '#pinSetupSaveBtn'); } else if (m.includes('pinModal')) { await p.fill('#securityPinInput', '482951'); await press(s, '#pinConfirmBtn'); } await p.waitForTimeout(2200); };
        const cdp = DEV[d].b === 'chromium' ? await s.ctx.newCDPSession(p) : p; const asked = async () => (await modals(p)).includes('askModal'); const scans = async () => { for (const suffix of ['Enter', 'Tab']) { await shoot(cdp, 'SPXKH0355880' + (suffix === 'Tab' ? 11 : 22), { gap: 3, suffix }); await p.waitForTimeout(500); } };
        // the key repair: the question stands above the key window
        await p.evaluate(() => { window.__repaired = 0; window.ZoeLicense.inspectSeatIdentity = async () => ({ valid: true, repairToken: {}, keyId: 'KEY-LAB-0001' }); window.ZoeLicense.repairSeatIdentity = async () => { window.__repaired++; return { valid: true }; }; window.openSeatEnrollment(); }); await pin();
        ok((await modals(p)).includes('activationModal'), 'key window open', await modals(p)); await p.fill('#activationKeyInput', 'ZOEKEY-LAB-1'); await press(s, '#seatIdentityRepairBtn'); await p.waitForTimeout(900);
        ok(await asked(), 'key repair asks inside the app', [await modals(p), s.dialogs]); let bad = await fits(p); ok(!bad.length, 'key repair: on screen, on top, finger size', bad); pics.push([d + ' key repair', await shot(p)]);
        await scans(); ok(await p.evaluate(() => window.__repaired) === 0, 'key repair: a scan replaces nothing', await toasts(p)); if (await asked()) { await p.waitForTimeout(900); await press(s, '#askCancelBtn'); await p.waitForTimeout(500); }
        ok((await modals(p)).includes('activationModal') && await p.evaluate(() => window.__repaired) === 0, 'key repair: back leaves the key window open', await modals(p));
        ok(await p.evaluate(() => document.getElementById('activationKeyInput').value) === 'ZOEKEY-LAB-1', 'the typed key stays', '');
        await p.waitForTimeout(400); await press(s, '#seatIdentityRepairBtn'); await p.waitForTimeout(900); await press(s, '#askYesBtn'); await p.waitForTimeout(900); ok(await p.evaluate(() => window.__repaired) === 1, 'key repair: yes replaces once', [await modals(p), await toasts(p)]);
        ok((await modals(p)).includes('activationModal'), 'the key window stays open with the answer', await modals(p)); pics.push([d + ' key repaired', await shot(p)]); await p.evaluate(() => window.closeSeatEnrollment()); await p.waitForTimeout(500);
        // an old month
        const daily = () => p.evaluate((k) => (window.__fakeDump().zoew_daily_revenue_cod_dod || {})[k], day); const first = await daily();
        await p.evaluate(() => window.openManualAdjustModal()); await pin(); await p.fill('#manualDateInput', day); await p.fill('#manualCodChangeInput', '5'); await p.fill('#manualDodChangeInput', '0'); await p.fill('#manualCountChangeInput', '1'); await press(s, '#manualAdjustSubmitBtn'); await p.waitForTimeout(900);
        ok(await asked(), 'old month asks inside the app', [await modals(p), s.dialogs, await toasts(p)]); if (await asked()) { bad = await fits(p); ok(!bad.length, 'old month: on screen, on top, finger size', bad); } pics.push([d + ' old month', await shot(p)]);
        await scans(); ok(JSON.stringify(await daily()) === JSON.stringify(first), 'old month: a scan writes nothing', await daily()); if (await asked()) { await p.waitForTimeout(900); await press(s, '#askCancelBtn'); await p.waitForTimeout(500); }
        ok((await modals(p)).includes('manualAdjustModal') && await p.evaluate(() => document.getElementById('manualCodChangeInput').value) === '5', 'old month: back keeps what was typed', await modals(p));
        await p.waitForTimeout(400); await press(s, '#manualAdjustSubmitBtn'); await p.waitForTimeout(900); await press(s, '#askYesBtn'); await p.waitForTimeout(1800); const last = await daily();
        ok(last && last.codDollar === 15 && last.totalCount === 3 && last.dodDollar === 2, 'old month: yes adds once', [first, last, await toasts(p)]); ok(!s.dialogs.length, 'no browser box at all', s.dialogs); ok(!s.errors.filter((e) => !/ResizeObserver/.test(e)).length, 'no page error', s.errors); await s.ctx.close();
    } catch (e) { fail++; console.log('FAIL ' + d + ' threw :: ' + String(e && e.message).split('\n').slice(0, 4).join(' | ')); }
}
if (process.env.LAB_OUT) { const fs = await import('node:fs'); pics.forEach(([n, b]) => fs.writeFileSync(process.env.LAB_OUT + '/' + n.replace(/\W+/g, '-') + '.jpg', b)); } else if (process.env.LAB_SHEET !== '0') await sheet('asktwo', pics, 5, 300);
console.log(`TOTAL asktwo pass=${pass} fail=${fail}`); await closeAll(); process.exit(fail ? 1 : 0);
