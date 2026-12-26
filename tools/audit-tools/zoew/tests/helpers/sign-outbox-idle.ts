import { vi } from 'vitest';
import { runPalmSignOutbox } from '../../../../../ZoeW/src/features/palm-sign-outbox';
import { listSignJobs, signOutboxActivity } from '../../../../../ZoeW/src/services/palm-sign-outbox-store';

// ចាប់យកពេលផ្ទុក ៖ តេស្ត «ផ្ទាំងផ្សេង» អាចផ្ទុក module ទី ២ ដែលជំនួស `signOutboxActivity.idle`។
const outboxIdle = signOutboxActivity.idle;
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// `runPalmSignOutbox()` ពេលការរត់មួយកំពុងដំណើរការ ត្រឡប់ការរត់ **ចាស់** នោះ ហើយរត់ម្តងទៀតពីក្រោយ ➜
// អាចមើលលទ្ធផលមុនការប្តូរ (A800)។ រង់ចាំរហូតដល់ការហៅមួយចាប់ផ្តើមការអានថ្មីដោយខ្លួនឯង។
// ការហៅនីមួយៗពេលវាកំពុងរត់ សុំឱ្យវារត់ម្តងទៀត ➜ ចន្លោះរង់ចាំត្រូវវែងជាងការរត់មួយ ទោះ hash យឺតប៉ុណ្ណា ➜ ចន្លោះកើនជាលំដាប់រហូត ៤ វិនាទី។
export async function settleOutbox() {
    for (let wait = 0, spent = 0; spent < 4000; spent += wait, wait = Math.ceil(wait * 1.3) + 1) {
        const reads = vi.mocked(listSignJobs).mock.calls.length;
        const run = runPalmSignOutbox();
        const fresh = vi.mocked(listSignJobs).mock.calls.length > reads;
        await run;
        if (fresh) return;
        await pause(wait);
    }
    throw new Error('outbox មិនចាប់ផ្តើមការរត់ថ្មី (ការភ្ជាប់ ឬ PIN មិនរួចរាល់)');
}

export const outboxMark = (rows: Map<string, any>, sent: number) => JSON.stringify([sent, [...rows.values()].map(row => [row.id, row.revision])]);

// `leaseUntil` ស្មើ 0 **មុន** ការងារយក lease ផង និងនៅចន្លោះការងារមួយទៅការសួរ `status` បន្ទាប់ផង ➜ វាមិនបញ្ជាក់ថាចប់ទេ (A801)។
// ចប់ = ការរត់ថ្មីមួយមិនបានប្តូរជួរណា មិនបានផ្ញើសំណើ ហើយគ្មានការងារសកម្ម។
export async function drainOutbox(rows: Map<string, any>, sent: () => number) {
    for (;;) {
        const before = outboxMark(rows, sent());
        await settleOutbox();
        if (outboxIdle() && outboxMark(rows, sent()) === before) return;
        await pause(1);
    }
}
