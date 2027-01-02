import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { evidencePart, filesOfPart, selectTests, validateReport, requireSuccessfulRun, evidenceSourceRoot } from '../zto-ci-evidence.mjs';

const files = ['../tools/audit-tools/zoew/tests/native/zto-cors.test.ts', '../tools/audit-tools/zoew/tests/zto-signed-sync.test.tsx'];
function report() {
    return {
        success: true, numTotalTests: 2, numPassedTests: 2, numFailedTests: 0,
        numPendingTests: 0, numTodoTests: 0,
        testResults: files.map(name => ({ name, status: 'passed', assertionResults: [{ status: 'passed' }] }))
    };
}
test('ជ្រើស ZTO និង native ទាំងអស់ ដកតែសោ', () => {
    assert.deepEqual(selectTests([...files, '../tools/audit-tools/zoew/tests/zto-lock.test.ts', '../tools/audit-tools/zoew/tests/plain.test.ts',
        '../tools/audit-tools/zoew/tests/ledger-native-retry.test.ts', '../tools/audit-tools/zoew/tests/native/platform.test.ts', '../tools/audit-tools/zoew/tests/zto-helper.ts', '../tools/audit-tools/zoew/tests/audit-lookup-retry-session.test.ts', '../tools/audit-tools/zoew/tests/retry-operation-owner.test.ts']),
    ['../tools/audit-tools/zoew/tests/audit-lookup-retry-session.test.ts', '../tools/audit-tools/zoew/tests/ledger-native-retry.test.ts', '../tools/audit-tools/zoew/tests/native/platform.test.ts', files[0], '../tools/audit-tools/zoew/tests/retry-operation-owner.test.ts', files[1]]);
});
test('មិនខកខាន Palm Sign និងអ្នកយាមម្ចាស់សំណើ ទោះឈ្មោះគ្មាន ZTO', () => {
    const ownership = [
        '../tools/audit-tools/zoew/tests/app-lock-ownership-fixes.test.ts',
        '../tools/audit-tools/zoew/tests/connection-request-owner.test.ts',
        '../tools/audit-tools/zoew/tests/palm-sign-outbox-status-requestid.test.ts',
        '../tools/audit-tools/zoew/tests/palm-sign-outbox.test.tsx',
        '../tools/audit-tools/zoew/tests/palm-sign-reservation.test.ts',
        '../tools/audit-tools/zoew/tests/push-identity-ownership-fixes.test.ts',
        '../tools/audit-tools/zoew/tests/scan-evidence-owner-exit-provable.test.ts',
        '../tools/audit-tools/zoew/tests/scan-evidence-owner-exit.test.tsx',
        '../tools/audit-tools/zoew/tests/session-switch-fuzz.test.ts'
    ];
    assert.deepEqual(selectTests([...ownership].reverse().concat('../tools/audit-tools/zoew/tests/palm-sign-helper.ts')), ownership);
});
test('ទទួលតែរបាយការណ៍ពេញ និងបៃតង', () => {
    assert.deepEqual(validateReport(report(), files, process.cwd()), { files: 2, tests: 2, pending: 0, todo: 0 });
});
// សារនៃការបដិសេធបញ្ជាក់ថាការពិនិត្យនោះឯងជាអ្នកទប់ មិនមែនការពិនិត្យផ្សេងដែលធ្លាក់ដោយចៃដន្យ។
for (const [label, reason, mutate] of [
    ['failed', /Vitest success/, r => { r.success = false; }],
    ['failed count', /numFailedTests/, r => { r.numFailedTests = 1; }],
    ['pending', /numPendingTests/, r => { r.numPendingTests = 1; }],
    ['todo', /numTodoTests/, r => { r.numTodoTests = 1; }],
    ['no results', /ខ្វះ testResults/, r => { delete r.testResults; }],
    ['empty', /គ្រប់ឯកសារ/, r => { r.testResults = []; }],
    ['missing', /គ្រប់ឯកសារ/, r => { r.testResults.pop(); }],
    ['duplicate', /គ្រប់ឯកសារ/, r => { r.testResults[1].name = r.testResults[0].name; }],
    ['unexpected', /គ្រប់ឯកសារ/, r => { r.testResults[1].name = '../tools/audit-tools/zoew/tests/zto-lock.test.ts'; }],
    ['skipped assertion', /zto-cors/, r => { r.testResults[0].assertionResults[0].status = 'pending'; }],
    ['empty suite', /តេស្តទទេ/, r => { r.testResults[0].assertionResults = []; }],
    ['failed suite', /zto-cors/, r => { r.testResults[0].status = 'failed'; }],
    ['wrong count', /numTotalTests/, r => { r.numTotalTests = 3; }],
    ['wrong passed count', /numPassedTests/, r => { r.numPassedTests = 1; }],
    ['missing count', /numTodoTests/, r => { delete r.numTodoTests; }]
]) test(`បដិសេធ ${label}`, () => {
    const r = report(); mutate(r);
    assert.throws(() => validateReport(r, files, process.cwd()), (error) => reason.test(error.message));
});
test('បញ្ជីតេស្តទទេ ឬខ្វះ zto-signed-sync មិនមែនជាភស្តុតាង ទោះរបាយការណ៍ស៊ីគ្នា', () => {
    const only = (list) => ({ ...report(), numTotalTests: list.length, numPassedTests: list.length, testResults: report().testResults.filter(suite => list.includes(suite.name)) });
    assert.throws(() => validateReport(only([]), [], process.cwd()), /បញ្ជីតេស្តទទេ/);
    assert.throws(() => validateReport(only([files[0]]), [files[0]], process.cwd()), /ខ្វះ zto-signed-sync/);
});
test('--part ៖ គ្រប់ឯកសារម្តងគត់ · ទម្រង់ខុសធ្លាក់ · ផ្នែកដែលគ្មាន zto-signed-sync នៅវាស់បាន តែបញ្ជីពេញត្រូវមានវា', () => {
    const many = Array.from({ length: 31 }, (_, i) => `../tools/audit-tools/zoew/tests/zto-file-${i}.test.ts`).concat(files).sort();
    for (const n of [1, 2, 3]) {
        const parts = Array.from({ length: n }, (_, i) => filesOfPart(many, { k: i + 1, n }));
        assert.ok(parts.every(part => part.length > 0));
        assert.deepEqual(parts.flat().sort(), many);
    }
    assert.deepEqual(evidencePart([]), { k: 1, n: 1 });
    assert.deepEqual(evidencePart(['--part=2/2']), { k: 2, n: 2 });
    for (const wrong of ['--part', '--part=', '--part=0/2', '--part=3/2', '--part=1/0', '--part=1/2x', '--part=a/b']) assert.throws(() => evidencePart([wrong]), /--part/);
    const half = { ...report(), numTotalTests: 1, numPassedTests: 1, testResults: report().testResults.slice(0, 1) };
    assert.deepEqual(validateReport(half, [files[0]], process.cwd(), files), { files: 1, tests: 1, pending: 0, todo: 0 });
    assert.throws(() => validateReport(half, [files[0]], process.cwd(), [files[0]]), /ខ្វះ zto-signed-sync/);
    assert.throws(() => validateReport(half, files, process.cwd(), files), /គ្រប់ឯកសារ/);
});
test('របាយការណ៍បៃតងមិនអាចលាក់ exit ខុស ឬ signal', () => {
    assert.doesNotThrow(() => requireSuccessfulRun({ status: 0, signal: null }));
    for (const result of [{ status: 1 }, { status: null, signal: 'SIGTERM' }, { status: 0, signal: 'SIGTERM' }, { status: 0, error: new Error('spawn') }]) {
        assert.throws(() => requireSuccessfulRun(result));
    }
});


