import { createStore } from '../core/store';
import { firebaseState } from '../core/state';
import { captureClockOperation, getServerNow } from '../core/clock';
import { elapsedSince } from '../core/elapsed';
import { sessionUserActionAllowed } from '../core/session-verification';
import { shopScope, sameShop } from '../core/shop-scope';
import { STORAGE_FULL_TEXT, appLocalStore, safeStoreGet, safeStoreSet } from '../core/storage';
import { SCAN_QUEUE_KEY } from '../core/storage-keys';
import { latinDigits, normalizeStoredPhone } from '../core/text';
import { getZoneDateKey } from '../core/timezone';
import { generateUniqueId } from '../domain/barcode';
import { claimBarcodeInRegistry, isBarcodeAlreadyUsed, releaseLateBarcodeClaim } from '../domain/registry';
import { attemptAutoLookup } from './auto-lookup';
import { originText, saveBarcodeOrigins } from './barcode-origin';
import { noteKnownOrigins } from './origin-probe';
import { currentScanSource, sheetLookupConnected, ZTO_NOT_ANSWERED_TEXT, type DataSource } from './data-source';
import { isPinFlowPending } from './config';
import { requestPinBeforeConfig } from './pin';
import { SCAN_COMMIT_NOT_STARTED, addOrUpdateEntry, triggerScanAction } from './scan-action';
import { playBeep } from '../services/history-write';
import { armLateWrite, withTimeout } from '../services/network';
import { finishPendingScan, notePendingScan, pendingScanIsCurrent, preparePendingScan, releasePendingScan, releasePendingScanAfter, retainedPendingScans, sameScanIsLive, scanEvidenceRefusalText, warnPendingScans, type PendingScanHandle } from '../services/scan-pending';
import { cancelScanOperation, commitScanBatchOnServer, scanCommitItem } from '../services/scan-operation';
import { writeLocked } from '../services/write-lock';
import { refreshCurrentHistoryView } from '../ui/history-refresh';
import { askInApp } from '../ui/ask';
import { closeModal, openModalHelper } from '../ui/modal';
import { showToast } from '../ui/toast';
import { getLookupApiConfig } from '../services/lookup-mode';
import type { BackendDatabase, BackendScanCommitItem, BackendScanCommitResult } from '../services/backend-types';
import { SCAN_MONEY_MAX } from '../domain/parcel-number';
import { quietFailure, quietly } from '../core/quiet';
import { failureOf, must } from '../core/check';

type SavedQueue = { shop: string; uid: string; codes: unknown[] };
type EvidenceRefusal = { code?: unknown; reason?: unknown };

export const SCAN_QUEUE_MAX = 300;

export const SCAN_QUEUE_IMPORT_MAX = 200;

export const SCAN_QUEUE_LOOKUP_CONCURRENCY = 2;

export const SCAN_QUEUE_IMPORT_CONCURRENCY = 4;

export const SCAN_QUEUE_COMMIT_CHUNK = 8;

export const SCAN_QUEUE_ROW_TIMEOUT_MS = 15000;

export const SCAN_QUEUE_RETRY_STEPS_MS = [7000, 20000, 45000];

export const SCAN_QUEUE_OFFLINE_RECHECK_MS = 3000;
export const SCAN_QUEUE_BUSY_RETRY_MS = 1000;

export const SCAN_QUEUE_MODE = 'queue-import';
const SCAN_QUEUE_UNSAVED_NOTE = '⚠️ បញ្ចូលមិនបាន — សូមចុច «បញ្ចូល» ម្ដងទៀត';

export const SCAN_QUEUE_OWNERS_MAX = 8;

export type ScanQueueRowState = 'wait' | 'looking' | 'found' | 'missing' | 'retry' | 'failed' | 'locked' | 'saving';

export interface ScanQueueRow {
    code: string;
    state: ScanQueueRowState;
    phone: string;
    cod: number;
    dod: number;
    from: string;
    note: string;
}

interface QueueEntry extends ScanQueueRow {
    key: string;
    operation?: string;
    freed?: boolean;
    src?: DataSource;
    tries: number;
    retryMark: number;
    retryGap: number;
}

interface QueueOwner {
    db: unknown;
    auth: number;
    shop: string;
    uid: string;
}

export const scanQueueState = createStore('scanQueue', {
    rows: [] as ScanQueueRow[],
    importing: false,
    progress: '',
    locked: false
});

let entries: QueueEntry[] = [];
let savedKeys = new Set<string>();
let owner: QueueOwner | null = null;
let lookupsRunning = 0;
let pumpTimer: ReturnType<typeof setTimeout> | null = null;
let importRun: object | null = null;
let pinAsked = false;
let queueUnsaved = false;
const filledRows = new Map<string, QueueEntry>();

function liveOwner(): QueueOwner {
    return { db: firebaseState.db, auth: firebaseState.authGeneration, shop: shopScope(), uid: String(firebaseState.auth?.currentUser?.uid || '') };
}

function ownerIsLive(o: QueueOwner | null) {
    if (!o) return false;
    const now = liveOwner();
    return o.db === now.db && o.auth === now.auth && o.shop === now.shop && o.uid === now.uid;
}

export function scanQueueActive() {
    const cfg = getLookupApiConfig();
    return !!(cfg && cfg.enabled && cfg.url);
}

