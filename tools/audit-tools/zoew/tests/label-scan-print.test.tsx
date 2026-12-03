/**
 * ⛔ សំណើម្ចាស់គម្រោង ៖ «ថែមកន្លែងបោះពុម្ពស្លាក មានកន្លែងស្កេន កញ្ចប់ដើម្បីបោះពុម្ពលេខទូរស័ព្ទផង ងាយស្រួលស្កេនចេញលេខភ្លាម print ភ្លាម»
 *    + ជម្រើស ៖ កន្លែងស្កេន «ក្នុងផ្ទាំងបោះពុម្ពស្លាក» (ម៉ាស៊ីនស្កេន Bluetooth/USB · វាយ · ថត 📷) · Barcode មិនទាន់មានក្នុងប្រវត្តិ ➜ «រកក្នុងជួរ «📥» និង Lookup»។
 * ⛔ ច្បាប់ ៖ `submitLabelScan()` រកតាមលំដាប់ ប្រវត្តិ (មិនគិត `openOnly`) ➜ ធុងសំរាម (បដិសេធ) ➜ ជួរ «📥» (មានលេខ) ➜ API Lookup (`attemptAutoLookup` + sink)
 *    ហើយបោះពុម្ព **ស្លាកមួយភ្លាម** ដោយ modal នៅបើក (`pdfExportView` ➜ `beginPdfPrint`) · មិនសរសេរទិន្នន័យណាមួយ · គ្មានលេខ ➜ មិនបោះពុម្ព ·
 *    ស្កេនដដែលក្នុង `LABEL_SCAN_REPEAT_MS` ➜ មិនបោះពុម្ពឡើងវិញ (🖨️ បោះពុម្ពម្ដងទៀតបាន) · Lookup ជាប់ PIN ➜ សួរ PIN រួចបោះពុម្ព ·
 *    ចម្លើយ Lookup ក្រោយប្តូរ Session ➜ ទម្លាក់ · modal បិទ ➜ កត់ត្រា តែមិនបោះពុម្ព · ម៉ាស៊ីនស្កេនពេល modal នេះនៅលើ ➜ វាល `labelScanInput` (Enter/Tab ➜ បោះពុម្ព)។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { printed, lookup, printHook } = vi.hoisted(() => ({
    printed: [] as Array<{ name: string; labels: any[] }>,
    printHook: { view: (): any => null },
    lookup: { impl: null as null | ((code: string, sink: any) => Promise<void> | void), calls: [] as string[] }
}));
vi.mock('../../../../ZoeW/src/platform/file-output', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    printCurrentView: (name: string) => {
        const view = printHook.view();
        printed.push({ name, labels: view && view.labels ? view.labels.slice() : [] });
    }
}));

import * as toastModule from '../../../../ZoeW/src/ui/toast';
import * as pinModule from '../../../../ZoeW/src/features/pin';
import * as autoLookupModule from '../../../../ZoeW/src/features/auto-lookup';
import * as registryModule from '../../../../ZoeW/src/domain/registry';
import { dataState, firebaseState, scanState, securityState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { getServerNow } from '../../../../ZoeW/src/core/clock';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import { modalIsOpen } from '../../../../ZoeW/src/core/modals';
import { ACTION_NAMES } from '../../../../ZoeW/src/core/action-registry';
import { ACTION_ALLOWLIST } from '../../../../ZoeW/src/core/runtime';
import { noteScannerKeyDown } from '../../../../ZoeW/src/app/behaviors/scanner-input';
import { armPdfExportRestore, restoreAfterPdfExport } from '../../../../ZoeW/src/features/export';
import { LABEL_PRICE_PENDING_TEXT, labelDateOf, openLabelPrintModal, resetLabelPrint } from '../../../../ZoeW/src/features/label-print';
import { LABEL_SCAN_NOT_SAVED_TEXT, LABEL_SCAN_RECENT_MAX, LABEL_SCAN_REPEAT_MS, decodeLabelScanImage, resetLabelScan, submitLabelScan } from '../../../../ZoeW/src/features/label-scan';
import { scanQueueState } from '../../../../ZoeW/src/features/scan-queue';
import { clearSensitiveModalFields } from '../../../../ZoeW/src/features/session';
import { closeModal } from '../../../../ZoeW/src/ui/modal';
import { PdfExportPrintArea } from '../../../../ZoeW/src/app/components/PdfExportPrintArea';
import { LabelPrintModal } from '../../../../ZoeW/src/app/components/modals/LabelPrintModal';
import '../../../../ZoeW/src/app/flush';
import { byId, mount, step, unmount } from './native/react-harness';

printHook.view = () => uiState.pdfExportView;
const LOOKUP_KEY = 'zoew_lookup_api_config';
const toasts: string[] = [];
const item = (id: string, phone: string, scanDate: string, codes: Array<{ code: string; locker?: string; cod?: number; dod?: number; isClosed?: boolean }>) =>
    ({ id, phone, scanDate, locker: 'N/A', barcodes: codes.map((c) => ({ code: c.code, locker: c.locker || 'N/A', cod: c.cod || 0, dod: c.dod || 0, isClosed: !!c.isClosed })) });
const recent = () => viewState.labelScanRecent;
const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); step(() => {}); };

function typeAndSubmit(code: string) {
    const field = byId('labelScanInput') as HTMLInputElement;
    step(() => {
        field.value = code;
        (field.form as HTMLFormElement).requestSubmit();
    });
}

function key(target: EventTarget, k: string, code: string, t: number) {
    const ev = new KeyboardEvent('keydown', { key: k, code, bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'timeStamp', { value: t });
    target.dispatchEvent(ev);
    const editable = target instanceof HTMLInputElement && target.type === 'text';
    if (!ev.defaultPrevented && editable && k.length === 1) (target as HTMLInputElement).value += k;
    if (!ev.defaultPrevented && k === 'Enter' && target instanceof HTMLInputElement && target.form) step(() => { target.form!.requestSubmit(); });
    return ev;
}

function hardwareScan(code: string, start: number, suffix = 'Enter') {
    let t = start;
    for (const c of code) {
        key(document.activeElement || document.body, c, /[0-9]/.test(c) ? 'Digit' + c : 'Key' + c.toUpperCase(), t);
        t += 12;
    }
    return key(document.activeElement || document.body, suffix, suffix, t);
}

beforeEach(() => {
    printed.length = 0;
    toasts.length = 0;
    lookup.impl = null;
    lookup.calls.length = 0;
    appLocalStore.removeItem(LOOKUP_KEY);
    vi.spyOn(toastModule, 'showToast').mockImplementation((t: any) => { toasts.push(String(t)); return 0; });
    vi.spyOn(autoLookupModule, 'attemptAutoLookup').mockImplementation(async (code: any, sink: any) => {
        lookup.calls.push(String(code));
        if (lookup.impl) await lookup.impl(String(code), sink);
    });
    step(() => {
        uiState.currentFilterMode = 'all';
        uiState.pdfExportView = null;
        uiState.isModalOpen = false;
        uiState.modalDisplay = {};
        uiState.modalStack = [];
        uiState.drawerOpen = false;
        uiState.notifyDrawerOpen = false;
        securityState.appIsLocked = false;
        scanQueueState.rows = [];
        dataState.scanHistory = [
            item('I1', '0960001234', '2026-10-15', [{ code: '77100000308751', locker: 'A1', cod: 6.93 }, { code: '77100000841', dod: 2.5, cod: 1, isClosed: true }]),
            item('I2', 'គ្មានលេខ', '2026-10-14', [{ code: 'NOPHONE1' }])
        ];
        dataState.deletedItems = [item('T1', '0970002222', '2026-10-10', [{ code: '7710TRASH01' }])];
    });
    mount(<><LabelPrintModal /><PdfExportPrintArea /></>);
    document.addEventListener('keydown', noteScannerKeyDown, true);
    step(() => { openLabelPrintModal({ kind: 'filter' }); });
});

afterEach(() => {
    step(() => { closeModal('labelPrintModal'); resetLabelPrint(); resetLabelScan(); restoreAfterPdfExport(); });
    document.removeEventListener('keydown', noteScannerKeyDown, true);
    window.removeEventListener('afterprint', armPdfExportRestore);
    vi.restoreAllMocks();
    unmount();
    document.body.innerHTML = '';
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    scanQueueState.rows = [];
    appLocalStore.removeItem(LOOKUP_KEY);
});

describe('ស្កេនបោះពុម្ពស្លាក ៖ ប្រវត្តិ ➜ ធុងសំរាម ➜ ជួរ «📥»', () => {
    it('⛔ Barcode ក្នុងប្រវត្តិ ➜ បោះពុម្ពស្លាកមួយភ្លាម · modal នៅបើក · វាលទទេ · ផ្ទៃបោះពុម្ពមានស្លាក ១ · លេខខ្មែរ/អក្សរតូច ➜ រកឃើញ', () => {
        const before = JSON.stringify(dataState.scanHistory);
        typeAndSubmit('77100000308751');
        expect(printed.length).toBe(1);
        expect(printed[0].name).toBe('ZoeW_label_77100000308751');
        expect(printed[0].labels).toEqual([{ phone: '0960001234', barcode: '77100000308751', date: '15/10', locker: 'A1', cod: 6.93, dod: 0 }]);
        expect(modalIsOpen('labelPrintModal')).toBe(true);
        expect((byId('labelScanInput') as HTMLInputElement).value).toBe('');
        expect(document.querySelectorAll('#pdfExportPrintArea .label').length).toBe(1);
        expect(document.querySelector('#pdfExportPrintArea .label-phone')!.textContent).toBe('0960001234');
        expect(recent()[0]).toMatchObject({ code: '77100000308751', phone: '0960001234', state: 'ok' });
        expect(document.querySelector('#labelScanRecent .label-scan-item.is-ok .label-scan-phone')!.textContent).toBe('0960001234');
        typeAndSubmit('៧៧១០០០០០៨៤១');
        expect(printed.length).toBe(2);
        expect(printed[1].labels[0]).toMatchObject({ barcode: '77100000841', cod: 1, dod: 2.5 });
        expect(recent()[0].note).toContain('យករួច');
        expect(JSON.stringify(dataState.scanHistory)).toBe(before);
    });

    it('⛔ ស្កេនដដែលភ្លាមៗ (ម៉ាស៊ីនអាន ២ ដង) ➜ មិនបោះពុម្ពឡើងវិញ · 🖨️ ក្នុងបញ្ជី ➜ បោះពុម្ពម្ដងទៀត · ក្រោយ LABEL_SCAN_REPEAT_MS ➜ បោះពុម្ពបាន', () => {
        const nowSpy = vi.spyOn(Date, 'now');
        const t0 = 1_800_000_000_000;
        nowSpy.mockReturnValue(t0);
        typeAndSubmit('77100000308751');
        typeAndSubmit('77100000308751');
        expect(printed.length).toBe(1);
        step(() => { (document.querySelector('#labelScanRecent .label-scan-actions button') as HTMLButtonElement).click(); });
        expect(printed.length).toBe(2);
        nowSpy.mockReturnValue(t0 + LABEL_SCAN_REPEAT_MS + 1);
        typeAndSubmit('77100000308751');
        expect(printed.length).toBe(3);
    });

    it('គ្មានលេខទូរស័ព្ទ ➜ មិនបោះពុម្ព · ធុងសំរាម ➜ បដិសេធ · បញ្ជីថ្មីៗ ≤ LABEL_SCAN_RECENT_MAX', () => {
        typeAndSubmit('NOPHONE1');
        expect(printed.length).toBe(0);
        expect(recent()[0]).toMatchObject({ code: 'NOPHONE1', state: 'warn', row: null });
        expect(recent()[0].note).toContain('គ្មានលេខទូរស័ព្ទ');
        typeAndSubmit('7710TRASH01');
        expect(printed.length).toBe(0);
        expect(recent()[0].note).toContain('ធុងសំរាម');
        expect(lookup.calls).toEqual([]);
        for (let i = 0; i < LABEL_SCAN_RECENT_MAX + 3; i++) typeAndSubmit('MISSING' + i);
        expect(recent().length).toBe(LABEL_SCAN_RECENT_MAX);
        expect(recent()[0].note).toContain('ភ្ជាប់ API Lookup');
        expect(document.querySelectorAll('#labelScanRecent .label-scan-item').length).toBe(LABEL_SCAN_RECENT_MAX);
    });

    it('⛔ ជួរ «📥» (មានលេខ) ➜ បោះពុម្ពថ្ងៃនេះ · «មិនទាន់បញ្ចូលប្រវត្តិ» · មិនសរសេរប្រវត្តិ ឬជួរ · ជួរគ្មានលេខ ➜ មិនយក', () => {
        step(() => {
            scanQueueState.rows = [
                { code: '7710QUEUE001', state: 'found', phone: '0975000111', cod: 3, dod: 0.5, from: '', note: '' },
                { code: '7710QUEUE002', state: 'missing', phone: '', cod: 0, dod: 0, from: '', note: '⚠️' }
            ];
        });
        const history = JSON.stringify(dataState.scanHistory);
        const queue = JSON.stringify(scanQueueState.rows);
        typeAndSubmit('7710queue001');
        expect(printed.length).toBe(1);
        expect(printed[0].labels[0]).toEqual({ phone: '0975000111', barcode: '7710QUEUE001', date: labelDateOf(getZoneDateKey(getServerNow(), 0)), locker: '', cod: 3, dod: 0.5 });
        expect(recent()[0].note).toContain('📥');
        expect(recent()[0].note).toContain(LABEL_SCAN_NOT_SAVED_TEXT);
        typeAndSubmit('7710QUEUE002');
        expect(printed.length).toBe(1);
        expect(JSON.stringify(dataState.scanHistory)).toBe(history);
        expect(JSON.stringify(scanQueueState.rows)).toBe(queue);
    });
});

describe('ស្កេនបោះពុម្ពស្លាក ៖ ការកែតម្លៃមិនទាន់ចប់', () => {
    it('⛔ តម្រងមានការកែតម្លៃមិនទាន់ចប់ ➜ modal បើក សាររង់ចាំ · ប៊ូតុងបោះពុម្ពតម្រងបិទ · ជួរមួយ ➜ បដិសេធ (toast) · ស្កេន Barcode នោះ ➜ មិនបោះពុម្ព', () => {
        step(() => {
            closeModal('labelPrintModal');
            dataState.scanHistory = [Object.assign(item('P1', '0960005555', '2026-10-15', [{ code: '7710PRICE001', cod: 2 }]), { pricePending: { phase: 'admitted' } })];
        });
        step(() => { expect(openLabelPrintModal({ kind: 'filter' })).toBe(true); });
        expect(viewState.labelPrintSummary).toBe(LABEL_PRICE_PENDING_TEXT);
        expect((document.querySelector('#labelPrintModal .btn-confirm') as HTMLButtonElement).disabled).toBe(true);
        typeAndSubmit('7710PRICE001');
        expect(printed.length).toBe(0);
        expect(recent()[0]).toMatchObject({ code: '7710PRICE001', state: 'warn', note: LABEL_PRICE_PENDING_TEXT });
        step(() => closeModal('labelPrintModal'));
        step(() => { expect(openLabelPrintModal({ kind: 'item', id: 'P1' })).toBe(false); });
        expect(modalIsOpen('labelPrintModal')).toBe(false);
        expect(toasts[toasts.length - 1]).toBe(LABEL_PRICE_PENDING_TEXT);
    });
});

describe('ស្កេនបោះពុម្ពស្លាក ៖ API Lookup', () => {
    beforeEach(() => {
        appLocalStore.setItem(LOOKUP_KEY, JSON.stringify({ enabled: true, fastMode: true, url: 'https://zoew.example/.netlify/functions/zto-order-detail?barcode={barcode}', phoneField: 'phone', codField: 'cod', dodField: 'dod' }));
    });

    it('⛔ មិនមានក្នុងប្រវត្តិ/ជួរ ➜ Lookup ➜ ⏳ រង់ចាំ (ស្កេនដដែលមិនសួរ ២ ដង) ➜ រកឃើញ ➜ បោះពុម្ព · ព័ត៌មានប្រភព · មិនសរសេរទិន្នន័យ', async () => {
        let answer: () => void = () => {};
        lookup.impl = (code, sink) => new Promise<void>((resolve) => {
            answer = () => { sink.status('success', '✅ រកឃើញពី ZTO (0.4 វិ.)'); sink.fill('096 555 0001', '4.5', 0, 'VN'); resolve(); };
        });
        typeAndSubmit('7710LOOK0001');
        await settle();
        expect(recent()[0]).toMatchObject({ code: '7710LOOK0001', state: 'wait' });
        expect(document.querySelector('#labelScanRecent .label-scan-item.is-wait')).toBeTruthy();
        typeAndSubmit('7710LOOK0001');
        await settle();
        expect(lookup.calls).toEqual(['7710LOOK0001']);
        expect(printed.length).toBe(0);
        answer();
        await settle();
        expect(printed.length).toBe(1);
        expect(printed[0].labels[0]).toMatchObject({ barcode: '7710LOOK0001', cod: 4.5, dod: 0 });
        expect(printed[0].labels[0].phone).toBe(recent()[0].phone);
        expect(recent()[0].state).toBe('ok');
        expect(recent()[0].note).toContain('ZTO');
        expect(recent()[0].note).toContain(LABEL_SCAN_NOT_SAVED_TEXT);
        expect(dataState.scanHistory.length).toBe(2);
        expect(scanQueueState.rows).toEqual([]);
    });

    it('រកមិនឃើញ ➜ ⚠️ សារ Lookup · រវល់ ➜ ស្កេនម្ដងទៀត · គ្មានចម្លើយ ➜ សារលំនាំ · រកឃើញតែគ្មានលេខ ➜ មិនបោះពុម្ព', async () => {
        lookup.impl = (code, sink) => { sink.miss('⚠️ ZTO មិនឃើញទិន្នន័យសម្រាប់ Barcode នេះ'); };
        typeAndSubmit('7710MISS001');
        await settle();
        expect(recent()[0]).toMatchObject({ state: 'warn', note: '⚠️ ZTO មិនឃើញទិន្នន័យសម្រាប់ Barcode នេះ' });
        lookup.impl = (code, sink) => { sink.busy(); };
        typeAndSubmit('7710BUSY001');
        await settle();
        expect(recent()[0].note).toContain('រវល់');
        lookup.impl = (code, sink) => { sink.status('loading', '🔎 កំពុងស្វែងរកពី ZTO...'); };
        typeAndSubmit('7710SILENT1');
        await settle();
        expect(recent()[0].note).toContain('មិនឆ្លើយ');
        lookup.impl = (code, sink) => { sink.fill('', 1, 0, ''); };
        typeAndSubmit('7710NOPHONE');
        await settle();
        expect(recent()[0].note).toContain('គ្មានលេខទូរស័ព្ទ');
        expect(printed.length).toBe(0);
    });

    it('⛔ Lookup ជាប់ PIN ➜ សួរ PIN (labelScanUnlock) ➜ ដោះសោ ➜ ស្វែងរកម្ដងទៀត ➜ បោះពុម្ព', async () => {
        let target: null | (() => void) = null;
        const pin = vi.spyOn(pinModule, 'requestPinBeforeConfig').mockImplementation((fn: any, key?: any) => { target = fn; expect(key).toBe('labelScanUnlock'); });
        lookup.impl = (code, sink) => { sink.locked(); };
        typeAndSubmit('7710LOCK001');
        await settle();
        expect(pin).toHaveBeenCalledTimes(1);
        expect(recent()[0].note).toContain('PIN');
        expect(printed.length).toBe(0);
        lookup.impl = (code, sink) => { sink.fill('0961110000', 0, 0, ''); };
        step(() => { target!(); });
        await settle();
        expect(printed.length).toBe(1);
        expect(printed[0].labels[0]).toMatchObject({ barcode: '7710LOCK001', phone: '0961110000' });
        expect(recent().filter((e) => e.code === '7710LOCK001').length).toBe(1);
    });

    it('⛔ ចម្លើយ Lookup ក្រោយប្តូរ Session (auth/database) ➜ ទម្លាក់ គ្មានការបោះពុម្ព · modal បិទ ➜ កត់ត្រា តែមិនបោះពុម្ព', async () => {
        let answer: () => void = () => {};
        lookup.impl = (code, sink) => new Promise<void>((resolve) => { answer = () => { sink.fill('0962220000', 1, 0, ''); resolve(); }; });
        typeAndSubmit('7710SWITCH1');
        await settle();
        const generation = firebaseState.authGeneration;
        step(() => { firebaseState.authGeneration = generation + 1; });
        answer();
        await settle();
        expect(printed.length).toBe(0);
        expect(recent().some((e) => e.code === '7710SWITCH1')).toBe(false);
        step(() => { firebaseState.authGeneration = generation; });
        typeAndSubmit('7710CLOSED1');
        await settle();
        step(() => closeModal('labelPrintModal'));
        answer();
        await settle();
        expect(printed.length).toBe(0);
        expect(recent()[0]).toMatchObject({ code: '7710CLOSED1', state: 'ok', phone: '0962220000' });
    });
});

describe('ស្កេនបោះពុម្ពស្លាក ៖ ម៉ាស៊ីនស្កេន · រូបភាព · ខ្សែភ្ជាប់', () => {
    it('⛔ ម៉ាស៊ីនស្កេន (Bluetooth/USB) ពេល modal នេះនៅលើ ➜ តួអក្សរចូល labelScanInput (focus នៅ checkbox ក៏ដោយ) · Enter ➜ បោះពុម្ព · Tab ➜ បោះពុម្ព មិនរំកិល focus', () => {
        step(() => { (byId('labelShowMoney') as HTMLInputElement).focus(); });
        hardwareScan('77100000308751', 1000);
        expect(printed.length).toBe(1);
        expect(printed[0].labels[0].barcode).toBe('77100000308751');
        expect(document.activeElement).toBe(byId('labelScanInput'));
        const tab = hardwareScan('77100000841', 5000, 'Tab');
        expect(tab.defaultPrevented).toBe(true);
        expect(printed.length).toBe(2);
        expect(printed[1].labels[0].barcode).toBe('77100000841');
        expect((byId('labelScanInput') as HTMLInputElement).value).toBe('');
    });

    it('📷 រូបភាព ➜ អាន Barcode ➜ ផ្លូវដដែល (បោះពុម្ព) · កម្មវិធីអានមិនទាន់រួច ➜ សារ', () => {
        let onCode: ((text: string) => void) | undefined;
        const read = vi.spyOn(registryModule, 'readImageFileBarcode').mockImplementation((file: any, cb?: any) => { onCode = cb; });
        const blob = new Blob(['x'], { type: 'image/png' });
        const previous = scanState.codeReader;
        step(() => { scanState.codeReader = previous || ({} as any); });
        decodeLabelScanImage({ target: { files: [blob] } });
        expect(read).toHaveBeenCalledTimes(1);
        step(() => { onCode!('77100000308751'); });
        expect(printed.length).toBe(1);
        step(() => { scanState.codeReader = null as any; });
        decodeLabelScanImage({ target: { files: [blob] } });
        expect(read).toHaveBeenCalledTimes(1);
        expect(toasts[toasts.length - 1]).toContain('មិនទាន់រួចរាល់');
        step(() => { scanState.codeReader = previous; });
    });

    it('⛔ ខ្សែភ្ជាប់ ៖ សកម្មភាព ៥ ក្នុង ACTION_REGISTRY និង mirror · logout ➜ បញ្ជីទទេ · submitLabelScan ទទេ ➜ គ្មាន', () => {
        for (const name of ['submitLabelScanForm', 'decodeLabelScanImage', 'pickLabelScanPhoto', 'reprintLabelScan', 'saveLabelScanImage']) {
            expect(ACTION_NAMES).toContain(name);
            expect(ACTION_ALLOWLIST).toContain(name);
        }
        expect(submitLabelScan('   ')).toBe(false);
        typeAndSubmit('77100000308751');
        expect(recent().length).toBe(1);
        step(() => clearSensitiveModalFields());
        expect(recent()).toEqual([]);
        expect(modalIsOpen('labelPrintModal')).toBe(false);
    });
});
