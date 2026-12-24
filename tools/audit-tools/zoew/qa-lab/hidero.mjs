// Temporary QA lab: which size observers answer first when the page is hidden, real app. Never merged.
import { closeAll, open } from './kit.mjs';
import { heavySeed } from './recipes.mjs';
const s = await open('android', { seed: heavySeed(), init: () => { const R = window.ResizeObserver; let n = 0; window.__ro = []; window.ResizeObserver = class extends R { constructor(cb) { const id = ++n; super((entries, o) => { const e = entries[0].target; window.__ro.push(`${Math.round(performance.now())} ro${id} ${entries.length}x ${e.tagName}#${e.id || e.dataset.id || e.className} h${Math.round(entries[0].contentRect.height)}`); cb(entries, o); }); window.__ro.push(`${Math.round(performance.now())} new ro${id} ` + new Error().stack.split('\n').slice(2, 7).map((q) => q.trim().replace(/https?:\/\/[^/]+\//, '').replace(/^at /, '').slice(0, 60)).join(' < ')); } }; } }); const p = s.page;
await p.waitForTimeout(500); console.log((await p.evaluate(() => window.__ro.splice(0))).filter((q) => /new ro|tableResp|TR#/.test(q)).slice(0, 40).map((q) => q.slice(0, 330)).join('\n'));
await p.evaluate(() => { window.__ro.push('== hide'); window.switchAppPage('entry'); }); await p.waitForTimeout(400); console.log((await p.evaluate(() => window.__ro.splice(0))).map((q) => q.slice(0, 160)).join('\n'));
await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 2000))]); process.exit(0);