function rowView(queuedRow: QueueEntry): ScanQueueRow {
    return { code: queuedRow.code, state: queuedRow.state, phone: queuedRow.phone, cod: queuedRow.cod, dod: queuedRow.dod, from: queuedRow.from, note: queuedRow.note };
}

function savedQueues(): SavedQueue[] {
    try {
        const raw = JSON.parse(safeStoreGet(appLocalStore, SCAN_QUEUE_KEY) || 'null');
        if (!raw || raw.v !== 2 || !Array.isArray(raw.queues)) return [];
        return (raw.queues as (SavedQueue | null)[]).filter((q): q is SavedQueue => (q && typeof q.shop === 'string' && typeof q.uid === 'string' && Array.isArray(q.codes)) as boolean).slice(0, SCAN_QUEUE_OWNERS_MAX);
    } catch (e) {
        return [];
    }
}

function persistScanQueue() {
    const o = owner;
    if (!o || !o.shop) return;
    const mine = new Set(entries.map((e) => e.key));
    const others = savedQueues().filter((q) => !(q.uid === o.uid && sameShop(q.shop, o.shop)))
        .map((q) => (q.uid || !sameShop(q.shop, o.shop) ? q : { ...q, codes: q.codes.filter((code) => !mine.has(String(code).toUpperCase())) }))
        .filter((q) => q.codes.length);
    const otherTabs = storedCodes(o).filter((code) => !mine.has(code.toUpperCase()) && !savedKeys.has(code.toUpperCase()));
    const codes = [...entries.map((e) => e.code), ...otherTabs];
    const queues = codes.length ? [{ shop: o.shop, uid: o.uid, codes }, ...others] : others;
    const kept = safeStoreSet(appLocalStore, SCAN_QUEUE_KEY, JSON.stringify({ v: 2, queues: queues.slice(0, SCAN_QUEUE_OWNERS_MAX) }));
    if (kept) savedKeys = mine;
    else if (!queueUnsaved) showToast('⚠️ ជួរស្កេនមិនបានរក្សាទុកទេ ៖ កុំបិទ App មុនបញ្ចូលរួច — ' + STORAGE_FULL_TEXT);
    queueUnsaved = !kept;
}

function publishScanQueue(save = true) {
    scanQueueState.rows = entries.map(rowView);
    scanQueueState.locked = entries.some((e) => e.state === 'locked');
    if (save) persistScanQueue();
}

function newEntry(code: string): QueueEntry {
    return { code, key: code.toUpperCase(), state: 'wait', phone: '', cod: 0, dod: 0, from: '', note: '', tries: 0, retryMark: 0, retryGap: 0 };
}

function storedCodes(o: QueueOwner): string[] {
    if (!o.shop) return [];
    const saved = savedQueues().find((q) => q.uid === o.uid && sameShop(q.shop, o.shop));
    if (!saved) return [];
    const seen = new Set<string>();
    const codes: string[] = [];
    for (const value of saved.codes) {
        const code = typeof value === 'string' ? latinDigits(value).trim() : '';
        if (!code || code.length > 64 || seen.has(code.toUpperCase())) continue;
        seen.add(code.toUpperCase());
        codes.push(code);
    }
    return codes;
}

function stopPumpTimer() {
    if (pumpTimer !== null) clearTimeout(pumpTimer);
    pumpTimer = null;
}

function adoptOwner() {
    if (ownerIsLive(owner)) return;
    const next = liveOwner();
    lookupsRunning = 0;
    const sameStore = !!owner && owner.shop === next.shop && owner.uid === next.uid && !!next.shop && !!next.uid;
    if (!sameStore) {
        stopPumpTimer();
        filledRows.clear();
        importRun = null;
        scanQueueState.importing = false;
        scanQueueState.progress = '';
        pinAsked = false;
        const kept = !owner || !owner.shop || !owner.uid ? entries.map((e) => e.code) : [];
        owner = next;
        savedKeys = new Set();
        const codes = storedCodes(next).slice(0, SCAN_QUEUE_MAX);
        const unowned = next.uid ? storedCodes({ ...next, uid: '' }) : [];
        [...unowned, ...kept].forEach((code) => { if (codes.length < SCAN_QUEUE_MAX && !codes.some((c) => c.toUpperCase() === code.toUpperCase())) codes.push(code); });
        entries = codes.map(newEntry);
    } else {
        owner = next;
        entries.forEach((e) => {
            if (e.state === 'saving' && filledRows.has(e.key)) filledRowUnsaved(e);
            else if (e.state === 'looking' || e.state === 'saving') e.state = 'wait';
        });
    }
    publishScanQueue();
}

export function restoreScanQueue() {
    if (!firebaseState.auth?.currentUser && !storedCodes(liveOwner()).length) return;
    adoptOwner();
    dropUsedEntries();
    pumpScanQueueLookups();
}

export function resetScanQueue() {
    stopPumpTimer();
    filledRows.clear();
    entries = [];
    savedKeys = new Set();
    owner = null;
    importRun = null;
    lookupsRunning = 0;
    pinAsked = false;
    queueUnsaved = false;
    scanQueueState.rows = [];
    scanQueueState.importing = false;
    scanQueueState.progress = '';
    scanQueueState.locked = false;
}

