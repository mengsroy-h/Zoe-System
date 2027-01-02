/**
 * ចែកឯកសារតេស្តឲ្យ shard នីមួយៗចំណាយពេលប្រហែលគ្នា ៖ Vitest ចែកតាមចំនួនឯកសារ ➜ ឯកសារយឺតពីរ ឬបីធ្លាក់ចូល shard តែមួយ
 * ហើយ shard នោះលើសពិដាន ២៤០ វិនាទីរបស់ `zoew-suite-test.js`។ ឯកសារថ្មីដែលយឺតលើស ១០ វិនាទី ➜ បន្ថែមពេលវាទីនេះ
 * (ភ្លេច ➜ នៅតែរត់គ្រប់ឯកសារម្តងគត់ គ្រាន់តែ shard មិនស្មើ)។
 */
import { BaseSequencer } from 'vitest/node';
import { secondsOf, shardFiles } from './slow-files.mjs';

export { SLOW_SECONDS, secondsOf, shardFiles } from './slow-files.mjs';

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
