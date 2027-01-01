'use strict';
// ⛔ ការពារ «បៃតងក្លែងក្លាយ» ៖ checker ដែល sandbox `vm` របស់វាខ្វះឈ្មោះពិតរបស់ App ត្រូវ **ធ្លាក់**។
//
// កូដ App លេប `ReferenceError` ក្នុង `catch` របស់វា ➜ ការវាស់ឈប់ត្រឹមនោះ តែ checker នៅបៃតង។ ម៉ូឌុលនេះមើលតាម V8 inspector
// (thread ដាច់ដោយឡែក) រាល់ `ReferenceError` ដែលកើតពិត ទោះអ្នកណាលេបវា។ ពេល checker ចប់ បើឈ្មោះដែលខ្វះជាឈ្មោះរបស់ App
// (`appNames()`) ➜ FAIL ហើយ exit 1។ ដំណោះស្រាយ ៖ `completeSandbox(ctx, ROOT)` (`app-sandbox.cjs`) ឬបន្ថែម declaration ពិត។
//
// ⛔ មិនរាប់ ៖ ឈ្មោះបរិស្ថាន (`window` · `crypto` …) · ការសាកផ្ទុក declaration កម្រិតកំពូលរបស់ checker ខ្លួនឯង (គ្មាន function ណា
//    កំពុងរត់) ➜ បើកូដ App ត្រូវការវាពិត វានឹងត្រូវចាប់ពេលហៅ។
// ⛔ បើកដោយ `runall-exit-guard.cjs` តែម្នាក់គត់ (job `node` គ្រប់មួយរបស់ `run-all.sh`)។
const path = require('path');
const { Worker, MessageChannel, receiveMessageOnPort } = require('worker_threads');

const START_MS = 20000;
const STOP_MS = 5000;
const SHOWN_MAX = 12;

// ⛔ អ្នកមើលមិនត្រូវ `process.exit()` ក្រោយ `session.disconnect()` ៖ thread មេដោះ session ក្រោយ ហើយឆ្លើយត្រឡប់មក thread នេះ។ បើ thread នេះ
//    កំពុងបំផ្លាញផ្នែក inspector របស់វា ➜ Node abort ស្ងាត់ (exit 134) ម្តងៗ ទោះ checker ចប់ត្រឹមត្រូវ។ process មេបិទ thread នេះដោយខ្លួនឯង។
const WATCH = `
const { workerData } = require('node:worker_threads');
const { Session } = require('node:inspector');
const { state, port } = workerData;
const seen = new Map();
const session = new Session();
session.connectToMainThread();
session.on('Debugger.paused', ({ params }) => {
    try {
        const thrown = params.data || {};
        const text = thrown.className === 'ReferenceError' ? String(thrown.description || '').split('\\n')[0] : '';
        const name = (/^ReferenceError: ([^\\s]+) is not defined/.exec(text) || /^ReferenceError: Cannot access '([^']+)' before initialization/.exec(text) || [])[1];
        const top = params.callFrames[0];
        if (name && top && top.scopeChain.some((scope) => scope.type === 'local')) {
            const by = params.callFrames.slice(0, 3).map((frame) => frame.functionName || '(function)').join(' < ');
            seen.set(name, { times: (seen.get(name) || { times: 0 }).times + 1, by: (seen.get(name) || { by }).by });
        }
    } finally { session.post('Debugger.resume'); }
});
session.post('Debugger.enable');
session.post('Debugger.setPauseOnExceptions', { state: 'all' }, () => { Atomics.store(state, 0, 1); });
let reported = false;
setInterval(() => {
    if (reported || Atomics.load(state, 1) !== 1) return;
    reported = true;
    port.postMessage([...seen]);
    session.disconnect();
    Atomics.store(state, 0, 2);
}, 5);
`;

function spinUntil(done, ms) {
    const until = Date.now() + ms;
    while (!done()) if (Date.now() > until) return false;
    return true;
}

function install() {
    const state = new Int32Array(new SharedArrayBuffer(8));
    const { port1, port2 } = new MessageChannel();
    const worker = new Worker(WATCH, { eval: true, execArgv: [], env: {}, stdout: false, stderr: false, workerData: { state, port: port2 }, transferList: [port2] });
    worker.unref();
    port1.unref();
    // ⛔ inspector ឆ្លើយតែពេល main thread កំពុងរត់ ➜ រង់ចាំដោយ loop មិនមែន `Atomics.wait`
    const started = spinUntil(() => Atomics.load(state, 0) !== 0, START_MS);
    process.on('exit', () => {
        Atomics.store(state, 1, 1);
        const stopped = started && spinUntil(() => Atomics.load(state, 0) === 2, STOP_MS);
        const report = stopped ? receiveMessageOnPort(port1) : null;
        const lines = [];
        if (!report) lines.push('  FAIL  missing-name-guard ៖ អ្នកមើល ReferenceError មិនដំណើរការ ➜ មិនអាចបញ្ជាក់ថា checker វាស់ពេញ');
        else if (report.message.length) {
            const names = require('./app-sandbox.cjs').appNames(path.join(__dirname, '../..'));
            const missing = report.message.filter(([name]) => names.has(name));
            if (missing.length) lines.push('  FAIL  missing-name-guard ៖ sandbox ខ្វះឈ្មោះពិតរបស់ App ' + missing.length + ' ➜ ការវាស់ឈប់ពាក់កណ្តាលទីដោយស្ងាត់',
                ...missing.slice(0, SHOWN_MAX).map(([name, { times, by }]) => '         `' + name + '` ×' + times + ' ក្នុង ' + by),
                '         ➜ `completeSandbox(ctx, ROOT)` (tools/audit-tools/app-sandbox.cjs) ឬបន្ថែម declaration ពិតទៅ sandbox');
        }
        if (!lines.length) return;
        process.exitCode = 1;
        try { process.stderr.write('\n' + lines.join('\n') + '\n'); } catch (e) {}
    });
}

module.exports = { install };
