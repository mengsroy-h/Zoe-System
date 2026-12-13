/**
 * សំណើម្ចាស់គម្រោង ៖ «ស្កេន Barcode ភ្លាម បោះពុម្ពលេខទូរស័ព្ទ និងតម្លៃភ្លាម» លើម៉ាស៊ីន Niimbot (ដូច NiimBlue · គ្មាន region lock) ៖
 * ស្លាកលំនាំដើម 48×30 mm នៅ 203 dpi = 384×240 ចំណុច · ម៉ាស៊ីន 300 dpi គូរតាម dpi របស់វា · ទទឹងមិនលើសក្បាលព្រីន ·
 * ព្រីនភ្លាមតែពេលភ្ជាប់រួច ហើយបើក «ព្រីនភ្លាម» · ផ្តាច់ ➜ ស្ថានភាព off · UUID សេវា Niimbot មុនសេវា SIG។
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const drawn: Array<{ text: string; x: number; y: number; px: number; sx: number; width: number }> = [];
const canvases: Array<{ width: number; height: number }> = [];
const tasks: Array<{ name: string; options: any; calls: string[] }> = [];
const encoded: Array<{ direction: string; size: { width: number; height: number } }> = [];
let failNextPrint = false;

vi.mock('../../../../ZoeW/src/services/history-write', async (orig) => ({
    ...(await orig<typeof import('../../../../ZoeW/src/services/history-write')>()),
    playBeep: () => {}
}));

vi.mock('../../../../ZoeW/src/platform/document-io', async (orig) => ({
    ...(await orig<typeof import('../../../../ZoeW/src/platform/document-io')>()),
    createScratchCanvas: () => {
        const canvas: any = { width: 0, height: 0 };
        const ctx: any = {
            font: '',
            fillRect: () => {},
            measureText: (t: string) => ({ width: t.length * (parseInt(String(ctx.font).split(' ')[1], 10) || 10) * 0.5 }),
            t: { x: 0, y: 0, sx: 1 },
            stack: [] as Array<{ x: number; y: number; sx: number }>,
            save: () => { ctx.stack.push({ ...ctx.t }); },
            restore: () => { ctx.t = ctx.stack.pop() || { x: 0, y: 0, sx: 1 }; },
            translate: (x: number, y: number) => { ctx.t = { ...ctx.t, x: ctx.t.x + x * ctx.t.sx, y: ctx.t.y + y }; },
            scale: (x: number) => { ctx.t = { ...ctx.t, sx: ctx.t.sx * x }; },
            fillText: (text: string, x: number, y: number) => {
                const px = parseInt(String(ctx.font).split(' ')[1], 10);
                drawn.push({ text, x: ctx.t.x + x * ctx.t.sx, y: ctx.t.y + y, px, sx: ctx.t.sx, width: ctx.measureText(text).width * ctx.t.sx });
            }
        };
        canvas.getContext = () => ctx;
        canvases.push(canvas);
        return canvas;
    }
}));

vi.mock('@mmote/niimbluelib', () => ({
    PageColorType: { SingleColor: 0 },
    LabelType: { WithGaps: 1 },
    ImageEncoder: {
        encodeCanvas: (canvas: any, _color: number, direction: string) => {
            encoded.push({ direction, size: { width: canvas.width, height: canvas.height } });
            return { cols: canvas.width, rows: canvas.height, rowsData: [] };
        }
    }
}));

type Handler = () => void;
class FakeClient {
    connected = false;
    handlers: Record<string, Handler[]> = {};
    meta: any = { model: 'B21', dpi: 203, printDirection: 'top', densityDefault: 3 };
    info: any = { printheadWidth: 384 };
    protocol = {
        newPrintTask: (name: string, options: any) => {
            const task = { name, options, calls: [] as string[] };
            tasks.push(task);
            return {
                printInit: async () => { task.calls.push('init'); },
                printPage: async (_img: any, qty: number) => { task.calls.push('page:' + qty); if (failNextPrint) { failNextPrint = false; throw new Error('paper jam'); } },
                waitForFinished: async () => { task.calls.push('wait'); },
                printEnd: async () => { task.calls.push('end'); return true; }
            };
        }
    };
    on(name: string, fn: Handler) { (this.handlers[name] = this.handlers[name] || []).push(fn); return this; }
    emit(name: string) { (this.handlers[name] || []).forEach((fn) => fn()); }
    onConnect: (() => void) | null = null;
    async connect() { this.connected = true; if (this.onConnect) this.onConnect(); return { deviceName: 'B21-H123', result: 1 }; }
    async disconnect() { this.connected = false; }
    isConnected() { return this.connected; }
    getModelMetadata() { return this.meta; }
    getPrintTaskType() { return 'B21_V1'; }
    getPrinterInfo() { return this.info; }
}

const clients: FakeClient[] = [];
let support: 'native' | 'web' | 'none' = 'native';
let nextOnConnect: ((c: FakeClient) => void) | null = null;
vi.mock('../../../../ZoeW/src/platform/niimbot-transport', async (orig) => ({
    ...(await orig<typeof import('../../../../ZoeW/src/platform/niimbot-transport')>()),
    labelPrinterSupport: () => support,
    createNiimbotClient: async () => {
        if (support === 'none') return null;
        const c = new FakeClient();
        const hook = nextOnConnect;
        nextOnConnect = null;
        if (hook) c.onConnect = () => hook(c);
        clients.push(c);
        return c;
    }
}));

import { resetPhoneView, showScannedPhone } from '../../../../ZoeW/src/features/phone-view';
import {
    connectLabelPrinter, disconnectLabelPrinter, labelDots, labelPrinterState, phoneLabelBoxes, phoneLabelDate, phoneLabelSize, phoneLabelText,
    printLatestPhoneLabel, toggleLabelAutoPrint
} from '../../../../ZoeW/src/features/label-printer';
import { niimbotServiceRank, NIIMBOT_BLE_SERVICES } from '../../../../ZoeW/src/platform/niimbot-transport';
import { LABEL_AUTO_PRINT_KEY } from '../../../../ZoeW/src/core/storage-keys';
import { dataState } from '../../../../ZoeW/src/core/state';

const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); };
const historyItem = (code: string, phone: string, cod: number, scanDate = '2026-12-13') => ({
    id: 'h-' + code, phone, scanDate, locker: 'A12', createdAt: Date.now(),
    barcodes: [{ code, locker: 'B7', cod, dod: 0, isClosed: false, isDeducted: false, createdAt: Date.now() }]
});

beforeEach(async () => {
    await disconnectLabelPrinter();
    drawn.length = 0;
    canvases.length = 0;
    tasks.length = 0;
    encoded.length = 0;
    clients.length = 0;
    support = 'native';
    labelPrinterState.autoPrint = true;
    resetPhoneView();
    dataState.scanHistory = [];
    dataState.deletedItems = [];
});

describe('ទំហំស្លាក', () => {
    it('48×30 mm នៅ 203 dpi = 384×240 ចំណុច (ស្មើក្បាលព្រីន B1/B21)', () => {
        expect(labelDots(48, 203)).toBe(384);
        expect(labelDots(30, 203)).toBe(240);
        expect(phoneLabelSize(203, 384, 'top')).toEqual({ width: 384, height: 240 });
    });
    it('300 dpi គូរច្បាស់ជាង ហើយមិនលើសក្បាលព្រីន 576', () => {
        expect(phoneLabelSize(300, 576, 'top')).toEqual({ width: 568, height: 352 });
        expect(phoneLabelSize(300, 384, 'top').width).toBe(384);
        expect(phoneLabelSize(300, 200, 'left').height).toBe(200);
        expect(phoneLabelSize(0, 0, 'top')).toEqual({ width: 384, height: 240 });
    });
    it('លេខទូរស័ព្ទធំបំផុតនៅលើ · តម្លៃនៅកណ្តាល · Barcode តូចនៅក្រោម · ស្ថិតក្នុងស្លាក', () => {
        const boxes = phoneLabelBoxes(phoneLabelText({ phone: '012345678', cod: 6.93, dod: 0, code: 'ZT1', locker: 'B7', date: '2026-12-03' }), 240);
        expect(boxes.map((b) => b.text)).toEqual(['012345678', 'COD $6.93', 'B7  ZT1']);
        expect(boxes.map((b) => b.aside)).toEqual(['', '03/12', '']);
        expect(boxes[0].size).toBeGreaterThan(boxes[1].size);
        expect(boxes[1].size).toBeGreaterThan(boxes[2].size);
        for (const b of boxes) {
            expect(b.y - b.size / 2).toBeGreaterThanOrEqual(0);
            expect(b.y + b.size / 2).toBeLessThanOrEqual(240);
        }
    });
});

describe('ថ្ងៃ/ខែ លើស្លាក', () => {
    it('ថ្ងៃ/ខែ យកពីថ្ងៃកញ្ចប់ (scanDate) ជា DD/MM', () => {
        expect(phoneLabelDate('2026-12-13')).toBe('13/12');
        expect(phoneLabelDate('2027-01-05')).toBe('05/01');
        expect(phoneLabelDate('')).toBe('');
        expect(phoneLabelDate(undefined)).toBe('');
        expect(phoneLabelDate('13/12/2026')).toBe('');
    });
    it('ថ្ងៃ/ខែ នៅជួរតម្លៃ ហើយលេខទូរស័ព្ទមិនតូចជាងមុន', () => {
        const entry = { phone: '010000176', cod: 8.94, dod: 0, code: '77130000051779', locker: '' };
        const withDate = phoneLabelBoxes(phoneLabelText({ ...entry, date: '2026-12-13' }), 240);
        const noDate = phoneLabelBoxes(phoneLabelText(entry), 240);
        expect(withDate[1].aside).toBe('13/12');
        expect(noDate[1].aside).toBe('');
        expect(withDate[0].size).toBe(noDate[0].size);
        expect(withDate[0].y).toBe(noDate[0].y);
    });
});

describe('សេវា Bluetooth', () => {
    it('សេវា Niimbot មកមុន · សេវាស្តង់ដារ SIG ត្រូវរំលង', () => {
        expect(niimbotServiceRank(NIIMBOT_BLE_SERVICES[0].toUpperCase(), NIIMBOT_BLE_SERVICES)).toBe(0);
        expect(niimbotServiceRank('49535343-fe7d-4ae5-8fa9-9fafd205e455', NIIMBOT_BLE_SERVICES)).toBe(1);
        expect(niimbotServiceRank('0000180a-0000-1000-8000-00805f9b34fb', NIIMBOT_BLE_SERVICES)).toBe(-1);
        expect(niimbotServiceRank('180a', NIIMBOT_BLE_SERVICES)).toBe(-1);
    });
});

describe('ស្កេន ➜ ព្រីនភ្លាម', () => {
    it('ភ្ជាប់រួច + បើកព្រីនភ្លាម ➜ ស្កេនមួយ ព្រីនស្លាកមួយ (លេខ + COD)', async () => {
        await connectLabelPrinter();
        expect(labelPrinterState.status).toBe('ready');
        expect(labelPrinterState.model).toBe('B21');
        dataState.scanHistory = [historyItem('ZT100', '012345678', 6.934)] as any;
        expect(showScannedPhone('ZT100')).toBe(true);
        await settle();
        expect(tasks).toHaveLength(1);
        expect(tasks[0].name).toBe('B21_V1');
        expect(tasks[0].options).toMatchObject({ totalPages: 1, density: 3, labelType: 1 });
        expect(tasks[0].calls).toEqual(['init', 'page:1', 'wait', 'end']);
        expect(encoded).toEqual([{ direction: 'top', size: { width: 384, height: 240 } }]);
        expect(drawn.map((d) => d.text)).toEqual(['012345678', 'COD $6.93', '13/12', 'B7  ZT100']);
        expect(drawn[2].y).toBe(drawn[1].y);
        expect(drawn[2].x).toBeGreaterThan(drawn[1].x);
        expect(drawn[2].px).toBeLessThan(drawn[1].px);
        expect(drawn[0].px).toBeGreaterThan(drawn[1].px);
        expect(labelPrinterState.status).toBe('ready');
    });

    it('បិទព្រីនភ្លាម ➜ ស្កេនមិនព្រីន · ចុច «ព្រីនម្តងទៀត» ព្រីនបាន', async () => {
        await connectLabelPrinter();
        toggleLabelAutoPrint();
        expect(labelPrinterState.autoPrint).toBe(false);
        expect(window.localStorage.getItem(LABEL_AUTO_PRINT_KEY)).toBe('0');
        dataState.scanHistory = [historyItem('ZT200', '098765432', 0)] as any;
        showScannedPhone('ZT200');
        await settle();
        expect(tasks).toHaveLength(0);
        printLatestPhoneLabel();
        await settle();
        expect(tasks).toHaveLength(1);
        expect(drawn.map((d) => d.text)).toEqual(['098765432', '13/12', 'B7  ZT200']);
        toggleLabelAutoPrint();
        expect(window.localStorage.getItem(LABEL_AUTO_PRINT_KEY)).toBe('1');
    });

    it('កញ្ចប់ដដែលស្កេនម្តងទៀត ➜ មិនព្រីនម្តងទៀត · «ព្រីនម្តងទៀត» នៅព្រីនបាន', async () => {
        await connectLabelPrinter();
        dataState.scanHistory = [historyItem('ZT600', '014444444', 3)] as any;
        expect(showScannedPhone('ZT600')).toBe(true);
        await settle();
        expect(tasks).toHaveLength(1);
        expect(showScannedPhone('zt600')).toBe(true);
        await settle();
        expect(tasks).toHaveLength(1);
        expect(labelPrinterState.note).toContain('ព្រីនរួចហើយ');
        printLatestPhoneLabel();
        await settle();
        expect(tasks).toHaveLength(2);
    });

    it('កញ្ចប់ចាស់ ➜ ព្រីនថ្ងៃកញ្ចប់ មិនមែនថ្ងៃស្កេន', async () => {
        await connectLabelPrinter();
        dataState.scanHistory = [historyItem('ZT800', '016666666', 2.5, '2026-11-28')] as any;
        showScannedPhone('ZT800');
        await settle();
        expect(drawn.map((d) => d.text)).toEqual(['016666666', 'COD $2.50', '28/11', 'B7  ZT800']);
    });

    it('ព្រីនមិនចេញ ➜ ស្កេនកញ្ចប់ដដែលម្តងទៀត ព្រីនបាន', async () => {
        await connectLabelPrinter();
        dataState.scanHistory = [historyItem('ZT700', '015555555', 3)] as any;
        failNextPrint = true;
        showScannedPhone('ZT700');
        await settle();
        expect(tasks).toHaveLength(1);
        expect(labelPrinterState.note).toContain('ព្រីនមិនចេញ');
        showScannedPhone('ZT700');
        await settle();
        expect(tasks).toHaveLength(2);
        expect(tasks[1].calls).toEqual(['init', 'page:1', 'wait', 'end']);
    });

    it('មិនទាន់ភ្ជាប់ ➜ ស្កេនបង្ហាញលេខដដែល តែមិនព្រីន', async () => {
        dataState.scanHistory = [historyItem('ZT300', '011111111', 2)] as any;
        expect(showScannedPhone('ZT300')).toBe(true);
        await settle();
        expect(tasks).toHaveLength(0);
    });

    it('ម៉ាស៊ីន 300 dpi ➜ ស្លាក 568×352 ចំណុច', async () => {
        await connectLabelPrinter();
        clients[0].meta = { model: 'B21_PRO', dpi: 300, printDirection: 'top', densityDefault: 3 };
        clients[0].info = { printheadWidth: 576 };
        dataState.scanHistory = [historyItem('ZT400', '012222222', 1)] as any;
        showScannedPhone('ZT400');
        await settle();
        expect(encoded[0].size).toEqual({ width: 568, height: 352 });
    });

    it('ម៉ាស៊ីនផ្តាច់ខ្លួនឯង ➜ ស្ថានភាព off · ស្កេនបន្ទាប់មិនព្រីន', async () => {
        await connectLabelPrinter();
        clients[0].connected = false;
        clients[0].emit('disconnect');
        expect(labelPrinterState.status).toBe('off');
        dataState.scanHistory = [historyItem('ZT500', '013333333', 1)] as any;
        showScannedPhone('ZT500');
        await settle();
        expect(tasks).toHaveLength(0);
    });

    it('ម៉ាស៊ីនផ្តាច់ពេលកំពុងភ្ជាប់ ➜ មិនបង្ហាញ «ភ្ជាប់រួច» · ស្កេនមិនព្រីន', async () => {
        nextOnConnect = (c) => { c.connected = false; c.emit('disconnect'); };
        await connectLabelPrinter();
        expect(labelPrinterState.status).toBe('off');
        dataState.scanHistory = [historyItem('ZT900', '017777777', 1)] as any;
        showScannedPhone('ZT900');
        await settle();
        expect(tasks).toHaveLength(0);
    });

    it('ចុចផ្តាច់ពេលកំពុងភ្ជាប់ ➜ ស្ថានភាព off និងផ្តាច់ម៉ាស៊ីន', async () => {
        nextOnConnect = () => { void disconnectLabelPrinter(); };
        await connectLabelPrinter();
        expect(labelPrinterState.status).toBe('off');
        expect(clients[0].connected).toBe(false);
    });

    it('ម៉ាស៊ីនបាត់ពេលកំពុងភ្ជាប់ (គ្មានសញ្ញាផ្តាច់) ➜ off មិនជាប់ «កំពុងភ្ជាប់»', async () => {
        nextOnConnect = (c) => { c.connected = false; };
        await connectLabelPrinter();
        expect(labelPrinterState.status).toBe('off');
        await connectLabelPrinter();
        expect(labelPrinterState.status).toBe('ready');
    });

    it('ចុចផ្តាច់ ហើយការភ្ជាប់ធ្លាក់ ➜ នៅ off មិនបង្ហាញកំហុស', async () => {
        nextOnConnect = () => { void disconnectLabelPrinter(); throw new Error('link lost'); };
        await connectLabelPrinter();
        expect(labelPrinterState.status).toBe('off');
        expect(labelPrinterState.note).toBe('');
    });

    it('លេខទូរស័ព្ទធំ ៖ បង្រួមទទឹងមិនលើស 0.72 · គ្មានជួរណាលើសទទឹងស្លាក (តម្លៃវែងក៏មិនជាន់)', async () => {
        await connectLabelPrinter();
        const item = historyItem('ZT920', '0960000123', 1234.5);
        item.barcodes[0].dod = 12.75;
        dataState.scanHistory = [item] as any;
        showScannedPhone('ZT920');
        await settle();
        expect(drawn.map((d) => d.text)).toEqual(['0960000123', 'COD $1234.50 · DOD $12.75', '13/12', 'B7  ZT920']);
        const [phone, money, date] = drawn;
        expect(phone.sx).toBeGreaterThanOrEqual(0.72);
        expect(phone.sx).toBeLessThan(1);
        expect(phone.px).toBeGreaterThan(money.px * 2);
        for (const d of drawn) {
            expect(d.x).toBeGreaterThanOrEqual(11);
            expect(d.x + d.width).toBeLessThanOrEqual(384 - 11);
        }
        expect(date.x).toBeGreaterThanOrEqual(money.x + money.width);
    });

    it('កញ្ចប់ក្នុងធុងសំរាម ➜ «ព្រីនម្តងទៀត» មិនព្រីន', async () => {
        await connectLabelPrinter();
        dataState.scanHistory = [] as any;
        dataState.deletedItems = [historyItem('ZT910', '018888888', 1)] as any;
        expect(showScannedPhone('ZT910')).toBe(false);
        await settle();
        printLatestPhoneLabel();
        await settle();
        expect(tasks).toHaveLength(0);
        expect(labelPrinterState.note).toContain('គ្មានលេខទូរស័ព្ទដែលព្រីនបាន');
    });

    it('A642 ៖ ចាកចេញ (resetPhoneView ពី clearSensitiveModalFields) ➜ លេខទូរស័ព្ទមិននៅលើអេក្រង់ · ស្លាកដែលមិនទាន់ព្រីនមិនព្រីន · កញ្ចប់ដដែលក្នុងវគ្គថ្មីព្រីនបាន', async () => {
        await connectLabelPrinter();
        dataState.scanHistory = [historyItem('ZT930', '017777777', 4)] as any;
        showScannedPhone('ZT930');
        await settle();
        expect(tasks).toHaveLength(1);
        expect(labelPrinterState.note).toContain('017777777');
        resetPhoneView();
        expect(labelPrinterState.note).not.toContain('017777777');
        dataState.scanHistory = [historyItem('ZT931', '016666660', 2)] as any;
        showScannedPhone('ZT931');
        resetPhoneView();
        await settle();
        expect(tasks).toHaveLength(1);
        expect(labelPrinterState.note).not.toContain('016666660');
        expect(labelPrinterState.status).toBe('ready');
        dataState.scanHistory = [historyItem('ZT930', '017777777', 4)] as any;
        showScannedPhone('ZT930');
        await settle();
        expect(tasks).toHaveLength(2);
    });

    it('iPhone / browser គ្មាន Bluetooth ➜ ប្រាប់ថាភ្ជាប់មិនបាន', async () => {
        support = 'none';
        await connectLabelPrinter();
        expect(labelPrinterState.status).toBe('error');
        expect(labelPrinterState.note).toContain('Android');
    });
});
