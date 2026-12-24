let chromium;
try { chromium = require('playwright-core').chromium; } catch (e) {
    console.log('SKIP — ត្រូវការ playwright-core (npm i playwright-core)');
    process.exit(0);
}
const CHROME = process.env.LAYOUT_CHROME || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
const fs = require('fs');
const http = require('http');
const path = require('path');
if (!fs.existsSync(CHROME)) { console.log('SKIP — រកមិនឃើញ Chromium'); process.exit(0); }

const ROOT = process.env.LAYOUT_APP_DIR || path.join(__dirname, '../..');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' };
// ⛔ តំបន់ ៤៣០–៩៩១px ធ្លាប់ **គ្មានការវាស់សោះ** ក្រៅពី 768 ➜ ថេប្លេត
// iPad Pro (834) និងទូរស័ព្ទបង្វិលទទឹង (932×430 — កម្ពស់តូចជាងគេ) មិនដែល
// ត្រូវពិនិត្យ។ ទំហំបង្វិលទទឹងសំខាន់បំផុត ព្រោះកម្ពស់ត្រឹម 430px ជាកន្លែង
// ដែលការលើសបញ្ឈរលេចមុនគេ។
const SIZES = [{ w: 320, h: 568 }, { w: 360, h: 640 }, { w: 412, h: 780 }, { w: 768, h: 1024 },
               { w: 834, h: 1112 }, { w: 932, h: 430 }, { w: 1280, h: 800 }, { w: 1440, h: 900 }];

// Setup Link ប្រវែងពិត ៖ Config Firebase ពេញ ➜ QR ធំ (ទំហំដែលអតិថិជនពិតទទួល)
const QR_PROBE = {
    base: 'https://zoew-shop.netlify.app',
    config: JSON.stringify({ apiKey: 'AIza' + 'Sy' + 'x'.repeat(33), authDomain: 'zoe-shop-123.firebaseapp.com',
        databaseURL: 'https://zoe-shop-123-default-rtdb.asia-southeast1.firebasedatabase.app', projectId: 'zoe-shop-123',
        storageBucket: 'zoe-shop-123.appspot.com', messagingSenderId: '123456789012', appId: '1:123456789012:web:' + 'a'.repeat(22) }),
    inviteLink: 'https://zoew-shop.netlify.app/?setup=' + Buffer.from(JSON.stringify({ supabaseUrl: 'https://abcdefghijklmnopqrst.supabase.co',
        supabaseKey: 'sb_publishable_' + 'k'.repeat(30), invite: 'ABCD-EFGH-IJKL-MNOP-QRST' })).toString('base64')
};
const QR_PROBE_TEXT = QR_PROBE.base + '/?setup=' + Buffer.from(QR_PROBE.config).toString('base64') + 'x'.repeat(120);

let pass = 0, fail = 0;
const ok = (n) => { console.log('  ok    ' + n); pass++; };
const bad = (n, d) => { console.log('  FAIL  ' + n + (d ? '\n        ' + d : '')); fail++; };
const check = (c, n, d) => (c ? ok(n) : bad(n, d));

function serve(dir) {
    return new Promise((res) => {
        const s = http.createServer((req, rsp) => {
            let p = decodeURIComponent(req.url.split('?')[0]);
            if (p === '/') p = '/index.html';
            const f = path.join(dir, p);
            if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404); return rsp.end(); }
            rsp.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'text/plain' });
            rsp.end(fs.readFileSync(f));
        });
        s.listen(0, '127.0.0.1', () => res(s));
    });
}

// ធាតុដែលមានហេតុផលឲ្យលើសទទឹង (តារាង/ដុំកូដ ដែលមាន overflow-x ផ្ទាល់ខ្លួន)
const ALLOW_OVERFLOW = /^(TABLE|PRE|CODE)$/;

// ⛔ តារាងរបាយការណ៍ខែត្រូវសាងដោយ JS ➜ ការផ្ទុក `index.html` ស្ងាត់ៗ **មិនដែល
// ឃើញវាសោះ** ➜ ការបំបែក CSS របស់វារស់នៅក្រៅការវាស់។ វាស់បាន (2.30.0) ៖
// `.mrep-table{width:100%}` ចាក់តារាងឲ្យស្មើកន្សោម ➜ `white-space:nowrap`
// ធ្វើឲ្យអត្ថបទ **ហៀរចេញក្រៅក្រឡា ជាន់លើគ្នា** ជំនួសការរមូរផ្តេក ➜ លេខលុយ
// អានមិនចេញ ខណៈ «modal សមនឹងអេក្រង់» នៅ **បៃតង** (ក្រឡាមិនលើសអេក្រង់ទេ)។
// ➜ ត្រូវចាក់ជួរដេកសាកល្បងចូល រួចវាស់ការហៀរ **ក្នុងមួយក្រឡា**។
function reportHeaders(root) {
    const f = path.join(root, 'ZoeW', 'app.js');
    if (!fs.existsSync(f)) return [];
    const m = /const MONTHLY_REPORT_HEADERS = \[([\s\S]*?)\];/.exec(fs.readFileSync(f, 'utf8'));
    if (!m) return [];
    return (m[1].match(/'([^']*)'/g) || []).map((x) => x.slice(1, -1));
}

// ⛔ ការអះអាង «គ្មានធាតុលើសអេក្រង់» ជាការអះអាង **ម្ខាង** — App ដែលនៅជាជួរឈរ
// ទទឹងទូរស័ព្ទលើកុំព្យូទ័រ ក៏ជាប់ដែរ។ ការត្រួតពិនិត្យខាងក្រោមជាខាងទីពីរ៖
// លើអេក្រង់ធំ layout ត្រូវ **ប្រើកន្លែងពិត** និង **បត់ទៅជាជួរឈរច្រើន**។
// (ZoeKeyGen ធ្លាប់នៅ 780px ជាមួយកាតជង់តែជួរតែមួយរហូតដល់កំណែ 2.16.0។)
const DESKTOP_MIN_CONTAINER = 900;
const DESKTOP = {
    ZoeW: { container: '.app-pages', card: '.app-card', reveal: [], hide: [] },
    // ZoeKeyGen ជាផ្ទាំង (Tab) ៖ ផ្ទាំងដើមបង្ហាញ ➜ ជួរឈរ desktop = របារចំហៀង (`.kg-tabbar`) ក្បែរខ្លឹមសារ + ប្រអប់ទំព័រដើម (`.kg-tile`) ក្បែរគ្នា
    ZoeKeyGen: { container: '.app-container', card: '.kg-tabbar, .kg-tile', reveal: ['#appContainer'], hide: [] },
};

const cardRowsAt = (page, cfg) => page.evaluate((c) => {
    document.querySelectorAll('.modal').forEach((m) => { m.style.display = 'none'; });
    c.reveal.forEach((sel) => document.querySelectorAll(sel).forEach((el) => el.classList.remove('hidden')));
    c.hide.forEach((sel) => document.querySelectorAll(sel).forEach((el) => { el.style.display = 'none'; }));
    const host = document.querySelector(c.container);
    const cards = Array.from(document.querySelectorAll(c.card)).filter((el) => el.getBoundingClientRect().width > 0);
    const tops = new Set(cards.map((el) => Math.round(el.getBoundingClientRect().top)));
    return { width: host ? Math.round(host.getBoundingClientRect().width) : 0, cards: cards.length, rows: tops.size };
}, cfg);

// ⛔ ជួរប្រវត្តិមានទិន្នន័យ (របាយការណ៍ម្ចាស់គម្រោង ៖ «ប៊ូតុង ខល នៅពីលើ កញ្ចប់សរុប»)។ ការវាស់ខាងលើផ្ទុក App **ទទេ**
// ➜ ជួរដេកមិនដែលត្រូវវាស់ ៖ ប៊ូតុងសកម្មភាព (`white-space: nowrap`) ហៀរចេញពីក្រឡារបស់វា ហើយជាន់ «កញ្ចប់សរុប»
// (22×21px នៅ 320) · ស្លាកលេខរៀង (`min-width: 20px` ក្នុងជួរឈរ 6%) ជាន់លេខទូរស័ព្ទ ១–៤px ពេលលេខ ៣ ខ្ទង់។
// វាស់ដូចម្រាមដៃ ៖ `elementFromPoint` លើគែម «កញ្ចប់សរុប» និងកណ្តាលប៊ូតុងនីមួយៗ ត្រូវឃើញធាតុនោះផ្ទាល់ · ការចុចពិត
// (Playwright បដិសេធពេលធាតុផ្សេងបាំង) ➜ ប្រអប់បញ្ជីកញ្ចប់ · ប្រភពកញ្ចប់ (`origins`) ៖ នៅក្នុងក្រឡា · មិនជាន់ធាតុជិតខាង ·
// មិនពង្រីកជួរឈរ · អត្ថបទវែងកាត់ (…)។ ⛔ ទទឹង ≥992 ៖ ប៊ូតុងហៀរចេញពីក្រឡាខ្លួនចូលកន្លែងទំនេរ (មានតាំងពីមុន ·
// គ្មានការជាន់) ➜ អះអាង «មិនជាន់» គ្រប់ទទឹង តែ «នៅក្នុងក្រឡាខ្លួន» សម្រាប់ទូរស័ព្ទ (< 700)។
const HISTORY_ROW_WIDTHS = [320, 340, 360, 375, 390, 412, 430, 480, 600, 699, 700, 768, 991, 992, 1024, 1100, 1280];
const HISTORY_ROW_PROBE = async (big) => {
    const day = '2026-10-06';
    const LONG = 'សាខាផ្សេងទៀតដែលមិនមែនចិន ឬវៀតណាម ផ្លូវលេខ ២៧១ សង្កាត់ទួលទំពូង ខណ្ឌចំការមន ភ្នំពេញ';
    const mk = (id, extra, origins) => Object.assign({ id, phone: '0960007345', scanDate: day, time: '09:00:00 (' + day + ')',
        createdAt: Date.now(), cod: 3, dod: 0, count: 3, isClosed: false,
        barcodes: [1, 2, 3].map((j) => ({ code: 'ZT' + id + '00' + j, cod: 1, dod: 0, isClosed: false })) }, extra, origins ? { origins } : {});
    const kinds = [
        ['A', { dod: 2.5, barcodes: [1, 2, 3].map((j) => ({ code: 'ZTA00' + j, cod: 1, dod: j === 1 ? 2.5 : 0, isClosed: false })) }, null],
        ['B', { cod: 1234.56, barcodes: [1, 2, 3].map((j) => ({ code: 'ZTB00' + j, cod: j === 1 ? 1232.56 : 1, dod: 0, isClosed: false })) },
            { ZTB001: 'ZTO ឃ្លាំងក្វាងចូវអន្តរជាតិ', ZTB002: 'ZTO ឃ្លាំងក្វាងចូវអន្តរជាតិ' }],
        ['C', { isCalled: true }, { ZTC001: 'Shopee SHPE' }],
        ['D', { isCalled: true, isClosed: true }, { ZTD001: 'Shopee SHPE', ZTD002: 'ZTO ឃ្លាំងក្វាងចូវអន្តរជាតិ' }],
        ['E', { isCalled: true, callMark: 'wrong-number' }, { ZTE001: LONG }],
        ['F', { isCalled: true, callMark: 'no-answer', cod: 987.65, dod: 245.5, barcodes: [1, 2, 3].map((j) => ({ code: 'ZTF00' + j, cod: j === 1 ? 985.65 : 1, dod: j === 2 ? 245.5 : 0, isClosed: false })) },
            { ZTF001: 'ZTO ឃ្លាំងក្វាងចូវអន្តរជាតិ' }]
    ];
    const extra = big ? Array.from({ length: 114 }, (_, i) => mk('G' + i, i % 3 ? {} : { isCalled: true, callMark: i % 2 ? 'no-answer' : 'wrong-number' }, null)) : [];
    const plain = kinds.map(([id, x]) => mk(id, x, null)).concat(extra);
    const rich = kinds.map(([id, x, o]) => mk(id, x, o)).concat(extra);
    const R = (el) => el.getBoundingClientRect();
    const cut = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const paint = async (items) => {
        window.scanHistory = items;
        renderHistory(items, 'layout-' + Math.random());
        await new Promise((r) => setTimeout(r, 150));
        document.querySelectorAll('.modal').forEach((m) => { m.style.display = 'none'; });
        return Array.from(document.querySelectorAll('#historyTableBody tr[data-id]'));
    };
    const widthsOf = (rows) => rows.map((tr) => Array.from(tr.children).map((td) => Math.round(R(td).width)).join(','));
    const contentBox = (el) => {
        const r = R(el), cs = getComputedStyle(el);
        return { left: r.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft), right: r.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight) };
    };
    const textBoxes = (el) => { const rg = document.createRange(); rg.selectNodeContents(el); return Array.from(rg.getClientRects()).filter((q) => q.width > 0.5); };
    const lineSkew = (cell, boxes) => {
        const box = contentBox(cell);
        const lines = new Map();
        boxes.forEach((q) => {
            const key = Math.round((q.top + q.bottom) / 2);
            const near = Array.from(lines.keys()).find((k) => Math.abs(k - key) <= 3);
            const at = near === undefined ? key : near;
            const line = lines.get(at) || { left: Infinity, right: -Infinity };
            line.left = Math.min(line.left, q.left);
            line.right = Math.max(line.right, q.right);
            lines.set(at, line);
        });
        if (!lines.size) return Infinity;
        return Math.max(...Array.from(lines.values()).map((l) => Math.abs((l.left - box.left) - (box.right - l.right))));
    };
    const rowSkew = (cell, boxes) => {
        const box = contentBox(cell);
        const groups = [];
        boxes.slice().sort((a, b) => a.top - b.top).forEach((q) => {
            const g = groups.find((x) => Math.min(x.bottom, q.bottom) - Math.max(x.top, q.top) > 0.5);
            if (g) { g.left = Math.min(g.left, q.left); g.right = Math.max(g.right, q.right); g.top = Math.min(g.top, q.top); g.bottom = Math.max(g.bottom, q.bottom); }
            else groups.push({ left: q.left, right: q.right, top: q.top, bottom: q.bottom });
        });
        if (!groups.length) return Infinity;
        return Math.max(...groups.map((l) => Math.abs((l.left - box.left) - (box.right - l.right))));
    };
    const plainRows = await paint(plain);
    const plainWidths = widthsOf(plainRows);
    const plainHeights = plainRows.map((tr) => R(tr).height);
    const rows = await paint(rich);
    const head = document.querySelector('.history-table thead th:nth-child(3)');
    const out = { rows: rows.length, oldButtons: document.querySelectorAll('#historyTableBody .btn-view-list').length,
        widthsChanged: widthsOf(rows).filter((w, i) => w !== plainWidths[i]).length, rowList: [],
        headText: head ? head.textContent : null, headSkew: head ? Math.round(lineSkew(head, textBoxes(head)) * 10) / 10 : null,
        colSkew: head ? Math.round(Math.abs((R(head).left + R(head).right) / 2 - (R(head.parentElement).left + R(head.parentElement).right) / 2) * 10) / 10 : null };
    const limit = big ? Math.min(rows.length, 12) : rows.length;
    for (let i = 0; i < limit; i++) {
        const tr = rows[i];
        tr.scrollIntoView({ block: 'center' });
        await frame();
        const hitsSelf = (el, x, y) => { const h = document.elementFromPoint(x, y); return !!h && (h === el || el.contains(h)); };
        const [numTd, custTd, priceTd, actTd] = Array.from(tr.children);
        const badge = priceTd.querySelector('.count-badge');
        const b = R(badge);
        const btns = Array.from(actTd.querySelectorAll('.action-group > *'));
        const priceEls = Array.from(priceTd.querySelectorAll('*')).filter((e) => !e.children.length || e.matches('.count-badge, .locker-badge'));
        const custLeaves = Array.from(custTd.querySelectorAll('*')).filter((e) => !e.children.length);
        const mark = numTd.querySelector('.row-num-mark');
        const range = document.createRange();
        range.selectNodeContents(numTd);
        const numBox = mark ? R(mark) : range.getBoundingClientRect();
        const chip = custTd.querySelector('.origin-chip');
        const row = {
            id: tr.dataset.id,
            badgeTag: badge.tagName,
            badgeClear: [b.left + 2, (b.left + b.right) / 2, b.right - 2].every((x) => hitsSelf(badge, x, (b.top + b.bottom) / 2)),
            buttonsClear: btns.every((x) => { const q = R(x); return hitsSelf(x, (q.left + q.right) / 2, (q.top + q.bottom) / 2); }),
            buttonsHitPrice: btns.some((x) => priceEls.some((e) => cut(R(x), R(e)))),
            buttonsInCell: btns.every((x) => R(x).left >= R(actTd).left - 0.5 && R(x).right <= R(actTd).right + 0.5),
            buttonsOneLine: new Set(btns.map((x) => Math.round(R(x).top))).size === 1,
            buttonPad: btns.map((x) => { const cs = getComputedStyle(x); return cs.paddingLeft + '/' + cs.paddingRight + '/' + Math.round(R(x).height); }).join(' '),
            buttonsFull: btns.length > 0 && btns.every((x) => { const cs = getComputedStyle(x); return cs.paddingLeft === '10px' && cs.paddingRight === '10px' && R(x).height >= 37.5; }),
            priceInCell: Array.from(priceTd.querySelectorAll('.price-stack *')).every((e) => { const q = R(e); return q.width < 0.5 || (q.left >= R(priceTd).left - 0.5 && q.right <= R(priceTd).right + 0.5); })
                && Array.from(priceTd.querySelectorAll('.price-figures > *')).flatMap(textBoxes).every((q) => q.left >= R(priceTd).left - 0.5 && q.right <= R(priceTd).right + 0.5),
            moneyWhole: Array.from(priceTd.querySelectorAll('.price-figures strong')).every((e) => new Set(Array.from(e.getClientRects()).map((q) => Math.round((q.top + q.bottom) / 2))).size === 1),
            bigMoney: /1234\.56|987\.65/.test(priceTd.textContent),
            priceSkew: Math.round(Math.max(
                rowSkew(priceTd, Array.from(priceTd.querySelectorAll('.price-stack > *')).map(R)),
                ...Array.from(priceTd.querySelectorAll('.price-figures')).map((f) => lineSkew(f, Array.from(f.children).flatMap(textBoxes)))) * 10) / 10,
            fixPhone: !!actTd.querySelector('.fix-phone-btn'),
            numberHitsCustomer: custLeaves.some((e) => cut(numBox, R(e))),
            grew: Math.round(R(tr).height - plainHeights[i])
        };
        if (chip) {
            const c = R(chip);
            const text = chip.querySelector('.origin-chip-text');
            const line = chip.closest('.origin-line');
            const siblings = Array.from(line.parentElement.children).filter((e) => e !== line);
            row.chip = {
                text: chip.textContent,
                inCell: c.left >= R(custTd).left - 0.5 && c.right <= R(custTd).right + 0.5,
                hitsSibling: siblings.some((e) => cut(c, R(e))),
                cut: text.scrollWidth > text.clientWidth + 1,
                oneLine: Math.round(Math.max(...siblings.map((e) => R(e).height), R(line).height)
                    + (parseFloat(getComputedStyle(line.parentElement).rowGap) || 0))
            };
        }
        out.rowList.push(row);
    }
    return out;
};

// ⛔ UI-7 ៖ ប្រអប់ PIN លើកុំព្យូទ័រ ៖ បើក ➜ cursor នៅក្នុងវាល PIN · វាយ + Enter ➜ ផ្ទៀងផ្ទាត់ (ដូចប៊ូតុង) · ទូរស័ព្ទ (UA) ➜ មិន focus ស្វ័យប្រវត្តិ
//    (keyboard មិនលោតឡើងគ្របប៊ូតុងក្រយៅដៃ)។ ទំព័រស្រស់ (app-lock-test ៖ Chromium ឈប់បញ្ជូន input ពិតក្រោយវដ្តចាកចេញ/ត្រឡប់)។
async function pinEnterSubmits(browser, port) {
    const open = async (ua) => {
        const ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 800 } }, ua ? { userAgent: ua } : {}));
        const page = await ctx.newPage();
        page.on('dialog', (d) => d.dismiss().catch(() => {}));
        await page.route('**', (route) => route.request().url().startsWith('http://127.0.0.1:' + port) ? route.continue() : route.abort());
        await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
        await page.waitForTimeout(800);
        const ready = await page.evaluate(async () => {
            if (typeof requestPinBeforeConfig !== 'function' || typeof hashPin !== 'function') return false;
            localStorage.setItem('zoew_security_pin_hash', await hashPin('246802'));
            window.__pinOk = 0;
            requestPinBeforeConfig(() => { window.__pinOk = 1; }, 'config');
            return true;
        });
        return { ctx, page, ready };
    };
    const desk = await open(null);
    check(desk.ready, 'ZoeW ប្រអប់ PIN ៖ មាន requestPinBeforeConfig · hashPin (audit build)');
    if (desk.ready) {
        const focused = await desk.page.evaluate(() => (document.activeElement || {}).id || '');
        check(focused === 'securityPinInput', '⛔ ZoeW ប្រអប់ PIN ៖ កុំព្យូទ័រ ➜ បើកហើយ cursor នៅក្នុងវាល PIN ភ្លាម', focused);
        await desk.page.fill('#securityPinInput', '246802', { timeout: 6000 });
        await desk.page.press('#securityPinInput', 'Enter', { timeout: 6000 });
        let res = null;
        for (let i = 0; i < 30; i++) {
            await desk.page.waitForTimeout(200);
            res = await desk.page.evaluate(() => ({ ok: window.__pinOk, open: getComputedStyle(document.getElementById('pinModal')).display !== 'none' }));
            if (res.ok) break;
        }
        check(!!res && res.ok === 1 && res.open === false, '⛔ ZoeW ប្រអប់ PIN ៖ វាយ PIN + Enter ➜ ផ្ទៀងផ្ទាត់ ហើយបិទប្រអប់', JSON.stringify(res));
    }
    await desk.ctx.close();
    const phone = await open('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36');
    if (phone.ready) {
        const focused = await phone.page.evaluate(() => (document.activeElement || {}).id || '');
        check(focused !== 'securityPinInput', 'ZoeW ប្រអប់ PIN ៖ ទិសផ្ទុយ ៖ ទូរស័ព្ទ ➜ មិន focus ស្វ័យប្រវត្តិ (keyboard មិនលោត)', focused);
    }
    await phone.ctx.close();
}

