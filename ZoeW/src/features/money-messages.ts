import { SCAN_EVIDENCE_EXIT_HINT } from '../services/scan-pending';
import { STORAGE_FULL_TEXT } from '../core/storage';
import { reannounceOrShowToast, showToast } from '../ui/toast';
import type { MoneyOutcome, MoneyOutcomeKind } from '../core/money-outcome';

export const CLOSE_REVERTED_TEXT = '⚠️ បរាជ័យក្នុងការ Save ទៅ Firebase! ស្ថានភាពក្នុង App ត្រូវបានត្រឡប់ដើមវិញ។';
export const CLOSE_UNPROVEN_TEXT = '⏳ Server មិនទាន់បញ្ជាក់ស្ថានភាពនេះ — App កំពុងផ្ទៀងផ្ទាត់ ហើយនឹងបញ្ចប់វាដោយស្វ័យប្រវត្តិ។';

const PLAIN_TEXTS: Record<MoneyOutcomeKind, string> = {
    'daily-unsaved': '⚠️ បរាជ័យក្នុងការ Save Daily Revenue!',
    'monthly-unsaved': '⚠️ បរាជ័យក្នុងការ Save Monthly Revenue!',
    'collected-unsaved': '⚠️ បរាជ័យក្នុងការ Save ចំណូលប្រចាំថ្ងៃ!',
    'collected-unsynced': '⚠️ ស្ថានភាពបានរក្សាទុក ប៉ុន្តែចំណូលប្រចាំថ្ងៃមិនទាន់ Sync ពេញលេញទេ!',
    'collected-pending': '⏳ ស្ថានភាពបានរក្សាទុក — ចំណូលប្រចាំថ្ងៃនឹង Sync ដោយស្វ័យប្រវត្តិពេលបណ្តាញត្រឡប់មកវិញ។',
    'collected-synced-late': '✅ បណ្តាញត្រឡប់មកវិញ — ចំណូលប្រចាំថ្ងៃបាន Sync រួចរាល់!',
    'pickup-pending': '⚠️ ស្ថិតិយកកំពុងរង់ចាំផ្ទៀងផ្ទាត់ — សូមរង់ចាំ Sync។',
    'pickup-unrecorded': '⏳ ស្ថិតិយកមិនទាន់អាចរក្សាទុកការងាររង់ចាំបាន — សូមពិនិត្យ Sync និងទំហំផ្ទុក។',
    'pickup-clock-unsure': '⏳ ម៉ោង server មិនទាន់ត្រឹមត្រូវ — សូម Sync/Refresh រួចសាកម្ដងទៀត។',
    'pickup-mismatch': '⏳ ស្ថានភាព និងស្ថិតិយកមិនទាន់ត្រូវគ្នា — សូម Sync/Refresh រួចសាកម្ដងទៀត។',
    'pickup-unverified': '⏳ មិនអាចផ្ទៀងផ្ទាត់ស្ថិតិយកពី server បាន — សូមភ្ជាប់បណ្តាញ រួចសាកម្តងទៀត។',
    'cleanup-waiting': '⏳ ការសម្អាតកំពុងរង់ចាំការផ្ទៀងជំនាន់ធុងសំរាម។',
    'cleanup-money-pending': '⏳ ការសម្អាតបានរក្សាទុក — ស្ថិតិប្រាក់នឹង Sync ស្វ័យប្រវត្តិ។',
    'cleanup-unverified': '⚠️ កញ្ចប់ត្រូវបានស្តារចូលធុងសំរាមវិញ ប៉ុន្តែស្ថិតិប្រាក់មិនអាចផ្ទៀងផ្ទាត់បានទេ! សូមប្រាប់ Admin ពិនិត្យ។',
    'purge-waiting': '⏳ ធុងសំរាមចាស់ខ្លះមិនទាន់បានផ្ទៀងការលុប។ ទិន្នន័យនៅរង់ចាំ Sync។',
    'storage-full': '⚠️ ' + STORAGE_FULL_TEXT
};

type MoneySize = { cod: number; dod: number; count: number };

function changesOf({ cod, dod, count }: MoneySize) {
    return ([['COD ', '$', cod], ['DOD ', '$', dod], ['កញ្ចប់ ', '', count]] as const).flatMap(([label, unit, change]) => {
        const size = unit ? Math.abs(change).toFixed(2) : String(Math.abs(change));
        return Number(size) ? [label + (change < 0 ? '-' : '+') + unit + size] : [];
    }).join(' · ');
}

const FIXED_WHY: Record<Extract<MoneyOutcome, { kind: 'money-fixed' }>['cause'], (code: string) => string> = {
    'added-twice': (code) => `ត្រូវនឹងកញ្ចប់ ${code} ដែលបូកលើសម្តង`,
    'never-added': (code) => `ត្រូវនឹងកញ្ចប់ ${code} ដែលមិនទាន់បូក`,
    'not-deducted': (code) => `ត្រូវនឹងកញ្ចប់ ${code} ដែលដកចេញ តែលុយមិនទាន់ដក`,
    'deducted-twice': (code) => `ត្រូវនឹងកញ្ចប់ ${code} ដែលដកលុយលើសម្តង`,
    price: () => 'តម្លៃកញ្ចប់ប្រែ តែលុយថ្ងៃមិនប្រែតាម',
    unknown: () => 'លុយថ្ងៃមិនស្មើកញ្ចប់ដែលមានពិត'
};