function dropUsedEntries() {
    const before = entries.length;
    entries = entries.filter((e) => e.state === 'saving' || !isBarcodeAlreadyUsed(e.code));
    if (entries.length !== before) publishScanQueue();
    return before - entries.length;
}

function findEntry(code: unknown): QueueEntry | null {
    const key = String(code || '').trim().toUpperCase();
    return entries.find((e) => e.key === key) || null;
}

function admitCode(raw: unknown): { code: string; text: string } | null {
    const code = latinDigits(String(raw || '')).trim();
    if (!code) return null;
    if (isBarcodeAlreadyUsed(code)) return { code: '', text: `⚠️ លេខ Barcode នេះ (${code}) មានក្នុងប្រព័ន្ធរួចហើយ!` };
    if (findEntry(code)) return { code: '', text: `ℹ️ Barcode (${code}) នៅក្នុងជួររួចហើយ។` };
    if (entries.length >= SCAN_QUEUE_MAX) return { code: '', text: `⚠️ ជួរពេញ (${SCAN_QUEUE_MAX}) — សូមចុច «📥 បញ្ចូល» ជាមុនសិន។ Barcode (${code}) មិនបានចូលជួរ។` };
    return { code, text: '' };
}

export function enqueueScannedBarcode(raw: unknown): boolean {
    if (!sessionUserActionAllowed('scan')) return false;
    adoptOwner();
    const admitted = admitCode(raw);
    if (!admitted) return false;
    if (!admitted.code) {
        showToast(admitted.text);
        if (navigator.vibrate) navigator.vibrate([100, 60, 100]);
        return false;
    }
    playBeep();
    if (navigator.vibrate) navigator.vibrate(150);
    filledRows.delete(admitted.code.toUpperCase());
    entries.push(newEntry(admitted.code));
    publishScanQueue();
    pumpScanQueueLookups();
    return true;
}

export function enqueueScannedBarcodes(codes: string[]) {
    if (!sessionUserActionAllowed('scan')) return { added: 0, used: 0, queued: 0, full: 0 };
    adoptOwner();
    let added = 0;
    let used = 0;
    let queued = 0;
    let full = 0;
    for (const raw of codes) {
        const code = latinDigits(String(raw || '')).trim();
        if (!code) continue;
        if (isBarcodeAlreadyUsed(code)) { used++; continue; }
        if (findEntry(code)) { queued++; continue; }
        if (entries.length >= SCAN_QUEUE_MAX) { full++; continue; }
        filledRows.delete(code.toUpperCase());
        entries.push(newEntry(code));
        added++;
    }
    if (added) {
        playBeep();
        publishScanQueue();
        pumpScanQueueLookups();
    }
    return { added, used, queued, full };
}

function moneyOf(value: unknown) {
    const text = typeof value === 'string' ? value.trim() : value;
    if (text === null || text === undefined || text === '') return 0;
    const plain = typeof text === 'string' ? /^(?:\$\s*)?([0-9]+(?:\.[0-9]+)?)(?:\s*(?:\$|USD))?$/i.exec(text) : null;
    if (typeof text === 'string' ? !plain : typeof text !== 'number') return NaN;
    const n = Math.round(Number(plain ? plain[1] : text) * 100) / 100;
    return Number.isFinite(n) && n >= 0 ? n + 0 : NaN;
}

function moneyIssueText(label: string, value: unknown) {
    return `⚠️ ${label} «${String(value).trim().slice(0, 24)}» មិនត្រឹមត្រូវ (អវិជ្ជមាន ឬមិនមែនជាលេខ) — សូមពិនិត្យ ហើយបំពេញដោយដៃ`;
}

function scheduleScanQueueRetry(queuedRow: QueueEntry, note: string, busy = false) {
    if (!busy) queuedRow.tries++;
    queuedRow.note = note;
    if (!busy && queuedRow.tries > SCAN_QUEUE_RETRY_STEPS_MS.length) {
        queuedRow.state = 'failed';
        return;
    }
    queuedRow.state = 'retry';
    queuedRow.retryMark = Date.now();
    queuedRow.retryGap = busy ? SCAN_QUEUE_BUSY_RETRY_MS : SCAN_QUEUE_RETRY_STEPS_MS[queuedRow.tries - 1];
}

function askPinOnce() {
    if (pinAsked || isPinFlowPending()) return;
    pinAsked = true;
    requestPinBeforeConfig(resumeScanQueueAfterUnlock, 'scanQueueUnlock');
}

function resumeScanQueueAfterUnlock() {
    pinAsked = false;
    entries.forEach((e) => { if (e.state === 'locked') { e.state = 'wait'; e.note = ''; } });
    publishScanQueue(false);
    pumpScanQueueLookups();
}

function filledRowUnsaved(queuedRow: QueueEntry) {
    return Object.assign(queuedRow, { state: queuedRow.phone ? 'found' : 'missing', note: SCAN_QUEUE_UNSAVED_NOTE });
}

