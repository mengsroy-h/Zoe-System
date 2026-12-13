import type { NiimbotAbstractClient } from '@mmote/niimbluelib';
import { createStore } from '../core/store';
import { appLocalStore, safeStoreGet, safeStoreSet } from '../core/storage';
import { LABEL_AUTO_PRINT_KEY } from '../core/storage-keys';
import { viewState } from '../core/view-state';
import { createScratchCanvas } from '../platform/document-io';
import { createNiimbotClient, labelPrinterSupport, type LabelPrinterSupport } from '../platform/niimbot-transport';
import { phoneViewMoneyText, type PhoneViewEntry } from './phone-view';

export const LABEL_WIDTH_MM = 48;
export const LABEL_HEIGHT_MM = 30;
export const LABEL_DEFAULT_DPI = 203;

export type LabelPrinterStatus = 'off' | 'connecting' | 'ready' | 'printing' | 'error';

export const labelPrinterState = createStore('labelPrinter', {
    status: 'off' as LabelPrinterStatus,
    model: '',
    deviceName: '',
    note: '',
    autoPrint: safeStoreGet(appLocalStore, LABEL_AUTO_PRINT_KEY) !== '0'
});

const printerRuntime = {
    client: null as NiimbotAbstractClient | null,
    queue: Promise.resolve() as Promise<void>,
    pending: 0,
    session: 0,
    printed: new Set<string>()
};

const AUTO_PRINTED_MAX = 1000;

export interface PhoneLabelText {
    phone: string;
    money: string;
    date: string;
    code: string;
    locker: string;
}

const LABEL_MIN_STRETCH = 0.72;

export interface LabelTextBox {
    text: string;
    size: number;
    y: number;
    bold: boolean;
    aside: string;
    stretch: boolean;
}

export function labelDots(mm: number, dpi: number): number {
    return Math.round((mm * dpi) / 25.4 / 8) * 8;
}

export function phoneLabelSize(dpi: number, printheadDots: number, printDirection: 'left' | 'top'): { width: number; height: number } {
    const safeDpi = dpi > 0 ? dpi : LABEL_DEFAULT_DPI;
    let width = labelDots(LABEL_WIDTH_MM, safeDpi);
    let height = labelDots(LABEL_HEIGHT_MM, safeDpi);
    const head = printheadDots > 0 ? printheadDots : 0;
    if (head) {
        if (printDirection === 'top') width = Math.min(width, head);
        else height = Math.min(height, head);
    }
    return { width, height };
}

export function phoneLabelDate(dateKey: string | null | undefined): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || '').trim());
    return m ? m[3] + '/' + m[2] : '';
}

export function phoneLabelText(entry: Pick<PhoneViewEntry, 'phone' | 'cod' | 'dod' | 'code' | 'locker' | 'date'>): PhoneLabelText {
    return {
        phone: String(entry.phone || ''),
        money: phoneViewMoneyText(entry),
        date: phoneLabelDate(entry.date),
        code: String(entry.code || ''),
        locker: String(entry.locker || '')
    };
}

export function phoneLabelBoxes(text: PhoneLabelText, height: number): LabelTextBox[] {
    const foot = [text.locker, text.code].filter(Boolean).join('  ');
    const rows: { text: string; weight: number; bold: boolean; aside: string; stretch: boolean }[] = [{ text: text.phone, weight: 52, bold: true, aside: '', stretch: true }];
    if (text.money) rows.push({ text: text.money, weight: 18, bold: true, aside: text.date, stretch: false });
    else if (text.date) rows.push({ text: text.date, weight: 18, bold: false, aside: '', stretch: false });
    if (foot) rows.push({ text: foot, weight: 14, bold: false, aside: '', stretch: false });
    const margin = Math.round(height * 0.06);
    const total = rows.reduce((sum, r) => sum + r.weight, 0);
    const usable = height - margin * 2;
    let y = margin;
    return rows.map((r) => {
        const band = (usable * r.weight) / total;
        const box = { text: r.text, size: Math.floor(band * 0.86), y: Math.round(y + band / 2), bold: r.bold, aside: r.aside, stretch: r.stretch };
        y += band;
        return box;
    });
}

