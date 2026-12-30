/**
 * ចែកឯកសារតេស្តឲ្យ shard នីមួយៗចំណាយពេលប្រហែលគ្នា ៖ Vitest ចែកតាមចំនួនឯកសារ ➜ ឯកសារយឺតពីរ ឬបីធ្លាក់ចូល shard តែមួយ
 * ហើយ shard នោះលើសពិដាន ២៤០ វិនាទីរបស់ `zoew-suite-test.js`។ ឯកសារថ្មីដែលយឺតលើស ១០ វិនាទី ➜ បន្ថែមពេលវាទីនេះ
 * (ភ្លេច ➜ នៅតែរត់គ្រប់ឯកសារម្តងគត់ គ្រាន់តែ shard មិនស្មើ)។
 */
import path from 'node:path';
import { BaseSequencer } from 'vitest/node';

/** វិនាទីដែលវាស់បាន (ឯកសារផ្សេងប្រហែល ១ វិនាទី)។ */
export const SLOW_SECONDS = {
    'domain-strict-check.test.ts': 142,
    'toggle-two-phones.test.ts': 124,
    'cleanup-journal-ends-remove-supabase.test.ts': 114,
    'cleanup-journal-ends-remove-firebase.test.ts': 108,
    'random-shop-days.test.ts': 92,
    'cleanup-journal-ends-clear-supabase.test.ts': 69,
    'cleanup-journal-ends-clear-firebase.test.ts': 61,
    'palm-sign-outbox.test.tsx': 54,
    'supabase-realtime-ws.test.ts': 39,
    'zto-shop-day.test.ts': 35,
    'remove-interruptions-supabase.test.ts': 33,
    'restore-cycle-money.test.ts': 33,
    'remove-interruptions-firebase.test.ts': 30,
    'restore-interruptions-supabase.test.ts': 29,
    'static-checker-contracts.test.ts': 28,
    'close-journal-ends.test.ts': 27,
    'trash-retry-session.test.ts': 26,
    'zto-palm-shared.test.ts': 26,
    'origin-hold-rule.test.ts': 24,
    'pickup-reopen-delete-race.test.ts': 24,
    'restore-outcome-told.test.ts': 24,
    'scan-operation-fault-fuzz.test.ts': 23,
    'restore-interruptions-firebase.test.ts': 22,
    'scan-queue.test.tsx': 22,
    'pickup-self-heal-supabase.test.ts': 21,
    'restore-attestation-rules-scope.test.ts': 21,
    'license-seat-client.test.ts': 20,
    'remove-pickup-key.test.ts': 20,
    'scan-queue-fill-refused.test.tsx': 20,
    'zto-import-lanes.test.ts': 20,
    'zto-palm-sign.test.tsx': 18,
    'pickup-self-heal-firebase.test.ts': 16,
    'scroll-thumb.test.tsx': 15,
    'zto-palm-cross-route.test.ts': 15,
    'restore-terminal-cancel.test.ts': 14,
    'scan-interruptions-firebase.test.ts': 14,
    'lookup-modes-money.test.ts': 13,
    'setup-lookup.test.tsx': 13,
    'day-count-note.test.ts': 12,
    'interrupted-adjust.test.ts': 12,
    'late-answer-view.test.ts': 12,
    'restore-retention-fixture.test.ts': 12,
    'late-return-supabase.test.ts': 11,
    'scan-row-claim.test.ts': 11,
    'keygen-secure-states.test.ts': 10,
    'three-device-recovery.test.ts': 10
};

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
