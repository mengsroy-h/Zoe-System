// Temporary QA lab: ZoeW inside an imitated Android app (APK). The page runs the real Android web build and the real bridge script of Capacitor;
// this file plays the Java side (plugin list read from the real plugin sources, same answers and error texts) and the Android system. Fake data only, never merged.
import { createRequire } from 'node:module';
import cp from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { watchFunctions } from './cov.mjs';
import { DEV, ROOT, pw } from './kit.mjs';
import { signIn, sleep, until, world } from './world.mjs';
import { fakePrinter } from './niimbot.mjs';
import { LICENSE_STUB } from '../scripts/fake-firebase.mjs';
import { termsSeed } from '../scripts/terms-seed.mjs';
import path2 from 'node:path';
const require = createRequire(path.join(ROOT, 'package.json'));
const DIST = path.join(ROOT, process.env.LAB_APK || 'lab-apk');
const FONTS = path2.join(path2.dirname(new URL(import.meta.url).pathname), 'fonts');
const WEB = 'zoew.netlify.app';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.ico': 'image/x-icon' };
export const TERMS = termsSeed(ROOT);

// ── the web: https://localhost (inside the APK), the site of ZoeW and the font service, each on its own real name with real CORS ──
export const web = { calls: [], down: false, delay: 0, feed: null, handlers: {}, license: null, licence: '', port: 0, server: null, google: null };
export async function startWeb() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zoe-phone-')); const key = path.join(dir, 'k.pem'); const cert = path.join(dir, 'c.pem');
    cp.execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,DNS:' + WEB, '-keyout', key, '-out', cert], { stdio: 'ignore' });
    web.server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, async (req, res) => {
        const host = String(req.headers.host || '').split(':')[0]; const u = new URL(req.url, 'https://' + host); const chunks = []; for await (const x of req) chunks.push(x); const body = Buffer.concat(chunks);
        if (host === 'fonts.googleapis.com') { res.writeHead(200, { 'Content-Type': 'text/css', 'Access-Control-Allow-Origin': '*' }); res.end(fs.readFileSync(path.join(FONTS, 'fonts.css'))); return; }
        if (host === 'fonts.gstatic.com') { const f = path.join(FONTS, u.pathname.slice(1).replace(/\//g, '_')); if (!fs.existsSync(f)) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': 'font/woff2', 'Access-Control-Allow-Origin': '*' }); res.end(fs.readFileSync(f)); return; }
        if (web.google) { const g = web.google(req.url.startsWith('http') ? req.url : 'https://' + host + req.url, req.method); if (g) { res.writeHead(g.status, { ...g.headers, ...(g.contentType ? { 'Content-Type': g.contentType } : {}) }); res.end(g.body); return; } }
        if (host === WEB) {
            web.calls.push({ m: req.method, p: u.pathname, q: u.search, h: req.headers, at: Date.now() }); if (web.delay) await sleep(web.delay); if (web.down) { req.socket.destroy(); return; }
            const fnName = (u.pathname.match(/^\/\.netlify\/functions\/([\w-]+)/) || [])[1]; const handler = web.handlers[fnName];
            if (handler) { const r = await handler(new Request('https://' + WEB + req.url, { method: req.method, headers: req.headers, body: req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS' ? undefined : body })); res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer())); return; }
            if (u.pathname === '/announcements.json') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache', 'Access-Control-Allow-Origin': '*' }); res.end(web.feed ? JSON.stringify({ items: web.feed }) : fs.readFileSync(path.join(DIST, 'announcements.json'))); return; }
            const o = new URL(world.origin); const headers = { ...req.headers, host: o.host }; const p = http.request({ host: o.hostname, port: o.port, method: req.method, path: req.url, headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => req.socket.destroy()); p.end(body); return;
        }
        if (u.pathname === '/license-verify.js' && !web.license) { res.writeHead(200, { 'Content-Type': 'text/javascript' }); res.end(LICENSE_STUB + (web.licence ? '\nwindow.ZoeLicense.activationKeyString = () => ' + JSON.stringify(web.licence) + ';' : '')); return; }
        let f = path.join(DIST, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname)); if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { if (path.extname(f)) { res.writeHead(404); res.end(); return; } f = path.join(DIST, 'index.html'); }
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'text/plain', 'Cache-Control': 'no-cache' }); res.end(fs.readFileSync(f));
    });
    web.server.on('tlsClientError', () => {}); await new Promise((r) => web.server.listen(0, '127.0.0.1', r)); web.port = web.server.address().port; return web;
}
// every name of the internet goes through this small proxy: the names that the lab plays reach the server above, all others do not exist
let gate = null;
async function startGate() { gate = http.createServer((q, r) => { r.writeHead(502); r.end(); }); gate.on('connect', (req, sock, head) => { const host = req.url.split(':')[0]; web.asked = (web.asked || new Set()).add(host); sock.on('error', () => {}); if (!['localhost', WEB, 'fonts.googleapis.com', 'fonts.gstatic.com', ...(web.google ? ['www.gstatic.com', 'identitytoolkit.googleapis.com', 'securetoken.googleapis.com'] : [])].includes(host) || web.offline) { sock.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); return; }
    const up = net.connect(web.port, '127.0.0.1', () => { sock.write('HTTP/1.1 200 OK\r\n\r\n'); if (head.length) up.write(head); up.pipe(sock); sock.pipe(up); }); up.on('error', () => sock.destroy()); }); await new Promise((r) => gate.listen(0, '127.0.0.1', r)); return 'http://127.0.0.1:' + gate.address().port; }
let chrome = null;
export async function stopWeb() { if (chrome) await chrome.close().catch(() => {}); chrome = null; gate?.closeAllConnections?.(); gate?.close(); web.server.closeAllConnections?.(); web.server.close(); }

// ── the plugins of the APK, read from the real sources: name, methods and how each method answers ──
function sources(dir) { return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(path.join(dir, e.name)) : /\.(java|kt)$/.test(e.name) ? [path.join(dir, e.name)] : [])); }
export function pluginHeaders() {
    const roots = ['@capacitor/android/capacitor/src/main', '@capacitor/app', '@capacitor/filesystem', '@capacitor/haptics', '@capacitor/push-notifications', '@capacitor/share', '@capacitor/splash-screen', '@capgo/capacitor-native-biometric', '@capgo/capacitor-printer', '@capacitor-community/bluetooth-le']
        .map((x) => path.join(ROOT, 'node_modules', x, x.includes('/src/') ? '' : 'android/src/main')).concat(path.join(ROOT, 'android/app/src/main/java'));
    const out = []; const base = [['addListener'], ['removeListener'], ['removeAllListeners', 'promise'], ['checkPermissions', 'promise'], ['requestPermissions', 'promise']];
    for (const f of roots.filter((r) => fs.existsSync(r)).flatMap(sources)) {
        const s = fs.readFileSync(f, 'utf8'); if (!/@CapacitorPlugin\b/.test(s)) continue; const name = (s.match(/@CapacitorPlugin\(\s*(?:name\s*=\s*)?"(\w+)"/) || s.match(/@CapacitorPlugin\([^)]*?name\s*=\s*"(\w+)"/s) || [])[1] || path.basename(f).replace(/(Plugin)?\.\w+$/, '');
        const methods = new Map(base); for (const m of s.matchAll(/@PluginMethod(?:\(([^)]*)\))?\s*(?:@\w+(?:\([^)]*\))?\s*)*(?:public\s+)?(?:override\s+)?(?:void|fun)\s+(\w+)\s*\(/g)) methods.set(m[2], /RETURN_CALLBACK/.test(m[1] || '') ? 'callback' : /RETURN_NONE/.test(m[1] || '') ? undefined : 'promise');
        out.push({ name, methods: [...methods].map(([n, rtype]) => (rtype ? { name: n, rtype } : { name: n })) });
    }
    return out;
}