function drawPhoneLabel(text: PhoneLabelText, width: number, height: number): HTMLCanvasElement {
    const canvas = createScratchCanvas();
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const margin = Math.round(width * 0.03);
    const maxWidth = width - margin * 2;
    for (const box of phoneLabelBoxes(text, height)) {
        const font = (px: number) => (box.bold ? '800 ' : '600 ') + px + 'px sans-serif';
        const asideFont = (px: number) => '600 ' + Math.round(px * 0.72) + 'px sans-serif';
        const measure = (px: number) => {
            ctx.font = font(px);
            const main = ctx.measureText(box.text).width;
            if (!box.aside) return { main, side: 0, gap: 0 };
            ctx.font = asideFont(px);
            return { main, side: ctx.measureText(box.aside).width, gap: Math.round(px * 0.4) };
        };
        let size = box.size;
        let m = measure(size);
        const sx = box.stretch && m.main > maxWidth ? Math.max(LABEL_MIN_STRETCH, maxWidth / m.main) : 1;
        while (size > 8 && m.main * sx + m.gap + m.side > maxWidth) {
            size -= 1;
            m = measure(size);
        }
        const mainWidth = m.main * sx;
        const left = (width - (mainWidth + m.gap + m.side)) / 2;
        ctx.font = font(size);
        ctx.save();
        ctx.translate(left, box.y);
        ctx.scale(sx, 1);
        ctx.fillText(box.text, 0, 0);
        ctx.restore();
        if (box.aside) {
            ctx.font = asideFont(size);
            ctx.fillText(box.aside, left + mainWidth + m.gap, box.y);
        }
    }
    return canvas;
}

function setPrinter(patch: Partial<typeof labelPrinterState>) {
    Object.assign(labelPrinterState, patch);
}

function errorText(e: unknown): string {
    const msg = String((e && (e as any).message) || e || '');
    if (/cancel/i.test(msg)) return 'បោះបង់ការជ្រើសម៉ាស៊ីន';
    if (/permission|denied|not allowed/i.test(msg)) return '⚠️ App មិនទាន់មានសិទ្ធិ Bluetooth — សូមអនុញ្ញាតក្នុងការកំណត់ទូរស័ព្ទ';
    if (/disabled|not enabled|bluetooth.*off/i.test(msg)) return '⚠️ Bluetooth បិទ — សូមបើក Bluetooth ហើយភ្ជាប់ម្តងទៀត';
    return '⚠️ ' + (msg || 'ភ្ជាប់មិនបាន');
}

export function labelPrinterAvailability(): LabelPrinterSupport {
    return labelPrinterSupport();
}

export async function connectLabelPrinter(): Promise<void> {
    if (labelPrinterState.status === 'connecting' || labelPrinterState.status === 'printing') return;
    if (printerRuntime.client && printerRuntime.client.isConnected()) return;
    setPrinter({ status: 'connecting', note: '🔎 កំពុងរកម៉ាស៊ីន Niimbot...' });
    let client: NiimbotAbstractClient | null = null;
    try {
        client = await createNiimbotClient();
        if (!client) {
            setPrinter({ status: 'error', note: '⚠️ ទូរស័ព្ទ ឬ browser នេះមិនអាចភ្ជាប់ Bluetooth បាន — សូមប្រើ App Android ឬ Chrome លើ Android' });
            return;
        }
        const own = client;
        own.on('disconnect', () => {
            if (printerRuntime.client !== own) return;
            printerRuntime.client = null;
            setPrinter({ status: 'off', note: '🔌 ម៉ាស៊ីនព្រីនបានផ្តាច់' });
        });
        printerRuntime.client = own;
        const info = await own.connect();
        if (printerRuntime.client !== own || !own.isConnected()) {
            const stillOwn = printerRuntime.client === own;
            if (stillOwn) printerRuntime.client = null;
            own.disconnect().catch(() => {});
            if (!printerRuntime.client) setPrinter({ status: 'off', note: stillOwn ? '🔌 ម៉ាស៊ីនព្រីនបានផ្តាច់' : '' });
            return;
        }
        const meta = own.getModelMetadata();
        setPrinter({
            status: 'ready',
            model: meta ? String(meta.model) : '',
            deviceName: String(info.deviceName || ''),
            note: ''
        });
    } catch (e) {
        const abandoned = !!client && printerRuntime.client !== client;
        if (client && printerRuntime.client === client) printerRuntime.client = null;
        if (client) client.disconnect().catch(() => {});
        if (abandoned) {
            if (!printerRuntime.client) setPrinter({ status: 'off' });
            return;
        }
        setPrinter({ status: /cancel/i.test(String((e as any)?.message || e)) ? 'off' : 'error', note: errorText(e) });
    }
}

export async function disconnectLabelPrinter(): Promise<void> {
    const client = printerRuntime.client;
    printerRuntime.client = null;
    setPrinter({ status: 'off', model: '', deviceName: '', note: '' });
    if (client) await client.disconnect().catch(() => {});
}

