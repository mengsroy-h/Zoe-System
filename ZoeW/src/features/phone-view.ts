import { dataState, firebaseState } from '../core/state';
import { DB_LISTENER_KEY_HISTORY, VIEW_NOT_MEASURABLE_NOTICE, normalizeStoredPhone } from '../core/text';
import { getFormattedDate } from '../core/timezone';
import { viewState } from '../core/view-state';
import { hapticScan } from '../platform/haptics';
import { playBeep } from '../services/history-write';
import { attemptAutoLookup, type LookupSink } from './auto-lookup';
import { isPinFlowPending } from './config';
import { autoPrintPhoneLabel, resetLabelPrinterSession } from './label-printer';
import { requestPinBeforeConfig } from './pin';
import { scanQueueActive, scanQueueState } from './scan-queue';
import type { DeletedParcelRow, ParcelBarcode, ParcelRow } from '../domain/parcel';
import { dbListenerViewIsStale } from '../services/listener-health';
import { quietFailure, quietly } from '../core/quiet';
import { must } from '../core/check';
import { roundMoney } from '../core/money';

export const PHONE_VIEW_RECENT_MAX = 3;
export const PHONE_VIEW_TAIL_DIGITS = 4;
export const PHONE_VIEW_NOT_SAVED_TEXT = 'មិនទាន់បញ្ចូលប្រវត្តិ';

export type PhoneViewState = 'ok' | 'wait' | 'warn';
export type PhoneViewSource = 'history' | 'trash' | 'queue' | 'lookup' | '';

export interface PhoneViewEntry {
    seq: number;
    code: string;
    phone: string;
    locker: string;
    cod: number;
    dod: number;
    state: PhoneViewState;
    source: PhoneViewSource;
    note: string;
    date?: string;
}

interface PhoneViewHit {
    phone: string;
    locker: string;
    cod: number;
    dod: number;
    date: string;
}

let phoneViewSeq = 0;
let phoneViewPinPending: { seq: number; code: string; sessionIsCurrent: () => boolean } | null = null;

export function phoneViewParts(phone: string): { head: string; tail: string } {
    const text = String(phone || '');
    const tail = text.slice(-PHONE_VIEW_TAIL_DIGITS);
    if (text.length <= PHONE_VIEW_TAIL_DIGITS || !/^[0-9]+$/.test(tail)) return { head: text, tail: '' };
    return { head: text.slice(0, -PHONE_VIEW_TAIL_DIGITS), tail };
}

export function phoneViewMoneyText(entry: { cod: number; dod: number }): string {
    const parts = [];
    if (entry.cod > 0) parts.push('COD $' + entry.cod.toFixed(2));
    if (entry.dod > 0) parts.push('DOD $' + entry.dod.toFixed(2));
    return parts.join(' · ');
}

function phoneViewEntries(): PhoneViewEntry[] {
    return Array.isArray(viewState.phoneViewRecent) ? viewState.phoneViewRecent : [];
}

function putPhoneViewEntry(entry: PhoneViewEntry) {
    const entries = phoneViewEntries();
    viewState.phoneViewRecent = entries.some((e) => e.seq === entry.seq)
        ? entries.map((e) => e.seq === entry.seq ? entry : e)
        : [entry, ...entries.filter((e) => e.code.toUpperCase() !== entry.code.toUpperCase())].slice(0, PHONE_VIEW_RECENT_MAX);
}

