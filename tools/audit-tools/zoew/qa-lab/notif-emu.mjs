// Temporary QA lab (part of notif-emu.sh): asks the app inside a real Android what the plugin of Capacitor and ZoeDevice say, while a person flips the switches in Settings. Never merged.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const { ADB, SHOTS } = process.env; const APP = 'com.zoesystem.zoew'; const CH = 'zoew_notify'; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (...a) => execFileSync(ADB, a, { encoding: 'utf8', maxBuffer: 1 << 27, stdio: ['ignore', 'pipe', 'pipe'] }).replace(/\r/g, '');
const sh = (c) => { try { return adb('shell', c); } catch (e) { return String(e.stdout || '') + String(e.stderr || e.message); } };
const API = Number(sh('getprop ro.build.version.sdk').trim()); console.log('Android ' + sh('getprop ro.build.version.release').trim() + ' (API ' + API + ')');
let pass = 0, fail = 0; const check = (ok, name, detail) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + ' :: ' + JSON.stringify(detail)); };
const shot = (name) => { try { fs.writeFileSync(`${SHOTS}/${name}.png`, execFileSync(ADB, ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 27 })); } catch {} };
function look(why) {
    console.log('--- ' + why); console.log('pid ' + sh(`pidof ${APP}`).trim() + ' · sockets ' + sh('cat /proc/net/unix').split('\n').filter((x) => /devtools/.test(x)).map((x) => x.trim().split(/\s+/).pop()).join(' '));
    console.log(sh('dumpsys activity activities').split('\n').filter((x) => /ResumedActivity|topResumed|zoesystem/.test(x)).slice(0, 12).map((x) => x.trim().slice(0, 200)).join('\n'));
    console.log(sh('logcat -d -t 4000').split('\n').filter((x) => /zoesystem|AndroidRuntime|WebViewFactory|chromium|ActivityTaskManager|lowmemorykiller|am_kill|permissions revoked/i.test(x)).slice(-60).map((x) => x.slice(0, 260)).join('\n'));
    console.log('text on the screen: ' + [...dump().matchAll(/ text="([^"]+)"/g)].map((m) => m[1]).slice(0, 40).join(' | ')); console.log('---');
}
async function ask(script) {
    const t0 = Date.now(); console.log('  start: ' + sh(`am start -W -n ${APP}/.MainActivity`).split('\n').filter((x) => /Status|LaunchState|TotalTime|Warning|Error/.test(x)).join(' · ')); await sleep(5000);
    for (let i = 0; i < 40; i++) {
        try {
            const pid = sh(`pidof ${APP}`).trim().split(/\s+/)[0]; if (!pid) throw new Error('no process'); try { adb('forward', '--remove', 'tcp:9333'); } catch {} adb('forward', 'tcp:9333', 'localabstract:webview_devtools_remote_' + pid);
            const pages = await (await fetch('http://127.0.0.1:9333/json/list', { signal: AbortSignal.timeout(5000) })).json(); const page = pages.find((x) => x.type === 'page' && x.webSocketDebuggerUrl); if (!page) throw new Error('no page');
            const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('socket')); setTimeout(() => j(new Error('socket slow')), 6000); });
            const answer = await new Promise((r, j) => { setTimeout(() => j(new Error('no answer')), 15000); ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) r(d); }; ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: script, awaitPromise: true, returnByValue: true } })); }); ws.close();
            if (answer.result?.exceptionDetails) throw new Error(JSON.stringify(answer.result.exceptionDetails).slice(0, 300)); if (i > 2) console.log('  answered after ' + Math.round((Date.now() - t0) / 1000) + ' s'); return answer.result.result.value;
        } catch (e) { if (i === 6) look('no answer after ' + Math.round((Date.now() - t0) / 1000) + ' s: ' + e.message); if (i === 20) { sh('input keyevent KEYCODE_HOME'); await sleep(1500); sh(`am start -W -n ${APP}/.MainActivity`); } if (i === 39) { look('gave up'); throw e; } await sleep(2500); }
    }
}
const N = (p, m, o) => `Capacitor.nativePromise(${JSON.stringify(p)}, ${JSON.stringify(m)}, ${JSON.stringify(o || {})})`;
const state = async (label) => { const v = await ask(`(async () => { const a = await ${N('PushNotifications', 'checkPermissions')}; const b = await ${N('ZoeDevice', 'notifications', { channel: CH })}; return { plugin: a.receive, shown: b.shown }; })()`); console.log('  · ' + label + ' ➜ ' + JSON.stringify(v)); return v; };
function dump() { sh('rm -f /sdcard/z.xml'); sh('uiautomator dump /sdcard/z.xml'); return sh('cat /sdcard/z.xml'); }
const switches = (xml) => [...xml.matchAll(/<node\b[^>]*checkable="true"[^>]*>/g)].map((m) => ({ on: /checked="true"/.test(m[0]), b: /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(m[0]).slice(1, 5).map(Number) }));
async function flip(which, want, name) {
    sh('am force-stop com.android.settings'); sh(which === 'app' ? `am start -W -a android.settings.APP_NOTIFICATION_SETTINGS --es android.provider.extra.APP_PACKAGE ${APP}` : `am start -W -a android.settings.CHANNEL_NOTIFICATION_SETTINGS --es android.provider.extra.APP_PACKAGE ${APP} --es android.provider.extra.CHANNEL_ID ${CH}`); await sleep(3000);
    for (let i = 0; i < 4; i++) { const s = switches(dump())[0]; if (s && s.on === want) { shot(name); await sleep(700); return true; } if (s) sh(`input tap ${(s.b[0] + s.b[2]) >> 1} ${(s.b[1] + s.b[3]) >> 1}`); await sleep(2200); }
    shot(name + '-stuck'); fs.writeFileSync(`${SHOTS}/${name}.xml`, dump()); return false;
}
const old = API < 33;
try {
    const info = await ask(N('ZoeDevice', 'info')); check(info && info.sdk === API && /^[0-9a-f]{8,}$/i.test(info.androidId), 'ZoeDevice.info still answers', { sdk: info?.sdk, model: info?.model });
    let v = await state('fresh install'); check(old ? v.plugin === 'granted' && v.shown === true : v.plugin !== 'granted' && v.shown === false, 'fresh install', v);
    if (!old) { sh(`pm grant ${APP} android.permission.POST_NOTIFICATIONS`); v = await state('allowed'); check(v.plugin === 'granted' && v.shown === true, 'allowed: shown', v); }
    await ask(N('PushNotifications', 'createChannel', { id: CH, name: 'ZoeW', description: 'lab', importance: 5, visibility: 1, vibration: true })); v = await state('channel made'); check(v.plugin === 'granted' && v.shown === true, 'channel made: shown', v);
    check(await flip('app', false, 'app-off'), 'Settings: notifications of the app switched off', ''); v = await state('app off'); check(v.shown === false && (old ? v.plugin === 'granted' : v.plugin !== 'granted'), old ? 'app off: the plugin of Capacitor says «granted», ZoeDevice says not shown' : 'app off: both say no', v);
    check(await flip('app', true, 'app-on'), 'Settings: switched on again', ''); v = await state('app on'); check(v.plugin === 'granted' && v.shown === true, 'app on: shown', v);
    check(await flip('channel', false, 'channel-off'), 'Settings: only the channel switched off', ''); v = await state('channel off'); check(v.plugin === 'granted' && v.shown === false, 'channel off: the plugin of Capacitor says «granted», ZoeDevice says not shown', v);
    const other = await ask(N('ZoeDevice', 'notifications', { channel: 'zoew_other' })); const none = await ask(N('ZoeDevice', 'notifications', {})); check(other.shown === true && none.shown === true, 'a channel that does not exist, or no channel named: only the switch of the app counts', [other, none]);
    check(await flip('channel', true, 'channel-on'), 'Settings: the channel on again', ''); v = await state('channel on'); check(v.plugin === 'granted' && v.shown === true, 'channel on: shown', v);
} catch (e) { check(false, 'the lab ran to its end', String(e.stack || e).slice(0, 600)); shot('stopped'); }
console.log(`TOTAL notif-emu API ${API} pass=${pass} fail=${fail}`); process.exit(fail ? 1 : 0);