// ⛔ តេស្តប្រើប្រចាំថ្ងៃគ្រប់ទំហំ ៖ toast (សារក្រោយស្កេន · រក្សាទុក · បិទ) នៅបាត ២៤px ➜ ជាន់របា Tab ខាងក្រោម (ទូរស័ព្ទ · tablet < ៩៩២) ៖ ស្លាក
//    «📋 ទិន្នន័យ» · «📷 ស្កេន» ត្រូវបាំងរាល់ការស្កេន។ ស្តង់ដារ (snackbar ពីលើ bottom navigation) ➜ toast នៅពីលើរបា Tab (គម្លាត ៤–៣០px) ·
//    ទិសផ្ទុយ ៖ របា Tab លាក់ (`chrome-hidden`) ➜ ចុះដល់ ២៤px · desktop (របា Tab នៅខាងលើ) ➜ ២៤px។ វាស់ `#toastContainer` (toast ថ្មីនៅបាតវា)។
async function toastTabbarLayout(browser, port) {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 900 } });
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    await page.route('**', (route) => route.request().url().startsWith('http://127.0.0.1:' + port) ? route.continue() : route.abort());
    await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(800);
    const ready = await page.evaluate(() => typeof showToast === 'function');
    check(ready, 'ZoeW toast ⟷ របា Tab ៖ មាន showToast (audit build)');
    if (!ready) { await ctx.close(); return; }
    const probe = (text, hide) => page.evaluate(async ({ text, hide }) => {
        if (hide) document.body.classList.add('chrome-hidden');
        showToast('⚠️ ' + text);
        await new Promise((r) => setTimeout(r, 450));
        const found = [...document.querySelectorAll('.toast')].some((t) => t.textContent.indexOf(text) >= 0);
        const box = document.getElementById('toastContainer').getBoundingClientRect();
        const tab = document.getElementById('pageTabBar');
        const tr = tab.getBoundingClientRect();
        const out = { found, bottom: Math.round(box.bottom), tabTop: Math.round(tr.top), tabH: Math.round(tr.height), vh: window.innerHeight,
            bottomBar: tr.height > 20 && tr.top > window.innerHeight / 2 && getComputedStyle(tab).visibility !== 'hidden' };
        if (hide) document.body.classList.remove('chrome-hidden');
        return out;
    }, { text, hide });
    const rows = [];
    for (const [w, h] of [[320, 568], [412, 900], [768, 1024], [932, 430], [1280, 800]]) {
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(250);
        rows.push(Object.assign({ w }, await probe('toast-tab-' + w, false)));
    }
    const phones = rows.filter((r) => r.w < 992);
    check(rows.every((r) => r.found) && phones.length === 4 && phones.every((r) => r.bottomBar),
        'ZoeW toast ⟷ របា Tab ៖ ជាន់អប្បបរមា ៖ toast ពិតបង្ហាញ · របា Tab នៅបាតអេក្រង់ < ៩៩២ (៤ ទំហំ)', JSON.stringify(rows));
    check(phones.every((r) => r.bottom <= r.tabTop - 4 && r.bottom >= r.tabTop - 30),
        '⛔ ZoeW toast ⟷ របា Tab ៖ ទូរស័ព្ទ · tablet ➜ toast នៅពីលើរបា Tab (មិនបាំងស្លាក «ទិន្នន័យ» · «ស្កេន»)', JSON.stringify(phones));
    const desk = rows.find((r) => r.w === 1280);
    check(!!desk && !desk.bottomBar && Math.abs(desk.bottom - (desk.vh - 24)) <= 1,
        'ទិសផ្ទុយ ៖ ZoeW toast ⟷ របា Tab ៖ desktop (របា Tab នៅខាងលើ) ➜ toast បាត ២៤px', JSON.stringify(desk));
    await page.setViewportSize({ width: 412, height: 900 });
    await page.waitForTimeout(250);
    const hidden = await probe('toast-tab-hidden', true);
    check(hidden.found && Math.abs(hidden.bottom - (hidden.vh - 24)) <= 1,
        'ទិសផ្ទុយ ៖ ZoeW toast ⟷ របា Tab ៖ របា Tab លាក់ (`chrome-hidden`) ➜ toast ចុះដល់បាត ២៤px', JSON.stringify(hidden));
    await ctx.close();
}

// ⛔ តេស្តប្រើប្រចាំថ្ងៃ (A124) ៖ ទូរស័ព្ទផ្តេក (កម្ពស់ ៣០០–៤៣០ · Android APK/Chrome · iPhone PWA) ៖ ទំព័រស្កេន «📋 បញ្ចូលច្រើន» · «📁 យក Barcode ពីរូបភាព» ·
//    (របៀបដក) កន្លែងវាយ Barcode នៅក្រោមរបា Tab ពេលទំព័រនៅកំពូល · អូស < ~១០០px ➜ snap proximity ទាញត្រឡប់ ០ (តំបន់ហាម ⛔ មិនប៉ះ) ➜ ចុចមិនបាន។
//    ច្បាប់ ៖ គ្រប់ប៊ូតុង/កន្លែងវាយក្នុង `#entrySideSection` (៤ របៀប) ចុចត្រូវចំកណ្តាលពេល scroll ០ · របា Tab បង្ហាញ · ទិសផ្ទុយ ៖ ទូរស័ព្ទ/tablet បញ្ឈរ ៖ ផ្ទាំងជួរឈរតែមួយ ·
//    រូប Tab នៅលើអក្សរ · ទំព័រទិន្នន័យ ៖ ប៊ូតុងតម្រងនៅចុចបាន · `--tabbar-height` = កម្ពស់របា Tab ពិតក្រោយបង្វិល (toast · កាតបញ្ជីប្រើវា) · ផ្ទៃចុច Tab ≥ ៣២px។
const LANDSCAPE_SCAN_SIZES = [[780, 360], [756, 336], [780, 300], [640, 360], [667, 375], [844, 390], [932, 430]];
async function landscapeScanReach(browser, port) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    await page.route('**', (route) => route.request().url().startsWith('http://127.0.0.1:' + port) ? route.continue() : route.abort());
    await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(900);
    const ready = await page.evaluate(() => ['switchAppPage', 'setEntryScanMode', 'openModalIds', 'closeModal'].every((f) => typeof window[f] === 'function'));
    check(ready, 'ZoeW ផ្តេក ៖ មាន switchAppPage · setEntryScanMode (audit build)');
    if (!ready) { await ctx.close(); return; }
    await page.addStyleTag({ content: '.toast-container { display: none !important; }' });
    const measure = (mode) => page.evaluate(async (mode) => {
        openModalIds().slice().forEach((id) => closeModal(id));
        switchAppPage(mode === 'data' ? 'data' : 'entry');
        if (mode !== 'data') setEntryScanMode(mode);
        await new Promise((r) => setTimeout(r, 250));
        openModalIds().slice().forEach((id) => closeModal(id));
        await new Promise((r) => setTimeout(r, 100));
        const pages = document.getElementById('appPages');
        pages.scrollTop = 0;
        document.body.classList.remove('chrome-hidden');
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        await new Promise((r) => setTimeout(r, 150));
        const vis = (el) => { const cs = getComputedStyle(el); const b = el.getBoundingClientRect(); return cs.visibility !== 'hidden' && cs.display !== 'none' && b.width > 0 && b.height > 0; };
        const side = document.getElementById(mode === 'data' ? 'dataSideSection' : 'entrySideSection');
        const sel = mode === 'data' ? '.filter-btn, #btnFilterToday, #btnFilterYesterday, #btnFilterDayBefore, #btnFilterAll'
            : 'button, input:not([type="file"]):not([type="hidden"]), label.file-upload-btn';
        const ctrls = [...new Set(side.querySelectorAll(sel))].filter(vis);
        const bar = document.getElementById('pageTabBar').getBoundingClientRect();
        const blocked = ctrls.filter((el) => {
            const b = el.getBoundingClientRect();
            const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
            return b.top < 0 || b.bottom > bar.top + 0.5 || !(hit && (hit === el || el.contains(hit)));
        }).map((el) => { const b = el.getBoundingClientRect(); const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
            return (el.id || el.className || el.tagName) + ' [' + Math.round(b.top) + '–' + Math.round(b.bottom) + '] ➜ ' + (hit ? (hit.id || hit.className || hit.tagName) : 'null'); });
        const tabs = [...document.querySelectorAll('#pageTabBar .page-tab')].map((t) => {
            const ico = t.querySelector('.tab-ico').getBoundingClientRect(); const txt = t.lastElementChild.getBoundingClientRect(); const r = t.getBoundingClientRect();
            return { h: Math.round(r.height), stacked: ico.bottom <= txt.top + 1 };
        });
        const cam = side.querySelector('.app-card'), hw = document.getElementById('hardwareScannerBox');
        return { scroll: pages.scrollTop, count: ctrls.length, blocked, barTop: Math.round(bar.top), barH: Math.round(bar.height), vh: innerHeight,
            barVar: document.documentElement.style.getPropertyValue('--tabbar-height') || getComputedStyle(document.documentElement).getPropertyValue('--tabbar-height'),
            tabs, oneColumn: mode === 'data' || !cam || !hw ? null : hw.getBoundingClientRect().top >= cam.getBoundingClientRect().bottom - 1 };
    }, mode);
    const land = [];
    for (const [w, h] of LANDSCAPE_SCAN_SIZES) {
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(400);
        for (const mode of ['parcel', 'locker', 'phone', 'remove', 'data']) land.push(Object.assign({ w, h, mode }, await measure(mode)));
    }
    const portrait = [];
    for (const [w, h] of [[390, 844], [360, 780], [768, 1024]]) {
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(400);
        for (const mode of ['parcel', 'remove']) portrait.push(Object.assign({ w, h, mode }, await measure(mode)));
    }
    await ctx.close();
    const scan = land.filter((r) => r.mode !== 'data');
    const floor = { parcel: 9, locker: 8, phone: 8, remove: 8 };
    check(scan.length === LANDSCAPE_SCAN_SIZES.length * 4 && scan.every((r) => r.count >= floor[r.mode] && r.scroll === 0 && r.barTop > r.vh / 2 && r.barH > 20),
        'ZoeW ផ្តេក ៖ ជាន់អប្បបរមា ៖ ' + LANDSCAPE_SCAN_SIZES.length + ' ទំហំ × ៤ របៀប · ប៊ូតុង/កន្លែងវាយគ្រប់ចំនួន · scroll ០ · របា Tab នៅបាត',
        JSON.stringify(scan.filter((r) => !(r.count >= floor[r.mode] && r.scroll === 0 && r.barTop > r.vh / 2)).map((r) => [r.w, r.h, r.mode, r.count, r.scroll, r.barTop])));
    check(scan.every((r) => r.blocked.length === 0),
        '⛔ ZoeW ផ្តេក (A124) ៖ ទំព័រស្កេន ៖ គ្រប់ប៊ូតុង/កន្លែងវាយ (កញ្ចប់ · Locker · មើលលេខ · ដក) ចុចបានពេលទំព័រនៅកំពូល (មិននៅក្រោមរបា Tab)',
        JSON.stringify(scan.filter((r) => r.blocked.length).map((r) => [r.w + '×' + r.h, r.mode, 'Tab ' + r.barTop, r.blocked])).slice(0, 1400));
    const data = land.filter((r) => r.mode === 'data' && r.h >= 336);
    check(data.length === LANDSCAPE_SCAN_SIZES.length - 1 && data.every((r) => r.count >= 4 && r.blocked.length === 0),
        '⛔ ZoeW ផ្តេក (កម្ពស់ ≥ ៣៣៦) ៖ ទំព័រទិន្នន័យ ៖ ប៊ូតុងតម្រង ៤ ចុចបានពេលទំព័រនៅកំពូល (ផ្ទាំងវែង ៖ ក្រោមនោះរមូរធម្មតា)', JSON.stringify(data.filter((r) => r.count < 4 || r.blocked.length).map((r) => [r.w, r.h, r.count, r.blocked])));
    check(land.every((r) => Math.abs(parseFloat(r.barVar) - r.barH) <= 1),
        '⛔ ZoeW ផ្តេក ៖ `--tabbar-height` = កម្ពស់របា Tab ពិតក្រោយបង្វិល (toast · កាតបញ្ជីវាស់តាមវា)', JSON.stringify(land.filter((r) => Math.abs(parseFloat(r.barVar) - r.barH) > 1).map((r) => [r.w, r.h, r.barVar, r.barH])));
    check(land.every((r) => r.tabs.length === 2 && r.tabs.every((t) => t.h >= 32)),
        'ZoeW ផ្តេក ៖ ផ្ទៃចុច Tab «ទិន្នន័យ» · «ស្កេន» ≥ ៣២px', JSON.stringify(land.filter((r) => !r.tabs.every((t) => t.h >= 32)).map((r) => [r.w, r.h, r.tabs])));
    check(portrait.length === 6 && portrait.every((r) => r.oneColumn === true && r.tabs.length === 2 && r.tabs.every((t) => t.stacked) && r.blocked.length === 0),
        'ទិសផ្ទុយ ៖ ZoeW បញ្ឈរ (៣៩០ · ៣៦០ · ៧៦៨) ៖ ផ្ទាំងស្កេនជួរឈរតែមួយ · រូប Tab នៅលើអក្សរ · ប៊ូតុងចុចបាន',
        JSON.stringify(portrait.filter((r) => !(r.oneColumn === true && r.tabs.every((t) => t.stacked) && r.blocked.length === 0)).map((r) => [r.w, r.h, r.mode, r.oneColumn, r.tabs, r.blocked])));
}

// ⛔ វីដេអូម្ចាស់គម្រោង (iPhone · APK) ៖ «ពេលប្តូរ Paper size កន្លែង print បាត់ទិន្នន័យពី ZoeW ឃើញតែក្រដាស ស» — ទូរស័ព្ទគូរទំព័របោះពុម្ពម្តងទៀតរាល់ការប្តូរក្រដាស
//   ហើយផ្ញើ `beforeprint`/`afterprint` រាល់ការគូរ ➜ Chromium `page.pdf()` ធ្វើដូចគ្នា (ព្រឹត្តិការណ៍ពិត ២ ក្នុងមួយ PDF) ➜ តារាង PDF × ក្រដាស ៧
//   (A4 · A3 · A5 · Letter · Legal · A4 ផ្តេក · 4×6in) តាមលំដាប់ ៖ គ្រប់ PDF មានទិន្នន័យ (DOM + ចំនួនទំព័រ PDF) · ចុច App វិញ ➜ សម្អាត
async function printRelayoutPdf(browser, port) {
    const ctx = await browser.newContext({ viewport: { width: 1047, height: 740 } });
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    await page.route('**', (route) => route.request().url().startsWith('http://127.0.0.1:' + port) ? route.continue() : route.abort());
    await page.addInitScript(() => {
        window.__printEvents = 0;
        window.addEventListener('beforeprint', () => { window.__printEvents++; });
        window.addEventListener('afterprint', () => { window.__printEvents++; });
    });
    await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(800);
    const ready = await page.evaluate(() => typeof beginPdfPrint === 'function' && typeof commitNow === 'function' && typeof uiState === 'object');
    check(ready, 'ZoeW បោះពុម្ព ៖ មាន beginPdfPrint · uiState (audit build)');
    if (!ready) { await ctx.close(); return; }
    const PAPERS = [{ format: 'A4' }, { format: 'A3' }, { format: 'A5' }, { format: 'Letter' }, { format: 'Legal' }, { format: 'A4', landscape: true },
        { width: '4in', height: '6in', name: '4×6in' }];
    await page.evaluate(() => { uiState.pdfExportView = null; commitNow(); });
    const blank = (await page.pdf({ format: 'A4' })).length;
    const n = await page.evaluate(() => {
        window.print = () => {};
        uiState.pdfExportView = { title: 'ZoeW — T', headers: ['ល.រ', 'លេខទូរស័ព្ទ', 'Barcode'],
            rows: Array.from({ length: 80 }, (_, i) => [String(i + 1), '0960' + String(100000 + i), 'ZT77000000' + String(i).padStart(4, '0')]),
            totalRow: { cells: ['សរុប', '', ''], spans: [1, 1, 1] }, footer: 'f' };
        beginPdfPrint('ZoeW_relayout');
        window.__printEvents = 0;
        return document.querySelectorAll('#pdfExportPrintArea tbody tr').length;
    });
    const seen = [];
    for (const paper of PAPERS) {
        const buf = await page.pdf(Object.assign({ printBackground: false }, paper.format ? { format: paper.format, landscape: !!paper.landscape } : { width: paper.width, height: paper.height }));
        const pages = (buf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
        const dom = await page.evaluate(() => document.querySelectorAll('#pdfExportPrintArea tbody tr').length);
        seen.push({ paper: paper.name || paper.format + (paper.landscape ? '↔' : ''), dom, pages, inked: buf.length > blank * 2 });
    }
    const events = await page.evaluate(() => window.__printEvents);
    await page.mouse.click(5, 5);
    const cleared = await page.evaluate(() => ({ view: uiState.pdfExportView === null, nodes: document.querySelectorAll('#pdfExportPrintArea *').length }));
    const broken = seen.filter((x) => x.dom !== n || !x.inked || x.pages < 1);
    check(n >= 80 && seen.length === PAPERS.length && events >= PAPERS.length * 2 && broken.length === 0 && cleared.view && cleared.nodes === 0,
        '⛔ ZoeW បោះពុម្ព ៖ ប្តូរក្រដាស (A4 · A3 · A5 · Letter · Legal · A4 ផ្តេក · 4×6in ៖ beforeprint/afterprint ពិត) ➜ តារាង PDF មានទិន្នន័យគ្រប់ PDF (' + seen.length + ') · ចុច App វិញ ➜ សម្អាត',
        JSON.stringify({ n, events, broken, cleared }));
    await ctx.close();
}

// ⛔ តេស្តប្រើប្រចាំថ្ងៃ ៖ ✖ បិទ ☰/🔔/ប្រអប់ស្កេន (២៨×២៨) តូចជាងគោលដៅចុចស្តង់ដារ ៤៤×៤៤ (Apple HIG ៤៤pt · Material ៤៨dp) ➜ ផ្ទៃចុច ៤៤ ចំកណ្តាល
//    ប៊ូតុង ⛔ រូបរាងមិនប្តូរ ៖ elementFromPoint លើគែម ±២១px និងអង្កត់ទ្រូង ±១៥px (រង្វង់ ៤៤ · ជ្រុងកាតមូលកាត់ជ្រុងការ៉េ) ➜ ប៊ូតុងនោះ ·
//    ទិសផ្ទុយ ៖ ធាតុចុចបានផ្សេងក្នុងស្រទាប់ដដែលនៅទទួលការចុចចំកណ្តាលរបស់វា · ☰ · 🔔 ក្នុង navbar ⛔ មិនពង្រីក (ផ្ទៃចុចជិតបាត navbar ➜ Chromium
//    touch adjustment ទាញការប៉ះចាប់ផ្តើម PTR ក្រោម navbar ទៅប៊ូតុង ➜ PTR លើ APK មិនកេះ ៖ `native:check` ធ្លាក់) ➜ ក្រោមបាតប៊ូតុង ៤px មិនមែនប៊ូតុង។
const TAP_TARGET_STEPS = [['☰', 'openSideDrawer()', ['#sideDrawer .drawer-close']],
    ['🔔', 'openNotifyDrawer()', ['#notifyDrawer .drawer-close']], ['ប្រអប់ស្កេន', "openModalHelper('phoneModal')", ['#phoneModalCloseX']]];
async function tapTargetLayout(browser, port) {
    const rows = [];
    const navbar = [];
    for (const [w, h, mobile] of [[390, 844, true], [320, 568, true], [1280, 800, false]]) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: mobile, isMobile: mobile });
        const page = await ctx.newPage();
        page.on('dialog', (d) => d.dismiss().catch(() => {}));
        await page.route('**', (route) => route.request().url().startsWith('http://127.0.0.1:' + port) ? route.continue() : route.abort());
        await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
        await page.waitForTimeout(900);
        const ready = await page.evaluate(() => ['openSideDrawer', 'closeSideDrawer', 'openNotifyDrawer', 'openModalHelper', 'closeModal', 'openModalIds'].every((f) => typeof window[f] === 'function'));
        if (!ready) { rows.push({ w, ready }); await ctx.close(); continue; }
        for (const [name, open, sels] of TAP_TARGET_STEPS) {
            await page.evaluate((code) => { openModalIds().slice().forEach((id) => closeModal(id)); closeSideDrawer(); if (code) (0, eval)(code); }, open);
            await page.waitForTimeout(450);
            const m = await page.evaluate((sels) => {
                const vis = (el) => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.visibility !== 'hidden' && cs.display !== 'none' && r.width > 0 && r.height > 0; };
                const targets = sels.map((s) => document.querySelector(s)).filter(Boolean);
                const out = targets.map((el) => {
                    const r = el.getBoundingClientRect();
                    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
                    const pts = [[-15, -15], [15, -15], [-15, 15], [15, 15], [0, -21], [0, 21], [-21, 0], [21, 0]];
                    const miss = pts.filter(([dx, dy]) => { const hit = document.elementFromPoint(cx + dx, cy + dy); return !hit || !el.contains(hit); });
                    return { sel: el.id || el.className, size: Math.round(r.width) + '×' + Math.round(r.height), miss: miss.length, missAt: miss.slice(0, 3) };
                });
                const layer = targets[0] ? (targets[0].closest('.modal, .side-drawer') || document.body) : document.body;
                const stolen = [...layer.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea, [role="button"]')]
                    .filter((el) => targets.indexOf(el) === -1 && !targets.some((t) => t.contains(el)) && vis(el))
                    .filter((el) => {
                        const r = el.getBoundingClientRect();
                        const x = Math.min(Math.max(r.left + r.width / 2, 1), window.innerWidth - 2), y = Math.min(Math.max(r.top + r.height / 2, 1), window.innerHeight - 2);
                        const hit = document.elementFromPoint(x, y);
                        return !!hit && targets.some((t) => t.contains(hit));
                    }).map((el) => el.id || el.className || el.tagName);
                return { found: targets.length === sels.length, out, stolen };
            }, sels);
            rows.push(Object.assign({ w, name }, m));
        }
        await page.evaluate(() => { openModalIds().slice().forEach((id) => closeModal(id)); closeSideDrawer(); });
        await page.waitForTimeout(350);
        navbar.push(Object.assign({ w }, await page.evaluate(() => ['navMenuBtn', 'navNotifyBtn'].map((id) => {
            const el = document.getElementById(id);
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.bottom + 4);
            return { id, h: Math.round(r.height), below: !!hit && el.contains(hit) };
        }))));
        await ctx.close();
    }
    check(rows.length === 9 && rows.every((r) => r.found && r.out.every((o) => /^(2[0-9]|3[0-9])×/.test(o.size))),
        'ZoeW គោលដៅចុច ៖ ជាន់អប្បបរមា ៖ ✖ ☰ · ✖ 🔔 · ✖ ប្រអប់ស្កេន បង្ហាញ (៣ ទំហំ) · រូបរាងតូចដដែល (២០–៣៩px)', JSON.stringify(rows.filter((r) => !r.found || !r.out).slice(0, 4)));
    check(navbar.length === 3 && navbar.every((n) => [0, 1].every((i) => n[i] && n[i].h >= 20 && !n[i].below)),
        'ទិសផ្ទុយ ៖ ZoeW គោលដៅចុច ៖ ☰ · 🔔 ក្នុង navbar មិនពង្រីកចុះក្រោម (ក្រោមបាតប៊ូតុង ៤px មិនមែនប៊ូតុង ៖ PTR ចាប់ផ្តើមក្រោម navbar)', JSON.stringify(navbar));
    check(rows.every((r) => r.out && r.out.every((o) => o.miss === 0)),
        '⛔ ZoeW គោលដៅចុច ៖ ✖ ➜ ផ្ទៃចុច ៤៤ (គែម ±២១px · អង្កត់ទ្រូង ±១៥px ពីកណ្តាលចុចត្រូវប៊ូតុង) ទូរស័ព្ទ ៣៩០ · ៣២០ · desktop',
        JSON.stringify(rows.filter((r) => r.out && r.out.some((o) => o.miss)).map((r) => [r.w, r.name, r.out.filter((o) => o.miss)])).slice(0, 900));
    check(rows.every((r) => r.stolen && r.stolen.length === 0),
        'ទិសផ្ទុយ ៖ ZoeW គោលដៅចុច ៖ ផ្ទៃពង្រីកមិនលួចការចុចធាតុផ្សេងក្នុងស្រទាប់ដដែល', JSON.stringify(rows.filter((r) => r.stolen && r.stolen.length).map((r) => [r.w, r.name, r.stolen])));
}

