// Temporary QA lab: frame by frame, the real app at the top of the list, page hidden and shown again. Never merged.
import { closeAll, open } from './kit.mjs';
import { heavySeed } from './recipes.mjs';
const DEV = process.env.LAB_DEV || 'android'; const s = await open(DEV, { seed: heavySeed() }); const p = s.page;
await p.evaluate(() => { const d = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop'); window.__raw = (l) => d.get.call(l); window.__log = []; Object.defineProperty(Element.prototype, 'scrollTop', { configurable: true, get() { return d.get.call(this); }, set(v) { if (this.id === 'tableResponsive') window.__log.push('SET ' + Math.round(v)); d.set.call(this, v); } }); });
await p.evaluate(() => window.switchAppPage('data')); await p.waitForTimeout(400);
console.log(await p.evaluate(async () => {
    const l = document.getElementById('tableResponsive'); const wait = (n) => new Promise((d) => { const t = () => (--n > 0 ? requestAnimationFrame(t) : d()); requestAnimationFrame(t); });
    const lk = () => 'rows ' + l.querySelectorAll('tr[data-id]').length + ' sizes ' + [...l.querySelectorAll('#historyTableBody tr[aria-hidden] td')].map((q) => q.style.height).join('/') + ' head ' + (l.querySelector('thead')?.getBoundingClientRect().height) + ' box ' + Math.round(l.getBoundingClientRect().height) + ' raw ' + Math.round(window.__raw(l)) + ' max ' + (l.scrollHeight - l.clientHeight);
    l.scrollTop = 0; await wait(30); window.__log = ['before ' + lk()]; window.switchAppPage('entry'); window.__log.push('hidden 0 ' + lk());
    for (let i = 1; i < 6; i++) { await wait(1); window.__log.push('hidden ' + i + ' ' + lk()); } await wait(25); window.__log.push('hidden 30 ' + lk());
    window.switchAppPage('data'); window.__log.push('shown 0 ' + lk()); for (let i = 1; i < 8; i++) { await wait(1); window.__log.push('shown ' + i + ' ' + lk()); } await wait(20); window.__log.push('later ' + lk());
    return window.__log.join('\n');
}));
await Promise.race([closeAll(), new Promise((r) => setTimeout(r, 2000))]); process.exit(0);
