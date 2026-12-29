const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const { reactRuntime } = require('./react-view');

const ROOT = process.env.BIOMETRIC_APP_DIR || path.join(__dirname, '../..');

let pass = 0, fail = 0;
function ok(label, cond, got) {
    if (cond) { pass++; console.log('   ok    ' + label); }
    else { fail++; console.log('  FAIL   ' + label + (got !== undefined ? '  ➜ ' + JSON.stringify(got) : '')); }
}

process.on('uncaughtException', (e) => {
    console.log('   FAIL  ' + e.message);
    console.log('\n❌ ធ្លាក់ — កូដដែលតេស្តនេះការពារ បាត់ពី tree ដែលកំពុងពិនិត្យ');
    process.exit(1);
});

function matchBrace(src, from, open, close) {
    let depth = 0, quote = '';
    for (let i = from; i < src.length; i++) {
        const c = src[i];
        if (quote) {
            if (c === '\\') { i++; continue; }
            if (c === quote) quote = '';
            continue;
        }
        if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
        if (c === open) depth++;
        else if (c === close) { depth--; if (depth === 0) return i; }
    }
    return -1;
}

function sliceFn(src, name) {
    let start = src.indexOf('function ' + name + '(');
    if (start === -1) throw new Error('not found: function ' + name + ' — មុខងារនេះបាត់ពី ZoeW/src/**');
    if (src.slice(Math.max(0, start - 6), start) === 'async ') start -= 6;
    const end = matchBrace(src, src.indexOf('{', src.indexOf(')', start)), '{', '}');
    return src.slice(start, end + 1);
}

function sliceConstLine(src, name) {
    const m = src.match(new RegExp('^\\s*const ' + name + " = '[^']*';$", 'm'));
    if (!m) throw new Error('not found: const ' + name);
    return m[0].trim();
}

const src = fs.readFileSync(path.join(ROOT, 'ZoeW', 'app.js'), 'utf8');

