/**
 * ប្រភេទតេស្ត Vitest តាមអ្វីដែលវាត្រូវការពិត ➜ CI រត់ Postgres និង browser ក្នុង job ដាច់ពីកូដ។
 *   postgres ៖ ឈ្មោះ `*.pg.test.ts` ឬផ្ទុក `supabase-pg` (បើក PostgreSQL ពិត)
 *   browser  ៖ ហៅ `chromium.launch` (Chromium ពិត)
 *   code     ៖ អ្វីដែលនៅសល់
 * ⛔ ដេរីវេពីប្រភព មិនមែនបញ្ជីសរសេរដោយដៃ ➜ តេស្តថ្មីចូលក្រុមត្រូវដោយខ្លួនឯង ហើយឯកសារមួយមានក្រុមតែមួយ (`test-kinds.test.ts`)។
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

export const TEST_KINDS = ['code', 'browser', 'postgres'];

export function testKind(name, source) {
    if (/\.pg\.test\.tsx?$/.test(name) || /\b(?:require(?:Real)?|import)\s*\(\s*['"`][^'"`]*\/supabase-pg(?:\.js)?['"`]|from\s+['"][^'"]*\/supabase-pg(?:\.js)?['"]/.test(source)) return 'postgres';
    return /\bchromium\.launch(?:PersistentContext)?\s*\(/.test(source) ? 'browser' : 'code';
}

export function testFiles(dir) {
    return readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && /\.test\.tsx?$/.test(entry.name))
        .map((entry) => path.join(entry.parentPath, entry.name)).sort();
}

/** `kind` ទទេ ➜ `null` (តេស្តទាំងអស់); ឈ្មោះខុស ➜ បដិសេធ (⛔ មិនរត់ទទេដោយស្ងាត់) */
export function filesOfKind(dir, kind) {
    if (!kind) return null;
    if (!TEST_KINDS.includes(kind)) throw new Error('ZOEW_TEST_KIND ត្រូវជា ' + TEST_KINDS.join(' · ') + ' — ទទួល «' + kind + '»');
    const files = testFiles(dir).filter((file) => testKind(path.basename(file), readFileSync(file, 'utf8')) === kind);
    if (!files.length) throw new Error('គ្មានតេស្តប្រភេទ ' + kind);
    return files;
}
