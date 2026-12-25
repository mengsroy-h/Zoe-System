// Temporary QA lab (part of notif-emu.sh, EMU_LAB=appstay.mjs): does the app stay alive on a real Android for some minutes, and why does its process end when it does? Never merged.
import { execFileSync } from 'node:child_process';
const { ADB } = process.env; const APP = 'com.zoesystem.zoew'; const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const MIN = Number(process.env.LAB_MIN || 5);
const adb = (...a) => execFileSync(ADB, a, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).replace(/\r/g, '');
const sh = (c) => { try { return adb('shell', c); } catch (e) { return String(e.stdout || '') + '[exit ' + e.status + '] ' + String(e.stderr || '').slice(0, 200); } };
const pid = () => { const v = sh(`pidof ${APP}; true`).trim(); return /^\d/.test(v) ? v : ''; };
console.log('Android ' + sh('getprop ro.build.version.release').trim() + ' (API ' + sh('getprop ro.build.version.sdk').trim() + ') · WebView ' + sh('dumpsys webviewupdate').split('\n').filter((x) => /Current WebView package/.test(x)).join('').trim());
sh('logcat -G 16M'); sh('logcat -c'); let gone = 0; let last = '';
const seen = (t) => console.log(new Date().toISOString().slice(11, 19) + ' ' + t);
sh(`am start -W -n ${APP}/.MainActivity`); await sleep(4000); last = pid(); seen('started, pid ' + last); const t0 = Date.now(); let n = 0;
while (Date.now() - t0 < MIN * 60000) {
    await sleep(3000); n++; const now = pid(); const front = sh('dumpsys activity activities').split('\n').filter((x) => /topResumedActivity|mResumedActivity/.test(x)).join(' ').replace(/.*u0 (\S+).*/, '$1');
    if (now !== last) { gone++; seen('PROCESS ' + (last || 'none') + ' ➜ ' + (now || 'none') + ' · in front: ' + front); last = now; if (!now) { sh(`am start -W -n ${APP}/.MainActivity`); await sleep(3000); last = pid(); seen('opened again, pid ' + last); } }
    if (n % 7 === 0) sh(`am start -W -n ${APP}/.MainActivity`);
}
console.log('--- exit-info'); console.log(sh(`dumpsys activity exit-info ${APP}`).split('\n').filter((x) => /timestamp|reason|description|importance|pss|status/.test(x)).map((x) => x.trim().slice(0, 300)).join('\n'));
console.log('--- crash buffer'); console.log(sh('logcat -b crash -d').split('\n').slice(-60).map((x) => x.slice(0, 260)).join('\n'));
console.log('--- kills and deaths'); console.log(sh('logcat -d').split('\n').filter((x) => /Killing \d+:com\.(zoesystem|google\.android\.webview|android\.chrome)|Process com\.zoesystem|has died|lowmemorykiller.*(zoesystem|webview)|RenderProcessGone|Render process|am_proc_died|Force stopping com\.zoesystem|WebView.*(update|changed)/i.test(x)).slice(-40).map((x) => x.slice(0, 280)).join('\n'));
console.log(`TOTAL appstay minutes=${MIN} process ended=${gone}`);