function makeEnv(opts) {
    const o = opts || {};
    const store = Object.assign({}, o.storage || {});
    const log = { toasts: [], alerts: [], target: [], modalsClosed: [], webauthn: [], asked: [] };
    const els = {
        pinModal: { id: 'pinModal', style: { display: 'flex' } },
        pinBiometricBtn: { id: 'pinBiometricBtn', style: {}, disabled: false, textContent: '' },
        biometricToggleState: { id: 'biometricToggleState', textContent: '' },
        biometricToggleBtn: {
            id: 'biometricToggleBtn',
            _cls: new Set(),
            classList: {
                add(c) { els.biometricToggleBtn._cls.add(c); },
                remove(c) { els.biometricToggleBtn._cls.delete(c); },
                contains(c) { return els.biometricToggleBtn._cls.has(c); },
                toggle(c, force) {
                    if (force) els.biometricToggleBtn._cls.add(c);
                    else els.biometricToggleBtn._cls.delete(c);
                    return !!force;
                }
            }
        }
    };

    const sandbox = {
        console,
        crypto: {
            getRandomValues: (arr) => { crypto.randomFillSync(Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength)); return arr; },
            subtle: require('crypto').webcrypto.subtle
        },
        TextEncoder, TextDecoder,
        btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
        atob: (s) => Buffer.from(s, 'base64').toString('binary'),
        Uint8Array, ArrayBuffer, JSON, Date, parseInt, Math, Promise, queueMicrotask,
        localStorage: {
            getItem: (k) => (k in store ? store[k] : null),
            setItem: (k, v) => { store[k] = String(v); },
            removeItem: (k) => { delete store[k]; }
        },
        document: { getElementById: (id) => els[id] || null },
        window: { isSecureContext: o.secure !== false, location: { hostname: 'app.example.com' } },
        showToast: (t) => log.toasts.push(t),
        alert: (t) => log.alerts.push(t),
        // ⛔ A935 ៖ សំណួរបិទជីវមាត្រជាផ្ទាំងរបស់ App (`askInApp()`) ➜ គ្មាន `confirm` ក្នុង sandbox ៖ ការហៅវាវិញ = ធ្លាក់
        askInApp: async (text, yes, holds) => { log.asked.push(String(text)); return o.askAnswer !== false && holds(); },
        closeModal: (id) => {
            log.modalsClosed.push(id);
            if (els[id]) els[id].style.display = 'none';
        },
        openConfigModal: () => log.target.push('openConfigModal'),
        hashPin: async (pin) => 'pbkdf2:' + crypto.createHash('sha256').update('v2' + pin).digest('hex'),
        deriveLookupSecretKey: async (pin) => ({ derivedFrom: pin }),
        verifyStoredPin: async (pin, saved) => saved === 'pbkdf2:' + crypto.createHash('sha256').update('v2' + pin).digest('hex'),
        requestPinBeforeConfig: (fn, key) => { log.target.push('requestPin:' + key); log.pendingTarget = fn; },
        __log: log,
        __els: els,
        __store: store
    };
    sandbox.window.PublicKeyCredential = o.platform === false ? undefined : {
        isUserVerifyingPlatformAuthenticatorAvailable: async () => o.platform !== false
    };
    sandbox.PublicKeyCredential = sandbox.window.PublicKeyCredential;

    const prfKey = crypto.randomBytes(32);
    sandbox.navigator = {
        credentials: {
            create: async (req) => {
                log.webauthn.push({ op: 'create', uv: req.publicKey.authenticatorSelection.userVerification,
                    attachment: req.publicKey.authenticatorSelection.authenticatorAttachment,
                    rpId: req.publicKey.rp.id, prfRequested: !!(req.publicKey.extensions && req.publicKey.extensions.prf) });
                if (o.createFails) throw new Error('NotAllowedError');
                return {
                    rawId: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
                    getClientExtensionResults: () => (o.prf ? { prf: { enabled: true } } : {})
                };
            },
            get: async (req) => {
                log.webauthn.push({ op: 'get', uv: req.publicKey.userVerification, rpId: req.publicKey.rpId,
                    allow: req.publicKey.allowCredentials.map((c) => [...new Uint8Array(c.id)].join(',')),
                    prfRequested: !!(req.publicKey.extensions && req.publicKey.extensions.prf) });
                if (o.getFails) throw new Error('NotAllowedError');
                return {
                    getClientExtensionResults: () => (o.prf ? { prf: { results: { first: prfKey.buffer.slice(prfKey.byteOffset, prfKey.byteOffset + 32) } } } : {})
                };
            }
        }
    };

    const ctx = vm.createContext(sandbox);
    // ⛔ ZoeW ជា React ៖ UI ជីវមាត្រ (ស្លាកកុងតាក់ · ប៊ូតុងក្នុងប្រអប់ PIN) ជា `viewState` ដែល JSX គូរ ➜
    //    ស្រទាប់ React ពិត (ឃ្លាំង · `isNativeApp()` ផ្លូវ web) ចូល sandbox មុនមុខងារ
    vm.runInContext(reactRuntime(src, { context: sandbox, exclude: ['appLocalStore', 'appSessionStore'] }), ctx);
    // ⛔ កំណែ 2.22.5 ៖ កូដ ship ចូលប្រើ storage តាម shim `appLocalStore` /
    // `appSessionStore` (អាន `window.localStorage` ក្នុង `try` តែម្តង ព្រោះ
    // **getter ខ្លួនវាបោះ** ពេល browser បិទ site data)។
    vm.runInContext('var appLocalStore = typeof localStorage !== "undefined" ? localStorage : null;'
        + ' var appSessionStore = typeof sessionStorage !== "undefined" ? sessionStorage : null;', ctx);
    vm.runInContext('let lookupSecretKey = null; let pinTargetAction = null; let isVerifyingPin = false;', ctx);
    vm.runInContext('let appLockExcuseAt = 0;', ctx);
    vm.runInContext(sliceConstLine(src, 'BIOMETRIC_STORAGE_KEY'), ctx);
    vm.runInContext(sliceConstLine(src, 'BIOMETRIC_PRF_SALT'), ctx);
    vm.runInContext('let biometricUnlockInFlight = false;', ctx);
    // ⛔ `completePinUnlock()` ហៅ `rememberLookupSecretKey()` (កំណែ 2.31.11 —
    //    សោ Lookup ត្រូវរស់រានការផ្ទុកឡើងវិញ)។ ការខ្វះឈ្មោះនោះក្នុង sandbox
    //    ធ្វើឲ្យការដោះសោ **បោះ** ➜ ច្បាប់គម្រោង ៖ *stub* ជំនួស មិនបញ្ឈប់
    //    checker។ ហើយ stub នោះ **រាប់ការហៅ** ➜ ការវាស់ក្លាយជាការគ្របបន្ថែម ៖
    //    ផ្លូវជីវមាត្រក៏ត្រូវរក្សាសោដែរ មិនត្រឹមផ្លូវវាយ PIN។
    sandbox.__rememberedKeys = [];
    vm.runInContext('function rememberLookupSecretKey(k) { __rememberedKeys.push(!!k); return Promise.resolve(true); }', ctx);
    sandbox.__ztoSweeps = [];
    vm.runInContext('function scheduleZtoStatusSweep() { __ztoSweeps.push(1); }', ctx);
    // ⛔ `completePinUnlock()` ហៅ `refreshZtoPalmSession()` (Login ZTO Palm ឡើងវិញនៅ background ក្រោយសោ PIN មាន) ➜ stub ដែលរាប់
    sandbox.__palmRefreshes = [];
    vm.runInContext('function refreshZtoPalmSession() { __palmRefreshes.push(!!lookupSecretKey); return Promise.resolve("skipped"); }', ctx);
    [
        'safeStoreSet', 'safeStoreRemove', 'safeStoreGet',
        'bytesToB64', 'b64ToBytes', 'readBiometricRecord', 'writeBiometricRecord', 'clearBiometricRecord',
        'isBiometricEnabled', 'biometricPlatformAvailable', 'wrapPinWithRawKey', 'unwrapPinWithRawKey',
        'biometricPrfFirst', 'biometricPrfEval', 'biometricPrfBytes', 'enrollBiometricRecord', 'biometricUnlockPin', 'setBiometricLabel', 'setBiometricBusy',
        'refreshBiometricUi', 'runBiometricUnlock', 'startBiometricEnrollment', 'toggleBiometricUnlock',
        'initBiometricUi', 'capturePinFlow', 'keepLookupKeyInUse', 'unlockLookupSecretForPin', 'completePinUnlock',
        'noteAppLockExcuse', 'endAppLockExcuse'
    ].forEach((n) => vm.runInContext(sliceFn(src, n), ctx));
    require('./app-sandbox.cjs').completeSandbox(ctx, ROOT);
    return { ctx, sandbox, log, els, store, prfKey };
}

