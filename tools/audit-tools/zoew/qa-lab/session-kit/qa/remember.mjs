import { closeAll, open } from '/tmp/claude-0/s/055719161725/scratchpad/pr510/tools/audit-tools/zoew/qa-lab/kit.mjs';
const tag = process.argv[2] || 'now';
for (const w of [320, 360, 412]) {
    const s = await open('android', { w, h: 760 }); const p = s.page;
    await p.evaluate(() => { window.openModalHelper ? window.openModalHelper('loginModal') : window.openLoginModal && window.openLoginModal(); }); await p.waitForTimeout(700);
    const r = await p.evaluate(() => [...document.querySelectorAll('.remember-container span')].map((e) => { const g = document.createRange(); g.selectNodeContents(e); const c = [...g.getClientRects()].map((x) => [Math.round(x.left), Math.round(x.top), Math.round(x.width)]); return [e.textContent.slice(0, 26), c]; }));
    console.log(w, JSON.stringify(r)); await p.screenshot({ path: `/tmp/claude-0/s/055719161725/scratchpad/pics/remember-${tag}-${w}.png` });
}
await closeAll(); process.exit(0);
