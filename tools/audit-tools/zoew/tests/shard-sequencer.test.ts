// @vitest-environment node
/**
 * CI រត់តេស្តកូដជា shard ដាច់គ្នា (ចំនួនអានពី `zoew-suite-test.js`) ៖ រាល់ឯកសារត្រូវរត់ម្តងគត់ · shard ណាមួយមិនយឺតជាងគេឆ្ងាយ
 * (ធ្លាប់លើសពិដាន ២៤០ វិនាទី ព្រោះឯកសារយឺតៗធ្លាក់ចូល shard តែមួយ)។
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { SLOW_SECONDS, secondsOf, shardFiles } from '../shard-sequencer.mjs';
import { filesOfKind } from '../test-kinds.mjs';

const FILES = filesOfKind(__dirname, 'code') as string[];
const SUITE = readFileSync(path.join(__dirname, '../../zoew-suite-test.js'), 'utf8');
const COUNT = Number(/\['code', '1\/(\d+)'\]/.exec(SUITE)?.[1]);
const CEILING = Number(/ZOEWSUITE_STEP_TIMEOUT_MS \|\| (\d+)/.exec(SUITE)?.[1]) / 1000;
// វាស់លើម៉ាស៊ីន ៤ CPU យឺត ៖ ១២២ ឯកសារ · តេស្ត ៥៤៧ វិ. · ពេលរត់ ២៤៣ វិ. ➜ បើក worker និង import ៣.៤ វិ./ឯកសារ (A1117)
const FILE_START_SECONDS = 3.4;
const WORKERS = 4;
const wallSeconds = (files: string[]) => files.reduce((sum, file) => sum + secondsOf(file) + FILE_START_SECONDS, 0) / WORKERS;

it.each([1, 2, 6, COUNT])('%i shard ➜ រាល់ឯកសារម្តងគត់ · លំដាប់ឯកសារចូលមិនប្តូរលទ្ធផល', (count) => {
    const shards = shardFiles(FILES, count);
    expect(shards).toHaveLength(count);
    expect(shards.flat().sort()).toEqual([...FILES].sort());
    expect(shardFiles([...FILES].reverse(), count)).toEqual(shards);
});

it('A1117 ៖ ម៉ាស៊ីនយឺតនៅតែរត់ shard នីមួយៗចប់មុនពិដានយ៉ាងតិច ១៥% ➜ លើស = បន្ថែម shard ⛔ មិនដំឡើងពិដាន', () => {
    expect(CEILING).toBe(240);
    expect(Math.max(...shardFiles(FILES, COUNT).map(wallSeconds))).toBeLessThan(CEILING * 0.85);
});

it('shard របស់ CI ➜ shard យឺតជាងគេមិនលើស ៥% នៃមធ្យម', () => {
    const seconds = shardFiles(FILES, COUNT).map((files: string[]) => files.reduce((sum, file) => sum + secondsOf(file), 0));
    const even = seconds.reduce((sum, one) => sum + one, 0) / COUNT;
    expect(Math.max(...seconds)).toBeLessThan(even * 1.05);
});

it('រាល់ឈ្មោះក្នុងបញ្ជីពេលវេលា ជាឯកសារដែលមានពិត', () => {
    const names = new Set(FILES.map((file) => path.basename(file)));
    expect(Object.keys(SLOW_SECONDS).filter((name) => !names.has(name))).toEqual([]);
});
