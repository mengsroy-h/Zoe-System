// Temporary QA lab: the paper of the label printer runs out in the middle of several labels. Counts the labels that came out for each parcel. Fake data only, never merged.
import { closeAll, open, scan } from './kit.mjs';
import { heavySeed } from './recipes.mjs';
import { fakePrinter } from './niimbot.mjs';
const N = Number(process.env.LAB_N || 7); let pass = 0, fail = 0;
for (const [d, model, name] of [['android', 4096, 'B1-H123456'], ['android', 768, 'B21-H123456']]) for (const cut of (process.env.LAB_CUT || '3,1,6').split(',').map(Number)) {
    const tag = name.split('-')[0] + ' paper for ' + cut; const ok = (c, n, extra = '') => { if (c) pass++; else fail++; console.log((c ? 'PASS ' : 'FAIL ') + tag + ' | ' + n + (c ? '' : ' :: ' + JSON.stringify(extra).slice(0, 600))); };
    try {
        const seed = heavySeed(); const H = seed.zoew_scan_history_cod_dod; const base = Object.values(H)[0]; const now = Date.now(); const codes = Array.from({ length: N }, (_, i) => '7713000005' + String(i + 1).padStart(2, '0'));
        codes.forEach((code, i) => { H['PC' + i] = { ...base, id: 'PC' + i, phone: '09644411' + String(i + 1).padStart(2, '0'), cod: 1, dod: 0, price: 1, count: 1, createdAt: now - 1000 - i, barcodes: [{ code, cod: 1, dod: 0, locker: 'B7', isClosed: false, isDeducted: false, isFromDeletion: false, createdAt: now - 1000 - i }] }; });
        const s = await open(d, { seed, init: '(' + fakePrinter.toString() + ')(' + JSON.stringify({ model, name }) + ');' }); const p = s.page; p.setDefaultTimeout(9000); const P = (f, a) => p.evaluate(f, a);
        await P(() => window.switchAppPage('entry')); await p.waitForTimeout(400); await P(() => window.setEntryScanMode('phone')); await p.waitForTimeout(500);
        await P(() => { document.querySelector('#labelPrinterConnectBtn').click(); }); await p.waitForFunction(() => window.labelPrinterState.status === 'ready', null, { timeout: 25000 });
        // the page shows which picture belongs to which parcel through the order of the queue: one picture = one phone number
        await P(() => { const f = CanvasRenderingContext2D.prototype.fillText; window.__drawn = []; CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { if (/^09644411\d\d$/.test(t)) this.canvas.__phone = t; return f.call(this, t, ...a); }; });
        const idle = async () => { await p.waitForTimeout(400); await p.waitForFunction(() => window.labelPrinterState.status !== 'printing', null, { timeout: 40000 }); await p.waitForTimeout(200); };
        const count = () => P(() => window.__printer.labels.length); const note = () => P(() => window.labelPrinterState.note);
        await P((n) => { window.__printer.paper = n; window.__printer.busy = 3; }, cut);
        for (const c of codes) { await scan(p, c, { gap: 4 }); await p.waitForTimeout(90); }
        await idle(); const n1 = await note(); const out1 = await count(); console.log('  note after the paper ran out: ' + n1); ok(out1 === cut, 'the printer printed the paper it had', out1);
        if (process.env.LAB_SHOT && cut === 3) { await p.screenshot({ path: process.env.LAB_SHOT + '-' + name.split('-')[0] + '.png' }); }
        const missing = N - cut; const said = Number((/មិនចេញ (\d+) ស្លាក/.exec(n1) || [])[1] || (/មិនចេញ 09/.test(n1) ? 1 : 0)); ok(model === 4096 ? said === missing : said >= missing, 'the message counts the labels that are missing', [said, missing, n1]);
        await P(() => { window.__printer.paper = 1e9; window.__printer.out = 0; }); for (const c of codes) { await scan(p, c, { gap: 4 }); await p.waitForTimeout(90); }
        await idle(); const out2 = await count(); console.log('  labels ' + out1 + ' -> ' + out2 + ' for ' + N + ' parcels · ' + await note()); ok(out2 >= N, 'no parcel is left without a label', out2); if (model === 4096) ok(out2 === N, 'no label is printed twice', [out2, N]);
        ok(s.errors.filter((e) => !/reading 'update'/.test(e)).length === 0, 'no page error', s.errors); await s.ctx.close();
    } catch (e) { fail++; console.log('FAIL ' + tag + ' threw :: ' + String(e && e.message).split('\n').slice(0, 4).join(' | ')); }
}
console.log(`TOTAL printcut pass=${pass} fail=${fail}`); await closeAll(); process.exit(fail ? 1 : 0);
