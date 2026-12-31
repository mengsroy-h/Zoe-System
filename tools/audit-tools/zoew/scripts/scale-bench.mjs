/**
 * វាស់ល្បឿនកូដពិត (`src/**`) លើកញ្ចប់ក្លែង 1,000 · 10,000 · 50,000 ៖ ស្វែងរកលេខទូរស័ព្ទ · បញ្ជី · ធុងសំរាម · ការផ្ទៀងលុយ។
 *   node tools/audit-tools/zoew/scripts/scale-bench.mjs [ថត repo ផ្សេង]   ➜ ប្រៀបធៀបមុន និងក្រោយ
 * ⛔ លេខប្រែតាមម៉ាស៊ីន ➜ ឧបករណ៍នេះបង្ហាញតែលេខ មិនកាត់ក្តី pass/fail។ គ្មានបណ្តាញ គ្មានទិន្នន័យអតិថិជន។
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const TREE = path.resolve(process.argv[2] || HERE), SIZES = [1000, 10000, 50000], ROUNDS = 9, NOW = Date.now();
const { buildSync } = createRequire(path.join(HERE, 'ZoeW/package.json'))('esbuild');
const from = (file) => JSON.stringify(path.join(TREE, 'ZoeW/src', file));
const bundle = buildSync({
    stdin: { resolveDir: path.join(TREE, 'ZoeW/src'), loader: 'ts', contents: `
        export { dataState, uiState, viewState } from ${from('core/state')};
        export { collectPhoneSuggestions } from ${from('domain/phone-match')};
        export { statsMoney } from ${from('domain/ledger')};
        export { moneyBooks } from ${from('domain/money-check')};
        export { findPackageCountGaps } from ${from('domain/package-count-guard')};
        export { findPickupMismatches } from ${from('domain/pickup-heal')};
        export { ownedRegistryKeys } from ${from('domain/registry')};
        export { renderEntryList } from ${from('ui/entry-list')};
        export { getFormattedDate } from ${from('core/timezone')};
        export { refTo } from ${from('app/refs')};
        export { buildTrashGroups, renderRecentlyDeleted } from ${from('features/trash')};` },
    bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic', logLevel: 'error', nodePaths: [path.join(HERE, 'ZoeW/node_modules')],
    define: { 'import.meta.env': '{}', __ZTO_PALM_EDGE_ORIGIN__: '""' }
}).outputFiles[0].text;

const memory = () => { const map = new Map(); return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k), key: (i) => [...map.keys()][i] ?? null, get length() { return map.size; } }; };
const quiet = () => {};
Object.assign(globalThis, { window: globalThis, localStorage: memory(), sessionStorage: memory(), addEventListener: quiet, removeEventListener: quiet,
    location: new URL('https://bench.invalid/'), document: { addEventListener: quiet, removeEventListener: quiet, documentElement: { style: {}, classList: { add: quiet, remove: quiet, contains: () => false }, dataset: {} }, body: null, getElementById: () => null, querySelector: () => null, visibilityState: 'visible' },
    matchMedia: () => ({ matches: false, addEventListener: quiet, addListener: quiet }) });
const loaded = { exports: {} };
new Function('module', 'exports', 'require', bundle)(loaded, loaded.exports, createRequire(import.meta.url));
const app = loaded.exports, DAY = app.getFormattedDate(new Date(NOW));
app.refTo('entryListSearchInput')({ value: '7809' });

const phoneOf = (i) => { const one = '0' + (10000000 + i * 7919 % 89999999); return i % 9 ? one : one + '/0' + (20000000 + i * 104729 % 79999999); };
const rowOf = (i, more = {}) => ({ id: 'id_' + (NOW - i * 1000) + '_' + i, phone: phoneOf(i), scanDate: DAY, time: '08:00:00', createdAt: NOW - i * 1000, count: 1, cod: 5.25, dod: 1, locker: 'A' + i % 50, isClosed: false,
    barcodes: [{ code: 'DN' + (100000000 + i), cod: 5.25, dod: 1, isDeducted: false, isClosed: false, createdAt: NOW - i * 1000 }], ...more });
const middle = (list) => list.sort((a, b) => a - b)[list.length >> 1];
const time = (run) => { const spent = []; for (let i = 0; i < ROUNDS; i++) { const at = performance.now(); run(); spent.push(performance.now() - at); } return Math.round(middle(spent) * 100) / 100; };

const table = {};
for (const size of SIZES) {
    const history = Array.from({ length: size }, (_, i) => rowOf(i));
    const trash = Array.from({ length: Math.round(size / 2) }, (_, i) => rowOf(size + i, { trashReason: 'delete', deletedAt: NOW - i }));
    app.dataState.scanHistory = history; app.dataState.deletedItems = trash; app.dataState.dailyPickupData = {}; app.dataState.dailyCollectedData = {};
    const days = { [DAY]: { codDollar: 5.25 * size * 1.5, dodDollar: size * 1.5, totalCount: size * 1.5 } };
    app.uiState.deletedSearchQuery = '7809';
    const jobs = {
        'ស្វែងរកលេខ «7809» (ប្រអប់ណែនាំ)': () => app.collectPhoneSuggestions('7809'),
        'បង្គត់ប្រាក់ ២ ដងក្នុងមួយកញ្ចប់': () => { let sum = 0; for (const row of history) sum += app.statsMoney(row.cod) + app.statsMoney(row.dod); return sum; },
        'បញ្ជីថ្ងៃនេះ ស្វែងរក «7809»': () => app.renderEntryList(),
        'ក្រុមធុងសំរាម': () => app.buildTrashGroups(trash),
        'ធុងសំរាមទាំងមូល ស្វែងរក «7809»': () => app.renderRecentlyDeleted(),
        'បញ្ជីលុយតាមថ្ងៃ (moneyBooks)': () => app.moneyBooks({ days, history, trash }),
        'អ្នកយាមចំនួនកញ្ចប់': () => app.findPackageCountGaps({ dailyRevenue: days, dailyPickup: {}, history, trash, sinceDay: DAY }),
        'ផ្ទៀង «យករួច»': () => app.findPickupMismatches?.(),
        'លេខកញ្ចប់មានម្ចាស់ (registry)': () => app.ownedRegistryKeys()
    };
    for (const [name, run] of Object.entries(jobs)) (table[name] ||= {})[size.toLocaleString('en')] = time(run);
}
console.log('ms (កណ្តាលនៃ ' + ROUNDS + ' ដង) — ' + TREE);
console.table(table);
