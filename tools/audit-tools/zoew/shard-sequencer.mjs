/**
 * ចែកឯកសារតេស្តឲ្យ shard នីមួយៗចំណាយពេលប្រហែលគ្នា ៖ Vitest ចែកតាមចំនួនឯកសារ ➜ ឯកសារយឺតពីរ ឬបីធ្លាក់ចូល shard តែមួយ
 * ហើយ shard នោះលើសពិដាន ២៤០ វិនាទីរបស់ `zoew-suite-test.js`។ ឯកសារថ្មីដែលយឺតលើស ១០ វិនាទី ➜ បន្ថែមពេលវាទីនេះ
 * (ភ្លេច ➜ នៅតែរត់គ្រប់ឯកសារម្តងគត់ គ្រាន់តែ shard មិនស្មើ)។
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { BaseSequencer } from 'vitest/node';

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

export class SlowestFirstSequencer extends BaseSequencer {
    async shard(specs) {
        const { index, count } = this.ctx.config.shard;
        const mine = new Set(shardFiles(specs.map((spec) => spec.moduleId), count)[index - 1]);
        return specs.filter((spec) => mine.has(spec.moduleId));
    }

    async sort(specs) {
        return (await super.sort(specs)).sort((left, right) => secondsOf(right.moduleId) - secondsOf(left.moduleId));
    }
}
