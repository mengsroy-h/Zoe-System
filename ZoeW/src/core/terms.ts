import { appLocalStore, safeStoreGet, safeStoreSet } from './storage';
import { TERMS_ACCEPT_KEY } from './storage-keys';

export const TERMS_VERSION = 1;

export const TERMS_VERSION_LABEL = String(TERMS_VERSION).replace(/\d/g, (d) => '០១២៣៤៥៦៧៨៩'[Number(d)]);

export const TERMS_EFFECTIVE_DATE = '១៩ ធ្នូ ២០២៦';

export interface TermsSection {
    title: string;
    body: string;
}

export const TERMS_SECTIONS: readonly TermsSection[] = [
    { title: '១. ZoeW ជាអ្វី', body: 'ZoeW ជាកម្មវិធីជំនួយការងារសម្រាប់ហាងដែលទទួល និងប្រគល់កញ្ចប់ ZTO Express ផ្តល់ជូនដោយ ហ៊ុន ម៉េង ស្រូយ (MENGSROY HEN)។ ZoeW មិនមែនជាកម្មវិធីផ្លូវការរបស់ ZTO Express ទេ។' },
    { title: '២. គណនី', body: 'រក្សាពាក្យសម្ងាត់ PIN និងកូដជាការសម្ងាត់។ សកម្មភាពក្រោមគណនីរបស់អ្នក ចាត់ទុកជាការធ្វើរបស់អ្នក។ គណនីនីមួយៗចងនឹងហាង (លេខសាខា ZTO) របស់ខ្លួនផ្ទាល់ ដូច្នេះមិនអាចចូលទិន្នន័យហាងផ្សេងបានទេ។ គណនីមិនអាចលក់ ឬផ្ទេរឲ្យអ្នកដទៃបានទេ។' },
    { title: '៣. អ្វីដែលហាមធ្វើ', body: 'ហាមប្រើខុសច្បាប់ កត់ត្រាទិន្នន័យ ឬប្រាក់មិនពិត គេចពីការការពាររបស់ប្រព័ន្ធ ឬចម្លង និងលក់បន្តកម្មវិធី។ បើបំពាន យើងអាចផ្អាក ឬបិទគណនី។' },
    { title: '៤. ទិន្នន័យ', body: 'App ទុកបាកូដ លេខទូរស័ព្ទអ្នកទទួល ប្រាក់ COD/DOD ទីតាំង Locker ម៉ោង ព័ត៌មានឧបករណ៍ និងកំណត់ត្រាថាអ្នកណាធ្វើអ្វី។ មានតែសមាជិកហាងដូចគ្នាទេដែលមើលឃើញ ហើយយើងមិនលក់ទិន្នន័យទេ។ ហាងត្រូវប្រើលេខទូរស័ព្ទអ្នកទទួល សម្រាប់តែការប្រគល់កញ្ចប់ប៉ុណ្ណោះ។' },
    { title: '៥. កញ្ចប់ពី ZTO', body: 'កញ្ចប់ដែលចូលតាមការភ្ជាប់ ZTO (ZTO Login/Palm ឬ Cookie) ជាទិន្នន័យពិតពី ZTO ផ្ទាល់ ដូច្នេះទិន្នន័យដែលមកពី ZTO កែមិនបានដាច់ខាត៖ ប្រាក់ COD និង DOD និងចំនួនកញ្ចប់ កែមិនបានទេ ទោះហាងប្តូរទៅ Sheet ក្រោយមកក៏ដោយ។ ការកែប្រាក់ ZTO ត្រូវចាក់សោ ហើយប្រព័ន្ធបដិសេធការកែនោះ។ ការព្យាយាមគេចពីសោនេះ ជាការបំពានលក្ខខណ្ឌ ហើយយើងអាចបិទគណនី។ ករណីលើកលែងតែមួយគត់ គឺលេខទូរស័ព្ទ៖ បើអ្នកផ្ញើសរសេរលេខខុស ហាងអាចកែលេខនោះ ដើម្បីងាយស្រួលខលទៅអ្នកទទួល។' },
    { title: '៦. ប្រាក់ COD/DOD', body: 'ZoeW ជាឧបករណ៍កត់ត្រា។ ការរាប់ និងប្រគល់ប្រាក់ពិត ជាការទទួលខុសត្រូវរបស់ហាង។ សូមផ្ទៀងផ្ទាត់ជាមួយប្រាក់ពិតរៀងរាល់ថ្ងៃ។' },
    { title: '៧. ការកែប្រែលក្ខខណ្ឌ', body: 'ពេលមានកំណែថ្មី App បង្ហាញវាម្តងទៀត ហើយអ្នកត្រូវចុច «យល់ព្រម» ម្តងទៀត ទើបបន្តប្រើបាន។' }
];

export function termsAccepted(): boolean {
    return safeStoreGet(appLocalStore, TERMS_ACCEPT_KEY) === String(TERMS_VERSION);
}

export function recordTermsAccepted(): void {
    safeStoreSet(appLocalStore, TERMS_ACCEPT_KEY, String(TERMS_VERSION));
}
