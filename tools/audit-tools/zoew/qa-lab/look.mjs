// Temporary QA lab: «🔎 show number» and the health check, on the real app + real SQL + simulated ZTO. Fake data only, never merged.
import { scan, shot, toasts } from './kit.mjs';
import { PIN, PROXY_KEY, call, device, drawer, pinIfAsked, rows, sleep, startWorld, stopWorld, tap, until, visible, world, zto } from './world.mjs';
const ONLY = (process.env.LAB_DEVICES || 'pc-chrome;android').split(/[;,]/); const SHOTS = process.env.LAB_SHOTS || '';
let pass = 0, fail = 0;
const cut = (x) => (typeof x === 'string' ? x : JSON.stringify(x) || '').slice(0, 800);
const check = (ok, name, detail) => { if (ok) pass++; else fail++; if (!ok || process.env.LAB_VERBOSE) console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' :: ' + cut(detail))); return ok; };
await startWorld();
for (const d of ONLY) {
    const n = (t) => d + ' | ' + t; const u = String(300 + ONLY.indexOf(d)); const C = (i) => '88' + u + '00000' + String(i).padStart(2, '0');
    const s = await device(d, { user: ONLY.indexOf(d) % 2 ? 'dara' : 'sokha' }); const p = s.page;
    const step = async (name, f) => { const t = Date.now(); try { await f(); } catch (e) { check(false, n(name + ' stopped'), String(e.message).split('\n').slice(0, 3).join(' | ')); } console.log('· ' + n(name) + ' ' + (Date.now() - t) + ' ms'); check(!s.errors.length, n(name + ': no program error'), s.errors.splice(0)); };
    const pic = async (name) => { if (SHOTS) await shot(p, { path: SHOTS + '/look-' + d + '-' + name + '.jpg' }).catch((e) => console.log('note  no picture ' + e.message)); };
    const save = async (c, phone, cod, dod) => { await call(s, 'switchAppPage', 'entry'); await scan(p, c); if (!await until(() => visible(s, 'phoneModal'), 6000)) throw new Error('no parcel window for ' + c + ' ' + JSON.stringify(await toasts(p))); await p.fill('#modalPhoneInput', phone); await p.fill('#modalCodInput', String(cod)); await p.fill('#modalDodInput', String(dod)); await sleep(400); await tap(s, '#phoneModalConfirmBtn'); if (!await until(async () => (await rows(s)).some((r) => r.codes.some((x) => x.replace('*', '') === c)), 9000)) throw new Error('not saved ' + c); await until(async () => !(await visible(s, 'phoneModal')), 4000); await sleep(250); };
    const now = () => p.evaluate(() => { const c = document.getElementById('phoneViewCurrent'); return c ? { cls: c.className.replace('phone-view-current', '').trim(), t: c.innerText.replace(/\s+/g, ' ').trim(), rest: [...document.querySelectorAll('#phoneViewRecent li')].map((x) => x.innerText.replace(/\s+/g, ' ').trim()) } : null; });
    const says = async (c, test, ms = 6000) => { let v; const ok = await until(async () => { v = await now(); return v && v.t.includes(c) && test(v); }, ms); return [ok, v, await toasts(p)]; };
    const base = async () => JSON.stringify([await world.root('zoew_scan_history_cod_dod'), await world.root('zoew_daily_revenue_cod_dod')]);
    const mode = async (m) => { await call(s, 'switchAppPage', 'entry'); await sleep(200); await tap(s, '#mode' + m + 'Btn'); await sleep(450); };

    await step('three parcels saved by hand', async () => {
        await save(C(1), '0961112233', 5, 1.25); await save(C(2), '0123456789', 0, 0); await save(C(3), '0887776655', 2.5, 0);
        const id = (await rows(s)).find((r) => r.codes.includes(C(2))).id; await call(s, 'toggleCloseStatus', id); if (await until(() => visible(s, 'askModal'), 3000)) { await sleep(400); await tap(s, '#askYesBtn'); }
        check(await until(async () => (await rows(s)).some((r) => r.codes.includes(C(2) + '*')), 8000), n('parcel 2 is picked up'), await rows(s));
        const id3 = (await rows(s)).find((r) => r.codes.includes(C(3))).id; await call(s, 'deleteSingleItem', id3); if (await until(() => visible(s, 'askModal'), 3000)) { await sleep(400); await tap(s, '#askYesBtn'); }
        check(await until(async () => !(await rows(s)).some((r) => r.codes.includes(C(3))), 8000), n('parcel 3 is in the bin'), await rows(s));
    });
    await step('show number without ZTO', async () => {
        await mode('Phone'); const before = await base();
        check(/ស្កេន Barcode/.test(await p.evaluate(() => document.getElementById('phoneViewCard').innerText)), n('the empty card explains itself'));
        await scan(p, C(1)); let r = await says(C(1), (v) => v.t.includes('0961112233') && v.t.includes('COD $5.00') && v.t.includes('DOD $1.25') && !v.cls); check(r[0], n('a parcel in the list: its number and money'), r);
        await scan(p, C(2)); r = await says(C(2), (v) => v.t.includes('0123456789') && v.t.includes('យករួចហើយ')); check(r[0], n('a picked-up parcel says so'), r);
        await scan(p, C(3)); r = await says(C(3), (v) => v.cls === 'is-warn' && v.t.includes('ធុងសំរាម') && v.t.includes('0887776655')); check(r[0], n('a parcel in the bin says so'), r);
        await scan(p, '889999999999'); r = await says('889999999999', (v) => v.cls === 'is-warn' && v.t.includes('រកមិនឃើញក្នុងប្រវត្តិ')); check(r[0], n('an unknown parcel: not found, connect the lookup'), r);
        check(r[1] && r[1].rest.length === 2, n('the two scans before stay below'), r[1]);
        await scan(p, C(1)); r = await says(C(1), (v) => v.t.includes('0961112233') && !v.rest.some((x) => x.includes(C(1)))); check(r[0], n('the same parcel again moves to the top once'), r);
        check(await base() === before && !(await visible(s, 'phoneModal')), n('looking changes nothing in the shop'));
        await pic('1-plain');
    });
    await step('sign in to ZTO', async () => {
        await drawer(s, 'API ស្វែងរកអតិថិជន'); await pinIfAsked(s);
        if (!await until(() => visible(s, 'lookupApiConfigModal'), 8000)) throw new Error('no lookup window');
        await p.fill('#ztoPalmUsernameInput', 'lab-operator'); await p.fill('#ztoPalmPasswordInput', 'lab-pass');
        if (!await p.locator('#ztoPalmProxyKeyInput').isVisible()) { await p.locator('details.lkp-proxy-key summary').click(); await sleep(500); } await p.fill('#ztoPalmProxyKeyInput', PROXY_KEY); await tap(s, '.lkp-login-form button[type=submit]');
        check(await until(async () => /✅/.test(await p.locator('.lookup-status').first().textContent()), 15000), n('signed in to ZTO'), await p.locator('.lookup-status').first().textContent()); await call(s, 'closeModal', 'lookupApiConfigModal'); await sleep(300);
    });
    await step('show number with ZTO', async () => {
        zto.add(C(11), { phone: '0964441122', cod: 12.5, dod: 0.75 }); zto.add(C(12), { phone: '0969998877' }); zto.add(C(13), { phone: '' , cod: 4 });
        await mode('Phone'); const before = await base();
        await scan(p, C(11)); let r = await says(C(11), (v) => v.t.includes('0964441122') && v.t.includes('COD $12.50') && v.t.includes('DOD $0.75') && v.t.includes('មិនទាន់បញ្ចូលប្រវត្តិ')); check(r[0], n('a parcel only ZTO knows: number, money, not saved yet'), r); await pic('2-zto');
        await scan(p, C(99)); r = await says(C(99), (v) => v.cls === 'is-warn' && /⚠️|រកមិនឃើញ|គ្មាន/.test(v.t)); check(r[0], n('a parcel ZTO does not know: a warning'), r); console.log('note  ' + n('unknown at ZTO says ') + (r[1] || {}).t);
        await scan(p, C(13)); r = await says(C(13), (v) => v.cls === 'is-warn'); check(r[0], n('ZTO knows it but has no number: a warning'), r); console.log('note  ' + n('no number at ZTO says ') + (r[1] || {}).t);
        zto.delay = 1500; await scan(p, C(12)); r = await says(C(12), (v) => v.cls === 'is-wait', 1200); check(r[0], n('while ZTO is slow the card says it is searching'), r);
        await scan(p, C(12)); await sleep(100); await scan(p, C(11)); await sleep(2600); const two = await now(); check(two && two.t.includes('0964441122') && two.rest.some((x) => x.includes(C(12)) && x.includes('0969998877')), n('a late answer fills its own row, the big number stays with the last scan'), two);
        zto.add(C(14), { phone: '0972220014' }); zto.add(C(15), { phone: '0972220015' }); await scan(p, C(14)); await sleep(500); await scan(p, C(15)); const mid = await now(); await sleep(3200); const both = await now(); check(both && both.t.includes('0972220015') && both.rest.some((x) => x.includes(C(14)) && x.includes('0972220014')), n('two new parcels on a slow ZTO: each number beside its own barcode'), [mid, both]);
        check(!/កំពុងរកលេខ|🔎 \.\.\./.test(JSON.stringify(both)), n('nothing stays searching for ever'), both); zto.delay = 0;
        zto.add(C(16), { phone: '0973330016' }); zto.down = true; await scan(p, C(16)); r = await says(C(16), (v) => v.cls === 'is-warn', 30000); check(r[0], n('ZTO is down: a warning that says scan again'), r); console.log('note  ' + n('ZTO down says ') + (r[1] || {}).t); zto.down = false;
        await sleep(300); await scan(p, C(16)); r = await says(C(16), (v) => /ក្រោយ \d+ វិ/.test(v.t), 3000); const sec = Number((/ក្រោយ (\d+) វិ/.exec((r[1] || {}).t || '') || [])[1] || 0); check(sec > 0 && sec <= 60, n('right after a failure it names how long to wait'), r); await sleep(sec * 1000 + 400); await scan(p, C(16)); r = await says(C(16), (v) => v.t.includes('0973330016'), 8000); check(r[0], n('after that time the same scan answers'), r);
        world.fake.setMode('down'); await sleep(400); await scan(p, C(1)); r = await says(C(1), (v) => v.t.includes('0961112233')); check(r[0], n('no internet: a parcel in the list still shows'), r);
        world.fake.setMode('ok'); await until(() => p.evaluate(() => window.firebaseState.isDatabaseConnected), 40000);
        check(await base() === before, n('looking with ZTO changes nothing in the shop'));
    });
    await step('a parcel waiting in the queue', async () => {
        zto.add(C(21), { phone: '0971231234', cod: 7 }); await mode('Parcel'); await scan(p, C(21));
        check(await until(() => p.evaluate((c) => ((window.scanQueueState || {}).rows || []).some((r) => r.code === c && r.state === 'found'), C(21)), 10000), n('it waits in the queue with its number'), await toasts(p));
        await mode('Phone'); zto.down = true; await scan(p, C(21)); const r = await says(C(21), (v) => v.t.includes('0971231234') && v.t.includes('📥')); check(r[0], n('show number says it waits in the queue'), r); zto.down = false;
    });
    await step('the ZTO key is locked after a restart', async () => {
        await p.evaluate(() => { try { window.securityState.lookupSecretKey = null; } catch {} }); await call(s, 'switchAppPage', 'entry'); await mode('Phone'); zto.add(C(31), { phone: '0975550001' }); zto.add(C(32), { phone: '0975550002' });
        await scan(p, C(31)); const asked = await until(async () => await visible(s, 'pinModal'), 6000); const v = await now(); console.log('note  ' + n('locked: ') + asked + ' ' + JSON.stringify(v));
        if (asked) {
            await sleep(400); await p.evaluate(() => { [...document.querySelectorAll('#pinModal .btn-cancel')][0].setAttribute('data-lab', 'no'); }); await tap(s, '[data-lab=no]'); await sleep(400); const c1 = await now(); check(/🔒/.test(c1.t) && !(await visible(s, 'pinModal')), n('PIN given up: the card says the lookup is locked'), c1);
            await scan(p, C(32)); check(await until(() => visible(s, 'pinModal'), 6000), n('the next scan asks the PIN again'), await now()); await sleep(400); await p.fill('#securityPinInput', PIN); await tap(s, '#pinConfirmBtn');
            const r = await says(C(32), (x) => x.t.includes('0975550002'), 9000); check(r[0], n('after the PIN the number comes by itself'), r); check(!JSON.stringify(await now()).includes('0975550001'), n('the scan given up is not searched behind the back'), await now());
        }
    });
    await step('sign out while ZTO is slow', async () => {
        zto.add(C(41), { phone: '0976660001' }); zto.delay = 1800; await scan(p, C(41)); await says(C(41), (v) => v.cls === 'is-wait', 1500);
        await call(s, 'logoutApp'); check(await until(() => visible(s, 'loginModal'), 9000), n('signed out')); await sleep(2600); zto.delay = 0;
        check(!(await now()), n('no number of the old account stays on the page'), await now());
        await p.fill('#loginEmailInput', s.user); await p.fill('#loginPasswordInput', 'pass-' + s.user + '-1'); await tap(s, '#loginBtn'); check(await until(() => p.evaluate(() => window.firebaseState.isDatabaseConnected && window.firebaseState.isDatabaseInitialized), 30000), n('signed in again'));
    });
    await step('health check', async () => {
        const list = () => p.evaluate(() => [...document.querySelectorAll('#healthCheckList > *')].map((x) => x.className.replace(/\s+/g, ' ') + ' | ' + x.innerText.replace(/\s+/g, ' ')));
        await call(s, 'openHealthCheck'); check(await until(() => visible(s, 'healthCheckModal'), 5000), n('🩺 opens')); await until(async () => { const l = await list(); return l.length > 5 && !l.some((x) => /កំពុង(ពិនិត្យ|ផ្ទៀង)/.test(x)); }, 20000);
        const good = await list(); if (process.env.LAB_VERBOSE) console.log(good.join('\n')); check(good.length >= 6, n('it lists the rows'), good); await pic('3-health');
        check(good.some((x) => /Supabase/.test(x) && /health-(row-)?ok|is-ok| ok/.test(x)), n('the server row is green'), good);
        await call(s, 'closeModal', 'healthCheckModal'); world.fake.setMode('down'); await until(() => p.evaluate(() => !window.firebaseState.isDatabaseConnected), 40000); await call(s, 'openHealthCheck'); await sleep(9000); const bad = await list(); if (process.env.LAB_VERBOSE) console.log(bad.join('\n'));
        check(!bad.some((x) => /Server Supabase|Supabase/.test(x) && /ភ្ជាប់ ហើយទិន្នន័យមកដល់គ្រប់ផ្នែក/.test(x)), n('without internet the server row is not green'), bad); await pic('4-health-down');
        const adv = await p.evaluate(() => { const a = document.querySelector('#healthCheckModal .health-advice, #healthAdviceBox, [id^=healthAdvice]'); return a ? a.innerText.replace(/\s+/g, ' ').slice(0, 300) : ''; }); console.log('note  ' + n('advice without internet: ') + adv);
        world.fake.setMode('ok'); await until(() => p.evaluate(() => window.firebaseState.isDatabaseConnected), 60000); await sleep(600); if (!await p.locator('#healthRecheckBtn').isDisabled()) await tap(s, '#healthRecheckBtn');
        check(await until(async () => (await list()).some((x) => /ភ្ជាប់ ហើយទិន្នន័យមកដល់គ្រប់ផ្នែក/.test(x)), 45000), n('internet is back: the row turns green by itself or by the button'), await list());
        await call(s, 'closeModal', 'healthCheckModal');
    });
    await s.ctx.close();
}
console.log('TOTAL pass=' + pass + ' fail=' + fail); await stopWorld(); process.exit(fail ? 1 : 0);
