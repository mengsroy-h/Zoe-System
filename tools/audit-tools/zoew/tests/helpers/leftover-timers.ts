/**
 * ⛔ នាឡិកាពិតដែល App ទុកចោលពេលឯកសារតេស្តចប់ ត្រូវបិទ មុន happy-dom ដកទំព័រចេញ។ ម៉ាស៊ីន CI រវល់ ➜ worker នៅរស់បន្ត ➜ នាឡិកា
 *    លោតលើ `document` ដែលលែងមាន ➜ «Unhandled error» ធ្វើឲ្យផ្នែកមួយនៃ CI ក្រហម ទោះគ្រប់ករណីជោគជ័យ។
 */
type Host = Pick<typeof globalThis, 'setTimeout' | 'setInterval' | 'clearTimeout'>;

/** តាមដាននាឡិកាដែលនៅរង់ចាំរបស់ `host` · ចម្លើយ = មុខងារបិទវាទាំងអស់។ */
export function trackTimers(host: Host): () => void {
    const waiting = new Set<any>();
    const once: any = host.setTimeout, again: any = host.setInterval, stop = host.clearTimeout;
    host.setTimeout = Object.assign((run: any, ms?: number, ...args: any[]) => {
        const id = once(function (this: unknown, ...given: any[]) { waiting.delete(id); return run.apply(this, given); }, ms, ...args);
        waiting.add(id);
        return id;
    }, once);
    host.setInterval = Object.assign((run: any, ms?: number, ...args: any[]) => {
        const id = again(run, ms, ...args);
        waiting.add(id);
        return id;
    }, again);
    return () => { for (const id of waiting) stop(id); waiting.clear(); };
}
