// Temporary QA lab: what the screen says before the first data has arrived. Holds back every listener of the database, then lets them answer one by one. Fake data only, never merged.
import { closeAll, open } from './kit.mjs';
import { heavySeed } from './recipes.mjs';
let pass = 0, fail = 0; const SHOT = process.env.LAB_SHOT;
const HOLD = `(() => { let sdk; window.__held = []; window.__letGo = (re) => { const go = window.__held.filter((h) => re.test(h.path)); window.__held = window.__held.filter((h) => !re.test(h.path)); go.forEach((h) => h.run()); return go.map((h) => h.path); };
  Object.defineProperty(window, 'firebaseSDK', { configurable: true, get: () => sdk, set: (v) => { const real = v.onValue; v.onValue = (r, cb, err) => { if (/^\\.info/.test(r.path) || window.__free) return real(r, cb, err); let open = false; const back = []; window.__held.push({ path: r.path || r.key || 'query', run: () => { open = true; back.splice(0).forEach((f) => f()); } }); return real(r, (s) => { if (open) cb(s); else back.push(() => cb(s)); }, err); }; sdk = v; } }); })();`;
const read = (p) => p.evaluate(() => { const t = (id) => (document.getElementById(id)?.innerText || '').replace(/\s+/g, ' ').trim(); return { left: t('grandTotalCount'), today: t('todayTotalCount'), closed: t('todayClosedCount'), packs: t('todayPackagesPickedUpCount'), cod: t('summaryCodDollar'), dod: t('summaryDodDollar'), total: t('summaryTotalDollar'), riel: t('summaryTotalRiel'), list: t('historyTableBody').slice(0, 60), listCount: [...document.querySelectorAll('#pageData .card-title')].map((e) => e.innerText.replace(/\s+/g, ' ')).join(' | '), entry: [...document.querySelectorAll('#pageEntry .card-title')].map((e) => e.innerText.replace(/\s+/g, ' ')).join(' | '), entryList: t('entryTableBody').slice(0, 60) }; });
for (const d of (process.env.LAB_DEVICES || 'android').split(',')) {
    const ok = (c, n, extra = '') => { if (c) pass++; else fail++; console.log((c ? 'PASS ' : 'FAIL ') + d + ' | ' + n + (c ? '' : ' :: ' + JSON.stringify(extra).slice(0, 700))); };
    try {
        const s = await open(d, { seed: heavySeed(), init: HOLD }); const p = s.page; p.setDefaultTimeout(7000); await p.evaluate(() => window.switchAppPage('data')); await p.waitForTimeout(600);
        const a = await read(p); console.log('  before any data ' + JSON.stringify(a)); if (SHOT) await p.screenshot({ path: SHOT + '-' + d + '-before.png' });
        const zero = (v) => /^\$?0(\.00)?( ៛)?$/.test(v); ok(!['left', 'today', 'closed', 'packs', 'cod', 'dod', 'total', 'riel'].some((k) => zero(a[k])), 'before any data no number claims zero', a);
        console.log('  held ' + JSON.stringify(await p.evaluate(() => window.__held.map((h) => h.path))));
        const go = await p.evaluate(() => window.__letGo(/revenue|daily|pickup|collected/i)); await p.waitForTimeout(700); const b = await read(p); console.log('  let go ' + JSON.stringify(go) + ' ' + JSON.stringify(b)); if (SHOT) await p.screenshot({ path: SHOT + '-' + d + '-daily.png' });
        ok(!['left', 'cod', 'dod', 'total', 'riel'].some((k) => zero(b[k])), 'daily numbers here, list not: the money of the list does not claim zero', b);
        await p.evaluate(() => { window.__free = true; return window.__letGo(/./); }); await p.waitForTimeout(1200); const c = await read(p); console.log('  all ' + JSON.stringify(c)); ok(/^\d/.test(c.left) && Number(c.left) > 0 && /^\$\d/.test(c.cod) && !/—/.test(JSON.stringify([c.left, c.today, c.closed, c.packs, c.cod, c.total])), 'with the data every number is there', c); await s.ctx.close();
        const e = await open(d, { seed: {} }); await e.page.evaluate(() => window.switchAppPage('data')); await e.page.waitForTimeout(500); const z = await read(e.page); console.log('  empty shop ' + JSON.stringify(z)); ok(z.left === '0' && z.today === '0' && z.closed === '0' && z.cod === '$0.00' && z.total === '$0.00', 'an empty shop shows zero', z); await e.ctx.close();
    } catch (e) { fail++; console.log('FAIL ' + d + ' threw :: ' + String(e && e.message).split('\n').slice(0, 4).join(' | ')); }
}
console.log(`TOTAL firstdata pass=${pass} fail=${fail}`); await closeAll(); process.exit(fail ? 1 : 0);
