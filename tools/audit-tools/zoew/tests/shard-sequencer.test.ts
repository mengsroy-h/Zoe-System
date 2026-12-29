// @vitest-environment node
/**
 * CI រត់តេស្តកូដ ៦ shard ដាច់គ្នា ៖ រាល់ឯកសារត្រូវរត់ម្តងគត់ · shard ណាមួយមិនយឺតជាងគេឆ្ងាយ
 * (ធ្លាប់លើសពិដាន ២៤០ វិនាទី ព្រោះឯកសារយឺតៗធ្លាក់ចូល shard តែមួយ)។
 */
import path from 'node:path';
import { expect, it } from 'vitest';
import { SLOW_SECONDS, secondsOf, shardFiles } from '../shard-sequencer.mjs';
import { filesOfKind } from '../test-kinds.mjs';

const FILES = filesOfKind(__dirname, 'code') as string[];

it.each([1, 2, 6, 7])('%i shard ➜ រាល់ឯកសារម្តងគត់ · លំដាប់ឯកសារចូលមិនប្តូរលទ្ធផល', (count) => {
    const shards = shardFiles(FILES, count);
    expect(shards).toHaveLength(count);
    expect(shards.flat().sort()).toEqual([...FILES].sort());
    expect(shardFiles([...FILES].reverse(), count)).toEqual(shards);
});

it('៦ shard របស់ CI ➜ shard យឺតជាងគេមិនលើស ៥% នៃមធ្យម', () => {
    const seconds = shardFiles(FILES, 6).map((files: string[]) => files.reduce((sum, file) => sum + secondsOf(file), 0));
    const even = seconds.reduce((sum, one) => sum + one, 0) / 6;
    expect(Math.max(...seconds)).toBeLessThan(even * 1.05);
});

it('រាល់ឈ្មោះក្នុងបញ្ជីពេលវេលា ជាឯកសារដែលមានពិត', () => {
    const names = new Set(FILES.map((file) => path.basename(file)));
    expect(Object.keys(SLOW_SECONDS).filter((name) => !names.has(name))).toEqual([]);
});
