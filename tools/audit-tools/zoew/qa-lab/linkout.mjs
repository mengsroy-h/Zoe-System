// Temporary QA lab: a Setup Link opened on a device whose account is out (Firebase): never signed in, expired after 4 hours, slow answer. Never merged.
import { closeAll, modals, open, press, shot, toasts, url } from './kit.mjs';
const ALL = (process.env.LAB_DEVICES || 'pc-chrome;android;atab').split(/[;,]/); let pass = 0, fail = 0; const PIN = '482915';
const NEW = { apiKey: 'k-new', databaseURL: 'https://new-shop.firebaseio.com', projectId: 'new-shop' };
const SB = { supabaseUrl: 'https://new5678.supabase.co', supabaseKey: 'sb_publishable_' + 'n'.repeat(24), invite: 'ABCD-ABCD-ABCD-ABCD-ABCD' };
const link = (o) => '#setup=' + encodeURIComponent(Buffer.from(JSON.stringify(o), 'utf8').toString('base64'));
const until = async (f, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f().catch(() => false)) return true; await new Promise((r) => setTimeout(r, 80)); } return false; };
// the account answer: 'none' = nobody after `wait` ms · 'old' = signed in five hours ago
const INIT = `(() => { if (location.protocol === 'about:') return; let sdk; Object.defineProperty(window, 'firebaseSDK', { configurable: true, get: () => sdk, set: (v) => { const m = localStorage.getItem('__lab_auth') || ''; const wait = Number(localStorage.getItem('__lab_wait') || 200);
    if (m === 'none' || m === 'old') { const a = v.getAuth(); const user = a.currentUser; if (m === 'none') a.currentUser = null; else a.currentUser = null;
        const on = v.onAuthStateChanged; const cbs = []; let answered = false; v.onAuthStateChanged = (x, cb) => { cbs.push(cb); if (answered) setTimeout(() => cb(a.currentUser), 0); return () => { const i = cbs.indexOf(cb); if (i >= 0) cbs.splice(i, 1); }; };
        setTimeout(() => { answered = true; if (m === 'old') a.currentUser = user; cbs.slice().forEach((cb) => cb(a.currentUser)); }, wait);
        v.signOut = () => new Promise((r) => setTimeout(() => { a.currentUser = null; cbs.slice().forEach((cb) => cb(null)); r(); }, 0));
        if (m === 'old') v.getIdTokenResult = () => Promise.resolve({ token: 't', authTime: new Date(Date.now() - 5 * 3600000).toISOString(), claims: {} }); }
    sdk = v; } }); })();`;
