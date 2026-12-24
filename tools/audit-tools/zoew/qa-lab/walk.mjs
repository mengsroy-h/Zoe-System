// Temporary QA lab: staff tap, type, scroll, scan, rotate and lose the line at random in one shop; the app must stay usable. Fake data only, never merged.
import { DEV, active, modals, scan, sheet, shot, toasts } from './kit.mjs';
import { call, device, drawer, pinIfAsked, PIN, PROXY_KEY, signIn, sleep, startWorld, stopWorld, tap, until, visible, world, zto } from './world.mjs';
const E = process.env.LAB_ENGINE || 'chromium'; const SEED = Number(process.env.LAB_SEED || 1); const T0 = Date.now(); const BUDGET = Number(process.env.LAB_WALK_MS || 285000);
const ALL = Object.keys(DEV).filter((n) => DEV[n].b === E);
let steps = 0, probes = 0, backs = 0; const bad = []; const pics = []; const seen = new Set(); const tapped = new Map();
const rng = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
await startWorld();
for (let i = 0; i < 40; i++) zto.add('7714' + String(10000000 + i * 37), { phone: '0' + (i % 3 ? '96' : '12') + String(1000000 + (i >> 1) * 111), cod: i % 4 ? 2.5 + i : 0, dod: i % 5 ? 0 : 0.75, from: i % 6 ? 'VN' : 'CN' });
let codeSeq = 0; const fresh = (known) => { const c = '7715' + String(20000000 + (++codeSeq) * 13); if (known) zto.add(c, { phone: '0' + (70000000 + codeSeq * 7), cod: codeSeq % 3, dod: 0 }); return c; };

async function prepare(s) {
    await drawer(s, 'API ស្វែងរកអតិថិជន'); await pinIfAsked(s); await until(() => visible(s, 'lookupApiConfigModal'), 8000);
    await s.page.fill('#ztoPalmUsernameInput', 'lab-operator'); await s.page.fill('#ztoPalmPasswordInput', 'lab-pass');
    if (!await s.page.locator('#ztoPalmProxyKeyInput').isVisible()) await s.page.locator('details.lkp-proxy-key summary').click();
    await s.page.fill('#ztoPalmProxyKeyInput', PROXY_KEY); await tap(s, '.lkp-login-form button[type=submit]'); await until(async () => /✅/.test(await s.page.locator('.lookup-status').first().textContent()), 15000); await call(s, 'closeModal', 'lookupApiConfigModal');
    await call(s, 'openZtoListSyncModal'); await pinIfAsked(s); await tap(s, '#ztoListSyncRunBtn'); await until(() => s.page.evaluate(() => { const v = window.ztoState.ztoListPreview; return !!v && v.empty === null; }), 60000); s.accept = true; await tap(s, '#ztoListSyncImportBtn');
    if (await until(() => visible(s, 'askModal'), 1500)) await tap(s, '#askYesBtn');
    const n = await until(async () => { const h = await world.root('zoew_scan_history_cod_dod'); const c = Object.values(h).flatMap((r) => Object.values(r.barcodes || {})).length; return c >= 40 ? c : false; }, 60000); console.log('shop ready with ' + n + ' parcels'); await call(s, 'closeZtoListSyncModal');
}
const android = (s) => E === 'chromium' && /Android|X11; Linux/.test(s.dev.ua || '') && !!s.dev.touch; const KEEP = /loginModal|activationModal|phoneModal|askModal|ztoPalmSign|pin|Lock/i;
// Chrome turns the phone's Back into a close request; the Escape key makes the same request when the page's own Escape handling does not see the key
const BACK = () => { window.__t = []; new MutationObserver(() => { document.querySelectorAll('.toast-container > *').forEach((e) => { const x = e.textContent.trim(); if (window.__t[window.__t.length - 1] !== x) window.__t.push(x); }); }).observe(document, { childList: true, subtree: true, characterData: true }); window.__labBack = false; window.__closeWatchers = 0; addEventListener('keydown', (e) => { if (window.__labBack) e.stopImmediatePropagation(); else (window.__keys = (window.__keys || []).slice(-40)).push(e.key); }, true);
    const W = window.CloseWatcher; if (W) window.CloseWatcher = class extends W { constructor(o) { super(o); window.__closeWatchers++; this.addEventListener('close', () => { window.__closeWatchers--; this.gone = true; }); } destroy() { if (!this.gone) { this.gone = true; window.__closeWatchers--; } super.destroy(); } }; };
