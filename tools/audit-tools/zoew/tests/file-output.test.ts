import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { securityState } from '../../../../ZoeW/src/core/state';
import { loadScriptOnce, loadedScriptPromises } from '../../../../ZoeW/src/features/export';
import { createScratchCanvas, loadScratchImage } from '../../../../ZoeW/src/platform/document-io';
import { saveTextFile, saveWorkbook } from '../../../../ZoeW/src/platform/file-output';

// ឯកសារ Export (Excel · CSV) ចេញពី App ពិត ៖ Browser ➜ ទាញយក · APK ➜ សរសេរក្នុង cache រួចបើកផ្ទាំងចែករំលែក។
// តេស្ត Export ផ្សេងជំនួសជំហាននេះទាំងមូល ➜ ឯកសារខូច ឬមិនចេញ នៅបៃតងទាំងអស់។
const phone = vi.hoisted(() => ({ files: [] as any[], shared: [] as any[], answer: null as null | Error, excused: (() => false) as () => boolean }));
vi.mock('@capacitor/filesystem', () => ({ Directory: { Cache: 'CACHE' },
    Filesystem: { writeFile: async (file: any) => { phone.files.push(file); return { uri: 'file:///cache/' + file.path }; } } }));
vi.mock('@capacitor/share', () => ({ Share: { share: async (card: any) => { phone.shared.push([card.title, card.files, phone.excused()]); if (phone.answer) throw phone.answer; } } }));

const XLSX = createRequire(import.meta.url)('../../../../ZoeW/public/vendor/xlsx.full.min.js');
const workbook = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['លេខទូរស័ព្ទ', 'COD'], ['012345678', 12.5]]), 'របាយការណ៍');
    return wb;
};
const cells = (book: any) => XLSX.utils.sheet_to_json(book.Sheets['របាយការណ៍'], { header: 1 });
const asPhone = () => { (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' }; };

beforeEach(() => {
    phone.files.length = phone.shared.length = 0;
    phone.answer = null;
    phone.excused = () => securityState.appLockExcuseAt > 0;
    securityState.appLockExcuseAt = 0;
    vi.stubGlobal('XLSX', XLSX);
});
afterEach(() => { delete (window as any).Capacitor; securityState.appLockExcuseAt = 0; vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Browser', () => {
    it('Excel ➜ ទាញយកក្រោមឈ្មោះដែលបានដាក់ ហើយអានវិញបានដដែល', () => {
        const files: any[] = [];
        vi.stubGlobal('XLSX', { ...XLSX, writeFile: (wb: any, name: string, options: any) => { files.push([name, cells(XLSX.read(XLSX.write(wb, { ...options, bookType: 'xlsx', type: 'base64' }), { type: 'base64' }))]); } });
        expect(saveWorkbook(workbook(), 'ZoeW.xlsx')).toBeUndefined();
        expect(files).toEqual([['ZoeW.xlsx', [['លេខទូរស័ព្ទ', 'COD'], ['012345678', 12.5]]]]);
        expect(phone.files).toEqual([]);
    });

    it('CSV ➜ ចុចទាញយកម្តង · អក្សរខ្មែរនៅដដែល · លែង URL ក្រោយ ១ វិនាទី (មិនមែនមុនទាញយក)', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const blobs: Blob[] = [], clicked: any[] = [], freed: string[] = [];
        vi.spyOn(URL, 'createObjectURL').mockImplementation((blob: any) => { blobs.push(blob); return 'blob:zoew/1'; });
        vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => { freed.push(url); });
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicked.push([this.href, this.download, this.isConnected]); });
        saveTextFile('ឈ្មោះ,COD\nហាង,5', 'ZoeW.csv', 'text/csv;charset=utf-8;');
        expect(clicked).toEqual([['blob:zoew/1', 'ZoeW.csv', true]]);
        expect(document.querySelector('a[download]')).toBeNull();
        expect([blobs.length, blobs[0].type, await blobs[0].text()]).toEqual([1, 'text/csv;charset=utf-8;', 'ឈ្មោះ,COD\nហាង,5']);
        vi.advanceTimersByTime(999);
        expect(freed).toEqual([]);
        vi.advanceTimersByTime(1);
        expect(freed).toEqual(['blob:zoew/1']);
    });
});

