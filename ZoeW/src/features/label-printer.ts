import type { CombinedRfidInfo, EncodedImage, NiimbotAbstractClient } from '@mmote/niimbluelib';
import { createStore } from '../core/store';
import { appLocalStore, safeStoreGet, safeStoreSet } from '../core/storage';
import { LABEL_AUTO_PRINT_KEY, LABEL_FAST_SEND_KEY } from '../core/storage-keys';
import { viewState } from '../core/view-state';
import { createScratchCanvas } from '../platform/document-io';
import { createNiimbotClient, labelPrinterSupport, niimbotFastLink, type LabelPrinterSupport } from '../platform/niimbot-transport';
import { type PhoneViewEntry } from './phone-view';
import { phoneViewMoneyText } from './phone-view-text';
import { quietFailure, quietly } from '../core/quiet';
import { failureOf } from '../core/check';

export const LABEL_WIDTH_MM = 48;
export const LABEL_HEIGHT_MM = 30;
export const LABEL_DEFAULT_DPI = 203;
export const LABEL_PAPER_MARGIN_MM = 2;
export const LABEL_PAPER_MIN_MM = 10;
export const LABEL_PAPER_MAX_WIDTH_MM = 120;
export const LABEL_PAPER_MAX_LENGTH_MM = 200;
export const LABEL_STATUS_POLL_MS = 150;
export const LABEL_BATCH_MAX = 10;
export const LABEL_FEED_WAIT_MAX_MS = 1500;
export const LABEL_FEED_POLLS_MAX = Math.ceil(LABEL_FEED_WAIT_MAX_MS / LABEL_STATUS_POLL_MS) + 1;
export const LABEL_FEED_STATUS_TASKS: readonly string[] = ['B1', 'D110', 'D110M_V4', 'H1S'];
export const LABEL_PAGE_PROOF_TASKS: readonly string[] = ['D110', 'B21_L2B'];

export type LabelPrinterStatus = 'off' | 'connecting' | 'ready' | 'printing' | 'error';

interface LabelPrinterView { status: LabelPrinterStatus; model: string; deviceName: string; note: string; paper: string; fastAvailable: boolean; autoPrint: boolean; fastSend: boolean }

export const labelPrinterState = createStore<LabelPrinterView>('labelPrinter', {
    status: 'off',
    model: '',
    deviceName: '',
    note: '',
    paper: '',
    fastAvailable: false,
    autoPrint: safeStoreGet(appLocalStore, LABEL_AUTO_PRINT_KEY) !== '0',
    fastSend: safeStoreGet(appLocalStore, LABEL_FAST_SEND_KEY) !== '0'
});

interface LabelJob {
    text: PhoneLabelText;
    autoKey: string;
    session: number;
    client: NiimbotAbstractClient;
    prepared: { key: string; image: EncodedImage } | null;
}

interface PrinterRuntime {
    client: NiimbotAbstractClient | null;
    jobs: LabelJob[];
    running: boolean;
    session: number;
    printed: Set<string>;
    packFailed: NiimbotAbstractClient | null;
}

const printerRuntime: PrinterRuntime = {
    client: null,
    jobs: [],
    running: false,
    session: 0,
    printed: new Set(),
    packFailed: null
};

const AUTO_PRINTED_MAX = 1000;

export interface PhoneLabelText {
    phone: string;
    money: string;
    date: string;
    code: string;
    locker: string;
}

export interface LabelPaper {
    widthMm: number;
    heightMm: number;
    detected: boolean;
}

export const LABEL_DEFAULT_PAPER: LabelPaper = Object.freeze({ widthMm: LABEL_WIDTH_MM + LABEL_PAPER_MARGIN_MM, heightMm: LABEL_HEIGHT_MM, detected: false });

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

export function labelPaperOf(info: CombinedRfidInfo | null | undefined): LabelPaper {
    const p = info && info.paperInfo;
    if (!p || p.valid !== true) return LABEL_DEFAULT_PAPER;
    const w = Number(p.paperWidth);
    const h = Number(p.paperHeight);
    const fits = (v: number, max: number) => Number.isFinite(v) && v >= LABEL_PAPER_MIN_MM && v <= max;
    if (!fits(w, LABEL_PAPER_MAX_WIDTH_MM) || !fits(h, LABEL_PAPER_MAX_LENGTH_MM)) return LABEL_DEFAULT_PAPER;
    return { widthMm: w, heightMm: h, detected: true };
}

