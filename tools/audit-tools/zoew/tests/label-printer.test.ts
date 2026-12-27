/**
 * សំណើម្ចាស់គម្រោង ៖ «ស្កេន Barcode ភ្លាម បោះពុម្ពលេខទូរស័ព្ទ និងតម្លៃភ្លាម» លើម៉ាស៊ីន Niimbot (ដូច NiimBlue · គ្មាន region lock) ៖
 * ស្លាកលំនាំដើម 48×30 mm នៅ 203 dpi = 384×240 ចំណុច · ម៉ាស៊ីន 300 dpi គូរតាម dpi របស់វា · ទទឹងមិនលើសក្បាលព្រីន ·
 * ព្រីនភ្លាមតែពេលភ្ជាប់រួច ហើយបើក «ព្រីនភ្លាម» · ផ្តាច់ ➜ ស្ថានភាព off · UUID សេវា Niimbot មុនសេវា SIG។
 */
import { createElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as niimbotMock from '@mmote/niimbluelib';

const drawn: Array<{ text: string; x: number; y: number; px: number; sx: number; width: number }> = [];
const canvases: Array<{ width: number; height: number }> = [];
const tasks: Array<{ name: string; options: any; calls: string[] }> = [];
const encoded: Array<{ direction: string; size: { width: number; height: number } }> = [];
let failNextPrint = false;
let failCanvas = false;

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
        canvas.getContext = () => (failCanvas ? null : ctx);
        canvases.push(canvas);
        return canvas;
    }
}));