// ── the label printer, reached through the phone's Bluetooth ──
function printerInNode() {
    const canvas = () => ({ getContext: () => ({ fillRect() {} }), toDataURL: () => 'data:,label' }); const w = {}; const navigator = {};
    vm.runInNewContext('(' + fakePrinter + ')({})', { window: w, navigator, document: { createElement: canvas }, setTimeout, DOMException, Uint8Array, DataView, Promise, Math, Set, console }); return { P: w.__printer, navigator };
}
const hex = (v) => [...new Uint8Array(v.buffer, v.byteOffset, v.byteLength)].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();

export class Java {
    constructor(headers) {
        this.headers = headers; this.page = null; this.listeners = []; this.retained = []; this.log = []; this.minimized = 0; this.front = true; this.unknown = []; this.sent = 0; this.dialogs = [];
        this.push = { state: 'prompt', answer: 'granted', token: 'fcm-token-lab-1:APA91bExampleExampleExample', error: '', silent: false, asked: 0, channels: [], registered: 0, shown: true, settings: [] };
        this.share = { answer: 'ok', shown: [], delay: 60 }; this.files = new Map(); this.fileFail = ''; this.print = { answer: 'ok', jobs: [], delay: 60 };
        this.bio = { available: true, answer: 'ok', stored: null, delay: 60, asked: 0 }; this.apk = { available: true, probeError: '', bytes: 6_000_000, step: 400_000, every: 60, error: '', stall: 0, permission: true, askPermission: 'granted', installs: 0, downloads: 0, cancels: 0, probes: 0, cancelled: false, running: false };
        this.ble = { on: true, permission: true, supported: true, mtu: 247, ...printerInNode(), dev: null, writes: 0 }; this.slept = 0; this.beeps = 0; this.beepFail = false; this.haptics = 0; this.bars = []; this.hold = []; this.released = []; this.device = { manufacturer: 'samsung', brand: 'samsung', model: 'SM-A155F', release: '14', sdk: 34, androidId: 'a1b2c3d4e5f60718' };
    }
    calls(plugin, method) { return this.log.filter((x) => x.p === plugin && (!method || x.m === method)); }
    async answer(msg) { this.sent++; await this.page.evaluate((d) => { const b = window.androidBridge; if (b && b.onmessage) b.onmessage({ data: d }); }, JSON.stringify(msg)).catch(() => {}); }
    async emit(plugin, event, data = null, retain = false) { const to = this.listeners.filter((l) => l.p === plugin && l.e === event); if (!to.length) { if (retain) this.retained.push({ plugin, event, data }); return 0; } for (const l of to) await this.answer({ save: true, callbackId: l.id, pluginId: plugin, methodName: 'addListener', success: true, data }); return to.length; }
    reset() { this.listeners = []; }
    async receive(raw) {
        const { callbackId: id, pluginId: p, methodName: m, options: o = {} } = JSON.parse(raw); if (!p) return; this.log.push({ p, m, o, at: Date.now() });
        const head = this.headers.find((h) => h.name === p); if (!head || !head.methods.some((x) => x.name === m)) { this.unknown.push(p + '.' + m); return; }
        if (m === 'addListener') { this.listeners.push({ p, e: o.eventName, id }); const mine = this.retained.filter((r) => r.plugin === p && r.event === o.eventName); this.retained = this.retained.filter((r) => !mine.includes(r)); for (const r of mine) await this.emit(p, r.event, r.data); return; }
        if (m === 'removeListener') { this.listeners = this.listeners.filter((l) => !(l.p === p && l.id === o.callbackId)); return; }
        if (m === 'removeAllListeners') { this.listeners = this.listeners.filter((l) => l.p !== p); await this.answer({ save: false, callbackId: id, pluginId: p, methodName: m, success: true }); return; }
        let msg; try { const data = await this.run(p, m, o); msg = { save: false, callbackId: id, pluginId: p, methodName: m, success: true, ...(data === undefined ? {} : { data }) }; } catch (e) { if (!e || !e.java) this.unknown.push('lab error in ' + p + '.' + m + ' ' + (e && e.stack)); msg = { save: false, callbackId: id, pluginId: p, methodName: m, success: false, error: { message: e.message, ...(e.code ? { code: e.code } : {}) } }; }
        await this.answer(msg);
    }
    no(message, code) { return Object.assign(new Error(message), { java: true, code }); }
    // another Android screen in front of the app (share sheet, permission question, printer, installer): pause, then resume
    async over(name, ms) { this.dialogs.push(name); await this.emit('App', 'pause'); await this.page.evaluate(() => window.dispatchEvent(new Event('blur'))).catch(() => {}); await sleep(ms); await this.emit('App', 'resume'); await this.page.evaluate(() => window.dispatchEvent(new Event('focus'))).catch(() => {}); }
    async run(p, m, o) {
        const k = p + '.' + m; const B = this.ble;
        switch (k) {
            case 'App.minimizeApp': this.minimized++; if (this.goHome !== false) this.home(); return undefined;
            case 'App.getInfo': return { name: 'ZoeW', id: 'com.zoesystem.zoew', build: '1', version: '2.50.299' };
            case 'App.getState': return { isActive: this.front };
            case 'App.getLaunchUrl': return undefined;
            case 'SystemBars.setStyle': this.bars.push([o.bar, o.style]); return undefined;
            case 'SystemBars.show': case 'SystemBars.hide': case 'SystemBars.setAnimation': case 'SplashScreen.show': case 'SplashScreen.hide': return undefined;
            case 'Haptics.impact': case 'Haptics.vibrate': case 'Haptics.notification': case 'Haptics.selectionStart': case 'Haptics.selectionChanged': case 'Haptics.selectionEnd': this.haptics++; return undefined;
            case 'PushNotifications.checkPermissions': return { receive: this.push.state };
            case 'PushNotifications.requestPermissions': this.push.asked++; await this.over('push permission', this.push.delay || 80); if (this.push.answer !== 'dismiss') this.push.state = this.push.answer; return { receive: this.push.state };
            case 'PushNotifications.createChannel': if (!o.id) throw this.no('Channel missing identifier'); this.push.channels.push(o); return undefined;
            case 'PushNotifications.register': this.push.registered++; if (!this.push.silent) setTimeout(() => (this.push.error ? this.emit('PushNotifications', 'registrationError', { error: this.push.error }, true) : this.emit('PushNotifications', 'registration', { value: this.push.token }, true)), 50); return undefined;
            case 'PushNotifications.unregister': case 'PushNotifications.removeAllDeliveredNotifications': return undefined;
            case 'Filesystem.writeFile': if (this.fileFail) throw this.no(this.fileFail); this.files.set(o.path, o); return { uri: 'file:///data/user/0/com.zoesystem.zoew/cache/' + o.path };
            case 'Filesystem.readFile': if (!this.files.has(o.path)) throw this.no('File does not exist', 'OS-PLUG-FILE-0008'); return { data: this.files.get(o.path).data };
            case 'Filesystem.deleteFile': this.files.delete(o.path); return undefined;
            case 'Filesystem.readdir': return { files: [...this.files.keys()].filter((x) => x.startsWith(o.path)).map((x) => ({ name: path.basename(x), type: 'file', size: 1, mtime: Date.now(), ctime: Date.now(), uri: 'file:///' + x })) };
            case 'Filesystem.stat': case 'Filesystem.getUri': if (!this.files.has(o.path)) throw this.no('File does not exist', 'OS-PLUG-FILE-0008'); return { uri: 'file:///' + o.path, type: 'file', size: 1, mtime: Date.now(), ctime: Date.now(), name: path.basename(o.path) };
            case 'Filesystem.mkdir': case 'Filesystem.rmdir': return undefined;
            case 'Share.canShare': return { value: true };
            case 'Share.share': this.share.shown.push(o); await this.over('share', this.share.delay); if (this.share.answer === 'cancel') throw this.no('Share canceled'); if (this.share.answer === 'busy') throw this.no("Can't share while sharing is in progress"); return { activityType: 'org.telegram.messenger' };
            case 'Printer.printWebView': this.print.jobs.push({ name: o.name, html: await this.page.evaluate(() => (window.getComputedStyle(document.body).display + ' ' + [...document.querySelectorAll('[id*=print], [class*=print]')].length)).catch(() => '') }); if (this.print.answer === 'fail') throw this.no('Failed to print web view: No print service'); await this.over('print', this.print.delay); return undefined;
            case 'NativeBiometric.isAvailable': return { isAvailable: this.bio.available, authenticationStrength: 1, biometryType: 3, deviceIsSecure: true, strongBiometryIsAvailable: true, ...(this.bio.available ? {} : { errorCode: 3 }) };
            case 'NativeBiometric.setCredentials': this.bio.asked++; await this.over('finger', this.bio.delay); if (this.bio.answer !== 'ok') throw this.no('Verification error: Cancelled', '16'); this.bio.stored = { username: o.username, password: o.password }; return undefined;
            case 'NativeBiometric.getSecureCredentials': this.bio.asked++; if (!this.bio.stored) throw this.no('No protected credentials found', '21'); await this.over('finger', this.bio.delay); if (this.bio.answer === 'changed') throw this.no('Biometric enrollment changed', '0'); if (this.bio.answer !== 'ok') throw this.no('Verification error: Cancelled', '16'); return this.bio.stored;
            case 'NativeBiometric.deleteCredentials': this.bio.stored = null; return undefined;
            case 'ZoeDevice.info': return this.device;
            case 'ZoeDevice.notifications': this.push.settings.push(o.channel); return { shown: this.push.shown };
            case 'ZoeBootClock.read': return { sleptMs: this.slept };
            case 'ZoeScanBeep.play': if (this.beepFail === 'throws') throw this.no('failed', 'failed'); if (this.beepFail) return { played: false }; this.beeps++; return { played: true };
            case 'ZoeSignKeepAlive.hold': this.hold.push(o.pending); return { held: o.pending === true };
            case 'ZoeCaptureCleanup.release': this.released.push(o); return { removed: 1 };
            case 'ZoeApkUpdate.probe': this.apk.probes++; await sleep(this.apk.probeDelay || 60); if (this.apk.probeError) throw this.no(this.apk.probeError, this.apk.probeError); return { status: this.apk.available ? 302 : 404, available: this.apk.available };
            case 'ZoeApkUpdate.download': return this.download(o.version);
            case 'ZoeApkUpdate.cancel': this.apk.cancels++; this.apk.cancelled = true; return undefined;
            case 'ZoeApkUpdate.install': this.apk.installs++; if (this.apk.installError) throw this.no(this.apk.installError, this.apk.installError); if (!this.apk.permission) { await this.over('allow unknown sources', this.apk.dialog || 80); if (this.apk.askPermission === 'granted') { this.apk.permission = true; return { status: 'permission-granted' }; } return { status: 'permission-denied' }; } this.home('installer'); return { status: 'opened' };
            case 'BluetoothLe.initialize': if (!B.permission) { await this.over('bluetooth permission', 60); throw this.no('Permission denied.'); } if (!B.supported) throw this.no('BLE is not supported.'); B.ready = true; return undefined;
            case 'BluetoothLe.isEnabled': if (!B.ready) throw this.no('Bluetooth LE not initialized.'); return { value: B.on };
            case 'BluetoothLe.requestDevice': if (!B.ready) throw this.no('Bluetooth LE not initialized.'); if (!B.on) throw this.no('Scan failed.'); this.dialogs.push('choose printer'); await sleep(B.choose || 60); if (B.P.cancel) throw this.no('requestDevice cancelled.'); if (B.none) throw this.no('No device found.'); B.dev = await B.navigator.bluetooth.requestDevice(); return { deviceId: 'AA:BB:CC:00:11:22', name: B.dev.name };
            case 'BluetoothLe.connect': if (B.connectFail) throw this.no(B.connectFail); await B.dev.gatt.connect(); if (!B.watch) { B.watch = () => this.emit('BluetoothLe', 'disconnected|AA:BB:CC:00:11:22'); B.dev.addEventListener('gattserverdisconnected', B.watch); } return undefined;
            case 'BluetoothLe.disconnect': B.dev?.gatt.disconnect(); return undefined;
            case 'BluetoothLe.getServices': { const sv = await B.dev.gatt.getPrimaryServices(); return { services: await Promise.all(sv.map(async (x) => ({ uuid: x.uuid, characteristics: (await x.getCharacteristics()).map((c) => ({ uuid: c.uuid, properties: { broadcast: false, read: false, write: false, indicate: false, ...c.properties }, descriptors: [] })) }))) }; }
            case 'BluetoothLe.getMtu': return { value: B.mtu };
            case 'BluetoothLe.requestConnectionPriority': return undefined;
            case 'BluetoothLe.startNotifications': { const c = (await (await B.dev.gatt.getPrimaryServices())[0].getCharacteristics())[0]; c.addEventListener('characteristicvaluechanged', (e) => this.emit('BluetoothLe', `notification|${o.deviceId}|${o.service}|${o.characteristic}`, { value: hex(e.target.value) })); return undefined; }
            case 'BluetoothLe.stopNotifications': return undefined;
            case 'BluetoothLe.writeWithoutResponse': { if (!B.dev?.gatt.connected) throw this.no('Not connected to device.'); B.writes++; const bytes = Uint8Array.from((String(o.value).match(/../g) || []).map((x) => parseInt(x, 16))); const c = (await (await B.dev.gatt.getPrimaryServices())[0].getCharacteristics())[0]; await c.writeValueWithoutResponse(bytes); return undefined; }
            default: this.unknown.push(k); throw this.no('"' + k + '" is not played by the lab', 'UNIMPLEMENTED');
        }
    }
    async download(version) {
        const A = this.apk; if (A.running) throw this.no('busy', 'busy'); A.downloads++; A.running = true; A.cancelled = false; let got = 0;
        try {
            while (got < A.bytes) {
                await sleep(A.every); if (A.cancelled) throw this.no('cancelled', 'cancelled'); if (A.error && got >= A.bytes / 2) throw this.no(A.error, A.error);
                if (A.stall && got >= A.bytes / 2) { const t = Date.now(); while (Date.now() - t < A.stall && !A.cancelled) await sleep(50); if (A.cancelled) throw this.no('cancelled', 'cancelled'); }
                got = Math.min(A.bytes, got + A.step); await this.emit('ZoeApkUpdate', 'progress', { version, received: got, total: A.total === undefined ? A.bytes : A.total });
            }
            return { version, bytes: A.bytes };
        } finally { A.running = false; }
    }
    // ── what a person does with the phone ──
    async hide(on) { await this.page.evaluate((h) => { window.__labHidden = h; document.dispatchEvent(new Event('visibilitychange')); }, on).catch(() => {}); }
    async back() { if (!this.front) return false; const n = await this.emit('App', 'backButton', { canGoBack: false }, true); await this.page.evaluate(() => { const c = window.Capacitor; if (c && c.triggerEvent) c.triggerEvent('backbutton', 'document'); }).catch(() => {}); return n > 0; }
    async home(why = 'home') { if (!this.front) return; this.front = false; this.dialogs.push(why); await this.emit('App', 'pause'); await this.page.evaluate(() => window.dispatchEvent(new Event('blur'))).catch(() => {}); await this.hide(true); await this.emit('App', 'appStateChange', { isActive: false }); }
    async sleep(ms) { await this.home('screen off'); await sleep(ms); this.slept += ms; await this.page.evaluate((x) => { window.__asleep += x; }, ms).catch(() => {}); }
    async open() { if (this.front) return; this.front = true; await this.emit('App', 'appStateChange', { isActive: true }); await this.emit('App', 'resume'); await this.hide(false); await this.page.evaluate(() => window.dispatchEvent(new Event('focus'))).catch(() => {}); }
}