// ⛔ អ្វីដែលអេក្រង់បង្ហាញ = `viewState` (JSX គូរវាដោយផ្ទាល់ — browser ពិតក្នុង `app-lock-test` វាស់ការគូរ)
function view(e) { return vm.runInContext('viewState', e.ctx); }

const PIN = '135790';
const PIN_HASH = 'pbkdf2:' + crypto.createHash('sha256').update('v2' + PIN).digest('hex');

(async () => {
    console.log('\n=== ចង (enroll) ដោយប្រើ PRF (iOS 18+/Android ថ្មី) ===');
    {
        const e = makeEnv({ prf: true, storage: { zoew_security_pin_hash: PIN_HASH } });
        await e.sandbox.startBiometricEnrollment(PIN);
        const rec = JSON.parse(e.store['zoew_biometric_unlock_v1'] || 'null');
        ok('រក្សាទុកកំណត់ត្រាជីវមាត្រ', !!rec);
        ok('ប្រើរបៀប prf (កូនសោចេញពីឧបករណ៍)', rec && rec.mode === 'prf', rec && rec.mode);
        ok('មិនរក្សា PIN ជាអក្សរធម្មតាទេ', JSON.stringify(rec).indexOf(PIN) === -1);
        ok('មិនរក្សាកូនសោក្នុងឧបករណ៍ក្នុងរបៀប prf', rec && !rec.wrapKey);
        const create = e.log.webauthn.find((w) => w.op === 'create');
        ok('ស្នើ authenticator ក្នុងឧបករណ៍ (platform)', create && create.attachment === 'platform');
        ok('តម្រូវឲ្យផ្ទៀងផ្ទាត់អ្នកប្រើ (ក្រយៅដៃ/មុខ)', create && create.uv === 'required');
        ok('ចង rp ទៅ hostname ពិត', create && create.rpId === 'app.example.com');
        ok('UI ប្តូរទៅ «បើក»', view(e).biometricToggleText === 'បើក', view(e).biometricToggleText);
        ok('កុងតាក់ក្នុងម៉ឺនុយ «បើក» (is-on)', view(e).biometricToggleOn === true);
        ok('ប៊ូតុងក្នុងប្រអប់ PIN លេចឡើង', view(e).pinBiometricVisible === true);
    }

    console.log('\n=== ដោះសោដោយក្រយៅដៃ/មុខ ជំនួសការវាយ PIN ===');
    {
        const e = makeEnv({ prf: true, storage: { zoew_security_pin_hash: PIN_HASH } });
        await e.sandbox.startBiometricEnrollment(PIN);
        e.log.webauthn.length = 0;
        e.store['zoew_pin_fail_count'] = '3';
        e.sandbox.__rememberedKeys.length = 0;
        const okUnlock = await e.sandbox.runBiometricUnlock();
        ok('⛔ ផ្លូវជីវមាត្រក៏រក្សាសោ Lookup ដែរ (មិនត្រឹមផ្លូវវាយ PIN)',
            e.sandbox.__rememberedKeys.length === 1, e.sandbox.__rememberedKeys);
        ok('ដោះសោបានជោគជ័យ', okUnlock === true);
        ok('ប៊ូតុងស្កេនលែង «កំពុងស្កេន...» ក្រោយចប់', view(e).pinBiometricBusy === false);
        ok('បិទប្រអប់ PIN', e.log.modalsClosed.indexOf('pinModal') !== -1);
        ok('រត់សកម្មភាពគោលដៅ', e.log.target.indexOf('openConfigModal') !== -1);
        ok('⛔ ផ្លូវជីវមាត្រក៏ Login ZTO Palm ឡើងវិញដែរ (ម្តង · ក្រោយសោ PIN មាន)',
            JSON.stringify(e.sandbox.__palmRefreshes) === '[true]', e.sandbox.__palmRefreshes);
        ok('ដោះកូនសោ Lookup API ចេញពី PIN ពិត',
            JSON.stringify(vm.runInContext('lookupSecretKey', e.ctx)) === JSON.stringify({ derivedFrom: PIN }));
        ok('សម្អាតចំនួនវាយខុស', !('zoew_pin_fail_count' in e.store));
        const get = e.log.webauthn.find((w) => w.op === 'get');
        ok('ការស្កេនតម្រូវឲ្យផ្ទៀងផ្ទាត់អ្នកប្រើ', get && get.uv === 'required');
    }

    console.log('\n=== ⛔ ឧបករណ៍គ្មាន PRF ➜ មិនចង (PRF-only · SECURITY-1 ៖ របៀប device ទុកសោក្បែរ PIN ដែលរុំ) ===');
    {
        const e = makeEnv({ prf: false, storage: { zoew_security_pin_hash: PIN_HASH } });
        await e.sandbox.startBiometricEnrollment(PIN);
        ok('⛔ គ្មាន record ក្នុង storage', !('zoew_biometric_unlock_v1' in e.store), e.store['zoew_biometric_unlock_v1']);
        ok('⛔ គ្មាន wrapKey ណាមួយក្នុង storage', JSON.stringify(e.store).indexOf('wrapKey') === -1);
        ok('ប្រាប់អ្នកប្រើឲ្យប្រើ PIN', e.log.toasts.some((t) => /PRF/.test(t) && /PIN/.test(t)), e.log.toasts);
        ok('ដោះសោដោយជីវមាត្រមិនបាន (គ្មានការចង)', (await e.sandbox.runBiometricUnlock()) === false);
    }

    console.log('\n=== ផ្លូវបរាជ័យ ===');
    {
        const e = makeEnv({ prf: true, storage: { zoew_security_pin_hash: PIN_HASH } });
        await e.sandbox.startBiometricEnrollment(PIN);
        e.store['zoew_security_pin_hash'] = 'pbkdf2:' + crypto.createHash('sha256').update('v2999999').digest('hex');
        const res = await e.sandbox.runBiometricUnlock();
        ok('ប្តូរ PIN ➜ ការចងចាស់មិនដោះសោបានទេ', res === false);
        ok('ហើយលុបការចងចាស់ចោល', !('zoew_biometric_unlock_v1' in e.store));
        ok('ប្រាប់អ្នកប្រើឲ្យបើកឡើងវិញ',
            e.log.toasts.some((t) => t.indexOf('លែងត្រូវនឹង PIN') !== -1), e.log.toasts);
    }
    {
        const e = makeEnv({ prf: true, storage: { zoew_security_pin_hash: PIN_HASH } });
        await e.sandbox.startBiometricEnrollment(PIN);
        e.store['zoew_pin_lockout_until'] = String(Date.now() + 60000);
        e.log.webauthn.length = 0;
        const res = await e.sandbox.runBiometricUnlock();
        ok('កំពុងជាប់សោ ➜ មិនស្កេនទេ', res === false && e.log.webauthn.length === 0);
    }
    {
        const e = makeEnv({ prf: true, getFails: true, storage: { zoew_security_pin_hash: PIN_HASH } });
        e.store['zoew_biometric_unlock_v1'] = JSON.stringify({
            mode: 'prf', credentialId: 'AQID', wrapped: { iv: 'AAAA', data: 'AAAA' }
        });
        const res = await e.sandbox.runBiometricUnlock();
        ok('អ្នកប្រើបោះបង់ការស្កេន ➜ ត្រឡប់ false មិន throw', res === false);
        ok('ការចងនៅដដែល (មិនលុបព្រោះបោះបង់)', 'zoew_biometric_unlock_v1' in e.store);
    }
    {
        const e = makeEnv({ platform: false, storage: { zoew_security_pin_hash: PIN_HASH } });
        await e.sandbox.startBiometricEnrollment(PIN);
        ok('ឧបករណ៍មិនគាំទ្រ ➜ ប្រាប់ ហើយមិនរក្សាទុក',
            !('zoew_biometric_unlock_v1' in e.store) && e.log.alerts.length === 1, e.log.alerts);
    }
    {
        const e = makeEnv({ secure: false, storage: { zoew_security_pin_hash: PIN_HASH } });
        ok('គ្មាន HTTPS ➜ រាយថាមិនអាចប្រើបាន', (await e.sandbox.biometricPlatformAvailable()) === false);
    }
    {
        const e = makeEnv({ prf: true, storage: { zoew_security_pin_hash: PIN_HASH } });
        await e.sandbox.startBiometricEnrollment('');
        ok('គ្មាន PIN ផ្ទៀងផ្ទាត់ ➜ មិនចង', !('zoew_biometric_unlock_v1' in e.store));
    }

    console.log('\n=== កំណត់ត្រាខូច/ត្រូវគេកែ ===');
    {
        const e = makeEnv({ prf: true, storage: { zoew_security_pin_hash: PIN_HASH } });
        ['not json', '{}', JSON.stringify({ mode: 'prf' }),
         JSON.stringify({ mode: 'evil', credentialId: 'AQID', wrapped: { iv: 'a', data: 'b' } }),
         JSON.stringify({ mode: 'device', credentialId: 'AQID', wrapped: { iv: 'a', data: 'b' } }),
         JSON.stringify({ mode: 'device', credentialId: 'AQID', wrapKey: 'AAAA', wrapped: { iv: 'a', data: 'b' } })].forEach((bad) => {
            e.store['zoew_biometric_unlock_v1'] = bad;
            ok('កំណត់ត្រាមិនត្រឹមត្រូវ ➜ ចាត់ទុកជាបិទ: ' + bad.slice(0, 34), e.sandbox.isBiometricEnabled() === false);
        });
    }

    console.log('\n=== ការបិទពីម៉ឺនុយការកំណត់ ===');
    {
        const e = makeEnv({ prf: true, storage: { zoew_security_pin_hash: PIN_HASH } });
        await e.sandbox.startBiometricEnrollment(PIN);
        await e.sandbox.toggleBiometricUnlock();
        ok('បិទ ➜ សួរម្តងក្នុងផ្ទាំងរបស់ App', e.log.asked.length === 1, e.log.asked);
        ok('បិទ ➜ លុបការចង', !('zoew_biometric_unlock_v1' in e.store));
        ok('UI ត្រឡប់ទៅ «បិទ»', view(e).biometricToggleText === 'បិទ', view(e).biometricToggleText);
        ok('កុងតាក់ក្នុងម៉ឺនុយលែង «បើក»', view(e).biometricToggleOn === false);
        ok('ប៊ូតុងក្នុងប្រអប់ PIN លាក់វិញ', view(e).pinBiometricVisible === false);
    }
    {
        const e = makeEnv({ prf: true, askAnswer: false, storage: { zoew_security_pin_hash: PIN_HASH } });
        await e.sandbox.startBiometricEnrollment(PIN);
        await e.sandbox.toggleBiometricUnlock();
        ok('⛔ «ត្រឡប់ក្រោយ» ➜ ការចង និងកុងតាក់នៅដដែល', e.log.asked.length === 1 && 'zoew_biometric_unlock_v1' in e.store && view(e).biometricToggleOn === true, e.log.asked);
    }
    {
        const e = makeEnv({ prf: true, storage: { zoew_security_pin_hash: PIN_HASH } });
        await e.sandbox.toggleBiometricUnlock();
        ok('បើក ➜ គ្មានសំណួរបិទ', e.log.asked.length === 0, e.log.asked);
        ok('បើកពីម៉ឺនុយ ➜ សុំ PIN មុនជានិច្ច', e.log.target.indexOf('requestPin:biometric') !== -1, e.log.target);
        ok('ហើយគោលដៅក្រោយ PIN គឺការចងជីវមាត្រ',
            e.log.pendingTarget === vm.runInContext('startBiometricEnrollment', e.ctx));
    }
    {
        const e = makeEnv({ platform: false, storage: { zoew_security_pin_hash: PIN_HASH } });
        await e.sandbox.initBiometricUi();
        ok('ឧបករណ៍មិនគាំទ្រ ➜ ម៉ឺនុយបង្ហាញ «មិនគាំទ្រ»', view(e).biometricToggleText === 'មិនគាំទ្រ',
            view(e).biometricToggleText);
        ok('ឧបករណ៍មិនគាំទ្រ ➜ កុងតាក់ទទួល is-unsupported', view(e).biometricUnsupported === true);
    }

    console.log('\n=== ការតភ្ជាប់ក្នុង JSX (ZoeW/src/app) និង ZoeW/src/styles/*.css ===');
    {
        const html = fs.readFileSync(path.join(ROOT, 'ZoeW', 'index.html'), 'utf8');
        const css = fs.readFileSync(path.join(ROOT, 'ZoeW', 'style.css'), 'utf8');
        ok('ម៉ឺនុយការកំណត់មានប៊ូតុងបើក/បិទជីវមាត្រ', html.indexOf('id="biometricToggleBtn"') !== -1);
        ok('ប្រអប់ PIN មានប៊ូតុងស្កេន', html.indexOf('id="pinBiometricBtn"') !== -1);
        // ⛔ ការអះអាងចាស់រាប់ **ចម្ងាយជាតួអក្សរ** (`{0,200}`) ➜ វាជា
        // កាលបរិច្ឆេទផុតកំណត់ ៖ ការបន្ថែមធាតុណាមួយចូលជើងទំព័រ ធ្វើឲ្យវាធ្លាក់
        // ខណៈការធានា («កំណែឈរក្នុងជើងទំព័រ») នៅដដែល។ ការវាស់ត្រូវជា
        // **ការផ្ទុកតាមរចនាសម្ព័ន្ធ** ៖ ស្រង់ប្លុក `.drawer-foot` ចេញតាមការ
        // រាប់ជម្រៅ រួចសួរថាធាតុនោះឈរ **ខាងក្នុង** ឬអត់ — វាតឹងជាងចម្ងាយ
        // ព្រោះចម្ងាយឆ្លងកាត់បាន សូម្បីធាតុនោះឈរ *ក្រៅ* ប្លុកក៏ដោយ។
        const footAt = html.indexOf('<div class="drawer-foot">');
        let footBlock = '';
        if (footAt !== -1) {
            let depth = 0;
            for (let i = footAt; i < html.length; i++) {
                if (html.startsWith('<div', i)) depth++;
                else if (html.startsWith('</div>', i)) {
                    depth--;
                    if (depth === 0) { footBlock = html.slice(footAt, i + 6); break; }
                }
            }
        }
        ok('ជាន់អប្បបរមា ៖ ស្រង់ប្លុក `.drawer-foot` ចេញបាន',
            footBlock.length > 0 && footBlock.length < html.length, footBlock.length);
        ok('ម៉ឺនុយការកំណត់បង្ហាញកំណែ App នៅខាងក្រោម',
            footBlock.indexOf('data-app-version') !== -1);
        ok('⛔ ប៊ូតុង ចូល/ចាកចេញ ឈរក្នុងជើងទំព័រដដែល មិនមែនក្នុងបញ្ជី',
            footBlock.indexOf('id="navAuthBtn"') !== -1
            && html.indexOf('<div class="drawer-body">') < footAt
            && html.slice(html.indexOf('<div class="drawer-body">'), footAt).indexOf('id="navAuthBtn"') === -1);
        ok('ZoeW/src/styles/*.css មានច្បាប់ .drawer-foot', /\.drawer-foot\s*\{/.test(css));
        ok('ZoeW/src/styles/*.css មានច្បាប់ .btn-biometric', /\.btn-biometric\s*\{/.test(css));
        ok('ZoeW/src/styles/*.css មានច្បាប់ .drawer-toggle-state', /\.drawer-toggle-state\s*\{/.test(css));
    }

    console.log('\n' + (fail === 0 ? '✅ ជោគជ័យ ' + pass : '❌ ធ្លាក់ ' + fail + ' (ជោគជ័យ ' + pass + ')'));
    process.exit(fail === 0 ? 0 : 1);
})();
