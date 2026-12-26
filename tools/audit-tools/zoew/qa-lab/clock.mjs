// Temporary QA lab: a clock that can be moved. The servers read it through libfaketime (LAB_CLOCK file), the phones through a shifted Date; the monotonic clock stands still, as on a phone that slept. Never merged.
import fs from 'node:fs';
const REAL = process.hrtime.bigint(); let shift = 0; export const shiftNow = () => shift;
export const freeBrowser = () => { delete process.env.LD_PRELOAD; };
export const clockInit = `(() => { const R = Date; let s = 0; try { s = Number(localStorage.getItem('__lab_shift') || 0); } catch (e) {} class D extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + s); } static now() { return R.now() + s; } } Object.defineProperty(D, 'name', { value: 'Date' }); window.Date = D; window.__setShift = (ms) => { s = ms; localStorage.setItem('__lab_shift', String(ms)); }; })();`;
/** move every clock forward to `ms` after the start; libfaketime counts its one second of cache in whole seconds, so a server process can keep the old time for two */
export async function moveTo(ms, phones) { shift = ms; fs.writeFileSync(process.env.LAB_CLOCK, '+' + (ms / 1000).toFixed(3) + '\n'); await new Promise((r) => setTimeout(r, 2300)); for (const s of phones) await s.page.evaluate((x) => window.__setShift(x), ms); }