// ⛔ តេស្តប្រើប្រចាំថ្ងៃ (កុំព្យូទ័រ + ម៉ាស៊ីនស្កេន) ៖ ប្រអប់ស្កេន «🎉 ស្កេនបានជោគជ័យ!» ៖ វាយលេខទូរស័ព្ទ + Enter ➜ គ្មានអ្វីកើតឡើង (ត្រូវយកកណ្តុរ) ·
//    ទូរស័ព្ទ Android ៖ ប៊ូតុង «Enter» របស់ keyboard មិនទៅប្រអប់បន្ទាប់។ ស្តង់ដារ ៖ Enter ➜ ប្រអប់បន្ទាប់ (ទូរស័ព្ទ ➜ Locker ➜ COD ➜ DOD) ·
//    `enterKeyHint` = next · ចុងក្រោយ done ➜ បិទ keyboard ⛔ Enter មិនដែលរក្សាទុក (ម៉ាស៊ីនស្កេនផ្ញើ Enter ក្រោយ Barcode ➜ ការស្កេនខុសប្រអប់មិនក្លាយជាលេខ/លុយ)។
async function phoneModalEnterNext(browser, port) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    await page.route('**', (route) => route.request().url().startsWith('http://127.0.0.1:' + port) ? route.continue() : route.abort());
    await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(900);
    const ready = await page.evaluate(() => {
        if (typeof triggerScanAction !== 'function' || typeof openModalIds !== 'function' || typeof confirmPhone !== 'function') return false;
        openModalIds().slice().forEach((id) => closeModal(id));
        window.__confirmCalls = 0;
        const real = confirmPhone;
        window.confirmPhone = function () { window.__confirmCalls++; return real.apply(this, arguments); };
        triggerScanAction('ZTENTERNEXT0001');
        return true;
    });
    check(ready, 'ZoeW ប្រអប់ស្កេន Enter ៖ មាន triggerScanAction · confirmPhone (audit build)');
    if (!ready) { await ctx.close(); return; }
    await page.waitForTimeout(400);
    const at = () => page.evaluate(() => ({ active: (document.activeElement || {}).id || (document.activeElement || {}).tagName, open: openModalIds().indexOf('phoneModal') !== -1 }));
    const start = await at();
    const steps = [];
    // ល្បឿនមនុស្ស (90ms/គ្រាប់) ៖ គ្រាប់ ≥ SCANNER_MIN_CHARS ក្នុង ≤ SCANNER_KEY_GAP_MS + Enter = ការស្កេន ➜ ចូលជួរ (scanner-modal-queue) មិនមែនការវាយ
    for (const [text, want] of [['0960000999', 'modalLockerInput'], ['A1', 'modalCodInput'], ['2.5', 'modalDodInput'], ['1', null]]) {
        await page.keyboard.type(text, { delay: 90 });
        await page.keyboard.press('Enter');
        await page.waitForTimeout(150);
        steps.push(Object.assign({ text, want }, await at()));
    }
    const fin = await page.evaluate(() => ({ hints: ['modalPhoneInput', 'modalLockerInput', 'modalCodInput', 'modalDodInput'].map((id) => document.getElementById(id).enterKeyHint),
        values: ['modalPhoneInput', 'modalLockerInput', 'modalCodInput', 'modalDodInput'].map((id) => document.getElementById(id).value), confirms: window.__confirmCalls }));
    check(start.open && start.active === 'modalPhoneInput', 'ZoeW ប្រអប់ស្កេន Enter ៖ ជាន់អប្បបរមា ៖ ស្កេន ➜ ប្រអប់បើក · cursor នៅប្រអប់លេខទូរស័ព្ទ', JSON.stringify(start));
    check(steps.slice(0, 3).every((s) => s.open && s.active === s.want),
        '⛔ ZoeW ប្រអប់ស្កេន Enter ៖ លេខទូរស័ព្ទ ➜ Locker ➜ COD ➜ DOD (Enter ទៅប្រអប់បន្ទាប់)', JSON.stringify(steps));
    const last = steps[3];
    check(!!last && last.open && ['modalPhoneInput', 'modalLockerInput', 'modalCodInput', 'modalDodInput'].indexOf(last.active) === -1 && fin.confirms === 0,
        '⛔ ZoeW ប្រអប់ស្កេន Enter ៖ DOD + Enter ➜ បិទ keyboard (ចេញពីប្រអប់វាយ) ⛔ មិនរក្សាទុក · ប្រអប់នៅបើក', JSON.stringify({ last, confirms: fin.confirms }));
    check(fin.values.join('|') === '0960000999|A1|2.5|1' && fin.hints.join('|') === 'next|next|next|done',
        'ZoeW ប្រអប់ស្កេន Enter ៖ តម្លៃដែលវាយនៅដដែល · enterKeyHint = next ×៣ · done', JSON.stringify(fin));
    await ctx.close();
}

// ⛔ សំណើម្ចាស់គម្រោង ៖ កញ្ចប់ Shopee ពី ZTO គ្មានលេខទូរស័ព្ទលើក្រដាស ➜ របៀប «🔎 មើលលេខ» បង្ហាញលេខធំ (៤ ខ្ទង់ចុងធំជាង) ឲ្យសរសេរដោយដៃ ·
//    វាស់ក្នុង browser ពិត (៣២០ · ៣៩០ · tablet · ទូរស័ព្ទផ្តេក · កុំព្យូទ័រ ១២៨០ ៖ ជួរឈរ ៣៤០px) ៖ លេខ ១០ ខ្ទង់នៅមួយបន្ទាត់ (រូបថតកុំព្យូទ័រ ៖ «4567»
//    ធ្លាក់ទៅបន្ទាត់ទីពីរ ➜ ទំហំអក្សរតាមទទឹងកាត `cqw`) · កាតមិនលើស · ប៊ូតុងរបៀប ៤ ក្នុងជួរ អក្សរមិនកាត់ · ផ្តេក ៖ កន្លែងវាយ Barcode ចុចបានពេលទំព័រនៅកំពូល។
async function phoneViewLayout(browser, port) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    await page.route('**', (route) => route.request().url().startsWith('http://127.0.0.1:' + port) ? route.continue() : route.abort());
    await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(900);
    const ready = await page.evaluate(() => !!window.viewState && ['switchAppPage', 'setEntryScanMode', 'openModalIds', 'closeModal', 'commitNow'].every((f) => typeof window[f] === 'function'));
    check(ready, 'ZoeW «🔎 មើលលេខ» ៖ មាន viewState · setEntryScanMode (audit build)');
    if (!ready) { await ctx.close(); return; }
    await page.addStyleTag({ content: '.toast-container { display: none !important; }' });
    const out = [];
    for (const [w, h] of [[320, 700], [390, 844], [820, 1180], [844, 390], [640, 360], [1280, 800]]) {
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(350);
        out.push(Object.assign({ w, h }, await page.evaluate(async () => {
            openModalIds().slice().forEach((id) => closeModal(id));
            switchAppPage('entry');
            setEntryScanMode('phone');
            window.viewState.phoneViewRecent = [
                { seq: 3, code: '77100000308751', phone: '0961234567', locker: 'A12', cod: 6.93, dod: 0, state: 'ok', source: 'history', note: '✅ កញ្ចប់នេះយករួចហើយ' },
                { seq: 2, code: '771000003087519999', phone: '', locker: '', cod: 0, dod: 0, state: 'warn', source: '', note: '⚠️ រកមិនឃើញក្នុងប្រវត្តិ — ភ្ជាប់ API Lookup ដើម្បីរកពី ZTO' },
                { seq: 1, code: '790012345601', phone: '0970002345', locker: 'B7', cod: 25.75, dod: 2, state: 'ok', source: 'queue', note: '' }
            ];
            commitNow();
            const pages = document.getElementById('appPages');
            pages.scrollTop = 0;
            document.body.classList.remove('chrome-hidden');
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            await new Promise((r) => setTimeout(r, 150));
            const side = document.getElementById('entrySideSection');
            const card = document.getElementById('phoneViewCard');
            const num = card && card.querySelector('#phoneViewCurrent .phone-view-number');
            if (!side || !card || !num) return { missing: true };
            const cr = card.getBoundingClientRect(), sr = side.getBoundingClientRect();
            const tail = num.querySelector('.phone-view-tail');
            const fs = parseFloat(getComputedStyle(num).fontSize);
            const nr = num.getBoundingClientRect();
            const inside = (el) => { const r = el.getBoundingClientRect(); return r.left >= cr.left - 1 && r.right <= cr.right + 1; };
            const items = [...card.querySelectorAll('.phone-view-recent-item')];
            const btns = [...document.querySelectorAll('.scan-mode-row .mode-btn')];
            const row = document.querySelector('.scan-mode-row').getBoundingClientRect();
            const input = document.getElementById('hwScannerInput');
            const ir = input.getBoundingClientRect();
            const hit = document.elementFromPoint(ir.left + ir.width / 2, ir.top + ir.height / 2);
            const bar = document.getElementById('pageTabBar').getBoundingClientRect();
            const camTop = () => Math.round(document.querySelector('#entrySideSection > .app-card').getBoundingClientRect().top);
            const hwBox = document.getElementById('hardwareScannerBox').getBoundingClientRect();
            const result = {
                phoneCam: camTop(), rightColumn: cr.left >= hwBox.left - 1 && cr.top >= hwBox.bottom - 1,
                fs: Math.round(fs), oneLine: nr.height < fs * 2, tail: tail ? tail.textContent : '', tailBig: !!tail && parseFloat(getComputedStyle(tail).fontSize) >= fs * 1.15,
                cardIn: cr.left >= sr.left - 1 && cr.right <= sr.right + 1, cardCut: card.scrollWidth > card.clientWidth + 1, numIn: inside(num),
                metaIn: [...card.querySelectorAll('.phone-view-meta, .phone-view-note')].every(inside), items: items.length, itemsIn: items.every(inside),
                btns: btns.length, active: (btns.find((b) => b.classList.contains('active')) || {}).id || '',
                btnsOk: btns.every((b) => { const r = b.getBoundingClientRect(); return r.height >= 40 && r.left >= row.left - 1 && r.right <= row.right + 1 && b.scrollWidth <= b.clientWidth + 1; }),
                inputReach: !!hit && (hit === input || input.contains(hit) || (hit.closest && hit.closest('#hardwareScannerBox') === input.closest('#hardwareScannerBox'))) && ir.bottom <= (innerWidth < 992 ? bar.top : innerHeight) + 0.5 && ir.top >= 0
            };
            setEntryScanMode('parcel');
            commitNow();
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            result.parcelCam = camTop();
            setEntryScanMode('phone');
            commitNow();
            return result;
        })));
    }
    check(out.length === 6 && out.every((x) => !x.missing && x.items === 2 && x.btns === 4 && x.active === 'modePhoneBtn' && x.tail === '4567'),
        'ZoeW «🔎 មើលលេខ» ៖ ជាន់អប្បបរមា ៖ កាតលេខ + បញ្ជីថ្មីៗ ២ · ប៊ូតុងរបៀប ៤ (មើលលេខសកម្ម) · ៤ ខ្ទង់ចុង «4567» (៦ ទំហំ)', JSON.stringify(out));
    check(out.every((x) => x.oneLine && x.fs >= 24 && x.tailBig),
        '⛔ ZoeW «🔎 មើលលេខ» ៖ លេខ ១០ ខ្ទង់នៅមួយបន្ទាត់ គ្រប់ទំហំ (កុំព្យូទ័រ ៖ ជួរឈរ ៣៤០px) · អក្សរ ≥ ២៤px · ៤ ខ្ទង់ចុងធំជាង', JSON.stringify(out.map((x) => [x.w, x.fs, x.oneLine, x.tailBig])));
    check(out.every((x) => x.cardIn && !x.cardCut && x.numIn && x.metaIn && x.itemsIn && x.btnsOk),
        '⛔ ZoeW «🔎 មើលលេខ» ៖ កាតក្នុងផ្ទាំង · លេខ · Barcode · Locker · COD/DOD · សារ មិនលើស · ប៊ូតុងរបៀប ៤ ≥ ៤០px ក្នុងជួរ អក្សរមិនកាត់', JSON.stringify(out));
    const land = out.filter((x) => x.w > x.h && x.w < 992);
    check(land.length === 2 && land.every((x) => x.inputReach && x.rightColumn && Math.abs(x.phoneCam - x.parcelCam) <= 2),
        '⛔ ZoeW «🔎 មើលលេខ» ផ្តេក (៨៤៤×៣៩០ · ៦៤០×៣៦០) ៖ កាតលេខនៅជួរឈរស្តាំក្រោមកន្លែងវាយ Barcode ⛔ មិនរុញកាមេរ៉ាចុះ (កាមេរ៉ានៅកន្លែងដូចរបៀបបញ្ចូលកញ្ចប់) · កន្លែងវាយចុចបានពេលទំព័រនៅកំពូល',
        JSON.stringify(land.map((x) => [x.w, x.h, x.inputReach, x.rightColumn, x.phoneCam, x.parcelCam])));
    const portrait = out.filter((x) => x.w < x.h || x.w >= 992);
    check(portrait.length === 4 && portrait.every((x) => !x.rightColumn && x.phoneCam > x.parcelCam),
        'ទិសផ្ទុយ ៖ ZoeW «🔎 មើលលេខ» បញ្ឈរ · កុំព្យូទ័រ ៖ កាតលេខនៅលើកាមេរ៉ា (ជួរឈរតែមួយ)', JSON.stringify(portrait.map((x) => [x.w, x.h, x.rightColumn, x.phoneCam, x.parcelCam])));
    await ctx.close();
}

// ⛔ ជួរ «📥» (Lookup បើក) ៖ របារក្រោមប្រអប់ស្កេន និងផ្ទាំង `scanQueueModal` វាស់ក្នុង browser ពិតលើទូរស័ព្ទ ៣២០ · ៤១២ ជាមួយ ៣០ ជួរ
//    (✅ · 🔎 · ⚠️) ៖ គ្មានអ្វីលើស · Barcode ១៥ តួនៅមួយបន្ទាត់ (ប៊ូតុង ៣ របស់ ⚠️ ចុះបន្ទាត់ថ្មីពេលមិនគ្រប់ ជំនួសការបំបែកលេខ) ·
//    លេខទូរស័ព្ទ/COD/DOD និងសារលាតពេញទទឹងជួរ (មិនគាបក្បែរប៊ូតុង) · ប៊ូតុងនៅក្នុងជួរ និងប៉ះបាន។
async function scanQueueLayout(browser, port) {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 760 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    await page.route('**', (route) => route.request().url().startsWith('http://127.0.0.1:' + port) ? route.continue() : route.abort());
    await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(900);
    const ready = await page.evaluate(() => !!window.scanQueueState && ['switchAppPage', 'openModalHelper', 'openModalIds', 'closeModal'].every((f) => typeof window[f] === 'function'));
    check(ready, 'ZoeW ជួរ «📥» ៖ មាន scanQueueState · switchAppPage · openModalHelper (audit build)');
    if (!ready) { await ctx.close(); return; }
    await page.addStyleTag({ content: '.toast-container { display: none !important; }' });
    const seed = () => page.evaluate(async () => {
        const rows = [];
        for (let i = 0; i < 30; i++) {
            const kind = ['missing', 'found', 'looking'][i % 3];
            rows.push({ code: '7' + String(90000000000000 + i), state: kind, phone: kind === 'found' ? '0961234567' : '', cod: kind === 'found' ? 123456.78 : 0, dod: kind === 'found' ? 99.5 : 0,
                from: kind === 'found' ? (i % 2 ? 'Vietnam' : 'China') : '', note: kind === 'missing' ? '⚠️ ZTO មិនឃើញទិន្នន័យសម្រាប់ Barcode នេះ — សូមពិនិត្យ ហើយបំពេញដោយដៃ' : '' });
        }
        window.scanQueueState.rows = rows;
        await new Promise((r) => setTimeout(r, 250));
    });
    await page.evaluate(async () => { openModalIds().slice().forEach((id) => closeModal(id)); switchAppPage('entry'); await new Promise((r) => setTimeout(r, 250)); });
    await seed();
    const strips = [];
    for (const w of [320, 412]) {
        await page.setViewportSize({ width: w, height: 760 });
        await page.waitForTimeout(300);
        strips.push(await page.evaluate(() => {
            const st = document.getElementById('scanQueueStrip');
            if (!st) return null;
            const sr = st.getBoundingClientRect();
            const btns = Array.from(st.querySelectorAll('button')).map((b) => b.getBoundingClientRect());
            return { vw: window.innerWidth, text: st.textContent, cut: st.scrollWidth > st.clientWidth + 1, inView: sr.left >= 0 && sr.right <= window.innerWidth + 1,
                btns: btns.length, btnsInside: btns.every((r) => r.left >= sr.left - 1 && r.right <= sr.right + 1), btnH: Math.min(...btns.map((r) => r.height)) };
        }));
    }
    check(strips.every((x) => x && x.btns === 2 && x.text.indexOf('30') !== -1),
        'ZoeW ជួរ «📥» ៖ ជាន់អប្បបរមា ៖ របារបង្ហាញចំនួន ៣០ និងប៊ូតុង «📥 បញ្ចូល» · «👁️ មើល»', JSON.stringify(strips));
    check(strips.every((x) => x && !x.cut && x.inView && x.btnsInside && x.btnH >= 30),
        '⛔ ZoeW ជួរ «📥» ៖ របារមិនលើស · ប៊ូតុងនៅក្នុងរបារ · កម្ពស់ ≥ 30px (៣២០ · ៤១២)', JSON.stringify(strips));
    await page.evaluate(async () => { openModalHelper('scanQueueModal'); await new Promise((r) => setTimeout(r, 300)); });
    await seed();
    const modals = [];
    for (const w of [320, 412]) {
        await page.setViewportSize({ width: w, height: 760 });
        await page.waitForTimeout(350);
        modals.push(await page.evaluate(() => {
            const card = document.querySelector('#scanQueueModal .modal-content');
            if (!card) return null;
            const cr = card.getBoundingClientRect();
            const rows = Array.from(card.querySelectorAll('.scan-queue-row'));
            const lines = (el) => { const rg = document.createRange(); rg.selectNodeContents(el); return new Set(Array.from(rg.getClientRects()).map((r) => Math.round(r.top))).size; };
            const out = { vw: window.innerWidth, rows: rows.length, cardCut: card.scrollWidth > card.clientWidth + 1, bad: [] };
            for (const row of rows) {
                const rr = row.getBoundingClientRect();
                const inner = rr.width - 18;
                const code = row.querySelector('.scan-queue-code');
                const info = Array.from(row.querySelectorAll('.scan-queue-meta, .scan-queue-note'));
                const btns = Array.from(row.querySelectorAll('button')).map((b) => b.getBoundingClientRect());
                const why = [];
                if (rr.left < cr.left - 1 || rr.right > cr.right + 1 || row.scrollWidth > row.clientWidth + 1) why.push('row-out');
                if (!code || lines(code) !== 1) why.push('code-lines=' + (code ? lines(code) : 0));
                if (info.some((el) => el.getBoundingClientRect().width < inner * 0.9)) why.push('info-narrow');
                if (btns.some((r) => r.left < rr.left - 1 || r.right > rr.right + 1 || r.height < 34)) why.push('btn');
                if (why.length) out.bad.push(code ? code.textContent + ':' + why.join(',') : why.join(','));
            }
            const foot = Array.from(card.querySelectorAll('.modal-btns button')).map((b) => b.getBoundingClientRect());
            out.foot = foot.length;
            out.footInside = foot.every((r) => r.left >= cr.left - 1 && r.right <= cr.right + 1);
            out.sections = Array.from(card.querySelectorAll('.scan-queue-section h4')).map((h) => h.textContent);
            return out;
        }));
    }
    check(modals.every((x) => x && x.rows >= 30 && x.sections.length === 3 && x.foot >= 3),
        'ZoeW ជួរ «📥» ៖ ជាន់អប្បបរមា ៖ ផ្ទាំងគូរ ៣០ ជួរក្នុង ៣ ផ្នែក និងប៊ូតុងខាងក្រោម', JSON.stringify(modals.map((x) => x && { vw: x.vw, rows: x.rows, sections: x.sections, foot: x.foot })));
    check(modals.every((x) => x && !x.cardCut && x.footInside && x.bad.length === 0),
        '⛔ ZoeW ជួរ «📥» ៖ ផ្ទាំង ៖ ជួរមិនលើស · Barcode មួយបន្ទាត់ · ព័ត៌មាន/សារពេញទទឹងជួរ · ប៊ូតុងនៅក្នុងជួរ ≥ 34px (៣២០ · ៤១២)',
        JSON.stringify(modals.map((x) => x && { vw: x.vw, cardCut: x.cardCut, footInside: x.footInside, bad: x.bad.slice(0, 6) })));
    await ctx.close();
}