export function resetLabelPrinterSession(): void {
    printerRuntime.session++;
    printerRuntime.printed.clear();
    setPrinter({ note: '' });
}

export function toggleLabelAutoPrint(): void {
    const next = !labelPrinterState.autoPrint;
    setPrinter({ autoPrint: next });
    safeStoreSet(appLocalStore, LABEL_AUTO_PRINT_KEY, next ? '1' : '0');
}

async function printOnce(client: NiimbotAbstractClient, text: PhoneLabelText): Promise<void> {
    const lib = await import('@mmote/niimbluelib');
    const meta = client.getModelMetadata();
    const taskType = client.getPrintTaskType() ?? 'B1';
    const direction = meta ? meta.printDirection : 'top';
    const head = Number(client.getPrinterInfo().printheadWidth) || 0;
    const size = phoneLabelSize(meta ? meta.dpi : LABEL_DEFAULT_DPI, head, direction);
    const canvas = drawPhoneLabel(text, size.width, size.height);
    const encoded = lib.ImageEncoder.encodeCanvas(canvas, lib.PageColorType.SingleColor, direction);
    const task = client.protocol.newPrintTask(taskType, {
        totalPages: 1,
        density: meta ? meta.densityDefault : 3,
        labelType: lib.LabelType.WithGaps
    });
    try {
        await task.printInit();
        await task.printPage(encoded, 1);
        await task.waitForFinished();
    } finally {
        await task.printEnd().catch(() => false);
    }
}

export function printPhoneLabel(entry: PhoneViewEntry | null | undefined): boolean {
    return queuePhoneLabel(entry, '');
}

function queuePhoneLabel(entry: PhoneViewEntry | null | undefined, autoKey: string): boolean {
    if (!entry || !entry.phone) return false;
    const client = printerRuntime.client;
    if (!client || !client.isConnected()) {
        setPrinter({ note: '🖨️ សូមភ្ជាប់ម៉ាស៊ីនព្រីនមុន' });
        return false;
    }
    const text = phoneLabelText(entry);
    const session = printerRuntime.session;
    printerRuntime.pending++;
    setPrinter({ status: 'printing', note: '🖨️ កំពុងព្រីន ' + text.phone });
    printerRuntime.queue = printerRuntime.queue.then(async () => {
        try {
            if (printerRuntime.session !== session) return;
            if (printerRuntime.client !== client || !client.isConnected()) throw new Error('ម៉ាស៊ីនព្រីនបានផ្តាច់');
            await printOnce(client, text);
            if (printerRuntime.session === session) setPrinter({ note: '✅ ព្រីនរួច ' + text.phone });
        } catch (e) {
            if (printerRuntime.session !== session) return;
            if (autoKey) printerRuntime.printed.delete(autoKey);
            setPrinter({ note: '⚠️ ព្រីនមិនចេញ ' + text.phone + ' — ' + String((e as any)?.message || e) });
        } finally {
            printerRuntime.pending--;
            if (printerRuntime.pending <= 0) {
                printerRuntime.pending = 0;
                setPrinter({ status: printerRuntime.client && printerRuntime.client.isConnected() ? 'ready' : 'off' });
            }
        }
    });
    return true;
}

export function autoPrintPhoneLabel(entry: PhoneViewEntry): void {
    if (!labelPrinterState.autoPrint || !entry.phone) return;
    const client = printerRuntime.client;
    if (!client || !client.isConnected()) return;
    const key = String(entry.code || '').trim().toUpperCase();
    if (key && printerRuntime.printed.has(key)) {
        setPrinter({ note: '🖨️ កញ្ចប់នេះព្រីនរួចហើយ ' + entry.phone + ' · ចុច «ព្រីនម្តងទៀត» បើចង់ព្រីនទៀត' });
        return;
    }
    if (key) {
        if (printerRuntime.printed.size >= AUTO_PRINTED_MAX) printerRuntime.printed.delete(printerRuntime.printed.values().next().value as string);
        printerRuntime.printed.add(key);
    }
    queuePhoneLabel(entry, key);
}

export function labelPrintable(entry: PhoneViewEntry | null | undefined): boolean {
    return !!(entry && entry.state === 'ok' && entry.phone);
}

export function printLatestPhoneLabel(): void {
    const entries = Array.isArray(viewState.phoneViewRecent) ? viewState.phoneViewRecent : [];
    const latest = entries[0];
    if (!labelPrintable(latest)) {
        setPrinter({ note: '🖨️ គ្មានលេខទូរស័ព្ទដែលព្រីនបាន — សូមស្កេនកញ្ចប់មុន' });
        return;
    }
    printPhoneLabel(latest);
}