function scansClosedElsewhere(codes: string[]) {
    let retained: ReturnType<typeof retainedPendingScans>;
    try { retained = codes.length ? retainedPendingScans() : []; } catch (e) { quietFailure('scan-queue', e); return new Set<string>(); }
    if (retained.some((record) => record.corrupt)) return new Set<string>();
    const waiting = new Set(retained.filter((record) => record.mode === SCAN_QUEUE_MODE).map((record) => record.barcode));
    return new Set(codes.filter((code) => !waiting.has(code) && !sameScanIsLive({ barcode: code, mode: SCAN_QUEUE_MODE }) && !isBarcodeAlreadyUsed(code)));
}

export function returnCancelledScan(record: { id: string; barcode?: string; mode?: string }) {
    const code = record.barcode;
    if (!code || record.mode !== SCAN_QUEUE_MODE || isBarcodeAlreadyUsed(code)) return;
    adoptOwner();
    const queuedRow = findEntry(code);
    const filled = filledRows.get(code.toUpperCase());
    if (!queuedRow) {
        if (sameScanIsLive(record)) return;
        entries.push(filled ? filledRowUnsaved(filled) : newEntry(code));
    } else if (queuedRow.state === 'saving' && queuedRow.operation === record.id) queuedRow.state = 'found';
    else { queuedRow.freed = true; return; }
    publishScanQueue();
    pumpScanQueueLookups();
}

export function settleLateScanAnswer(handles: PendingScanHandle[], answer: BackendScanCommitResult | null, unsavedNext = 'បានត្រឡប់មកជួរ «📥» វិញ ៖ សូមចុច «បញ្ចូល» ម្ដងទៀត') {
    let returned = 0;
    let taken = 0;
    handles.forEach((handle, i) => {
        const status = answer ? answer.results[i].status : 'failed';
        if (status !== 'taken' && status !== 'bad_request' && !SCAN_COMMIT_NOT_STARTED.has(status)) return;
        if (!finishPendingScan(handle, 'compensated-and-release-confirmed')) return;
        if (status === 'taken') { taken++; return; }
        returned++;
        returnCancelledScan(handle.record);
    });
    if (returned) showToast(`⚠️ មិនបានរក្សាទុក ${returned} កញ្ចប់ — ${unsavedNext}`);
    if (taken) showToast(`ℹ️ ស្ទួន ${taken} កញ្ចប់ — មានក្នុងប្រព័ន្ធរួចហើយ`);
}

export function unlockScanQueueLookups() {
    pinAsked = false;
    if (isPinFlowPending()) return;
    pinAsked = true;
    requestPinBeforeConfig(resumeScanQueueAfterUnlock, 'scanQueueUnlock');
}

function runScanQueueLookup(queuedRow: QueueEntry) {
    const runOwner = owner;
    const source = currentScanSource();
    queuedRow.state = 'looking';
    queuedRow.note = '🔎';
    Object.assign(queuedRow, { src: undefined });
    lookupsRunning++;
    let outcome: 'fill' | 'miss' | 'busy' | 'locked' | '' = '';
    let moneyIssue = '';
    const live = () => owner === runOwner && ownerIsLive(runOwner) && entries.indexOf(queuedRow) !== -1 && queuedRow.state === 'looking';
    const sink = {
        status(kind: string, text: string) { if (live()) queuedRow.note = text; },
        miss(text: string) {
            if (!live()) return;
            outcome = 'miss';
            queuedRow.note = text;
            if (!/^(⚙️|🏢)/u.test(String(text || ''))) Object.assign(queuedRow, { src: source });
        },
        fill(phoneVal: unknown, codVal: unknown, dodVal: unknown, from: string) {
            if (!live()) return;
            outcome = 'fill';
            queuedRow.phone = normalizeStoredPhone(phoneVal === null || phoneVal === undefined ? '' : String(phoneVal));
            const cod = moneyOf(codVal);
            const dod = moneyOf(dodVal);
            moneyIssue = Number.isNaN(cod) ? moneyIssueText('COD', codVal) : Number.isNaN(dod) ? moneyIssueText('DOD', dodVal) : '';
            queuedRow.cod = Number.isNaN(cod) ? 0 : cod;
            queuedRow.dod = Number.isNaN(dod) ? 0 : dod;
            Object.assign(queuedRow, { from: originText(from), src: source });
        },
        busy() { if (live()) outcome = 'busy'; },
        locked() { if (live()) outcome = 'locked'; }
    };
    Promise.resolve().then(() => attemptAutoLookup(queuedRow.code, sink)).catch(quietly('scan-queue')).then(() => {
        if (owner === runOwner) lookupsRunning = Math.max(0, lookupsRunning - 1);
        if (!live()) { if (owner === runOwner) pumpScanQueueLookups(); return; }
        if (outcome === 'fill') {
            if (moneyIssue) {
                queuedRow.state = 'missing';
                queuedRow.note = moneyIssue;
            } else if (!queuedRow.phone) {
                queuedRow.state = 'missing';
                queuedRow.note = '⚠️ រកឃើញ តែគ្មានលេខទូរស័ព្ទ — សូមបំពេញ';
            } else if (queuedRow.cod > SCAN_MONEY_MAX || queuedRow.dod > SCAN_MONEY_MAX) {
                queuedRow.state = 'missing';
                queuedRow.note = `⚠️ COD/DOD ធំខុសធម្មតា (លើស $${SCAN_MONEY_MAX}) — សូមពិនិត្យ ហើយបំពេញដោយដៃ`;
            } else {
                queuedRow.state = 'found';
                queuedRow.note = '';
            }
        } else if (outcome === 'miss') {
            queuedRow.state = 'missing';
        } else if (outcome === 'busy') {
            scheduleScanQueueRetry(queuedRow, queuedRow.note, true);
        } else if (outcome === 'locked') {
            queuedRow.state = 'locked';
            queuedRow.note = '🔒 សូមវាយ PIN ដើម្បីដោះសោ Lookup';
            askPinOnce();
        } else {
            scheduleScanQueueRetry(queuedRow, queuedRow.note && queuedRow.note !== '🔎' ? queuedRow.note : '⚠️ Lookup មិនឆ្លើយ — App នឹងសាកម្ដងទៀត');
        }
        publishScanQueue(false);
        pumpScanQueueLookups();
    });
}

