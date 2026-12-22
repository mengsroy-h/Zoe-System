// ⛔ ម៉ូឌុលរួមរបស់ `run-all.sh` (មិនមែន checker) ៖ **រាយកន្លែងកំហុសទាំងអស់នៅចុងការរត់**។
//
//   node tools/audit-tools/runall-report.cjs <ថត output> <root>
//
// `<ថត output>/places.tsv` ៖ ១ បន្ទាត់/checker ដែលធ្លាក់ ៖ លេខ · script · ស្លាក · សាលក្រម។ output ពេញនៅ `<លេខ>.out`។
//   - terminal ៖ checker ➜ សារដើម ➜ ឯកសារ:បន្ទាត់ នៃកូដ និងតេស្ត (មិនចាំបាច់រកក្នុង log វែង)
//   - GitHub Actions ៖ `::error file=…,line=…::` លើបន្ទាត់កូដ + តារាងក្នុង job summary
// ⛔ មិនប្តូរសាលក្រម ៖ វាអាន output ដែលចប់ហើយប៉ុណ្ណោះ។ output ឯកជន (`emu/import-paired-ci-runner`) មិនត្រូវអានទេ។
// ⛔ បន្ទាត់ណាក៏មិនចាប់ផ្តើមដោយ FAIL · ❌ · SKIP · ok ➜ meta-checker ដែលរត់ run-all មិនច្រឡំវាជាលទ្ធផល។
'use strict';
const fs = require('fs');
const path = require('path');

