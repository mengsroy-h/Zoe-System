import { firebaseState, sheetImportState } from '../core/state';
import { appLocalStore } from '../core/storage';
import { shopScope } from '../core/shop-scope';
import { fetchFailureText, fetchWithTimeout } from '../services/network';
import { must } from '../core/check';

export type SheetField = 'barcode' | 'dod' | 'cod' | 'phone';
type SheetWriteKind = 'import' | 'clear';
type SheetWriteIntent = { id: string; kind?: unknown; preparedAt: number; sourceHash?: unknown };
type SheetWriteRecord = { v: number; state: string; scopeHash: string; inputHash?: string; kind: string; intent: SheetWriteIntent };
type SheetWriteRequest = { kind: SheetWriteKind; payload: object; intent?: SheetWriteIntent };
type SheetWriteFailure = Error & { outcomeUnknown?: boolean };
type SheetImportReceipt = { v?: unknown; id?: unknown; sourceHash?: unknown; revision?: unknown; current?: unknown };

type SheetApiData = {
    spreadsheetName?: unknown;
    sheetName?: unknown;
    rowCount?: unknown;
    writeProtocol?: unknown;
    writeScope?: unknown;
    protocol?: unknown;
    intent?: SheetWriteIntent | null;
    signature?: unknown;
    mapping?: Partial<Record<SheetField, unknown>> | null;
    source?: unknown;
    mode?: string;
    importReceipt?: SheetImportReceipt | null;
    importCurrent?: unknown;
    currentStatus?: SheetApiData | null;
    replayed?: unknown;
    rowsAfter?: unknown;
    added?: unknown;
    updated?: unknown;
    unchanged?: unknown;
    removed?: unknown;
    skippedNoBarcode?: unknown;
    duplicatesInFile?: unknown;
};

type SheetApiReply = { ok?: unknown; error?: string; written?: unknown; scriptVersion?: unknown; data?: SheetApiData } | null;
type SheetWriteCurrent = () => unknown;

type SheetWriteEnv = {
    storage: Storage | null;
    crypto: Crypto;
    scope: string;
    current?: SheetWriteCurrent;
    responseCurrent?: SheetWriteCurrent;
    rpc: (step: 'status' | 'prepare' | 'execute', body?: SheetWriteRequest) => Promise<SheetApiData>;
};

export const SHEET_IMPORT_TIMEOUT_MS = 30000;