function mmText(v: number): string {
    return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

export function labelPaperText(paper: LabelPaper): string {
    const size = mmText(paper.widthMm) + '×' + mmText(paper.heightMm) + ' mm';
    return paper.detected ? '📏 ក្រដាស ' + size + ' (ម៉ាស៊ីនអានពីក្រដាស)' : '📏 ក្រដាស ' + size + ' (រកទំហំក្រដាសមិនឃើញ ➜ ប្រើទំហំលំនាំដើម)';
}

export function phoneLabelSize(dpi: number, printheadDots: number, printDirection: 'left' | 'top', paper: LabelPaper = LABEL_DEFAULT_PAPER): { width: number; height: number } {
    const safeDpi = dpi > 0 ? dpi : LABEL_DEFAULT_DPI;
    const across = labelDots(Math.max(paper.widthMm - LABEL_PAPER_MARGIN_MM, LABEL_PAPER_MIN_MM - LABEL_PAPER_MARGIN_MM), safeDpi);
    const along = labelDots(paper.heightMm, safeDpi);
    let width = across;
    let height = along;
    if (paper.detected && printDirection === 'left') {
        width = along;
        height = across;
    }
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

let libLoad: Promise<typeof import('@mmote/niimbluelib')> | null = null;

function niimbotLib() {
    if (!libLoad) {
        libLoad = import('@mmote/niimbluelib');
        libLoad.catch(() => { libLoad = null; });
    }
    return libLoad;
}

function setPrinter(patch: Partial<typeof labelPrinterState>) {
    Object.assign(labelPrinterState, patch);
}

function errorText(e: unknown): string {
    const msg = String((e && failureOf(e).message) || e || '');
    if (/cancel/i.test(msg)) return 'បោះបង់ការជ្រើសម៉ាស៊ីន';
    if (/permission|denied|not allowed/i.test(msg)) return '⚠️ App មិនទាន់មានសិទ្ធិ Bluetooth — សូមអនុញ្ញាតក្នុងការកំណត់ទូរស័ព្ទ';
    if (/disabled|not enabled|bluetooth.*off|(adapter|BLE is) not available/i.test(msg)) return '⚠️ Bluetooth បិទ — សូមបើក Bluetooth ហើយភ្ជាប់ម្តងទៀត';
    return '⚠️ ភ្ជាប់មិនបាន — សូមបើកម៉ាស៊ីនព្រីន ដាក់ឱ្យជិតទូរស័ព្ទ ហើយភ្ជាប់ម្តងទៀត' + (msg ? ' (' + msg + ')' : '');
}

const PRINTER_FAULT_TEXT: Readonly<Record<number, string>> = {
    1: 'គម្របម៉ាស៊ីនបើក — សូមបិទគម្រប',
    2: 'អស់ក្រដាស — សូមដាក់ក្រដាសស្លាក',
    3: 'ថ្មម៉ាស៊ីនខ្សោយ — សូមសាកថ្ម',
    4: 'ថ្មម៉ាស៊ីនមានបញ្ហា — សូមសាកថ្ម',
    5: 'ម៉ាស៊ីនបោះបង់ការព្រីន',
    7: 'ម៉ាស៊ីនក្តៅពេក — សូមរង់ចាំឱ្យត្រជាក់',
    8: 'អស់ក្រដាស — សូមដាក់ក្រដាសស្លាក',
    9: 'ម៉ាស៊ីនកំពុងរវល់ — សូមរង់ចាំ ១ ភ្លែត',
    16: 'ក្រដាសស្លាកមិនត្រូវនឹងម៉ាស៊ីន',
    27: 'ក្រដាសស្លាកជាប់ — សូមបើកគម្របរៀបក្រដាសឡើងវិញ'
};

const PRINTER_PHYSICAL_FAULTS: readonly number[] = [1, 2, 3, 4, 7, 8, 16, 27];

function printFaultText(e: unknown): string {
    const code = Number(failureOf(e).reasonId);
    if (code > 0) return PRINTER_FAULT_TEXT[code] || 'ម៉ាស៊ីនប្រាប់កំហុស ' + code;
    const msg = String(failureOf(e).message || e || '');
    if (/channel is closed|timeout|timed out|gatt|not connected|disconnected/i.test(msg)) return 'Bluetooth មិនឆ្លើយ — សូមដាក់ទូរស័ព្ទឱ្យជិតម៉ាស៊ីន';
    return msg;
}

function clientPaper(client: NiimbotAbstractClient): LabelPaper {
    try {
        return labelPaperOf(client.getRfidInfo());
    } catch {
        return LABEL_DEFAULT_PAPER;
    }
}

function applyFastSend(client: NiimbotAbstractClient) {
    const link = niimbotFastLink(client);
    const available = !!link && link.rowPackLimit() > 0 && printerRuntime.packFailed !== client;
    if (link) link.setRowPacking(available && labelPrinterState.fastSend);
    setPrinter({ fastAvailable: available });
}

export function labelPrinterAvailability(): LabelPrinterSupport {
    return labelPrinterSupport();
}

export async function connectLabelPrinter(): Promise<void> {
    if (labelPrinterState.status === 'connecting' || labelPrinterState.status === 'printing') return;
    if (printerRuntime.client && printerRuntime.client.isConnected()) return;
    setPrinter({ status: 'connecting', note: '🔎 កំពុងរកម៉ាស៊ីន Niimbot...', paper: '', fastAvailable: false });
    let client: NiimbotAbstractClient | null = null;
    try {
        client = await createNiimbotClient();
        if (!client) {
            setPrinter({ status: 'error', note: '⚠️ ទូរស័ព្ទ ឬ browser នេះមិនអាចភ្ជាប់ Bluetooth បាន — សូមប្រើ App Android ឬ Chrome លើ Android' });
            return;
        }
        const own = client;
        own.setFetchRfidOnPrintEnd(false);
        own.on('disconnect', () => {
            if (printerRuntime.client !== own) return;
            printerRuntime.client = null;
            setPrinter({ status: 'off', note: '🔌 ម៉ាស៊ីនព្រីនបានផ្តាច់', paper: '', fastAvailable: false });
        });
        own.on('rfidinfofetched', () => {
            if (printerRuntime.client !== own || labelPrinterState.status === 'connecting') return;
            setPrinter({ paper: labelPaperText(clientPaper(own)) });
        });
        printerRuntime.client = own;
        printerRuntime.packFailed = null;
        const info = await own.connect();
        if (printerRuntime.client !== own || !own.isConnected()) {
            const stillOwn = printerRuntime.client === own;
            if (stillOwn) printerRuntime.client = null;
            own.disconnect().catch(quietly('label-printer'));
            if (!printerRuntime.client) setPrinter({ status: 'off', note: stillOwn ? '🔌 ម៉ាស៊ីនព្រីនបានផ្តាច់' : '' });
            return;
        }
        const meta = own.getModelMetadata();
        applyFastSend(own);
        setPrinter({
            status: 'ready',
            model: meta ? String(meta.model) : '',
            deviceName: String(info.deviceName || ''),
            paper: labelPaperText(clientPaper(own)),
            note: ''
        });
        void niimbotLib().catch(quietly('label-printer'));
    } catch (e) {
        const abandoned = !!client && printerRuntime.client !== client;
        if (client && printerRuntime.client === client) printerRuntime.client = null;
        if (client) client.disconnect().catch(quietly('label-printer'));
        if (abandoned) {
            if (!printerRuntime.client) setPrinter({ status: 'off' });
            return;
        }
        setPrinter({ status: /cancel/i.test(String(failureOf(e).message || e)) ? 'off' : 'error', note: errorText(e) });
    }
}

export async function disconnectLabelPrinter(): Promise<void> {
    const client = printerRuntime.client;
    printerRuntime.client = null;
    setPrinter({ status: 'off', model: '', deviceName: '', note: '', paper: '', fastAvailable: false });
    if (client) await client.disconnect().catch(quietly('label-printer'));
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

export function toggleLabelFastSend(): void {
    const next = !labelPrinterState.fastSend;
    setPrinter({ fastSend: next });
    safeStoreSet(appLocalStore, LABEL_FAST_SEND_KEY, next ? '1' : '0');
    if (printerRuntime.client) applyFastSend(printerRuntime.client);
}

function layoutKey(client: NiimbotAbstractClient): string {
    const meta = client.getModelMetadata();
    const direction = meta ? meta.printDirection : 'top';
    const head = Number(client.getPrinterInfo().printheadWidth) || 0;
    const size = phoneLabelSize(meta ? meta.dpi : LABEL_DEFAULT_DPI, head, direction, clientPaper(client));
    return [direction, size.width, size.height].join(':');
}

function renderLabel(lib: typeof import('@mmote/niimbluelib'), client: NiimbotAbstractClient, text: PhoneLabelText): { key: string; image: EncodedImage } {
    const key = layoutKey(client);
    const [direction, width, height] = key.split(':');
    const canvas = drawPhoneLabel(text, Number(width), Number(height));
    return { key, image: lib.ImageEncoder.encodeCanvas(canvas, lib.PageColorType.SingleColor, direction as 'left' | 'top') };
}

function preparedImage(lib: typeof import('@mmote/niimbluelib'), job: LabelJob): EncodedImage {
    if (job.prepared && job.prepared.key === layoutKey(job.client)) return job.prepared.image;
    job.prepared = renderLabel(lib, job.client, job.text);
    return job.prepared.image;
}

function prepareAhead(job: LabelJob) {
    setTimeout(() => {
        if (job.prepared || printerRuntime.jobs.indexOf(job) < 0 || !libLoad) return;
        libLoad.then((lib) => {
            if (job.prepared || printerRuntime.jobs.indexOf(job) < 0) return;
            try { job.prepared = renderLabel(lib, job.client, job.text); } catch (e) { quietFailure('label-printer', e); }
        }, quietly('label-printer'));
    }, 0);
}

async function waitPageFed(lib: typeof import('@mmote/niimbluelib'), client: NiimbotAbstractClient, taskType: string, page: number): Promise<boolean> {
    const proven = LABEL_PAGE_PROOF_TASKS.includes(taskType);
    if (!LABEL_FEED_STATUS_TASKS.includes(taskType)) return proven;
    const deadline = nowMs() + LABEL_FEED_WAIT_MAX_MS;
    for (let i = 0; i < LABEL_FEED_POLLS_MAX; i++) {
        let status: { page: number; pagePrintProgress: number; pageFeedProgress: number };
        try {
            status = await client.protocol.getPrintStatus();
        } catch (e) {
            if (e instanceof lib.PrintError) throw e;
            return proven;
        }
        if (status.page >= page && status.pagePrintProgress >= 100 && status.pageFeedProgress >= 100) return true;
        if (nowMs() >= deadline) return proven;
        await lib.Utils.sleep(LABEL_STATUS_POLL_MS);
    }
    return proven;
}

interface PrintProgress {
    sent: boolean;
    passed: number;
    done: number;
}

async function printBatch(client: NiimbotAbstractClient, jobs: LabelJob[], progress: PrintProgress): Promise<boolean> {
    const lib = await niimbotLib();
    if (jobs[0]?.session !== printerRuntime.session) return false;
    if (printerRuntime.client !== client || !client.isConnected()) throw new Error('ម៉ាស៊ីនព្រីនបានផ្តាច់');
    const images = jobs.map((job) => preparedImage(lib, job));
    const meta = client.getModelMetadata();
    const taskType = client.getPrintTaskType() ?? 'B1';
    const task = client.protocol.newPrintTask(taskType, {
        totalPages: images.length,
        density: meta ? meta.densityDefault : 3,
        labelType: lib.LabelType.WithGaps,
        statusPollIntervalMs: LABEL_STATUS_POLL_MS
    });
    progress.sent = true;
    try {
        await task.printInit();
        for (const [i, image] of images.entries()) {
            await task.printPage(image, 1);
            if (i < images.length - 1) {
                await task.waitForPageFinished();
                const proven = await waitPageFed(lib, client, taskType, i + 1);
                progress.passed = i + 1;
                if (proven) progress.done = i + 1;
            }
        }
        await task.waitForFinished();
        await waitPageFed(lib, client, taskType, images.length);
    } finally {
        await task.printEnd().catch(() => false);
    }
    return true;
}

function secondsText(ms: number): string {
    return (Math.max(0, ms) / 1000).toFixed(1) + ' វិនាទី';
}

function nowMs(): number {
    return performance.now();
}

function takeBatch(): LabelJob[] {
    const batch: LabelJob[] = [];
    while (printerRuntime.jobs.length && batch.length < LABEL_BATCH_MAX) {
        const [job] = printerRuntime.jobs, [lead] = batch;
        if (!job || lead && (job.client !== lead.client || job.session !== lead.session)) break;
        printerRuntime.jobs.shift();
        if (job.session !== printerRuntime.session) continue;
        batch.push(job);
    }
    return batch;
}

interface MissingLabels {
    session: number;
    labels: Map<string, { phone: string; unsure: boolean }>;
    fault: string;
}

function printedLabelsText(jobs: LabelJob[]): string {
    const last = jobs[jobs.length - 1]?.text.phone ?? '';
    return '✅ ព្រីនរួច ' + (jobs.length > 1 ? jobs.length + ' ស្លាក (ចុងក្រោយ ' + last + ')' : last);
}

function labelKey(job: LabelJob): string {
    return job.text.code + '|' + job.text.phone;
}

function missingLabelsText(missing: MissingLabels): string {
    const labels = [...missing.labels.values()];
    const first = labels[0]?.phone ?? '';
    const unsure = labels.filter((label) => label.unsure).length;
    return '⚠️ ព្រីនមិនចេញ ' + (labels.length > 1 ? labels.length + ' ស្លាក (ចាប់ពី ' + first + ')' : first)
        + (unsure ? ' · ក្នុងនោះ ' + unsure + ' ប្រហែលចេញហើយ ៖ សូមមើលស្លាកមុនស្កេនម្តងទៀត' : '') + ' — ' + missing.fault;
}

async function runQueue(): Promise<void> {
    if (printerRuntime.running) return;
    printerRuntime.running = true;
    let missing: MissingLabels = { session: printerRuntime.session, labels: new Map(), fault: '' };
    try {
        while (printerRuntime.jobs.length) {
            const batch = takeBatch(), [lead] = batch;
            if (!lead) continue;
            const { client, session } = lead;
            if (missing.session !== session) missing = { session, labels: new Map(), fault: '' };
            const link = niimbotFastLink(client);
            const packed = !!link && link.rowPacking();
            const started = nowMs();
            let heartbeat = false;
            const progress: PrintProgress = { sent: false, passed: 0, done: 0 };
            try {
                if (printerRuntime.client !== client || !client.isConnected()) throw new Error('ម៉ាស៊ីនព្រីនបានផ្តាច់');
                if (link) link.linkBusy();
                heartbeat = client.isHeartbeatStarted();
                if (heartbeat) client.stopHeartbeat();
                const printed = await printBatch(client, batch, progress);
                if (printed && printerRuntime.session === session) {
                    const took = secondsText(nowMs() - started);
                    for (const job of batch) missing.labels.delete(labelKey(job));
                    setPrinter({ note: printedLabelsText(batch) + ' · ' + took + (missing.labels.size ? ' · ' + missingLabelsText(missing) : '') });
                }
            } catch (e) {
                const left = batch.slice(progress.done);
                if (printerRuntime.session === session) for (const job of left) if (job.autoKey) printerRuntime.printed.delete(job.autoKey);
                const physical = PRINTER_PHYSICAL_FAULTS.includes(Number(failureOf(e).reasonId));
                const slow = packed && progress.sent && !physical && printerRuntime.client === client && client.isConnected();
                if (slow && link) {
                    printerRuntime.packFailed = client;
                    applyFastSend(client);
                }
                if (printerRuntime.session === session) {
                    batch.forEach((job, i) => {
                        missing.labels.delete(labelKey(job));
                        if (i >= progress.done) missing.labels.set(labelKey(job), { phone: job.text.phone, unsure: i < progress.passed });
                    });
                    missing.fault = printFaultText(e) + (slow ? ' · ⚡ បិទសម្រាប់ការភ្ជាប់នេះ ➜ ផ្ញើម្តងមួយជួរ' : '');
                    setPrinter({ note: (progress.done ? '✅ ព្រីនរួច ' + progress.done + ' ស្លាក · ' : '') + missingLabelsText(missing) });
                }
            } finally {
                if (link) link.linkBusy();
                if (heartbeat && printerRuntime.client === client && client.isConnected()) client.startHeartbeat();
            }
        }
    } finally {
        printerRuntime.running = false;
        if (labelPrinterState.status !== 'connecting') setPrinter({ status: printerRuntime.client && printerRuntime.client.isConnected() ? 'ready' : 'off' });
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
    const job: LabelJob = { text, autoKey, session: printerRuntime.session, client, prepared: null };
    printerRuntime.jobs.push(job);
    setPrinter({ status: 'printing', note: '🖨️ កំពុងព្រីន ' + text.phone });
    if (printerRuntime.running) prepareAhead(job);
    else void runQueue();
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