vi.mock('@mmote/niimbluelib', () => ({
    PrintError: class PrintError extends Error { reasonId: number | undefined; constructor(message: string, reasonId?: number) { super(message); this.reasonId = reasonId; } },
    Utils: { sleep: async () => {} },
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
    taskType = 'B21_V1';
    statuses: Array<any> = [];
    protocol = {
        getPrintStatus: async () => {
            const t = tasks[tasks.length - 1];
            if (t) t.calls.push('status');
            const next = this.statuses.length > 1 ? this.statuses.shift() : this.statuses[0];
            if (next instanceof Error) throw next;
            return next || { page: 99, pagePrintProgress: 100, pageFeedProgress: 100, error: 0 };
        },
        newPrintTask: (name: string, options: any) => {
            const task = { name, options, calls: [] as string[] };
            tasks.push(task);
            return {
                printInit: async () => { task.calls.push('init'); this.hbDuring.push(this.hb); },
                printPage: async (_img: any, qty: number) => { task.calls.push('page:' + qty); if (failNextPrint) { failNextPrint = false; throw new Error('paper jam'); } const bad = this.failPages.indexOf(++this.pages); if (bad >= 0) throw this.pageError; if (this.holdPage && this.pages >= this.holdFrom) await this.holdPage; },
                waitForPageFinished: async () => { task.calls.push('pagewait'); },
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
    getPrintTaskType() { return this.taskType; }
    getPrinterInfo() { return this.info; }
    rfid: any = {};
    rfidOnEnd = true;
    hb = true;
    hbDuring: boolean[] = [];
    holdPage: Promise<void> | null = null;
    pages = 0;
    holdFrom = 0;
    failPages: number[] = [];
    pageError: Error = new Error('paper jam');
    setFetchRfidOnPrintEnd(v: boolean) { this.rfidOnEnd = v; }
    getRfidInfo() { return this.rfid; }
    isHeartbeatStarted() { return this.hb; }
    stopHeartbeat() { this.hb = false; }
    startHeartbeat() { this.hb = true; }
}

const clients: FakeClient[] = [];
let support: 'native' | 'web' | 'none' = 'native';
let nextOnConnect: ((c: FakeClient) => void) | null = null;
let nextFast: { limit: number } | null = null;
vi.mock('../../../../ZoeW/src/platform/niimbot-transport', async (orig) => ({
    ...(await orig<typeof import('../../../../ZoeW/src/platform/niimbot-transport')>()),
    labelPrinterSupport: () => support,
    createNiimbotClient: async () => {
        if (support === 'none') return null;
        const c = new FakeClient();
        if (nextFast) {
            const fast = { packing: [] as boolean[], busy: 0, limit: nextFast.limit };
            Object.assign(c, {
                fast,
                rowPackLimit: () => fast.limit,
                setRowPacking: (on: boolean) => { fast.packing.push(on); },
                rowPacking: () => fast.limit > 0 && fast.packing[fast.packing.length - 1] === true,
                linkBusy: () => { fast.busy++; }
            });
        }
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
    printLatestPhoneLabel, toggleLabelAutoPrint, toggleLabelFastSend, labelPaperOf, labelPaperText, LABEL_DEFAULT_PAPER, LABEL_BATCH_MAX, LABEL_FEED_WAIT_MAX_MS
} from '../../../../ZoeW/src/features/label-printer';
import { niimbotServiceRank, NIIMBOT_BLE_SERVICES } from '../../../../ZoeW/src/platform/niimbot-transport';
import { LABEL_AUTO_PRINT_KEY, LABEL_FAST_SEND_KEY } from '../../../../ZoeW/src/core/storage-keys';
import { dataState } from '../../../../ZoeW/src/core/state';
import { LabelPrinterBar } from '../../../../ZoeW/src/app/components/entry/LabelPrinterBar';
import { byId, mount, unmount } from './native/react-harness';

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
    nextFast = null;
    failCanvas = false;
    labelPrinterState.autoPrint = true;
    labelPrinterState.fastSend = true;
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
        expect(tasks[0].options).toMatchObject({ totalPages: 1, density: 3, labelType: 1, statusPollIntervalMs: 150 });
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

    it('⛔ ផ្តាច់ រួចភ្ជាប់ម្តងទៀតពេលស្លាកចាស់មិនទាន់ចប់ ➜ នៅ «កំពុងភ្ជាប់» (មិនលោតទៅ off ឲ្យចុចភ្ជាប់ស្ទួន)', async () => {
        await connectLabelPrinter();
        let release: () => void = () => {};
        clients[0].holdPage = new Promise<void>((r) => { release = r; });
        dataState.scanHistory = [historyItem('ZT930', '017000930', 1)] as any;
        showScannedPhone('ZT930');
        await vi.waitFor(() => expect(tasks[0]?.calls).toContain('page:1'));
        await disconnectLabelPrinter();
        let linked: () => void = () => {};
        const link = new Promise<void>((r) => { linked = r; });
        const slow = FakeClient.prototype.connect;
        FakeClient.prototype.connect = async function (this: FakeClient) { await link; return slow.call(this); };
        const connecting = connectLabelPrinter();
        await vi.waitFor(() => expect(clients).toHaveLength(2));
        expect(labelPrinterState.status).toBe('connecting');
        release();
        await settle();
        expect(labelPrinterState.status).toBe('connecting');
        linked();
        await connecting;
        FakeClient.prototype.connect = slow;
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

    it.each([
        ['User cancelled the requestDevice() chooser.', 'off', 'បោះបង់ការជ្រើសម៉ាស៊ីន'],
        ['Permission denied', 'error', 'អនុញ្ញាតក្នុងការកំណត់ទូរស័ព្ទ'],
        ['BLE is disabled', 'error', 'សូមបើក Bluetooth'],
        ['GATT Server is disconnected', 'error', 'GATT Server is disconnected']
    ])('ភ្ជាប់មិនបាន «%s» ➜ ស្ថានភាព %s · ប្រាប់ហេតុ និងអ្វីត្រូវធ្វើ · ភ្ជាប់ម្តងទៀតបាន', async (message, status, hint) => {
        nextOnConnect = () => { throw new Error(message); };
        await connectLabelPrinter();
        expect(labelPrinterState.status).toBe(status);
        expect(labelPrinterState.note).toContain(hint);
        expect(clients[0].connected, 'មិនទុកការភ្ជាប់ពាក់កណ្តាល').toBe(false);
        await connectLabelPrinter();
        expect([labelPrinterState.status, labelPrinterState.note]).toEqual(['ready', '']);
    });

    it.each([['none', false], ['web', true], ['native', true]] as const)('ផ្ទាំងស្កេន ៖ Bluetooth «%s» ➜ ប៊ូតុង «ភ្ជាប់ម៉ាស៊ីន» %s', (kind, button) => {
        support = kind;
        mount(createElement(LabelPrinterBar, { canPrint: true }));
        try {
            expect(!!document.getElementById('labelPrinterConnectBtn')).toBe(button);
            expect(byId('labelPrinterBar').textContent!.includes('App Android ឬ Chrome លើ Android')).toBe(!button);
        } finally { unmount(); }
    });

    it('ទាញកូដព្រីនមិនបានម្តង (បណ្តាញដាច់) ➜ ស្កេនបន្ទាប់ទាញម្តងទៀត ហើយព្រីនចេញ', async () => {
        vi.resetModules();
        let asked = 0;
        vi.doMock('@mmote/niimbluelib', () => {
            if (++asked === 1) throw new Error('Failed to fetch dynamically imported module');
            return niimbotMock;
        });
        const printer = await import('../../../../ZoeW/src/features/label-printer');
        const view = await import('../../../../ZoeW/src/features/phone-view');
        const store = await import('../../../../ZoeW/src/core/state');
        store.dataState.scanHistory = [historyItem('770000000031', '012345678', 5)] as any;
        await printer.connectLabelPrinter();
        await vi.waitFor(() => expect(asked).toBe(1));
        await settle();
        expect(printer.labelPrinterState.status).toBe('ready');
        view.showScannedPhone('770000000031');
        await vi.waitFor(() => expect(tasks).toHaveLength(1));
        expect([asked, drawn.some((d) => d.text.replace(/\D/g, '') === '012345678')]).toEqual([2, true]);
        await printer.disconnectLabelPrinter();
    });
});

const paperInfo = (w: number, h: number, valid = true) => ({ paperInfo: { valid, paperWidth: w, paperHeight: h, gapHeight: 3 } });

describe('ស្គាល់ម៉ាស៊ីន និងទំហំក្រដាស (ដូច App Niimbot)', () => {
    it('ក្រដាស RFID ត្រឹមត្រូវ ➜ ប្រើទំហំក្រដាស (ទទឹងដក 2 mm) · មិនត្រឹមត្រូវ ឬលើសព្រំដែន ➜ លំនាំដើម 50×30', () => {
        expect(labelPaperOf(paperInfo(40, 30) as any)).toEqual({ widthMm: 40, heightMm: 30, detected: true });
        expect(labelPaperOf(paperInfo(40, 30, false) as any)).toBe(LABEL_DEFAULT_PAPER);
        expect(labelPaperOf(paperInfo(5, 30) as any)).toBe(LABEL_DEFAULT_PAPER);
        expect(labelPaperOf(paperInfo(50, 500) as any)).toBe(LABEL_DEFAULT_PAPER);
        expect(labelPaperOf(paperInfo(NaN, 30) as any)).toBe(LABEL_DEFAULT_PAPER);
        expect(labelPaperOf({} as any)).toBe(LABEL_DEFAULT_PAPER);
        expect(labelPaperOf(undefined)).toBe(LABEL_DEFAULT_PAPER);
        expect(phoneLabelSize(203, 384, 'top', labelPaperOf(paperInfo(40, 30) as any))).toEqual({ width: 304, height: 240 });
        expect(phoneLabelSize(203, 384, 'top', labelPaperOf(paperInfo(50, 30) as any))).toEqual({ width: 384, height: 240 });
        expect(phoneLabelSize(203, 384, 'top', labelPaperOf(paperInfo(50, 40) as any))).toEqual({ width: 384, height: 320 });
        expect(phoneLabelSize(203, 384, 'top', labelPaperOf(paperInfo(25.5, 15) as any))).toEqual({ width: 184, height: 120 });
        expect(phoneLabelSize(203, 96, 'left', labelPaperOf(paperInfo(15, 30) as any))).toEqual({ width: 240, height: 96 });
        expect(phoneLabelSize(203, 96, 'left')).toEqual({ width: 384, height: 96 });
        expect(phoneLabelSize(203, 96, 'left', LABEL_DEFAULT_PAPER)).toEqual({ width: 384, height: 96 });
        expect(labelPaperText(labelPaperOf(paperInfo(40, 30) as any))).toContain('40×30 mm');
        expect(labelPaperText(LABEL_DEFAULT_PAPER)).toContain('50×30 mm');
        expect(labelPaperText(LABEL_DEFAULT_PAPER)).toContain('លំនាំដើម');
        expect(labelPaperText({ widthMm: 25.5, heightMm: 15, detected: true })).toContain('25.5×15 mm');
    });

    it('ភ្ជាប់ ➜ បង្ហាញ model និងក្រដាស · ស្លាកតាមក្រដាស 40×30 ➜ 304×240 ចំណុច', async () => {
        nextOnConnect = (c) => { c.rfid = paperInfo(40, 30); };
        await connectLabelPrinter();
        expect(labelPrinterState.model).toBe('B21');
        expect(labelPrinterState.paper).toContain('40×30 mm');
        expect(labelPrinterState.paper).toContain('អានពីក្រដាស');
        dataState.scanHistory = [historyItem('ZP100', '012345678', 1)] as any;
        showScannedPhone('ZP100');
        await settle();
        expect(encoded[0].size).toEqual({ width: 304, height: 240 });
    });

    it('ប្តូរក្រដាសពេលភ្ជាប់ (rfidinfofetched) ➜ បង្ហាញទំហំថ្មី ហើយស្លាកបន្ទាប់តាមក្រដាសថ្មី', async () => {
        await connectLabelPrinter();
        expect(labelPrinterState.paper).toContain('លំនាំដើម');
        clients[0].rfid = paperInfo(50, 40);
        clients[0].emit('rfidinfofetched');
        expect(labelPrinterState.paper).toContain('50×40 mm');
        dataState.scanHistory = [historyItem('ZP200', '012345678', 1)] as any;
        showScannedPhone('ZP200');
        await settle();
        expect(encoded[0].size).toEqual({ width: 384, height: 320 });
    });

    it('ព្រីនមិនអានក្រដាសឡើងវិញក្រោយស្លាកនីមួយៗ (setFetchRfidOnPrintEnd false)', async () => {
        await connectLabelPrinter();
        expect(clients[0].rfidOnEnd).toBe(false);
    });

    it('ផ្តាច់ ➜ លុបព័ត៌មានក្រដាស', async () => {
        nextOnConnect = (c) => { c.rfid = paperInfo(40, 30); };
        await connectLabelPrinter();
        clients[0].connected = false;
        clients[0].emit('disconnect');
        expect(labelPrinterState.paper).toBe('');
    });
});

describe('ព្រីនលឿន ៖ ជួរស្លាក · heartbeat · ពេលវេលា', () => {
    it('ស្លាកមួយ ➜ heartbeat ឈប់ពេលព្រីន ហើយបើកវិញក្រោយ · សារបង្ហាញវិនាទី', async () => {
        await connectLabelPrinter();
        dataState.scanHistory = [historyItem('ZQ100', '012345678', 1)] as any;
        showScannedPhone('ZQ100');
        await settle();
        expect(clients[0].hbDuring).toEqual([false]);
        expect(clients[0].hb).toBe(true);
        expect(labelPrinterState.note).toMatch(/✅ ព្រីនរួច 012345678 · \d+\.\d វិនាទី/);
    });

    it('ស្កេនលឿនពេលកំពុងព្រីន ➜ ស្លាកដែលរង់ចាំព្រីនក្នុងការងារតែមួយ តាមលំដាប់', async () => {
        await connectLabelPrinter();
        let release: () => void = () => {};
        clients[0].holdPage = new Promise<void>((r) => { release = r; });
        dataState.scanHistory = [historyItem('ZQ1', '011000001', 1), historyItem('ZQ2', '011000002', 1), historyItem('ZQ3', '011000003', 1)] as any;
        showScannedPhone('ZQ1');
        await settle();
        showScannedPhone('ZQ2');
        showScannedPhone('ZQ3');
        await settle();
        expect(tasks).toHaveLength(1);
        expect(encoded).toHaveLength(3);
        clients[0].holdPage = null;
        release();
        await settle();
        await settle();
        expect(tasks).toHaveLength(2);
        expect(encoded).toHaveLength(3);
        expect(tasks[0].options.totalPages).toBe(1);
        expect(tasks[1].options.totalPages).toBe(2);
        expect(tasks[1].calls).toEqual(['init', 'page:1', 'pagewait', 'page:1', 'wait', 'end']);
        expect(drawn.filter((d) => /^01100000/.test(d.text)).map((d) => d.text)).toEqual(['011000001', '011000002', '011000003']);
        expect(labelPrinterState.note).toContain('ព្រីនរួច 2 ស្លាក');
        expect(labelPrinterState.note).toContain('011000003');
        expect(labelPrinterState.status).toBe('ready');
    });

    it(`ការងារមួយមិនលើស ${LABEL_BATCH_MAX} ស្លាក`, async () => {
        await connectLabelPrinter();
        let release: () => void = () => {};
        clients[0].holdPage = new Promise<void>((r) => { release = r; });
        const items = Array.from({ length: LABEL_BATCH_MAX + 4 }, (_, i) => historyItem('ZR' + i, '0120000' + String(i).padStart(2, '0'), 1));
        dataState.scanHistory = items as any;
        showScannedPhone('ZR0');
        await settle();
        for (let i = 1; i < items.length; i++) showScannedPhone('ZR' + i);
        clients[0].holdPage = null;
        release();
        for (let i = 0; i < 6; i++) await settle();
        expect(tasks.map((t) => t.options.totalPages)).toEqual([1, LABEL_BATCH_MAX, 3]);
    });

    it('ការងារច្រើនស្លាកធ្លាក់ ➜ ស្កេនកញ្ចប់ទាំងនោះម្តងទៀតព្រីនបាន', async () => {
        await connectLabelPrinter();
        let release: () => void = () => {};
        clients[0].holdPage = new Promise<void>((r) => { release = r; });
        dataState.scanHistory = [historyItem('ZS1', '013000001', 1), historyItem('ZS2', '013000002', 1), historyItem('ZS3', '013000003', 1)] as any;
        showScannedPhone('ZS1');
        await settle();
        showScannedPhone('ZS2');
        showScannedPhone('ZS3');
        failNextPrint = true;
        clients[0].holdPage = null;
        release();
        for (let i = 0; i < 4; i++) await settle();
        expect(tasks).toHaveLength(2);
        expect(labelPrinterState.note).toContain('ព្រីនមិនចេញ 2 ស្លាក');
        showScannedPhone('ZS2');
        showScannedPhone('ZS3');
        for (let i = 0; i < 4; i++) await settle();
        expect(tasks.map((t) => t.options.totalPages)).toEqual([1, 2, 1, 1]);
        expect(drawn.filter((d) => /^01300000/.test(d.text)).map((d) => d.text)).toEqual(['013000001', '013000002', '013000003', '013000002', '013000003']);
        expect(labelPrinterState.note).toContain('ព្រីនរួច 013000003');
    });
});

describe('A947 · ការងារច្រើនស្លាកដាច់កណ្តាលទី ➜ ស្លាកដែលចេញហើយរាប់ថាព្រីនរួច', () => {
    // ស្កេន n កញ្ចប់ខណៈស្លាកទី ១ កំពុងព្រីន ➜ កញ្ចប់ទី ២ ដល់ n រង់ចាំចូលការងារបន្ទាប់
    const queueUp = async (prefix: string, phone: string | ((i: number) => string), n: number, before: (c: FakeClient) => void = () => {}, taskType = 'B1') => {
        await connectLabelPrinter();
        const printer = clients[clients.length - 1];
        printer.taskType = taskType;
        let release: () => void = () => {};
        printer.holdPage = new Promise<void>((r) => { release = r; });
        dataState.scanHistory = Array.from({ length: n }, (_, i) => historyItem(prefix + (i + 1), typeof phone === 'string' ? phone + String(i + 1).padStart(2, '0') : phone(i + 1), 1)) as any;
        showScannedPhone(prefix + 1);
        await settle();
        for (let i = 2; i <= n; i++) showScannedPhone(prefix + i);
        printer.holdPage = null;
        before(printer);
        release();
        for (let i = 0; i < 6; i++) await settle();
    };
    const scanAgain = async (prefix: string, list: number[]) => {
        for (const i of list) { showScannedPhone(prefix + i); for (let k = 0; k < 3; k++) await settle(); }
    };
    const sizes = () => tasks.map((t) => t.options.totalPages);
    const printedPhones = (start: string) => drawn.filter((d) => d.text.startsWith(start)).map((d) => d.text.slice(start.length));

    it('⛔ ស្លាក ៤ ដាច់នៅស្លាកទី ៣ ➜ សារប្រាប់ចំនួនដែលចេញ និងលេខដំបូងដែលមិនចេញ · ស្កេនទាំងអស់វិញ ➜ ព្រីនតែស្លាកដែលខ្វះ', async () => {
        await queueUp('ZT', '0171000', 5, (c) => { c.failPages = [4]; });
        expect(sizes()).toEqual([1, 4]);
        expect(labelPrinterState.note).toMatch(/^✅ ព្រីនរួច 2 ស្លាក · ⚠️ ព្រីនមិនចេញ 2 ស្លាក \(ចាប់ពី 017100004\) — /);
        expect(printedPhones('0171000')).toEqual(['01', '02', '03', '04', '05']);
        await scanAgain('ZT', [2, 3, 4, 5]);
        expect(sizes()).toEqual([1, 4, 1, 1]);
        expect(printedPhones('0171000')).toEqual(['01', '02', '03', '04', '05', '04', '05']);
    });

    it('⛔ ស្លាកដំបូងដាច់ ➜ គ្មានស្លាកណារាប់ថាព្រីនរួច · ស្លាកចុងក្រោយដាច់ ➜ ខ្វះតែមួយ', async () => {
        await queueUp('ZU', '0181000', 4, (c) => { c.failPages = [2]; });
        expect(labelPrinterState.note).toMatch(/^⚠️ ព្រីនមិនចេញ 3 ស្លាក \(ចាប់ពី 018100002\) — /);
        await scanAgain('ZU', [2, 3, 4]);
        expect(sizes()).toEqual([1, 3, 1, 1, 1]);
        await disconnectLabelPrinter();
        tasks.length = 0;
        resetPhoneView();
        await queueUp('ZV', '0191000', 3, (c) => { c.failPages = [3]; });
        expect(labelPrinterState.note).toMatch(/^✅ ព្រីនរួច 1 ស្លាក · ⚠️ ព្រីនមិនចេញ 019100003 — /);
    });

    it('⛔ ការងារមុនដាច់ ការងារបន្ទាប់ចេញ ➜ សារនៅប្រាប់ស្លាកដែលខ្វះ មិនបាំងដោយ «✅»', async () => {
        await queueUp('ZW', '0201000', LABEL_BATCH_MAX + 4, (c) => { c.failPages = [9]; });
        expect(sizes()).toEqual([1, LABEL_BATCH_MAX, 3]);
        expect(labelPrinterState.note).toMatch(/^✅ ព្រីនរួច 3 ស្លាក \(ចុងក្រោយ 020100014\) · [\d.]+ វិនាទី · ⚠️ ព្រីនមិនចេញ 3 ស្លាក \(ចាប់ពី 020100009\) — /);
    });

    it('⛔ អស់ក្រដាស ៖ ការងារបន្ទាប់ក៏ដាច់ ➜ សាររាប់ស្លាកទាំងអស់ដែលខ្វះ', async () => {
        const { PrintError } = await import('@mmote/niimbluelib');
        await queueUp('ZX', '0211000', LABEL_BATCH_MAX + 4, (c) => { c.pageError = new PrintError('no paper', 2); c.failPages = [5, 6]; });
        expect(sizes()).toEqual([1, LABEL_BATCH_MAX, 3]);
        expect(labelPrinterState.note).toMatch(/ព្រីនមិនចេញ 10 ស្លាក \(ចាប់ពី 021100005\) — អស់ក្រដាស/);
        clients[0].failPages = [];
        await scanAgain('ZX', Array.from({ length: LABEL_BATCH_MAX + 3 }, (_, i) => i + 2));
        expect(sizes().slice(3)).toEqual(Array.from({ length: 10 }, () => 1));
    });

    it('⛔ ស្លាកដែលខ្វះត្រូវស្កេនវិញ ហើយចេញមុនជួរចប់ ➜ សារលែងរាប់វា', async () => {
        let open: () => void = () => {};
        await queueUp('ZQA', '0231000', LABEL_BATCH_MAX + 2, (c) => {
            c.failPages = [2];
            c.holdFrom = 3;
            c.holdPage = new Promise<void>((r) => { open = r; });
        });
        expect(sizes()).toEqual([1, LABEL_BATCH_MAX, 1]);
        expect(labelPrinterState.note).toContain('ព្រីនមិនចេញ 10 ស្លាក (ចាប់ពី 023100002)');
        showScannedPhone('ZQA2');
        await settle();
        open();
        for (let i = 0; i < 6; i++) await settle();
        expect(sizes()).toEqual([1, LABEL_BATCH_MAX, 1, 1]);
        expect(labelPrinterState.note).toMatch(/^✅ ព្រីនរួច 023100002 · [\d.]+ វិនាទី · ⚠️ ព្រីនមិនចេញ 9 ស្លាក \(ចាប់ពី 023100003\) — /);
    });

    it('⛔ ស្លាកដែលខ្វះ ស្កេនវិញចេញក្នុងការងារដែលដាច់ម្តងទៀត ➜ សាររាប់តែស្លាកដែលនៅខ្វះ', async () => {
        let open: () => void = () => {};
        await queueUp('ZQG', '0291000', LABEL_BATCH_MAX + 2, (c) => {
            c.failPages = [2, 5];
            c.holdFrom = 3;
            c.holdPage = new Promise<void>((r) => { open = r; });
        });
        for (const i of [2, 3, 4]) showScannedPhone('ZQG' + i);
        await settle();
        open();
        for (let i = 0; i < 6; i++) await settle();
        expect(sizes()).toEqual([1, LABEL_BATCH_MAX, 1, 3]);
        expect(labelPrinterState.note).toMatch(/^✅ ព្រីនរួច 1 ស្លាក · ⚠️ ព្រីនមិនចេញ 9 ស្លាក \(ចាប់ពី 02910000/);
        expect(labelPrinterState.note).not.toContain('029100002');
    });

    it('⛔ កញ្ចប់ ២ លេខទូរស័ព្ទដដែល ៖ ស្លាកមួយខ្វះ ស្លាកមួយចេញ ➜ សារនៅប្រាប់ស្លាកដែលខ្វះ', async () => {
        await queueUp('ZQH', (i) => (i > LABEL_BATCH_MAX ? '032199999' : '0321000' + String(i).padStart(2, '0')), LABEL_BATCH_MAX + 2, (c) => { c.failPages = [LABEL_BATCH_MAX + 1]; });
        expect(sizes()).toEqual([1, LABEL_BATCH_MAX, 1]);
        expect(labelPrinterState.note).toMatch(/^✅ ព្រីនរួច 032199999 · [\d.]+ វិនាទី · ⚠️ ព្រីនមិនចេញ 032199999 — /);
    });

    it('⛔ B1 ៖ ម៉ាស៊ីនប្រាប់អស់ក្រដាសពេលរុញស្លាកទី ២ ➜ តែស្លាកទី ១ រាប់ថាចេញ', async () => {
        const { PrintError } = await import('@mmote/niimbluelib');
        const st = (page: number, print: number, feed: number) => ({ page, pagePrintProgress: print, pageFeedProgress: feed, error: 0 });
        await queueUp('ZY', '0221000', 4, (c) => { c.statuses = [st(1, 100, 100), st(1, 100, 100), new PrintError('no paper', 8)]; });
        expect(sizes()).toEqual([1, 3]);
        expect(labelPrinterState.note).toMatch(/^✅ ព្រីនរួច 1 ស្លាក · ⚠️ ព្រីនមិនចេញ 2 ស្លាក \(ចាប់ពី 022100003\) — អស់ក្រដាស/);
    });

    it.each(['B21_V1', 'D11_V1'])('⛔ %s មិនប្រាប់ថាស្លាកចេញ ➜ មិនអះអាងថាចេញ ឬមិនចេញ ៖ ប្រាប់ឱ្យមើលស្លាក · ស្កេនវិញព្រីនបានទាំងអស់', async (taskType) => {
        await queueUp('ZQD', '0261000', 5, (c) => { c.failPages = [4]; }, taskType);
        expect(labelPrinterState.note).toMatch(/^⚠️ ព្រីនមិនចេញ 4 ស្លាក \(ចាប់ពី 026100002\) · ក្នុងនោះ 2 ប្រហែលចេញហើយ ៖ សូមមើលស្លាកមុនស្កេនម្តងទៀត — /);
        await scanAgain('ZQD', [2, 3, 4, 5]);
        expect(sizes()).toEqual([1, 4, 1, 1, 1, 1]);
    });

    it.each(['D110', 'B21_L2B'])('%s ៖ ការរង់ចាំទំព័ររបស់ម៉ាស៊ីនខ្លួនឯងជាភស្តុតាង ទោះស្ថានភាពមិនដល់ 100', async (taskType) => {
        await queueUp('ZQE', '0271000', 4, (c) => { c.statuses = [new Error('no answer')]; c.failPages = [3]; }, taskType);
        expect(labelPrinterState.note).toMatch(/^✅ ព្រីនរួច 1 ស្លាក · ⚠️ ព្រីនមិនចេញ 2 ស្លាក \(ចាប់ពី 027100003\) — /);
    });

    it('⛔ B1 ៖ បណ្តាញដាច់ពេលសួរស្ថានភាព ➜ ស្លាកនោះមិនរាប់ថាព្រីនរួច តែប្រាប់ថាប្រហែលចេញហើយ', async () => {
        await queueUp('ZQF', '0281000', 4, (c) => { c.statuses = [{ page: 1, pagePrintProgress: 100, pageFeedProgress: 100, error: 0 }, new Error('GATT disconnected')]; c.failPages = [3]; });
        expect(labelPrinterState.note).toMatch(/^⚠️ ព្រីនមិនចេញ 3 ស្លាក \(ចាប់ពី 028100002\) · ក្នុងនោះ 1 ប្រហែលចេញហើយ ៖ /);
    });

    it.each([['ពេលកំណត់ដល់', 500], ['ចំនួនសួរអស់', 0]])('⛔ B1 ៖ ក្រដាសមិនរុញដល់ 100 (%s) ➜ ព្រីនបន្ត តែស្លាកនោះមិនរាប់ថាព្រីនរួច', async (_name, step) => {
        let t = 0;
        const clock = vi.spyOn(performance, 'now').mockImplementation(() => (t += step));
        try {
            const st = (feed: number) => ({ page: 9, pagePrintProgress: 100, pageFeedProgress: feed, error: 0 });
            await queueUp('ZQI', '0331000', 4, (c) => { c.statuses = [st(100), st(40)]; c.failPages = [3]; });
            for (let i = 0; i < 6; i++) await settle();
            expect(tasks[1].calls.filter((c) => c === 'status').length).toBeGreaterThan(1);
            expect(tasks[1].calls.filter((c) => c === 'page:1')).toHaveLength(2);
            expect(labelPrinterState.note).toMatch(/^⚠️ ព្រីនមិនចេញ 3 ស្លាក \(ចាប់ពី 033100002\) · ក្នុងនោះ 1 ប្រហែលចេញហើយ ៖ /);
        } finally { clock.mockRestore(); }
    });

    it('ចាកចេញខណៈជួរកំពុងព្រីន ➜ សារវគ្គថ្មីមិនបង្ហាញលេខដែលខ្វះរបស់វគ្គចាស់', async () => {
        let open: () => void = () => {};
        await queueUp('ZQB', '0241000', LABEL_BATCH_MAX + 2, (c) => {
            c.failPages = [2];
            c.holdFrom = 3;
            c.holdPage = new Promise<void>((r) => { open = r; });
        });
        expect(labelPrinterState.note).toContain('024100002');
        resetPhoneView();
        dataState.scanHistory = [historyItem('ZQC1', '025100001', 1)] as any;
        showScannedPhone('ZQC1');
        await settle();
        open();
        for (let i = 0; i < 6; i++) await settle();
        expect(sizes()).toEqual([1, LABEL_BATCH_MAX, 1, 1]);
        expect(labelPrinterState.note).toMatch(/^✅ ព្រីនរួច 025100001 · [\d.]+ វិនាទី$/);
    });
});

describe('⚡ ផ្ញើលឿន (ច្រើនជួរក្នុងមួយដង)', () => {
    it('APK មាន MTU ធំ ➜ បើក ⚡ តាមលំនាំដើម · ព្រីនសុំ Bluetooth លឿន (linkBusy)', async () => {
        nextFast = { limit: 240 };
        await connectLabelPrinter();
        const fast = (clients[0] as any).fast;
        expect(labelPrinterState.fastAvailable).toBe(true);
        expect(fast.packing[fast.packing.length - 1]).toBe(true);
        dataState.scanHistory = [historyItem('ZF1', '014000001', 1)] as any;
        showScannedPhone('ZF1');
        await settle();
        expect(fast.busy).toBeGreaterThanOrEqual(1);
    });

    it('បិទ ⚡ ➜ ផ្ញើម្តងមួយជួរ ហើយចាំក្នុងទូរស័ព្ទ · បើកវិញ ➜ ⚡', async () => {
        nextFast = { limit: 240 };
        await connectLabelPrinter();
        const fast = (clients[0] as any).fast;
        toggleLabelFastSend();
        expect(labelPrinterState.fastSend).toBe(false);
        expect(window.localStorage.getItem(LABEL_FAST_SEND_KEY)).toBe('0');
        expect(fast.packing[fast.packing.length - 1]).toBe(false);
        toggleLabelFastSend();
        expect(window.localStorage.getItem(LABEL_FAST_SEND_KEY)).toBe('1');
        expect(fast.packing[fast.packing.length - 1]).toBe(true);
    });

    it('MTU តូច ឬ Chrome (គ្មាន ⚡) ➜ មិនបង្ហាញ ⚡', async () => {
        nextFast = { limit: 0 };
        await connectLabelPrinter();
        expect(labelPrinterState.fastAvailable).toBe(false);
        await disconnectLabelPrinter();
        await connectLabelPrinter();
        expect(labelPrinterState.fastAvailable).toBe(false);
    });

    it('ព្រីនធ្លាក់ពេល ⚡ ➜ បិទ ⚡ សម្រាប់ការភ្ជាប់នេះ (ផ្ញើម្តងមួយជួរ) · ភ្ជាប់ថ្មី ➜ ⚡ វិញ', async () => {
        nextFast = { limit: 240 };
        await connectLabelPrinter();
        const fast = (clients[0] as any).fast;
        failNextPrint = true;
        dataState.scanHistory = [historyItem('ZF2', '014000002', 1)] as any;
        showScannedPhone('ZF2');
        await settle();
        expect(labelPrinterState.note).toContain('⚡');
        expect(labelPrinterState.fastAvailable).toBe(false);
        expect(fast.packing[fast.packing.length - 1]).toBe(false);
        expect(labelPrinterState.fastSend).toBe(true);
        showScannedPhone('ZF2');
        await settle();
        expect(tasks).toHaveLength(2);
        expect(labelPrinterState.note).toContain('ព្រីនរួច');
        await disconnectLabelPrinter();
        nextFast = { limit: 240 };
        await connectLabelPrinter();
        expect(labelPrinterState.fastAvailable).toBe(true);
    });

    const printerReports = async (code: number) => {
        nextFast = { limit: 240 };
        await connectLabelPrinter();
        clients[0].taskType = 'B1';
        clients[0].statuses = [new (niimbotMock as any).PrintError('Print error ' + code, code)];
        dataState.scanHistory = [historyItem('ZF4', '014000004', 1)] as any;
        showScannedPhone('ZF4');
        for (let i = 0; i < 3; i++) await settle();
        expect(labelPrinterState.note).toContain('ព្រីនមិនចេញ 014000004');
        return { note: labelPrinterState.note, fast: labelPrinterState.fastAvailable, packing: (clients[0] as any).fast.packing.at(-1) };
    };

    it.each([[1, 'គម្របបើក'], [2, 'អស់ក្រដាស'], [3, 'ថ្មខ្សោយ'], [4, 'ថ្មមានបញ្ហា'], [7, 'ក្តៅពេក'], [8, 'អស់ក្រដាស'], [16, 'ក្រដាសខុស'], [27, 'ក្រដាសជាប់']])(
        'ម៉ាស៊ីនប្រាប់មូលហេតុរូបវន្ត %s (%s) ➜ ⚡ នៅបើក · ស្លាកបន្ទាប់លឿនដដែល', async (code) => {
            const seen = await printerReports(code);
            expect(seen.note).not.toContain('⚡');
            expect(seen).toMatchObject({ fast: true, packing: true });
        });

    it.each([5, 6, 9, 22])('កំហុសទិន្នន័យ ឬមិនច្បាស់ %s ➜ បិទ ⚡ សម្រាប់ការភ្ជាប់នេះដដែល', async (code) => {
        const seen = await printerReports(code);
        expect(seen.note).toContain('⚡');
        expect(seen).toMatchObject({ fast: false, packing: false });
    });

    it('គូរស្លាកមិនបាន (មុនផ្ញើទៅម៉ាស៊ីន) ➜ ⚡ នៅបើក · ស្កេនម្តងទៀតព្រីនបាន', async () => {
        nextFast = { limit: 240 };
        await connectLabelPrinter();
        failCanvas = true;
        dataState.scanHistory = [historyItem('ZF3', '014000003', 1)] as any;
        showScannedPhone('ZF3');
        await settle();
        expect(tasks).toHaveLength(0);
        expect(labelPrinterState.note).toContain('ព្រីនមិនចេញ');
        expect(labelPrinterState.note).not.toContain('⚡');
        expect(labelPrinterState.fastAvailable).toBe(true);
        failCanvas = false;
        showScannedPhone('ZF3');
        await settle();
        expect(tasks).toHaveLength(1);
    });
});

describe('ក្រដាសរុញដល់ចន្លោះមុនការងារ ឬទំព័របន្ទាប់ (ក្រដាសទទេ · ស្លាកផុតខាងលើ)', () => {
    const st = (page: number, print: number, feed: number) => ({ page, pagePrintProgress: print, pageFeedProgress: feed, error: 0 });

    it('B1 ៖ ការងារបញ្ចប់តែក្រោយម៉ាស៊ីនរុញក្រដាសរួច (feed 100) · មុន printEnd', async () => {
        await connectLabelPrinter();
        clients[0].taskType = 'B1';
        clients[0].statuses = [st(1, 100, 30), st(1, 100, 70), st(1, 100, 100)];
        dataState.scanHistory = [historyItem('ZG1', '015000001', 1)] as any;
        showScannedPhone('ZG1');
        for (let i = 0; i < 3; i++) await settle();
        expect(tasks[0].calls).toEqual(['init', 'page:1', 'wait', 'status', 'status', 'status', 'end']);
        expect(labelPrinterState.note).toContain('ព្រីនរួច 015000001');
    });

    it('B1 ៖ ស្លាករង់ចាំក្នុងការងារមួយ ➜ ទំព័របន្ទាប់ផ្ញើតែក្រោយទំព័រមុនរុញរួច', async () => {
        await connectLabelPrinter();
        clients[0].taskType = 'B1';
        let release: () => void = () => {};
        clients[0].holdPage = new Promise<void>((r) => { release = r; });
        dataState.scanHistory = [historyItem('ZG2', '015000002', 1), historyItem('ZG3', '015000003', 1), historyItem('ZG4', '015000004', 1)] as any;
        showScannedPhone('ZG2');
        await settle();
        showScannedPhone('ZG3');
        showScannedPhone('ZG4');
        clients[0].statuses = [st(1, 100, 100), st(0, 40, 0), st(1, 100, 50), st(1, 100, 100), st(2, 100, 100)];
        clients[0].holdPage = null;
        release();
        for (let i = 0; i < 6; i++) await settle();
        expect(tasks).toHaveLength(2);
        expect(tasks[1].calls).toEqual(['init', 'page:1', 'pagewait', 'status', 'status', 'status', 'page:1', 'wait', 'status', 'end']);
    });

    it('ម៉ាស៊ីនដែលមានការរង់ចាំរបស់ខ្លួន (B21_V1 · D11) ➜ មិនសួរស្ថានភាពបន្ថែម', async () => {
        await connectLabelPrinter();
        dataState.scanHistory = [historyItem('ZG5', '015000005', 1)] as any;
        showScannedPhone('ZG5');
        await settle();
        expect(tasks[0].calls).toEqual(['init', 'page:1', 'wait', 'end']);
    });

    it('ក្រដាសមិនរុញដល់ 100 ➜ ឈប់រង់ចាំក្រោយពិដាន មិនជាប់ · ព្រីនរួច', async () => {
        await connectLabelPrinter();
        clients[0].taskType = 'B1';
        clients[0].statuses = [st(1, 100, 10)];
        let t = 0;
        vi.spyOn(performance, 'now').mockImplementation(() => (t += 500));
        dataState.scanHistory = [historyItem('ZG6', '015000006', 1)] as any;
        showScannedPhone('ZG6');
        for (let i = 0; i < 4; i++) await settle();
        const polls = tasks[0].calls.filter((c) => c === 'status').length;
        expect(polls).toBeGreaterThan(1);
        expect(polls).toBeLessThanOrEqual(LABEL_FEED_WAIT_MAX_MS / 500 + 1);
        expect(tasks[0].calls[tasks[0].calls.length - 1]).toBe('end');
        expect(labelPrinterState.note).toContain('ព្រីនរួច 015000006');
    });

    it('ម៉ាស៊ីនប្រាប់កំហុស (PrintError ឧ. អស់ក្រដាស) ➜ ព្រីនមិនចេញ · ស្ថានភាពផ្សេងមិនគាំទ្រ ➜ មិនរង់ចាំ ព្រីនរួច', async () => {
        await connectLabelPrinter();
        clients[0].taskType = 'B1';
        clients[0].statuses = [new (niimbotMock as any).PrintError('Print error 1')];
        dataState.scanHistory = [historyItem('ZG7', '015000007', 1), historyItem('ZG8', '015000008', 1)] as any;
        showScannedPhone('ZG7');
        for (let i = 0; i < 3; i++) await settle();
        expect(labelPrinterState.note).toContain('ព្រីនមិនចេញ 015000007');
        expect(tasks[0].calls[tasks[0].calls.length - 1]).toBe('end');
        clients[0].statuses = [new Error('timeout')];
        showScannedPhone('ZG8');
        for (let i = 0; i < 3; i++) await settle();
        expect(tasks[1].calls).toEqual(['init', 'page:1', 'wait', 'status', 'end']);
        expect(labelPrinterState.note).toContain('ព្រីនរួច 015000008');
    });
});

describe('A908 ៖ សារកំហុសម៉ាស៊ីនព្រីនជាភាសាខ្មែរ ប្រាប់អ្វីត្រូវធ្វើ', () => {
    const failWith = async (error: Error) => {
        await connectLabelPrinter();
        clients[0].taskType = 'B1';
        clients[0].statuses = [error];
        dataState.scanHistory = [historyItem('ZH1', '016000001', 1)] as any;
        showScannedPhone('ZH1');
        for (let i = 0; i < 3; i++) await settle();
        return labelPrinterState.note;
    };
    it.each([
        [1, /គម្រប/], [2, /អស់ក្រដាស/], [3, /ថ្ម/], [4, /ថ្ម/], [5, /បោះបង់/], [7, /ក្តៅ/], [8, /អស់ក្រដាស/], [9, /រវល់/], [16, /ក្រដាស.*មិនត្រូវ/], [27, /ក្រដាស.*ជាប់/], [22, /កំហុស 22/]
    ])('លេខកំហុស %s របស់ម៉ាស៊ីន ➜ ខ្មែរ', async (code, text) => {
        const note = await failWith(new (niimbotMock as any).PrintError('Print error ' + code + ': English', code));
        expect(note).toContain('ព្រីនមិនចេញ 016000001');
        expect(note).toMatch(text);
        expect(note).not.toMatch(/Print error|English/);
    });
    it('Bluetooth ដាច់ពេលព្រីន ➜ ប្រាប់ឱ្យដាក់ឱ្យជិត មិនមែនអក្សរអង់គ្លេស', async () => {
        for (const message of ['Channel is closed', 'Timeout waiting response (waited for 0x02)', 'GATT Server is disconnected. Cannot perform GATT operations.', 'Not connected to device.']) {
            await disconnectLabelPrinter();
            clients.length = 0;
            resetPhoneView();
            await connectLabelPrinter();
            const print = clients[0].protocol.newPrintTask;
            clients[0].protocol.newPrintTask = (name: string, options: any) => ({ ...print(name, options), printInit: async () => { throw new Error(message); } });
            dataState.scanHistory = [historyItem('ZH2', '016000002', 1)] as any;
            showScannedPhone('ZH2');
            for (let i = 0; i < 3; i++) await settle();
            expect([message, labelPrinterState.note]).toEqual([message, expect.stringMatching(/ព្រីនមិនចេញ 016000002.*Bluetooth.*ជិត/)]);
            expect(labelPrinterState.note).not.toContain(message);
        }
    });
    it('កំហុសផ្សេងពី Bluetooth ➜ មិនប្រាប់ថា Bluetooth មិនឆ្លើយ', async () => {
        await connectLabelPrinter();
        const print = clients[0].protocol.newPrintTask;
        clients[0].protocol.newPrintTask = (name: string, options: any) => ({ ...print(name, options), printInit: async () => { throw new Error('RFID page refused'); } });
        dataState.scanHistory = [historyItem('ZH4', '016000004', 1)] as any;
        showScannedPhone('ZH4');
        for (let i = 0; i < 3; i++) await settle();
        expect(labelPrinterState.note).toMatch(/ព្រីនមិនចេញ 016000004.*RFID page refused/);
        expect(labelPrinterState.note).not.toMatch(/Bluetooth/);
    });
    it.each([['ម៉ាស៊ីនប្រាប់ថាផ្តាច់', true], ['បណ្តាញដាច់ស្ងាត់', false]])('ម៉ាស៊ីនបាត់ខណៈកំពុងព្រីន (%s) ➜ ចុងក្រោយ «off» មិនមែន «ready»', async (_how, told) => {
        await connectLabelPrinter();
        let finish!: () => void;
        clients[0].holdPage = new Promise<void>((resolve) => { finish = resolve; });
        dataState.scanHistory = [historyItem('ZH3', '016000003', 1)] as any;
        showScannedPhone('ZH3');
        await settle();
        expect(labelPrinterState.status).toBe('printing');
        clients[0].connected = false;
        if (told) clients[0].emit('disconnect');
        finish();
        for (let i = 0; i < 3; i++) await settle();
        expect(labelPrinterState.status).toBe('off');
    });
    it('ភ្ជាប់មិនបាន ➜ ប្រាប់ឱ្យបើកម៉ាស៊ីន និងដាក់ឱ្យជិត · Bluetooth បិទ ➜ ប្រាប់ឱ្យបើក', async () => {
        const connectError = async (message: string) => {
            nextOnConnect = (c) => { c.connected = false; throw new Error(message); };
            await connectLabelPrinter();
            return [labelPrinterState.status, labelPrinterState.note];
        };
        for (const message of ['Connection failed with GATT_ERROR.', 'Connection timeout.', 'Suitable device characteristic not found', 'Bluetooth Device is no longer in range.'])
            expect([message, await connectError(message)]).toEqual([message, ['error', expect.stringMatching(/ភ្ជាប់មិនបាន.*បើកម៉ាស៊ីន.*ជិត/)]]);
        for (const message of ['Bluetooth is disabled', 'Bluetooth adapter not available.', 'BLE is not available.'])
            expect([message, await connectError(message)]).toEqual([message, ['error', expect.stringMatching(/Bluetooth បិទ/)]]);
        expect(await connectError('requestDevice cancelled.')).toEqual(['off', 'បោះបង់ការជ្រើសម៉ាស៊ីន']);
    });
});