async function preparedSheetWrite_(kind: SheetWriteKind, payload: object, env: SheetWriteEnv) {
    const current = env.current || function () { return true; };
    const responseCurrent = env.responseCurrent || current;
    const fail = function (code: string, unknown = false) { return Object.assign(new Error(code), { outcomeUnknown: !!unknown }); };
    const hash = async function (value: unknown) {
        const bytes = await env.crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
        return Array.from(new Uint8Array(bytes)).map(function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    };
    let dispatched = false;
    let priorPending = false;
    try {
        if (!current()) throw fail('IMPORT_SESSION_CHANGED');
        if (!env.storage) throw fail('IMPORT_CLIENT_STORAGE_HOLD');
        const scopeHash = await hash({ scope: env.scope });
        const inputHash = await hash({ kind: kind, source: payload });
        if (!current()) throw fail('IMPORT_SESSION_CHANGED');
        for (let pendingIndex = 0; pendingIndex < env.storage.length; pendingIndex++) {
            const pendingKey = env.storage.key(pendingIndex);
            if (!pendingKey || pendingKey.indexOf('zoe_sheet_pending_v1_') !== 0) continue;
            let prior: SheetWriteRecord | null;
            try { prior = JSON.parse(env.storage.getItem(pendingKey) as string); } catch (err) { throw fail('IMPORT_CLIENT_STORAGE_HOLD'); }
            if (!prior || prior.v !== 1 || !prior.intent || ['pending', 'done'].indexOf(prior.state) < 0) throw fail('IMPORT_CLIENT_STORAGE_HOLD');
            if (prior.state === 'pending' && prior.scopeHash === scopeHash && prior.kind === kind && (!prior.inputHash || prior.inputHash === inputHash)) priorPending = true;
        }
        const status = await env.rpc('status');
        if (!current()) throw fail('IMPORT_SESSION_CHANGED');
        if (!status || status.writeProtocol !== 1 || !/^[a-f0-9]{64}$/.test(status.writeScope as string)) throw fail('IMPORT_UPGRADE_REQUIRED');
        const prefix = 'zoe_sheet_pending_v1_' + await hash({ scope: env.scope, writer: status.writeScope, kind: kind, source: payload }) + '_';
        if (!current()) throw fail('IMPORT_SESSION_CHANGED');
        const pending: { key: string; raw: string; saved: SheetWriteRecord }[] = [];
        for (let i = 0; i < env.storage.length; i++) {
            const key = env.storage.key(i);
            if (!key || key.indexOf(prefix) !== 0) continue;
            const raw = env.storage.getItem(key);
            let saved: SheetWriteRecord | null;
            try { saved = JSON.parse(raw as string); } catch (err) { throw fail('IMPORT_CLIENT_STORAGE_HOLD'); }
            if (!saved || saved.v !== 1 || ['pending', 'done'].indexOf(saved.state) < 0 || saved.scopeHash !== scopeHash || saved.kind !== kind || saved.inputHash && saved.inputHash !== inputHash || !saved.intent || typeof saved.intent.id !== 'string' || key !== prefix + saved.intent.id) throw fail('IMPORT_CLIENT_STORAGE_HOLD');
            pending.push({ key: key, raw: raw as string, saved: saved });
        }
        pending.sort(function (a, b) { return a.saved.intent.preparedAt - b.saved.intent.preparedAt || a.saved.intent.id.localeCompare(b.saved.intent.id); });
        let entry = pending[0];
        if (!entry) {
            const prepared = await env.rpc('prepare', { kind: kind, payload: payload });
            if (!current()) throw fail('IMPORT_SESSION_CHANGED');
            if (!prepared || prepared.protocol !== 1 || !prepared.intent || prepared.intent.kind !== kind || !/^[0-9a-f-]{36}$/i.test(prepared.intent.id)) throw fail('IMPORT_PREPARE_UNREADABLE');
            const created = { v: 1, state: 'pending', scopeHash: scopeHash, inputHash: inputHash, kind: kind, intent: prepared.intent };
            entry = { key: prefix + prepared.intent.id, raw: JSON.stringify(created), saved: created };
            env.storage.setItem(entry.key, entry.raw);
            if (env.storage.getItem(entry.key) !== entry.raw) throw fail('IMPORT_CLIENT_STORAGE_HOLD');
        }
        if (!current()) throw fail('IMPORT_SESSION_CHANGED');
        if (env.storage.getItem(entry.key) !== entry.raw) throw fail('IMPORT_CLIENT_STORAGE_HOLD');
        dispatched = true;
        const result = await env.rpc('execute', { kind: kind, payload: payload, intent: entry.saved.intent });
        if (!responseCurrent()) throw fail('IMPORT_SESSION_CHANGED', true);
        const receipt = result && result.importReceipt;
        if (!receipt || receipt.v !== 1 || receipt.id !== entry.saved.intent.id || receipt.sourceHash !== entry.saved.intent.sourceHash || typeof receipt.revision !== 'string' || typeof receipt.current !== 'boolean' || result.importCurrent !== receipt.current) throw fail('IMPORT_REPLY_UNREADABLE', true);
        if (!receipt.current) {
            const fresh = await env.rpc('status');
            if (!responseCurrent()) throw fail('IMPORT_SESSION_CHANGED', true);
            result.currentStatus = fresh;
        }
        if (env.storage.getItem(entry.key) !== entry.raw) throw fail('IMPORT_CLIENT_STORAGE_HOLD', true);
        entry.saved.state = 'done';
        const completed = JSON.stringify(entry.saved);
        env.storage.setItem(entry.key, completed);
        if (env.storage.getItem(entry.key) !== completed) throw fail('IMPORT_CLIENT_STORAGE_HOLD', true);
        return result;
    } catch (err) {
        if (dispatched || priorPending) (err as SheetWriteFailure).outcomeUnknown = true;
        const code = err && (err as SheetWriteFailure).message ? (err as SheetWriteFailure).message : String(err);
        const text = /^(?:Error: )?ពាក្យសម្ងាត់មិនត្រឹមត្រូវ$/.test(code) ? 'ពាក្យសម្ងាត់មិនត្រឹមត្រូវ'
            : !(err && (err as SheetWriteFailure).outcomeUnknown) && code === 'ឧបករណ៍ក្រៅបណ្ដាញ — សូមភ្ជាប់អ៊ីនធឺណិតជាមុនសិន' ? 'ឧបករណ៍ក្រៅបណ្ដាញ — សូមភ្ជាប់អ៊ីនធឺណិតជាមុនសិន'
            : /STORAGE/.test(code) ? 'មិនអាចរក្សាភស្តុតាងសង្គ្រោះក្នុងឧបករណ៍។ បានផ្អាកការសរសេរ; សូមរក្សាទិន្នន័យ និងពិនិត្យការផ្ទុក។'
            : /STALE|SHEET_CHANGED|TARGET_CHANGED|SOURCE_CHANGED/.test(code) ? 'Sheet ឬឯកសារបានផ្លាស់ប្ដូរក្រោយការពិនិត្យ។ បានផ្អាកប្រតិបត្តិការដើម; សូមផ្ទៀងផ្ទាត់ទិន្នន័យមុនប្រតិបត្តិការថ្មី។'
            : /UPGRADE|INTENT_REQUIRED/.test(code) ? 'Apps Script នាំចូលត្រូវធ្វើបច្ចុប្បន្នភាពជាមួយ App មុនប្រើ។ មិនបានសរសេរទិន្នន័យ។'
            : 'លទ្ធផលប្រតិបត្តិការមុនមិនទាន់អាចផ្ទៀងផ្ទាត់បាន។ បានរក្សាភស្តុតាងដើម និងមិនសរសេរឡើងវិញ; សូមពិនិត្យ Sheet និងឯកសារដើម។';
        throw Object.assign(new Error(text), { code: code, outcomeUnknown: !!(err && (err as SheetWriteFailure).outcomeUnknown) });
    }
}

export async function forgetCompletedSheetWrites_(storage: Storage | null, scope: string, kind: SheetWriteKind, cryptoApi: Crypto, current?: SheetWriteCurrent) {
    if (!storage) throw new Error('IMPORT_CLIENT_STORAGE_HOLD');
    const bytes = await cryptoApi.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify({ scope: scope })));
    const scopeHash = Array.from(new Uint8Array(bytes)).map(function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    if (current && !current()) throw new Error('IMPORT_SESSION_CHANGED');
    const remove: { key: string; raw: string | null }[] = [];
    for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (!key || key.indexOf('zoe_sheet_pending_v1_') !== 0) continue;
        const raw = storage.getItem(key);
        let saved: SheetWriteRecord | null;
        try { saved = JSON.parse(raw as string); } catch (err) { throw new Error('IMPORT_CLIENT_STORAGE_HOLD'); }
        if (saved && saved.v === 1 && saved.state === 'done' && saved.scopeHash === scopeHash && saved.kind === kind) remove.push({ key: key, raw: raw });
    }
    remove.forEach(function (entry) {
        if (storage.getItem(entry.key) !== entry.raw) throw new Error('IMPORT_CLIENT_STORAGE_HOLD');
        storage.removeItem(entry.key);
        if (storage.getItem(entry.key) !== null) throw new Error('IMPORT_CLIENT_STORAGE_HOLD');
    });
}