export async function phone(devName = 'android', { user = 'sokha', dark = false, storage = {}, login = true, init, config = world.config, terms = true } = {}) {
    if (!web.server) await startWeb(); const d = DEV[devName]; const W = `127.0.0.1:${web.port}`;
    if (!chrome) chrome = await pw.chromium.launch({ proxy: { server: await startGate(), bypass: '127.0.0.1' }, args: ['--no-sandbox', '--ignore-certificate-errors', '--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests', `--host-resolver-rules=MAP localhost:443 ${W}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
    const ua = `Mozilla/5.0 (Linux; Android 14; ${/tab/.test(devName) ? 'SM-X210' : 'SM-A155F'} Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 ${/tab/.test(devName) ? '' : 'Mobile '}Safari/537.36`;
    const ctx = await chrome.newContext({ viewport: { width: d.w, height: d.h }, deviceScaleFactor: 1, colorScheme: dark ? 'dark' : 'light', locale: 'km-KH', timezoneId: 'Asia/Phnom_Penh', userAgent: ua, hasTouch: true, isMobile: true, permissions: ['camera', 'geolocation'], ignoreHTTPSErrors: true });
    const headers = pluginHeaders(); const java = new Java(headers); const page = await ctx.newPage(); java.page = page;
    const s = { ctx, page, dev: d, name: devName, user, java, errors: [], dialogs: [], logs: [], failed: [], accept: false };
    page.on('pageerror', (e) => s.errors.push(String(e.message))); page.on('console', (m) => { if (m.type() === 'error') s.logs.push(m.text().slice(0, 300)); });
    page.on('dialog', async (x) => { s.dialogs.push(x.type() + ':' + x.message()); try { if (s.accept) await x.accept(typeof s.accept === 'string' ? s.accept : undefined); else await x.dismiss(); } catch {} });
    page.on('requestfailed', (r) => s.failed.push(r.method() + ' ' + r.url().slice(0, 160) + ' ' + (r.failure() || {}).errorText));
    await ctx.exposeBinding('__java', (_, raw) => { java.receive(raw); });
    const seed = Object.assign(config ? { zoew_firebase_config: typeof config === 'string' ? config : JSON.stringify(config), zoe_active_locker: 'A5' } : {}, terms ? { [TERMS.key]: TERMS.version } : {}, storage);
    const bridge = fs.readFileSync(path.join(ROOT, 'node_modules/@capacitor/android/capacitor/src/main/assets/native-bridge.js'), 'utf8');
    // an Android WebView has none of these browser features
    await ctx.addInitScript(`(() => { for (const k of ['Notification', 'PushManager']) { try { delete window[k]; } catch {} } window.print = undefined; try { Object.defineProperty(Navigator.prototype, 'bluetooth', { configurable: true, get: () => undefined }); Object.defineProperty(Navigator.prototype, 'share', { configurable: true, get: () => undefined }); Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { configurable: true, get: () => 5 }); } catch {}
      window.__asleep = 0; { const now = performance.now.bind(performance); Object.defineProperty(Performance.prototype, 'now', { configurable: true, value: () => now() - window.__asleep }); } window.__tones = 0; if (window.AudioContext) { const o = AudioContext.prototype.createOscillator; AudioContext.prototype.createOscillator = function () { window.__tones++; return o.call(this); }; }
      window.__labHidden = false; Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => window.__labHidden }); Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => (window.__labHidden ? 'hidden' : 'visible') });
      const s = ${JSON.stringify(seed)}; for (const k in s) if (window.localStorage.getItem(k) === null) window.localStorage.setItem(k, s[k]);
      window.androidBridge = { postMessage: (m) => window.__java(m), onmessage: null }; window.Capacitor = { DEBUG: false, isLoggingEnabled: false, Plugins: {} }; window.WEBVIEW_SERVER_URL = 'https://localhost'; })();\n${bridge}\n;window.Capacitor.PluginHeaders = ${JSON.stringify(headers)}; (() => { for (const h of window.Capacitor.PluginHeaders) window.Capacitor.Plugins[h.name] = window.Capacitor.Plugins[h.name] || {}; })();`);
    if (init) await ctx.addInitScript(init);
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) java.reset(); });
    s.start = async () => { java.front = true; await page.goto('https://localhost/', { waitUntil: 'load' }); };
    // the app is closed (swiped away) and started again: same storage, new page, new Java side state for listeners
    s.restart = async () => { java.reset(); java.front = true; await page.goto('about:blank'); await page.goto('https://localhost/', { waitUntil: 'load' }); };
    await watchFunctions(page, 'chromium'); await s.start(); if (login) await signIn(s); return s;
}
export { sleep, until };
void require;