test('root វាស់ត្រូវប្រើប្រភព repo ពិត មិនយក tree វាស់ជាប្រភព Vitest', () => {
    const script = pathToFileURL(path.resolve('synthetic/measure-root/tools/audit-tools/zoew/scripts/zto-ci-evidence.mjs'));
    assert.equal(evidenceSourceRoot('synthetic/source', script), path.resolve('synthetic/source/ZoeW'));
    assert.equal(evidenceSourceRoot('', script), path.resolve('synthetic/measure-root/ZoeW'));
});


test('CLI ពិតរក្សា exit 1 រហូតដល់ child និងរបាយការណ៍ត្រូវទាំងពីរ', () => {
    const source = readFileSync(new URL('../zto-ci-evidence.mjs', import.meta.url), 'utf8');
    const marker = "if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {";
    assert.ok(source.includes(marker));
    const body = source.slice(source.indexOf(marker) + marker.length).replace(/}\s*$/, '');
    for (const [childStatus, validReport] of [[0, true], [1, true], [0, false]]) {
        const writes = [];
        const fakeProcess = { env: {}, argv: ['node', 'evidence'], execPath: 'synthetic-node', exitCode: 86 };
        const data = report();
        if (!validReport) data.success = false;
        const context = { path, assert, JSON, process: fakeProcess, console: { log() {} }, evidenceSourceRoot: () => '/synthetic/source/ZoeW',
            mkdirSync() {}, rmSync() {}, walk: () => files, evidencePart, filesOfPart, selectTests, requireSuccessfulRun, validateReport,
            spawnSync: () => ({ status: childStatus, signal: null }), readFileSync: () => JSON.stringify(data),
            writeFileSync: (file) => writes.push(file) };
        if (childStatus === 0 && validReport) {
            runInNewContext(body, context);
            assert.equal(fakeProcess.exitCode, 0);
            assert.ok(writes.some(file => file.endsWith('/summary.json')));
        } else {
            assert.throws(() => runInNewContext(body, context));
            assert.equal(fakeProcess.exitCode, 1);
            assert.equal(writes.some(file => file.endsWith('/summary.json')), false);
        }
    }
});