describe('ផ្ទុកកម្មវិធី Excel ពេលត្រូវការ', () => {
    const tags: HTMLScriptElement[] = [];
    beforeEach(() => { tags.length = 0; delete (loadedScriptPromises as Record<string, unknown>).xlsx; vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); vi.spyOn(document.head, 'appendChild').mockImplementation((tag: any) => { tags.push(tag); return tag; }); });
    afterEach(() => { delete (loadedScriptPromises as Record<string, unknown>).xlsx; });
    const outcome = (load: Promise<unknown>) => load.then(() => 'ok', (error) => error.code);

    it('ផ្ទុកធ្លាក់ ➜ ប្រាប់ភ្លាម (មិនរង់ចាំពិដាន) ហើយចុចម្តងទៀតផ្ទុកថ្មី · ផ្ទុកបាន ➜ លើកក្រោយមិនផ្ទុកទៀត', async () => {
        const first = outcome(loadScriptOnce('xlsx')), together = outcome(loadScriptOnce('xlsx'));
        expect([tags.length, tags[0].src.endsWith('/vendor/xlsx.full.min.js')]).toEqual([1, true]);
        tags[0].onerror!(new Event('error'));
        expect([await first, await together]).toEqual(['SCRIPT_LOAD_FAILED', 'SCRIPT_LOAD_FAILED']);
        const second = outcome(loadScriptOnce('xlsx'));
        expect(tags).toHaveLength(2);
        tags[1].onload!(new Event('load'));
        expect([await second, await outcome(loadScriptOnce('xlsx')), tags.length]).toEqual(['ok', 'ok', 2]);
    });

    it('ផ្ទុកមិនឆ្លើយ ➜ ចប់ត្រឹមពិដាន ហើយការឆ្លើយយឺតមិនប្តូរលទ្ធផល', async () => {
        const slow = outcome(loadScriptOnce('xlsx'));
        vi.advanceTimersByTime(25000);
        expect(await slow).toBe('SCRIPT_LOAD_TIMEOUT');
        tags[0].onload!(new Event('load'));
        void outcome(loadScriptOnce('xlsx'));
        expect(tags).toHaveLength(2);
    });
});

describe('APK Android', () => {
    beforeEach(asPhone);

    it('Excel ➜ សរសេរក្នុង cache រួចបើកផ្ទាំងចែករំលែកឯកសារនោះ · App មិនចាក់សោពេលត្រឡប់មកវិញ', async () => {
        await saveWorkbook(workbook(), 'ZoeW.xlsx');
        expect(phone.files.map(({ data: _data, ...file }) => file)).toEqual([{ path: 'exports/ZoeW.xlsx', directory: 'CACHE', recursive: true }]);
        expect(cells(XLSX.read(phone.files[0].data, { type: 'base64' }))).toEqual([['លេខទូរស័ព្ទ', 'COD'], ['012345678', 12.5]]);
        expect(phone.shared).toEqual([['ZoeW.xlsx', ['file:///cache/exports/ZoeW.xlsx'], true]]);
    });

    it('CSV ធំ និងអក្សរខ្មែរ ➜ ឯកសារក្នុងទូរស័ព្ទស្មើអត្ថបទដើមគ្រប់តួ', async () => {
        const text = 'ឈ្មោះ,COD\n' + 'ហាង ZoeW,5\n'.repeat(4000);
        expect(new TextEncoder().encode(text).length).toBeGreaterThan(0x8000 * 2);
        await saveTextFile(text, 'ZoeW.csv', 'text/csv');
        expect(Buffer.from(phone.files[0].data, 'base64').toString('utf8') === text).toBe(true);
        expect(phone.shared).toEqual([['ZoeW.csv', ['file:///cache/exports/ZoeW.csv'], true]]);
    });

    it('អ្នកប្រើបិទផ្ទាំងចែករំលែក ➜ មិនមែនកំហុស · ចែករំលែកធ្លាក់ពិត ➜ ប្រាប់អ្នកហៅ', async () => {
        phone.answer = new Error('Share canceled');
        await expect(Promise.resolve(saveTextFile('a', 'a.csv', 'text/csv')), 'A912 ៖ `false` ➜ អ្នកហៅមិនប្រកាស «✅ ជោគជ័យ»').resolves.toBe(false);
        phone.answer = new Error('No activity found');
        await expect(Promise.resolve(saveTextFile('a', 'a.csv', 'text/csv'))).rejects.toThrow('No activity found');
        expect(phone.shared.length).toBe(2);
    });
});

it('រូបភាពសម្រាប់អាន QR/រូបថត ៖ ផ្ទុកបាន ➜ ប្រគល់រូប · ខូច ➜ ប្រាប់ថាខូច · canvas មិនចូលទំព័រ', () => {
    const images: any[] = [], said: any[] = [];
    vi.stubGlobal('Image', class { onload: any; onerror: any; src = ''; constructor() { images.push(this); } });
    const load = (url: string) => loadScratchImage(url, (img) => said.push(['បាន', img]), () => said.push(['ខូច']));
    const [good, bad] = [load('data:a'), load('data:b')];
    expect([images, images.map((img) => img.src), said]).toEqual([[good, bad], ['data:a', 'data:b'], []]);
    images[0].onload();
    images[1].onerror();
    expect(said).toEqual([['បាន', good], ['ខូច']]);
    const canvas = createScratchCanvas();
    expect([canvas.tagName, canvas.isConnected]).toEqual(['CANVAS', false]);
});