const HELD_WHY: Record<Extract<MoneyOutcome, { kind: 'money-held' }>['reason'], (codes: string) => string> = {
    lost: (codes) => `កញ្ចប់ ${codes} មិនមានក្នុងបញ្ជី និងធុងសំរាម`,
    twice: (codes) => `កញ្ចប់ ${codes} មានពីរកន្លែង`,
    moved: (codes) => `ថ្ងៃរបស់កញ្ចប់ ${codes} មិនដូចពេលស្កេន`,
    altered: (codes) => `តម្លៃ ឬស្ថានភាពកញ្ចប់ ${codes} មិនដូចពេលស្កេន`,
    mixed: () => 'លុយខ្លះលើស ខ្លះខ្វះ'
};

function adjustmentText({ day, ...size }: MoneySize & { day: string }) {
    const typed = changesOf(size);
    return `⚠️ ការកែប្រែស្ថិតិថ្ងៃ ${day}${typed ? ' (' + typed + ')' : ''} មិនបានរក្សាទុកទេ — Server មិនទទួល (ឧ. ចំនួនដែលដកលើសចំនួនដែលមាន)។ សូមពិនិត្យស្ថិតិថ្ងៃនោះ ហើយកែម្ដងទៀតបើនៅត្រូវការ។`;
}

export function moneyOutcomeText(outcome: MoneyOutcome): string {
    switch (outcome.kind) {
        case 'cleanup-at-risk': return '⚠️ បញ្ហាធ្ងន់ធ្ងរ៖ ទិន្នន័យកញ្ចប់ ' + outcome.itemId + ' អាចនឹងបាត់! សូមប្រាប់ Admin ត្រួតពិនិត្យភ្លាមៗ';
        case 'cleanup-resumed': return '✅ បញ្ចប់ការសម្អាតស្វ័យប្រវត្តិដែលត្រូវរំខានពីមុនវិញ ' + outcome.count + ' កញ្ចប់។';
        case 'adjustment-refused': return adjustmentText(outcome);
        case 'money-fixed': return `🛠️ App បានជួសជុលលុយថ្ងៃ ${outcome.day} (${changesOf(outcome)}) ៖ ${FIXED_WHY[outcome.cause](outcome.code || '')}`;
        case 'month-fixed': return `🛠️ App បានជួសជុលលុយខែ ${outcome.month} (${changesOf(outcome)}) ៖ លុយខែមិនស្មើផលបូកថ្ងៃ`;
        case 'money-held': return `⚠️ លុយថ្ងៃ ${outcome.day} មិនត្រូវគ្នា (${changesOf(outcome)}) ៖ ${HELD_WHY[outcome.reason](outcome.codes.slice(0, 3).join(', '))}។ App មិនកែដោយស្មានទេ — សូមប្រាប់ Admin`;
        case 'scans-await-collected': return `⏳ កញ្ចប់ ${outcome.count} បានរក្សាទុក និងផ្ទៀងប្រាក់រួច ប៉ុន្តែចំណូលយករួចនៅរង់ចាំផ្ទៀង៖ ${outcome.codes.join(', ')}។ App ផ្ទៀងម្ដងទៀតពេលភ្ជាប់ Server — ${SCAN_EVIDENCE_EXIT_HINT}`;
        case 'scans-unconfirmed': return `⏳ ការស្កេន ${outcome.count} មិនទាន់មានភស្តុតាងបញ្ចប់៖ ${outcome.codes.join(', ')}។ វាអាចកំពុងរក្សាទុកក្នុងផ្ទាំងផ្សេង។ កុំស្កេនម្ដងទៀត រហូតដល់ផ្ទៀងប្រាក់ និងបញ្ជីបាន។ ${SCAN_EVIDENCE_EXIT_HINT}`;
        case 'price-resumed': return '✅ បានបញ្ចប់ការកែតម្លៃដែលនៅរង់ចាំ (' + outcome.code + ')';
        case 'price-not-resumed': return '⚠️ ការកែតម្លៃដែលនៅរង់ចាំ (' + outcome.code + ') មិនបានរក្សាទុក — តម្លៃកញ្ចប់ និងស្ថិតិប្រាក់នៅដដែល';
        case 'scan-cancelled': return '⚠️ (' + outcome.code + ') មិនបានរក្សាទុក។ បានផ្ទៀងថាមិនបូកប្រាក់ និងចំនួនកញ្ចប់ — អាចពិនិត្យហើយសាកម្ដងទៀត។';
        case 'scan-proof-expired': return '⚠️ (' + outcome.code + ') បានផ្ទៀងការរក្សាទុក និងប្រាក់រួច។ ភស្តុតាង ZTO ចាស់ហួសរយៈរក្សា — ត្រូវពិនិត្យស្ថានភាព ZTO ថ្មី។';
        default: return PLAIN_TEXTS[outcome.kind];
    }
}

export function tellMoneyOutcome(outcome: MoneyOutcome): void {
    const text = moneyOutcomeText(outcome);
    if (outcome.kind === 'storage-full') reannounceOrShowToast(text);
    else showToast(text);
}
