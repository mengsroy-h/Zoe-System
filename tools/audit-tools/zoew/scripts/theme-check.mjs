// Dark mode ក្នុង browser ពិត ៖ App ពិត (build ពិត · CSS ពិត · ទិន្នន័យក្លែង) បើក ៩ ផ្ទៃ ក្នុងពណ៌ភ្លឺ និងងងឹត ហើយវាស់
//   ១. ពណ៌អត្ថន័យនៅដដែល ៖ ធាតុដែលពណ៌ភ្លឺមានពណ៌ច្បាស់ (fill ឬអក្សរ chroma ≥ 60 ៖ ក្រហម · បៃតង · ខៀវ · លឿង · ស្វាយ)
//      ក្នុងងងឹតត្រូវនៅមានពណ៌ (chroma ≥ 40) ក្នុងគ្រួសារពណ៌ដដែល (hue ≤ 45°) ➜ ច្បាប់ងងឹតដែលជាន់ class មូលដ្ឋាន
//      (`.toast` · `.mode-btn.active`) មិនលុបពណ៌ស្ថានភាព (`.toast-success` · `.mode-remove-btn.active`) ដោយស្ងាត់។
//   ២. កម្រិតពន្លឺ WCAG ក្នុងងងឹត ៖ អក្សរដែលមើលឃើញទាំងអស់ (មិនត្រូវគ្រប) ≥ 4.5 (អក្សរធំ ≥ 3) លើផ្ទៃពិតខាងក្រោយ។
// ⛔ ធាតុ disabled/ស្រអាប់ (opacity < 1) និងអក្សរគ្មានតួអក្សរ (emoji) មិនវាស់ (WCAG លើកលែង)។
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { serveDir } from './serve.mjs';
import { FAKE_SDK, HARNESS_CLOCK_START, LICENSE_STUB, SEED_NOW, seedData } from './fake-firebase.mjs';

process.exitCode = 1;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../ZoeW');
const supplied = process.env.ZOEW_THEME_TEST_DIST;
const OUT = supplied ? path.resolve(supplied) : path.join(ROOT, '.theme-check-dist');
if (!supplied) execFileSync(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', OUT, '--logLevel', 'error'], {
    cwd: ROOT, stdio: 'inherit', env: { ...process.env, VITE_EXPOSE_GLOBALS: '1' }
});

const data = seedData();
const day = '2026-09-22';
const barcode = (code, cod, dod, locker, closed) => ({ code, cod, dod, locker, isClosed: closed, isDeducted: false, isFromDeletion: false,
    createdAt: SEED_NOW - 3600000, time: `09:00:00 (${day})`, ...(closed ? { closedAt: SEED_NOW - 1800000 } : {}) });
[['i5', '0710000445', [['ZT0001023', 3.5, 1, 'A2', false], ['ZT0001024', 6, 0, 'A2', false]]],
    ['i6', '0960000234', [['ZT0001030', 18, 0, 'C1', true]]],
    ['i8', '0310000789', [['ZT0001052', 9.75, 0, 'VIP-1', true], ['ZT0001053', 4, 1, 'VIP-1', false]]]].forEach(([id, phone, rows], k) => {
    const barcodes = rows.map((r) => barcode(...r));
    const cod = barcodes.reduce((s, b) => s + b.cod, 0), dod = barcodes.reduce((s, b) => s + b.dod, 0);
    data.zoew_scan_history_cod_dod[id] = { id, phone, cod, dod, price: cod + dod, count: barcodes.length, isClosed: barcodes.every((b) => b.isClosed),
        isCalled: k === 1, barcodes, time: `09:${10 + k * 7}:00 (${day})`, scanDate: day, createdAt: SEED_NOW - (k + 1) * 900000 };
});

const SCREENS = [
    ['ទំព័រទិន្នន័យ', () => {}],
    ['ទំព័រស្កេន', () => { window.switchAppPage('entry'); }],
    ['ស្កេនដក', () => { window.setEntryScanMode('remove'); }],
    ['☰ ការកំណត់', () => {
        window.setEntryScanMode('parcel'); window.switchAppPage('data'); window.openSideDrawer();
        for (const head of document.querySelectorAll('.drawer-group:not(.is-open) > .drawer-group-head')) head.click();
    }],
    ['toast ៤ ប្រភេទ', () => {
        window.closeSideDrawer();
        const hittable = document.createElement('style');
        hittable.textContent = '.toast-container, .toast-container * { pointer-events: auto !important; }';
        document.head.appendChild(hittable);
        window.showToast('បានរក្សាទុក', 'success'); window.showToast('ភ្ជាប់ Server មិនបាន', 'warn');
        window.showToast('រក្សាទុកមិនបាន', 'error'); window.showToast('កំពុង Sync', 'info');
    }],
    ['ស្ថិតិប្រចាំថ្ងៃ', () => { window.openDailyStatsModal(); }],
    ['បញ្ជី Barcode', () => { window.closeModal('dailyStatsModal'); window.openViewListModal('i5'); }],
    ['ធុងសំរាម', () => { window.closeModal('viewListModal'); window.openRecentlyDeletedModal(); }],
    ['🔔 ជូនដំណឹង', () => { window.closeRecentlyDeletedModal(); window.openNotifyDrawer(); }]
];

