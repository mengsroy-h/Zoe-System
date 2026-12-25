// Temporary QA lab (part of notif-emu.sh, EMU_LAB=gmsfont.mjs): Google Play services restarts (an update, low memory). Does Android close ZoeW with it? Shows who holds the font provider of Play services. Never merged.
import { execFileSync } from 'node:child_process';
const { ADB, VARIANT = '' } = process.env; const APP = 'com.zoesystem.zoew'; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (...a) => execFileSync(ADB, a, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).replace(/\r/g, '');
const sh = (c) => { try { return adb('shell', c); } catch (e) { return String(e.stdout || '') + '[exit ' + e.status + '] ' + String(e.stderr || '').slice(0, 200); } };
const pid = (p = APP) => { const v = sh(`pidof ${p}; true`).trim(); return /^\d/.test(v) ? v : ''; };
const API = sh('getprop ro.build.version.sdk').trim(); console.log(`Android ${sh('getprop ro.build.version.release').trim()} (API ${API}) · ${VARIANT}`);
try { console.log('root: ' + adb('root').trim()); } catch (e) { console.log('root: ' + String(e.stderr || e.message).slice(0, 200)); } await sleep(4000); try { adb('wait-for-device'); } catch {}
const holders = () => { const t = sh('dumpsys activity providers'); const out = []; let name = ''; for (const l of t.split('\n')) { const m = /ContentProviderRecord\{\S+ (?:u\d+ )?(\S+)\}/.exec(l); if (m) name = m[1]; if (/-> .*com\.zoesystem\.zoew/.test(l) || (/com\.zoesystem\.zoew.*s\d+\/\d+ u\d+\/\d+/.test(l))) out.push(name + ' ' + l.trim().replace(/^.*zoew\S*\s*/, '')); } return [...new Set(out)]; };
const steady = (h) => h.filter((x) => /gms/.test(x)).map((x) => x.replace(/\s\+.*$/, '')).join(' | ');
let ended = 0; let kept = 0;
for (const wait of (process.env.LAB_WAITS || '8,25,60,150').split(',').map(Number)) {
    sh(`am force-stop ${APP}`); await sleep(1500); sh(`am start -W -n ${APP}/.MainActivity`); const t0 = Date.now(); const p0 = pid(); let before = null;
    while (Date.now() - t0 < wait * 1000) { const now = steady(holders()); if (now !== before) { console.log(`  +${((Date.now() - t0) / 1000).toFixed(1)} s holds of Play services: ${now || 'nothing'}`); before = now; } await sleep(700); }
    const gms = pid('com.google.android.gms.persistent'); const alive = pid(); sh(`kill -9 ${gms}`); await sleep(5000); const p1 = pid(); const same = p1 === alive && alive;
    if (same) kept++; else ended++; console.log(`${same ? 'PASS' : 'FAIL'} Play services (pid ${gms}) ended ${wait} s after the start :: ZoeW ${p0}/${alive} ➜ ${p1 || 'closed by Android'} · held then: ${before || 'nothing'}`);
}
console.log(sh(`dumpsys activity exit-info ${APP}`).split('\n').filter((x) => /process=com\.zoe|description/.test(x)).map((x) => x.trim().slice(0, 260)).join('\n'));
console.log(`TOTAL gmsfont API ${API} ${VARIANT} kept=${kept} closed=${ended}`);
