/**
 * ⛔ ផ្ទាំងលក្ខខណ្ឌប្រើប្រាស់គ្របមុន App boot ក្នុង build ផលិតកម្ម (`TermsGate` · `src/main.tsx`) ➜ checker browser ដែលវាស់ App
 *    លើ build ផលិតកម្ម (smoke · sw-check · native-check · cleanup-rules-check) ត្រូវដាក់ key យល់ព្រមមុនបើកទំព័រ។
 *    key និងកំណែដេរីវេពីប្រភពពិត (`TERMS_ACCEPT_KEY` · `TERMS_VERSION`) ➜ ពេលប្តូរកំណែលក្ខខណ្ឌ checker មិនរំលងដោយស្ងាត់ ៗ
 *    ហើយរកមិនឃើញ ➜ បោះកំហុសភ្លាម (មិនវាស់ផ្ទាំងលក្ខខណ្ឌជំនួស App)។
 */
import fs from 'node:fs';
import path from 'node:path';

export function termsSeed(zoewRoot) {
    const key = (fs.readFileSync(path.join(zoewRoot, 'src/core/storage-keys.ts'), 'utf8').match(/TERMS_ACCEPT_KEY = '([^']+)'/) || [])[1];
    const version = (fs.readFileSync(path.join(zoewRoot, 'src/core/terms.ts'), 'utf8').match(/TERMS_VERSION = (\d+);/) || [])[1];
    if (!key || !version) throw new Error('រក TERMS_ACCEPT_KEY/TERMS_VERSION ក្នុងប្រភពមិនឃើញ');
    return { key, version };
}

export function seedTermsScript(terms) {
    return `try { window.localStorage.setItem(${JSON.stringify(terms.key)}, ${JSON.stringify(terms.version)}); } catch (e) {}`;
}
