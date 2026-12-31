import type { ZtoImportRun } from './zto-import-rows';
import type { ZtoListRow } from './zto-list-model';

type ZtoImportPlan = { queue: ZtoListRow[]; freshCount: number; limit: number; closeCount: number; from: string | undefined; palm: boolean };

export function ztoImportQuestion({ queue, freshCount, limit, closeCount, from, palm }: ZtoImportPlan) {
    const capped = freshCount > queue.length
        ? ' (ពិដាន ' + limit + ' ក្នុងមួយដង)' : '';
    const noStamp = queue.filter((row) => !row.stampMs).length;
    const noStampNote = noStamp
        ? '\n⏱️ ' + noStamp + ' កញ្ចប់គ្មានម៉ោងស្កេនពី ZTO ➜ ប្រើម៉ោងបញ្ចូលជំនួស។'
        : '';
    const pickedUp = queue.filter((row) => row.closedAtZto === true).length;
    const cleanupNote = palm
        ? 'ចូលធុងសំរាមនៅ ២ ម៉ោងក្រោយ ZTO ចុះហត្ថលេខាពិត'
        : 'ចូលធុងសំរាមពេល ZoeW យករួច និង ZTO ចុះហត្ថលេខាពិត';
    const pickedUpNote = pickedUp
        ? '\n🔒 ' + pickedUp + ' កញ្ចប់ដែល ZTO បិទបញ្ជីរួច ➜ បញ្ចូលជា «យករួច» (ចូលស្ថិតិយក ដូចបិទដោយដៃ) ➜ ' + cleanupNote + ' (លុយមិនត្រូវដក)។'
        : '';
    const signedOnly = queue.filter((row) => row.signedOnly).length;
    const signedOnlyNote = signedOnly
        ? '\n✍️ ' + signedOnly + ' កញ្ចប់ក្នុងនោះ ZTO ចុះហត្ថលេខាក្នុងចន្លោះ តែមកដល់មុនថ្ងៃ ' + from
            + ' ➜ 📅 ថ្ងៃ និងម៉ោង = ពេល ZTO ស្កេនចុះហត្ថលេខា។'
        : '';
    const closeNote = closeCount
        ? '\n🔒 ' + closeCount + ' កញ្ចប់មានក្នុង ZoeW តែ ZTO បិទបញ្ជីរួច ➜ បិទជា «យករួច» (ដូចចុចបិទដោយដៃ)។'
        : '';
    return queue.length
        ? 'បញ្ចូល ' + queue.length + ' កញ្ចប់ថ្មីចូល ZoeW?' + capped
            + '\n\nវានឹងដើរដូចការស្កេនដោយដៃបេះបិទ ➜ ស្ថិតិប្រាក់នឹងឡើងតាម COD។'
            + '\n📅 កាលបរិច្ឆេទ និងម៉ោង យកតាមថ្ងៃស្កេនរបស់ ZTO ➜ លុយចុះលើថ្ងៃនោះ។'
            + noStampNote + pickedUpNote + signedOnlyNote + closeNote
        : 'បិទ ' + closeCount + ' កញ្ចប់ក្នុង ZoeW ដែល ZTO បិទបញ្ជីរួច?' + closeNote;
}

export function ztoImportSummary(run: ZtoImportRun) {
    const mark = run.saved || run.closedInZoew ? '✅' : run.failed || run.notTried || run.closeNotTried ? '⚠️' : run.pending ? '⏳' : 'ℹ️';
    const parts = [mark + ' បញ្ចូល ' + run.saved + ' កញ្ចប់'];
    if (run.takenOver) parts.push('🔒 យករួច ' + run.takenOver);
    if (run.closedInZoew) parts.push('🔒 បិទតាម ZTO ' + run.closedInZoew);
    if (run.closeNotTried) parts.push('⏸️ មិនទាន់បិទ ' + run.closeNotTried + ' (បណ្តាញមិនឆ្លើយ ➜ ឈប់)');
    if (run.taken) parts.push('♻️ ស្ទួន ' + run.taken);
    if (run.pending) parts.push('⏳ កំពុងរក្សាទុក ' + run.pending);
    if (run.failed) parts.push('⚠️ បរាជ័យ ' + run.failed);
    if (run.notTried) parts.push('⏸️ មិនទាន់បញ្ចូល ' + run.notTried + ' (បណ្តាញមិនឆ្លើយ ➜ ឈប់)');
    const dateKeys = Array.from(run.savedDates).sort();
    const dateNote = dateKeys.length
        ? ' — 📅 កញ្ចប់ចុះលើថ្ងៃស្កេន ZTO ៖ ' + dateKeys.join(' · ')
            + ' ➜ ប្ដូរតម្រងថ្ងៃ ដើម្បីមើលពួកវា'
        : '';
    return {
        toast: parts.join(' · ') + (dateKeys.length ? ' · 📅 ' + dateKeys.join(' · ') : ''),
        note: parts.join(' · ') + dateNote + (run.notTried || run.closeNotTried
            ? ' — បញ្ជីនៅដដែល ➜ ចុច «បញ្ចូល» ម្តងទៀតពេលបណ្តាញល្អ (កញ្ចប់ដែលបញ្ចូលរួចមិនស្ទួន)។'
            : ' — សូមទាញបញ្ជីម្តងទៀត ដើម្បីពិនិត្យ។')
    };
}