// ⛔ UI-5/UI-6 ៖ ជួរ 🔔 «ជិតដល់ពេលត្រឡប់» · «ដករួច» ត្រូវបង្ហាញ Locker ពេញ (ទីតាំងសម្រាប់ទៅយកកញ្ចប់ចេញពីទូ) ៖ ព័ត៌មានបត់បន្ទាត់ មិនកាត់ «…» ·
//    ជួរមិនលើសផ្ទាំង។ វាស់ `scrollWidth`/`clientWidth` ក្នុង browser ពិតលើទូរស័ព្ទ ៣២០ · ៤១២។
async function notifyRowLayout(browser, port) {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 900 } });
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    await page.route('**', (route) => route.request().url().startsWith('http://127.0.0.1:' + port) ? route.continue() : route.abort());
    await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(800);
    const ready = await page.evaluate(() => !!window.uiState);
    check(ready, 'ZoeW ជួរ 🔔 ៖ មាន uiState (audit build)');
    if (!ready) { await ctx.close(); return; }
    const LOCKER = 'ទូ A-12 · ជាន់ទី ៣ · ច្រកខាងឆ្វេង';
    const ROWS = 50;
    await page.evaluate(({ locker, n }) => {
        const rows = [{ key: 'r1', phone: '0961234567', locker, count: 12, isNew: true, hoursAgo: 3 }];
        for (let i = 1; i < n; i++) rows.push({ key: 'r' + (i + 1), phone: '09700' + String(10000 + i), locker: 'B-' + i, count: 1, isNew: false, hoursAgo: 4 + i });
        window.uiState.notifyRemovedView = { measurable: true, emptyText: '', packages: 11 + n, customers: n, unseen: 12, rows };
        window.uiState.notifyDrawerOpen = true;
    }, { locker: LOCKER, n: ROWS });
    // ⛔ សំណើម្ចាស់គម្រោង ៖ «📤 កញ្ចប់ដែលដករួច» ជាក្រុមពន្លាដូច category ក្នុង ☰ ៖ បិទជាលំនាំដើម · ក្បាល (រូប · ឈ្មោះ · ចំនួន · «ថ្មី» · ព្រួញ)
    //    មិនលើស ហើយមិនគាបឈ្មោះលើទូរស័ព្ទ ៣២០ · ៤១២ · ចុចពន្លា ➜ បញ្ជីទំព័រ ២០ · រមូរ `.drawer-body` (ធាតុដែលរមូរពិត) ដល់ចុង ➜ ទាញទំព័របន្ទាប់។
    const heads = [];
    for (const w of [320, 412]) {
        await page.setViewportSize({ width: w, height: 900 });
        await page.waitForTimeout(300);
        heads.push(await page.evaluate(() => {
            const h = document.getElementById('notifyRemovedHead');
            const d = document.getElementById('notifyDrawer');
            if (!h || !d) return null;
            const label = h.querySelector('.drawer-group-label');
            const count = h.querySelector('.notify-group-count');
            const tag = h.querySelector('.notify-new-tag');
            const hr = h.getBoundingClientRect(), dr = d.getBoundingClientRect();
            return { w: window.innerWidth, expanded: h.getAttribute('aria-expanded'), list: !!document.getElementById('notifyRemovedList'),
                count: count ? count.textContent : null, tag: tag ? tag.textContent : null, countW: count ? count.getBoundingClientRect().width : 0,
                labelW: label ? label.getBoundingClientRect().width : 0, labelCut: label ? label.scrollWidth > label.clientWidth + 1 : true,
                headCut: h.scrollWidth > h.clientWidth + 1, inside: hr.left >= dr.left - 1 && hr.right <= dr.right + 1, headW: hr.width };
        }));
    }
    check(heads.every((x) => x && x.expanded === 'false' && !x.list),
        '⛔ ZoeW ក្រុម 🔔 ៖ «កញ្ចប់ដែលដករួច» បិទជាលំនាំដើម (aria-expanded=false · គ្មានបញ្ជី)', JSON.stringify(heads));
    check(heads.every((x) => x && x.count === String(11 + ROWS) && x.tag && x.countW >= 16),
        'ZoeW ក្រុម 🔔 ៖ ក្បាលបង្ហាញចំនួនកញ្ចប់ និង «ថ្មី»', JSON.stringify(heads));
    check(heads.every((x) => x && !x.headCut && x.inside && !x.labelCut && x.labelW >= x.headW * 0.3),
        '⛔ ZoeW ក្រុម 🔔 ៖ ក្បាលមិនលើសផ្ទាំង · ឈ្មោះក្រុមមិនកាត់ ឬគាបតូច (៣២០ · ៤១២)', JSON.stringify(heads));
    if (await page.$('#notifyRemovedHead')) await page.click('#notifyRemovedHead');
    await page.waitForTimeout(300);
    const seen = [];
    for (const w of [320, 412]) {
        await page.setViewportSize({ width: w, height: 900 });
        await page.waitForTimeout(400);
        seen.push(await page.evaluate(() => {
            const meta = document.querySelector('#notifyRemovedList .notify-expiry-meta');
            const row = document.querySelector('#notifyRemovedList .notify-expiry-row');
            const drawer = document.getElementById('notifyDrawer');
            if (!meta || !row || !drawer) return null;
            const rr = row.getBoundingClientRect(), dr = drawer.getBoundingClientRect();
            return { w: window.innerWidth, text: meta.textContent, metaW: meta.clientWidth, rowW: row.clientWidth, cut: meta.scrollWidth > meta.clientWidth + 1, ellipsis: getComputedStyle(meta).textOverflow,
                rowInside: rr.left >= dr.left - 1 && rr.right <= dr.right + 1, rowRight: rr.right, drawerRight: dr.right };
        }));
    }
    check(seen.every(Boolean) && seen.every((s) => s.text.indexOf(LOCKER) !== -1), 'ZoeW ជួរ 🔔 ៖ ជាន់អប្បបរមា ៖ ជួរដករួចគូរជាមួយ Locker', JSON.stringify(seen));
    check(seen.every((s) => s && !s.cut && s.ellipsis !== 'ellipsis'),
        '⛔ ZoeW ជួរ 🔔 ៖ Locker មិនត្រូវកាត់ (បត់បន្ទាត់ គ្មាន «…») ៣២០ · ៤១២', JSON.stringify(seen));
    check(seen.every((s) => s && s.metaW >= s.rowW * 0.4),
        '⛔ ZoeW ជួរ 🔔 ៖ ព័ត៌មាន (ចំនួន · Locker) មិនត្រូវគាបតូច (≥ ៤០% នៃជួរ ៖ បត់ចុះបន្ទាត់ថ្មីពេលមិនគ្រប់)', JSON.stringify(seen));
    check(seen.every((s) => s && s.rowInside), 'ZoeW ជួរ 🔔 ៖ ជួរនៅក្នុងផ្ទាំង (មិនលើស)', JSON.stringify(seen));
    await page.setViewportSize({ width: 412, height: 700 });
    await page.waitForTimeout(500);
    const rowsNow = () => page.evaluate(() => document.querySelectorAll('#notifyRemovedList .notify-expiry-row').length);
    const first = await rowsNow();
    await page.evaluate(() => { const m = document.querySelector('#notifyDrawer .notify-page-more'); if (m) m.scrollIntoView({ block: 'end' }); });
    await page.waitForTimeout(600);
    const second = await rowsNow();
    check(first === 20 && second === 40,
        '⛔ ZoeW ក្រុម 🔔 ៖ ពន្លា ➜ ២០ ជួរ · រមូរ `.drawer-body` ដល់ចុងបញ្ជី ➜ ៤០ (sentinel សង្កេតធាតុដែលរមូរពិត · មិនទាញគ្រប់ទំព័រភ្លាម)',
        JSON.stringify({ first, second, total: ROWS }));
    // ⛔ សំណើម្ចាស់គម្រោង ៖ ផ្ទាំង 🔔 លើកុំព្យូទ័រ (≥ 992px) ធំជាងទូរស័ព្ទបន្តិច · ទូរស័ព្ទ និង ☰ មិនប្រែ
    const widths = [];
    for (const w of [412, 1280]) {
        await page.setViewportSize({ width: w, height: 900 });
        await page.waitForTimeout(300);
        widths.push(await page.evaluate(() => {
            const n = document.getElementById('notifyDrawer');
            const d = document.getElementById('sideDrawer');
            return { vw: window.innerWidth, notify: n ? Math.round(n.getBoundingClientRect().width) : 0, side: d ? Math.round(d.getBoundingClientRect().width) : 0 };
        }));
    }
    const [phoneW, deskW] = widths;
    check(phoneW.notify === 320 && phoneW.side === 320, 'ZoeW ផ្ទាំង 🔔 ៖ ទូរស័ព្ទ ៤១២ ➜ ទទឹងដូចដើម (៣២០ · ☰ ៣២០)', JSON.stringify(widths));
    check(deskW.notify >= 380 && deskW.notify <= 440 && deskW.side === 320,
        '⛔ ZoeW ផ្ទាំង 🔔 ៖ កុំព្យូទ័រ ១២៨០ ➜ ធំជាងទូរស័ព្ទ (៣៨០–៤៤០px) · ☰ មិនប្រែ', JSON.stringify(widths));
    await ctx.close();
}

// ⛔ សំណើម្ចាស់គម្រោង ៖ ZoeKeyGen ៖ ប្រអប់ចូលប្រព័ន្ធ · ចូល Supabase Admin · Private Key ត្រូវឲ្យ Google Password Manager និង iOS Passwords ស្គាល់ ៖
//    ពាក្យសម្ងាត់នីមួយៗ (`current-password` · `new-password`) នៅក្នុង `<form>` មានប៊ូតុង submit · មុនវាមានប្រអប់ `autocomplete="username"` (Private Key ៖ username
//    លាក់ «ZoeKeyGen Signing Key» ➜ entry ដាច់ពីគណនី Admin) · មាន `name` · Private Key ជា `<input type="password">` (password manager មិនបំពេញ `<textarea>`) ·
//    submit (Enter) ដំណើរការសកម្មភាពពិត ហើយ ⛔ មិនបញ្ជូន form តាម URL (`?username=…&password=…`) · ទិសផ្ទុយ ៖ PIN មិនមែនពាក្យសម្ងាត់ (`autocomplete="off"`)។
async function keygenPasswordForms(browser, port) {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 900 } });
    const page = await ctx.newPage();
    const dialogs = [];
    page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });
    await page.route('**', (route) => route.request().url().startsWith('http://127.0.0.1:' + port) ? route.continue() : route.abort());
    await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(800);
    const audit = await page.evaluate(() => {
        const out = { ids: [], problems: [], pk: null, pins: [] };
        const pw = Array.from(document.querySelectorAll('input[type="password"]'));
        for (const p of pw) {
            const ac = p.getAttribute('autocomplete') || '';
            if (ac !== 'current-password' && ac !== 'new-password') { out.pins.push(p.id + ':' + ac); continue; }
            out.ids.push(p.id);
            if (!p.getAttribute('name')) out.problems.push(p.id + ' គ្មាន name');
            const form = p.closest('form');
            if (!form) { out.problems.push(p.id + ' មិននៅក្នុង form'); continue; }
            if (!form.querySelector('button[type="submit"]')) out.problems.push(p.id + ' form គ្មានប៊ូតុង submit');
            const fields = Array.from(form.querySelectorAll('input'));
            const user = fields.slice(0, fields.indexOf(p)).find((f) => f.getAttribute('autocomplete') === 'username');
            if (!user) out.problems.push(p.id + ' គ្មាន username មុនវា');
            else if (!user.getAttribute('name')) out.problems.push(user.id + ' គ្មាន name');
        }
        const pk = document.getElementById('privateKeyInput');
        const pkForm = pk && pk.closest('form');
        const pkUser = pkForm && pkForm.querySelector('input[autocomplete="username"]');
        out.pk = pk ? { tag: pk.tagName, type: pk.getAttribute('type'), ac: pk.getAttribute('autocomplete'), user: pkUser ? pkUser.value : null } : null;
        return out;
    });
    const want = ['loginPasswordInput', 'sbAdminPasswordInput', 'privateKeyInput'];
    check(want.every((id) => audit.ids.indexOf(id) !== -1),
        '⛔ ZoeKeyGen password manager ៖ ពាក្យសម្ងាត់ ៣ (ចូលប្រព័ន្ធ · Supabase Admin · Private Key) ជា current-password', JSON.stringify(audit));
    check(audit.ids.length >= 3 && audit.problems.length === 0,
        '⛔ ZoeKeyGen password manager ៖ ពាក្យសម្ងាត់នីមួយៗនៅក្នុង form + submit + username មុនវា + name', JSON.stringify(audit.problems));
    check(!!audit.pk && audit.pk.tag === 'INPUT' && audit.pk.type === 'password' && audit.pk.user === 'ZoeKeyGen Signing Key',
        '⛔ ZoeKeyGen Private Key ៖ <input type="password"> + username លាក់ «ZoeKeyGen Signing Key» (មិនមែន <textarea>)', JSON.stringify(audit.pk));
    check(audit.pins.length >= 2 && audit.pins.every((x) => /:off$/.test(x)),
        'ZoeKeyGen ៖ ទិសផ្ទុយ ៖ PIN មិនមែនពាក្យសម្ងាត់ (autocomplete="off")', JSON.stringify(audit.pins));
    const url0 = page.url();
    for (const [formId, label] of [['signingKeyForm', 'Private Key'], ['sbAdminForm', 'Supabase Admin']]) {
        const before = dialogs.length;
        const sent = await page.evaluate((id) => {
            const f = document.getElementById(id);
            if (!f || typeof f.requestSubmit !== 'function') return false;
            f.requestSubmit();
            return true;
        }, formId);
        await page.waitForTimeout(300);
        check(sent && dialogs.length > before && page.url() === url0,
            '⛔ ZoeKeyGen ' + label + ' ៖ submit (Enter) ➜ សកម្មភាពពិតរត់ · ⛔ មិនបញ្ជូនតាម URL', JSON.stringify({ sent, dialogs: dialogs.slice(before), url: page.url() }));
    }
    await ctx.close();
}

// ⛔ UI-4 ៖ បញ្ជី ZTO «មិនទាន់បិទ» គូរជាទំព័រ ២០ ហើយទាញបន្ថែមពេលរមូរជិតចុង ៖ root របស់ IntersectionObserver ត្រូវជាធាតុដែលរមូរពិត
//    (`.modal-content`) — root ដែលមិនរមូរ (`.zto-sync-list`) ឃើញ sentinel «ប្រសព្វ» ជានិច្ច ➜ ទាញគ្រប់ទំព័រភ្លាម (គូរ ២០០ barcode SVG ពេលបើក)។
async function ztoSyncListPaging(browser, port) {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 900 } });
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    await page.route('**', (route) => route.request().url().startsWith('http://127.0.0.1:' + port) ? route.continue() : route.abort());
    await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(800);
    const ready = await page.evaluate(() => typeof openModalHelper === 'function' && !!window.ztoState);
    check(ready, 'ZoeW បញ្ជី ZTO ៖ មាន openModalHelper · ztoState (audit build)');
    if (!ready) { await ctx.close(); return; }
    await page.evaluate(() => {
        const entries = [];
        for (let i = 0; i < 200; i++) entries.push({ code: 'ZT' + String(700000000000 + i), phone: '0' + String(10000000 + i), locker: 'A' + (i % 9) });
        window.ztoState.ztoSyncListView = { empty: null, entries };
        openModalHelper('ztoSyncModal');
    });
    await page.waitForTimeout(700);
    const count = () => document.querySelectorAll('#ztoSyncList .zto-sync-item').length;
    const first = await page.evaluate(count);
    check(first >= 20 && first <= 40, '⛔ ZoeW បញ្ជី ZTO ៖ បើកប្រអប់ ➜ គូរតែទំព័រដំបូង (មិនទាញគ្រប់ ២០០ ភ្លាម)', 'គូរ ' + first);
    await page.evaluate(() => {
        const box = document.querySelector('#ztoSyncModal .modal-content');
        if (box) box.scrollTop = box.scrollHeight;
    });
    await page.waitForTimeout(700);
    const after = await page.evaluate(count);
    check(after > first && after < 200, 'ZoeW បញ្ជី ZTO ៖ រមូរដល់ចុង ➜ ទាញទំព័របន្ទាប់ (មិនមែនទាំងអស់)', first + ' ➜ ' + after);
    await ctx.close();
}

// ⛔ ✍️ Sign · ZTO Palm ៖ ជួរកញ្ចប់ (`.palm-sign-code`) ដែលមានស្លាកស្កេនបញ្ហា + សារព្រមាន ZTO + លទ្ធផល ត្រូវពង្រីកតាមខ្លឹមសារ — ⛔ មិនត្រួតលើគ្នា
//    ឬកាត់អត្ថបទ (បញ្ជី flex column មាន max-height ធ្លាប់បង្រួមជួរ ➜ អត្ថបទជួរមួយគ្របជួរបន្ទាប់ លើ Preview 390px) · ប៊ូតុងទាំងអស់នៅក្នុងប្រអប់ ·
//    កម្ពស់ ≥ 40px · ប៊ូតុង 📷 និង 🖼 (aria-label «ថតរូបកញ្ចប់» · «ជ្រើសរូបពី Gallery») ទំហំស្មើគ្នា នៅជួរតែមួយ ·
//    របាខាងក្រោម (សរុប + «បិទ» ឆ្វេង · «Sign» ស្តាំ) នៅបាតប្រអប់ ហើយឃើញក្នុងអេក្រង់ · អេក្រង់តូច 320×568 នៅតែឃើញជួរកញ្ចប់ពីលើរបាខាងក្រោម។
//    វាស់ `getBoundingClientRect()` ក្នុង browser ពិត ៥ ទំហំ។
async function palmSignLayout(browser, port) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    await page.route('**', (route) => route.request().url().startsWith('http://127.0.0.1:' + port) ? route.continue() : route.abort());
    await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(800);
    const ready = await page.evaluate(() => typeof openModalHelper === 'function' && !!window.palmSignState);
    check(ready, 'ZoeW Sign ZTO Palm ៖ មាន openModalHelper · palmSignState (audit build)');
    if (!ready) { await ctx.close(); return; }
    await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 64; canvas.height = 48;
        canvas.getContext('2d').fillRect(8, 8, 48, 32);
        const photo = canvas.toDataURL('image/jpeg', 0.8).split(',')[1];
        const s = window.palmSignState;
        const codes = ['77130500000012', '77130500000013', '77130500000014'];
        s.codes = codes;
        s.stage = 'receipt';
        s.signMan = 'សុខ សុភា';
        s.checked = Object.fromEntries(codes.map((c) => [c, true]));
        s.dispatchResults = codes.map((c) => ({ code: c, state: 'dispatched', proof: 'p', message: '✅' }));
        s.photos = { [codes[0]]: photo, [codes[1]]: photo };
        s.selectedCodes = codes.slice(0, 2);
        s.problemScans = { [codes[1]]: { action: '-579', time: '2026-10-17 09:12:40', message: 'ទាក់ទងអតិថិជនមិនបាន' } };
        s.warnings = { [codes[1]]: 'កញ្ចប់នេះមានបញ្ហា «ទាក់ទងអតិថិជនមិនបាន»។ តើបានដោះស្រាយរួចហើយឬនៅ? សូមពិនិត្យជាមួយអតិថិជនមុនបញ្ជាក់។' };
        s.results = [{ code: codes[0], state: 'signed', saved: false, message: '✅ ZTO Sign រួច · ការបិទក្នុង ZoeW កំពុងរង់ចាំបញ្ជាក់' },
            { code: codes[1], state: 'failed', message: '⚠️ ZTO ស្នើឲ្យបញ្ជាក់កញ្ចប់នេះ មុនទទួល។' }];
        s.message = 'សូមអានសារ ZTO ហើយបញ្ជាក់ ឬបោះបង់។';
        openModalHelper('ztoPalmSignModal');
    });
    for (const [width, height] of [[320, 568], [320, 844], [390, 844], [768, 900], [1280, 900]]) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(250);
        const m = await page.evaluate(() => {
            const box = document.querySelector('#ztoPalmSignModal .modal-content');
            if (!box) return null;
            const rows = [...box.querySelectorAll('.palm-sign-code')].map((el) => {
                const r = el.getBoundingClientRect();
                return { top: r.top, bottom: r.bottom, over: el.scrollHeight - el.clientHeight, wide: el.scrollWidth - el.clientWidth };
            });
            const br = box.getBoundingClientRect();
            const buttons = [...box.querySelectorAll('button')].filter((b) => b.getClientRects().length).map((b) => ({ text: b.textContent.trim(), label: b.getAttribute('aria-label') || '', ...b.getBoundingClientRect().toJSON() }));
            const tool = (word) => buttons.find((b) => b.label.includes(word));
            const shot = tool('ថតរូបកញ្ចប់');
            const gallery = tool('Gallery');
            const foot = box.querySelector('.palm-sign-foot');
            const fr = foot ? foot.getBoundingClientRect() : null;
            const acts = foot ? [...foot.querySelectorAll('.palm-sign-actions button')].map((b) => ({ text: b.textContent.trim(), ...b.getBoundingClientRect().toJSON() })) : [];
            const sign = acts.find((b) => b.text.includes('Sign'));
            const close = acts.find((b) => b.text === 'បិទ');
            const list = box.querySelector('.palm-sign-codes');
            const firstRow = box.querySelector('.palm-sign-code');
            const listAt = list ? list.getBoundingClientRect().top - br.top + box.scrollTop : 0;
            const covered = fr && innerHeight < 600 ? fr.height : 0; // អេក្រង់ទាប ៖ របាជាប់បាតគ្របបញ្ជីពេលបើក (font ពិត Kantumruy Pro) ➜ រមូរសិន
            if (list && listAt + 32 > box.clientHeight - covered) box.scrollTop = listAt - 8;
            const lr = list ? list.getBoundingClientRect() : null;
            const rr = firstRow ? firstRow.getBoundingClientRect() : null;
            const fr2 = foot ? foot.getBoundingClientRect() : null;
            box.scrollTop = 0;
            return {
                foot: fr ? { gap: Math.abs(br.bottom - fr.bottom), top: fr.top, bottom: fr.bottom, vh: innerHeight } : null,
                sign: sign ? { top: sign.top, bottom: sign.bottom, left: sign.left } : null,
                closeLeft: close && sign ? close.right <= sign.left + 0.5 : false,
                rowShown: rr && lr && fr2 ? Math.min(rr.bottom, lr.bottom, fr2.top) - Math.max(rr.top, lr.top, br.top) : -1,
                rows: rows.length,
                overlaps: rows.slice(1).filter((r, i) => r.top < rows[i].bottom - 0.5).length,
                clipped: rows.filter((r) => r.over > 1 || r.wide > 1).length,
                boxWide: box.scrollWidth - box.clientWidth,
                buttons: buttons.length,
                outside: buttons.filter((b) => b.left < br.left - 0.5 || b.right > br.right + 0.5).map((b) => b.text),
                short: buttons.filter((b) => b.height < 40).map((b) => b.text),
                tools: shot && gallery ? { dw: Math.abs(shot.width - gallery.width), dh: Math.abs(shot.height - gallery.height), dy: Math.abs(shot.top - gallery.top) } : null
            };
        });
        const tag = 'ZoeW Sign ZTO Palm ' + width + 'px ៖ ';
        check(!!m && m.rows === 3 && m.buttons >= 5, tag + 'ជាន់អប្បបរមា ៖ ជួរកញ្ចប់ ៣ និងប៊ូតុង ≥ ៥ ត្រូវគូរ', JSON.stringify(m));
        if (!m) continue;
        check(m.overlaps === 0 && m.clipped === 0, '⛔ ' + tag + 'ជួរកញ្ចប់ (ស្លាកបញ្ហា · សារព្រមាន · លទ្ធផល) មិនត្រួតលើគ្នា និងមិនកាត់អត្ថបទ', JSON.stringify(m));
        check(m.boxWide <= 1 && m.outside.length === 0, tag + 'ប៊ូតុង និងខ្លឹមសារនៅក្នុងប្រអប់ (គ្មានរមូរផ្តេក)', JSON.stringify(m));
        check(m.short.length === 0, tag + 'ប៊ូតុងទាំងអស់កម្ពស់ ≥ 40px', JSON.stringify(m.short));
        check(!!m.tools && m.tools.dw <= 1 && m.tools.dh <= 1 && m.tools.dy <= 1, tag + 'ប៊ូតុង 📷 និង 🖼 ទំហំស្មើ នៅជួរតែមួយ', JSON.stringify(m.tools));
        check(!!m.foot && m.foot.gap <= 1 && m.foot.bottom <= m.foot.vh + 0.5, tag + 'របាសរុប + ប៊ូតុង នៅបាតប្រអប់ ហើយនៅក្នុងអេក្រង់', JSON.stringify(m.foot));
        check(!!m.sign && m.sign.top >= 0 && m.sign.bottom <= m.foot.vh + 0.5 && m.closeLeft, tag + '«Sign» ឃើញក្នុងអេក្រង់ នៅខាងស្តាំ «បិទ»', JSON.stringify({ sign: m.sign, closeLeft: m.closeLeft }));
        check(m.rowShown >= 24, tag + 'ជួរកញ្ចប់ទីមួយឃើញ ≥ 24px ពីលើរបាខាងក្រោម (មិនបាត់ list)', String(m.rowShown));
    }
    const sizes = () => page.evaluate(() => {
        const cam = document.querySelector('#ztoPalmSignModal .palm-sign-camera');
        const list = document.querySelector('#ztoPalmSignModal .palm-sign-codes');
        return cam && list ? { cam: cam.getBoundingClientRect().height, list: parseFloat(getComputedStyle(list).maxHeight) } : null;
    });
    await page.setViewportSize({ width: 393, height: 851 });
    await page.waitForTimeout(250);
    const open = await sizes();
    await page.setViewportSize({ width: 393, height: 520 });
    await page.waitForTimeout(250);
    const typing = await sizes();
    check(!!open && !!typing && Math.abs(open.cam - typing.cam) < 0.5 && Math.abs(open.list - typing.list) < 0.5 && open.cam < 230,
        '⛔ ZoeW Sign ZTO Palm ៖ WebView APK បង្រួមដោយ keyboard (851 ➜ 520) ➜ ស៊ុមកាមេរ៉ា និងប្រអប់បញ្ជីមិនប្តូរកម្ពស់ (ផ្ទាំងមិនកន្ត្រាក់)', JSON.stringify({ open, typing }));
    await ctx.close();
}

