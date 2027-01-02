// ភស្តុតាង ZTO/native ដាច់ពីសោ។ Audit ពេញនៅតែវាស់សោដដែល។
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { shardFiles } from '../slow-files.mjs';

// អ្នកយាម ownership ដែលឈ្មោះមិនបង្ហាញ ZTO/lookup ប៉ុន្តែវាស់ credential និងសំណើដដែល។
const OWNERSHIP_TESTS = new Set([
    '../tools/audit-tools/zoew/tests/app-lock-ownership-fixes.test.ts',
    '../tools/audit-tools/zoew/tests/connection-request-owner.test.ts',
    '../tools/audit-tools/zoew/tests/push-identity-ownership-fixes.test.ts',
    '../tools/audit-tools/zoew/tests/retry-operation-owner.test.ts',
    '../tools/audit-tools/zoew/tests/session-switch-fuzz.test.ts'
]);

export function selectTests(files) {
    return files.filter(file => /\.test\.tsx?$/.test(file)
        && (/(?:zto|native|lookup|palm-sign|scan-evidence-owner-exit)/.test(file) || OWNERSHIP_TESTS.has(file))
        && file !== '../tools/audit-tools/zoew/tests/zto-lock.test.ts').sort();
}

/** `--part=k/n` ៖ run-all រត់ជាផ្នែក ព្រោះបញ្ជីទាំងមូលជិតពិដាន ៣០០ វិនាទី។ គ្មាន `--part` = ទាំងអស់ · ខុសទម្រង់ = ធ្លាក់។ */
export function evidencePart(args) {
    const arg = args.find(one => one.startsWith('--part'));
    if (!arg) return { k: 1, n: 1 };
    const found = /^--part=([1-9]\d*)\/([1-9]\d*)$/.exec(arg);
    assert.ok(found && +found[1] <= +found[2], '--part ត្រូវជា k/n');
    return { k: +found[1], n: +found[2] };
}

export const filesOfPart = (files, { k, n }) => n === 1 ? files : shardFiles(files, n)[k - 1].sort();

export function validateReport(report, files, root, selected = files) {
    assert.equal(report.success, true, 'Vitest success');
    for (const key of ['numFailedTests', 'numPendingTests', 'numTodoTests']) assert.equal(report[key], 0, key);
    assert.ok(files.length > 0, 'បញ្ជីតេស្តទទេ');
    assert.ok(selected.includes('../tools/audit-tools/zoew/tests/zto-signed-sync.test.tsx'), 'ខ្វះ zto-signed-sync');
    const suites = report.testResults;
    assert.ok(Array.isArray(suites), 'ខ្វះ testResults');
    const names = suites.map(suite => path.relative(root, path.resolve(root, suite.name)).split(path.sep).join('/')).sort();
    assert.deepEqual(names, [...files].sort(), 'ត្រូវវាស់គ្រប់ឯកសារដែលបានជ្រើស ម្តងមួយ');
    let count = 0;
    for (const suite of suites) {
        assert.equal(suite.status, 'passed', suite.name);
        assert.ok(suite.assertionResults.length > 0, `តេស្តទទេ៖ ${suite.name}`);
        for (const assertion of suite.assertionResults) {
            assert.equal(assertion.status, 'passed', suite.name);
            count++;
        }
    }
    assert.equal(report.numTotalTests, count, 'numTotalTests');
    assert.equal(report.numPassedTests, count, 'numPassedTests');
    return { files: files.length, tests: count, pending: 0, todo: 0 };
}

export function requireSuccessfulRun(result) {
    assert.ifError(result.error);
    assert.equal(result.signal ?? null, null, 'Vitest signal');
    assert.equal(result.status, 0, 'Vitest exit');
}

function walk(root, dir) {
    return readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(entry => {
        const file = `${dir}/${entry.name}`;
        return entry.isDirectory() ? walk(root, file) : [file];
    });
}

export function evidenceSourceRoot(repoRoot = process.env.ZOE_REPO_ROOT, scriptUrl = import.meta.url) {
    return repoRoot ? path.resolve(repoRoot, 'ZoeW') : path.resolve(path.dirname(fileURLToPath(scriptUrl)), '../../../../ZoeW');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = 1;
    const root = evidenceSourceRoot();
    const part = evidencePart(process.argv.slice(2));
    const output = path.join(root, 'test-results/zto-ci-evidence', part.n === 1 ? '' : `part-${part.k}-of-${part.n}`);
    mkdirSync(output, { recursive: true });
    // លុបភស្តុតាងចាស់មុនរត់ ដើម្បីមិនយករបាយការណ៍ពីការរត់មុន។
    for (const name of ['vitest.json', 'summary.json', 'selection.json']) rmSync(path.join(output, name), { force: true });
    const selected = selectTests(walk(root, '../tools/audit-tools/zoew/tests'));
    assert.ok(selected.includes('../tools/audit-tools/zoew/tests/zto-signed-sync.test.tsx'), 'ខ្វះ zto-signed-sync');
    const files = filesOfPart(selected, part);
    const selection = { commit: process.env.ZTO_EVIDENCE_SHA || null, part: `${part.k}/${part.n}`, files, excluded: ['../tools/audit-tools/zoew/tests/zto-lock.test.ts'] };
    writeFileSync(path.join(output, 'selection.json'), JSON.stringify(selection, null, 2) + '\n');
    console.log(JSON.stringify(selection, null, 2));
    const result = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--config', '../tools/audit-tools/zoew/vitest.config.mts', ...files,
        '--exclude', '../tools/audit-tools/zoew/tests/zto-lock.test.ts', '--maxWorkers', '2', '--reporter=verbose', '--reporter=json',
        `--outputFile.json=${path.join(output, 'vitest.json')}`], { cwd: root, stdio: 'inherit' });
    requireSuccessfulRun(result);
    const summary = validateReport(JSON.parse(readFileSync(path.join(output, 'vitest.json'), 'utf8')), files, root, selected);
    writeFileSync(path.join(output, 'summary.json'), JSON.stringify({ ...selection, ...summary }, null, 2) + '\n');
    console.log('ZTO/native:', JSON.stringify(summary));
    process.exitCode = 0;
}
