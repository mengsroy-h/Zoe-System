// ⛔ ចាក់សោ Windows helper ដែលកាន់ credential ២ ក្នុងសតិ៖ ZTO Cookie និង
// Netlify PAT។ វាផ្ទៀងផ្ទាត់ថាឧបករណ៍ចាប់ Request Header ពិត, អ៊ិនគ្រីប PAT
// ដោយ Windows DPAPI, សរសេរ Cookie ចូល Netlify Blobs **ដោយគ្មាន redeploy**
// និង settle ពេលបណ្តាញព្យួរ។
'use strict';

const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { EventEmitter } = require('events');
let acorn = null;
try { acorn = require('acorn'); } catch (_) { acorn = null; }

const ROOT = process.env.ZTO_SYNC_APP_DIR
    ? path.resolve(process.env.ZTO_SYNC_APP_DIR)
    : path.resolve(__dirname, '../..');
const TOOL_DIR = path.join(ROOT, 'tools', 'zto-cookie-sync-windows');
const SOURCE_PATH = path.join(TOOL_DIR, 'sync-zto-cookie.js');
const HELPER = 'tools/zto-cookie-sync-windows/sync-zto-cookie.js';
const PACKAGE_PATH = path.join(TOOL_DIR, 'package.json');
const SETUP_PATH = path.join(TOOL_DIR, 'setup.cmd');
const RUN_PATH = path.join(TOOL_DIR, 'sync-zto-cookie.cmd');
const SCHEDULE_PATH = path.join(TOOL_DIR, 'schedule-zto-cookie.cmd');
const CONFIGURE_PATH = path.join(TOOL_DIR, 'configure.ps1');
const TOKEN_READER_PATH = path.join(TOOL_DIR, 'read-token.ps1');
const README_PATH = path.join(TOOL_DIR, 'README-KH.md');
const FUNCTION_PATH = path.join(ROOT, 'ZoeW', 'netlify', 'functions', '_shared', 'zto-order-detail-core.cjs');

const COOKIE = 'BOS-MAN-SESSION=s3cr3t987; sidebarStatus=0';
const TOKEN = 'test-only-token-for-mocked-netlify-api-0123456789';
const SITE_ID = 'zoew-site-123';
const SITE_URL = 'https://zoew.netlify.app';
const PROXY_KEY = 'proxy-key-for-tests-0123456789ab';
const SITE_STORE_PREFIX = 'site:';

function constOf(src, name) {
    const match = new RegExp('const ' + name + " = '([^']*)'").exec(src);
    return match ? match[1] : '';
}
let pass = 0;
let fail = 0;

function ok(label, condition, detail) {
    if (condition) {
        pass++;
        console.log('   ok    ' + label);
    } else {
        fail++;
        console.log('  FAIL   ' + label + (detail === undefined ? '' : '\n         ' + detail));
    }
}

function read(file) {
    try { return fs.readFileSync(file, 'utf8'); } catch (_) { return ''; }
}

function isWindowsCmdSafe(text) {
    return /^[\x00-\x7f]*$/.test(text)
        && text.includes('\r\n')
        && !text.replace(/\r\n/g, '').includes('\n');
}

function fakeResponse(status, data, counters) {
    const stats = counters || {};
    return {
        ok: status >= 200 && status < 300,
        status,
        text: async () => {
            stats.reads = (stats.reads || 0) + 1;
            return JSON.stringify(data === undefined ? {} : data);
        },
        body: {
            cancel: async () => {
                stats.cancels = (stats.cancels || 0) + 1;
            }
        }
    };
}

function emitOrderResponse(context, cookie) {
    const request = {
        url: () => 'https://aargus-api.ztoglobal.com/scan/get/order/detail',
        method: () => 'POST',
        allHeaders: async () => ({ cookie })
    };
    context.emit('request', request);
    context.emit('response', {
        url: request.url,
        request: () => request,
        status: () => 200,
        allHeaders: async () => ({ 'content-type': 'application/json' }),
        headerValues: async () => [],
        body: async () => Buffer.from('{"success":true,"data":{}}')
    });
}

function responseValuesReachConsole(src) {
    if (!acorn) return true;
    let found = false;
    function inspect(node, withinConsole) {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) { node.forEach((child) => inspect(child, withinConsole)); return; }
        if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression'
            && node.callee.object.name === 'console') {
            inspect(node.arguments, true);
            return;
        }
        if (withinConsole && node.type === 'Identifier' && /^(?:response|cleanCookie|credentials)$/.test(node.name)) found = true;
        for (const [key, value] of Object.entries(node)) {
            if (key !== 'loc' && value && typeof value === 'object') inspect(value, withinConsole);
        }
    }
    try { inspect(acorn.parse(src, { ecmaVersion: 2022 }), false); }
    catch (_) { return true; }
    return found;
}

async function capturedCookieFlow(args, stdinTTY = true, stdoutTTY = true) {
    const output = [], calls = { capture: 0, upload: 0, verification: 0, health: 0, setup: 0 };
    const exported = { exports: {} };
    const context = { module: exported, exports: exported.exports, require, __dirname: TOOL_DIR, Buffer, URL, setTimeout, clearTimeout,
        process: { argv: ['node', SOURCE_PATH, ...args], stdin: { isTTY: stdinTTY }, stdout: { isTTY: stdoutTTY }, env: {}, platform: 'linux' },
        console: { log: (...values) => output.push(values.join(' ')), error: (...values) => output.push(values.join(' ')) },
        __cookie: COOKIE, __calls: calls };
    vm.createContext(context);
    vm.runInContext(source + '\ncaptureCookieHeader=async()=>{__calls.capture++;return __cookie;};syncNetlifyCookie=async()=>{__calls.upload++;};reportVerification=async()=>{__calls.verification++;};resolveVerification=async()=>({});checkCookieHealth=async()=>{__calls.health++;return {status:"ok",healthy:false};};verifyNetlifySetup=async()=>{__calls.setup++;};globalThis.__main=main;', context, { filename: SOURCE_PATH });
    let code = null;
    try { await context.__main(); } catch (error) { code = error.code || 'UNEXPECTED'; }
    return { echoed: output.join('\n').includes(COOKIE), calls, code, help: output.join('\n').includes('--show-cookie') };
}

const source = read(SOURCE_PATH);
const setup = read(SETUP_PATH);
const runner = read(RUN_PATH);
const schedule = read(SCHEDULE_PATH);
const configure = read(CONFIGURE_PATH);
const tokenReader = read(TOKEN_READER_PATH);
const readme = read(README_PATH);
const functionSource = read(FUNCTION_PATH);
const FN_STORE_NAME = constOf(functionSource, 'COOKIE_STORE_NAME');
const FN_STORE_KEY = constOf(functionSource, 'COOKIE_STORE_KEY');
let pkg = {};
try { pkg = JSON.parse(read(PACKAGE_PATH)); } catch (_) {}

let api = null;
if (source) {
    try {
        delete require.cache[require.resolve(SOURCE_PATH)];
        api = require(SOURCE_PATH);
    } catch (error) {
        ok('source អាច require បានដោយគ្មាន runtime side effect', false, error && error.code);
    }
}

function androidForwardFixture(source, { disconnected = false, forwardError = false, malformed = false, probeFailure = false } = {}) {
    const events = [], urls = [], sockets = [];
    let nextPort = 33000, tick = 0, nextTimer = 0;
    const timers = new Map();
    const captureMs = 12345;
    const timer = (callback, ms) => {
        const id = ++nextTimer;
        timers.set(id, { callback, ms });
        if (ms === 500) queueMicrotask(() => {
            if (timers.delete(id)) callback();
        });
        return id;
    };
    const clear = (id) => timers.delete(id);
    class Socket {
        static OPEN = 1;
        readyState = Socket.OPEN;
        constructor(url) { sockets.push(url); }
        addEventListener(event, listener) {
            if (event === 'open') queueMicrotask(listener);
            if (event === 'message') this.receive = listener;
        }
        send(payload) {
            queueMicrotask(() => this.receive({ data: JSON.stringify({ id: JSON.parse(payload).id, result: {} }) }));
        }
        close() {}
    }
    const context = {
        module: { exports: {} },
        require(name) {
            assert.equal(name, 'child_process');
            return { spawn(file, args) {
                assert.equal(file, 'adb');
                events.push(args);
                const child = new EventEmitter();
                child.stdout = new EventEmitter();
                child.stderr = new EventEmitter();
                queueMicrotask(() => {
                    let output = '', status = 0;
                    const call = args.slice(args[0] === '-s' ? 2 : 0);
                    if (call[0] === 'get-state') { output = 'device'; status = disconnected ? 1 : 0; }
                    if (call[0] === 'get-serialno') output = 'mock-android';
                    if (call[0] === 'forward' && call[1] !== '--remove') {
                        status = forwardError ? 1 : 0;
                        if (call.includes('tcp:0')) output = malformed ? 'invalid' : String(++nextPort);
                    }
                    child.stdout.emit('data', output);
                    child.emit('close', status);
                });
                return child;
            }};
        },
        fetch: async (url) => {
            urls.push(url);
            if (probeFailure) throw new Error('mock CDP not ready');
            const target = { id: 'mock-tab', type: 'page', webSocketDebuggerUrl: 'ws://elsewhere.invalid:9999/devtools' };
            return { ok: true, json: async () => url.endsWith('/json') ? [target] : target };
        },
        process: { env: {} },
        Date: { now() { tick += 500; return tick; } },
        setTimeout: timer, clearTimeout: clear, setInterval: timer, clearInterval: clear,
        AbortController, URL, WebSocket: Socket,
        console: { log() {} }
    };
    vm.runInNewContext(source, context);
    const capture = () => context.module.exports.captureAndroidCookie({ portalUrl: 'https://example.invalid/', timeoutMs: captureMs });
    const ready = () => Array.from(timers.values()).filter(({ ms }) => ms === captureMs).length;
    const expire = () => {
        for (const [id, { ms, callback }] of timers) {
            if (ms === captureMs) {
                timers.delete(id);
                callback();
            }
        }
    };
    return { events, urls, sockets, capture, ready, expire };
}

const androidForwards = (events, remove) => events
    .map(args => args.slice(args[0] === '-s' ? 2 : 0))
    .filter(args => args[0] === 'forward' && (args[1] === '--remove') === remove);

async function checkAndroidForwardOwnership(source) {
    const test = async (label, check) => {
        try {
            let finished = false, failure;
            Promise.resolve().then(check).then(() => { finished = true; }, (error) => {
                finished = true;
                failure = error;
            });
            for (let i = 0; i < 2048 && !finished; ++i) await Promise.resolve();
            assert.equal(finished, true, 'fixture មិនបញ្ចប់');
            if (failure) throw failure;
            ok(label, true);
        } catch (error) {
            ok(label, false, error.message);
        }
    };
    await test('ADB មិនភ្ជាប់៖ មិនលុប forward', async () => {
        const run = androidForwardFixture(source, { disconnected: true });
        await assert.rejects(run.capture(), { code: 'ANDROID_ADB_NOT_CONNECTED' });
        assert.deepEqual(androidForwards(run.events, true), []);
    });

    await test('ADB បង្កើត forward មិនបាន៖ មិនលុប forward', async () => {
        const run = androidForwardFixture(source, { forwardError: true });
        await assert.rejects(run.capture(), { code: 'ANDROID_CDP_UNAVAILABLE' });
        assert.deepEqual(androidForwards(run.events, true), []);
        assert.deepEqual(run.urls, []);
    });

    await test('លេខ port មិនត្រឹមត្រូវ៖ មិនស្មានលេខដើម្បីលុប', async () => {
        const run = androidForwardFixture(source, { malformed: true });
        let finished = false;
        const pending = run.capture();
        pending.then(() => { finished = true; }, () => { finished = true; });
        for (let i = 0; i < 128 && !finished && !run.ready(); ++i) await Promise.resolve();
        if (run.ready()) run.expire();
        await assert.rejects(pending, { code: 'ANDROID_CDP_UNAVAILABLE' });
        assert.deepEqual(androidForwards(run.events, true), []);
        assert.deepEqual(run.urls, []);
    });

    await test('capture ពីរដំណើរការត្រួតគ្នា៖ ប្រើ និងលុបតែ port ផ្ទាល់ខ្លួន', async () => {
        const run = androidForwardFixture(source);
        const running = Promise.allSettled([run.capture(), run.capture()]);
        for (let i = 0; i < 128 && run.ready() < 2; ++i) await Promise.resolve();
        // ផ្ទៀងថា capture ទាំងពីរបានភ្ជាប់ CDP មុនពេលបញ្ជាឲ្យផុតកំណត់។
        assert.equal(run.ready(), 2);
        assert.equal(run.sockets.length, 2);
        run.expire();
        for (const result of await running) assert.equal(result.reason?.code, 'CAPTURE_TIMEOUT');
        assert.deepEqual(androidForwards(run.events, false).map(args => args.find(arg => arg.startsWith('tcp:'))), ['tcp:0', 'tcp:0']);
        assert.deepEqual(androidForwards(run.events, true).map(args => args[2]).sort(), ['tcp:33001', 'tcp:33002']);
        for (const port of [33001, 33002]) for (const endpoint of ['/json/version', '/json']) {
            assert.ok(run.urls.includes('http://127.0.0.1:' + port + endpoint));
        }
        assert.deepEqual(run.sockets.sort(), ['ws://127.0.0.1:33001/devtools', 'ws://127.0.0.1:33002/devtools']);
        assert.ok(run.events.filter(args => args.includes('forward')).every(args => args[0] === '-s' && args[1] === 'mock-android'));
    });

    await test('CDP មិនឆ្លើយ៖ នៅតែលុប forward ដែលខ្លួនបានបង្កើត', async () => {
        const run = androidForwardFixture(source, { probeFailure: true });
        await assert.rejects(run.capture(), { code: 'ANDROID_CDP_UNAVAILABLE' });
        assert.deepEqual(androidForwards(run.events, true).map(args => args[2]), ['tcp:33001']);
    });
}

