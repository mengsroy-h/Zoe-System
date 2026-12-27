/**
 * A984 · «📥 នាំចូល Excel ទៅ Sheet» លើកុំព្យូទ័រ ៖
 *   ទម្លាក់ឯកសារក្បែរប្រអប់ ➜ App មិនទទួល ហើយ browser បើកឯកសារនោះជំនួស (Chrome ៖ tab ថ្មី)
 *   ប្រអប់ភ្លឹបភ្លែតពេលឯកសារឆ្លងលើអក្សរក្នុងវា
 *   ឯកសារមានពាក្យសម្ងាត់ · ខូច · មិនមែន Excel ➜ មូលហេតុជាអង់គ្លេស
 */
import { createRequire } from 'node:module';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SheetImportModal } from '../../../../ZoeW/src/app/components/modals/SheetImportModal';
import { sheetImportState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import * as gate from '../../../../ZoeW/src/core/session-verification';
import { loadedScriptPromises } from '../../../../ZoeW/src/features/export';
import { clearSheetImportSession, handleSheetImportFile, showSheetImportConfigSummary } from '../../../../ZoeW/src/features/sheet-import';
import { byId, mount, step, unmount } from './native/react-harness';

const XLSX = createRequire(import.meta.url)('../../../../ZoeW/public/vendor/xlsx.full.min.js');
const csv = (name = 'day.csv') => new File(['Barcode,Phone,COD,DOD\n771300009001,012345678,5,0\n'], name, { type: 'text/csv' });
const KHMER = /[\u1780-\u17FF]/;
const scripts = loadedScriptPromises as Record<string, unknown>;

function drag(type: string, target: Node, data: { files?: File[]; types?: string[]; into?: Node | null } = {}) {
    const transfer = { files: data.files ?? [], types: data.types ?? ['Files'], dropEffect: 'copy' };
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, relatedTarget: data.into ?? null });
    Object.defineProperty(event, 'dataTransfer', { value: transfer });
    step(() => { target.dispatchEvent(event); });
    return { event, transfer };
}
const lit = () => byId('siDrop').classList.contains('si-drop-hot');
const fileText = () => byId('siFileMsg').textContent || '';
const readText = () => vi.waitFor(async () => {
    await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
    step(() => {});
    expect(fileText()).toMatch(/រួចរាល់|មិនបាន/);
    return fileText();
}, { timeout: 4000 });