for (const d of ALL) {
    const ok = (c, name, detail) => { if (c) pass++; else fail++; console.log((c ? 'PASS ' : 'FAIL ') + d + ' | ' + name + (c ? '' : ' :: ' + JSON.stringify(detail)?.slice(0, 500))); };
    const s = await open(d, { rows: 4, init: INIT }); const p = s.page;
    const set = (o) => p.evaluate((x) => { for (const k in x) if (x[k] === null) localStorage.removeItem(k); else localStorage.setItem(k, x[k]); }, o);
    const stack = () => p.evaluate(() => window.uiState.modalStack.slice()); const card = () => p.evaluate(() => { const c = document.getElementById('configLinkCard'); return c ? c.innerText.replace(/\s+/g, ' ') : ''; });
    const top = async () => (await stack()).at(-1); const go = async (o) => { await p.goto('about:blank'); await p.goto(url.replace(/#.*$/, '') + link(o), { waitUntil: 'load' }); };
    const typePin = async () => { const t = await top(); if (t === 'pinSetupModal') { await p.fill('#newSecurityPinInput', PIN); await p.fill('#confirmSecurityPinInput', PIN); await press(s, '#pinSetupSaveBtn'); } else { await p.fill('#securityPinInput', PIN); await press(s, '#pinConfirmBtn'); } };
    for (const [who, mode, wait] of [['nobody signed in', 'none', 200], ['signed in five hours ago', 'old', 200], ['nobody, slow answer', 'none', 2500], ['five hours ago, slow answer', 'old', 2500]]) for (const [what, o, host] of [['another Firebase shop', NEW, 'new-shop.firebaseio.com'], ['a Supabase shop with an invitation', SB, 'new5678.supabase.co']]) {
        const n = who + ' · ' + what; const slow = wait > 1000;
        await set({ __lab_auth: mode, __lab_wait: String(wait), zoew_firebase_config: JSON.stringify({ apiKey: 'k', authDomain: 'x', databaseURL: 'https://old-shop.firebaseio.com', projectId: 'old-shop' }), zoew_local_logout_x: null }); await go(o);
        ok(await until(async () => !(await p.evaluate(() => location.href)).includes('setup='), 3000), n + ': the link leaves the address', await p.evaluate(() => location.href));
        ok(await until(async () => /pinModal|pinSetupModal/.test(await top()), 6000), n + ': the PIN is asked', [await stack(), await toasts(p)]);
        if (slow) { await p.waitForTimeout(400); await typePin(); ok(await until(async () => (await card()).includes(host), 2000), n + ': the card is there before the account answers', [await stack(), await card()]); }
        ok(await until(async () => (await stack()).includes('loginModal'), 20000), n + ': the sign-in window is there', await stack()); await p.waitForTimeout(500);
        const now = await stack(); ok(now.length === 2 && now[0] === 'loginModal' && /pin/.test(now[1]), n + ': the PIN window stays in front of it', now);
        const front = await p.evaluate(() => { const i = document.getElementById('securityPinInput'); const j = document.getElementById('newSecurityPinInput'); const e = i && i.getClientRects().length ? i : j; if (!e) return 'none'; const b = e.getBoundingClientRect(); const t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return t === e ? 'ok' : (t && (t.id || t.className)); }); ok(front === 'ok', n + ': the PIN box can be touched', front);
        if (process.env.LAB_SHOTS && what.startsWith('a S')) await shot(p, process.env.LAB_SHOTS + '/linkout-' + d + '-' + mode + wait + '.png').catch(() => {});
        await typePin(); const seen = []; for (let k = 0; k < 6; k++) { seen.push([await stack(), await toasts(p), await p.evaluate(() => (document.getElementById('securityPinInput') || {}).value)]); await p.waitForTimeout(250); } ok(await until(async () => (await card()).includes(host) && (await top()) === 'configModal', 8000), n + ': after the PIN the card of the link', [await stack(), await card(), seen, s.dialogs]);
        await p.waitForTimeout(450); await press(s, '#configLinkConnectBtn'); ok(await until(async () => JSON.stringify(await p.evaluate(() => localStorage.getItem('zoew_firebase_config'))).includes(host), 8000), n + ': connected to the shop of the link', await p.evaluate(() => localStorage.getItem('zoew_firebase_config')));
    }
    // the person gives the link up: the sign-in window is free again
    await set({ __lab_auth: 'none', __lab_wait: '200' }); await go(NEW); await until(async () => (await stack()).length === 2, 8000); await p.waitForTimeout(450);
    await p.evaluate(() => { const b = [...document.querySelectorAll('#pinModal button, #pinSetupModal button')].find((x) => x.getClientRects().length && /បោះបង់/.test(x.textContent)); if (b) b.setAttribute('data-lab', 'no'); }); await press(s, '[data-lab=no]'); await p.waitForTimeout(600);
    ok(JSON.stringify(await stack()) === '["loginModal"]', 'link given up: only the sign-in window stays', await stack()); await p.fill('#loginEmailInput', 'a@b.c'); await p.fill('#loginPasswordInput', 'x'); ok(true, 'the sign-in boxes can be filled again');
    const own = s.errors.filter((e) => !/localStorage|reading 'update'/.test(e)); ok(!own.length, 'no program error', own); await s.ctx.close();
}
console.log('TOTAL pass=' + pass + ' fail=' + fail); await closeAll(); process.exit(fail ? 1 : 0);