function snapshot() {
    const parse = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c || ''); if (!m) return null; const p = m[1].split(',').map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
    const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
    const fillOf = (el) => {
        const cs = getComputedStyle(el);
        const own = parse(cs.backgroundColor);
        if (own && own[3] > 0) return own;
        const stop = /gradient\((?:[^,]*,)?\s*(rgba?\([^)]+\))/.exec(cs.backgroundImage || '');
        return stop ? parse(stop[1]) : null;
    };
    const behind = (el) => {
        const layers = [];
        for (let n = el; n; n = n.parentElement) {
            const f = fillOf(n);
            if (f) { layers.push(f); if (f[3] >= 0.999) break; }
        }
        let c = parse(getComputedStyle(document.documentElement).backgroundColor) || [255, 255, 255, 1];
        if (c[3] < 1) c = over(c, [255, 255, 255, 1]);
        for (let i = layers.length - 1; i >= 0; i--) c = over(layers[i], c);
        return c;
    };
    const opacityOf = (el) => { let o = 1; for (let n = el; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity); return o; };
    const keyOf = (el) => {
        const parts = [];
        for (let n = el; n && n !== document.body; n = n.parentElement) {
            if (n.id) { parts.unshift('#' + n.id); break; }
            parts.unshift(n.tagName.toLowerCase() + ':' + Array.prototype.indexOf.call(n.parentElement.children, n));
        }
        return parts.join('>');
    };
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4 || r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility !== 'visible') continue;
        const x = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 2), y = Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 2);
        const hit = document.elementFromPoint(x, y);
        if (!hit || !(hit === el || el.contains(hit))) continue;
        const text = Array.prototype.some.call(el.childNodes, (n) => n.nodeType === 3 && /[\p{L}\p{N}]/u.test(n.textContent));
        const border = parseFloat(cs.borderTopWidth) > 0 ? parse(cs.borderTopColor) : null;
        out.push({ key: keyOf(el), cls: String(el.className || ''), fill: fillOf(el), border, color: parse(cs.color), bg: behind(el), text,
            size: parseFloat(cs.fontSize), bold: Number(cs.fontWeight) >= 700, opacity: opacityOf(el) });
    }
    return out;
}

const lum = (c) => { const ch = c.slice(0, 3).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); }); return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
const chroma = (c) => Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);
const hue = (c) => {
    const [r, g, b] = c, max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    if (!d) return 0;
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
};
const hueGap = (a, b) => { const d = Math.abs(hue(a) - hue(b)) % 360; return Math.min(d, 360 - d); };
const hex = (c) => c ? '#' + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('') : '-';

const failures = [];
const check = (label, value, detail) => {
    console.log((value ? '✅ ' : '❌ ') + label + (value ? '' : ' ' + JSON.stringify(detail).slice(0, 2000)));
    if (!value) failures.push(label);
};