const PRIVATE_OUTPUT = new Set(['emu/import-paired-ci-runner']);
const FAIL_LINE = /^\s*(?:FAIL\b|\[FAIL\]|\*\*\* FAIL|❌|✗|×)\s*/;
const { SUMMARY_LINE, measuredBy } = require('./source-locator.js');
// អ្នករុំ emulator ប្រាប់ម្តងទៀតថា checker ធ្លាក់ ➜ រាយតែពេលគ្មានសារផ្សេង
const WRAPPER = /^\s*FAIL owned RTDB command;/;
const OTHER_LINE = /^\s*(?:ok\b|PASS\b|SKIP\b|✅|✓|===|---|📍)/;
const NOTE_LINE = /^\s*📍 (កូដ|តេស្ត|ឯកសារ|កន្លែងបោះកំហុស|កូដដែល checker វាស់)\s*៖\s*(.+)$/;
const THROWN_LINE = /^\s*(?:(?:\S+ )?\[?(?:Uncaught )?[A-Z]\w*(?:Error|Exception)\b(?!\.)|(?:Uncaught )?Error: )/;
const FILE_REF = /(?:^|[\s("'`[«·,])((?:\/|(?:\.\.\/)*)[\w.@-]+(?:\/[\w.@-]+)*\.(?:[cm]?[jt]sx?|css|html|sql|json|sh|ya?ml|md|xml|gradle|kt|java|toml|properties|pro|gs|cmd|bat|ps1|txt))(?::(\d+)(?::\d+)?|\((\d+),\d+\))/g;
const NAMED_FILE = /(?:^|[\s("'`«])((?:[\w.@-]+\/)+[\w.@-]+\.[a-z]+)(?![\w:])/g;
// បន្ទាត់លម្អិតក្រោម FAIL ៖ ឯកសារ project ឬឈ្មោះទទេរបស់ tool (`react-view.js`)
const DETAIL_FILE = /(?:^|[\s("'`«])((?:[\w.@-]+\/)*[\w@.-]+\.[a-z]+)(?![\w:])/g;
const DETAIL_LINE = /^\s{4,}(?!at |\/)\S/;
const MAX_ENTRIES = 6;
const MAX_ANNOTATIONS = 10;
const plain = (text) => text.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
const cut = (text, size) => (text.length > size ? text.slice(0, size - 1) + '…' : text);

/** ឯកសារក្នុង project ពិត (មិនមែន build · dependency) ➜ ផ្លូវពី root ឬ null */
function projectFile(root, name) {
    const absolute = path.isAbsolute(name);
    for (const candidate of absolute ? [name] : [path.join(root, name), path.join(root, 'ZoeW', name)]) {
        // checker រត់ពីច្បាប់ចម្លងក្នុង root វាស់ ➜ ឯកសារដើមក្នុង project
        const rel = path.relative(root, candidate).split(path.sep).join('/').replace(/^ZoeW\/dist-audit\/measure-root\//, '');
        if (rel.startsWith('..') || /(?:^|\/)(?:node_modules|dist|dist-audit)\//.test(rel)) continue;
        try { if (fs.statSync(path.join(root, rel)).isFile()) return rel; } catch (e) {}
    }
    return null;
}

function placesIn(root, text) {
    const out = [];
    for (const m of text.matchAll(FILE_REF)) {
        const file = projectFile(root, m[1]);
        if (!file) continue;
        const name = /^(?:\s+([\w$.]+\(\))|:\s*(error TS\d+: .+)$)/.exec(text.slice(m.index + m[0].length));
        out.push({ file, line: Number(m[2] || m[3]), name: name ? cut(name[1] || name[2], 160) : '' });
    }
    return out;
}

/** output របស់ checker មួយ ➜ `[{ message, code, test, measured }]` ៖ កន្លែងប្រាកដ · ការអះអាង · កូដដែល checker វាស់ (មិនប្រាកដ) */
function failuresOf(root, output) {
    const entries = [];
    let entry = null, lintFile = null;
    const add = (list, place) => { if (!list.some((p) => p.file === place.file && p.line === place.line)) list.push(place); };
    const note = (place) => add(place.file.startsWith('tools/audit-tools/') ? entry.test : entry.code, place);
    const open = (message, logged) => { entry = { message: cut(message.trim(), 300), code: [], test: [], measured: [], logged: !!logged }; entries.push(entry); };
    for (const raw of output.split(/\r?\n/)) {
        const line = plain(raw);
        const noted = NOTE_LINE.exec(line);
        if (noted) {
            if (!entry) open('');
            if (noted[1] === 'ឯកសារ') {
                for (const name of noted[2].split(' · ')) { const file = projectFile(root, name.trim()); if (file) add(entry.code, { file, line: 1, name: '', whole: true }); }
                continue;
            }
            const places = noted[2].split(' · ').flatMap((part) => {
                const exact = placesIn(root, ' ' + part);
                const file = exact.length ? null : projectFile(root, part.trim());
                return file ? [{ file, line: 1, name: '', whole: true }] : exact;
            });
            for (const place of places) {
                if (noted[1] === 'កន្លែងបោះកំហុស') entry.code.unshift(place);
                else add(noted[1] === 'តេស្ត' ? entry.test : noted[1] === 'កូដ' ? entry.code : entry.measured, place);
            }
            continue;
        }
        if (FAIL_LINE.test(line) && !SUMMARY_LINE.test(line)) open(line.replace(FAIL_LINE, '').replace(/^(?:[:៖]|[—–-](?=\s))\s*/, ''), WRAPPER.test(line));
        else if (THROWN_LINE.test(line)) {
            if (!entry) open(line, true);
            else if (!entry.message) entry.message = cut(line.trim(), 300);
            else if (!entry.detailed) entry.message = cut(entry.message + ' — ' + line.trim(), 300);
            entry.detailed = true;
        }
        else if (OTHER_LINE.test(line)) { entry = null; continue; }
        else if (entry && entry.message && !entry.logged && !entry.detailed && !entry.detail && DETAIL_LINE.test(line)) {
            entry.detail = line.trim();
            entry.message += ' — ' + cut(entry.detail, 200);
        }
        if (!entry) continue;
        const lint = /^\s*(\/\S+\.[cm]?[jt]sx?)\s*$/.exec(line);
        if (lint) { lintFile = projectFile(root, lint[1]); continue; }
        const lintError = lintFile && /^\s*(\d+):\d+\s+error\s+(.+)$/.exec(line);
        if (lintError) { note({ file: lintFile, line: Number(lintError[1]), name: cut(lintError[2].replace(/\s{2,}/g, ' '), 160) }); continue; }
        for (const place of placesIn(root, line)) note(place);
    }
    // error ឯកឯង (គ្មាន FAIL · គ្មានឯកសារ:បន្ទាត់) ➜ ឯកសារដែលសាររបស់វាប្រាប់ឈ្មោះ
    for (const e of entries) if (e.logged && !e.code.length) {
        for (const m of e.message.matchAll(NAMED_FILE)) { const file = projectFile(root, m[1]); if (file && !file.startsWith('tools/audit-tools/')) add(e.code, { file, line: 1, name: '', whole: true }); }
    }
    // FAIL គ្មានកន្លែងប្រាកដ ➜ ឯកសារដែលបន្ទាត់លម្អិតប្រាប់ឈ្មោះ
    for (const e of entries) if (e.detail && !e.code.length) {
        for (const m of e.detail.matchAll(DETAIL_FILE)) {
            const file = m[1].includes('/') ? projectFile(root, m[1]) : /\.[cm]?js$/.test(m[1]) ? projectFile(root, 'tools/audit-tools/' + m[1]) : null;
            if (file) add(e.code, { file, line: 1, name: '', whole: true });
        }
    }
    // App អាចកត់ត្រា error ដែលរំពឹងទុក ➜ សារ FAIL របស់ checker មកមុន ហើយ error គ្មានកន្លែងមិនត្រូវរាយ
    const failed = entries.filter((e) => !e.logged);
    const ordered = failed.concat(entries.filter((e) => e.logged && (!failed.length || e.code.length || e.test.length)));
    const seen = new Set();
    return ordered.filter((e) => {
        delete e.detailed;
        delete e.logged;
        delete e.detail;
        const key = JSON.stringify(e);
        if (seen.has(key) || (!e.message && !e.code.length && !e.test.length)) return false;
        seen.add(key);
        return true;
    });
}

const placeText = (p) => p.file + (p.whole ? '' : ':' + p.line) + (p.name ? ' ' + p.name : '');
const scriptFile = (root, id) => ['.js', '.mjs', '.cjs', ''].map((ext) => 'tools/audit-tools/' + id + ext).find((rel) => projectFile(root, rel)) || null;

/** checker ដែលធ្លាក់មួយ ➜ ទិន្នន័យរបាយការណ៍ */
function report(root, directory, row) {
    const [index, id, label, verdict] = row;
    const item = { id, label, verdict: verdict.replace(/\*\*\*/g, '').replace(/^\s*FAIL\s*/, '').trim(), script: scriptFile(root, id), failures: [] };
    if (PRIVATE_OUTPUT.has(id)) { item.verdict = 'output ឯកជន ៖ មើលសេចក្តីសង្ខេបខាងលើ'; return item; }
    let output = '';
    try { output = fs.readFileSync(path.join(directory, index + '.out'), 'utf8'); } catch (e) {}
    item.failures = failuresOf(root, output);
    for (const f of item.failures) f.test.sort((a, b) => (b.file === item.script) - (a.file === item.script));
    if (!item.failures.length) {
        const last = output.split(/\r?\n/).map((line) => plain(line).trim()).filter(Boolean).pop();
        if (last) item.failures.push({ message: 'បន្ទាត់ចុងក្រោយ ៖ ' + cut(last, 240), code: [], test: [], measured: [] });
    }
    // `node --test` មិនបោះពុម្ព FAIL ➜ គ្មាន 📍 ➜ យ៉ាងហោចឯកសារដែល checker បើក
    if (item.script && item.failures.length && !item.failures.some((f) => f.code.length || f.measured.length)) {
        try { item.failures[0].measured = measuredBy(root, item.script, (item.failures[0].test.find((place) => place.file === item.script) || {}).line).map((file) => ({ file, line: 1, name: '', whole: true })); } catch (e) {}
    }
    return item;
}

function terminal(items) {
    const out = ['   📍 កន្លែងកំហុស ៖'];
    for (const item of items) {
        out.push('      ▸ ' + item.label + (item.verdict ? '  ' + item.verdict : ''));
        for (const f of item.failures.slice(0, MAX_ENTRIES)) {
            out.push('          • ' + (f.message || item.label));
            if (f.code.length) out.push('              កូដ   ៖ ' + f.code.slice(0, 3).map(placeText).join(' · '));
            else if (f.measured.length) out.push('              កូដដែល checker វាស់ ៖ ' + f.measured.slice(0, 3).map(placeText).join(' · '));
            if (f.test.length) out.push('              តេស្ត ៖ ' + f.test.slice(0, 2).map(placeText).join(' · '));
        }
        if (item.failures.length > MAX_ENTRIES) out.push('          … ទៀត ' + (item.failures.length - MAX_ENTRIES) + ' (មើល output ពេញខាងលើ)');
        if (!item.failures.some((f) => f.code.length || f.test.length) && item.script) out.push('              តេស្ត ៖ ' + item.script);
    }
    return out;
}

const escapeData = (text) => text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProperty = (text) => escapeData(text).replace(/:/g, '%3A').replace(/,/g, '%2C');
function annotations(items) {
    return items.slice(0, MAX_ANNOTATIONS).map((item) => {
        const first = item.failures.find((f) => f.code.length) || item.failures.find((f) => f.test.length) || item.failures[0];
        const place = first && (first.code[0] || first.test[0]) || (item.script ? { file: item.script, line: 1 } : null);
        const body = item.failures.slice(0, 3).map((f) => [f.message, ...f.code.slice(0, 2).map((p) => 'កូដ ៖ ' + placeText(p)),
            ...(f.code.length ? [] : f.measured.slice(0, 3)).map((p) => 'កូដដែល checker វាស់ ៖ ' + placeText(p)),
            ...f.test.slice(0, 1).map((p) => 'តេស្ត ៖ ' + placeText(p))].filter(Boolean).join('\n')).join('\n') || item.verdict || item.label;
        return '::error ' + (place ? 'file=' + escapeProperty(place.file) + ',line=' + place.line + ',' : '')
            + 'title=' + escapeProperty(item.label) + '::' + escapeData(body);
    });
}

function markdown(items, env) {
    const base = env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_SHA
        ? env.GITHUB_SERVER_URL + '/' + env.GITHUB_REPOSITORY + '/blob/' + env.GITHUB_SHA + '/' : null;
    const cell = (text, size) => cut(text, size || 240).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\\`*_|[\]]/g, '\\$&').replace(/\s*\n\s*/g, ' ');
    const link = (p) => {
        const text = '`' + p.file + (p.whole ? '' : ':' + p.line) + '`';
        return (base ? '[' + text + '](' + base + encodeURI(p.file) + (p.whole ? '' : '#L' + p.line) + ')' : text) + (p.name ? ' `' + p.name + '`' : '');
    };
    const out = ['### 📍 កន្លែងកំហុស' + (env.RUNALL_SHARD ? ' — ផ្នែក ' + env.RUNALL_SHARD : ''), '', '| Checker | សារ | កូដ | តេស្ត |', '|---|---|---|---|'];
    for (const item of items) {
        const rows = item.failures.length ? item.failures.slice(0, MAX_ENTRIES) : [{ message: item.verdict, code: [], test: [], measured: [] }];
        rows.forEach((f, i) => {
            const test = f.test.length ? f.test.slice(0, 2).map(link).join('<br>') : item.script ? '`' + item.script + '`' : '';
            out.push('| ' + (i ? '' : '**' + cell(item.label) + '**') + ' | ' + cell(f.message || item.verdict, 420) + ' | ' + (f.code.length ? f.code.slice(0, 3).map(link).join('<br>') : f.measured.slice(0, 3).map((p) => link(p) + ' (កូដដែល checker វាស់)').join('<br>')) + ' | ' + test + ' |');
        });
    }
    return out.join('\n') + '\n\n';
}

function main(directory, root, env) {
    const rows = fs.readFileSync(path.join(directory, 'places.tsv'), 'utf8').split('\n').filter(Boolean).map((line) => line.split('\t'));
    const items = rows.map((row) => report(root, directory, row));
    if (!items.length) return;
    console.log(terminal(items).join('\n'));
    if (env.GITHUB_ACTIONS === 'true') console.log(annotations(items).join('\n'));
    if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, markdown(items, env));
}

module.exports = { failuresOf, report, terminal, annotations, markdown };
if (require.main === module) main(path.resolve(process.argv[2]), fs.realpathSync(process.argv[3] || '.'), process.env);
