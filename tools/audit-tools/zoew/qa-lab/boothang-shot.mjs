// Temporary QA lab: what the person sees while the sign-in server does not answer at the start. Never merged.
import { toasts } from './kit.mjs'; import { sleep, until } from './world.mjs'; import { fireDevice, startFire, stopFire } from './fire.mjs';
await startFire(); let hang = false; const held = []; const s = await fireDevice(process.env.LAB_DEV || 'android');
await s.ctx.route(/^https:\/\/(identitytoolkit|securetoken)\.googleapis\.com\//, async (r) => { if (!hang || r.request().method() === 'OPTIONS') { await r.fallback(); return; } await new Promise((f) => held.push(f)); await r.fallback().catch(() => {}); });
await until(async () => s.page.evaluate(() => window.firebaseState.isDatabaseInitialized), 20000);
hang = true; await s.page.reload({ waitUntil: 'load' }); await sleep(Number(process.env.LAB_AT || 7000));
await s.page.screenshot({ path: process.env.LAB_OUT, scale: 'css' }); console.log(JSON.stringify(await toasts(s.page)), (await s.page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 900));
hang = false; for (const f of held.splice(0)) f(); await s.ctx.close(); await stopFire(); process.exit(0);
