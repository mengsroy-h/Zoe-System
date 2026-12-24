import { call, device, sleep, startWorld, stopWorld, until, visible } from './world.mjs';
await startWorld();
for (const d of (process.env.LAB_DEVICES || 'pc-chrome;android;atab').split(/[;,]/)) {
    const s = await device(d, { login: false }); await until(() => visible(s, 'loginModal'), 15000); await sleep(600);
    const r = await s.page.evaluate(() => { const b = [...document.querySelectorAll('button')].filter((x) => x.getClientRects().length && /☰|openSideDrawer|មឺនុយ|ម៉ឺនុយ/.test((x.getAttribute('aria-label') || '') + x.textContent + (x.id || '') + (x.className || ''))); return b.map((x) => { const q = x.getBoundingClientRect(); const t = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return [x.id || x.className, (x.getAttribute('aria-label') || x.textContent).trim().slice(0, 30), !!(t && (t === x || x.contains(t))), t && (t.id || t.className)]; }); });
    console.log(d, JSON.stringify(r)); if (process.env.LAB_SHOTS) await s.page.screenshot({ path: process.env.LAB_SHOTS + '/login-' + d + '.png' }); await s.ctx.close();
}
await stopWorld(); process.exit(0);