async function back(s) { await s.page.evaluate(() => { window.__labBack = true; }); await s.page.keyboard.press('Escape'); await s.page.evaluate(() => { window.__labBack = false; }); }
const why = (p, c) => p.evaluate((x) => { const S = window.securityState || {}, F = window.firebaseState || {}, U = window.uiState || {}; const rows = ((window.scanQueueState || {}).rows || []).map((q) => [q.code, q.status || q.state]).slice(-4); return { open: U.isModalOpen, stack: U.modalStack, disp: Object.entries(U.modalDisplay || {}).filter((q) => q[1] && q[1] !== 'none'), drawer: [U.drawerOpen, U.notifyDrawerOpen], said: (window.__t || []).slice(-6), width: innerWidth, keys: (window.__keys || []).join('').slice(-60), rows, page: U.currentAppPage, mode: U.entryScanMode || (window.scanState || {}).entryScanMode, locked: S.appIsLocked, conn: F.isDatabaseConnected, init: F.isDatabaseInitialized, user: !!(F.auth && F.auth.currentUser), online: navigator.onLine, saved: Object.values((window.dataState || {}).scanHistory || {}).some((r) => Object.values(r.barcodes || {}).some((b) => b.code === x)), stored: Object.keys(localStorage).filter((k) => (localStorage.getItem(k) || '').includes(x)), text: document.body.innerText.includes(x) }; }, c).catch((e) => e.message.split('\n')[0]);
const state = (p) => p.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); const c = getComputedStyle(e); return r.width > 1 && r.height > 1 && c.visibility !== 'hidden' && c.display !== 'none' && Number(c.opacity) > 0.05; };
    const open = [...document.querySelectorAll('.modal')].filter((m) => getComputedStyle(m).display !== 'none');
    const off = open.map((m) => { const b = m.querySelector('.modal-content'); if (!b) return null; const r = b.getBoundingClientRect(); return r.left < -1.5 || r.right > innerWidth + 1.5 || r.top < -1.5 || r.bottom > innerHeight + 1.5 ? [m.id, Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom), innerWidth, innerHeight] : null; }).filter(Boolean);
    const a = document.activeElement; const hiddenFocus = a && a !== document.body && !vis(a) && a.id !== 'hwScannerInput' ? (a.id || a.tagName + '.' + a.className) : '';
    return { open: open.map((m) => m.id), off, wide: Math.round(document.documentElement.scrollWidth - innerWidth), hiddenFocus, drawer: [window.uiState.drawerOpen && 'sideDrawer', window.uiState.notifyDrawerOpen && 'notifyDrawer'].filter(Boolean), lock: [getComputedStyle(document.body).overflow, getComputedStyle(document.body).position, document.body.style.top], body: document.body.innerText.length };
});
const targets = (p) => p.evaluate(() => {
    const SKIP = /Activation|ចាកចេញ|Logout|Reset|លុបទិន្នន័យទាំងអស់|ផ្តាច់ ZTO|API ផ្សេង|Google Sheet|ផ្លាស់ប្តូរ Server|Config|config|ម៉ាស៊ីនមេ/;
    const top = [...document.querySelectorAll('.modal')].filter((m) => getComputedStyle(m).display !== 'none').pop(); const root = top || [...document.querySelectorAll('#sideDrawer, #notifyDrawer')].find((d) => { const r = d.getBoundingClientRect(); return getComputedStyle(d).visibility !== 'hidden' && r.right > 5 && r.left < innerWidth - 5; }) || document.body;
    const out = []; let i = 0; document.querySelectorAll('[data-walk]').forEach((e) => e.removeAttribute('data-walk'));
    for (const e of root.querySelectorAll('button, [role=button], select, input, textarea, summary, label[for], th, a[href]')) {
        const r = e.getBoundingClientRect(); if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > innerHeight || r.left > innerWidth || r.right < 0) continue; const c = getComputedStyle(e); if (c.visibility === 'hidden' || c.pointerEvents === 'none' || e.disabled || (e.type === 'file')) continue;
        const x = Math.min(innerWidth - 2, Math.max(1, r.left + r.width / 2)), y = Math.min(innerHeight - 2, Math.max(1, r.top + r.height / 2)); const h = document.elementFromPoint(x, y); if (!h || !(h === e || e.contains(h) || h.contains(e))) continue;
        const text = ((e.innerText || e.placeholder || e.id || e.getAttribute('aria-label') || '') + '').replace(/\s+/g, ' ').slice(0, 40); if (SKIP.test(text) || (e.tagName === 'A' && !(e.getAttribute('href') || '').startsWith('#'))) continue;
        e.setAttribute('data-walk', String(i)); out.push({ i: i++, tag: e.tagName, type: e.type || '', id: e.id, text });
    }
    return out;
});
async function unlock(s) {
    for (let k = 0; k < 4; k++) {
        if (await visible(s, 'loginModal')) { if (await s.page.evaluate(() => !!(window.firebaseState.auth && window.firebaseState.auth.currentUser))) return; await signIn(s).catch(() => {}); return; }
        if (await visible(s, 'pinModal') || await visible(s, 'pinSetupModal')) { await pinIfAsked(s).catch(() => {}); continue; }
        const lock = await s.page.evaluate(() => { const e = document.querySelector('#appLockOverlay, #appLockModal, .app-lock-overlay'); return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 10; }); if (!lock) return;
        const f = s.page.locator('#appLockPinInput, .app-lock-overlay input').first(); if (await f.isVisible().catch(() => false)) { await f.fill(PIN); await f.press('Enter'); await sleep(900); } else return;
    }
}
async function settle(s, trail) {
    if (s.page.url() === 'about:blank') { await s.page.goto(world.origin + '/'); await sleep(2500); }
    await s.ctx.setOffline(false); await unlock(s);
    for (let k = 0; k < 34; k++) {
        const st = await state(s.page); if (!st.open.length && !st.drawer.length) return true;
        await unlock(s); const top = st.open.includes('askModal') ? 'askModal' : st.open[st.open.length - 1]; if (top === 'askModal') { await s.page.locator(st.open.includes('phoneModal') ? '#askYesBtn' : '#askCancelBtn').click({ timeout: 1500 }).catch(() => {}); await sleep(350); continue; }
        if (k % 3 === 2) { const close = s.page.locator(top ? '#' + top + ' .btn-cancel' : '.drawer-close, #sideDrawer').filter({ visible: true }).last(); await close.click({ timeout: 1500 }).catch(() => {}); } else if (k % 3 === 1 && android(s)) await back(s); else await s.page.keyboard.press('Escape');
        await sleep(420);
    }
    trail.push('stuck:' + JSON.stringify((await state(s.page)).open)); return false;
}
async function report(s, what, trail, info) {
    const key = s.name + what + JSON.stringify(info).slice(0, 80); if (seen.has(key)) return; seen.add(key); bad.push([s.name, what]);
    console.log('FAIL  ' + s.name + ' ' + what + ' :: ' + JSON.stringify(info).slice(0, 1500) + ' after ' + JSON.stringify(trail.slice(-9))); if (pics.length < 24) try { pics.push([s.name + ' ' + what.slice(0, 40), await shot(s.page)]); } catch {}
}
async function walk(name, seed) {
    const r = rng(seed * 7919 + ALL.indexOf(name) * 104729); const pick = (a) => a[Math.floor(r() * a.length)]; const trail = []; let s;
    try { s = await device(name, { user: r() < 0.5 ? 'sokha' : 'dara', dark: r() < 0.4, init: BACK }); } catch (e) { bad.push([name, 'open']); console.log('FAIL  ' + name + ' open :: ' + e.message.split('\n')[0]); return; }
    const p = s.page; p.setDefaultTimeout(2500); let n = 0; const w0 = s.dev.w, h0 = s.dev.h; const l0 = (await state(p)).lock; let lock0 = l0[0] + l0[1];
    while (Date.now() - T0 < BUDGET) {
        n++; steps++; s.accept = r() < 0.5; let what = '';
        try {
            const k = r();
            if (k < 0.62) { const t = await targets(p); if (!t.length) { await p.keyboard.press('Escape'); what = 'esc(empty)'; } else { const x = pick(t); what = x.tag[0] + ':' + (x.id || x.text); tapped.set(x.id || x.text, 1); trail.push(what); const l = p.locator('[data-walk="' + x.i + '"]');
                if (x.tag === 'SELECT') { const v = await l.evaluate((e) => [...e.options].map((o) => o.value)); await l.selectOption(pick(v)); }
                else if ((x.tag === 'INPUT' && !/checkbox|radio|button|submit/.test(x.type)) || x.tag === 'TEXTAREA') { await l.click(); const v = x.type === 'date' ? pick(['2026-12-23', '2026-11-02', '']) : x.type === 'range' ? '1' : pick(['012000685', '0964441122', '១២៣', '5', '0', '-3', '4100', '771410000037', 'សុខា', '', '999999999', ' ', PIN]); await l.fill(v).catch(() => {}); if (r() < 0.3) await p.keyboard.press('Enter'); }
                else if (s.dev.touch) await l.tap({ timeout: 2000 }); else await l.click({ timeout: 2000, clickCount: r() < 0.12 ? 2 : 1 }); trail.pop(); } }
            else if (k < 0.72) { const c = fresh(r() < 0.6); what = 'scan ' + c; await scan(p, c, { gap: 4 }); }
            else if (k < 0.76) { const c = pick([...zto.parcels.keys()]); what = 'scan old ' + c; await scan(p, c, { gap: 4 }); }
            else if (k < 0.82) { what = 'esc'; await p.keyboard.press('Escape'); }
            else if (k < 0.87) { const o = await state(p); what = 'back'; if (android(s) && (o.open.length || o.drawer.length)) { await back(s); backs++; await sleep(450); const q = await state(p); const n0 = o.open.length + o.drawer.length, n1 = q.open.length + q.drawer.length; if (n1 < n0 - 1) await report(s, 'back closed more than one layer', trail, [o.open, o.drawer, q.open, q.drawer]); if (n1 >= n0 && !o.open.some((m) => KEEP.test(m))) await report(s, 'back closed nothing', trail, [o.open, o.drawer, q.open, q.drawer]); if (n1 && !await p.evaluate(() => window.__closeWatchers > 0)) await report(s, 'back would leave the app with a box open', trail, [q.open, q.drawer]); } else what = 'back skipped'; }
            else if (k < 0.94) { what = 'scroll'; await p.evaluate((q) => { const m = [...document.querySelectorAll('.modal')].filter((x) => getComputedStyle(x).display !== 'none').pop(); const t = m ? m.querySelector('.modal-content') : document.scrollingElement; t.scrollTop = t.scrollHeight * q; }, r()); }
            else if (k < 0.965) { what = 'rotate'; const v = p.viewportSize(); await p.setViewportSize(v.width === w0 ? { width: Math.max(h0, 320), height: Math.max(w0, 320) } : { width: w0, height: h0 }); }
            else if (k < 0.985) { what = 'line off'; await s.ctx.setOffline(true); await sleep(400); }
            else { what = 'line on'; await s.ctx.setOffline(false); }
        } catch (e) { what += ' !' + String(e.message).split('\n')[0].slice(0, 60); }
        trail.push(what); if (trail.length > 40) trail.shift(); await sleep(90 + r() * 160);
        if (p.url() === 'about:blank') { await report(s, 'left the app', trail, []); await p.goto(world.origin + '/'); await sleep(2500); await unlock(s); s.errors.length = 0; continue; }
        s.errors = s.errors.filter((e) => !/ResizeObserver loop/.test(e)); if (s.errors.length) { await report(s, 'page error', trail, s.errors.splice(0)); }
        if (n % 4 === 0) { let st; try { st = await state(p); } catch { await sleep(900); continue; } await unlock(s);
            if (st.wide > 1) { await sleep(400); const s2 = await state(p); if (s2.wide > 1) await report(s, 'page wider than the screen', trail, [s2.wide, s2.open]); }
            if (st.off.length) { await sleep(500); const s2 = await state(p); if (s2.off.length) await report(s, 'box outside the screen ' + s2.off[0][0], trail, s2.off); }
            if (st.body < 20) await report(s, 'blank page', trail, st); }
        if (n % 17 === 0) { probes++; await p.setViewportSize({ width: w0, height: h0 });
            const done = await settle(s, trail); if (!done) { await report(s, 'a box cannot be closed', trail, (await state(p)).open); await p.reload().catch(() => {}); await sleep(2500); await unlock(s); continue; }
            await sleep(500); const st = await state(p); if (!lock0) lock0 = st.lock[0] + st.lock[1]; else if (st.lock[0] + st.lock[1] !== lock0 || st.lock[2]) await report(s, 'page stays locked with no box open', trail, st.lock);
            await until(() => p.evaluate(() => window.firebaseState.isDatabaseConnected && window.firebaseState.isDatabaseInitialized), 15000); await call(s, 'switchAppPage', 'entry').catch(() => {}); await call(s, 'setEntryScanMode', 'parcel').catch(() => {}); await sleep(350);
            await p.evaluate(() => { const e = document.activeElement; if (e && e !== document.body && e.id !== 'hwScannerInput') e.blur(); }); await sleep(150);
            const c = fresh(true); await p.evaluate(() => { window.__t.length = 0; }); await scan(p, c, { gap: 5 }); const got = await until(async () => (await p.evaluate((x) => ((window.scanQueueState || {}).rows || []).some((q) => q.code === x) || [...document.querySelectorAll('.modal')].filter((m) => getComputedStyle(m).display !== 'none').some((m) => (m.textContent || '').includes(x) || [...m.querySelectorAll('input')].some((i) => i.value.includes(x))), c)), 5000);
            if (!got) { const d = [c, await active(p), await modals(p), await toasts(p), await p.evaluate(() => (document.getElementById('hwScannerInput') || {}).value), await why(p, c)]; await scan(p, c, { gap: 5 }); await sleep(2500); d.push('again', await why(p, c)); await report(s, 'a scan is lost', trail, d); }
            await settle(s, trail); }
    }
    console.log('walk ' + name + ' steps ' + n + ' dialogs ' + s.dialogs.length); await s.ctx.close().catch(() => {});
}
const first = await device(ALL[0], { user: 'sokha' }); await prepare(first); await first.ctx.close();
const lanes = E === 'webkit' ? 3 : E === 'firefox' ? 2 : 4; const list = E === 'firefox' ? ['pc-firefox', 'pc-firefox'] : ALL.slice(); const group = list.filter((_, i) => i % 2 === SEED % 2 || list.length <= lanes).slice(0, lanes);
await Promise.all(group.map((d, i) => walk(d, SEED * 100 + i).catch((e) => { bad.push([d, 'threw']); console.log('FAIL  ' + d + ' threw :: ' + String(e.message).split('\n').slice(0, 2).join(' ')); })));
// the books after the crowd
const h = await world.root('zoew_scan_history_cod_dod'); const all = Object.values(h).flatMap((x) => Object.values(x.barcodes || {}).map((b) => b.code)); const twice = all.filter((c, i) => all.indexOf(c) !== i); if (twice.length) { bad.push(['shop', 'twice']); console.log('FAIL  shop: parcel saved twice :: ' + JSON.stringify(twice.slice(0, 8))); }
console.log('shop rows ' + Object.keys(h).length + ' parcels ' + all.length + ' revenue ' + JSON.stringify(await world.root('zoew_daily_revenue_cod_dod')).slice(0, 400)); console.log('pressed ' + tapped.size + ' different controls');
if (pics.length) await sheet('walk-' + E, pics, 6, 260);
console.log(`TOTAL walk ${E} seed ${SEED} steps=${steps} probes=${probes} backs=${backs} fail=${bad.length}`); await stopWorld(); process.exit(0);
