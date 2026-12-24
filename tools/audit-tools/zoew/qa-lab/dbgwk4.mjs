// Temporary QA lab: how often does Tab leave a field of a short window under its edge on Safari, and which scroll came last? Never merged.
import { closeAll, open } from './kit.mjs';
import { RECIPES, cleanUp, heavySeed } from './recipes.mjs';
const E = process.env.LAB_ENGINE || 'chromium'; const dev = ({ webkit: 'pc-safari', firefox: 'pc-firefox', chromium: 'pc-chrome' })[E]; const T0 = Date.now(); const N = Number(process.env.LAB_STEPS || 40), H = Number(process.env.LAB_H || 520);
const NAMES = (process.env.LAB_ONLY || 'configModal:manual').split('+'); const s = await open(dev, { seed: heavySeed(), h: H }); const p = s.page; p.setDefaultTimeout(8000); let bad = 0, moves = 0; const kinds = new Map();
await p.evaluate(() => {
    const d = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop'); const log = window.__log = []; const t = () => Math.round(performance.now() * 10) / 10;
    Object.defineProperty(Element.prototype, 'scrollTop', { configurable: true, get() { return d.get.call(this); }, set(v) { const was = d.get.call(this); d.set.call(this, v); log.push([t(), 'app sets', this.id || String(this.className).split(' ')[0], Math.round(was), Math.round(v), Math.round(d.get.call(this)), (new Error().stack || '').split('\n').slice(1, 4).map((x) => x.trim().split('/').pop().slice(0, 40)).join(' < ')]); } });
    document.addEventListener('scroll', (e) => { const n = e.target; if (n && n.nodeType === 1) log.push([t(), 'scroll event', n.id || String(n.className).split(' ')[0], Math.round(d.get.call(n))]); }, true);
    window.addEventListener('keydown', (e) => log.push([t(), 'keydown ' + e.key]), true); document.addEventListener('focusin', (e) => log.push([t(), 'focusin', e.target.id || e.target.tagName]), true);
    const into = HTMLElement.prototype.focus; HTMLElement.prototype.focus = function (o) { log.push([t(), 'focus()', this.id || this.tagName, JSON.stringify(o || null)]); return into.call(this, o); };
});
const look = () => p.evaluate(() => { const e = document.activeElement; let box = null; for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) if (/(auto|scroll)/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 1) { box = n; break; } const r = e.getBoundingClientRect(), v = box ? box.getBoundingClientRect() : { top: 0, bottom: innerHeight }; const top = Math.max(0, v.top), bottom = Math.min(innerHeight, v.bottom); return { who: e.id || e.tagName + ' ' + e.textContent.trim().slice(0, 14), top: Math.round(r.top), h: Math.round(r.height), shown: r.height ? Math.round(100 * (Math.min(r.bottom, bottom) - Math.max(r.top, top)) / Math.min(r.height, bottom - top)) : 0, scroll: box && Math.round(box.scrollTop) }; });
for (let round = 0; round < N && Date.now() - T0 < Number(process.env.LAB_LIMIT || 240000); round++) for (const name of NAMES) {
    const r = RECIPES.find(([n]) => n === name); await cleanUp(p); await p.evaluate(() => document.activeElement && document.activeElement.blur()); await p.waitForTimeout(200); await r[1](p); await p.waitForTimeout(400); const seen = new Set();
    for (let i = 0; i < 30; i++) {
        await p.evaluate(() => { window.__log.length = 0; }); await p.keyboard.press(process.env.LAB_KEY || 'Tab'); moves++; let w; const steps = []; for (let k = 0; k < 14; k++) { await p.waitForTimeout(k ? 45 : 20); w = await look(); const x = w.shown + '%@' + w.scroll; if (steps[steps.length - 1] !== x) steps.push(x); if (w.shown >= 95 && k >= (process.env.LAB_SETTLE ? 13 : 1)) break; }
        if (w.shown < 95) { bad++; const k = name + ' ' + w.who; kinds.set(k, (kinds.get(k) || 0) + 1); console.log('BAD round ' + round + ' ' + k + ' ' + JSON.stringify(w) + ' steps ' + steps.join(' ')); for (const l of await p.evaluate(() => window.__log)) console.log('    ' + JSON.stringify(l)); }
        else if (steps.length > 1 && steps.some((x) => parseInt(x, 10) < 95)) { const k = 'late ' + name + ' ' + w.who; if (!kinds.has(k)) { console.log('late ' + k + ' ' + steps.join(' ')); for (const l of await p.evaluate(() => window.__log)) console.log('    ' + JSON.stringify(l)); } kinds.set(k, (kinds.get(k) || 0) + 1); }
        if (seen.has(w.who)) break; seen.add(w.who);
    }
}
console.log('kinds ' + JSON.stringify([...kinds])); console.log('TOTAL dbg4 ' + E + ' moves=' + moves + ' bad=' + bad + ' in ' + Math.round((Date.now() - T0) / 1000) + ' s'); await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 4000))]); process.exit(0);