// ⛔ ផ្ទាំង Sign ៖ ស៊ុមផ្ទាំងមិនរីក មិនរួម ពេលខ្លឹមសារខាងក្នុងប្រែក្រោយបើក (របាយការណ៍ម្ចាស់ ៖ APK ផ្ទាំងរីកទំហំពេលស្ថានភាព ZTO ·
//    ស្លាកស្កេនបញ្ហាមកដល់ · PWA Android មិនរីកព្រោះផ្ទាំងពេញកម្ពស់អតិបរមារួចហើយ)។ ស្ថានភាពនៅ APK ៖ ខ្លឹមសារពេលបើកខ្លីជាងកម្ពស់អតិបរមា
//    (វីដេអូ ៖ ៦៧២ ក្នុង ៧២៥ CSS px)។ អក្សរខ្មែរក្នុង Chromium headless (Unifont) ខ្ពស់ជាងលើទូរស័ព្ទ ➜ 384×1080 (ទទឹងទូរស័ព្ទម្ចាស់) និងថេប្លេត
//    768×1200 ត្រូវចាប់ផ្តើមខ្លីជាងអតិបរមា (លក្ខខណ្ឌចាំបាច់ · ចន្លោះសល់ ~១៣០ · ~១៧០px ➜ Chromium កំណែផ្សេងរុំអក្សរខុសបន្តិច ក៏នៅខ្លីជាង)។ កាមេរ៉ាកំពុងបើក (getUserMedia មិនទាន់ឆ្លើយ) ដូចលើឧបករណ៍។
//    ការប្រែនៅក្នុងផ្ទាំង (បញ្ជី · សារ · ការបញ្ជាក់ · កញ្ចប់ ១ ➜ ៥ ➜ ១) ➜ ស៊ុម (top · bottom) ដដែល · របាខាងក្រោមនៅបាតផ្ទាំង។
async function palmSignStableFrame(browser, port) {
    const code = '77130500000021';
    const more = ['77130500000022', '77130500000023', '77130500000024', '77130500000025'];
    for (const [width, height, short] of [[384, 1080, true], [768, 1200, true], [384, 853, false], [320, 568, false], [1280, 900, false]]) {
        const ctx = await browser.newContext({ viewport: { width, height } });
        const page = await ctx.newPage();
        await page.addInitScript(() => {
            if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => new Promise(() => {});
        });
        page.on('dialog', (d) => d.dismiss().catch(() => {}));
        await page.route('**', (route) => route.request().url().startsWith('http://127.0.0.1:' + port) ? route.continue() : route.abort());
        await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
        await page.waitForTimeout(800);
        const tag = 'ZoeW Sign ZTO Palm ' + width + '×' + height + ' ៖ ';
        const ready = await page.evaluate(() => typeof openModalHelper === 'function' && !!window.palmSignState);
        check(ready, tag + 'មាន openModalHelper · palmSignState (audit build)');
        if (!ready) { await ctx.close(); continue; }
        await page.evaluate((c) => {
            const s = window.palmSignState;
            s.codes = [c];
            s.signMan = '';
            openModalHelper('ztoPalmSignModal');
        }, code);
        await page.waitForTimeout(900);
        const frame = () => page.evaluate(() => {
            const box = document.querySelector('#ztoPalmSignModal .modal-content');
            const foot = box && box.querySelector('.palm-sign-foot');
            if (!box || !foot) return null;
            const r = box.getBoundingClientRect();
            const f = foot.getBoundingClientRect();
            const used = [...box.children].reduce((sum, el) => sum + el.getBoundingClientRect().height + (parseFloat(getComputedStyle(el).marginTop) || 0) + (parseFloat(getComputedStyle(el).marginBottom) || 0), 0)
                - (parseFloat(getComputedStyle(foot).marginTop) || 0) + (parseFloat(getComputedStyle(box).paddingTop) || 0) + (parseFloat(getComputedStyle(box).paddingBottom) || 0);
            const cap = parseFloat(getComputedStyle(box).maxHeight);
            return { top: Math.round(r.top * 10) / 10, bottom: Math.round(r.bottom * 10) / 10, footGap: Math.round((r.bottom - f.bottom) * 10) / 10,
                rows: box.querySelectorAll('.palm-sign-code').length, spare: Math.round((cap - used) * 10) / 10 };
        });
        const base = await frame();
        check(!!base && base.rows === 1, tag + '(លក្ខខណ្ឌចាំបាច់) ផ្ទាំងបើក ជួរកញ្ចប់ ១', JSON.stringify(base));
        if (!base) { await ctx.close(); continue; }
        if (short) check(base.spare > 1, tag + '(លក្ខខណ្ឌចាំបាច់) ខ្លឹមសារពេលបើកខ្លីជាងកម្ពស់អតិបរមា (ដូច APK ម្ចាស់)', JSON.stringify(base));
        const steps = [
            ['ស្ថានភាព ZTO + ស្លាកស្កេនបញ្ហា', ([c]) => {
                const s = window.palmSignState;
                s.checked = { [c]: true };
                s.dispatchResults = [{ code: c, state: 'dispatched', proof: 'p', message: '✅' }];
                s.problemScans = { [c]: { action: '-579', time: '2026-12-14 09:24:41', message: 'ទាក់ទងអតិថិជនមិនបាន' } };
            }],
            ['សារព្រមាន ZTO + សារស្ថានភាព', ([c]) => {
                const s = window.palmSignState;
                s.warnings = { [c]: 'កញ្ចប់នេះមានបញ្ហា «ទាក់ទងអតិថិជនមិនបាន»។ សូមពិនិត្យជាមួយអតិថិជនមុនបញ្ជាក់។' };
                s.message = 'សូមអានសារ ZTO ហើយបញ្ជាក់ ឬបោះបង់។';
            }],
            ['ការបញ្ជាក់កញ្ចប់', ([c]) => {
                window.palmSignState.confirmation = { code: c, message: 'ZTO ស្នើឲ្យបញ្ជាក់កញ្ចប់នេះ មុនទទួល។', token: 't', codes: [c], current: () => true };
            }],
            ['កញ្ចប់ ១ ➜ ៥', ([c, rest]) => {
                const s = window.palmSignState;
                s.confirmation = null;
                s.codes = [c, ...rest];
            }],
            ['កញ្ចប់ ៥ ➜ ១ គ្មានសារ', ([c]) => {
                const s = window.palmSignState;
                s.codes = [c];
                s.problemScans = {};
                s.warnings = {};
                s.message = '';
                s.dispatchResults = [];
                s.checked = {};
            }]
        ];
        for (const [label, step] of steps) {
            await page.evaluate(step, [code, more]);
            await page.waitForTimeout(200);
            const now = await frame();
            check(!!now && Math.abs(now.top - base.top) < 0.6 && Math.abs(now.bottom - base.bottom) < 0.6,
                '⛔ ' + tag + label + ' ➜ ស៊ុមផ្ទាំងមិនរីក មិនរួម (ការប្រែនៅក្នុងផ្ទាំង)', JSON.stringify({ base, now }));
            check(!!now && Math.abs(now.footGap) <= 1, tag + label + ' ➜ របាសរុប + ប៊ូតុង នៅបាតផ្ទាំង', JSON.stringify(now));
        }
        await ctx.close();
    }
}

// ⛔ UI-3 ៖ banner «កំណែថ្មី» (`position: fixed; bottom: 0`) មិនត្រូវគ្របរបា Tab ខាងក្រោម (ទូរស័ព្ទ/ថេប្លេត < 992px) ៖ នៅពីលើរបា ·
//    របាលាក់ (`chrome-hidden`) ➜ ចុះដល់បាត · desktop (របា Tab នៅខាងលើ) ➜ នៅបាតដដែល។ វាស់ `getBoundingClientRect()` ក្នុង browser ពិត។
async function updateBannerLayout(browser, port) {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 900 } });
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    await page.route('**', (route) => route.request().url().startsWith('http://127.0.0.1:' + port) ? route.continue() : route.abort());
    await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(800);
    const ready = await page.evaluate(() => typeof showUpdateAvailableBanner === 'function');
    check(ready, 'ZoeW banner កំណែថ្មី ៖ មាន showUpdateAvailableBanner (audit build)');
    if (!ready) { await ctx.close(); return; }
    await page.evaluate(() => showUpdateAvailableBanner());
    await page.waitForTimeout(150);
    const probe = () => {
        const b = document.getElementById('zoeUpdateBanner');
        const t = document.getElementById('pageTabBar');
        if (!b || !t) return null;
        const br = b.getBoundingClientRect(), tr = t.getBoundingClientRect();
        return { bTop: br.top, bBottom: br.bottom, bH: br.height, tTop: tr.top, tBottom: tr.bottom, tH: tr.height, vh: window.innerHeight };
    };
    const phone = await page.evaluate(probe);
    check(!!phone && phone.bH > 20 && phone.tH > 20, 'ZoeW banner កំណែថ្មី ៖ ជាន់អប្បបរមា ៖ banner និងរបា Tab ត្រូវគូរ (ទូរស័ព្ទ)', JSON.stringify(phone));
    if (phone) {
        check(phone.bBottom <= phone.tTop + 1,
            '⛔ ZoeW banner កំណែថ្មី ៖ ទូរស័ព្ទ ➜ នៅពីលើរបា Tab (មិនគ្រប)', JSON.stringify(phone));
        check(phone.tBottom >= phone.vh - 1, 'ZoeW banner កំណែថ្មី ៖ របា Tab នៅបាតអេក្រង់ដដែល', JSON.stringify(phone));
    }
    const hidden = await page.evaluate((fn) => {
        document.body.classList.add('chrome-hidden');
        const out = (0, eval)('(' + fn + ')')();
        document.body.classList.remove('chrome-hidden');
        return out;
    }, probe.toString());
    check(!!hidden && hidden.bBottom >= hidden.vh - 1,
        'ZoeW banner កំណែថ្មី ៖ របា Tab លាក់ (`chrome-hidden`) ➜ banner ចុះដល់បាតអេក្រង់', JSON.stringify(hidden));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(200);
    const desk = await page.evaluate(probe);
    check(!!desk && desk.bBottom >= desk.vh - 1 && desk.tTop < desk.vh / 2,
        'ZoeW banner កំណែថ្មី ៖ desktop (របា Tab នៅខាងលើ) ➜ banner នៅបាតដដែល', JSON.stringify(desk));
    await ctx.close();
}

// ⛔ `page.evaluate` គ្មានពិដាន ហើយ HISTORY_ROW_PROBE រង់ចាំ `requestAnimationFrame` ➜ Chromium headless ដែលឈប់បញ្ចេញ frame ធ្វើឱ្យ checker
//    ព្យួរដល់ពិដាន run-all (កើតលើ CI) ដោយមិនប្រាប់ទទឹងណា ➜ ពិដានក្នុងមួយការវាស់ · ព្យួរម្តង ➜ ទំព័រថ្មី · ព្យួរលើទទឹងដដែលម្តងទៀត ➜ FAIL មានឈ្មោះទទឹង។
const HISTORY_ROW_PROBE_MAX_MS = 30000;
async function historyRowLayout(browser, port) {
    const open = async () => {
        const ctx = await browser.newContext({ viewport: { width: 412, height: 900 } });
        const page = await ctx.newPage();
        page.on('dialog', (d) => d.dismiss().catch(() => {}));
        await page.route('**', (route) => route.request().url().startsWith('http://127.0.0.1:' + port) ? route.continue() : route.abort());
        await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
        await page.waitForTimeout(800);
        return { ctx, page };
    };
    let { ctx, page } = await open();
    const ready = await page.evaluate(() => typeof renderHistory === 'function' && typeof openViewListModal === 'function');
    check(ready, 'ZoeW ជួរប្រវត្តិ ៖ មាន renderHistory · openViewListModal (audit build)');
    if (!ready) { await ctx.close(); return; }
    const probe = async (w, big, again = false) => {
        await page.setViewportSize({ width: w, height: 900 });
        const work = page.evaluate(HISTORY_ROW_PROBE, big);
        work.catch(() => {});
        let timer = null;
        const row = await Promise.race([work, new Promise((r) => { timer = setTimeout(r, HISTORY_ROW_PROBE_MAX_MS, null); })]).finally(() => clearTimeout(timer));
        if (row) return Object.assign({ w: w, big: big }, row);
        if (again) throw new Error('ZoeW ជួរប្រវត្តិ @' + w + 'px (' + (big ? 'ជួរច្រើន' : 'ជួរតិច') + ') ៖ ការវាស់ព្យួរលើស ' + HISTORY_ROW_PROBE_MAX_MS / 1000 + 's ២ ដង');
        console.log('  note  ZoeW ជួរប្រវត្តិ @' + w + 'px ៖ browser ឈប់ឆ្លើយ ➜ វាស់ម្តងទៀតលើទំព័រថ្មី');
        ctx.close().catch(() => {});
        ({ ctx, page } = await open());
        return probe(w, big, true);
    };
    const seen = [];
    for (const w of HISTORY_ROW_WIDTHS) {
        seen.push(await probe(w, false));
        seen.push(await probe(w, true));
    }
    const rowsOf = (pred) => seen.flatMap((s) => s.rowList.map((r) => Object.assign({ w: s.w, big: s.big }, r))).filter(pred);
    const show = (list) => JSON.stringify(list.slice(0, 4));
    const small = seen.filter((s) => !s.big);
    check(small.length === HISTORY_ROW_WIDTHS.length && small.every((s) => s.rows === 6) && seen.filter((s) => s.big).every((s) => s.rows >= 50),
        'ZoeW ជួរប្រវត្តិ ៖ ជាន់អប្បបរមា ៖ គូរជួរពិត ៦ ជួរ + ៥០ ជួរ (លេខរៀង ៣ ខ្ទង់) គ្រប់ទទឹង', JSON.stringify(seen.map((s) => [s.w, s.big, s.rows])));
    check(seen.every((s) => s.oldButtons === 0) && rowsOf((r) => r.badgeTag !== 'BUTTON').length === 0,
        'ZoeW ជួរប្រវត្តិ ៖ «កញ្ចប់សរុប» ជាប៊ូតុង · គ្មានប៊ូតុង «📦 បញ្ជី» ចាស់', show(rowsOf((r) => r.badgeTag !== 'BUTTON')));
    check(rowsOf((r) => !r.badgeClear).length === 0,
        '⛔ ZoeW ជួរប្រវត្តិ ៖ គ្មានធាតុណាបាំង «កញ្ចប់សរុប» (elementFromPoint គែមឆ្វេង · កណ្តាល · គែមស្តាំ គ្រប់ទទឹង)', show(rowsOf((r) => !r.badgeClear)));
    check(rowsOf((r) => !r.buttonsClear || r.buttonsHitPrice).length === 0,
        '⛔ ZoeW ជួរប្រវត្តិ ៖ ប៊ូតុងខល/បិទ មិនជាន់ធាតុណាក្នុងក្រឡាតម្លៃ ហើយគ្មានអ្វីបាំងវា', show(rowsOf((r) => !r.buttonsClear || r.buttonsHitPrice)));
    check(rowsOf((r) => !r.buttonsInCell).length === 0,
        '⛔ ZoeW ជួរប្រវត្តិ ៖ ប៊ូតុងសកម្មភាពនៅក្នុងក្រឡារបស់វា គ្រប់ទទឹង (ទូរស័ព្ទ · ថេប្លេត · desktop)', show(rowsOf((r) => !r.buttonsInCell)));
    check(rowsOf(() => true).length > 0 && rowsOf((r) => !r.buttonsFull).length === 0,
        '⛔ ZoeW ជួរប្រវត្តិ ៖ ប៊ូតុងខល/បិទ ទំហំតែមួយគ្រប់ទទឹង (padding 10px ឆ្វេង/ស្តាំ · កម្ពស់ ≥ 38px) — មិនបង្រួមតាមអេក្រង់',
        show(rowsOf((r) => !r.buttonsFull).map((r) => ({ w: r.w, id: r.id, pad: r.buttonPad }))));
    check(rowsOf((r) => r.fixPhone).length > 0 && rowsOf((r) => !r.buttonsOneLine && (r.fixPhone ? r.w >= 430 : r.w >= 390)).length === 0,
        'ZoeW ជួរប្រវត្តិ ៖ ប៊ូតុងខល/បិទ នៅបន្ទាត់តែមួយចាប់ពី 390px · «✏️ កែលេខ» ចាប់ពី 430px (Unifont · ក្រោមនោះ ៖ ប៊ូតុងទំហំដដែលបត់ចុះក្រោម មិនបង្រួម)',
        show(rowsOf((r) => !r.buttonsOneLine && (r.fixPhone ? r.w >= 430 : r.w >= 390))));
    check(seen.every((s) => s.colSkew !== null && s.colSkew <= 1),
        '⛔ ZoeW ជួរប្រវត្តិ ៖ ជួរឈរ «Locker/តម្លៃ/ចំនួន» នៅចំកណ្តាលតារាង គ្រប់ទទឹង (កណ្តាលជួរឈរ − កណ្តាលតារាង ≤ 1px)',
        JSON.stringify(seen.filter((s) => !(s.colSkew <= 1)).map((s) => [s.w, s.colSkew]).filter((x, i, a) => a.findIndex((y) => y[0] === x[0]) === i)));
    check(rowsOf((r) => !r.big && r.bigMoney).length === HISTORY_ROW_WIDTHS.length * 2 && rowsOf((r) => !r.priceInCell).length === 0,
        '⛔ ZoeW ជួរប្រវត្តិ ៖ លុយច្រើនខ្ទង់ ($1234.56 · COD $987.65 + DOD $245.50 · រៀល ៧ ខ្ទង់) នៅក្នុងក្រឡា «Locker/តម្លៃ/ចំនួន» គ្រប់ទទឹង (មិនហៀរទៅក្រោមប៊ូតុង)',
        'ជួរលុយធំ ' + rowsOf((r) => !r.big && r.bigMoney).length + ' · ' + show(rowsOf((r) => !r.priceInCell).map((r) => [r.w, r.id])));
    check(rowsOf((r) => !r.moneyWhole).length === 0,
        'ZoeW ជួរប្រវត្តិ ៖ ចំនួនលុយ (ឧ. «$1234.56») នៅបន្ទាត់តែមួយ មិនបំបែកពាក់កណ្តាលលេខ គ្រប់ទទឹង',
        show(rowsOf((r) => !r.moneyWhole).map((r) => [r.w, r.id])));
    check(small.every((s) => s.headText === 'Locker/តម្លៃ/ចំនួន'),
        '⛔ ZoeW ជួរប្រវត្តិ ៖ ចំណងជើងជួរឈរទី ៣ = «Locker/តម្លៃ/ចំនួន» (លំដាប់ដូចធាតុក្នុងក្រឡា ៖ ស្លាក Locker · តម្លៃ · «កញ្ចប់សរុប»)',
        JSON.stringify(small.map((s) => s.headText).filter((t, i, a) => a.indexOf(t) === i)));
    check(rowsOf((r) => !(r.priceSkew <= 2)).length === 0 && seen.every((s) => s.headSkew !== null && s.headSkew <= 2),
        '⛔ ZoeW ជួរប្រវត្តិ ៖ ជួរឈរ «Locker/តម្លៃ/ចំនួន» នៅចំកណ្តាលក្រឡា គ្រប់ទទឹង ៖ ចំណងជើង · ស្លាក Locker · បន្ទាត់តម្លៃនីមួយៗ · «កញ្ចប់សរុប» (គម្លាតឆ្វេង − ស្តាំ ≤ 2px)',
        JSON.stringify({ head: seen.filter((s) => !(s.headSkew <= 2)).map((s) => [s.w, s.headSkew]).slice(0, 4),
            rows: rowsOf((r) => !(r.priceSkew <= 2)).map((r) => [r.w, r.id, r.priceSkew]).slice(0, 6) }));
    check(rowsOf((r) => r.numberHitsCustomer).length === 0,
        '⛔ ZoeW ជួរប្រវត្តិ ៖ លេខរៀង (រួមទាំង ៣ ខ្ទង់ និងស្លាកពណ៌) មិនជាន់ក្រឡាអតិថិជន', show(rowsOf((r) => r.numberHitsCustomer)));
    const chips = rowsOf((r) => !r.big && !!r.chip);
    check(chips.length === HISTORY_ROW_WIDTHS.length * 5,
        'ZoeW ជួរប្រវត្តិ ៖ ជាន់អប្បបរមា ៖ ប្រភពបង្ហាញលើ ៥ ជួរដែលមាន `origins` គ្រប់ទទឹង (ទិសផ្ទុយ ៖ ជួរ A គ្មាន)',
        'ឃើញ ' + chips.length + ' · ' + show(rowsOf((r) => !r.big && r.id === 'A' && !!r.chip)));
    check(chips.every((r) => r.chip.inCell && !r.chip.hitsSibling),
        '⛔ ZoeW ជួរប្រវត្តិ ៖ ប្រភពនៅក្នុងក្រឡាអតិថិជន មិនជាន់ស្លាក · លេខទូរស័ព្ទ · ម៉ោង', show(chips.filter((r) => !r.chip.inCell || r.chip.hitsSibling)));
    check(chips.filter((r) => r.id === 'E').every((r) => r.chip.cut) && chips.filter((r) => r.id === 'B' || r.id === 'F').every((r) => !r.chip.cut),
        'ZoeW ជួរប្រវត្តិ ៖ ប្រភពវែងកាត់ (…) · «🇨🇳 ចិន» បង្ហាញពេញ', show(chips.filter((r) => (r.id === 'E' && !r.chip.cut) || ((r.id === 'B' || r.id === 'F') && r.chip.cut))));
    check(small.every((s) => s.widthsChanged === 0),
        '⛔ ZoeW ជួរប្រវត្តិ ៖ ប្រភពមិនប្តូរទទឹងជួរឈរ', JSON.stringify(small.filter((s) => s.widthsChanged).map((s) => [s.w, s.widthsChanged])));
    check(chips.every((r) => r.grew <= r.chip.oneLine + 1),
        'ZoeW ជួរប្រវត្តិ ៖ ប្រភពបន្ថែមកម្ពស់ជួរយ៉ាងច្រើនមួយបន្ទាត់ (កម្ពស់ធាតុខ្ពស់បំផុតក្នុងក្រឡា + គម្លាតពិត)',
        show(chips.filter((r) => r.grew > r.chip.oneLine + 1)));

    await page.setViewportSize({ width: 320, height: 900 });
    await page.evaluate(HISTORY_ROW_PROBE, false);
    let opened = null;
    try {
        await page.click('#historyTableBody tr[data-id="D"] .count-badge', { timeout: 4000 });
        await page.waitForTimeout(250);
        opened = await page.evaluate(() => {
            const modal = document.getElementById('viewListModal');
            const list = document.getElementById('barcodeListContainer');
            return { shown: !!modal && getComputedStyle(modal).display !== 'none', text: list ? list.textContent : '' };
        });
    } catch (e) { opened = { error: String(e && e.message).split('\n')[0] }; }
    check(!!opened && opened.shown && ['ZTD001', 'ZTD002', 'ZTD003'].every((c) => opened.text.indexOf(c) !== -1)
        && /វៀតណាម/.test(opened.text) && /ចិន/.test(opened.text),
        '⛔ ZoeW ជួរប្រវត្តិ ៖ ចុច «កញ្ចប់សរុប» ពិត (320px) ➜ ប្រអប់បញ្ជី barcode ទាំង ៣ របស់ជួរនោះ ជាមួយប្រភពនីមួយៗ',
        JSON.stringify(opened && { shown: opened.shown, error: opened.error, text: String(opened.text || '').slice(0, 160) }));
    await ctx.close();
}

