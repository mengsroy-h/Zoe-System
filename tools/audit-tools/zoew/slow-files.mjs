/**
 * ពេលវេលារបស់ឯកសារតេស្តយឺត និងរូបមន្តតែមួយដែលចែកវា ៖ Vitest shard (`shard-sequencer.mjs`) និងផ្នែករបស់ ZTO/native evidence
 * (`scripts/zto-ci-evidence.mjs`)។ គ្មាន Vitest ទីនេះ ➜ tree វាស់ដែលគ្មាន `node_modules` អានវាបាន។
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** វិនាទីដែលវាស់បាន (`slow-seconds.json` · ឯកសារផ្សេងប្រហែល ១ វិនាទី)។ */
export const SLOW_SECONDS = JSON.parse(readFileSync(new URL('./slow-seconds.json', import.meta.url), 'utf8'));

export const secondsOf = (file) => SLOW_SECONDS[path.basename(file)] || 1;

const slowestFirst = (left, right) => secondsOf(right) - secondsOf(left) || (left < right ? -1 : left > right ? 1 : 0);

/** ឯកសារយឺតមុន ចូល shard ដែលស្រាលបំផុត ➜ រាល់ job គណនាលទ្ធផលដូចគ្នា ដោយមិនទាក់ទងគ្នា។ */
export function shardFiles(files, count) {
    const shards = Array.from({ length: count }, () => ({ seconds: 0, files: [] }));
    for (const file of [...files].sort(slowestFirst)) {
        const lightest = shards.reduce((best, shard) => shard.seconds < best.seconds ? shard : best);
        lightest.files.push(file);
        lightest.seconds += secondsOf(file);
    }
    return shards.map((shard) => shard.files);
}