export function pumpScanQueueLookups() {
    stopPumpTimer();
    if (!ownerIsLive(owner) || !owner?.uid || !scanQueueActive()) return;
    if (navigator.onLine === false) {
        if (entries.some((e) => e.state === 'wait' || e.state === 'retry')) pumpTimer = setTimeout(pumpScanQueueLookups, SCAN_QUEUE_OFFLINE_RECHECK_MS);
        return;
    }
    let nextGap = Infinity;
    let started = false;
    for (const queuedRow of entries) {
        if (lookupsRunning >= SCAN_QUEUE_LOOKUP_CONCURRENCY) break;
        if (queuedRow.state === 'wait') { runScanQueueLookup(queuedRow); started = true; continue; }
        if (queuedRow.state !== 'retry') continue;
        const left = queuedRow.retryGap - elapsedSince(queuedRow.retryMark);
        if (left <= 0) { runScanQueueLookup(queuedRow); started = true; }
        else nextGap = Math.min(nextGap, left);
    }
    if (started) publishScanQueue(false);
    if (lookupsRunning < SCAN_QUEUE_LOOKUP_CONCURRENCY && entries.some((e) => e.state === 'wait')) nextGap = Math.min(nextGap, 400);
    if (nextGap < Infinity) pumpTimer = setTimeout(pumpScanQueueLookups, Math.max(200, nextGap));
}

export function retryScanQueueLookups(code?: string) {
    adoptOwner();
    const target = code === undefined ? null : findEntry(code);
    let count = 0;
    entries.forEach((e) => {
        if (target && e !== target) return;
        if (e.state !== 'missing' && e.state !== 'failed' && e.state !== 'retry' && e.state !== 'locked') return;
        e.state = 'wait';
        e.note = '';
        e.tries = 0;
        count++;
    });
    if (!count) return;
    if (!scanQueueActive()) {
        showToast('⚠️ Lookup បិទ — សូមបើក «API ស្វែងរកអតិថិជន» ជាមុនសិន');
    }
    publishScanQueue(false);
    pumpScanQueueLookups();
}

export function removeScanQueueRow(code: string) {
    const queuedRow = findEntry(code);
    if (!queuedRow || queuedRow.state === 'saving') return;
    entries = entries.filter((e) => e !== queuedRow);
    publishScanQueue();
    pumpScanQueueLookups();
}

export async function clearScanQueue() {
    if (importRun) { showToast('⏳ កំពុងបញ្ចូល — សូមរង់ចាំឱ្យចប់សិន'); return; }
    if (!entries.length) return;
    const queuedCodes = () => entries.map((e) => e.code).join('\n');
    const asked = queuedCodes();
    if (!await askInApp('លុប Barcode ទាំង ' + entries.length + ' ចេញពីជួរ? (មិនទាន់ចូលប្រវត្តិទេ ➜ មិនប៉ះទិន្នន័យ ឬប្រាក់)',
        '🗑️ លុបជួរ', () => !importRun && queuedCodes() === asked)) return;
    stopPumpTimer();
    entries = [];
    publishScanQueue();
}

export function openScanQueueModal() {
    adoptOwner();
    dropUsedEntries();
    openModalHelper('scanQueueModal');
}

export function fillScanQueueRow(code: string) {
    const queuedRow = findEntry(code);
    if (!queuedRow || queuedRow.state === 'saving' || queuedRow.state === 'looking') return;
    if (isBarcodeAlreadyUsed(queuedRow.code)) {
        entries = entries.filter((e) => e !== queuedRow);
        publishScanQueue();
        showToast(`⚠️ លេខ Barcode នេះ (${queuedRow.code}) មានក្នុងប្រព័ន្ធរួចហើយ!`);
        return;
    }
    const source = currentScanSource();
    if (source === 'zto' && queuedRow.src !== 'zto') {
        showToast(ZTO_NOT_ANSWERED_TEXT);
        return;
    }
    if (writeLocked()) return;
    closeModal('scanQueueModal');
    const runOwner = owner;
    const origin = queuedRow.from;
    triggerScanAction(queuedRow.code, (outcome, typed) => {
        if (owner !== runOwner || !ownerIsLive(runOwner)) return;
        if (outcome === 'saved' && origin) saveBarcodeOrigins([{ code: queuedRow.code, from: origin }]).catch(() => 0);
        else if (outcome === 'pending') noteKnownOrigins([{ code: queuedRow.code, from: origin }]);
        if (entries.indexOf(queuedRow) === -1) return;
        if (outcome === 'saving') filledRows.set(queuedRow.key, Object.assign(queuedRow, typed, { state: 'saving', note: '', src: source, operation: '' }));
        else filledRowUnsaved(queuedRow);
        const awaited = outcome === 'pending' && !scansClosedElsewhere([queuedRow.code]).size;
        if (outcome === 'saved' || awaited || isBarcodeAlreadyUsed(queuedRow.code)) entries = entries.filter((e) => e !== queuedRow);
        publishScanQueue();
    }, { phone: queuedRow.phone, cod: queuedRow.cod, dod: queuedRow.dod, src: queuedRow.src });
}