// ⛔ របាយការណ៍ម្ចាស់គម្រោង (iOS 26/27) ៖ App លើ Home Screen ៖ iOS គូរ «scroll edge effect» (ផ្ទៃព្រិល) ក្រោមរបារម៉ោង។ ការរុញ navbar · ☰ · 🔔
//    ចុះក្រោមផ្ទៃនោះ (2.50.244–245) ទុកចន្លោះទទេខាងលើធំពេក (ម្ចាស់គម្រោង ៖ «មិនស្អាត»)។ ប្រភព WebKit (អានផ្ទាល់) ៖ WKWebView លាក់ផ្ទៃព្រិល
//    តែពេលវាលាបពណ៌ header របស់ទំព័រក្រោមម៉ោង (`_shouldHideTopScrollPocket` ➜ `_hasVisibleColorExtensionView`) ហើយលាបបានតែពេលមានផ្ទៃ
//    ដែលរបារម៉ោងគ្រប (obscured inset លើ > 0 · `_updateFixedColorExtensionViews`) និង header fixed/sticky ពេញទទឹង (≥ 0.9) មានពណ៌រឹង នៅចំណុច
//    កណ្តាលគែមលើ (`LocalFrameView::fixedContainerEdges`)។ `black-translucent` ដាក់ទំព័រក្រោមម៉ោង ➜ គ្មានផ្ទៃគ្រប ➜ ព្រិលជានិច្ច (Apple ៖
//    WebKit bug 317153 ឲ្យលុប key នេះ)។ ➜ ច្បាប់ ៖ meta = `default` · ក្នុង standalone safe លើ = ០ ➜ navbar · ☰ · 🔔 គ្មាន padding បន្ថែម ·
//    navbar ជាធាតុដែល WebKit លាបពណ៌បាន។ ក្លែង ៖ `navigator.standalone` + safe-area ពិតតាម CDP ៖ viewport = អេក្រង់ − របារម៉ោង (safe លើ ០)។
//    ទិសផ្ទុយ ៖ Safari tab (safe លើ ៥៩) ➜ ៨ + safe ដដែល · ទទឹង ≥ 992 ➜ ១២។
//    ម្ចាស់គម្រោងស្នើ (Liquid Glass) ៖ របា Tab លើ iOS PWA ជាគ្រាប់កញ្ចក់អណ្តែត (`.page-tabbar::before`) ៖ ធុងនៅពេញទទឹងបាតអេក្រង់ ថ្លា · មិនទទួលការចុច
//    (ចុចចន្លោះក្រៅគ្រាប់ ➜ បញ្ជីខាងក្រោម) ➜ `--tabbar-height` · `--chrome-bottom` · ការលាក់ `translate3d(0, 100%, 0)` (ឯកសារជាប់សោ) នៅដដែល ហើយរុញគ្រាប់
//    ចេញពីអេក្រង់ទាំងស្រុង។ គ្រាប់ ៖ មានគម្លាតពីគែម ≥ `IOS_TABBAR_PILL_SIDE_MIN_PX` · ទទឹង ≤ `IOS_TABBAR_PILL_MAX_W` កណ្តាល · មូលពេញ · blur ·
//    នៅលើបន្ទាត់ Home ≥ `IOS_TABBAR_PILL_GAP_MIN_PX` (គែមលើបន្ទាត់ Home ១៣pt) · Tab នៅក្នុងគ្រាប់ · ផ្ទៃចុច ≥ ៤៤ (បញ្ឈរ) · ≥ ៣២ (ផ្តេក) · Tab
//    ឈប់ ≥ `IOS_HOME_INDICATOR_CLEAR_PX` ពីគែមក្រោម។ ទិសផ្ទុយ ៖ Safari tab · ទទឹង ≥ 992 គ្មានគ្រាប់ · Android · APK គ្មាន `ios-standalone`។
//    App ដែលដាក់លើ Home Screen មុនប្តូរ meta រក្សា `black-translucent` រហូតម្ចាស់ដាក់ App ម្តងទៀត (iOS អាន meta តែពេលដាក់) ➜ `html.ios-scroll-edge`
//    រក្សា padding គេចផ្ទៃព្រិល (navbar + `IOS_LEGACY_EDGE_NAV_PX` · ☰ · 🔔 + `IOS_LEGACY_EDGE_DRAWER_PX`) ដែលធ្លាក់ដល់ ០ ពេល safe លើ = ០ (`min(…, safe × 100)`)។
const IOS_TABBAR_PILL_MAX_W = 360;
const IOS_TABBAR_PILL_SIDE_MIN_PX = 16;
const IOS_TABBAR_PILL_GAP_MIN_PX = 14;
const IOS_TABBAR_PILL_PAD_MAX_PX = 14;
const IOS_HOME_INDICATOR_CLEAR_PX = 19;
const IOS_LEGACY_EDGE_NAV_PX = 24;
const IOS_LEGACY_EDGE_DRAWER_PX = 18;
async function iosChromeLayout(browser, port) {
    const indexHtml = fs.readFileSync(path.join(ROOT, 'ZoeW', 'index.html'), 'utf8');
    const statusMeta = (indexHtml.match(/<meta\s+name="apple-mobile-web-app-status-bar-style"\s+content="([^"]*)"/) || [])[1];
    check(statusMeta === 'default',
        '⛔ ZoeW index.html ៖ apple-mobile-web-app-status-bar-style = default (ទំព័រក្រោមរបារម៉ោង ➜ iOS លាបពណ៌ navbar ជំនួសផ្ទៃព្រិល · ⛔ black-translucent)',
        'meta=' + statusMeta);
    const cases = [
        { name: 'iPhone 16 Pro PWA បញ្ឈរ', w: 402, h: 812, safe: 0, bottom: 34, standalone: true },
        { name: 'iPhone SE PWA', w: 375, h: 647, safe: 0, bottom: 0, standalone: true },
        { name: 'iPad PWA បញ្ឈរ', w: 820, h: 1156, safe: 0, bottom: 20, standalone: true },
        { name: 'iPhone PWA ផ្តេក', w: 852, h: 393, safe: 0, bottom: 21, standalone: true },
        { name: 'iPhone Safari tab', w: 393, h: 852, safe: 59, bottom: 34, standalone: false },
        { name: 'iPhone 16 Pro PWA ដាក់មុនប្តូរ meta (black-translucent)', w: 402, h: 874, safe: 62, bottom: 34, standalone: true, legacy: true },
        { name: 'iPad PWA ផ្តេក', w: 1180, h: 796, safe: 0, bottom: 20, standalone: true, wide: true },
        { name: 'iPad 13" PWA បញ្ឈរ', w: 1032, h: 1352, safe: 0, bottom: 20, standalone: true, wide: true },
        { name: 'iPad Safari tab ផ្តេក', w: 1180, h: 820, safe: 24, bottom: 20, standalone: false, wide: true }
    ];
    for (const c of cases) {
        const ctx = await browser.newContext({ viewport: { width: c.w, height: c.h }, hasTouch: true, isMobile: true });
        const page = await ctx.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.addInitScript(() => window.addEventListener('unhandledrejection', (ev) => {
            const m = ev.reason && ev.reason.message ? ev.reason.message : String(ev.reason);
            setTimeout(() => { throw new Error('unhandledrejection: ' + m); }, 0);
        }));
        page.on('dialog', (d) => d.dismiss().catch(() => {}));
        await page.route('**', (route) => route.request().url().startsWith('http://127.0.0.1:' + port) ? route.continue() : route.abort());
        const cdp = await ctx.newCDPSession(page);
        const safeSet = await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: c.safe, left: 0, right: 0, bottom: c.bottom } })
            .then(() => true, () => false);
        if (c.standalone) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true, configurable: true }));
        await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
        await page.waitForTimeout(900);
        const g = await page.evaluate(async () => {
            if (typeof openModalIds === 'function' && typeof closeModal === 'function') openModalIds().slice().forEach((id) => closeModal(id));
            document.body.classList.remove('boot-reveal');
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            await new Promise((r) => setTimeout(r, 200));
            const nav = document.querySelector('.app-navbar');
            const probe = document.createElement('div');
            probe.style.cssText = 'position:fixed;top:0;height:env(safe-area-inset-top, 0px);width:1px;visibility:hidden;pointer-events:none';
            document.body.appendChild(probe);
            const safe = probe.getBoundingClientRect().height;
            probe.remove();
            const nb = nav.getBoundingClientRect();
            const ncs = getComputedStyle(nav);
            const hit = document.elementFromPoint(innerWidth / 2, 4);
            const bg = ncs.backgroundColor.match(/[\d.]+/g) || [];
            const pages = document.getElementById('appPages');
            const px = (n) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(n)) || 0;
            const tb = document.getElementById('pageTabBar').getBoundingClientRect();
            return {
                cls: document.documentElement.className, safe, navTop: nb.top, navH: nav.offsetHeight, padTop: parseFloat(ncs.paddingTop),
                edge: { hitNav: !!hit && (hit === nav || nav.contains(hit)), position: ncs.position, widthRatio: nb.width / innerWidth,
                    opaque: bg.length >= 3 && (bg.length < 4 || parseFloat(bg[3]) === 1), backdrop: ncs.backdropFilter || ncs.webkitBackdropFilter || 'none' },
                chromeTop: px('--chrome-top'), pagesPad: parseFloat(getComputedStyle(pages).paddingTop),
                navBottom: nb.bottom, tabTop: tb.top, tabBottom: tb.bottom, pagesTop: pages.getBoundingClientRect().top
            };
        });
        const label = 'ZoeW navbar ' + c.name + ' (safe ' + c.safe + ')';
        check(safeSet && Math.abs(g.safe - c.safe) <= 0.5, label + ' ៖ ជាន់អប្បបរមា ៖ safe-area env ពិតតាម CDP', JSON.stringify({ safeSet, safe: g.safe }));
        const wantPad = c.legacy ? 8 + g.safe + IOS_LEGACY_EDGE_NAV_PX : c.wide ? 12 : 8 + g.safe;
        check(Math.abs(g.padTop - wantPad) <= 0.5,
            (c.standalone ? '⛔ ' : 'ទិសផ្ទុយ ៖ ') + label + ' ៖ padding navbar = ' + (c.legacy ? '៨ + safe + ' + IOS_LEGACY_EDGE_NAV_PX + ' (App ដាក់មុនប្តូរ meta ៖ logo ចេញពីផ្ទៃព្រិល)' :
                (c.wide ? '១២' : '៨ + safe') + ' (គ្មានចន្លោះគេចផ្ទៃព្រិល)'),
            JSON.stringify({ cls: g.cls, padTop: g.padTop, safe: g.safe, want: wantPad }));
        if (c.standalone) {
            check(g.edge.hitNav && /^(fixed|sticky)$/.test(g.edge.position) && g.edge.widthRatio >= 0.9 && g.edge.opaque && g.edge.backdrop === 'none',
                '⛔ ' + label + ' ៖ navbar = header ដែល WebKit លាបពណ៌ក្រោមម៉ោងបាន (fixed/sticky · ទទឹង ≥ 0.9 · ពណ៌រឹង · គ្មាន backdrop-filter · នៅកណ្តាលគែមលើ)',
                JSON.stringify(g.edge));
        }
        if (c.wide) {
            check(Math.abs(g.chromeTop - g.navH) <= 1 && g.navTop <= 0.5 && g.tabTop >= g.navBottom - 0.5 && g.pagesTop >= g.tabBottom - 0.5 && errors.length === 0,
                label + ' ៖ `--chrome-top` = កម្ពស់ navbar ពិត · navbar ➜ របា Tab ➜ បញ្ជី តាមលំដាប់ មិនជាន់គ្នា · គ្មាន pageerror',
                JSON.stringify({ chromeTop: g.chromeTop, navH: g.navH, navBottom: g.navBottom, tabTop: g.tabTop, tabBottom: g.tabBottom, pagesTop: g.pagesTop, errors: errors.slice(0, 2) }));
        } else {
            check(Math.abs(g.chromeTop - g.navH) <= 1 && Math.abs(g.pagesPad - (g.chromeTop + 8)) <= 1 && errors.length === 0,
                label + ' ៖ `--chrome-top` = កម្ពស់ navbar ពិត · កាតបញ្ជីចាប់ផ្តើមក្រោម navbar · គ្មាន pageerror',
                JSON.stringify({ chromeTop: g.chromeTop, navH: g.navH, pagesPad: g.pagesPad, errors: errors.slice(0, 2) }));
        }
        for (const d of [{ id: 'sideDrawer', open: 'openSideDrawer', name: '☰' }, { id: 'notifyDrawer', open: 'openNotifyDrawer', name: '🔔' }]) {
            const dm = await page.evaluate(async (o) => {
                if (typeof window[o.open] !== 'function' || typeof closeSideDrawer !== 'function') return { missing: o.open };
                window[o.open]();
                if (typeof commitNow === 'function') commitNow();
                await new Promise((r) => setTimeout(r, 450));
                const dr = document.getElementById(o.id);
                if (!dr || !dr.querySelector('.drawer-head')) return { missing: o.id };
                const db = dr.getBoundingClientRect();
                const out = { open: dr.classList.contains('open') && db.left >= -1 && db.right <= innerWidth + 1, padTop: parseFloat(getComputedStyle(dr).paddingTop) };
                closeSideDrawer();
                if (typeof commitNow === 'function') commitNow();
                await new Promise((r) => setTimeout(r, 350));
                return out;
            }, { id: d.id, open: d.open });
            const dl = 'ZoeW ' + d.name + ' ' + c.name + ' (safe ' + c.safe + ')';
            const wantDrawer = g.safe + (c.legacy ? IOS_LEGACY_EDGE_DRAWER_PX : 0);
            check(!dm.missing && dm.open && Math.abs(dm.padTop - wantDrawer) <= 0.5,
                (c.standalone ? '⛔ ' : 'ទិសផ្ទុយ ៖ ') + dl + ' ៖ padding លើ = safe' + (c.legacy ? ' + ' + IOS_LEGACY_EDGE_DRAWER_PX + ' (App ដាក់មុនប្តូរ meta)' : ' (គ្មានចន្លោះគេចផ្ទៃព្រិល)'),
                JSON.stringify({ missing: dm.missing, open: dm.open, padTop: dm.padTop, safe: g.safe, want: wantDrawer }));
        }
        const t = await page.evaluate(async () => {
            const bar = document.getElementById('pageTabBar');
            const probe = document.createElement('div');
            probe.style.cssText = 'position:fixed;bottom:0;height:env(safe-area-inset-bottom, 0px);width:1px;visibility:hidden;pointer-events:none';
            document.body.appendChild(probe);
            const safeBottom = probe.getBoundingClientRect().height;
            probe.remove();
            const bb = bar.getBoundingClientRect();
            const tabs = [...bar.querySelectorAll('.page-tab')].map((el) => el.getBoundingClientRect());
            const cs = getComputedStyle(bar);
            const ps = getComputedStyle(bar, '::before');
            const pillOn = ps.content !== 'none' && ps.content !== 'normal';
            const pill = pillOn ? { left: bb.left + parseFloat(ps.left), right: bb.right - parseFloat(ps.right), top: bb.top + parseFloat(ps.top), bottom: bb.bottom - parseFloat(ps.bottom) } : null;
            const side = document.elementFromPoint(3, bb.top + bb.height / 2);
            const out = {
                ios: document.documentElement.classList.contains('ios-standalone'), safeBottom, barH: bar.offsetHeight, barBottom: bb.bottom, vh: innerHeight, vw: innerWidth,
                tabH: Math.min(...tabs.map((r) => r.height)), tabBottom: Math.max(...tabs.map((r) => r.bottom)), tabTop: Math.min(...tabs.map((r) => r.top)),
                tabLeft: Math.min(...tabs.map((r) => r.left)), tabRight: Math.max(...tabs.map((r) => r.right)),
                padTop: parseFloat(cs.paddingTop), padBottom: parseFloat(cs.paddingBottom), barBg: cs.backgroundColor, barEvents: cs.pointerEvents,
                tabEvents: getComputedStyle(bar.querySelector('.page-tab')).pointerEvents, sideThrough: !side || !bar.contains(side),
                pillOn, pill, pillRadius: pillOn ? parseFloat(ps.borderTopLeftRadius) : 0, pillBlur: pillOn ? (ps.backdropFilter || ps.webkitBackdropFilter || '') : '',
                tabbarVar: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tabbar-height')) || 0
            };
            if (typeof window.hideAppChrome === 'function' && typeof window.showAppChrome === 'function') {
                window.hideAppChrome();
                await new Promise((r) => setTimeout(r, 500));
                out.hiddenTop = bar.getBoundingClientRect().top;
                window.showAppChrome();
                await new Promise((r) => setTimeout(r, 500));
                out.shownAgainTop = bar.getBoundingClientRect().top;
            }
            return out;
        });
        const tl = 'ZoeW របា Tab ' + c.name + ' (safe បាត ' + Math.round(t.safeBottom) + ')';
        if (c.wide) {
            check(Math.abs(t.padTop) <= 0.5 && Math.abs(t.padBottom) <= 0.5 && Math.abs(t.tabbarVar - t.barH) <= 1 && !t.pillOn,
                'ទិសផ្ទុយ ៖ ' + tl + ' ៖ ទទឹង ≥ 992 ៖ របា Tab នៅក្រោម navbar · padding លើក្រោម ០ ដដែល · គ្មានគ្រាប់កញ្ចក់ · `--tabbar-height` = កម្ពស់ពិត',
                JSON.stringify(t));
            for (const pg of ['data', 'entry']) {
                const k = await page.evaluate(async (name) => {
                    if (typeof switchAppPage !== 'function') return { missing: 'switchAppPage' };
                    switchAppPage(name);
                    if (typeof commitNow === 'function') commitNow();
                    await new Promise((r) => setTimeout(r, 300));
                    const act = document.querySelector('.app-page.active');
                    const main = act && act.querySelector('.page-main'), side = act && act.querySelector('.page-side');
                    if (!main || !side) return { missing: 'page-main/page-side' };
                    const probe = document.createElement('div');
                    probe.style.cssText = 'position:fixed;bottom:0;height:env(safe-area-inset-bottom, 0px);width:1px;visibility:hidden;pointer-events:none';
                    document.body.appendChild(probe);
                    const safeBottom = probe.getBoundingClientRect().height;
                    probe.remove();
                    return { vh: innerHeight, body: document.body.getBoundingClientRect().height, safeBottom, mainBottom: main.getBoundingClientRect().bottom,
                        mainH: main.getBoundingClientRect().height, sideBottom: side.getBoundingClientRect().bottom };
                }, pg);
                const kl = 'ZoeW កាតទំព័រ ' + (pg === 'data' ? 'ទិន្នន័យ' : 'ស្កេន') + ' ' + c.name + ' (safe បាត ' + Math.round(k.safeBottom || 0) + ')';
                if (c.standalone) {
                    check(!k.missing && k.safeBottom === c.bottom && k.body - k.vh >= c.bottom - 0.5 && k.mainBottom <= k.vh - k.safeBottom + 0.5 &&
                        k.mainBottom >= k.vh - Math.max(14, k.safeBottom) - 1 && k.sideBottom <= k.vh - k.safeBottom + 0.5 && k.mainH >= 300,
                        '⛔ ' + kl + ' ៖ ទទឹង ≥ 992 ៖ body ពង្រីកក្រោម viewport ដោយ safe បាត ➜ កាតបញ្ជី និងជួរឈរឆ្វេងឈប់លើតំបន់បន្ទាត់ Home (ក្នុងអេក្រង់ · គែមក្រោមមើលឃើញ) · កាតដល់ជិតបាត',
                        JSON.stringify(k));
                } else {
                    check(!k.missing && Math.abs(k.mainBottom - (k.vh - 14)) <= 1,
                        'ទិសផ្ទុយ ៖ ' + kl + ' ៖ Safari tab ≥ 992 ៖ កាតបញ្ជីឈប់ ១៤px លើបាត viewport ដដែល', JSON.stringify(k));
                }
            }
        } else if (c.standalone) {
            const portrait = c.h > c.w;
            const p = t.pill || { left: 0, right: 0, top: 0, bottom: 0 };
            const pillW = p.right - p.left, pillH = p.bottom - p.top;
            check(t.ios && t.pillOn && /blur\(/.test(t.pillBlur) && t.pillRadius >= pillH / 2 - 0.5 && /rgba\(0, 0, 0, 0\)|transparent/.test(t.barBg) &&
                p.left >= IOS_TABBAR_PILL_SIDE_MIN_PX - 0.5 && t.vw - p.right >= IOS_TABBAR_PILL_SIDE_MIN_PX - 0.5 && Math.abs(p.left - (t.vw - p.right)) <= 1 &&
                pillW <= IOS_TABBAR_PILL_MAX_W + 0.5 && t.vh - p.bottom >= IOS_TABBAR_PILL_GAP_MIN_PX - 0.5,
                '⛔ ' + tl + ' ៖ Liquid Glass ៖ គ្រាប់កញ្ចក់អណ្តែត (blur · មូលពេញ · ធុងថ្លា) · គម្លាតគែម ≥ ' + IOS_TABBAR_PILL_SIDE_MIN_PX + ' · កណ្តាល · ទទឹង ≤ ' +
                IOS_TABBAR_PILL_MAX_W + ' · លើបន្ទាត់ Home ≥ ' + IOS_TABBAR_PILL_GAP_MIN_PX + 'px', JSON.stringify(t));
            check(t.tabLeft >= p.left - 0.5 && t.tabRight <= p.right + 0.5 && t.tabTop >= p.top - 0.5 && t.tabBottom <= p.bottom + 0.5 &&
                pillH - t.tabH <= IOS_TABBAR_PILL_PAD_MAX_PX + 0.5 && t.tabH >= (portrait ? 44 : 32) - 0.5 && t.barBottom - t.tabBottom >= IOS_HOME_INDICATOR_CLEAR_PX - 0.5,
                '⛔ ' + tl + ' ៖ Tab នៅក្នុងគ្រាប់ (ចន្លោះ ≤ ' + IOS_TABBAR_PILL_PAD_MAX_PX + 'px) · ផ្ទៃចុច ≥ ' + (portrait ? 44 : 32) + 'px · Tab ឈប់ ≥ ' +
                IOS_HOME_INDICATOR_CLEAR_PX + 'px ពីគែមក្រោម', JSON.stringify(t));
            check(t.barEvents === 'none' && t.tabEvents === 'auto' && t.sideThrough && t.barBottom >= t.vh - 0.5 && Math.abs(t.tabbarVar - t.barH) <= 1 &&
                t.hiddenTop >= t.vh - 0.5 && Math.abs(t.shownAgainTop - (t.barBottom - t.barH)) <= 1,
                '⛔ ' + tl + ' ៖ ចុចក្រៅគ្រាប់ទៅដល់បញ្ជី · ធុងដល់គែមក្រោម (`--tabbar-height` = កម្ពស់ពិត) ➜ auto-hide រុញគ្រាប់ចេញពីអេក្រង់ទាំងស្រុង ហើយត្រឡប់មកវិញ',
                JSON.stringify(t));
        } else {
            check(!t.ios && !t.pillOn && Math.abs(t.padTop - 6) <= 0.5 && Math.abs(t.padBottom - (6 + t.safeBottom)) <= 0.5,
                'ទិសផ្ទុយ ៖ ' + tl + ' ៖ Safari tab (មិន standalone) ៖ គ្មានគ្រាប់កញ្ចក់ · padding របា Tab ៦ · ៦ + safe ដដែល', JSON.stringify(t));
        }
        await ctx.close();
    }
}

