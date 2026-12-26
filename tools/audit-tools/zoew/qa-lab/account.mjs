// Temporary QA lab: Setup Link, registration, forgotten password. Real app, real SQL, real Edge Function code; fake people only. Never merged.
import crypto from 'node:crypto';
import path from 'node:path';
import { createRequire } from 'node:module';
import { scan } from './kit.mjs';
import { REPO, call, device, pinIfAsked, rows, sleep, startWorld, stopWorld, tap, until, visible, world } from './world.mjs';
const { createClient } = createRequire(path.join(REPO, 'supabase/package.json'))('@supabase/supabase-js');
const ONLY = (process.env.LAB_DEVICES || 'pc-chrome;android;atab').split(/[;,]/); const SHOTS = process.env.LAB_SHOTS || '';
let pass = 0, fail = 0; const cut = (x) => JSON.stringify(x)?.slice(0, 700);
const check = (ok, name, detail) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' :: ' + cut(detail))); };
world.secretKey = 'sb_secret_' + 'q'.repeat(30); world.functions = {};
await startWorld();
const core = await import(path.join(REPO, 'supabase/functions/_shared/account-core.ts')); const { adminDeps } = await import(path.join(REPO, 'supabase/functions/_shared/admin-deps.ts'));
const { handleHttp, readConfig } = await import(path.join(REPO, 'supabase/functions/_shared/http.ts')); const { inviteCodeHash, resetCodeHash, normalizeInviteCode } = await import(path.join(REPO, 'supabase/functions/_shared/invite-code.ts'));
const O = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const env = { SUPABASE_URL: world.fake.url, ZOE_SECRET_KEY: world.secretKey, ZOE_LOGIN_DOMAIN: 'users.zoew.invalid', ZOE_ALLOWED_ORIGINS: 'http://localhost' }; const config = readConfig((k) => env[k]); config.allowedOrigins = [world.origin];
if (!config.ok) throw new Error('config ' + config.problems);
await world.query('update private.registration_protocol set accepting = true where singleton'); // the operator switches registration on once, after the SQL is in place
const server = { delay: 0, calls: [], lose: 0, status: 0, revoke: true };
const admin = createClient(world.fake.url, world.secretKey, O);
// what GoTrue does for the service key: the row in auth.users (the real trigger enrols the member when the row is saved) and the password
admin.auth.admin.createUser = async ({ email, password, app_metadata }) => {
    if (password === 'password1') return { data: null, error: { code: 'weak_password', message: 'weak' } };
    const c = await world.pool.connect();
    try {
        await c.query('begin'); const r = await c.query("insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', $1, 'x', $2, now(), now()) returning id", [email, JSON.stringify(app_metadata)]);
        await c.query('commit'); world.fake.addUser(email, password, r.rows[0].id); return { data: { user: { id: r.rows[0].id, email } }, error: null };
    } catch (e) { await c.query('rollback').catch(() => {}); return { data: null, error: { code: e.code === '23505' ? 'email_exists' : 'unexpected_failure', message: String(e.message) } }; } finally { c.release(); }
};
admin.auth.admin.updateUserById = async (id, { password }) => { if (password === 'password1') return { error: { code: 'weak_password', message: 'weak' } }; const r = await world.query('select email from auth.users where id = $1', [id]); world.fake.addUser(r[0].email, password, id); return { error: null }; };
const run = (kind) => async (body, req) => {
    server.calls.push({ kind, body: { ...body, password: body.password ? '***' : undefined } }); if (server.delay) await sleep(server.delay);
    if (server.status) return { status: server.status, body: { ok: false, code: 'rate-limited' } };
    const request = new Request(world.fake.url + req.url, { method: 'POST', headers: { origin: req.headers.origin || '', 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const deps = { ...adminDeps(admin, 8000, () => createClient(world.fake.url, world.config.supabaseKey, O)), loginDomain: config.loginDomain };
    const res = await handleHttp(request, config, 'x', (b) => (kind === 'register' ? core.handleRegister(b, deps) : core.handleResetPassword(b, deps)));
    const out = { status: res.status, body: await res.json() }; server.calls.at(-1).out = out; if (server.lose > 0) { server.lose--; req.socket.destroy(); return new Promise(() => {}); } return out;
};
world.functions.register = run('register'); world.functions['reset-password'] = run('reset');
const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; const code20 = () => Array.from(crypto.randomBytes(20), (b) => ABC[b % 32]).join(''); const pretty = (c) => c.match(/.{4}/g).join('-');
async function invite({ uses = 1, hours = 24 } = {}) { const c = code20(); await world.query("insert into public.tenant_invites (code_hash, tenant_id, role, max_uses, expires_at) values ($1, $2, 'member', $3, now() + make_interval(hours => $4))", [await inviteCodeHash(c), world.tenant, uses, hours]); return pretty(c); }
async function resetCode(user, hours = 1) { const c = code20(); await world.query('insert into public.member_reset_codes (code_hash, user_id, expires_at) select $1, user_id, now() + make_interval(hours => $3) from public.tenant_members where username = $2', [await resetCodeHash(c), user, hours]); return pretty(c); }
const used = async (c) => (await world.query('select used_count, max_uses from public.tenant_invites where code_hash = $1', [await inviteCodeHash(normalizeInviteCode(c))]))[0];
const member = async (u) => (await world.query('select m.username, m.role, m.tenant_id = $2 as same, count(*) over () as n from public.tenant_members m where m.username = $1', [u, world.tenant]))[0];
const link = (extra = {}) => '/#setup=' + encodeURIComponent(Buffer.from(JSON.stringify({ ...world.config, ...extra }), 'utf8').toString('base64'));
const mode = (s) => s.page.evaluate(() => { const m = document.getElementById('loginModal'); if (!m || getComputedStyle(m).display === 'none') return ''; return document.getElementById('registerInviteInput') ? 'register' : document.getElementById('resetCodeInput') ? 'reset' : 'login'; });
const value = (s, id) => s.page.evaluate((i) => (document.getElementById(i) || {}).value, id);
const focus = (s) => s.page.evaluate(() => (document.activeElement || {}).id || (document.activeElement || {}).tagName);
const toasts = (s) => s.page.evaluate(() => window.__toasts || []);
const signedIn = (s, ms = 20000) => until(() => s.page.evaluate(() => !!(window.firebaseState && window.firebaseState.auth && window.firebaseState.auth.currentUser && window.firebaseState.isDatabaseInitialized)), ms);
const shot = async (s, name) => { if (SHOTS) await s.page.screenshot({ path: path.join(SHOTS, 'account-' + s.name + '-' + name + '.png') }); };
const RECORD = "window.__toasts = []; new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) { const t = (n.textContent || '').trim(); if (t && n.nodeType === 1 && (n.closest && n.closest('#toastContainer, .toast-container, [class*=toast]'))) window.__toasts.push(t.slice(0, 240)); } }).observe(document, { childList: true, subtree: true });";
const fit = (s, ids) => s.page.evaluate((list) => list.filter((i) => { const e = document.getElementById(i); if (!e) return true; e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect(); const t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return b.left < -1 || b.right > innerWidth + 1 || b.top < -1 || b.bottom > innerHeight + 1 || !(t && (t === e || e.contains(t))); }), ids);
const step = async (name, f) => { const t = Date.now(); try { await f(); } catch (e) { check(false, name + ' stopped', String(e.message).slice(0, 500)); } if (process.env.LAB_VERBOSE) console.log('· ' + name + ' ' + (Date.now() - t) + ' ms'); };
const said = (s) => s.dialogs.splice(0).join(' | ');
async function fill(s, o) { for (const [id, v] of Object.entries(o)) await s.page.fill('#' + id, v); }

for (const d of ONLY) {
    const tag = d.replace(/[^a-z0-9]/g, ''); const me = 'new_' + tag; const code = await invite(); const L = link({ invite: code });
    let s; const n = (x) => d + ' | ' + x;
    await step(n('first open by the link'), async () => {
        s = await device(d, { user: me, login: false, storage: { zoew_firebase_config: undefined }, init: RECORD, path: L });
        await until(async () => (await visible(s, 'pinSetupModal')) || (await visible(s, 'configModal')), 12000);
        check(!(await s.page.evaluate(() => location.href)).includes('setup'), n('the address no longer holds the link'), await s.page.evaluate(() => location.href));
        await shot(s, '1-pin'); await pinIfAsked(s); await until(() => visible(s, 'configModal'), 6000);
        const card = await s.page.evaluate(() => (document.getElementById('configLinkCard') || {}).innerText || ''); check(card.includes('127.0.0.1'), n('the window shows which server the link is for'), card); await shot(s, '2-link');
        await tap(s, '#configLinkConnectBtn'); check(await until(async () => (await mode(s)) === 'register', 15000), n('registration form opens by itself'), [await mode(s), await toasts(s), said(s)]);
        check((await value(s, 'registerInviteInput')) === code && await focus(s) === 'registerUsernameInput', n('invitation is filled in, the cursor waits in the name'), [await value(s, 'registerInviteInput'), await focus(s)]);
        const bad = await fit(s, ['registerInviteInput', 'registerUsernameInput', 'registerPasswordInput', 'registerPasswordConfirmInput', 'registerBtn']); check(!bad.length, n('every field and button can be reached'), bad); await shot(s, '3-register');
    });
    await step(n('wrong answers'), async () => {
        for (const [what, o, want] of [
            ['a Khmer name', { registerUsernameInput: 'សុខា', registerPasswordInput: 'sen-sok-2026', registerPasswordConfirmInput: 'sen-sok-2026' }, 'ឈ្មោះគណនីត្រូវមាន'],
            ['a short password', { registerUsernameInput: me, registerPasswordInput: 'abc', registerPasswordConfirmInput: 'abc' }, 'យ៉ាងតិច ៨ តួ'],
            ['two different passwords', { registerUsernameInput: me, registerPasswordInput: 'sen-sok-2026', registerPasswordConfirmInput: 'sen-sok-2027' }, 'មិនដូចគ្នា'],
            ['a weak password', { registerUsernameInput: me, registerPasswordInput: 'password1', registerPasswordConfirmInput: 'password1' }, 'ខ្សោយពេក'],
            ['a name that is taken', { registerUsernameInput: 'sokha', registerPasswordInput: 'sen-sok-2026', registerPasswordConfirmInput: 'sen-sok-2026' }, 'មានគេប្រើរួច']]) {
            s.dialogs.length = 0; await fill(s, o); await tap(s, '#registerBtn'); await until(() => s.dialogs.length > 0, 8000); const t = said(s);
            check(t.includes(want) && (await mode(s)) === 'register' && (await value(s, 'registerInviteInput')) === code, n(what + ': says why, the form stays'), [t, await mode(s)]);
        }
        check((await used(code)).used_count === 0, n('refused tries do not use up the invitation'), await used(code));
    });
    await step(n('no internet, then a lost answer'), async () => {
        await fill(s, { registerUsernameInput: me, registerPasswordInput: 'sen-sok-2026', registerPasswordConfirmInput: 'sen-sok-2026' });
        world.fake.setMode('down'); await tap(s, '#registerBtn'); await until(() => s.dialogs.length > 0, 30000); let t = said(s); world.fake.setMode('ok');
        check(t.includes('ការចុះឈ្មោះ') || t.includes('ភ្ជាប់ Server មិនបាន') || t.includes('មិនដឹងថា'), n('no server: says so'), t); check((await value(s, 'registerPasswordInput')) === 'sen-sok-2026', n('no server: nothing typed is lost'), await value(s, 'registerPasswordInput'));
        server.lose = s.dev.b === 'firefox' ? 2 : 1; await tap(s, '#registerBtn'); await until(() => s.dialogs.length > 0, 30000); t = said(s); console.log('note  ' + n('answer lost: ') + t.slice(0, 200));
        check(!t.includes('ជោគជ័យ!') && t.length > 0, n('answer lost: does not claim success'), t);
    });
    await step(n('double press with a slow server'), async () => {
        server.delay = 1500; const before = server.calls.length; const b = s.page.locator('#registerBtn'); if (s.dev.touch) { await b.tap(); await b.tap({ force: true }).catch(() => {}); } else await b.dblclick().catch(() => {});
        await sleep(300); const busy = await s.page.evaluate(() => { const x = document.getElementById('registerBtn'); return x ? [x.disabled, x.textContent] : null; }); server.delay = 0;
        check(busy && busy[0] && busy[1].includes('កំពុងចុះឈ្មោះ'), n('while it waits the button says so and is off'), busy);
        check(await signedIn(s), n('registered: signed in by itself'), [await mode(s), said(s), await toasts(s)]); const mine = server.calls.slice(before).filter((c) => c.kind === 'register' && !c.body.check);
        check(mine.length === 1, n('one press, one request'), mine); check((await toasts(s)).some((t) => t.includes('✅ ចុះឈ្មោះជោគជ័យ')), n('says it worked'), await toasts(s));
        const m = await member(me); check(m && m.same && m.role === 'member' && (await used(code)).used_count === 1, n('one member in the right shop, the invitation used once'), [m, await used(code)]);
        await until(async () => !(await visible(s, 'loginModal')), 6000); check(!(await visible(s, 'loginModal')), n('the sign-in window is closed'), await mode(s)); await shot(s, '4-in');
    });
    await step(n('the new person works'), async () => {
        if (await until(() => visible(s, 'nextStepModal'), 3000)) { await shot(s, '4b-next'); const t = await s.page.evaluate(() => document.getElementById('nextStepModal').innerText.replace(/\s+/g, ' ').slice(0, 300)); check(t.length > 20, n('after the first sign-in it offers the next step'), t); await s.page.evaluate(() => { const b = [...document.querySelectorAll('#nextStepModal button')].filter((x) => x.getClientRects().length).at(-1); b.setAttribute('data-lab', 'next'); }); await sleep(700); await tap(s, '[data-lab=next]'); check(await until(async () => !(await visible(s, 'nextStepModal')), 3000), n('«later» closes it'), await s.page.evaluate(() => window.uiState.modalStack.slice())); }
        const c = '7719' + String(100000 + ONLY.indexOf(d)) + '01'; await call(s, 'switchAppPage', 'entry'); await sleep(300); await scan(s.page, c);
        if (!await until(() => visible(s, 'phoneModal'), 6000)) { check(false, n('the parcel window opens for the new person'), [(await toasts(s)).slice(-1), await s.page.evaluate(() => window.uiState.modalStack.slice())]); return; }
        await fill(s, { modalPhoneInput: '0961234567', modalCodInput: '3' }); await tap(s, '#phoneModalConfirmBtn');
        check(await until(async () => (await rows(s)).some((r) => r.codes.includes(c)), 10000), n('a parcel of the new person is saved'), [await rows(s), await toasts(s)]);
    });
    await step(n('the same link again on this device'), async () => {
        s.accept = true; await call(s, 'logoutApp'); await until(async () => (await mode(s)) === 'login', 10000); s.accept = false; said(s);
        const again = await s.ctx.newPage(); const t = { ...s, page: again, dialogs: [] }; again.on('dialog', async (x) => { t.dialogs.push(x.message()); await x.dismiss().catch(() => {}); }); await again.goto(world.origin + L, { waitUntil: 'load' });
        await until(async () => (await visible(t, 'pinModal')) || (await visible(t, 'configModal')), 10000); await pinIfAsked(t); await until(() => visible(t, 'configModal'), 6000); await tap(t, '#configLinkConnectBtn');
        check(await until(async () => (await toasts(t)).some((x) => x.includes('ប្រើរួច')), 12000) && (await mode(t)) === 'login', n('used invitation: says it is used, the sign-in form stays'), [await mode(t), await toasts(t), t.dialogs]); await again.close();
    });
    await step(n('another device opens the used link'), async () => {
        const o = await device(d, { user: 'x', login: false, storage: { zoew_firebase_config: undefined }, init: RECORD, path: L }); await until(async () => (await visible(o, 'pinSetupModal')) || (await visible(o, 'configModal')), 12000); await pinIfAsked(o); await until(() => visible(o, 'configModal'), 6000); await tap(o, '#configLinkConnectBtn');
        check(await until(async () => (await toasts(o)).some((x) => x.includes('ប្រើរួច')), 12000) && (await mode(o)) === 'login', n('used invitation on another device: same answer'), [await mode(o), await toasts(o), o.dialogs]);
        // typed by hand: small letters, spaces, the letter o for zero
        const two = await invite(); await tap(o, 'text=📝 ចុះឈ្មោះ'); check((await mode(o)) === 'register' && (await focus(o)) === 'registerInviteInput', n('registration by hand: the cursor waits in the invitation'), [await mode(o), await focus(o)]);
        await fill(o, { registerInviteInput: ' ' + two.toLowerCase().replaceAll('0', 'o').replaceAll('-', ' ') + ' ', registerUsernameInput: ' Hand_' + tag + ' ', registerPasswordInput: 'sen-sok-2026', registerPasswordConfirmInput: 'sen-sok-2026' }); await o.page.keyboard.press('Enter');
        check(await signedIn(o) && (await member('hand_' + tag))?.same, n('invitation typed by hand in small letters works, Enter sends the form'), [said(o), await toasts(o), await member('hand_' + tag)]); await o.ctx.close();
    });
    await step(n('forgotten password'), async () => {
        const other = await device(d === 'pc-chrome' ? 'android' : 'pc-chrome', { user: me, login: false }); await until(() => visible(other, 'loginModal'), 15000); await fill(other, { loginEmailInput: me, loginPasswordInput: 'sen-sok-2026' }); await tap(other, '#loginBtn'); check(await signedIn(other), n('the second device of the same person is signed in'), said(other));
        await s.page.fill('#loginEmailInput', me); await tap(s, 'text=🔑 ភ្លេច'); await sleep(450); check((await mode(s)) === 'reset' && (await value(s, 'resetUsernameInput')) === me && (await focus(s)) === 'resetCodeInput', n('the name comes along, the cursor waits in the code'), [await mode(s), await value(s, 'resetUsernameInput'), await focus(s)]);
        const bad = await fit(s, ['resetUsernameInput', 'resetCodeInput', 'resetPasswordInput', 'resetPasswordConfirmInput', 'resetPasswordBtn']); check(!bad.length, n('reset form: every field and button can be reached'), bad); await shot(s, '5-reset');
        await fill(s, { resetCodeInput: pretty(code20()), resetPasswordInput: 'new-pass-2027', resetPasswordConfirmInput: 'new-pass-2027' }); s.dialogs.length = 0; await tap(s, '#resetPasswordBtn'); await until(() => s.dialogs.length > 0, 10000); let t = said(s); check(t.includes('កូដប្តូរពាក្យសម្ងាត់មិនត្រឹមត្រូវ') && (await mode(s)) === 'reset', n('a wrong code: says so, the form stays'), t);
        const c = await resetCode(me); await fill(s, { resetCodeInput: c, resetPasswordInput: 'password1', resetPasswordConfirmInput: 'password1' }); await tap(s, '#resetPasswordBtn'); await until(() => s.dialogs.length > 0, 10000); t = said(s); check(t.includes('ខ្សោយពេក'), n('a weak password: says so'), t);
        await fill(s, { resetPasswordInput: 'new-pass-2027', resetPasswordConfirmInput: 'new-pass-2027' }); server.delay = 1200; const before = server.calls.length; const b = s.page.locator('#resetPasswordBtn'); if (s.dev.touch) { await b.tap(); await b.tap({ force: true }).catch(() => {}); } else await b.dblclick().catch(() => {}); await until(async () => (await mode(s)) === 'login', 12000); server.delay = 0;
        check(server.calls.slice(before).length === 1 && (await toasts(s)).some((x) => x.includes('✅ បានប្តូរពាក្យសម្ងាត់')) && (await value(s, 'loginEmailInput')) === me && (await focus(s)) === 'loginPasswordInput', n('the same code still works after the weak password; name filled, cursor in the password'), [server.calls.slice(before), await toasts(s), await value(s, 'loginEmailInput'), await focus(s), said(s)]);
        await s.page.fill('#loginPasswordInput', 'sen-sok-2026'); await tap(s, '#loginBtn'); await until(() => s.dialogs.length > 0 || false, 10000); t = said(s) + (await toasts(s)).slice(-1); check((await mode(s)) === 'login' && t.length > 0, n('the old password is refused'), t);
        await s.page.fill('#loginPasswordInput', 'new-pass-2027'); await tap(s, '#loginBtn'); check(await signedIn(s), n('the new password opens the shop'), said(s));
        check(await until(async () => (await mode(other)) === 'login', 90000), n('the other device was signed out'), [await mode(other), await toasts(other)]); await other.ctx.close();
        s.accept = true; await call(s, 'logoutApp'); await until(async () => (await mode(s)) === 'login', 10000); s.accept = false; said(s); await tap(s, 'text=🔑 ភ្លេច'); await sleep(450); await fill(s, { resetUsernameInput: me, resetCodeInput: c, resetPasswordInput: 'third-pass-1', resetPasswordConfirmInput: 'third-pass-1' }); await tap(s, '#resetPasswordBtn'); await until(() => s.dialogs.length > 0, 10000); t = said(s); check(t.includes('ប្រើរួច'), n('the same code does not work twice'), t);
    });
    await step(n('ways out of the forms'), async () => {
        await s.page.keyboard.press('Escape'); await sleep(300); check((await mode(s)) !== '', n('Escape does not close the sign-in window'), await mode(s));
        if (s.dev.touch) { await s.page.goBack({ timeout: 3000 }).catch(() => {}); await sleep(500); const after = [await mode(s), await s.page.evaluate(() => location.href), await toasts(s)]; console.log('note  ' + n('Back in the reset form: ') + cut(after.slice(0, 2)) + ' ' + cut(after[2].slice(-1))); if (!after[1].startsWith(world.origin)) { s.errors = s.errors.filter((e) => !/localStorage/.test(e)); await s.page.goForward().catch(() => {}); await until(async () => (await mode(s)) !== '', 9000); } }
        await s.page.evaluate(() => { const b = [...document.querySelectorAll('#loginModal .btn-cancel')].find((x) => x.getClientRects().length); if (b) b.setAttribute('data-lab', 'back'); }); if ((await mode(s)) !== 'login') await tap(s, '[data-lab=back]'); check((await mode(s)) === 'login', n('the return button goes to the sign-in form'), await mode(s));
        server.status = 429; await tap(s, 'text=📝 ចុះឈ្មោះ'); await fill(s, { registerInviteInput: pretty(code20()), registerUsernameInput: 'someone_' + tag, registerPasswordInput: 'sen-sok-2026', registerPasswordConfirmInput: 'sen-sok-2026' }); await tap(s, '#registerBtn'); await until(() => s.dialogs.length > 0, 10000); const t = said(s); server.status = 0; check(t.includes('រវល់'), n('too many tries: says to wait'), t);
        const own = s.errors.filter((e) => !/ResizeObserver/.test(e)); check(!own.length, n('no program error'), own); await s.ctx.close();
    });
}
console.log('TOTAL pass=' + pass + ' fail=' + fail); await stopWorld(); process.exit(fail ? 1 : 0);
