import { createRequire } from 'node:module';
import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SheetImportModal } from '../../../../ZoeW/src/app/components/modals/SheetImportModal';
import { firebaseState, sheetImportState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { loadedScriptPromises } from '../../../../ZoeW/src/features/export';
import { clearSheetImportSession, handleSheetImportFile, loadSheetImportSelectedSheet, runSheetImport, runSheetImportClear, setSheetImportMsg, showSheetImportConfigSummary, showSheetImportPart } from '../../../../ZoeW/src/features/sheet-import';
import { openModalHelper } from '../../../../ZoeW/src/ui/modal';
import { acceptFixtureSession, configureFixtureBackend } from './helpers/accepted-session';
import { byId, mount, step, unmount } from './native/react-harness';

// «នាំចូល Excel ទៅ Sheet» លើផ្ទាំង React ពិត ៖ បុគ្គលិកចុចប៊ូតុង ➜ អ្វីនៅសល់លើអេក្រង់ និងអ្វីចេញទៅ Apps Script។
const URL_A = 'https://script.google.com/macros/s/SYNTHETIC-A/exec', URL_B = 'https://script.google.com/macros/s/SYNTHETIC-B/exec';
const shownParts = () => Object.keys(viewState.siParts).filter((id) => viewState.siParts[id]).sort();
const messages = () => ['siConfigMsg', 'siFileMsg', 'siMapMsg', 'siActionMsg', 'siClearMsg'].map((id) => (byId(id).textContent || '').trim());
const press = (label: string) => {
    const found = [...byId('sheetImportModal').querySelectorAll('button')].filter((button) => (button.textContent || '').trim() === label);
    expect(found, label).toHaveLength(1);
    step(() => found[0].click());
};
const type = (id: string, value: string) => { (byId(id) as HTMLInputElement).value = value; };
const valueOf = (id: string) => (byId(id) as HTMLInputElement).value;
// Apps Script ក្លែង ៖ ឆ្លើយ `status` · `prepare` (ការផ្គូផ្គង Column តាមឈ្មោះ) · `prepareWrite` ហើយធ្វើឲ្យចម្លើយនៃ `import` បាត់។
let sent: Array<{ url: string; action: string; intent?: string }>;
let made: number;
const script = async (url: any, init: any) => {
    const body = JSON.parse(init.body);
    sent.push({ url: String(url), action: body.action, intent: body.payload?.intent?.id });
    const reply = (data: unknown) => new Response(JSON.stringify({ ok: true, scriptVersion: 99, data }), { status: 200 });
    if (body.action === 'prepare') {
        const at = (name: string) => body.headers.indexOf(name);
        return reply({ signature: 's', source: 'auto', mapping: { barcode: at('Barcode'), dod: at('DOD'), cod: at('COD'), phone: at('Phone') } });
    }
    if (body.action === 'status') return reply({ writeProtocol: 1, writeScope: 'a'.repeat(64), sheetName: 'Tab', spreadsheetName: 'S', rowCount: 0 });
    if (body.action === 'prepareWrite') return reply({ protocol: 1, intent: { id: '00000000-0000-4000-8000-' + String(++made).padStart(12, '0'), kind: 'import', sourceHash: 'h', preparedAt: made } });
    throw new TypeError('the reply was lost');
};
const signIn = (uid: string) => { firebaseState.auth = { currentUser: { uid } } as any; acceptFixtureSession(); };

beforeEach(() => {
    appLocalStore.clear();
    Object.assign(firebaseState, { fb: null, db: null, isInitializingFirebase: false, serverClockTrusted: true, sessionExpiryCheck: 'live' });
    configureFixtureBackend('sheet-import-session');
    signIn('sheet-user-1');
    sent = []; made = 0;
    vi.stubGlobal('confirm', vi.fn(() => true));
    vi.stubGlobal('fetch', vi.fn(script));
    uiState.modalDisplay = {}; uiState.modalStack = [];
    mount(<SheetImportModal />);
    step(() => { clearSheetImportSession(); openModalHelper('sheetImportModal'); });
});
afterEach(() => {
    step(() => clearSheetImportSession());
    unmount();
    vi.unstubAllGlobals();
    firebaseState.auth = null as any;
    appLocalStore.clear();
});

it('បិទផ្ទាំង ➜ URL · ពាក្យសម្ងាត់ · សារ មិននៅសល់សម្រាប់អ្នកបន្ទាប់', () => {
    type('siApiUrlInput', URL_A);
    type('siApiPasswordInput', 'synthetic-password');
    step(() => {
        for (const id of ['siConfigMsg', 'siFileMsg', 'siMapMsg', 'siActionMsg', 'siClearMsg']) setSheetImportMsg(id, 'សារ ' + id, 'ok');
    });
    expect(messages().every(Boolean)).toBe(true);
    press('បិទ');
    expect([valueOf('siApiUrlInput'), valueOf('siApiPasswordInput')]).toEqual(['', '']);
    expect(messages()).toEqual(['', '', '', '', '']);
    expect(shownParts()).toEqual(['siConfigForm']);
    expect(uiState.modalDisplay.sheetImportModal).toBe('none');
});

it('«កែការតភ្ជាប់» ➜ ប្រអប់ URL បើក · ជំហានផ្សេងបិទ · សារចាស់បាត់', () => {
    step(() => {
        sheetImportState.sheetImportUrl = URL_A;
        showSheetImportConfigSummary();
        showSheetImportPart('siMapCard', true); showSheetImportPart('siActionCard', true);
        setSheetImportMsg('siConfigMsg', 'ពាក្យសម្ងាត់មិនត្រឹមត្រូវ', 'bad');
    });
    expect(shownParts()).toEqual(['siActionCard', 'siClearCard', 'siConfigEditRow', 'siConfigSummary', 'siFileCard', 'siMapCard']);
    press('កែការតភ្ជាប់');
    expect(shownParts()).toEqual(['siConfigForm']);
    expect(messages()[0]).toBe('');
});

const SHEET_ROWS = [['បញ្ជីប្រចាំថ្ងៃ', '', '', ''], ['', '   ', '', ''], ['Barcode', 'DOD', 'COD', 'Phone'], ['PARCEL-A', 1.5, 12, '012345678'], ['PARCEL-B', 0, 7.25, '']];
const openWorkbook = async (rows: any[][], url = URL_A) => {
    Object.assign(sheetImportState, { sheetImportUrl: url, sheetImportPassword: 'synthetic-password', sheetImportBusy: false });
    vi.stubGlobal('XLSX', { utils: { sheet_to_json: () => rows } });
    sheetImportState.sheetImportWorkbook = { SheetNames: ['Tab'], Sheets: { Tab: {} } } as any;
    uiState.sheetImportView = { ...uiState.sheetImportView!, sheetNames: ['Tab'], sheetValue: 'Tab' };
    await act(async () => { await loadSheetImportSelectedSheet(); });
    step(() => {});
};

it('ឯកសារមានចំណងជើង និងជួរទទេខាងលើ ➜ រកឃើញជួរ header ពិត · ប្រាក់ និងលេខចូលត្រូវ Column', async () => {
    await openWorkbook(SHEET_ROWS);
    expect(valueOf('siHeaderRowInput')).toBe('3');
    expect(sheetImportState.sheetImportHeaders).toEqual(['Barcode', 'DOD', 'COD', 'Phone']);
    expect([...byId('siPreviewBody').querySelectorAll('tr')].map((row) => [...row.children].map((cell) => cell.textContent).join('|')))
        .toEqual(['PARCEL-A|1.50|12.00|012345678', 'PARCEL-B|0.00|7.25|']);
});

it('⛔ លុយ ៖ ឯកសារមាន header ២ ជួរ · បុគ្គលិកកែលេខជួរ header ➜ DOD និង COD អានឡើងវិញពីជួរនោះភ្លាម', async () => {
    const parcel = () => [...byId('siPreviewBody').querySelectorAll('tr')].map((row) => [...row.children].map((cell) => cell.textContent).join('|')).find((line) => line.startsWith('PARCEL-A'));
    await openWorkbook([['Barcode', 'DOD', 'COD', 'Phone'], ['Barcode', 'COD', 'DOD', 'Phone'], ['PARCEL-A', 1.5, 12, '012345678']]);
    expect(valueOf('siHeaderRowInput')).toBe('1');
    expect(sheetImportState.sheetImportHeaders).toEqual(['Barcode', 'DOD', 'COD', 'Phone']);
    expect(parcel()).toBeUndefined();
    type('siHeaderRowInput', '2');
    await act(async () => { byId('siHeaderRowInput').dispatchEvent(new Event('change', { bubbles: true })); });
    step(() => {});
    expect(sheetImportState.sheetImportHeaders).toEqual(['Barcode', 'COD', 'DOD', 'Phone']);
    expect(parcel()).toBe('PARCEL-A|12.00|1.50|012345678');
});

it('«ជ្រើសឯកសារផ្សេង» ➜ គ្មានជួរ · សារ ឬប៊ូតុងនាំចូលនៃឯកសារមុន', async () => {
    await openWorkbook(SHEET_ROWS);
    step(() => {
        showSheetImportPart('siMapCard', true); showSheetImportPart('siActionCard', true);
        for (const id of ['siFileMsg', 'siMapMsg', 'siActionMsg']) setSheetImportMsg(id, 'សារនៃឯកសារមុន', 'ok');
    });
    expect((byId('siImportBtn') as HTMLButtonElement).disabled).toBe(false);
    press('ជ្រើសឯកសារផ្សេង');
    expect(messages()).toEqual(['', '', '', '', '']);
    expect(shownParts()).toEqual(['siConfigForm']);
    expect((byId('siImportBtn') as HTMLButtonElement).disabled).toBe(true);
    expect(sheetImportState.sheetImportSheetRows).toEqual([]);
    expect(byId('siChips').textContent).toBe('');
});

it('ចម្លើយបាត់ ➜ គណនី · ហាង · URL ផ្សេង មិនយកកំណត់ត្រានោះទៅប្រើ · តែម្ចាស់ដើមផ្ញើលេខប្រតិបត្តិការដដែល', async () => {
    const importAs = async (uid: string, url: string) => {
        signIn(uid);
        await openWorkbook(SHEET_ROWS, url);
        sent.length = 0;
        await act(async () => { await runSheetImport(); });
        step(() => {});
        expect(messages()[3]).toMatch(/^⏳/);
        const imports = sent.filter((request) => request.action === 'import');
        expect(imports.map((request) => request.url)).toEqual([url]);
        return [sent.filter((request) => request.action === 'prepareWrite').length, Number(imports[0].intent!.slice(-12))];
    };
    const shopA = appLocalStore.getItem('zoew_firebase_config')!;
    expect(await importAs('sheet-user-1', URL_A)).toEqual([1, 1]);
    expect(await importAs('sheet-user-2', URL_A)).toEqual([1, 2]);
    expect(await importAs('sheet-user-1', URL_B)).toEqual([1, 3]);
    configureFixtureBackend('sheet-import-other-shop');
    expect(await importAs('sheet-user-1', URL_A)).toEqual([1, 4]);
    appLocalStore.setItem('zoew_firebase_config', shopA);
    firebaseState.firebaseConfig = JSON.parse(shopA);
    expect(await importAs('sheet-user-1', URL_A)).toEqual([0, 1]);
});

it('អូសឯកសារមកទម្លាក់ ➜ ប្រអប់ភ្លឺពេលអូសលើ · ឯកសារដំបូងចូលអាន · browser មិនបើកឯកសារជំនួស App', async () => {
    vi.stubGlobal('XLSX', createRequire(import.meta.url)('../../../../ZoeW/public/vendor/xlsx.full.min.js'));
    (loadedScriptPromises as Record<string, unknown>).xlsx = Promise.resolve();
    Object.assign(sheetImportState, { sheetImportUrl: URL_A, sheetImportPassword: 'synthetic-password', sheetImportBusy: false });
    step(() => showSheetImportConfigSummary());
    const drag = (kind: string, files: File[] = []) => {
        const event: any = new Event(kind, { bubbles: true, cancelable: true });
        event.dataTransfer = { files, types: ['Files'] };
        step(() => { byId('siDrop').dispatchEvent(event); });
        return [event.defaultPrevented, byId('siDrop').classList.contains('si-drop-hot')];
    };
    expect(byId('siDrop').classList.contains('si-drop-hot')).toBe(false);
    expect(drag('dragenter')).toEqual([true, true]);
    expect(drag('dragover')).toEqual([true, true]);
    expect(drag('dragleave')).toEqual([true, false]);
    drag('dragover');
    expect(drag('drop')).toEqual([true, false]);
    expect(sheetImportState.sheetImportSheetRows).toEqual([]);
    const file = (name: string, code: string) => new File(['Barcode,DOD,COD,Phone\n' + code + ',1,2,012345678\n'], name, { type: 'text/csv' });
    drag('dragover');
    await act(async () => {
        drag('drop', [file('first.csv', 'PARCEL-FIRST'), file('second.csv', 'PARCEL-SECOND')]);
        await vi.waitFor(() => expect(sheetImportState.sheetImportSheetRows).toHaveLength(2));
    });
    step(() => {});
    expect(byId('siDrop').classList.contains('si-drop-hot')).toBe(false);
    expect(messages()[1]).toBe('អាន «first.csv» រួចរាល់');
    expect(byId('siPreviewBody').textContent).toContain('PARCEL-FIRST');
    delete (loadedScriptPromises as Record<string, unknown>).xlsx;
});

it('ចុចប្រអប់ «ជ្រើសឯកសារ» ➜ អ្នកជ្រើសឯកសាររបស់ឧបករណ៍បើក', () => {
    const opened = vi.spyOn(byId('siFileInput'), 'click').mockImplementation(() => {});
    step(() => byId('siDrop').click());
    expect(opened).toHaveBeenCalledTimes(1);
});

it.each(['import', 'clear'] as const)('%s ចប់រួច ➜ ធ្វើម្តងទៀតជាប្រតិបត្តិការថ្មី (មិនយកចម្លើយចាស់ ដោយ Sheet មិនប្រែ)', async (kind) => {
    vi.stubGlobal('XLSX', createRequire(import.meta.url)('../../../../ZoeW/public/vendor/xlsx.full.min.js'));
    (loadedScriptPromises as Record<string, unknown>).xlsx = Promise.resolve();
    const intents: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: any, init: any) => {
        const body = JSON.parse(init.body), reply = (data: unknown) => new Response(JSON.stringify({ ok: true, scriptVersion: 99, data }), { status: 200 });
        if (body.action === 'prepareWrite') return reply({ protocol: 1, intent: { id: '00000000-0000-4000-8000-' + String(++made).padStart(12, '0'), kind, sourceHash: 'h', preparedAt: made } });
        if (body.action !== kind) return script(url, init);
        const intent = kind === 'clear' ? body.intent : body.payload.intent;
        intents.push(intent.id);
        return reply({ importReceipt: { v: 1, id: intent.id, sourceHash: 'h', revision: '1', current: true }, importCurrent: true, added: 1, updated: 0, unchanged: 0, rowsAfter: 1, removed: 1 });
    }));
    Object.assign(sheetImportState, { sheetImportUrl: URL_A, sheetImportPassword: 'synthetic-password', sheetImportBusy: false });
    try {
        for (let round = 0; round < 2; round++) {
            if (kind === 'import') await act(async () => { await handleSheetImportFile(new File(['Barcode,DOD,COD,Phone\nPARCEL-A,1,2,012345678\n'], 'day.csv', { type: 'text/csv' })); });
            await act(async () => { await (kind === 'import' ? runSheetImport() : runSheetImportClear()); });
            step(() => {});
            expect(messages()[kind === 'import' ? 3 : 4]).toMatch(/^✅/);
        }
        expect(intents.map((id) => Number(id.slice(-12)))).toEqual([1, 2]);
    } finally { delete (loadedScriptPromises as Record<string, unknown>).xlsx; }
});