async function run() {
    console.log('=== ១. ជាន់អប្បបរមា និងរចនាសម្ព័ន្ធ ===');
    ok('ឃើញ sync-zto-cookie.js', source.length > 14000, source.length);
    ok('ឃើញ package.json', Object.keys(pkg).length > 0);
    ok('ឃើញ setup.cmd ជា ASCII + CRLF សម្រាប់ cmd.exe',
        setup.length > 700 && isWindowsCmdSafe(setup), setup.length);
    ok('ឃើញ sync-zto-cookie.cmd ជា ASCII + CRLF សម្រាប់ cmd.exe',
        runner.length > 500 && isWindowsCmdSafe(runner), runner.length);
    ok('ឃើញ schedule-zto-cookie.cmd ជា ASCII + CRLF សម្រាប់ cmd.exe',
        schedule.length > 400 && isWindowsCmdSafe(schedule), schedule.length);
    ok('ឃើញ configure.ps1', configure.length > 1300, configure.length);
    ok('ឃើញ read-token.ps1', tokenReader.length > 600, tokenReader.length);
    ok('ឃើញ README-KH.md', readme.length > 3000, readme.length);
    ok('export pure helpers សម្រាប់វាស់ឥរិយាបថ',
        api && typeof api.validateCookieHeader === 'function'
        && typeof api.syncNetlifyCookie === 'function'
        && typeof api.timedFetch === 'function');

    console.log('\n=== ២. ចាប់ request ពិត — មិនត្រឡប់ទៅ extension ===');
    ok('target ត្រូវជា HTTPS API host',
        api && api.isTargetApiUrl('https://aargus-api.ztoglobal.com/scan/get/order/detail'));
    ok('បដិសេធ HTTP', api && !api.isTargetApiUrl('http://aargus-api.ztoglobal.com/scan/get/order/detail'));
    ok('បដិសេធ host បន្លំ', api && !api.isTargetApiUrl('https://aargus-api.ztoglobal.com.evil.test/scan/get/order/detail'));
    // ⛔ Cookie ជារបស់ **domain** មិនមែន path ➜ សំណើណាមួយទៅ host នេះក៏ផ្ទុក
    // `BOS-MAN-SESSION` ដដែល។ ភស្តុតាងថា ZTO ទទួលយក session ឋិតនៅក្នុង
    // **ចម្លើយ** (`zto-cookie-capture-test.js`) មិនមែននៅក្នុង path ទេ —
    // ការចាក់សោ path បង្ខំអ្នកប្រើឲ្យស្កេនកញ្ចប់មួយរាល់ដង (អ្នកប្រើរាយការណ៍
    // 2026-09-09 ៖ helper 2.30.9 ចាប់បានភ្លាមក្រោយ Login · 2.31.2 មិនចាប់)។
    ok('path ណាមួយលើ API host ក៏ជាគោលដៅ (cookie ជារបស់ domain)',
        api && api.isTargetApiUrl('https://aargus-api.ztoglobal.com/other')
        && api.isTargetApiUrl('https://aargus-api.ztoglobal.com/scan/get/order/detail'));
    // ⛔ ឥឡូវ host ជាច្រកទ្វារ URL **តែមួយ** (path លែងរួមចំណែក) ➜ ការធូរ
    // របស់វាទៅជា `endsWith()` ត្រូវធ្វើឲ្យអ្នកយាមក្រហម មិនមែនរស់រាន។
    ok('⛔ host ដែលបញ្ចប់ដូច API host តែមិនស្មើ ត្រូវបដិសេធ',
        api && !api.isTargetApiUrl('https://evil-aargus-api.ztoglobal.com/scan/get/order/detail')
        && !api.isTargetApiUrl('https://xaargus-api.ztoglobal.com/other'));
    ok('⛔ ទិសផ្ទុយ ៖ port ឬ credential ក្នុង URL នៅតែត្រូវបដិសេធ',
        api && !api.isTargetApiUrl('https://aargus-api.ztoglobal.com:8443/other')
        && !api.isTargetApiUrl('https://user:pass@aargus-api.ztoglobal.com/other'));
    ok('បដិសេធ host ផ្សេងទាំងស្រុង',
        api && !api.isTargetApiUrl('https://argus.ztoglobal.com/scan/get/order/detail'));
    ok('ប្រើ request.allHeaders() ពិត', /await request\.allHeaders\(\)/.test(source));
    ok('មិនប្រើ chrome.cookies/context.cookies/document.cookie',
        !/chrome\.cookies|context\.cookies|document\.cookie/.test(source));

    console.log('\n=== ៣. Cookie validation និង header injection ===');
    if (api) {
        ok('ទម្រង់ធម្មតាត្រូវ normalize', api.validateCookieHeader('  ' + COOKIE + '  ') === COOKIE);
        api.validateCookieHeader(COOKIE + '; malformed flag');
        ok('កត់ឈ្មោះ cookie ដែលបានរំលងដោយមិនបង្ហាញតម្លៃ',
            api.droppedCookieNames().length === 1
            && api.droppedCookieNames()[0] === '(malformed name)');
        api.validateCookieHeader(COOKIE);
        ok('សម្អាតបញ្ជី cookie ដែលបានរំលង ពេល capture ថ្មីស្អាត',
            api.droppedCookieNames().length === 0, api.droppedCookieNames());
        for (const [label, value, code] of [
            ['CR/LF', 'SESSION=abc\r\nX-Evil=yes', 'COOKIE_CONTROL_CHAR'],
            ['CR/LF នៅគែម', '\r\nSESSION=abc', 'COOKIE_CONTROL_CHAR'],
            ['NUL', 'SESSION=abc\0evil', 'COOKIE_CONTROL_CHAR'],
            // ⛔ តាំងពី 2026-09-02 គូខូចត្រូវ **រំលង** ជំនួសការបោះ ដូច្នេះ jar
            // ដែលគ្មាន session ត្រឹមត្រូវសល់ ធ្លាក់ចូល COOKIE_SESSION_MISSING។
            // អ្វីដែលការអះអាងនេះការពារនៅដដែល ៖ **គ្មាន jar ណាមួយឡើងដល់ upload**។
            ['គ្មាន =', 'this-is-not-a-pair', 'COOKIE_SESSION_MISSING'],
            ['ឈ្មោះខូច', 'bad name=value', 'COOKIE_SESSION_MISSING'],
            ['session តម្លៃមានចន្លោះ', 'BOS-MAN-SESSION=has space', 'COOKIE_SESSION_MISSING'],
            ['គ្មាន session credential', 'sidebarStatus=0', 'COOKIE_SESSION_MISSING']
        ]) {
            let got = '';
            try { api.validateCookieHeader(value); } catch (error) { got = error.code; }
            ok(label + ' ➜ បដិសេធដោយមាន code', got === code, got);
            ok(label + ' ➜ ⛔ មិនត្រឡប់តម្លៃណាមួយសោះ', got !== '', got);
        }
        const many = Array.from({ length: 65 }, (_, i) => 'k' + i + '=v').join('; ');
        let manyCode = '';
        try { api.validateCookieHeader(many); } catch (error) { manyCode = error.code; }
        ok('គូច្រើនលើស ៦៤ គ្មាន session ➜ បដិសេធ',
            manyCode === 'COOKIE_SESSION_MISSING', manyCode);
    } else {
        for (let i = 0; i < 9; i++) ok('Cookie validation #' + (i + 1), false);
    }

    console.log('\n=== ៤. Windows DPAPI និង dependency ===');
    ok('dependency pin តែ Playwright ជាកំណែជាក់លាក់ (គ្មាន Netlify CLI · គ្មានជួរ ^/~)',
        pkg.private === true && pkg.dependencies
        && /^\d+\.\d+\.\d+$/.test(String(pkg.dependencies['playwright-core'] || ''))
        && !pkg.dependencies['netlify-cli']
        && Object.keys(pkg.dependencies).length === 1);
    ok('setup ដំឡើង dependency ដែល pin ក្នុង package.json',
        /call npm install --ignore-scripts --no-audit --no-fund/.test(setup));
    ok('setup ទទួល token ដោយ prompt លាក់អក្សរ',
        /Read-Host[^\r\n]+-AsSecureString/.test(configure));
    ok('setup អ៊ិនគ្រីបតាម DPAPI CurrentUser (គ្មាន custom key)',
        /ConvertFrom-SecureString\s+-SecureString/.test(configure)
        && !/ConvertFrom-SecureString[^\r\n]+-(Key|SecureKey)/.test(configure));
    ok('token reader ដោះសោ និងសម្អាត BSTR',
        /ConvertTo-SecureString/.test(tokenReader)
        && /SecureStringToBSTR/.test(tokenReader)
        && /ZeroFreeBSTR/.test(tokenReader));
    ok('token មិនដាក់ក្នុង command line ឬ environment',
        /-File', scriptPath, '-TokenPath', tokenPath/.test(source)
        && !/process\.env\.[A-Z_]*TOKEN\s*=|NETLIFY_AUTH_TOKEN/.test(source));
    ok('PowerShell child មិនឆ្លង shell និងមិន inherit output',
        /shell:\s*false/.test(source)
        && /stdio:\s*\['ignore', 'pipe', 'ignore'\]/.test(source));
    if (api && typeof api.readTokenViaPowerShell === 'function') {
        // វាស់ពិដានលំនាំដើមពីការហៅ timer ពិត ដោយមិនរង់ចាំ ៣០ វិនាទី។
        const exported = { exports: {} }; let defaultDelay = 0; let cleared = 0;
        vm.runInNewContext(source, { module: exported, exports: exported.exports, require,
            __dirname: TOOL_DIR, process, Buffer, URL,
            setTimeout(_callback, ms) { defaultDelay = ms; return 1; },
            clearTimeout() { cleared++; }
        }, { filename: SOURCE_PATH });
        const normalChild = new EventEmitter(); normalChild.stdout = new EventEmitter();
        normalChild.kill = () => {};
        const normalRead = exported.exports.readTokenViaPowerShell({
            tokenPath: TOKEN_READER_PATH, scriptPath: TOKEN_READER_PATH, spawnImpl: () => normalChild
        });
        normalChild.stdout.emit('data', Buffer.from(TOKEN)); normalChild.emit('close', 0);
        const normalToken = await normalRead;
        ok('DPAPI លំនាំដើម៖ ពិដានមិនលើស ៣០ វិនាទី និង success សម្អាត timer',
            defaultDelay > 0 && defaultDelay <= 30000 && cleared === 1 && normalToken === TOKEN, defaultDelay);
        for (const mode of ['success', 'hang', 'oversize']) {
            const child = new EventEmitter();
            child.stdout = new EventEmitter();
            let killed = 0; let spawnCall;
            child.kill = () => { killed++; };
            const pending = api.readTokenViaPowerShell({
                tokenPath: TOKEN_READER_PATH, scriptPath: TOKEN_READER_PATH, tokenReadTimeoutMs: 20,
                spawnImpl(command, args, options) {
                    spawnCall = { command, args, options };
                    return child;
                }
            }).then((value) => ({ value }), (error) => ({ code: error.code }));
            child.stdout.emit('data', mode === 'oversize' ? Buffer.alloc(4097, 65) : Buffer.from(TOKEN));
            if (mode === 'success') child.emit('close', 0);
            let watchdog;
            const result = await Promise.race([pending, new Promise((resolve) => {
                watchdog = setTimeout(() => resolve({ code: 'CHECKER_WATCHDOG' }), 500);
            })]);
            clearTimeout(watchdog);
            // បិទ fixture ទោះ source ខូច ដើម្បី checker មិនទុក Promise ព្យួរ។
            child.emit('close', 0);
            child.stdout.emit('data', Buffer.from('late-secret-must-not-replace-result'));
            const final = await pending;
            ok('DPAPI ' + mode + '៖ លទ្ធផលមានកំណត់ និង response យឺតមិនប្តូរវា',
                mode === 'success' ? result.value === TOKEN && final.value === TOKEN && killed === 0
                    : mode === 'hang' ? result.code === 'NETLIFY_TOKEN_READ_TIMEOUT' && final.code === result.code && killed === 1
                        : result.code === 'NETLIFY_TOKEN_INVALID' && final.code === result.code && killed === 1,
                result.code || 'success');
            ok('DPAPI ' + mode + '៖ secret មិនឆ្លង command arguments ឬ stdout parent',
                spawnCall && !JSON.stringify(spawnCall.args).includes(TOKEN)
                && spawnCall.options.shell === false && spawnCall.options.stdio.join(',') === 'ignore,pipe,ignore');
        }
    } else {
        ok('DPAPI ត្រូវមាន helper ដែលអាចវាស់ឥរិយាបថបាន', false);
    }
    ok('setup ផ្ទៀងផ្ទាត់ credential មុនអះអាងជោគជ័យ',
        /--verify-setup/.test(setup) && /await verifyNetlifySetup\(\)/.test(source));
    ok('runner ទាមទារ config + encrypted token ក្រៅ repo',
        /%LOCALAPPDATA%\\Zoe-System\\ZTO-Cookie-Sync\\config\.json/.test(runner)
        && /netlify-token\.dpapi/.test(runner));
    ok('profile និង credential នៅ LOCALAPPDATA មិនមែនក្នុង repo',
        /process\.env\.LOCALAPPDATA/.test(source)
        && /ZTO-Cookie-Sync/.test(source)
        && /LOCALAPPDATA/.test(configure));
    ok('support Edge មុន Chrome និងអាច override',
        /\['msedge', 'chrome'\]/.test(source) && /ZTO_SYNC_BROWSER/.test(source));
    // ⛔ កំហុស៖ ជំនាន់មុនអៈអាងលើ **ឆ្លាក់ពាក្យណាមួយ** (`មិនត្រូវបានបង្ហាញ`) ➔ ការរៀបចំឯកសារឡើងវិញ
    // នៃជុំ 2026-09-02 (ពាក្យដដែលប្ដូរទៅ «មិនបង្ហាញដាច់ខាត») ធ្វើឲ្យ checker ធ្លាក់
    // ខណៈវិធានសុវត្ថិភាពពិត **មិនប្រែសោះ** ➔ **ការធ្លាក់ក្លែងក្លាយ** (សំណួរទី ១១)។
    // ច្បាប់ត្រឹមត្រូវ ៖ អៈអាងលើ **ការពិត** (ហេតុអ្វី secret មិនលេច)
    // ដោយយកឡើងមកពីការអានឯកសារពិត — មិនមែនលើប្រយោគតែមួយទេ។
    const readmeSecretRule = /(?:\u200b|[^\n])*(?:មិនបង្ហាញ|មិនត្រូវបានបង្ហាញ|មិនបោះពុម្ព)/;
    const readmeMentionsPatSecrecy = readme
        .split('\n')
        .some((line) => /PAT|Personal Access Token|ZTO_PROXY_KEY/.test(line) && readmeSecretRule.test(line));
    ok('README ពន្យល់ DPAPI/PAT និងការមិនបង្ហាញ secret',
        /DPAPI/.test(readme) && /Personal Access Token/.test(readme) && readmeMentionsPatSecrecy,
        { dpapi: /DPAPI/.test(readme), pat: /Personal Access Token/.test(readme), secrecy: readmeMentionsPatSecrecy });

    console.log('\n=== ៥. Netlify API និង secret boundary ===');
    ok('ប្រើ Netlify API origin ថេរ HTTPS',
        /const NETLIFY_API_ORIGIN = 'https:\/\/api\.netlify\.com'/.test(source));
    ok('site lookup ទាញ account_id មិនទាមទារឲ្យអ្នកបញ្ចូល',
        /site\.account_id/.test(source) && !/NETLIFY_ACCOUNT_ID/.test(source));
    ok('សរសេរ Cookie ចូល Netlify Blobs (ផ្លូវ /api/v1/blobs)',
        /'\/api\/v1\/blobs\/'/.test(source) && !!constOf(source, 'BLOB_STORE_NAME'));
    // ⛔ **ស្នាមភ្ជាប់ (សំណួរទី ៧)** ៖ helper សរសេរតាម Netlify API ចំណែក
    // Function អានតាម edge របស់ `@netlify/blobs`។ SDK v11 ដាក់បច្ច័យ
    // `site:` ចូលឈ្មោះ store ខាងក្នុង (`getStore('x')` ➜ `site:x`) ដូច្នេះ
    // ការសរសេរទៅឈ្មោះ **ឥតបច្ច័យ** ធ្លាក់ចូល legacy namespace ➜ ការសរសេរ
    // ជោគជ័យ តែ Function អានមិនឃើញជារៀងរហូត (វាស់បាន 2026-09-02)។
    ok('ជាន់អប្បបរមា ៖ អាន Function ដែលអាន store បាន',
        functionSource.length > 8000 && !!FN_STORE_NAME && !!FN_STORE_KEY,
        functionSource.length + '/' + FN_STORE_NAME + '/' + FN_STORE_KEY);
    ok('helper និង Function ចែកឈ្មោះ store និងកូនសោដដែល',
        constOf(source, 'BLOB_STORE_NAME') === FN_STORE_NAME
        && constOf(source, 'BLOB_KEY') === FN_STORE_KEY,
        constOf(source, 'BLOB_STORE_NAME') + '/' + constOf(source, 'BLOB_KEY'));
    ok('⛔ ផ្លូវ API ប្រើឈ្មោះខាងក្នុង site:<store> ដូច SDK',
        /BLOB_STORE_PATH = SITE_STORE_PREFIX \+ BLOB_STORE_NAME/.test(source)
        && /const SITE_STORE_PREFIX = 'site:'/.test(source)
        && /\+ BLOB_STORE_PATH \+/.test(source),
        constOf(source, 'SITE_STORE_PREFIX'));
    ok('ស្នើ signed URL ដោយ accept header ផ្លូវការ',
        /application\/json;type=signed-url/.test(source));
    ok('⛔ លែងសរសេរ env និងលែង trigger deploy ទៀត (គ្មានការរង់ចាំ)',
        !/\/builds/.test(source) && !/env\/ZTO_COOKIE|NETLIFY_ENV_KEY/.test(source));
    ok('⛔ signed URL ត្រូវជា HTTPS មុនផ្ញើ Cookie',
        /signed\.protocol !== 'https:'/.test(source));
    ok('redirect ត្រូវបដិសេធ ដើម្បីកុំឲ្យ Authorization ហូរទៅ host ផ្សេង',
        /redirect:\s*'error'/.test(source));
    ok('timeout settle ដោយ timer ពិត បន្ថែមលើ AbortController',
        /new Promise\(\(resolve, reject\)/.test(source)
        && /new AbortController\(\)/.test(source)
        && /finish\(codedError\('NETLIFY_TIMEOUT'[^)]*\)\)/.test(source));
    ok('response ដែលអាចមាន secret ត្រូវ discard មិន print body',
        /await discardResponse\(response\)/.test(source)
        && !responseValuesReachConsole(source));
    ok('គ្មាន server-side token/update endpoint ឬ Netlify CLI login',
        !/ZTO_COOKIE_UPDATE_KEY|NETLIFY_AUTH_TOKEN|netlify-cli|\['login'\]|\['link'\]/.test(source + setup + configure));
    ok('Cookie មិនសរសេរចូល file/env',
        !/writeFile[^\r\n]*(cookie|cleanCookie)|process\.env\s*\[[^\]]+\]\s*=\s*(cookie|cleanCookie)|process\.env\.[A-Z_]+\s*=\s*(cookie|cleanCookie)/i.test(source));
    ok('សារ failure ជ្រើសតែ error code មិនភ្ជាប់ message/body',
        /safeFailureMessage\(error && error\.code\)/.test(source)
        && !/safeFailureMessage\([^)]*\.message/.test(source));

    console.log('\n=== ៦. Request Header behavior ===');
    if (api) {
        const exact = await api.cookieHeaderFromRequest({
            url: () => 'https://aargus-api.ztoglobal.com/scan/get/order/detail',
            allHeaders: async () => ({ Accept: 'application/json', Cookie: COOKIE })
        });
        ok('exact request ➜ យក Cookie header ដដែល', exact === COOKIE);
        let called = 0;
        const other = await api.cookieHeaderFromRequest({
            url: () => 'https://evil.test/scan/get/order/detail',
            allHeaders: async () => { called++; return { cookie: COOKIE }; }
        });
        ok('request ផ្សេង ➜ ទទេ និងមិនអាន header', other === '' && called === 0, called);

        const context = new EventEmitter();
        const waiting = api.waitForOrderCookie(context, 200);
        emitOrderResponse(context, 'sidebarStatus=0');
        setTimeout(() => emitOrderResponse(context, COOKIE), 5);
        ok('request មុន Login គ្មាន session ➜ រង់ចាំ request ត្រឹមត្រូវបន្ទាប់',
            await waiting === COOKIE);
    } else {
        ok('exact request ➜ Cookie', false);
        ok('request ផ្សេង ➜ ទទេ', false);
        ok('request គ្មាន session ➜ រង់ចាំ', false);
    }

    console.log('\n=== ៦ខ. ការផ្ទៀងផ្ទាត់ចុងក្រោយ និងរបៀបសុខភាព ===');
    ok('statePaths មានផ្លូវ proxy key ក្រៅ repo',
        api && /Zoe-System/.test(api.statePaths().proxyKey)
        && /\.dpapi$/.test(api.statePaths().proxyKey),
        api && api.statePaths().proxyKey);
    // ⛔ កុំបញ្ឈប់ checker ពេលរក function មិនឃើញ — រាយវាជាការធ្លាក់ដែលមានឈ្មោះ
    // រួច stub ជំនួស (ច្បាប់ផ្នែក ៣ របស់ `checker-coverage.js`)។
    const hasVerifyApi = !!(api
        && typeof api.validateSiteUrl === 'function'
        && typeof api.cookieFingerprint === 'function'
        && typeof api.verifyCookieLive === 'function'
        && typeof api.checkCookieHealth === 'function');
    ok('export ផ្លូវផ្ទៀងផ្ទាត់ និងសុខភាព', hasVerifyApi);
    ok('validateSiteUrl ទទួល HTTPS origin',
        hasVerifyApi && api.validateSiteUrl('https://zoew.netlify.app/') === SITE_URL);
    ok('⛔ validateSiteUrl បដិសេធ HTTP',
        hasVerifyApi && (() => { try { api.validateSiteUrl('http://zoew.netlify.app'); return false; } catch (e) { return e.code === 'SITE_URL_INVALID'; } })());
    ok('validateSiteUrl ទទេ ➜ ទទេ (ស្រេចចិត្ត)', hasVerifyApi && api.validateSiteUrl('') === '');
    ok('cookieFingerprint ជា ៨ តួ hex និងមិនមែន Cookie',
        hasVerifyApi && /^[0-9a-f]{8}$/.test(api.cookieFingerprint(COOKIE))
        && api.cookieFingerprint(COOKIE).indexOf('s3cr3t') === -1,
        hasVerifyApi && api.cookieFingerprint(COOKIE));

    if (hasVerifyApi) {
        const diagCalls = [];
        const diagResponder = (body) => async (url, options) => {
            diagCalls.push({ url, options });
            return fakeResponse(200, body);
        };
        const goodFingerprint = api.cookieFingerprint(COOKIE);

        const verified = await api.verifyCookieLive(COOKIE, {
            siteUrl: SITE_URL,
            proxyKey: PROXY_KEY,
            timeoutMs: 100,
            gapMs: 1,
            deadlineMs: 5000,
            sleepImpl: async () => {},
            fetchImpl: diagResponder({ cookie: { source: 'blob', fingerprint: goodFingerprint } })
        });
        ok('ការផ្ទៀងផ្ទាត់ ➜ ត្រូវគ្នាភ្លាម',
            verified.status === 'match' && verified.attempts === 1 && verified.source === 'blob',
            JSON.stringify(verified));
        ok('diag ហៅ path ត្រឹមត្រូវជាមួយ header សោ',
            diagCalls[0]
            && diagCalls[0].url.indexOf(SITE_URL + '/.netlify/functions/zto-order-detail?diag=1') === 0
            && diagCalls[0].options.headers['X-Zoe-Proxy-Key'] === PROXY_KEY
            && diagCalls[0].options.method === 'GET',
            diagCalls[0] && diagCalls[0].url);
        // ⛔ ការផ្ទៀងផ្ទាត់ត្រូវរំលង cache ៦០ វិ. របស់ Function បើមិនដូច្នេះ
        // អ្នកប្រើរង់ចាំរហូតដល់ ៧៥ វិនាទីក្រោយយក Cookie ថ្មីរាល់ដង (វាស់រួច)។
        ok('⛔ diag ផ្ទុក `fresh=1` ➜ អាន blob ពិត មិនរង់ចាំ cache ផុតកំណត់',
            /[?&]fresh=1(?:&|$)/.test(diagCalls[0] ? diagCalls[0].url : ''),
            diagCalls[0] && diagCalls[0].url);
        ok('⛔ ទិសផ្ទុយ ៖ `fresh=1` ភ្ជាប់ជាមួយ `diag=1` ជានិច្ច (មិនមែនផ្លូវ lookup)',
            !diagCalls.some((c) => /fresh=1/.test(c.url) && !/[?&]diag=1(?:&|$)/.test(c.url)),
            diagCalls.map((c) => c.url));
        ok('⛔ សោមិនចូល URL សោះ', diagCalls.every((call) => call.url.indexOf(PROXY_KEY) === -1));

        let polls = 0;
        const slowVerified = await api.verifyCookieLive(COOKIE, {
            siteUrl: SITE_URL,
            proxyKey: PROXY_KEY,
            timeoutMs: 100,
            gapMs: 1,
            deadlineMs: 5000,
            sleepImpl: async () => {},
            fetchImpl: async () => {
                polls++;
                return fakeResponse(200, {
                    cookie: {
                        source: 'blob',
                        fingerprint: polls >= 3 ? goodFingerprint : 'deadbeef'
                    }
                });
            }
        });
        ok('Cookie ចាស់នៅក្នុង cache ➜ ព្យាយាមវិញរហូតត្រូវគ្នា',
            slowVerified.status === 'match' && slowVerified.attempts === 3,
            JSON.stringify(slowVerified));

        const stale = await api.verifyCookieLive(COOKIE, {
            siteUrl: SITE_URL,
            proxyKey: PROXY_KEY,
            timeoutMs: 100,
            gapMs: 1,
            deadlineMs: 30,
            sleepImpl: async () => {},
            fetchImpl: diagResponder({ cookie: { source: 'env', fingerprint: 'deadbeef' } })
        });
        ok('មិនត្រូវគ្នារហូតដល់ផុតកំណត់ ➜ mismatch (មិនបោះ)',
            stale.status === 'mismatch' && stale.attempts >= 1, JSON.stringify(stale));

        const unreachable = await api.verifyCookieLive(COOKIE, {
            siteUrl: SITE_URL,
            proxyKey: PROXY_KEY,
            timeoutMs: 10,
            gapMs: 1,
            deadlineMs: 30,
            sleepImpl: async () => {},
            fetchImpl: async () => { throw new Error('boom'); }
        });
        ok('Function មិនឆ្លើយ ➜ unreachable (មិនបោះ មិនអះអាងជោគជ័យ)',
            unreachable.status === 'unreachable', JSON.stringify(unreachable));

        let threw = false;
        let badCookie = null;
        try {
            badCookie = await api.verifyCookieLive('not-a-cookie', {
                siteUrl: SITE_URL,
                proxyKey: PROXY_KEY,
                timeoutMs: 10,
                gapMs: 1,
                deadlineMs: 10,
                sleepImpl: async () => {},
                fetchImpl: async () => { throw new Error('must not run'); }
            });
        } catch (_) {
            threw = true;
        }
        ok('⛔ ការផ្ទៀងផ្ទាត់មិនប្រែការសរសេរជោគជ័យទៅជាការធ្លាក់',
            !threw && badCookie && badCookie.status === 'unverifiable',
            threw ? 'threw' : JSON.stringify(badCookie));

        const unconfigured = await api.verifyCookieLive(COOKIE, {
            siteUrl: '',
            proxyKey: '',
            fetchImpl: async () => { throw new Error('must not run'); }
        });
        ok('⛔ មិនទាន់កំណត់ ➜ unconfigured ដោយមិនហៅបណ្តាញ',
            unconfigured.status === 'unconfigured', JSON.stringify(unconfigured));

        const healthy = await api.checkCookieHealth({
            siteUrl: SITE_URL,
            proxyKey: PROXY_KEY,
            timeoutMs: 100,
            fetchImpl: diagResponder({
                cookie: { source: 'blob', fingerprint: goodFingerprint, ageMs: 10, renewals: 2,
                    authRejectedAgeMs: null, authAcceptedAgeMs: 1000 }
            })
        });
        ok('សុខភាព ៖ ZTO បានទទួលយក ➜ healthy',
            healthy.status === 'ok' && healthy.healthy === true && healthy.renewals === 2,
            JSON.stringify(healthy));

        const rejected = await api.checkCookieHealth({
            siteUrl: SITE_URL,
            proxyKey: PROXY_KEY,
            timeoutMs: 100,
            fetchImpl: diagResponder({
                cookie: { source: 'blob', fingerprint: goodFingerprint, authRejectedAgeMs: 5000 }
            })
        });
        ok('សុខភាព ៖ ZTO ទើបបដិសេធ ➜ មិន healthy (ត្រូវយក Cookie ថ្មី)',
            rejected.status === 'ok' && rejected.healthy === false, JSON.stringify(rejected));

        const noAuth = await api.checkCookieHealth({
            siteUrl: SITE_URL,
            proxyKey: PROXY_KEY,
            timeoutMs: 100,
            fetchImpl: diagResponder({ cookie: { source: 'none', fingerprint: null, authRejectedAgeMs: null } })
        });
        ok('សុខភាព ៖ គ្មាន Cookie សោះ ➜ មិន healthy',
            noAuth.healthy === false, JSON.stringify(noAuth));

        // ⛔ Function បដិសេធសោ (401 ៖ លុប `ZTO_PROXY_KEY` ចាស់ក្រោយផ្លាស់ទៅ `ZTO_PROXY_KEYS`) ➜ ប្រាប់ «proxy key» ត្រង់ៗ
        //    មិនមែន «ភ្ជាប់ Function មិនបាន» (បន្ទោសអ៊ីនធឺណិតខុស) · --auto មិនបើក browser
        const keyRejected = await api.checkCookieHealth({
            siteUrl: SITE_URL,
            proxyKey: PROXY_KEY,
            timeoutMs: 100,
            fetchImpl: async () => fakeResponse(401, { error: 'Invalid proxy key' })
        });
        ok('⛔ សោត្រូវបដិសេធ (401) ➜ `key-rejected` មិនមែន `unreachable` · --auto មិនបើក browser',
            keyRejected.status === 'key-rejected' && api.shouldRefreshInAuto(keyRejected) === false, JSON.stringify(keyRejected));
        const keyText = typeof api.describeHealth === 'function' ? api.describeHealth(keyRejected) : '';
        ok('⛔ សារ ៖ ប្រាប់ឲ្យកំណត់ proxy key ឡើងវិញ (ZTO_PROXY_KEY ឬ ZTO_PROXY_KEYS) · ASCII',
            /proxy key/i.test(keyText) && /ZTO_PROXY_KEYS/.test(keyText) && !/could not reach/i.test(keyText) && /^[\x20-\x7e]*$/.test(keyText), keyText);
    } else {
        for (let i = 0; i < 15; i++) ok('verify/health behavior #' + (i + 1), false);
    }

    ok('របៀប --check និង --auto មានក្នុងកូដ',
        /--check/.test(source) && /--auto/.test(source));
    // ⛔ --auto រត់ដោយគ្មានមនុស្ស ➜ វាមិនត្រូវបើក browser ដោយមិនដឹងស្ថានភាព
    const autoCases = api && typeof api.shouldRefreshInAuto === 'function';
    ok('export ការសម្រេចរបស់ --auto', autoCases);
    ok('--auto ៖ Cookie ស្លាប់ ➜ យកថ្មី',
        autoCases && api.shouldRefreshInAuto({ status: 'ok', healthy: false }) === true);
    ok('--auto ៖ Cookie នៅដំណើរការ ➜ មិនបើក browser',
        autoCases && api.shouldRefreshInAuto({ status: 'ok', healthy: true }) === false);
    ok('⛔ --auto ៖ មិនទាន់កំណត់ ➜ មិនបើក browser រាល់ការចូល Windows',
        autoCases && api.shouldRefreshInAuto({ status: 'unconfigured', healthy: false }) === false);
    ok('⛔ --auto ៖ ភ្ជាប់ Function មិនបាន ➜ មិនបើក browser (ការសរសេរក៏ធ្លាក់ដែរ)',
        autoCases && api.shouldRefreshInAuto({ status: 'unreachable', healthy: false }) === false);
    ok('schedule-zto-cookie.cmd ប្រើ schtasks ជាមួយ --auto និងមានផ្លូវលុប',
        /schtasks/i.test(schedule) && /--auto/.test(schedule) && /\/Delete/i.test(schedule),
        schedule.length);
    ok('sync-zto-cookie.cmd បញ្ជូន argument ទៅ node',
        /node sync-zto-cookie\.js %\*/.test(runner), runner.length);
    // ⛔ ជំនាន់ regex ចាប់ **ឈ្មោះ** ➜ វារាយការណ៍ខុសលើសារដែលបង្ហាញ *ឈ្មោះ*
    // env var (ដែលអ្នកប្រើត្រូវការដើម្បីដឹងថាត្រូវកំណត់អ្វី) ហើយ **មិនចាប់**
    // `console.log(x)` ដែល x ជា alias នៃសោ។ AST សួរសំណួរពិត ៖ តើ **តម្លៃ**
    // អាចឡើងដល់ output ទេ? ខ្សែអក្សរដែលមានឈ្មោះ env var មិនមែនតម្លៃទេ។
    // ⛔ **សំណើអ្នកប្រើ (2026-09-02)** ៖ *«សូមអោយបង្ហាញ cookie ដែលយកបានពី
    // argus ក្នុង cmd ផង»* ➜ `cookieHeader` ត្រូវដកចេញពីបញ្ជីនេះដោយចេតនា។
    // ⛔ **Netlify PAT និង ZTO_PROXY_KEY នៅតែហាមដាច់ខាត** — ពួកវាជាសិទ្ធិលើ
    // គណនី Netlify ចំណែក Cookie ជា session ZTO ដែលអ្នកប្រើកាន់ស្រាប់។
    const SECRET_IDS = ['proxyKey', 'PROXY_KEY', 'token', 'secureProxyKey'];
    let secretPrints = [];
    if (acorn) {
        const tree = acorn.parse(source, { ecmaVersion: 2022, locations: true });
        const consoleCalls = [];
        (function walk(node) {
            if (!node || typeof node !== 'object') return;
            if (Array.isArray(node)) { node.forEach(walk); return; }
            if (node.type === 'CallExpression'
                && node.callee && node.callee.type === 'MemberExpression'
                && node.callee.object && node.callee.object.name === 'console') {
                consoleCalls.push(node);
            }
            for (const key of Object.keys(node)) {
                if (key === 'type' || key === 'loc' || key === 'start' || key === 'end') continue;
                walk(node[key]);
            }
        })(tree);
        consoleCalls.forEach((call) => {
            (function scan(node) {
                if (!node || typeof node !== 'object') return;
                if (Array.isArray(node)) { node.forEach(scan); return; }
                if (node.type === 'Identifier' && SECRET_IDS.indexOf(node.name) !== -1) {
                    secretPrints.push(HELPER + ':' + node.loc.start.line + ' ' + node.name);
                }
                for (const key of Object.keys(node)) {
                    if (key === 'type' || key === 'loc' || key === 'start' || key === 'end') continue;
                    scan(node[key]);
                }
            })(call.arguments);
        });
        ok('ជាន់អប្បបរមា ៖ ឃើញការហៅ console ពិត (កុំឲ្យការស្កេនទទេជាបៃតង)',
            consoleCalls.length >= 15, consoleCalls.length);

        // ⛔ **សំណើអ្នកប្រើ (2026-09-02)** ៖ *«កែ cmd អោយទៅជាអក្សរអង់គ្លេស
        // ព្រោះអក្សរខ្មែរក្នុង cmd ពិបាកអាន»*។ រូបភាពពី Windows ពិតបញ្ជាក់វា ៖
        // `cmd.exe` បំបែក UTF-8 Khmer កណ្តាលពាក្យ។ ច្បាប់ `.cmd` ASCII មាន
        // ស្រាប់ តែ **ខ្សែអក្សរក្នុង Node** រអិលកាត់ ➜ ចាក់សោវាត្រង់នេះ ៖
        // រាល់ខ្សែអក្សរក្នុង helper ត្រូវជា ASCII (comment ខ្មែរនៅដដែល)។
        const nonAsciiStrings = [];
        let stringLiterals = 0;
        (function scanText(node) {
            if (!node || typeof node !== 'object') return;
            if (Array.isArray(node)) { node.forEach(scanText); return; }
            if (node.type === 'Literal' && typeof node.value === 'string') {
                stringLiterals++;
                if (!/^[\x00-\x7f]*$/.test(node.value)) {
                    nonAsciiStrings.push(HELPER + ':' + node.loc.start.line);
                }
            }
            if (node.type === 'TemplateElement' && node.value && typeof node.value.raw === 'string') {
                stringLiterals++;
                if (!/^[\x00-\x7f]*$/.test(node.value.raw)) {
                    nonAsciiStrings.push(HELPER + ':' + node.loc.start.line);
                }
            }
            for (const key of Object.keys(node)) {
                if (key === 'type' || key === 'loc' || key === 'start' || key === 'end') continue;
                scanText(node[key]);
            }
        })(tree);
        ok('ជាន់អប្បបរមា ៖ ឃើញខ្សែអក្សរពិត', stringLiterals >= 80, stringLiterals);
        ok('⛔ គ្រប់ខ្សែអក្សរក្នុង helper ជា ASCII (cmd.exe អានខ្មែរមិនកើត)',
            nonAsciiStrings.length === 0,
            nonAsciiStrings.slice(0, 8).join(', '));
    } else {
        ok('ជាន់អប្បបរមា ៖ ឃើញការហៅ console ពិត (កុំឲ្យការស្កេនទទេជាបៃតង)',
            false, 'គ្មាន acorn');
    }
    ok('⛔ តម្លៃសោ/token មិនត្រូវឡើងដល់ console (AST មិនមែនឈ្មោះ)',
        acorn && secretPrints.length === 0, secretPrints.join(', '));
    ok('Cookie formatter hides the value unless manual display is explicitly admitted',
        !!(api && typeof api.describeCapturedCookie === 'function')
        && !api.describeCapturedCookie(COOKIE).includes(COOKIE)
        && api.describeCapturedCookie(COOKIE, { showCookie: true }).includes(COOKIE));
    const displayCases = [
        ['manual default', [], true, true, { echoed: false, capture: 1 }],
        ['automated default', ['--auto'], false, false, { echoed: false, capture: 1 }],
        ['manual explicit terminal opt-in', ['--show-cookie'], true, true, { echoed: true, capture: 1 }],
        ...['--auto', '--check', '--auto-ready', '--verify-setup'].map(flag =>
            ['reject display with ' + flag, [flag, '--show-cookie'], true, true, { code: 'COOKIE_DISPLAY_MANUAL_ONLY', capture: 0 }]),
        ['reject redirected output', ['--show-cookie'], true, false, { code: 'COOKIE_DISPLAY_INTERACTIVE_ONLY', capture: 0 }],
        ['reject unattended input', ['--show-cookie'], false, true, { code: 'COOKIE_DISPLAY_INTERACTIVE_ONLY', capture: 0 }],
        ['help is read-only without setup', ['--help'], false, false, { help: true, capture: 0 }],
        ['help cannot bypass manual display admission', ['--help', '--show-cookie'], true, true, { code: 'COOKIE_DISPLAY_MANUAL_ONLY', capture: 0 }],
        ['Windows uppercase help stays read-only', ['--HELP'], false, false, { help: true, capture: 0 }],
        ['Windows uppercase help cannot bypass manual display admission', ['--HELP', '--show-cookie'], true, true, { code: 'COOKIE_DISPLAY_MANUAL_ONLY', capture: 0 }],
        ['mixed-case automated display stays denied', ['--AuTo', '--show-cookie'], true, true, { code: 'COOKIE_DISPLAY_MANUAL_ONLY', capture: 0 }],
        ['mixed-case manual terminal opt-in', ['--ShOw-CoOkIe'], true, true, { echoed: true, capture: 1 }]
    ];
    for (const [label, args, stdinTTY, stdoutTTY, expected] of displayCases) {
        const actual = await capturedCookieFlow(args, stdinTTY, stdoutTTY);
        const matched = Object.entries(expected).every(([key, value]) => (key === 'capture' ? actual.calls.capture : actual[key]) === value);
        ok('Cookie stdout policy: ' + label, matched && (expected.capture === 1
            ? actual.calls.upload === 1 && actual.calls.verification === 1 && actual.code === null
            : Object.values(actual.calls).every(value => value === 0)), JSON.stringify(actual));
    }
    ok('Cookie display errors use fixed messages without echoing arguments or credentials',
        !!api && ['COOKIE_DISPLAY_MANUAL_ONLY', 'COOKIE_DISPLAY_INTERACTIVE_ONLY', COOKIE, TOKEN, PROXY_KEY].every(code => {
            const message = api.safeFailureMessage(code);
            return ![COOKIE, TOKEN, PROXY_KEY].some(secret => message.includes(secret));
        }));
    ok('Windows wrapper validates display before setup/capture and offers read-only help',
        runner.includes('capturedCookieDisplayOptions(process.argv.slice(1)')
        && runner.indexOf('capturedCookieDisplayOptions(') < runner.indexOf('node_modules')
        && runner.includes('if /I "%~1"=="--help" goto help'));
    ok('⛔ configure.ps1 និង read-token.ps1 ជា ASCII (បង្ហាញក្នុង cmd បាន)',
        /^[\x00-\x7f]*$/.test(configure) && /^[\x00-\x7f]*$/.test(tokenReader)
        && configure.length > 2000,
        configure.length + '/' + tokenReader.length);
    ok('configure.ps1 អ៊ិនគ្រីប proxy key ដោយ DPAPI ដដែល',
        /proxy-key\.dpapi/.test(configure) && /AsSecureString/.test(configure)
        && (configure.match(/ConvertFrom-SecureString/g) || []).length >= 2,
        configure.length);

    console.log('\n=== ៧. Netlify API behavior (mock មិនប៉ះ production) ===');
    if (api) {
        const SIGNED_URL = 'https://blob-upload.netlify.test/signed-path?sig=abc123';
        const BLOB_URL = 'https://api.netlify.com/api/v1/blobs/' + SITE_ID
            + '/' + SITE_STORE_PREFIX + FN_STORE_NAME + '/' + FN_STORE_KEY;
        const LEGACY_URL = 'https://api.netlify.com/api/v1/blobs/' + SITE_ID
            + '/' + FN_STORE_NAME + '/' + FN_STORE_KEY;
        const calls = [];
        const fetchImpl = async (url, options) => {
            calls.push({ url, options });
            if (calls.length === 1) return fakeResponse(200, { url: SIGNED_URL });
            return fakeResponse(200, {});
        };
        const SYNC_NOW = Date.UTC(2026, 9, 1, 8, 30);
        await api.syncNetlifyCookie(COOKIE, {
            siteId: SITE_ID,
            token: TOKEN,
            fetchImpl,
            timeoutMs: 100,
            nowImpl: () => SYNC_NOW
        });

        ok('ហៅ API ២ ដងតែប៉ុណ្ណោះ ៖ signed URL ➜ upload (គ្មាន build)',
            calls.length === 2, calls.length);
        // ⛔ ត្រាពេល Sync ចូល metadata របស់ Blob (ទម្រង់ `@netlify/blobs` ៖ `b64;` + base64(JSON)) ➜ Function អាន `getWithMetadata()` ➜ 🩺 អាយុពិត។
        //    signed URL ចុះហត្ថលេខាជាមួយ metadata ➜ header API (`netlify-blobs-metadata`) និង upload (`x-amz-meta-user`) ត្រូវដូចគ្នាបេះបិទ។
        const metaApi = calls[0] && calls[0].options.headers['netlify-blobs-metadata'];
        const metaUpload = calls[1] && calls[1].options.headers['x-amz-meta-user'];
        let metaDecoded = null;
        try { metaDecoded = JSON.parse(Buffer.from(String(metaApi).replace(/^b64;/, ''), 'base64').toString('utf8')); } catch (e) { metaDecoded = null; }
        ok('metadata ៖ header API = header upload (signed URL ផ្ទៀងហត្ថលេខា)', !!metaApi && metaApi === metaUpload, [metaApi, metaUpload]);
        ok('metadata ៖ ទម្រង់ b64; + JSON { syncedAt } = ម៉ោង Sync ពិត', /^b64;/.test(String(metaApi)) && !!metaDecoded && metaDecoded.syncedAt === SYNC_NOW
            && JSON.stringify(Object.keys(metaDecoded)) === '["syncedAt"]', metaDecoded);
        ok('⛔ metadata មិនផ្ទុក Cookie ឬ PAT', String(metaApi).indexOf(COOKIE) === -1 && String(metaApi).indexOf(TOKEN) === -1
            && JSON.stringify(metaDecoded).indexOf(COOKIE) === -1);
        // ⛔ ស្នាមភ្ជាប់ ៖ Function អាន metadata ដែលឧបករណ៍សរសេរ ដោយ decoder ពិតរបស់ `@netlify/blobs` (មិនមែនការសន្មត)
        let blobsMain = null;
        try { blobsMain = require(require.resolve('@netlify/blobs', { paths: [path.join(ROOT, 'ZoeW')] })); } catch (e) { blobsMain = null; }
        if (blobsMain && typeof blobsMain.getStore === 'function') {
            let seen = null;
            const fakeFetch = async () => ({ status: 200, headers: new Map([['etag', '"e1"'], ['x-amz-meta-user', metaUpload]]), text: async () => 'c=1' });
            fakeFetch.toString = () => 'fake';
            const store = blobsMain.getStore({ name: 'probe', siteID: 'site-1', token: 't', edgeURL: 'https://edge.test', fetch: async (url, init) => {
                const res = await fakeFetch(url, init);
                return { status: res.status, headers: { get: (k) => res.headers.get(String(k).toLowerCase()) || null }, text: res.text };
            } });
            try { seen = await store.getWithMetadata('cookie', { type: 'text' }); } catch (e) { seen = { error: String(e && e.message) }; }
            ok('ស្នាមភ្ជាប់ ៖ @netlify/blobs ពិតឌិកូដ metadata របស់ឧបករណ៍ ➜ { syncedAt }',
                !!seen && seen.metadata && seen.metadata.syncedAt === SYNC_NOW, seen);
        } else {
            ok('ស្នាមភ្ជាប់ ៖ @netlify/blobs ពិតត្រូវផ្ទុកបាន (npm ci --prefix ZoeW)', false);
        }
        ok('ស្នើ signed URL តាមផ្លូវ blob ត្រឹមត្រូវ',
            calls[0] && calls[0].options.method === 'PUT' && calls[0].url === BLOB_URL,
            calls[0] && calls[0].url);
        ok('⛔ មិនសរសេរចូល legacy namespace (Function អានមិនឃើញ)',
            calls[0] && calls[0].url !== LEGACY_URL,
            calls[0] && calls[0].url);
        ok('សំណើ signed URL មាន accept header ផ្លូវការ និងគ្មាន body',
            calls[0] && calls[0].options.headers.accept === 'application/json;type=signed-url'
            && calls[0].options.body === undefined,
            calls[0] && JSON.stringify(calls[0].options.headers));
        ok('upload ផ្ញើ Cookie ទៅ signed URL ដដែល',
            calls[1] && calls[1].options.method === 'PUT'
            && calls[1].url === SIGNED_URL
            && calls[1].options.body === COOKIE,
            calls[1] && calls[1].url);
        ok('⛔ PAT មិនហូរទៅ host របស់ signed URL សោះ',
            calls[1] && calls[1].options.headers.Authorization === undefined
            && JSON.stringify(calls[1].options.headers).indexOf(TOKEN) === -1,
            calls[1] && JSON.stringify(calls[1].options.headers));
        ok('សំណើ Netlify API ប្រើ Bearer token',
            calls[0].options.headers.Authorization === 'Bearer ' + TOKEN);
        ok('⛔ គ្មានសំណើណាដើរតាម redirect (error ឬ manual)',
            calls.every((call) => call.options.redirect === 'error' || call.options.redirect === 'manual'),
            calls.map((call) => call.options.redirect).join(','));
        ok('Cookie មិនចូល URL សោះ',
            calls.every((call) => !call.url.includes(COOKIE)));

        const urlFailureCalls = [];
        let urlFailureCode = '';
        const bodyStats = {};
        try {
            await api.syncNetlifyCookie(COOKIE, {
                siteId: SITE_ID,
                token: TOKEN,
                timeoutMs: 100,
                fetchImpl: async (url, options) => {
                    urlFailureCalls.push({ url, options });
                    return fakeResponse(422, { secret: COOKIE }, bodyStats);
                }
            });
        } catch (error) {
            urlFailureCode = error.code;
        }
        ok('signed URL ធ្លាក់ ➜ មិន upload Cookie',
            urlFailureCode === 'NETLIFY_BLOB_URL_FAILED' && urlFailureCalls.length === 1,
            urlFailureCode + '/' + urlFailureCalls.length);
        ok('error response body មិនត្រូវបានអាន',
            !bodyStats.reads && bodyStats.cancels === 1,
            JSON.stringify(bodyStats));

        const insecureCalls = [];
        let insecureCode = '';
        try {
            await api.syncNetlifyCookie(COOKIE, {
                siteId: SITE_ID,
                token: TOKEN,
                timeoutMs: 100,
                fetchImpl: async (url, options) => {
                    insecureCalls.push({ url, options });
                    return fakeResponse(200, { url: 'http://blob-upload.netlify.test/signed' });
                }
            });
        } catch (error) {
            insecureCode = error.code;
        }
        ok('⛔ signed URL មិនមែន HTTPS ➜ បដិសេធមុនផ្ញើ Cookie',
            insecureCode === 'NETLIFY_BLOB_URL_INVALID' && insecureCalls.length === 1,
            insecureCode + '/' + insecureCalls.length);

        const redirectCalls = [];
        let redirectCode = '';
        try {
            await api.syncNetlifyCookie(COOKIE, {
                siteId: SITE_ID,
                token: TOKEN,
                timeoutMs: 100,
                fetchImpl: async (url, options) => {
                    redirectCalls.push({ url, options });
                    if (redirectCalls.length === 1) return fakeResponse(200, { url: SIGNED_URL });
                    return fakeResponse(307, {});
                }
            });
        } catch (error) {
            redirectCode = error.code;
        }
        ok('⛔ upload ត្រូវ redirect ➜ បដិសេធដោយឈ្មោះ មិនមែនសារបណ្តាញ',
            redirectCode === 'NETLIFY_BLOB_REDIRECT' && redirectCalls.length === 2,
            redirectCode + '/' + redirectCalls.length);

        // ⛔ ការចាប់ Cookie ជាជំហាន **ដោយដៃ** ដែលថ្លៃជាងគេ (បើក browser ➜ Login
        //   ➜ Arrival Scan)។ ដូច្នេះការធ្លាក់ **បណ្តោះអាសន្ន** នៃ Netlify API
        //   (timeout · 429 · 5xx) មិនត្រូវបង្ខំអ្នកប្រើធ្វើជំហាននោះឡើងវិញទេ —
        //   វាត្រូវព្យាយាមឡើងវិញដោយស្វ័យប្រវត្តិ **ក្នុងពិដាន**។
        const uploadFailureCalls = [];
        const uploadFailureSleeps = [];
        let uploadFailureCode = '';
        try {
            await api.syncNetlifyCookie(COOKIE, {
                siteId: SITE_ID,
                token: TOKEN,
                timeoutMs: 100,
                sleepImpl: async (ms) => { uploadFailureSleeps.push(ms); },
                fetchImpl: async (url, options) => {
                    uploadFailureCalls.push({ url, options });
                    return uploadFailureCalls.length % 2 === 1
                        ? fakeResponse(200, { url: SIGNED_URL })
                        : fakeResponse(500, { secret: COOKIE });
                }
            });
        } catch (error) {
            uploadFailureCode = error.code;
        }
        const retryAttempts = api.NETLIFY_RETRY_ATTEMPTS;
        ok('upload ធ្លាក់ ➜ សារមិនកុហក',
            uploadFailureCode === 'NETLIFY_BLOB_UPLOAD_FAILED', uploadFailureCode);
        ok('⛔ ការព្យាយាមឡើងវិញមានពិដានពិត (មិនរង្វិលជុំគ្មានទីបញ្ចប់)',
            typeof retryAttempts === 'number' && retryAttempts >= 2 && retryAttempts <= 4
            && uploadFailureCalls.length === 2 * retryAttempts
            && uploadFailureSleeps.length === retryAttempts - 1,
            uploadFailureCalls.length + '/' + retryAttempts + '/' + uploadFailureSleeps.length);

        // ⛔ ការធ្លាក់ត្រូវរាយ **ជាឈ្មោះ** មិនត្រូវបញ្ឈប់ checker ទាំងមូល
        //   (បើអត់ tree មុនកែបង្ហាញ «checker បោះកំហុស» ជំនួសការធ្លាក់ដែលមានឈ្មោះ)។
        const flakyCalls = [];
        const flakySleeps = [];
        let flakyCode = '';
        try {
            await api.syncNetlifyCookie(COOKIE, {
                siteId: SITE_ID,
                token: TOKEN,
                timeoutMs: 100,
                sleepImpl: async (ms) => { flakySleeps.push(ms); },
                fetchImpl: async (url, options) => {
                    flakyCalls.push({ url, options });
                    if (flakyCalls.length === 1) return fakeResponse(503, {});
                    if (flakyCalls.length === 2) return fakeResponse(200, { url: SIGNED_URL });
                    return fakeResponse(200, {});
                }
            });
        } catch (error) {
            flakyCode = error && error.code;
        }
        ok('⛔ Netlify ឆ្លើយ 503 មួយភ្លែត ➜ ព្យាយាមឡើងវិញ ហើយ upload ជោគជ័យ',
            !flakyCode && flakyCalls.length === 3 && flakySleeps.length === 1,
            (flakyCode || 'ok') + '/' + flakyCalls.length + '/' + flakySleeps.length);
        ok('⛔ ការព្យាយាមឡើងវិញត្រូវស្នើ signed URL **ថ្មី** (URL ចាស់អាចផុត)',
            !!(flakyCalls[1] && flakyCalls[1].url === BLOB_URL
                && flakyCalls[2] && flakyCalls[2].url === SIGNED_URL),
            flakyCalls.map((call) => call.url).join(' | '));

        const authFailCalls = [];
        let authFailCode = '';
        try {
            await api.syncNetlifyCookie(COOKIE, {
                siteId: SITE_ID,
                token: TOKEN,
                timeoutMs: 100,
                sleepImpl: async () => {},
                fetchImpl: async (url, options) => {
                    authFailCalls.push({ url, options });
                    return fakeResponse(401, {});
                }
            });
        } catch (error) {
            authFailCode = error.code;
        }
        ok('⛔ ទិសផ្ទុយ ៖ 401 (PAT ខុស/ផុត) ➜ **មិនព្យាយាមឡើងវិញ**',
            authFailCode === 'NETLIFY_BLOB_URL_FAILED' && authFailCalls.length === 1,
            authFailCode + '/' + authFailCalls.length);

        const started = Date.now();
        let timeoutCode = '';
        let timeoutError = null;
        try {
            await api.timedFetch('https://api.netlify.com/api/v1/sites/test', { method: 'GET' }, {
                fetchImpl: () => new Promise(() => {}),
                timeoutMs: 20
            });
        } catch (error) {
            timeoutCode = error.code;
            timeoutError = error;
        }
        const elapsed = Date.now() - started;
        ok('fetch មិន settle ក៏ timer បញ្ចប់បាន',
            timeoutCode === 'NETLIFY_TIMEOUT' && elapsed < 500,
            timeoutCode + '/' + elapsed + 'ms');
        ok('⛔ timeout ត្រូវសម្គាល់ជា **បណ្តោះអាសន្ន** ➜ ការព្យាយាមឡើងវិញចាប់វាបាន',
            timeoutError && timeoutError.transient === true, timeoutError && timeoutError.transient);

        let networkCode = '';
        try {
            await api.timedFetch('https://api.netlify.com/api/v1/sites/test', {}, {
                fetchImpl: async () => { throw new Error(TOKEN + COOKIE); },
                timeoutMs: 100
            });
        } catch (error) {
            networkCode = error.code + ':' + error.message;
        }
        ok('network error ត្រូវ generic មិនយក secret ពី Error',
            networkCode === 'NETLIFY_NETWORK:NETLIFY_NETWORK', networkCode);
    } else {
        for (let i = 0; i < 12; i++) ok('Netlify API behavior #' + (i + 1), false);
    }

    console.log('\n=== ៦គ. ការផ្ទៀងផ្ទាត់ត្រូវប្រាប់មូលហេតុពិត (វាស់ 2026-09-02) ===');
    // 🔴 របាយការណ៍អ្នកប្រើ ៖ «⚠️ Function នៅមិនទាន់ឃើញ Cookie ថ្មី (រង់ចាំ ១៥ ដង)»
    // ក្រោយការសរសេរ **ជោគជ័យ**។ `resolveCookieCredential()` ចេញភ្លាមពេលមាន
    // ZTO_AUTHORIZATION/ZTO_TOKEN ➜ **មិនប៉ះ store សោះ** ➜ ការរង់ចាំ ៧៥ វិ.
    // គឺជាការរង់ចាំរឿងដែល **មិនអាចកើតឡើងបាន**។ ហើយ `diagnosticsCookie()`
    // បោះចោល `storeReason` និង `auth` — ២ វាលដែលពន្យល់មូលហេតុ។
    if (api) {
        // ⛔ កុំបញ្ឈប់ checker ពេលរកឈ្មោះមិនឃើញ — stub រួចរាយជាការធ្លាក់ដែលមានឈ្មោះ
        const hasDiag = typeof api.diagnosticsCookie === 'function';
        const diagInfo = hasDiag ? api.diagnosticsCookie({
            auth: 'token',
            cookie: { source: 'none', fingerprint: null, storeReason: 'unavailable' }
        }) : {};
        ok('export `diagnosticsCookie` ដើម្បីវាស់បាន', hasDiag);
        ok('diagnosticsCookie រក្សាវាល `storeReason`',
            diagInfo.storeReason === 'unavailable', JSON.stringify(diagInfo));
        ok('diagnosticsCookie រក្សាវាល `auth`',
            diagInfo.auth === 'token', JSON.stringify(diagInfo));

        const call = (payload, opts) => api.verifyCookieLive(COOKIE, Object.assign({
            siteUrl: SITE_URL,
            proxyKey: PROXY_KEY,
            gapMs: 1,
            deadlineMs: 200,
            sleepImpl: () => Promise.resolve(),
            fetchImpl: async () => fakeResponse(200, payload)
        }, opts || {}));

        // ⛔ ផ្លូវ token/authorization ➜ store មិនដែលត្រូវអាន ➜ ឈប់ភ្លាម
        const overridden = await call({
            ok: true, auth: 'token',
            cookie: { source: 'none', fingerprint: null, storeReason: null }
        });
        ok('⛔ ZTO_TOKEN/AUTHORIZATION ➜ ឈប់ភ្លាម មិនរង់ចាំ ១៥ ដង',
            overridden.status === 'auth-override' && overridden.attempts === 1,
            JSON.stringify(overridden));

        // ⛔ ទិសផ្ទុយ ៖ ការផ្សព្វផ្សាយពិត ➜ នៅតែព្យាយាមឡើងវិញដដែល
        const propagating = await call({
            ok: true, auth: 'cookie',
            cookie: { source: 'blob', fingerprint: 'deadbeef', storeReason: null }
        });
        ok('⛔ blob ដែលកំពុងផ្សព្វផ្សាយ ➜ នៅតែព្យាយាមឡើងវិញ',
            propagating.status === 'mismatch' && propagating.attempts > 1,
            JSON.stringify(propagating));

        // ការត្រូវគ្នាពិតនៅតែជោគជ័យដដែល
        const wanted = api.cookieFingerprint(api.validateCookieHeader(COOKIE));
        const matched = await call({
            ok: true, auth: 'cookie',
            cookie: { source: 'blob', fingerprint: wanted, storeReason: null }
        });
        ok('⛔ ទិសផ្ទុយ ៖ fingerprint ត្រូវគ្នា ➜ match ដដែល',
            matched.status === 'match' && matched.source === 'blob',
            JSON.stringify(matched));

        // លទ្ធផលត្រូវផ្ទុកអ្វីដែលឃើញ ដើម្បីឲ្យសារប្រាប់ការពិតបាន
        const envSeen = await call({
            ok: true, auth: 'cookie',
            cookie: { source: 'env', fingerprint: 'aabbccdd', storeReason: 'unavailable' }
        });
        ok('លទ្ធផលផ្ទុក source ដែលឃើញពិត',
            envSeen.source === 'env', JSON.stringify(envSeen));
        ok('លទ្ធផលផ្ទុក storeReason ដែលឃើញពិត',
            envSeen.storeReason === 'unavailable', JSON.stringify(envSeen));
    } else {
        for (let i = 0; i < 8; i++) ok('ការផ្ទៀងផ្ទាត់ #' + (i + 1), false, 'គ្មាន api');
    }

    console.log('\n=== ៧ខ. jar ពិតរបស់ Argus មិនត្រូវសម្លាប់ការចាប់ (វាស់ 2026-09-02) ===');
    // 🔴 វាស់បាន ៖ cookie **តែមួយ** ដែលមិនពាក់ព័ន្ធ (analytics តម្លៃមានចន្លោះ ·
    // flag គ្មាន `=` · jar លើស ៦៤ គូ) ធ្វើឲ្យ `validateCookieHeader()` បោះ ➜
    // `waitForOrderCookie()` **finish(error)** ➜ helper ស្លាប់ទាំងស្រុង ខណៈ
    // `BOS-MAN-SESSION` នៅទីនោះត្រឹមត្រូវ។ អ្នកប្រើឃើញ «Cookie ខូចទម្រង់»
    // ដែល **គាត់កែមិនបាន** ព្រោះ cookie នោះមិនមែនរបស់គាត់។
    const SESSION = 'BOS-MAN-SESSION=abcdef1234567890';
    if (api) {
        const keepsSession = (jar) => {
            try { return api.validateCookieHeader(jar); } catch (e) { return 'THROW:' + e.code; }
        };
        const spaced = keepsSession(SESSION + '; _ga_ref=Mozilla 5.0');
        ok('cookie តម្លៃមានចន្លោះ ➜ រំលងគូនោះ តែរក្សា session',
            spaced.indexOf(SESSION) === 0 && spaced.indexOf('_ga_ref') === -1, spaced);
        const flag = keepsSession(SESSION + '; justaflag');
        ok('cookie គ្មាន `=` ➜ រំលងគូនោះ តែរក្សា session',
            flag.indexOf(SESSION) === 0 && flag.indexOf('justaflag') === -1, flag);
        const big = keepsSession(SESSION + '; ' + Array.from({ length: 80 },
            (_, i) => 'c' + i + '=v').join('; '));
        ok('jar លើសពិដានគូ ➜ កាត់ត្រឹមពិដាន តែរក្សា session',
            typeof big === 'string' && big.indexOf(SESSION) === 0
            && big.split(';').length <= 64, String(big).slice(0, 60));

        // ⛔ ទិសផ្ទុយ ៖ ការការពារពិតត្រូវនៅដដែល
        ok('⛔ CR/LF ➜ បដិសេធទាំងស្រុង (header injection)',
            keepsSession(SESSION + '; x=a\r\nSet-Cookie: evil=1') === 'THROW:COOKIE_CONTROL_CHAR');
        ok('⛔ គ្មាន BOS-MAN-SESSION ➜ បដិសេធដដែល',
            keepsSession('sidebarStatus=0; other=1') === 'THROW:COOKIE_SESSION_MISSING');
        ok('⛔ BOS-MAN-SESSION ខ្លីពេក ➜ បដិសេធដដែល',
            keepsSession('BOS-MAN-SESSION=abc; sidebarStatus=0') === 'THROW:COOKIE_SESSION_MISSING');
        ok('⛔ session ខ្លួនវាតម្លៃខូច ➜ បដិសេធ មិនមែនរំលង',
            keepsSession('BOS-MAN-SESSION=has space here; sidebarStatus=0')
            === 'THROW:COOKIE_SESSION_MISSING');

        // ⛔ ទម្រង់ពិតរបស់ Argus (បញ្ជាក់ដោយអ្នកប្រើ 2026-09-02) ៖ តម្លៃជា
        // **base64 នៃ UUID** ➜ ៤៨ តួ អក្សរ+លេខ (និងអាចមាន `=` ជា padding)។
        // ⛔ តម្លៃខាងក្រោមជាតម្លៃ **ក្លែង** ដែលមានរចនាសម្ព័ន្ធដូចគ្នា។
        const REAL_SHAPE = 'BOS-MAN-SESSION='
            + Buffer.from('11111111-2222-4333-8444-555555555555').toString('base64');
        const realJar = keepsSession(REAL_SHAPE + '; sidebarStatus=0; lang=en_US');
        ok('ទម្រង់ពិត (base64 UUID) ➜ ទទួល និងរក្សា byte ដដែល',
            realJar.indexOf(REAL_SHAPE) === 0, realJar);
        const padded = 'BOS-MAN-SESSION=' + Buffer.from('abcdefgh').toString('base64');
        ok('⛔ base64 padding `=` ក្នុងតម្លៃ ➜ ទទួល (កុំកាត់ចោល)',
            keepsSession(padded + '; x=1').indexOf(padded) === 0, keepsSession(padded + '; x=1'));

        const ctx2 = new EventEmitter();
        const waiting2 = api.waitForOrderCookie(ctx2, 400);
        emitOrderResponse(ctx2, SESSION + '; _ga_ref=Mozilla 5.0');
        let captured;
        try { captured = await waiting2; } catch (e) { captured = 'THROW:' + e.code; }
        ok('⛔ jar ចម្លែក ➜ capture នៅតែជោគជ័យ មិនស្លាប់',
            captured === SESSION, captured);
    } else {
        for (let i = 0; i < 8; i++) ok('jar behavior #' + (i + 1), false, 'គ្មាន api');
    }

    console.log('\n=== ៨. ផ្លូវ setup ត្រូវរត់ឡើងវិញបាន (កំហុស --auto 2026-09-02) ===');
    // 🔴 អ្នកប្រើដាក់ Site ID + PAT រួច តែ schedule-zto-cookie.cmd នៅតែធ្លាក់
    // ដោយ «--auto needs the ZoeW Site URL and ZTO_PROXY_KEY»។ មូលហេតុ ៣ ៖
    //   ក. prompt សោ Proxy លាក់ក្រោយ Site URL ➜ អ្នកដែលចុច Enter រំលង Site URL
    //      មិនដែលឃើញ prompt ទី ២ សោះ តែសារកំហុសនិយាយថា «both optional prompts»។
    //   ខ. សោដែលខ្លីជាងពិដាន ត្រូវទម្លាក់ **ស្ងាត់** ➜ អ្នកប្រើវាយរួច តែនៅតែធ្លាក់។
    //   គ. ការបំពេញ ២ តម្លៃនោះទាមទាររត់ setup.cmd ទាំងមូល ➜ ត្រូវវាយ PAT ថ្មី
    //      ខណៈ Netlify បង្ហាញ PAT **តែម្តងគត់** ➜ ផ្លូវងាប់ពិត។
    const cfgHasReuse = /existingSiteId|\$existing/.test(configure);
    ok('configure.ps1 អាចរត់ឡើងវិញដោយរក្សា Site ID ចាស់ (Enter ➜ រក្សា)',
        cfgHasReuse && /keepToken|KeepExisting|existingToken/i.test(configure),
        configure.length);
    ok('⛔ configure.ps1 មិនបង្ខំវាយ PAT ថ្មីពេលមាន token រួច',
        /netlify-token\.dpapi/.test(configure)
        && /Test-Path[^\r\n]*tokenPath|\$hasToken/.test(configure),
        'PAT ត្រូវរក្សាបាន — Netlify បង្ហាញវាតែម្តងគត់');
    ok('⛔ សោ Proxy ខ្លីពេក ត្រូវប្រាប់អ្នកប្រើ មិនមែនទម្លាក់ស្ងាត់',
        /PROXY_KEY_MIN|សោ Proxy ខ្លីពេក|ខ្លីជាង/.test(configure), configure.length);
    ok('⛔ Site URL ទទេ ➜ លុប proxy-key.dpapi ចាស់ចោល (កុំទុកសោកំព្រា)',
        /Remove-Item[^\r\n]*proxyKeyPath|Remove-Item[^\r\n]*\$proxyKeyPath/.test(configure),
        'សោកំព្រា ➜ schedule ជោគជ័យ តែ --auto ងាប់ស្ងាត់រាល់ការចូល Windows');

    if (api && typeof api.autoReadiness === 'function') {
        const ready = api.autoReadiness({ siteUrl: SITE_URL, proxyKey: PROXY_KEY });
        ok('autoReadiness ៖ គ្រប់គ្រាន់ ➜ ready', ready && ready.ready === true, JSON.stringify(ready));
        const noUrl = api.autoReadiness({ siteUrl: '', proxyKey: PROXY_KEY });
        ok('⛔ autoReadiness ដាក់ឈ្មោះអ្វីដែលខ្វះ ៖ Site URL',
            noUrl && noUrl.ready === false && noUrl.missing.indexOf('siteUrl') !== -1,
            JSON.stringify(noUrl));
        const noKey = api.autoReadiness({ siteUrl: SITE_URL, proxyKey: '' });
        ok('⛔ autoReadiness ដាក់ឈ្មោះអ្វីដែលខ្វះ ៖ ZTO_PROXY_KEY',
            noKey && noKey.ready === false && noKey.missing.indexOf('proxyKey') !== -1,
            JSON.stringify(noKey));
        const neither = api.autoReadiness({ siteUrl: '', proxyKey: '' });
        ok('⛔ ខ្វះទាំង ២ ➜ រាយទាំង ២ (សារកុំកុហកថាខ្វះតែមួយ)',
            neither && neither.missing.length === 2, JSON.stringify(neither));
    } else {
        for (let i = 0; i < 4; i++) ok('autoReadiness #' + (i + 1), false, 'មិន export');
    }

    ok('schedule-zto-cookie.cmd ពិនិត្យតាម --auto-ready មិនមែនតាមវត្តមានឯកសារ',
        /--auto-ready/.test(schedule), schedule.length);
    ok('⛔ sync-zto-cookie.js គាំទ្រ --auto-ready',
        /--auto-ready/.test(source), 'ច្រកទ្វារត្រូវវាស់តម្លៃពិត មិនមែនវត្តមានឯកសារ');

    // ══════════════════════════════════════════════════════════════════════
    console.log('\n=== ៩. ផ្លូវ Android / Termux ===');
    // ⛔ ផ្លូវទី ២ ឆ្ពោះទៅ ZTO រស់ក្នុង **helper ដដែល** ៖ validator · Cookie
    // store · ការឆ្លើយតប ប្រើរួម ➜ សំណួរត្រឹមត្រូវគឺ «តើវាឆ្លងកាត់ *អ្នក
    // សម្រេចដដែល* ទេ?» មិនមែន «តើវាមាន function ទេ?»។
    const ANDROID_CAPTURE_PATH = path.join(TOOL_DIR, 'android-cdp-capture.js');
    const TERMUX_RUN_PATH = path.join(TOOL_DIR, 'sync-zto-cookie-termux.sh');
    const TERMUX_SETUP_PATH = path.join(TOOL_DIR, 'setup-termux.sh');
    const HOME_BUTTON_PATH = path.join(TOOL_DIR, 'install-home-button.sh');
    const ADB_ENSURE_PATH = path.join(TOOL_DIR, 'ensure-adb-connected.sh');
    const readOr = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (_) { return ''; } };
    const capture = readOr(ANDROID_CAPTURE_PATH);
    await checkAndroidForwardOwnership(capture);
    const termuxRun = readOr(TERMUX_RUN_PATH);
    const termuxSetup = readOr(TERMUX_SETUP_PATH);
    const homeButton = readOr(HOME_BUTTON_PATH);
    const adbEnsure = readOr(ADB_ENSURE_PATH);

    ok('ជាន់អប្បបរមា ៖ អានឯកសារ Android ទាំង ៥ បាន',
        !!capture && !!termuxRun && !!termuxSetup && !!homeButton && !!adbEnsure,
        [capture.length, termuxRun.length, termuxSetup.length, homeButton.length, adbEnsure.length].join('/'));

    // ⛔ ការបើក Chrome ឆ្លងកាត់ `adb shell` ➜ **shell លើឧបករណ៍** ស្រាយ
    // argument ម្តងទៀត ៖ `#` ចាប់ផ្តើម comment ➜ វាលេប `-p com.android.chrome`
    // ស្ងាត់ៗ ➜ Android បើក browser ផ្សេង ➜ CDP មិនដែលឃើញទំព័រនោះ។
    let captureApi = null;
    try { captureApi = require(ANDROID_CAPTURE_PATH); } catch (_) { captureApi = null; }
    if (captureApi && typeof captureApi.safeIntentUrl === 'function') {
        const accepts = ['https://gate.ztoglobal.com/', 'https://argus.ztoglobal.com/'];
        const rejects = ['https://argus.ztoglobal.com/#/', 'http://argus.ztoglobal.com/',
            'https://a.test/;id', 'https://a.test/a b', 'https://a.test/$(id)', ''];
        const okAll = accepts.every((u) => { try { return captureApi.safeIntentUrl(u) === u; } catch (_) { return false; } });
        const badAll = rejects.every((u) => { try { captureApi.safeIntentUrl(u); return false; } catch (_) { return true; } });
        ok('⛔ URL របស់ intent ទទួលតែ https ធម្មតា (URL ពិតទាំង ២ ឆ្លង)', okAll);
        ok('⛔ URL ដែលមានតួ shell (`#` · ចន្លោះ · `;` · `$(`) ត្រូវបដិសេធ', badAll);
        // ⛔ ទិសផ្ទុយ ៖ ការហៅត្រូវឆ្លងកាត់ច្រកទ្វារនោះពិត មិនមែនត្រឹមប្រកាសវា
        ok('⛔ `openChromeUrl` ហៅ `safeIntentUrl` ពិត (មិនត្រឹមប្រកាសវា)',
            /'-d',\s*safeIntentUrl\(url\)/.test(capture));
    } else {
        for (let i = 0; i < 3; i++) ok('safeIntentUrl #' + (i + 1), false, 'មិន export');
    }

    // ⛔ ការចាប់ខាង Android ត្រូវប្រើ **អ្នកសម្រេចដដែល** នឹង Windows ៖
    // ការសរសេរ validator ច្បាប់ចម្លងទី ២ = ២ ច្បាប់ផ្ទុយគ្នាក្នុងឧបករណ៍តែមួយ។
    const SHARED_DECIDERS = ['isTargetApiUrl', 'validateCookieHeader',
        'captureResponseSucceeded', 'cookieAfterResponse'];
    const passedIn = SHARED_DECIDERS.filter((n) => new RegExp('config\\.' + n + '\\(').test(capture));
    ok('⛔ អ្នកសម្រេចរួម ៤ ត្រូវបញ្ជូនចូលពី sync-zto-cookie.js មិនមែនសរសេរឡើងវិញ',
        passedIn.length === SHARED_DECIDERS.length,
        'បញ្ជូនចូល ៖ ' + passedIn.join(', '));
    const redefined = SHARED_DECIDERS.filter((n) => new RegExp('function\\s+' + n + '\\s*\\(').test(capture));
    ok('⛔ ទិសផ្ទុយ ៖ គ្មានអ្នកសម្រេចណាត្រូវសរសេរឡើងវិញក្នុងម៉ូឌុល Android',
        redefined.length === 0, redefined.join(', '));
    ok('⛔ ការហៅ Chrome DevTools ចាក់សោលើ loopback (`adb forward`)',
        /url\.hostname = '127\.0\.0\.1'/.test(capture) && /localabstract:chrome_devtools_remote/.test(capture));

    // ⛔ **កំហុសពិត ៖ `--auto` ជាផ្លូវដែល *ត្រូវការ* ADB។** វាធ្លាក់ចុះទៅការ
    // ចាប់ពេល Cookie ខូច ➜ ការដាក់វាក្នុងសំណុំ «មិនត្រូវការ ADB» ធានាថា
    // ផ្លូវស្វ័យប្រវត្តិធ្លាក់ `ANDROID_ADB_NOT_CONNECTED` រាល់ដង។
    // ⚠️ `\b` រាប់ `-` ជាព្រំដែន ➜ `--auto\b` ត្រូវនឹង `--auto-ready` ដែរ។
    // ការវាស់ត្រូវចាក់សោ `--auto)` ជា **ករណីពេញ** មិនមែនបុព្វបទ។
    ok('Termux wrapper validates display before ADB/setup and offers read-only help',
        termuxRun.includes('capturedCookieDisplayOptions(process.argv.slice(1)')
        && termuxRun.indexOf('capturedCookieDisplayOptions(') < termuxRun.indexOf('node_modules')
        && termuxRun.includes('first_arg="${1:-}"')
        && termuxRun.includes('if [ "${first_arg,,}" = "--help" ]; then exec node sync-zto-cookie.js "$@"; fi')
        && termuxRun.includes('case "${arg,,}" in'));
    const noAdbCase = (/--check\|--verify-setup\|--auto-ready\)?[^\n]*needs_adb=0/.exec(termuxRun) || [''])[0];
    ok('⛔ `--auto` មិនស្ថិតក្នុងសំណុំ «មិនត្រូវការ ADB»',
        !!noAdbCase && !/--auto\)[^\n]*needs_adb=0/.test(termuxRun), noAdbCase);
    ok('⛔ `--auto` ភ្ជាប់ ADB ជា *ការព្យាយាម* ➜ Cookie ល្អនៅតែឆ្លើយ «គ្មានអ្វីត្រូវធ្វើ»',
        /adb_optional=1/.test(termuxRun) && /ensure-adb-connected\.sh \|\| true/.test(termuxRun));
    ok('⛔ ការហៅ helper ឆ្លងកាត់ `bash` ➜ exec bit ដែលបាត់មិនសម្លាប់ការរត់',
        /bash \.\/ensure-adb-connected\.sh/.test(termuxRun));

    // ⛔ unzip លើ Android បោះ exec bit ចោល ➜ `./foo.sh` ធ្លាក់ «Permission
    // denied» ក្រោម `set -e` ➜ setup ងាប់មុនឈានដល់ការរក្សា config។
    ok('⛔ setup ប្រគល់ exec bit ឲ្យ helper ទាំងអស់ដោយឥតលក្ខខណ្ឌ',
        /chmod \+x \.\/\*\.sh/.test(termuxSetup));
    ok('⛔ setup ហៅ install-home-button ឆ្លងកាត់ `bash` ព្រមទាំងប្រាប់ថតពិត',
        /bash \.\/install-home-button\.sh "\$SCRIPT_DIR"/.test(termuxSetup));

    // ⛔ ថតគម្រោងចាក់ជា literal ធ្វើឲ្យ setup ធ្លាក់ដោយសារ **ខ្លួនវាផ្ទាល់** ៖
    // អ្នកប្រើដែល unzip ទៅឈ្មោះផ្សេង ឃើញ «Run setup-termux.sh first» ខណៈ
    // setup-termux.sh ទើបតែហៅវា។
    ok('⛔ install-home-button ដេរីវេថតគម្រោង (argument ឬទីតាំងខ្លួនឯង)',
        /PROJECT="\$\{1:-\$\(cd -- "\$\(dirname -- "\$\{BASH_SOURCE\[0\]\}"\)" && pwd\)\}"/.test(homeButton));
    // ⛔ ការវាស់ត្រូវមើល **កូដ** មិនមែន comment ដែលពន្យល់ការកែ (បើអត់
    // ការសរសេរហេតុផលជាប់ ក្លាយជាការធ្លាក់ — នោះជាទោស មិនមែនការការពារ)។
    const homeButtonCode = homeButton.split('\n')
        .filter((l) => !/^\s*#/.test(l)).join('\n');
    ok('⛔ ទិសផ្ទុយ ៖ គ្មានផ្លូវ `$HOME/ZTO-Cookie-Sync` ចាក់ជា literal ក្នុងកូដ',
        homeButtonCode.indexOf('$HOME/ZTO-Cookie-Sync') === -1,
        homeButtonCode.indexOf('$HOME/ZTO-Cookie-Sync'));

    // ⛔ secret មិនឡើងដល់អេក្រង់ ៖ សួរថា **តម្លៃ** អាចចេញទេ មិនមែន regex លើឈ្មោះ
    const SECRET_VARS = ['token', 'proxy_key'];
    const leaks = [];
    [['setup-termux.sh', termuxSetup], ['install-home-button.sh', homeButton],
     ['ensure-adb-connected.sh', adbEnsure], ['sync-zto-cookie-termux.sh', termuxRun]]
        .forEach(([name, text]) => {
            text.split('\n').forEach((line, i) => {
                // ⛔ `printf '%s' "$token" > "$TOKEN_PATH"` សរសេរចូល **ឯកសារ**
                // មិនមែនអេក្រង់ ➜ ការរាប់វាជាការលេចធ្លាយ គឺជាសញ្ញាក្លែងក្លាយ។
                if (!/^\s*(say|echo|printf)\b/.test(line)) return;
                if (/>\s*"?\$/.test(line)) return;
                SECRET_VARS.forEach((v) => {
                    if (new RegExp('\\$\\{?' + v + '\\b').test(line)) leaks.push(name + ':' + (i + 1));
                });
            });
        });
    ok('⛔ PAT និង ZTO_PROXY_KEY មិនត្រូវបោះពុម្ពលើអេក្រង់', leaks.length === 0, leaks.join(' · '));
    ok('⛔ PAT និង proxy key អានដោយ `read -s` (មិនឡើងអេក្រង់ពេលវាយ)',
        (termuxSetup.match(/read -r -s -p/g) || []).length >= 2);
    ok('⛔ secret file សរសេរដោយ mode 600 និងថត 700',
        /chmod 600 "\$TOKEN_PATH"/.test(termuxSetup) && /chmod 700 "\$STATE_ROOT"/.test(termuxSetup)
        && /umask 077/.test(termuxSetup));
    ok('⛔ ការអាន secret បដិសេធ file ដែលអានបានដោយក្រុម/អ្នកដទៃ',
        /stat\.mode & 0o077/.test(source) && /NETLIFY_TOKEN_PERMISSIONS/.test(source));
    ok('⛔ ការអាន secret បដិសេធ symlink',
        /isSymbolicLink\(\)/.test(source));
    ok('⛔ Android ប្រើ `.secret` ចំណែក Windows រក្សា `.dpapi` ដដែល',
        /isAndroidRuntime\(\) \? 'netlify-token\.secret' : 'netlify-token\.dpapi'/.test(source));

    // ⛔ រាល់អត្ថបទដែលចេញទៅ terminal ត្រូវជា ASCII អង់គ្លេស (ច្បាប់ដដែលនឹង
    // `.cmd` ៖ អក្សរខ្មែរបែកបាក់លើ terminal មួយចំនួន)។
    const nonAscii = [['setup-termux.sh', termuxSetup], ['install-home-button.sh', homeButton],
        ['ensure-adb-connected.sh', adbEnsure], ['sync-zto-cookie-termux.sh', termuxRun],
        ['android-cdp-capture.js', capture]]
        .filter(([, text]) => /[^\x00-\x7F]/.test(text)).map(([name]) => name);
    ok('⛔ ឯកសារ Android ជា ASCII សុទ្ធ', nonAscii.length === 0, nonAscii.join(' · '));

    console.log('\n' + (fail
        ? '❌ ធ្លាក់ ' + fail + ' (ជោគជ័យ ' + pass + ')'
        : '✅ ជោគជ័យ ' + pass));
    process.exitCode = fail ? 1 : 0;
}

run().catch((error) => {
    console.log('  FAIL   checker បោះកំហុស: ' + (error && error.code || 'unknown'));
    process.exitCode = 1;
});