function rowsToImport() {
    return entries.filter((e) => e.state === 'found').slice(0, SCAN_QUEUE_IMPORT_MAX);
}

export async function importScanQueue() {
    if (!sessionUserActionAllowed('scan')) return;
    if (importRun) { showToast('⏳ កំពុងបញ្ចូលរួចហើយ...'); return; }
    if (writeLocked()) return;
    adoptOwner();
    let existing = dropUsedEntries();
    const source = currentScanSource();
    const stale = entries.filter((e) => e.state === 'found' && e.src !== source);
    if (stale.length) {
        stale.forEach((e) => { e.state = 'wait'; e.note = ''; e.tries = 0; });
        publishScanQueue();
        pumpScanQueueLookups();
        showToast(scanQueueActive()
            ? `🔄 ការភ្ជាប់ Lookup បានប្តូរ — កំពុងរក ${stale.length} កញ្ចប់ម្តងទៀតពី ${source === 'zto' ? 'ZTO' : sheetLookupConnected() ? 'Sheet' : 'Lookup ថ្មី'} មុនបញ្ចូល`
            : `⚠️ ការភ្ជាប់ Lookup បានប្តូរ — ${stale.length} កញ្ចប់មិនទាន់បញ្ចូលទេ ៖ សូមបើក «API ស្វែងរកអតិថិជន» ដើម្បីរកម្តងទៀត`);
    }
    const queue = rowsToImport();
    if (!queue.length) {
        if (!stale.length) showToast(existing ? 'ℹ️ មានរួច ' + existing : 'ℹ️ គ្មានកញ្ចប់ដែលរកឃើញត្រូវបញ្ចូលទេ');
        return;
    }
    if (navigator.onLine === false) {
        showToast('⚠️ ក្រៅបណ្ដាញ — មិនអាចបញ្ចូលបានទេ');
        return;
    }
    if (!captureClockOperation().current()) {
        showToast('⏳ នាឡិកាមិនទាន់ផ្ទៀងផ្ទាត់បាន — សូមរង់ចាំបន្តិច ហើយចុច «បញ្ចូល» ម្ដងទៀត។');
        return;
    }
    const run = {};
    importRun = run;
    const runOwner = owner;
    const runDb = firebaseState.db;
    const runAuth = firebaseState.authGeneration;
    const runSdk = firebaseState.fb;
    const sessionLive = () => runDb === firebaseState.db && runAuth === firebaseState.authGeneration && runSdk === firebaseState.fb;
    const current = () => importRun === run && owner === runOwner && sessionLive();
    queue.forEach((e) => { e.state = 'saving'; e.note = ''; e.operation = ''; e.freed = false; });
    scanQueueState.importing = true;
    let finished = 0;
    const progress = () => { scanQueueState.progress = '⏳ កំពុងបញ្ចូល ' + finished + '/' + queue.length + '...'; };
    progress();
    publishScanQueue(false);
    let saved = 0;
    let taken = 0;
    let pending = 0;
    let failed = 0;
    let refusal = '';
    let stop = false;
    const done = new Set<QueueEntry>();
    const takenRows = new Set<QueueEntry>();
    const waitingRows = new Set<QueueEntry>();
    const origins: { code: string; from: string }[] = [];
    const settle = (queuedRow: QueueEntry, kind: 'saved' | 'existing' | 'taken' | 'pending' | 'failed') => {
        if (kind === 'failed' || kind === 'pending' && queuedRow.state === 'found') {
            failed++;
            queuedRow.state = 'found';
            queuedRow.note = SCAN_QUEUE_UNSAVED_NOTE;
            return;
        }
        queuedRow.state = 'saving';
        done.add(queuedRow);
        if (kind === 'saved') { saved++; if (queuedRow.from) origins.push({ code: queuedRow.code, from: queuedRow.from }); }
        else if (kind === 'existing') existing++;
        else if (kind === 'taken') { taken++; takenRows.add(queuedRow); }
        else {
            pending++;
            waitingRows.add(queuedRow);
            noteKnownOrigins([{ code: queuedRow.code, from: queuedRow.from }]);
        }
    };
    try {
        const serialized = !!runSdk && typeof runSdk === 'object' && runSdk.__supabase === true;
        let legacy = queue;
        if (serialized && typeof runSdk.commitScanOperations === 'function') {
            legacy = [];
            for (let at = 0; at < queue.length && !stop; at += SCAN_QUEUE_COMMIT_CHUNK) {
                if (!current()) return;
                if ((navigator.onLine as boolean) === false) { stop = true; break; }
                const chunk = queue.slice(at, at + SCAN_QUEUE_COMMIT_CHUNK);
                const items: { queuedRow: QueueEntry; handle: PendingScanHandle; item: BackendScanCommitItem }[] = [];
                let broke = false;
                const release = () => items.forEach(({ handle }) => releasePendingScan(handle));
                for (const queuedRow of chunk) {
                    if (!current()) break;
                    if (isBarcodeAlreadyUsed(queuedRow.code)) { settle(queuedRow, 'existing'); finished++; continue; }
                    let handle;
                    try {
                        handle = preparePendingScan(queuedRow.code, queuedRow.cod, queuedRow.dod, 0, SCAN_QUEUE_MODE, 2, undefined, undefined, captureClockOperation(), queuedRow.src);
                        queuedRow.operation = handle.record.id;
                        notePendingScan(handle, 'claim-pending');
                        items.push({ queuedRow, handle, item: await scanCommitItem(handle, queuedRow.phone, 'N/A', 0, generateUniqueId()) });
                    } catch (e) {
                        if (handle) { finishPendingScan(handle, 'not-started'); releasePendingScan(handle); }
                        if (!current()) break;
                        refusal = scanEvidenceRefusalText(e as EvidenceRefusal, true);
                        broke = true;
                        break;
                    }
                }
                if (!current()) { release(); return; }
                if (broke) {
                    items.forEach(({ handle }) => { finishPendingScan(handle, 'not-started'); releasePendingScan(handle); });
                    stop = true;
                    break;
                }
                if (!items.length) { progress(); continue; }
                const commit = commitScanBatchOnServer(runDb as BackendDatabase, items.map((x) => x.item), current);
                commit.catch(() => null).then(() => { if (!current()) release(); });
                let out = null;
                try {
                    out = await withTimeout(commit, 30000, 'Save timed out');
                } catch (e) {
                    if (!current()) return;
                    const late = commit.then((answer) => settleLateScanAnswer(items.map((x) => x.handle), answer));
                    items.forEach(({ queuedRow, handle }) => {
                        try { notePendingScan(handle, 'hold'); } catch (x) { quietFailure('scan-queue', x); }
                        releasePendingScanAfter(handle, late);
                        settle(queuedRow, 'pending');
                    });
                    finished += items.length;
                    stop = true;
                    break;
                }
                if (!current()) return;
                if (!out) {
                    items.forEach(({ handle }) => { finishPendingScan(handle, 'not-started'); releasePendingScan(handle); });
                    legacy = queue.slice(at).filter((e) => !done.has(e));
                    break;
                }
                const results = out.results;
                items.forEach(({ queuedRow, handle }, i) => {
                    const verdict = results[i];
                    if (verdict.status === 'applied' || verdict.status === 'replayed') {
                        finishPendingScan(handle, 'saved-and-ledger-confirmed');
                        settle(queuedRow, 'saved');
                    } else if (verdict.status === 'taken') {
                        finishPendingScan(handle, 'not-started');
                        settle(queuedRow, 'taken');
                    } else if (verdict.status === 'bad_request') {
                        finishPendingScan(handle, 'not-started');
                        settle(queuedRow, 'failed');
                    } else if (SCAN_COMMIT_NOT_STARTED.has(verdict.status) && finishPendingScan(handle, 'not-started')) {
                        settle(queuedRow, 'failed');
                    } else {
                        try { notePendingScan(handle, 'hold'); } catch (x) { quietFailure('scan-queue', x); }
                        settle(queuedRow, 'pending');
                    }
                    releasePendingScan(handle);
                    finished++;
                });
                progress();
            }
            if (!current()) return;
            warnPendingScans();
        }
        if (legacy.length && !stop) {
            const lanes = new Map<string, QueueEntry[]>();
            const today = getZoneDateKey(getServerNow(), 0);
            legacy.forEach((queuedRow) => {
                const key = queuedRow.phone + '|' + today;
                if (!lanes.has(key)) lanes.set(key, []);
                must(lanes.get(key), 'get').push(queuedRow);
            });
            const laneList = Array.from(lanes.values());
            let next = 0;
            const runRow = async (queuedRow: QueueEntry): Promise<'next' | 'stop' | 'lost'> => {
                if (!current()) return 'lost';
                if (isBarcodeAlreadyUsed(queuedRow.code)) { settle(queuedRow, 'existing'); return 'next'; }
                let handle;
                let lateWork = null;
                try {
                    handle = preparePendingScan(queuedRow.code, queuedRow.cod, queuedRow.dod, 0, SCAN_QUEUE_MODE, 2, undefined, undefined, captureClockOperation(), queuedRow.src);
                    queuedRow.operation = handle.record.id;
                    notePendingScan(handle, 'claim-pending');
                } catch (e) {
                    if (handle) finishPendingScan(handle, 'not-started');
                    releasePendingScan(handle);
                    if (!current()) return 'lost';
                    refusal = scanEvidenceRefusalText(e as EvidenceRefusal, true);
                    return 'stop';
                }
                try {
                    const claimPromise = claimBarcodeInRegistry(queuedRow.code, handle);
                    let claim = 'unknown';
                    try {
                        claim = await withTimeout(claimPromise, SCAN_QUEUE_ROW_TIMEOUT_MS, 'Barcode claim timed out');
                    } catch (e) {
                        if (current()) releaseLateBarcodeClaim(claimPromise, queuedRow.code, handle);
                        claim = e && failureOf(e).message === 'Barcode claim timed out' ? 'stalled' : 'unknown';
                        if (claim === 'stalled') lateWork = claimPromise;
                    }
                    if (!current()) return 'lost';
                    if (claim === 'taken') { settle(queuedRow, 'taken'); return 'next'; }
                    if (claim === 'stalled') { settle(queuedRow, 'failed'); return 'stop'; }
                    if (claim !== 'claimed') { settle(queuedRow, 'failed'); return 'next'; }
                    try { notePendingScan(handle, 'claimed'); }
                    catch (e) {
                        if (current() && pendingScanIsCurrent(handle)) cancelScanOperation(handle);
                        settle(queuedRow, 'failed');
                        return 'stop';
                    }
                    const rollback = () => { if (sessionLive()) cancelScanOperation(handle); };
                    const savePromise = addOrUpdateEntry(queuedRow.code, queuedRow.phone, queuedRow.cod, queuedRow.dod, 'N/A', handle.record.createdAt, 0, handle);
                    try {
                        const status = await withTimeout(savePromise, SCAN_QUEUE_ROW_TIMEOUT_MS, 'Save timed out');
                        if (!current()) return 'lost';
                        settle(queuedRow, status === true ? 'saved' : 'pending');
                    } catch (e) {
                        if (!current()) return 'lost';
                        if (e && failureOf(e).message === 'Save timed out') {
                            lateWork = savePromise;
                            settle(queuedRow, 'pending');
                            armLateWrite(savePromise, () => { if (sessionLive()) refreshCurrentHistoryView(); }, rollback, 'Scan queue import save');
                            return 'stop';
                        }
                        rollback();
                        settle(queuedRow, 'failed');
                    }
                    return 'next';
                } finally {
                    releasePendingScanAfter(handle, lateWork);
                    if (current()) warnPendingScans();
                }
            };
            const worker = async () => {
                while (!stop && next < laneList.length) {
                    const lane = laneList[next++];
                    for (const queuedRow of lane) {
                        if (stop) return;
                        if (navigator.onLine === false) { stop = true; return; }
                        const verdict = await runRow(queuedRow);
                        finished++;
                        if (current()) { progress(); publishScanQueue(false); }
                        if (verdict !== 'next') { stop = true; return; }
                    }
                }
            };
            const workers = [];
            const limit = serialized ? 1 : SCAN_QUEUE_IMPORT_CONCURRENCY;
            for (let w = 0; w < limit && w < laneList.length; w++) workers.push(worker());
            await Promise.all(workers);
        }
    } finally {
        const closedElsewhere = current() ? scansClosedElsewhere(Array.from(waitingRows, (e) => e.code)) : new Set<string>();
        done.forEach((e) => { if ((e.state === 'found' || waitingRows.has(e) && closedElsewhere.has(e.code)) && done.delete(e)) { pending--; settle(e, 'failed'); } });
        takenRows.forEach((e) => { if (e.freed && done.delete(e)) { taken--; settle(e, 'failed'); } });
        if (importRun === run) {
            importRun = null;
            scanQueueState.importing = false;
            scanQueueState.progress = '';
            if (owner === runOwner) {
                entries = entries.filter((e) => !done.has(e));
                queue.forEach((e) => { if (e.state === 'saving') e.state = 'found'; });
                publishScanQueue();
                pumpScanQueueLookups();
            }
        }
    }
    if (owner !== runOwner || !ownerIsLive(runOwner) || !sessionLive()) return;
    refreshCurrentHistoryView();
    const notTried = queue.filter((e) => !done.has(e) && e.state === 'found' && !e.note).length;
    const mark = saved ? '✅' : failed || notTried ? '⚠️' : pending ? '⏳' : 'ℹ️';
    const parts = [mark + ' បញ្ចូល ' + saved + ' កញ្ចប់'];
    if (existing) parts.push('ℹ️ មានរួច ' + existing);
    if (taken) parts.push('♻️ ស្ទួន ' + taken);
    if (pending) parts.push('⏳ កំពុងរក្សាទុក ' + pending);
    if (failed) parts.push('⚠️ បរាជ័យ ' + failed);
    if (notTried) parts.push('⏸️ មិនទាន់បញ្ចូល ' + notTried + (refusal ? '' : ' (បណ្ដាញមិនឆ្លើយ ➜ ឈប់)'));
    const missing = entries.filter((e) => e.state === 'missing' || e.state === 'failed').length;
    if (missing) parts.push('⚠️ រកមិនឃើញ ' + missing + ' (នៅក្នុងជួរ)');
    showToast(parts.join(' · ') + (refusal ? ' — ' + refusal : ''));
    if (origins.length) {
        try { await saveBarcodeOrigins(origins); } catch (e) { quietFailure('scan-queue', e); }
    }
}

export function scanQueueRowCounts(rows: readonly ScanQueueRow[]) {
    let found = 0;
    let missing = 0;
    let looking = 0;
    for (const row of rows) {
        if (row.state === 'found' || row.state === 'saving') found++;
        else if (row.state === 'missing' || row.state === 'failed' || row.state === 'locked') missing++;
        else looking++;
    }
    return { found, missing, looking };
}