function phoneViewMoney(value: unknown): number {
    const n = roundMoney(Number(value) || 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
}

function phoneOf(raw: unknown): string {
    const phone = normalizeStoredPhone(raw === null || raw === undefined ? '' : String(raw));
    return phone && phone !== 'គ្មានលេខ' ? phone : '';
}

function lockerOf(...values: unknown[]): string {
    for (const value of values) {
        const text = String(value || '').trim();
        if (text && text.toUpperCase() !== 'N/A') return text;
    }
    return '';
}

function barcodeIn(item: ParcelRow | DeletedParcelRow | null | undefined, key: string): ParcelBarcode | null {
    if (!item || !Array.isArray(item.barcodes)) return null;
    return item.barcodes.find((b) => b && String(b.code || '').trim().toUpperCase() === key) || null;
}

function hitOf(item: ParcelRow | DeletedParcelRow, barcode: ParcelBarcode): PhoneViewHit {
    return { phone: phoneOf(item.phone), locker: lockerOf(barcode.locker, item.locker), cod: phoneViewMoney(barcode.cod), dod: phoneViewMoney(barcode.dod), date: String(item.scanDate || '') };
}

function showPhone(seq: number, code: string, hit: PhoneViewHit, source: PhoneViewSource, note: string, state: PhoneViewState = 'ok') {
    const entry: PhoneViewEntry = { seq, code, phone: hit.phone, locker: hit.locker, cod: hit.cod, dod: hit.dod, state, source, note, date: hit.date };
    putPhoneViewEntry(entry);
    if (state === 'ok') {
        playBeep();
        hapticScan();
        autoPrintPhoneLabel(entry);
    } else {
        warnFeedback();
    }
}

function warnFeedback() {
    try { if (navigator.vibrate) navigator.vibrate([100, 60, 100]); } catch (e) { quietFailure('phone-view', e); }
}

function showWarning(seq: number, code: string, note: string, hit?: PhoneViewHit | null, source: PhoneViewSource = '') {
    const base = hit || { phone: '', locker: '', cod: 0, dod: 0, date: '' };
    putPhoneViewEntry({ seq, code, phone: base.phone, locker: base.locker, cod: base.cod, dod: base.dod, state: 'warn', source, note });
    warnFeedback();
}

function historyHasArrived() {
    return firebaseState.isDatabaseInitialized && !dbListenerViewIsStale(DB_LISTENER_KEY_HISTORY);
}

function captureSession() {
    const viewDb = firebaseState.db;
    const viewAuth = firebaseState.authGeneration;
    return () => firebaseState.db === viewDb && firebaseState.authGeneration === viewAuth;
}

function resumePhoneViewAfterUnlock() {
    const pending = phoneViewPinPending;
    phoneViewPinPending = null;
    if (!pending || !pending.sessionIsCurrent()) return;
    if (!phoneViewEntries().some((e) => e.seq === pending.seq)) return;
    viewState.phoneViewRecent = phoneViewEntries().filter((e) => e.seq !== pending.seq);
    showScannedPhone(pending.code);
}

function lookupPhone(seq: number, code: string, partial: PhoneViewHit | null) {
    const sessionIsCurrent = captureSession();
    putPhoneViewEntry({ seq, code, phone: '', locker: partial ? partial.locker : '', cod: 0, dod: 0, state: 'wait', source: 'lookup', note: '🔎 កំពុងស្វែងរកពី Lookup...' });
    let outcome: 'fill' | 'miss' | 'busy' | 'locked' | '' = '';
    let note = '';
    let found = { phone: '', cod: 0, dod: 0 };
    const sink: LookupSink = {
        status(_kind: string, text: string) { note = text; },
        miss(text: string) { outcome = 'miss'; note = text; },
        fill(phoneVal, codVal, dodVal) {
            outcome = 'fill';
            found = { phone: phoneOf(phoneVal), cod: phoneViewMoney(codVal), dod: phoneViewMoney(dodVal) };
        },
        busy() { outcome = 'busy'; },
        locked() { outcome = 'locked'; }
    };
    Promise.resolve().then(() => attemptAutoLookup(code, sink)).catch(quietly('phone-view')).then(() => {
        if (!sessionIsCurrent()) {
            viewState.phoneViewRecent = phoneViewEntries().filter((e) => e.seq !== seq);
            return;
        }
        if (!phoneViewEntries().some((e) => e.seq === seq)) return;
        const locker = partial ? partial.locker : '';
        if (outcome === 'fill' && found.phone) {
            const saved = partial || !historyHasArrived() ? '' : PHONE_VIEW_NOT_SAVED_TEXT;
            showPhone(seq, code, { phone: found.phone, locker, cod: found.cod, dod: found.dod, date: (partial && partial.date) || getFormattedDate() }, 'lookup', [note, saved].filter(Boolean).join(' · '));
            return;
        }
        if (outcome === 'locked') {
            showWarning(seq, code, '🔒 សូមវាយ PIN ដើម្បីដោះសោ Lookup — App នឹងស្វែងរកម្ដងទៀតភ្លាមក្រោយដោះសោ', partial);
            if (isPinFlowPending()) return;
            phoneViewPinPending = { seq, code, sessionIsCurrent };
            requestPinBeforeConfig(resumePhoneViewAfterUnlock, 'phoneViewUnlock');
            return;
        }
        if (outcome === 'busy') {
            showWarning(seq, code, '⏳ Lookup កំពុងរវល់ — សូមស្កេនម្ដងទៀតបន្តិចទៀត', partial);
            return;
        }
        if (outcome === 'fill') {
            showWarning(seq, code, '⚠️ Lookup រកឃើញកញ្ចប់ តែគ្មានលេខទូរស័ព្ទ', partial);
            return;
        }
        const answered = outcome === 'miss' || (note && note.indexOf('🔎') !== 0);
        showWarning(seq, code, answered && note ? note : '⚠️ Lookup មិនឆ្លើយ — សូមស្កេនម្ដងទៀត', partial);
    });
}

export function showScannedPhone(raw: unknown): boolean {
    const code = String(raw === null || raw === undefined ? '' : raw).trim();
    if (!code) return false;
    const key = code.toUpperCase();
    const shown = phoneViewEntries().find((e) => e.code.toUpperCase() === key);
    if (shown && shown.state === 'wait') return false;
    const seq = ++phoneViewSeq;
    const item = dataState.scanHistory.find((i) => !!barcodeIn(i, key));
    const historyHit = item ? hitOf(item, barcodeIn(item, key) as ParcelBarcode) : null;
    if (historyHit && historyHit.phone) {
        showPhone(seq, code, historyHit, 'history', must(barcodeIn(item, key), 'barcodeIn').isClosed ? '✅ កញ្ចប់នេះយករួចហើយ' : '');
        return true;
    }
    if (!historyHit) {
        const trashItem = dataState.deletedItems.find((i) => !!barcodeIn(i, key));
        if (trashItem) {
            const trashHit = hitOf(trashItem, barcodeIn(trashItem, key) as ParcelBarcode);
            showWarning(seq, code, '🗑️ កញ្ចប់នេះនៅក្នុងធុងសំរាម' + (trashHit.phone ? '' : ' · គ្មានលេខទូរស័ព្ទ'), trashHit, 'trash');
            return false;
        }
        const queued = (Array.isArray(scanQueueState.rows) ? scanQueueState.rows : []).find((r) => r && phoneOf(r.phone) && String(r.code).toUpperCase() === key);
        if (queued) {
            showPhone(seq, code, { phone: phoneOf(queued.phone), locker: '', cod: phoneViewMoney(queued.cod), dod: phoneViewMoney(queued.dod), date: getFormattedDate() }, 'queue', '📥 ក្នុងជួរ «📥» · ' + PHONE_VIEW_NOT_SAVED_TEXT);
            return true;
        }
    }
    if (scanQueueActive()) {
        lookupPhone(seq, code, historyHit);
        return false;
    }
    showWarning(seq, code, historyHit
        ? '⚠️ កញ្ចប់នេះគ្មានលេខទូរស័ព្ទក្នុងប្រវត្តិ — ភ្ជាប់ API Lookup ដើម្បីរកពី ZTO'
        : historyHasArrived() ? '⚠️ រកមិនឃើញក្នុងប្រវត្តិ — ភ្ជាប់ API Lookup ដើម្បីរកពី ZTO' : VIEW_NOT_MEASURABLE_NOTICE, historyHit, historyHit ? 'history' : '');
    return false;
}

export function resetPhoneView() {
    phoneViewPinPending = null;
    viewState.phoneViewRecent = [];
    resetLabelPrinterSession();
}