// ⛔ checker កាត់បណ្តាញ ➜ Google Fonts មិនមកដល់ ➜ បើម៉ាស៊ីនគ្មាន font របស់ App ការវាស់ទំហំទាំងអស់ធ្វើលើ font ជំនួសដែលអតិថិជនមិនដែលឃើញ
// (វាស់បាន ៖ អត្ថបទ ២ ភាគ ៣ ខុសទទឹងលើស ៥%) ➜ CI (STRICT) ត្រូវមាន font ពិត · ម៉ាស៊ីនផ្សេង ➜ NOTE
const FONT_SAMPLES = { 'Kantumruy Pro': 'កញ្ចប់សរុប ត្រឡប់មកវិញ', Inter: '$1,234.50 Barcode WMwm' };
async function appFontsInUse(page, app) {
    const seen = await page.evaluate((samples) => {
        const link = document.getElementById('webFontCss');
        const names = link ? new URL(link.href).searchParams.getAll('family').map((family) => family.split(':')[0]) : [];
        const pen = document.createElement('canvas').getContext('2d');
        const width = (family, text) => { pen.font = '600 40px ' + family; return Math.round(pen.measureText(text).width * 10) / 10; };
        const used = getComputedStyle(document.body).fontFamily;
        return names.map((name) => {
            const text = samples[name] || '';
            return { name, asked: used.includes(name), real: width('"' + name + '", monospace', text), other: width('"ZoeNoSuchFont", monospace', text) };
        });
    }, FONT_SAMPLES);
    const missing = seen.filter((font) => font.real === font.other).map((font) => font.name);
    check(seen.length >= 2 && seen.every((font) => font.asked && FONT_SAMPLES[font.name] && font.other > 0),
        app + ': font ដែល index.html ទាញ (' + seen.map((font) => font.name).join(' · ') + ') មានក្នុង font-family របស់ body និងមានអត្ថបទគំរូ', JSON.stringify(seen));
    if (process.env.RUNALL_STRICT === '1') {
        check(missing.length === 0, '⛔ ' + app + ': ការវាស់ទំហំប្រើ font ពិតរបស់ App',
            'ខ្វះ ' + missing.join(' · ') + ' ➜ bash tools/actions-runners/prepare-audit-cache.sh fonts · ' + JSON.stringify(seen));
    } else if (missing.length) console.log('  NOTE  ' + app + ': វាស់ដោយ font ជំនួស (ខ្វះ ' + missing.join(' · ') + ') ➜ bash tools/actions-runners/prepare-audit-cache.sh fonts');
}

