// Temporary QA lab: Config -> «QR from a picture». A clean QR, a photo of a QR, a tiny one, a wrong one, no QR, a broken file, the window closed while it reads. Never merged.
import { createRequire } from 'node:module';
import path from 'node:path';
import { modals, press, shot, toasts, open, closeAll, url } from './kit.mjs';
import { REPO, sleep, until } from './world.mjs';
const require = createRequire(import.meta.url); const qrcode = require(path.join(REPO, 'ZoeKeyGen/qrcode.js'));
const DEVS = (process.env.LAB_DEVICES || ({ webkit: 'iphone,pc-safari', firefox: 'pc-firefox' })[process.env.LAB_ENGINE] || 'android,pc-chrome').split(/[,;]/); let pass = 0, fail = 0; const PIN = '482915';
const ok = (c, name, info) => { if (c) { pass++; console.log('ok    ' + name); } else { fail++; console.log('FAIL  ' + name + ' :: ' + (JSON.stringify(info) || '').slice(0, 900)); } return c; };
const site = 'https://zoew.example.app/'; const link = (o) => site + '#setup=' + encodeURIComponent(Buffer.from(JSON.stringify(o), 'utf8').toString('base64'));
const FB = (n) => ({ apiKey: 'AIzaSyLabLabLabLabLabLabLabLabLabLab' + n, authDomain: 'shop-' + n + '.firebaseapp.com', databaseURL: 'https://shop-' + n + '-default-rtdb.asia-southeast1.firebasedatabase.app', projectId: 'shop-' + n, storageBucket: 'shop-' + n + '.appspot.com', messagingSenderId: '123456789012', appId: '1:123456789012:web:abcdef0123456789' });
const SB = (n) => ({ supabaseUrl: 'https://shop' + n + 'abcdefghijklmn.supabase.co', supabaseKey: 'sb_publishable_' + 'k'.repeat(31) + n, invite: 'ABCD-ABCD-ABCD-ABCD-ABCD' });
const dots = (text, level) => { const q = qrcode(0, level); q.addData(text); q.make(); const n = q.getModuleCount(); return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (q.isDark(i, j) ? 1 : 0))); };
// a picture of the code: how wide it is, where, how turned, how dark and how noisy
const picture = (p, m, o = {}) => p.evaluate(([dots, w, h, size, x, y, turn, dark, noise, type, quality]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = noise ? '#c9bfae' : '#fff'; g.fillRect(0, 0, w, h); if (dots) { const n = dots.length; const k = size / (n + 8); g.translate(w * x, h * y); g.rotate(turn * Math.PI / 180); g.fillStyle = '#fff'; g.fillRect(-size / 2, -size / 2, size, size); g.fillStyle = '#111'; const e = noise ? 0.4 : 0; dots.forEach((r, i) => r.forEach((d, j) => { if (d) g.fillRect(-size / 2 + (j + 4) * k - e, -size / 2 + (i + 4) * k - e, k + e, k + e); })); g.setTransform(1, 0, 0, 1, 0, 0); } if (dark) { g.fillStyle = 'rgba(0,0,0,' + dark + ')'; g.fillRect(0, 0, w, h); } for (let i = 0; i < noise * 400; i++) { g.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,.25)' : 'rgba(0,0,0,.25)'; g.fillRect(Math.random() * w, Math.random() * h, 3, 3); } return c.toDataURL(type, quality).split(',')[1]; }, [m, o.w || 900, o.h || 900, o.size || 760, o.x || 0.5, o.y || 0.5, o.turn || 0, o.dark || 0, o.noise || 0, o.type || 'image/png', o.quality || 0.8]).then((b) => Buffer.from(b, 'base64'));
for (const d of DEVS) {
    const s = await open(d, { rows: 4 }); const p = s.page; const n = (x) => d + ' | ' + x; const conf = () => p.evaluate(() => localStorage.getItem('zoew_firebase_config') || '');
    const openConfig = async () => { await p.evaluate(() => window.checkPinAndOpenConfig()); await sleep(450); const m = await modals(p); if (m.includes('pinSetupModal')) { await p.fill('#newSecurityPinInput', PIN); await p.fill('#confirmSecurityPinInput', PIN); await press(s, '#pinSetupSaveBtn'); } else if (m.includes('pinModal')) { await p.fill('#securityPinInput', PIN); await press(s, '#pinConfirmBtn'); } return until(async () => (await modals(p)).includes('configModal'), 6000); };
    const give = async (buffer, name = 'qr.png', mimeType = 'image/png') => { await until(async () => !(await toasts(p)).some((x) => /QR|Setup Link/.test(x)), 9000); await p.setInputFiles('#configQrImageInput', { name, mimeType, buffer }); };
    const says = (t, ms = 9000) => until(async () => (await toasts(p)).some((x) => x.includes(t)), ms);
    try {
        const cases = [['a clean picture · Firebase shop', FB(1), 'M', {}], ['a clean picture · Supabase shop with an invitation', SB(2), 'M', {}], ['a photo: turned 12°, dark, noisy', FB(3), 'M', { w: 3000, h: 4000, size: 1500, turn: 12, dark: 0.35, noise: 6, type: 'image/jpeg', quality: 0.7 }], ['a photo: the code is a third of the picture', SB(4), 'M', { w: 3000, h: 4000, size: 1100, x: 0.35, y: 0.3, noise: 4, type: 'image/jpeg', quality: 0.7 }], ['a screenshot of a phone', FB(5), 'L', { w: 1080, h: 2400, size: 640, y: 0.42 }], ['turned 90°', SB(6), 'M', { turn: 90 }], ['upside down', FB(7), 'M', { turn: 180 }]];
        for (const [what, o, level, look] of cases) {
            if (!ok(await openConfig(), n(what + ': Config opens'), await modals(p))) continue; const want = new URL(o.supabaseUrl || o.databaseURL).host; await give(await picture(p, dots(link(o), level), look), look.type ? 'photo.jpg' : 'qr.png', look.type || 'image/png');
            ok(await until(async () => (await conf()).includes(want), 12000), n(what + ': read and saved'), [await toasts(p), await modals(p), (await conf()).slice(0, 160)]); ok(await says('ត្រឹមត្រូវ', 3000), n(what + ': says so'), await toasts(p)); await sleep(700); for (let i = 0; i < 5 && (await modals(p)).length; i++) { await p.keyboard.press('Escape'); await sleep(260); }
        }
        const before = await conf(); ok(await openConfig(), n('Config opens again'), await modals(p));
        for (const [what, make, name, type, say] of [
            ['a picture without a code', () => picture(p, null, { noise: 3 }), 'cat.png', 'image/png', 'រកមិនឃើញ QR'],
            ['the code of a web page', () => picture(p, dots('https://www.example.com/menu?table=4', 'M')), 'menu.png', 'image/png', 'មិនមែនជា Setup Link'],
            ['a parcel number', () => picture(p, dots('771234567890123', 'M')), 'parcel.png', 'image/png', 'មិនមែនជា Setup Link'],
            ['a setup link cut short', () => picture(p, dots(link(FB(8)).slice(0, 180), 'M')), 'cut.png', 'image/png', 'មិនត្រឹមត្រូវ'],
            ['a file that is not a picture', async () => Buffer.from('hello, not a picture'), 'note.png', 'image/png', 'រកមិនឃើញ QR'],
            ['an empty file', async () => Buffer.alloc(0), 'empty.png', 'image/png', 'រកមិនឃើញ QR'],
            ['half of a jpeg', async () => { const b = await picture(p, dots(link(FB(9)), 'M'), { type: 'image/jpeg' }); return b.subarray(0, 700); }, 'half.jpg', 'image/jpeg', 'QR']]) {
            await give(await make(), name, type); const got = await says(say); ok(got && (await conf()) === before && (await modals(p)).includes('configModal'), n(what + ': told, nothing changed'), [await toasts(p), await modals(p)]); await sleep(300);
        }
        // the same file twice in a row must be read twice
        const web = await picture(p, dots('https://www.example.com/again', 'M')); await give(web, 'same.png'); const one = await says('មិនមែនជា Setup Link'); await sleep(200); await give(web, 'same.png'); ok(one && await says('មិនមែនជា Setup Link'), n('the same picture twice is read twice'), await toasts(p));
        // Config closed while the picture is still being read
        const late = await picture(p, dots(link(FB(10)), 'M'), { w: 3000, h: 4000, size: 1500, type: 'image/jpeg' }); await give(late, 'late.jpg', 'image/jpeg'); await p.evaluate(() => window.closeModal('configModal')); await sleep(2500); ok((await conf()) === before, n('window closed while it reads: nothing is saved'), (await conf()).slice(0, 200));
        ok(!s.errors.filter((e) => !/ResizeObserver|localStorage|insecure|reading 'update'/.test(e)).length, n('no program error'), s.errors.slice(0, 4)); if (process.env.LAB_SHOTS) await shot(p, process.env.LAB_SHOTS + '/qrpic-' + d + '.png').catch(() => {});
    } catch (e) { fail++; console.log('FAIL  ' + n('threw') + ' :: ' + String(e.message).split('\n').slice(0, 3).join(' | ')); }
    await s.ctx.close();
}
console.log('TOTAL qrpic pass=' + pass + ' fail=' + fail); await Promise.race([closeAll(), sleep(6000)]); process.exit(fail ? 1 : 0);