export function sheetPendingScope_() { return shopScope() + '|' + (firebaseState.auth?.currentUser?.uid || '') + '|' + sheetImportState.sheetImportUrl; }

export function runPreparedAppWrite_(kind: SheetWriteKind, payload: object, current: SheetWriteCurrent, responseCurrent = current) {
    const url = sheetImportState.sheetImportUrl, password = sheetImportState.sheetImportPassword;
    const scope = sheetPendingScope_();
    return preparedSheetWrite_(kind, payload, { storage: appLocalStore, crypto, scope, current, responseCurrent,
        rpc: (step, body) => {
            if (step === 'status') return callSheetImportApi('status', {}, url, password);
            const write = must(body, 'sheet write');
            if (step === 'prepare') return callSheetImportApi('prepareWrite', { request: { kind: write.kind, payload: write.payload, confirm: 'CLEAR' } }, url, password);
            return write.kind === 'clear' ? callSheetImportApi('clear', { confirm: 'CLEAR', intent: write.intent }, url, password) : callSheetImportApi('import', { payload: { ...write.payload, intent: write.intent } }, url, password);
        } });
}

export async function callSheetImportApi(action: string, extra: object | null | undefined, url?: string, password?: string): Promise<SheetApiData> {
    const target = url || sheetImportState.sheetImportUrl;
    const secret = password === undefined ? sheetImportState.sheetImportPassword : password;
    if (!target) throw new Error('មិនទាន់កំណត់ URL ទេ');
    if (navigator.onLine === false) throw new Error('ឧបករណ៍ក្រៅបណ្ដាញ — សូមភ្ជាប់អ៊ីនធឺណិតជាមុនសិន');
    const payload = Object.assign({ action: action, password: secret }, extra || {});
    const writes = action === 'import' || action === 'clear';
    const unknownOutcome = (err: SheetWriteFailure) => {
        if (writes) err.outcomeUnknown = true;
        return err;
    };
    let out;
    try {
        out = await fetchWithTimeout(target, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify(payload),
            redirect: 'follow'
        }, SHEET_IMPORT_TIMEOUT_MS, 'សំណើអស់ពេល — សូមពិនិត្យបណ្តាញ', (r) => r.text());
    } catch (e) {
        const err: SheetWriteFailure = e instanceof Error && e.name !== 'TypeError' ? e : new Error(fetchFailureText(e));
        err.outcomeUnknown = true;
        throw err;
    }
    if (!out.res.ok) throw unknownOutcome(new Error('ម៉ាស៊ីនបម្រើឆ្លើយ ' + out.res.status));
    let parsed: SheetApiReply;
    try {
        parsed = JSON.parse(out.body);
    } catch (e) {
        throw unknownOutcome(new Error('ចម្លើយមិនមែនជា JSON — សូមពិនិត្យថា Deploy ជា Web app ហើយ «Who has access» ជា Anyone'));
    }
    if (!parsed || typeof parsed !== 'object') throw unknownOutcome(new Error('សំណើបរាជ័យ'));
    sheetWriterVersion = { url: target, version: Number.isFinite(parsed.scriptVersion) ? parsed.scriptVersion : 0 };
    if (!parsed.ok) {
        const refused = new Error(parsed.error || 'សំណើបរាជ័យ');
        throw parsed.written === false ? refused : unknownOutcome(refused);
    }
    if (writes && (!parsed.data || typeof parsed.data !== 'object')) throw unknownOutcome(new Error('ចម្លើយគ្មានលទ្ធផល'));
    return parsed.data as SheetApiData;
}

let sheetWriterVersion = { url: '', version: 0 };

export function sheetImportWriterVersion() {
    return sheetWriterVersion.url && sheetWriterVersion.url === sheetImportState.sheetImportUrl ? sheetWriterVersion.version : 0;
}

export function forgetSheetImportWriterVersion() {
    sheetWriterVersion = { url: '', version: 0 };
}