(async () => {
    const browser = await chromium.launch({ executablePath: CHROME });
    for (const app of ['ZoeW', 'ZoeKeyGen']) {
        console.log('\n=== ' + app + ' ===');
        const dir = path.join(ROOT, app);
        const server = await serve(dir);
        const port = server.address().port;
        const shape = {};
        const modalUnits = {};
        for (const size of SIZES) {
            const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h } });
            const page = await ctx.newPage();
            page.on('dialog', (d) => d.dismiss().catch(() => {}));
            await page.route('**', (route) => route.request().url().startsWith('http://127.0.0.1:' + port) ? route.continue() : route.abort());
            await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
            await page.waitForTimeout(1200);

            if (size === SIZES[0]) await appFontsInUse(page, app);
            const report = await page.evaluate((allowSrc) => {
                const allow = new RegExp(allowSrc);
                const out = { pageScrollX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, offenders: [], tiny: [], modals: [] };
                const vw = document.documentElement.clientWidth;
                const seen = new Set();
                document.querySelectorAll('*').forEach((el) => {
                    const cs = getComputedStyle(el);
                    if (cs.display === 'none' || cs.visibility === 'hidden') return;
                    const r = el.getBoundingClientRect();
                    if (r.width === 0 && r.height === 0) return;
                    // លើសគែមស្តាំ ឬចេញក្រៅឆ្វេង
                    if ((r.right > vw + 1 || r.left < -1) && !allow.test(el.tagName)) {
                        let p = el.parentElement, scrollable = false;
                        while (p) {
                            const pcs = getComputedStyle(p);
                            if (/(auto|scroll)/.test(pcs.overflowX)) { scrollable = true; break; }
                            p = p.parentElement;
                        }
                        if (!scrollable) {
                            const key = el.tagName + '#' + (el.id || '') + '.' + (el.className || '').toString().slice(0, 40);
                            if (!seen.has(key)) { seen.add(key); out.offenders.push({ key, right: Math.round(r.right), vw }); }
                        }
                    }
                    // គោលដៅចុចតូចពេក (ប៊ូតុងពិត ដែលមើលឃើញ)
                    if ((el.tagName === 'BUTTON' || (el.tagName === 'A' && el.getAttribute('href'))) && r.width > 0 && (r.height < 24 || r.width < 24)) {
                        const key = el.tagName + '#' + (el.id || '') + '.' + (el.className || '').toString().slice(0, 30);
                        if (!seen.has('t' + key)) { seen.add('t' + key); out.tiny.push({ key, w: Math.round(r.width), h: Math.round(r.height) }); }
                    }
                });
                return out;
            }, ALLOW_OVERFLOW.source);

            const label = app + ' @' + size.w + 'px';
            check(!report.pageScrollX, label + ': គ្មាន scroll ផ្តេកលើទំព័រ');
            check(report.offenders.length === 0, label + ': គ្មានធាតុលើសទទឹងអេក្រង់',
                report.offenders.slice(0, 4).map((o) => o.key + ' right=' + o.right + ' vw=' + o.vw).join('\n        '));
            if (report.tiny.length) {
                console.log('  note  ' + label + ': ប៊ូតុងតូចជាង 24px ' + report.tiny.length + ' (ជម្រើសរចនា មិនរាប់ជាកំហុស)');
            }

            // modal នីមួយៗ ត្រូវបើកដាច់ដោយឡែក — នេះជាកន្លែងកំហុស CSS ធ្លាប់លាក់ខ្លួន
            const modalIds = await page.evaluate(() => [...document.querySelectorAll('.modal')].map((m) => m.id).filter(Boolean));
            const modalBad = [];
            for (const mid of modalIds) {
                const r = await page.evaluate((id) => {
                    const m = document.getElementById(id);
                    if (!m) return null;
                    const prevAll = [...document.querySelectorAll('.modal')].map((x) => [x, x.style.display, x.classList.contains('hidden')]);
                    prevAll.forEach(([x]) => { x.style.display = 'none'; });
                    const wasHidden = m.classList.contains('hidden');
                    if (wasHidden) m.classList.remove('hidden');
                    m.style.display = 'flex';
                    const vw = document.documentElement.clientWidth;
                    const vh = document.documentElement.clientHeight;
                    let over = null;
                    const box = m.querySelector('.modal-content') || m.firstElementChild;
                    m.querySelectorAll('*').forEach((el) => {
                        if (over) return;
                        const cs = getComputedStyle(el);
                        if (cs.display === 'none' || cs.visibility === 'hidden') return;
                        const b = el.getBoundingClientRect();
                        if (b.width === 0 && b.height === 0) return;
                        if (b.right > vw + 1 || b.left < -1) {
                            let p = el.parentElement, scrollable = false;
                            while (p && p !== m) {
                                if (/(auto|scroll)/.test(getComputedStyle(p).overflowX)) { scrollable = true; break; }
                                p = p.parentElement;
                            }
                            if (!scrollable) over = el.tagName + '#' + (el.id || '') + '.' + String(el.className || '').slice(0, 30) + ' right=' + Math.round(b.right) + '/' + vw;
                        }
                    });
                    // ប្រអប់ត្រូវនៅក្នុងអេក្រង់ ហើយអាចរមូរបាន បើវាខ្ពស់ជាង
                    let boxIssue = null;
                    let units = null, fills = false;
                    if (box) {
                        const bb = box.getBoundingClientRect();
                        if (bb.top < -1) boxIssue = 'ផ្នែកខាងលើចេញក្រៅអេក្រង់ top=' + Math.round(bb.top);
                        else if (bb.height > vh + 1 && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) boxIssue = 'ខ្ពស់ជាងអេក្រង់ តែរមូរមិនបាន h=' + Math.round(bb.height) + '/' + vh;
                        const probe = document.createElement('div');
                        probe.style.cssText = 'position:absolute;visibility:hidden;width:calc(100 * var(--fs-unit))';
                        document.body.appendChild(probe);
                        const unit = probe.getBoundingClientRect().width / 100;
                        probe.remove();
                        const ms = getComputedStyle(m);
                        const room = vw - parseFloat(ms.paddingLeft) - parseFloat(ms.paddingRight);
                        // ⛔ ទទឹង layout (`offsetWidth`) មិនមែន `getBoundingClientRect()` ៖ `.modal-content` រត់ `modalPopIn` (scale 0.92 ➜ 1 · bezier លើស ១)
                        //    ពេលបង្ហាញ ➜ rect វាស់ទទឹងតាមដំណាក់កាលចលនា (0.92–1.03×) ➜ ក្រោមបន្ទុក ទំហំនីមួយៗវាស់ដំណាក់កាលផ្សេង (A200)
                        const layoutWidth = box.offsetWidth;
                        if (unit > 0 && layoutWidth > 0) units = layoutWidth / unit;
                        fills = layoutWidth >= room - 1;
                    }
                    prevAll.forEach(([x, d, h]) => { x.style.display = d; if (h) x.classList.add('hidden'); });
                    if (wasHidden) m.classList.add('hidden');
                    return { over, boxIssue, units, fills };
                }, mid);
                if (r && r.over) modalBad.push(mid + ' ➜ លើសទទឹង: ' + r.over);
                if (r && r.boxIssue) modalBad.push(mid + ' ➜ ' + r.boxIssue);
                if (r && r.units !== null) (modalUnits[mid] = modalUnits[mid] || []).push({ w: size.w, units: r.units, fills: r.fills });
            }
            check(modalBad.length === 0, label + ': modal ទាំងអស់សមនឹងអេក្រង់', modalBad.slice(0, 5).join('\n        '));

            // ⛔ រាយការណ៍ម្ចាស់គម្រោង (រូបថត iPhone ក្រោយ 2.50.65) ៖ (១) ស្លាក «កញ្ចប់សរុប (នៅសល់)» ក្នុង «គ្រប់គ្រងប្រចាំថ្ងៃ» កាត់ «…» លើអេក្រង់តូច (វាស់ ៖ ៣២០ ទាំង ៣ ស្លាក · ៣៦០–៤១២
            //    ស្លាកទី ១ · ១២៨០ ទាំង ៣ ក្នុងជួរឈរ ៣៨០px) ➜ បត់បន្ទាត់ ⛔ មិនកាត់ · (២) ប៊ូតុង «📋 បញ្ចូលច្រើន» មិនស្មើ «📁 យក Barcode ពីរូបភាព» (១៨០×៣៨ ទល់ ១២៨×៤២) ➜ ទទឹង
            //    និងកម្ពស់ស្មើគ្នា (±1px)។
            if (app === 'ZoeW') {
                const small = await page.evaluate(() => {
                    const labels = [...document.querySelectorAll('.stat-card .label')].map((l) => ({ t: l.textContent, cut: l.scrollWidth > l.clientWidth + 1, nowrap: getComputedStyle(l).whiteSpace === 'nowrap', ellipsis: getComputedStyle(l).textOverflow === 'ellipsis' }));
                    const dataPage = document.getElementById('pageData'), entryPage = document.getElementById('pageEntry');
                    const wasData = !!dataPage && dataPage.classList.contains('active');
                    if (dataPage) dataPage.classList.remove('active');
                    if (entryPage) entryPage.classList.add('active');
                    const a = document.querySelector('.upload-fallback-row .file-upload-btn:not(.batch-scan-btn)'), b = document.getElementById('batchScanBtn');
                    const ra = a && a.getBoundingClientRect(), rb = b && b.getBoundingClientRect();
                    const row = a && a.parentElement ? a.parentElement.getBoundingClientRect() : null;
                    const buttons = { a: ra && [Math.round(ra.width), Math.round(ra.height)], b: rb && [Math.round(rb.width), Math.round(rb.height)],
                        inside: !!(ra && rb && row && ra.left >= row.left - 1 && rb.right <= row.right + 1), textCut: !!(a && b && (a.scrollWidth > a.clientWidth + 1 || b.scrollWidth > b.clientWidth + 1)) };
                    if (entryPage) entryPage.classList.remove('active');
                    if (dataPage && wasData) dataPage.classList.add('active');
                    return { labels, buttons };
                });
                check(small.labels.length === 3 && small.labels.every((l) => !l.cut && !l.nowrap && !l.ellipsis),
                    '⛔ ' + label + ': ស្លាកក្រឡាស្ថិតិ «កញ្ចប់សរុប (នៅសល់)» · «ស្កេនតាមថ្ងៃ» · «អតិថិជនយក» អានបានទាំងអស់ (បត់បន្ទាត់ · មិនកាត់ «…»)', JSON.stringify(small.labels));
                const bt = small.buttons;
                check(!!(bt.a && bt.b) && Math.abs(bt.a[0] - bt.b[0]) <= 1 && Math.abs(bt.a[1] - bt.b[1]) <= 1 && bt.inside && !bt.textCut,
                    '⛔ ' + label + ': ប៊ូតុង «📁 យក Barcode ពីរូបភាព» និង «📋 បញ្ចូលច្រើន» ទទឹង/កម្ពស់ស្មើគ្នា · ក្នុងជួរ · អក្សរមិនកាត់', JSON.stringify(bt));

                // ⛔ តេស្តប្រើប្រចាំថ្ងៃគ្រប់ទំហំ ៖ (១) ស្លាក `span.label` នៃក្រឡាស្ថិតិ «កញ្ចប់សរុប (នៅសល់)» · «ស្កេនតាមថ្ងៃ» · «អតិថិជនយក»
                //    គ្មានប្រអប់ (គែម · padding · ផ្ទៃ) ជ្រាបចូលពីច្បាប់ `.label` ទូទៅណាមួយ · (២) «61,203,160 ៛» បត់បន្ទាត់មុន «៛» ➜ «៛» នៅម្នាក់ឯង
                //    (៣២០ · ៣៦០ · iPad · ១២៨០) ➜ ចំនួនរៀលនៃសរុបប្រចាំថ្ងៃនៅបន្ទាត់តែមួយ (វាស់ Range តួលេខចុងក្រោយ ⟷ «៛» ពិត)
                const statMoney = await page.evaluate(async () => {
                    const look = (l) => { const cs = getComputedStyle(l); return { border: cs.borderTopStyle, pad: cs.paddingTop + ' ' + cs.paddingLeft, bg: cs.backgroundColor }; };
                    const stat = [...document.querySelectorAll('.stat-card .label')].map((l) => Object.assign({ t: l.textContent }, look(l)));
                    const ids = ['summaryCodRiel', 'summaryDodRiel', 'summaryTotalRiel'];
                    const keep = viewState.dataSummary;
                    viewState.dataSummary = Object.assign({}, keep, { summaryCodDollar: '$12472.60', summaryCodRiel: '51,137,660 ៛', summaryDodDollar: '$2455.00',
                        summaryDodRiel: '10,065,500 ៛', summaryTotalDollar: '$14927.60', summaryTotalRiel: '61,203,160 ៛' });
                    commitNow();
                    const riel = ids.map((id) => {
                        const el = document.getElementById(id);
                        const n = el && el.firstChild;
                        if (!n || n.nodeType !== 3 || !el.getBoundingClientRect().width) return { id, drawn: false };
                        const t = n.textContent, i = t.indexOf('៛');
                        let j = i - 1;
                        while (j >= 0 && /\s/.test(t[j])) j--;
                        const at = (k) => { const r = document.createRange(); r.setStart(n, k); r.setEnd(n, k + 1); return r.getBoundingClientRect(); };
                        return { id, drawn: i > 0 && j >= 0, text: t, split: i > 0 && j >= 0 ? Math.abs(at(i).top - at(j).top) > 3 : null };
                    });
                    viewState.dataSummary = keep;
                    commitNow();
                    return { stat, riel };
                });
                check(statMoney.stat.length === 3 && statMoney.stat.every((s) => s.border === 'none' && s.pad === '0px 0px' && /rgba\(0, 0, 0, 0\)|transparent/.test(s.bg)),
                    '⛔ ' + label + ': ស្លាកក្រឡាស្ថិតិ ៣ គ្មានប្រអប់ជ្រាបចូល (គែម · padding · ផ្ទៃ)', JSON.stringify(statMoney.stat));
                check(statMoney.riel.length === 3 && statMoney.riel.every((r) => r.drawn && r.split === false),
                    '⛔ ' + label + ': ចំនួនរៀលសរុបប្រចាំថ្ងៃ («61,203,160 ៛») នៅបន្ទាត់តែមួយ ⛔ «៛» មិនធ្លាក់ម្នាក់ឯង', JSON.stringify(statMoney.riel));
            }

            // ⛔ modal ជាន់គ្នា (App ទាំង ២) ៖ modal ដែល **បើកក្រោយ** ត្រូវនៅខាងលើជានិច្ច — z-index ស្មើគ្នា ➜ លំដាប់ក្នុង DOM ឈ្នះ ➜ ឧ. ប្រអប់ PIN
            //    (ឈរមុន Config ក្នុង DOM) បើកពី ⚙️ Config ➜ លោតពីក្រោយ (រាយការណ៍ដោយម្ចាស់គម្រោង ៖ ZoeKeyGen បើកក្រយៅដៃ/មុខ · វាស់បាន ZoeW ខុស
            //    ៤៦៥/៩៣០ គូ · ZoeKeyGen ១៥/៣០)។ វាស់គ្រប់គូ (A ➜ B) តាម `openModalHelper()` ពិត និង `elementFromPoint()` ចំកណ្តាលប្រអប់ B · បើក A
            //    **ម្តងទៀត** ខណៈវាបើករួច ➜ A ត្រូវឡើងលើ (ការបើកឡើងវិញដែលមិនលើក = ប្រអប់ដដែលនៅពីក្រោយ) · បិទទាំងអស់ ➜ z-index ត្រឡប់ទៅតម្លៃដើមរបស់ប្រអប់
            //    (ZoeW ៖ modal តែមួយរក្សា z-index ដើមរបស់វា ➜ parity ជាមួយ App ដើមនៅដដែល)
            if (size.w === 412) {
                await page.waitForFunction(() => typeof window.openModalHelper === 'function' && typeof window.closeModal === 'function', null, { timeout: 20000 }).catch(() => {});
                const stack = await page.evaluate(() => {
                    if (typeof openModalHelper !== 'function' || typeof closeModal !== 'function') return { skip: true };
                    const flush = () => { if (typeof window.commitNow === 'function') window.commitNow(); };
                    const ids = Array.from(document.querySelectorAll('.modal')).map((m) => m.id).filter(Boolean);
                    const onTop = (id) => {
                        const el = document.getElementById(id);
                        const box = el.querySelector('.modal-content') || el;
                        const r = box.getBoundingClientRect();
                        if (r.width === 0 || r.height === 0) return false;
                        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 40));
                        return !!hit && el.contains(hit);
                    };
                    const wrong = [];
                    let pairs = 0;
                    ids.forEach((m) => closeModal(m));
                    flush();
                    const ownZ = new Map(ids.map((id) => [id, document.getElementById(id).style.zIndex]));
                    ids.forEach((a) => ids.forEach((b) => {
                        if (a === b) return;
                        openModalHelper(a);
                        openModalHelper(b);
                        flush();
                        pairs++;
                        if (!onTop(b)) wrong.push(a + ' ➜ ' + b);
                        openModalHelper(a);
                        flush();
                        if (!onTop(a)) wrong.push(a + ' ➜ ' + b + ' ➜ ' + a);
                        closeModal(b);
                        closeModal(a);
                        flush();
                    }));
                    const leftover = ids.filter((id) => document.getElementById(id).style.zIndex !== ownZ.get(id));
                    return { pairs, ids: ids.length, wrongCount: wrong.length, wrong: wrong.slice(0, 12), leftover };
                });
                check(!stack.skip && stack.ids >= 5 && stack.pairs >= stack.ids * (stack.ids - 1) && stack.wrongCount === 0 && stack.leftover.length === 0,
                    label + ': ⛔ modal ដែលបើកក្រោយនៅខាងលើជានិច្ច (គ្រប់គូ A ➜ B · បើក A ម្តងទៀត)', JSON.stringify(stack).slice(0, 500));
            }

            // ⛔ របា Tab ខាងក្រោម (ZoeKeyGen ទូរស័ព្ទ) ៖ toast ត្រូវឈរ **ខាងលើ** របា — មិនមែនពីក្រោយវា (វាស់ធរណីមាត្រពិត
            //    មិនមែនលំដាប់ CSS ៖ ច្បាប់ `@media` ដែលឈរមុនច្បាប់មូលដ្ឋាន ស្លាប់ស្ងាត់ៗ ➜ toast លិចក្រោមរបា)
            const tabOverlap = await page.evaluate(() => {
                const bar = document.getElementById('kgTabBar');
                if (!bar) return { skip: true };
                const app = document.getElementById('appContainer');
                const wasHidden = app && app.classList.contains('hidden');
                if (wasHidden) app.classList.remove('hidden');
                const host = document.getElementById('toastContainer') || document.querySelector('.toast-container');
                if (!host) { if (wasHidden) app.classList.add('hidden'); return { skip: true, why: 'គ្មាន .toast-container' }; }
                const probe = document.createElement('div');
                probe.className = 'toast show';
                probe.textContent = 'probe';
                host.appendChild(probe);
                const barRect = bar.getBoundingClientRect();
                const visible = getComputedStyle(bar).display !== 'none' && barRect.height > 0;
                const t = probe.getBoundingClientRect();
                probe.remove();
                if (wasHidden) app.classList.add('hidden');
                const bottomBar = barRect.width >= innerWidth * 0.9 && barRect.bottom >= innerHeight - 1;
                const overlap = t.left < barRect.right && t.right > barRect.left && t.top < barRect.bottom && t.bottom > barRect.top;
                return { visible, bottomBar, overlap, toastBottom: Math.round(t.bottom), barTop: Math.round(barRect.top) };
            });
            if (!tabOverlap.skip && tabOverlap.visible) {
                // របាខាងក្រោម (ទូរស័ព្ទ) ➜ toast ខាងលើវា · របារចំហៀង (desktop) ➜ toast មិនជាន់វា
                check(tabOverlap.bottomBar ? tabOverlap.toastBottom <= tabOverlap.barTop + 1 : !tabOverlap.overlap,
                    label + ': toast ឈរខាងលើរបា Tab (មិនលិចក្រោមវា)', tabOverlap);
            }

            if (app === 'ZoeW') {
                const headers = reportHeaders(ROOT);
                const cellR = headers.length ? await page.evaluate((hs) => {
                    const body = document.getElementById('monthlyReportBody');
                    const modal = document.getElementById('monthlyReportModal');
                    if (!body || !modal) return { skip: true };
                    const prevAll = [...document.querySelectorAll('.modal')].map((x) => [x, x.style.display]);
                    prevAll.forEach(([x]) => { x.style.display = 'none'; });
                    modal.style.display = 'flex';
                    const prevBody = Array.from(body.childNodes);
                    try {
                        const cell = (i) => (i === 0 ? '2026-09-01' : (i === hs.length - 1 || i === hs.length - 2 ? '122' : '$1,234.56'));
                        const row = '<tr>' + hs.map((h, i) => '<td>' + cell(i) + '</td>').join('') + '</tr>';
                        body.innerHTML = '<div class="mrep-table-wrap"><table class="mrep-table"><thead><tr>'
                            + hs.map((h) => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' + row + row + '</tbody></table></div>';
                        const wrap = body.querySelector('.mrep-table-wrap');
                        const table = body.querySelector('.mrep-table');
                        const cells = [...body.querySelectorAll('.mrep-table th, .mrep-table td')];
                        const clipped = cells.filter((c) => c.scrollWidth > c.clientWidth + 1)
                            .map((c) => (c.textContent || '').slice(0, 14) + ' ' + c.scrollWidth + '>' + c.clientWidth);
                        const needsScroll = Math.round(table.getBoundingClientRect().width) > wrap.clientWidth + 1;
                        const canScroll = /(auto|scroll)/.test(getComputedStyle(wrap).overflowX);
                        return { clipped, needsScroll, canScroll, cols: hs.length };
                    } finally {
                        body.replaceChildren(...prevBody);
                        prevAll.forEach(([x, d]) => { x.style.display = d; });
                    }
                }, headers) : { skip: true };
                if (cellR.skip) {
                    check(false, label + ': វាស់តារាងរបាយការណ៍ខែបាន', 'រក MONTHLY_REPORT_HEADERS ឬ #monthlyReportBody មិនឃើញ');
                } else {
                    check(cellR.clipped.length === 0,
                        label + ': ⛔ ក្រឡាតារាងរបាយការណ៍ (' + cellR.cols + ' ជួរឈរ) មិនហៀរជាន់គ្នា',
                        cellR.clipped.slice(0, 4).join('\n        '));
                    check(!cellR.needsScroll || cellR.canScroll,
                        label + ': តារាងរបាយការណ៍ធំជាងកន្សោម ➜ ត្រូវរមូរផ្តេកបាន');
                }
            }

            // ⛔ QR របស់ ZoeKeyGen (Setup Link · កូដអញ្ជើញ) ៖ Link ពិតវែង (Config ពេញ ➜ QR ធំ) ➜ SVG ទំហំថេរ
            //    (`cellSize` × module) ធំជាងកាតលើទូរស័ព្ទ ➜ `text-align: center` មិនអាចដាក់កណ្តាលធាតុធំជាងកន្សោម ➜ ហៀរស្តាំ (រូបថតម្ចាស់គម្រោង)។
            //    វាស់តាម `renderQrInto()` ពិត ៖ ការ៉េ · ក្នុងកាត (ឬប្រអប់កូដអញ្ជើញ) · គម្លាតឆ្វេង ≈ ស្តាំ · គ្រប់ទំហំអេក្រង់។
            if (app === 'ZoeKeyGen') {
                const qrGeo = await page.evaluate((cfg) => {
                    if (typeof generateSetupLink !== 'function' || typeof renderSbInviteResult !== 'function' || typeof switchKgTab !== 'function') {
                        return { skip: 'រក generateSetupLink/renderSbInviteResult/switchKgTab មិនឃើញ' };
                    }
                    document.querySelectorAll('.modal').forEach((m) => { m.style.display = 'none'; m.classList.remove('active'); });
                    const host = document.getElementById('appContainer');
                    const hostHidden = host && host.classList.contains('hidden');
                    if (hostHidden) host.classList.remove('hidden');
                    const measure = (id) => {
                        const box = document.getElementById(id);
                        const svg = box && box.querySelector('svg');
                        const card = box && (box.closest('.app-card') || box.closest('.modal-content'));
                        if (!svg || !card) return { id, missing: !box ? 'box' : !svg ? 'svg' : 'card' };
                        const r = svg.getBoundingClientRect();
                        const cr = card.getBoundingClientRect();
                        const cs = getComputedStyle(card);
                        const inL = cr.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft);
                        const inR = cr.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight);
                        return { id, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10,
                            left: Math.round((r.left - inL) * 10) / 10, right: Math.round((inR - r.right) * 10) / 10 };
                    };
                    const reveal = (id) => {
                        const out = [];
                        for (let el = document.getElementById(id); el && el !== document.body; el = el.parentElement) {
                            if (el.classList.contains('hidden')) { el.classList.remove('hidden'); out.push(el); }
                        }
                        return out;
                    };
                    const list = [];
                    switchKgTab('link');
                    document.getElementById('setupLinkUrlInput').value = cfg.base;
                    document.getElementById('setupLinkConfigInput').value = cfg.config;
                    generateSetupLink();
                    list.push(measure('setupLinkQrContainer'));
                    document.getElementById('setupLinkResultBox').classList.add('hidden');
                    document.getElementById('setupLinkQrContainer').innerHTML = '';
                    switchKgTab('shop');
                    const inviteModal = document.getElementById('sbInviteModal');
                    if (inviteModal) inviteModal.style.display = '';
                    const shown = reveal('sbInviteResultBox');
                    sbLastInvite = { link: cfg.inviteLink, code: 'ABCD-EFGH', role: 'owner', tenantName: 'Zoe', untilText: '—' };
                    renderSbInviteResult();
                    list.push(measure('sbInviteQrContainer'));
                    if (typeof closeModal === 'function') closeModal('sbInviteModal');
                    if (inviteModal) inviteModal.style.display = 'none';
                    sbLastInvite = null;
                    document.getElementById('sbInviteQrContainer').innerHTML = '';
                    document.getElementById('sbInviteResultBox').classList.add('hidden');
                    shown.forEach((el) => el.classList.add('hidden'));
                    switchKgTab('home');
                    if (hostHidden) host.classList.add('hidden');
                    return { list };
                }, QR_PROBE);
                const qrBad = (qrGeo.list || []).filter((q) => q.missing || !(q.w >= 160 && Math.abs(q.w - q.h) <= 1
                    && q.left >= -0.5 && q.right >= -0.5 && Math.abs(q.left - q.right) <= 1.5));
                check(!qrGeo.skip && (qrGeo.list || []).length === 2 && qrBad.length === 0,
                    label + ': QR (Setup Link · កូដអញ្ជើញ) ការ៉េ · នៅក្នុងកាត · ចំកណ្តាល', qrGeo.skip || JSON.stringify(qrBad.length ? qrBad : qrGeo.list));
            }

            if (DESKTOP[app] && (size.w === 412 || size.w === 1280 || size.w === 1440)) {
                shape[size.w] = await cardRowsAt(page, DESKTOP[app]);
            }

            await ctx.close();
        }

        // ⛔ ទិសទី ២ របស់ modal ៖ «មិនលើសអេក្រង់» ជាប់ទោះ modal ទទឹង px ថេរ (ZoeKeyGen ៣០០–៤៦០px) នៅតូចលើ desktop ខណៈអក្សរធំ ៣៥% ➜
        //    ប្រអប់ PIN ២៨៨ ឯកតាអក្សរលើទូរស័ព្ទ ➜ ២២២ លើ 1920px (ចង្អៀតជាងទូរស័ព្ទ)។ វាស់ទទឹងជា `--fs-unit` ៖ លើ tablet/desktop
        //    ត្រូវ ≥ ៩៧% នៃអតិបរមាលើទូរស័ព្ទ (ឬពេញអេក្រង់)។ modal ដែលមិនដែលបង្ហាញលើទូរស័ព្ទ ➜ គ្មានមូលដ្ឋាន ➜ មិនរាប់។
        const squeezed = [];
        let squeezeSamples = 0;
        for (const [mid, list] of Object.entries(modalUnits)) {
            const phone = list.filter((x) => x.w <= 430).map((x) => x.units);
            if (!phone.length) continue;
            const floor = Math.max(...phone) * 0.97;
            for (const x of list.filter((y) => y.w >= 700)) {
                squeezeSamples++;
                if (x.units < floor && !x.fills) squeezed.push(mid + ' @' + x.w + 'px ' + Math.round(x.units) + 'u < ' + Math.round(floor) + 'u');
            }
        }
        check(squeezeSamples >= 5 && squeezed.length === 0,
            app + ': modal លើ tablet/desktop មិនចង្អៀតជាងទូរស័ព្ទ (ទទឹងជាឯកតាអក្សរ · វាស់ ' + squeezeSamples + ')', squeezed.slice(0, 6).join('\n        '));

        if (DESKTOP[app] && shape[412]) {
            for (const w of [1280, 1440]) {
                const d = shape[w];
                check(d && d.width >= DESKTOP_MIN_CONTAINER,
                    app + ' @' + w + 'px: ខ្លឹមសារប្រើទទឹងយ៉ាងតិច ' + DESKTOP_MIN_CONTAINER + 'px',
                    d ? 'ឃើញ ' + d.width + 'px — App នៅជាជួរឈរទទឹងទូរស័ព្ទ' : 'វាស់មិនបាន');
                check(d && d.cards > 1 && d.cards >= shape[412].cards && d.rows < d.cards,
                    app + ' @' + w + 'px: កាតបត់ជាជួរឈរច្រើន (កាត ' + (d ? d.cards : '?') + ' ➜ ' + (d ? d.rows : '?') + ' ជួរដេក)',
                    d ? 'កាត ' + d.cards + ' នៅជួរដេក ' + d.rows + ' (ជួរឈរតែមួយ)' : 'វាស់មិនបាន');
            }
        }
        // ⛔ ការគ្រប់គ្រងក្នុងប្រអប់ ៖ `min-height: 46px` របស់កំណែ 2.22.2 ត្រូវ
        // អនុវត្តលើ **ប្រអប់វាយអត្ថបទ** ប៉ុណ្ណោះ។ `.remember-container
        // input[type=checkbox]` ប្រកាស `height: 16px` តែ **មិនប្រកាស
        // `min-height`** ➜ `min-height: 46px` ឈ្នះ ➜ checkbox លាតជា
        // **១៦ × ៤៦px** ➜ ជួរឃ្លាតគ្នាឆ្ងាយ (របាយការណ៍អ្នកប្រើ 2026-08-29)។
        // ហើយ `.trash-search-box input` ធ្លាប់ឈរ **មុន** `.modal-content input`
        // ➜ specificity ដូចគ្នា តែលំដាប់ចាញ់ ➜ ច្បាប់ទាំងអស់ស្លាប់ ➜
        // input រក្សា background + border-radius ➜ **ប្រអប់ក្នុងប្រអប់**។
        // ⛔ «💾 រក្សាទុក QR» (ZoeKeyGen) ៖ ការទាញយកពិត (PNG) ➜ រូបភាពត្រូវជា QR **ដដែល** នឹង Link (ធៀបគ្រប់ module នឹង
        //    `makeQrCode().isDark()` ពិត) · quiet zone ៤ module · គ្មាន Link ➜ មិនទាញយក (ទិសផ្ទុយ)
        if (app === 'ZoeKeyGen') {
            const ctx = await browser.newContext({ viewport: { width: 412, height: 900 }, acceptDownloads: true });
            const page = await ctx.newPage();
            page.on('dialog', (d) => d.dismiss().catch(() => {}));
            await page.route('**', (route) => route.request().url().startsWith('http://127.0.0.1:' + port) ? route.continue() : route.abort());
            await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
            await page.waitForTimeout(800);
            const ready = await page.evaluate(() => typeof saveSetupLinkQr === 'function' && typeof saveSbInviteQr === 'function' && typeof makeQrCode === 'function');
            check(ready, 'ZoeKeyGen ៖ មាន saveSetupLinkQr · saveSbInviteQr · makeQrCode');
            const grab = async (setup, act) => { try {
                await page.evaluate(setup, QR_PROBE_TEXT);
                const dl = page.waitForEvent('download', { timeout: 4000 }).catch(() => null);
                await page.evaluate((a) => window[a](), act);
                const d = await dl;
                if (!d) return null;
                const file = await d.path();
                const buf = fs.readFileSync(file);
                const verdict = await page.evaluate(async ([b64, text]) => {
                    const img = new Image();
                    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = 'data:image/png;base64,' + b64; });
                    const code = makeQrCode(text);
                    const n = code.getModuleCount();
                    const cell = img.width / (n + 8);
                    const c = document.createElement('canvas');
                    c.width = img.width; c.height = img.height;
                    const g = c.getContext('2d');
                    g.drawImage(img, 0, 0);
                    const px = g.getImageData(0, 0, c.width, c.height).data;
                    const dark = (x, y) => px[(Math.floor(y) * c.width + Math.floor(x)) * 4] < 128;
                    let wrong = 0;
                    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (dark((k + 4.5) * cell, (r + 4.5) * cell) !== code.isDark(r, k)) wrong++;
                    let quietDark = 0;
                    for (let i = 0; i < img.width; i += Math.max(1, Math.floor(cell / 2))) if (dark(i, cell) || dark(cell, i)) quietDark++;
                    return { w: img.width, h: img.height, n, cell, wrong, quietDark };
                }, [buf.toString('base64'), QR_PROBE_TEXT]);
                return { name: d.suggestedFilename(), png: buf.slice(1, 4).toString() === 'PNG', ...verdict };
            } catch (e) { return { error: String(e && e.message).split('\n')[0] }; } };
            const setupDl = await grab((t) => { lastGeneratedSetupLink = t; }, 'saveSetupLinkQr');
            check(!!setupDl && setupDl.png && /\.png$/.test(setupDl.name) && setupDl.w === setupDl.h && setupDl.cell >= 4
                && Number.isInteger(setupDl.cell) && setupDl.wrong === 0 && setupDl.quietDark === 0,
                'ZoeKeyGen ៖ 💾 QR Setup Link ➜ PNG ជា QR ដដែលនឹង Link (គ្រប់ module · quiet zone)', JSON.stringify(setupDl));
            const inviteDl = await grab((t) => { sbLastInvite = { link: t, code: 'x', role: 'owner', tenantName: 'x', untilText: 'x' }; }, 'saveSbInviteQr');
            check(!!inviteDl && inviteDl.png && inviteDl.wrong === 0 && inviteDl.name !== (setupDl && setupDl.name),
                'ZoeKeyGen ៖ 💾 QR កូដអញ្ជើញ ➜ PNG ជា QR ដដែល (ឈ្មោះឯកសារដាច់ពី Setup Link)', JSON.stringify(inviteDl));
            const none = await grab(() => { lastGeneratedSetupLink = ''; }, 'saveSetupLinkQr');
            check(none === null, 'ZoeKeyGen ៖ ទិសផ្ទុយ ៖ គ្មាន Link ➜ មិនទាញយកអ្វីសោះ', JSON.stringify(none));
            await ctx.close();
        }
        if (app === 'ZoeW') {
            const ctx = await browser.newContext({ viewport: { width: 412, height: 900 } });
            const page = await ctx.newPage();
            await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
            await page.waitForTimeout(600);
            const ui = await page.evaluate(() => {
                const out = {};
                const cb = document.getElementById('lookupApiEnabledCheckbox');
                if (cb) {
                    const m = cb.closest('.modal');
                    if (m) { m.style.display = 'flex'; m.classList.add('active'); }
                    const r = cb.getBoundingClientRect();
                    out.cbW = r.width; out.cbH = r.height;
                    out.cbMinH = getComputedStyle(cb).minHeight;
                    if (m) { m.classList.remove('active'); m.style.display = ''; }
                }
                const box = document.querySelector('.trash-search-box');
                const inp = document.getElementById('deletedSearchInput');
                if (box && inp) {
                    const m = box.closest('.modal');
                    if (m) { m.style.display = 'flex'; m.classList.add('active'); }
                    const bs = getComputedStyle(box), is = getComputedStyle(inp);
                    out.inpBg = is.backgroundColor;
                    out.boxBg = bs.backgroundColor;
                    out.inpRadius = parseFloat(is.borderTopLeftRadius) || 0;
                    out.inpBorder = parseFloat(is.borderTopWidth) || 0;
                    out.inpAlign = is.textAlign;
                    out.boxMinH = parseFloat(bs.minHeight) || 0;
                    if (m) { m.classList.remove('active'); m.style.display = ''; }
                }
                return out;
            });
            await ctx.close();
            check(ui.cbH !== undefined, 'ZoeW: រកឃើញ checkbox ក្នុងប្រអប់ API', 'រកមិនឃើញ ➜ តេស្តនេះមិនបានពិនិត្យអ្វីសោះ');
            if (ui.cbH !== undefined) {
                // ⛔ ការវាស់ធ្វើក្រោមចលនាបើកប្រអប់ (scale .95) ➜ ប្រើអនុបាត
                check(Math.abs(ui.cbH - ui.cbW) <= 3,
                    'ZoeW: checkbox ជាការេ (មិនត្រូវលាតដោយ min-height ៤៦px)',
                    'ទំហំ ' + Math.round(ui.cbW) + '×' + Math.round(ui.cbH) + 'px · min-height=' + ui.cbMinH);
                check(ui.cbH <= 24,
                    'ZoeW: កម្ពស់ checkbox <= 24px',
                    'ឃើញ ' + Math.round(ui.cbH) + 'px ➜ ជួរឃ្លាតគ្នាឆ្ងាយពេក');
            }
            check(ui.inpBg !== undefined, 'ZoeW: រកឃើញប្រអប់ស្វែងរកធុងសំរាម');
            if (ui.inpBg !== undefined) {
                check(ui.inpBg === 'rgba(0, 0, 0, 0)' || ui.inpBg === 'transparent',
                    '⛔ ZoeW: input ស្វែងរកធុងសំរាមត្រូវថ្លា (គ្មានប្រអប់ក្នុងប្រអប់)',
                    'background=' + ui.inpBg + ' ធៀបនឹងស្រោម ' + ui.boxBg);
                check(ui.inpRadius === 0 && ui.inpBorder === 0,
                    '⛔ ZoeW: input នោះគ្មានគែម និងគ្មានជ្រុងមូលផ្ទាល់ខ្លួន',
                    'radius=' + ui.inpRadius + ' border=' + ui.inpBorder);
                check(ui.inpAlign === 'left',
                    'ZoeW: អត្ថបទស្វែងរកតម្រឹមឆ្វេង (ច្បាប់ចាស់ត្រូវបានស្លាប់ដោយលំដាប់)',
                    'text-align=' + ui.inpAlign);
                check(ui.boxMinH >= 44,
                    'ZoeW: ស្រោមស្វែងរករក្សាគោលដៅប៉ះ >= 44px (ច្បាប់ 2.22.2)',
                    'min-height=' + ui.boxMinH);
            }
            await historyRowLayout(browser, port);
            await updateBannerLayout(browser, port);
            await ztoSyncListPaging(browser, port);
            await palmSignLayout(browser, port);
            await palmSignStableFrame(browser, port);
            await notifyRowLayout(browser, port);
            await scanQueueLayout(browser, port);
            await phoneViewLayout(browser, port);
            await pinEnterSubmits(browser, port);
            await toastTabbarLayout(browser, port);
            await landscapeScanReach(browser, port);
            await printRelayoutPdf(browser, port);
            await tapTargetLayout(browser, port);
            await phoneModalEnterNext(browser, port);
            await iosChromeLayout(browser, port);
        }
        if (app === 'ZoeKeyGen') await keygenPasswordForms(browser, port);

        server.close();
    }
    await browser.close();
    console.log('\n' + (fail ? 'FAIL ' + fail + ' / ជោគជ័យ ' + pass : 'PASS ' + pass + '/' + pass));
    process.exit(fail ? 1 : 0);
})();