beforeEach(() => {
    vi.stubGlobal('XLSX', XLSX);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    scripts.xlsx = Promise.resolve();
    mount(<SheetImportModal />);
    step(() => {
        Object.assign(sheetImportState, { sheetImportUrl: 'https://script.google.com/macros/s/synthetic/exec', sheetImportPassword: 'synthetic', sheetImportBusy: false });
        showSheetImportConfigSummary();
    });
});
afterEach(() => {
    step(() => { clearSheetImportSession(); viewState.siDropHot = false; });
    unmount();
    delete scripts.xlsx;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('ទម្លាក់ឯកសារលើផ្ទាំងនាំចូល', () => {
    const PLACES: [string, () => Element][] = [
        ['ប្រអប់ទម្លាក់', () => byId('siDrop')], ['ចំណងជើង', () => byId('sheetImportTitle')], ['កាត «ជ្រើសឯកសារ»', () => byId('siFileCard')], ['ផ្ទៃក្រោយផ្ទាំង', () => byId('sheetImportModal')]
    ];
    it.each(PLACES)('%s ➜ App អានឯកសារ ហើយ browser មិនបើកវាទេ', async (_name, place) => {
        expect(drag('dragover', place()).event.defaultPrevented).toBe(true);
        expect(lit()).toBe(true);
        expect(drag('drop', place(), { files: [csv()] }).event.defaultPrevented).toBe(true);
        expect(lit()).toBe(false);
        expect(await readText()).toContain('«day.csv» រួចរាល់');
        expect(sheetImportState.sheetImportSheetRows).toHaveLength(2);
    });

    // លំដាប់ពិតរបស់ browser ៖ ចូលកន្លែងថ្មីមុន រួចទើបចេញពីកន្លែងចាស់ · Safari មិនប្រាប់ relatedTarget · Firefox ចូលដល់អក្សរផ្ទាល់
    it.each([['Chrome · Firefox', true], ['Safari', false]])('ឆ្លងពីកន្លែងមួយទៅកន្លែងមួយក្នុងផ្ទាំង ➜ ប្រអប់នៅភ្លឺ · ចេញពីផ្ទាំង ➜ រលត់ (%s)', (_browser, tells) => {
        const words = byId('siDrop').querySelector('strong')!;
        let at: Node | null = null;
        const go = (to: Node | null) => {
            const from = at;
            if (to) drag('dragenter', to, { into: tells ? from : null });
            if (from) drag('dragleave', from, { into: tells ? to : null });
            at = to;
            return lit();
        };
        for (const place of [byId('siDrop'), words, words.firstChild!, words, byId('sheetImportTitle'), byId('sheetImportModal')]) expect(go(place), place.textContent!.slice(0, 40)).toBe(true);
        expect(go(null)).toBe(false);
        expect(go(words)).toBe(true);
    });

    it('មិនទាន់ភ្ជាប់ ➜ browser មិនបើកឯកសារ · គ្មានអ្វីត្រូវបានអាន · សញ្ញាប្រាប់ថាទម្លាក់មិនបាន', async () => {
        step(() => clearSheetImportSession());
        const over = drag('dragover', byId('sheetImportTitle'));
        expect(over.event.defaultPrevented).toBe(true);
        expect(over.transfer.dropEffect).toBe('none');
        expect(lit()).toBe(false);
        expect(drag('drop', byId('sheetImportTitle'), { files: [csv()] }).event.defaultPrevented).toBe(true);
        await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
        expect(sheetImportState.sheetImportWorkbook).toBeNull();
        expect(fileText()).toBe('');
    });

    it('អូសអក្សរ (គ្មានឯកសារ) ➜ ប្រអប់ URL និងពាក្យសម្ងាត់នៅទទួលតាមធម្មតារបស់ browser', () => {
        for (const type of ['dragenter', 'dragover', 'drop']) expect(drag(type, byId('siApiUrlInput'), { types: ['text/plain'] }).event.defaultPrevented, type).toBe(false);
        expect(lit()).toBe(false);
    });

    it('វគ្គត្រូវផ្ទៀងផ្ទាត់ ➜ ការទម្លាក់ឈប់ដូចការចុចជ្រើស', async () => {
        const allowed = vi.spyOn(gate, 'sessionUserActionAllowed').mockReturnValue(false);
        drag('drop', byId('siDrop'), { files: [csv()] });
        await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
        expect(allowed).toHaveBeenCalledWith('handleSheetImportFileInput');
        expect(sheetImportState.sheetImportWorkbook).toBeNull();
    });
});

describe('ឯកសារដែលអានមិនបាន ➜ មូលហេតុជាខ្មែរ', () => {
    const book = () => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Barcode'], ['1']]), 'S'); return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })); };
    const locked = () => { const c = XLSX.CFB.utils.cfb_new(); XLSX.CFB.utils.cfb_add(c, '/EncryptedPackage', new Uint8Array(64)); XLSX.CFB.utils.cfb_add(c, '/EncryptionInfo', new Uint8Array([4, 0, 4, 0, 0x40, 0, 0, 0])); return new Uint8Array(XLSX.CFB.write(c, { type: 'array' })); };
    const png = () => Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
    it.each([
        ['មានពាក្យសម្ងាត់', 'locked.xlsx', locked, /ពាក្យសម្ងាត់.*Excel/],
        ['រូបថត', 'photo.xlsx', png, /មិនមែនជា Excel ឬ CSV/],
        ['Excel ដាច់ពាក់កណ្តាល', 'cut.xlsx', () => book().slice(0, 900), /ខូច/]
    ])('%s', async (_name, file, bytes, says) => {
        await act(async () => { await handleSheetImportFile(new File([bytes()], file)); });
        step(() => {});
        const text = fileText();
        expect(text).toMatch(KHMER);
        expect(text).toMatch(says);
        expect(text.replace(/Excel|CSV|\.xlsx|\.xls|\.csv/g, '').match(/[A-Za-z]{3,}/g), text).toBeNull();
        expect(sheetImportState.sheetImportWorkbook).toBeNull();
    });
});