const browser = await chromium.launch({ executablePath: process.env.ZOEW_TEST_BROWSER || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const srv = await serveDir(OUT);
try {
    const shots = {};
    const themes = { light: [], dark: [] };
    for (const theme of ['light', 'dark']) {
        const ctx = await browser.newContext({ viewport: { width: 414, height: 896 }, colorScheme: theme === 'dark' ? 'light' : 'dark' });
        const page = await ctx.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.route('**', (r) => {
            if (r.request().url().includes('/license-verify.js')) return r.fulfill({ status: 200, contentType: 'application/javascript', body: LICENSE_STUB });
            return r.request().url().includes('127.0.0.1') ? r.continue() : r.abort();
        });
        await page.addInitScript((pref) => {
            localStorage.setItem('zoew_firebase_config', JSON.stringify({ apiKey: 'k', databaseURL: 'https://fake-default-rtdb.firebaseio.com', projectId: 'p' }));
            localStorage.setItem('zoew_theme_v1', pref);
        }, theme);
        await page.addInitScript('(' + FAKE_SDK.toString() + ')(' + JSON.stringify(data) + ');');
        await page.clock.setSystemTime(HARNESS_CLOCK_START);
        await page.goto('http://127.0.0.1:' + srv.port + '/index.html');
        await page.waitForFunction(() => window.uiState?.historyView?.length >= 5 && document.querySelector('#historyTableBody tr[data-id]'));
        await page.waitForTimeout(800);
        const flag = await page.evaluate(() => document.documentElement.dataset.theme);
        check(theme + ' ៖ ជម្រើស «' + theme + '» ឈ្នះលើពណ៌ប្រព័ន្ធផ្ទុយគ្នា ➜ `<html data-theme="' + theme + '">`', flag === theme, flag);
        for (const [label, act] of SCREENS) {
            await page.evaluate(act);
            await page.waitForTimeout(450);
            themes[theme].push({ label, items: await page.evaluate(snapshot) });
        }
        if (theme === 'dark') shots.dark = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        check(theme + ' ៖ គ្មានកំហុស JavaScript', errors.length === 0, errors);
        await ctx.close();
    }
    const printCtx = await browser.newContext({ viewport: { width: 414, height: 896 } });
    const printPage = await printCtx.newPage();
    await printPage.route('**', (r) => r.request().url().includes('127.0.0.1') ? r.continue() : r.abort());
    await printPage.addInitScript(() => { localStorage.setItem('zoew_theme_v1', 'dark'); });
    await printPage.goto('http://127.0.0.1:' + srv.port + '/index.html');
    await printPage.waitForTimeout(600);
    const screenBg = await printPage.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await printPage.emulateMedia({ media: 'print' });
    const printBg = await printPage.evaluate(() => getComputedStyle(document.body).backgroundColor);
    check('ងងឹត ៖ ផ្ទៃអេក្រង់ងងឹត ប៉ុន្តែពេលបោះពុម្ព (PDF · ស្លាក) ត្រឡប់ពណ៌ភ្លឺ', lum(snapshotColor(screenBg)) < 0.05 && lum(snapshotColor(printBg)) > 0.8, { screenBg, printBg });
    await printCtx.close();

    let compared = 0, measured = 0;
    const lost = [], low = [];
    themes.dark.forEach((screen, s) => {
        const lightByKey = new Map(themes.light[s].items.map((i) => [i.key, i]));
        for (const d of screen.items) {
            const l = lightByKey.get(d.key);
            if (l && l.cls === d.cls) {
                const lightFill = l.fill && l.fill[3] >= 0.5 ? over(l.fill, l.bg) : null;
                if (lightFill && chroma(lightFill) >= 60) {
                    compared++;
                    const darkFill = d.fill ? over(d.fill, d.bg) : null;
                    const keeps = (c) => !!c && chroma(c) >= 40 && hueGap(lightFill, c) <= 45;
                    const pastel = lum(lightFill) > 0.6;
                    const carried = keeps(darkFill) || (pastel && (keeps(d.border && over(d.border, d.bg)) || (d.text && keeps(d.color))));
                    if (!carried) lost.push(screen.label + ' ៖ fill .' + l.cls.split(' ').join('.') + ' ' + hex(lightFill) + ' ➜ ' + hex(darkFill));
                }
                if (l.text && chroma(l.color) >= 60 && l.color[3] > 0.5) {
                    compared++;
                    if (chroma(d.color) < 40 || hueGap(l.color, d.color) > 45) lost.push(screen.label + ' ៖ អក្សរ .' + l.cls.split(' ').join('.') + ' ' + hex(l.color) + ' ➜ ' + hex(d.color));
                }
            }
            if (d.text && d.opacity >= 0.99 && d.color) {
                measured++;
                const fg = d.color[3] < 1 ? over(d.color, d.bg) : d.color;
                const need = d.size >= 24 || (d.size >= 18.66 && d.bold) ? 3 : 4.5;
                const r = ratio(fg, d.bg);
                if (r < need) low.push(screen.label + ' ៖ .' + (d.cls.split(' ').join('.') || d.key) + ' ' + hex(fg) + ' / ' + hex(d.bg) + ' = ' + r.toFixed(2) + ' < ' + need);
            }
        }
    });
    check('ជាន់អប្បបរមា ៖ វាស់ពណ៌អត្ថន័យ ≥ 40 និងអក្សរ ≥ 250 លើ ' + SCREENS.length + ' ផ្ទៃ', compared >= 40 && measured >= 250, { compared, measured });
    check('ពណ៌អត្ថន័យនៅដដែលក្នុងងងឹត (fill/អក្សរ ពណ៌ច្បាស់ ➜ គ្រួសារពណ៌ដដែល)', lost.length === 0, [...new Set(lost)]);
    check('កម្រិតពន្លឺ WCAG ក្នុងងងឹត ≥ 4.5 (អក្សរធំ ≥ 3) លើអក្សរដែលមើលឃើញទាំងអស់', low.length === 0, [...new Set(low)]);
} finally {
    await browser.close();
    srv.server.close();
    if (!supplied) fs.rmSync(OUT, { recursive: true, force: true });
}

function snapshotColor(c) {
    const m = /rgba?\(([^)]+)\)/.exec(c || '');
    return m ? m[1].split(',').map(Number).slice(0, 3).concat(1) : [0, 0, 0, 1];
}

console.log('theme-check ៖ ' + failures.length + ' FAIL');
if (failures.length === 0) process.exitCode = 0;
