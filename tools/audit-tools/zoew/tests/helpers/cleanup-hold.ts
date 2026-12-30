import { patchCleanupJournalEntry, readCleanupJournal, resumeCleanupJournalEntry } from '../../../../../ZoeW/src/domain/cleanup';

/**
 * ការសម្អាតដែលដាច់កណ្តាល ហើយ barcode របស់វារកមិនឃើញនៅកន្លែងណា (ប្រវត្តិ · ធុងសំរាម) រង់ចាំ ១០ នាទីសិន ព្រោះឧបករណ៍ផ្សេងអាចកំពុងកាន់វា
 * កណ្តាលផ្លូវ។ មុខងារនេះធ្វើឱ្យពេលនោះកន្លងផុតលើ journal ពិត ➜ តេស្តមិនបាច់រំកិលនាឡិកា (រយៈពេលពិតវាស់ក្នុង `cleanup-journal-ends`)។
 * ត្រឡប់ចំនួន journal ដែលកំពុងរង់ចាំ ➜ តេស្តអាចបញ្ជាក់ថាការរង់ចាំកើតពិត។
 */
export function ageNowhereHolds() {
    const waiting = readCleanupJournal().filter((entry) => entry.nowhere);
    waiting.forEach((entry) => patchCleanupJournalEntry(entry.trashItem.id, { nowhere: { since: entry.nowhere!.since - 11 * 60000, seen: entry.nowhere!.seen } }, entry.trashItem, entry.scope));
    return waiting.length;
}

/** ការមើលលើកដំបូងត្រូវរង់ចាំ (`''` · journal នៅ) ➜ ក្រោយពេលរង់ចាំកន្លងផុត ការមើលបន្ទាប់សម្រេច */
export async function resumeAfterHold(trashId: string) {
    const first = await resumeCleanupJournalEntry(trashId);
    if (first !== '' || ageNowhereHolds() !== 1) throw new Error('journal ' + trashId + ' មិនបានរង់ចាំ «រកមិនឃើញ» ៖ ' + JSON.stringify(first));
    return resumeCleanupJournalEntry(trashId);
}
