import { dataState, firebaseState } from '../core/state';
import { getFormattedDate } from '../core/timezone';
import { refreshCurrentHistoryView } from '../ui/history-refresh';
import { showToast } from '../ui/toast';
import type { BackendReference, BackendTransactionResult } from '../services/backend-types';
import type { ParcelBarcode } from './parcel';
import type { LedgerBucketView, LedgerDeduction, LedgerDeductionInput, LedgerDeductionRecord, LedgerDelta, LedgerTotals } from './statistics';

type LedgerValue = number | string | null | undefined;
type LedgerRecord = LedgerBucketView | null | undefined;
export type LedgerMap = Partial<Record<string, LedgerBucketView>>;
type LedgerNode = LedgerBucketView | LedgerMap;
type LedgerRing = Record<string, number>;
type LedgerTokens = readonly string[] | null | undefined;
type LedgerWitness = 'applied' | 'not-applied' | null;
export type LedgerAmounts = { cod?: LedgerValue; dod?: LedgerValue; count?: LedgerValue };
type LedgerDeductionView = LedgerAmounts & { at?: unknown; back?: unknown; undo?: unknown };
type LedgerApplied = LedgerDelta & { memoryCompensated?: boolean };
type OperationCurrent = () => boolean;
type LedgerCompanionItem = { barcodes?: unknown };
type LedgerOpsView = Omit<LedgerBucketView, 'op' | 'ops'> & { op?: unknown; ops?: unknown } | null | undefined;
type LedgerReference<T> = Pick<BackendReference<T>, '__valueType'>;
export type LedgerServerDelta = LedgerDelta & { unknown?: boolean };
type LedgerServerReply = LedgerServerDelta | null | undefined;

export interface LedgerRevenueApplied {
    isCurrent?: () => boolean;
    scanDate?: string;
    daily?: LedgerApplied;
    monthly?: LedgerApplied;
    dailyServer?: Promise<LedgerServerReply>;
    monthlyServer?: Promise<LedgerServerReply>;
    compensation?: Promise<boolean>;
}

export interface LedgerCompanion {
    path?: string;
    code: string;
    wantCod?: number;
    wantDod?: number;
    priorCod?: number;
    priorDod?: number;
    createdAt?: number;
}

export interface LedgerJournalIntent {
    kind: string;
    bucket: string;
    key: string;
    token: string;
    keyed?: boolean;
    cod?: LedgerValue;
    dod?: LedgerValue;
    count?: LedgerValue;
    companion?: LedgerCompanion;
    trashId?: string;
    at?: number;
    mode?: string;
    amounts?: LedgerAmounts | null;
    prior?: LedgerTokens;
    deductionPrior?: LedgerTokens;
}

type LedgerSendIntent = Omit<LedgerJournalIntent, 'token' | 'keyed'>;

type LedgerApplyDecision = { state: 'apply'; sign: 1 | -1; entry?: LedgerDeduction };
type LedgerSettledDecision = { state: 'already' | 'restored' | 'absent' | 'unknown'; entry?: LedgerDeduction; undo?: boolean; trimmed?: boolean };
type LedgerAppliedStep = { state: 'applied'; before: LedgerTotals; after: LedgerTotals; entry: LedgerDeductionInput | null };
export type LedgerStepVerdict = LedgerSettledDecision | LedgerAppliedStep | { state: 'failed' | 'stale' | 'unknown'; entry?: undefined };

interface LedgerEventProof {
    token: string;
    witness(server: LedgerRecord, prior: LedgerRecord): LedgerWitness;
    requireReceipt?: boolean;
}

type LedgerUpdater<T> = ((current: T | null) => T | null | undefined) & {
    connectionIntent?: LedgerJournalIntent;
    txOutcomeWitness?: (server: T | null, prior: T | null) => LedgerWitness;
};

type LedgerTransactionResult<T> = BackendTransactionResult<T> & { txAppliedDelta?: LedgerDelta | null };

export function ledgerNumber(value: unknown) {
    const n = parseFloat(value as LedgerValue);
    return isFinite(n) ? n : 0;
}

export function statsPositive(value: unknown) {
    const n = ledgerNumber(value);
    return n > 0 ? n : 0;
}

export function statsMoney(value: unknown) {
    return Math.round(statsPositive(value) * 100) / 100;
}

export function ledgerAppliedDelta(before: LedgerBucketView, after: LedgerBucketView): LedgerDelta {
    return {
        cod: Math.round((ledgerNumber(after.codDollar) - ledgerNumber(before.codDollar)) * 100) / 100,
        dod: Math.round((ledgerNumber(after.dodDollar) - ledgerNumber(before.dodDollar)) * 100) / 100,
        count: ledgerNumber(after.totalCount) - ledgerNumber(before.totalCount)
    };
}

export function ledgerDeltaWithClamp(before: LedgerTotals, codToAdd: LedgerValue, dodToAdd: LedgerValue, countToAdd: LedgerValue, label: string, context: string): LedgerTotals {
    let codDollar = Math.round((before.codDollar + (parseFloat(codToAdd) || 0)) * 100) / 100;
    let dodDollar = Math.round((before.dodDollar + (parseFloat(dodToAdd) || 0)) * 100) / 100;
    let totalCount = before.totalCount + (parseFloat(countToAdd) || 0);
    if (codDollar < 0 || dodDollar < 0 || totalCount < 0) {
        if (window.ZoeErrors) window.ZoeErrors.capture(new Error(label + ' revenue underflow clamped to 0'), { zone: 'money', context: context, codDollar, dodDollar, totalCount });
    }
    if (codDollar < 0) codDollar = 0;
    if (dodDollar < 0) dodDollar = 0;
    if (totalCount < 0) totalCount = 0;
    return { codDollar, dodDollar, totalCount };
}

export function revertLedgerRecordInMemory(recordRef: LedgerBucketView, applied: LedgerDelta) {
    recordRef.codDollar = Math.round((ledgerNumber(recordRef.codDollar) - applied.cod) * 100) / 100;
    recordRef.dodDollar = Math.round((ledgerNumber(recordRef.dodDollar) - applied.dod) * 100) / 100;
    recordRef.totalCount = ledgerNumber(recordRef.totalCount) - applied.count;
    if (recordRef.codDollar < 0) recordRef.codDollar = 0;
    if (recordRef.dodDollar < 0) recordRef.dodDollar = 0;
    if (recordRef.totalCount < 0) recordRef.totalCount = 0;
}

export function applyLedgerBucketDelta(bucketMap: LedgerMap, key: string, codToAdd: LedgerValue, dodToAdd: LedgerValue, countToAdd: LedgerValue): LedgerApplied {
    if (!bucketMap[key]) bucketMap[key] = { codDollar: 0, dodDollar: 0, totalCount: 0 };
    const bucket = bucketMap[key];
    const before = { ...bucket };

    bucket.codDollar = Math.round(((parseFloat(bucket.codDollar) || 0) + (parseFloat(codToAdd) || 0)) * 100) / 100;
    bucket.dodDollar = Math.round(((parseFloat(bucket.dodDollar) || 0) + (parseFloat(dodToAdd) || 0)) * 100) / 100;
    bucket.totalCount = (parseFloat(bucket.totalCount) || 0) + (parseFloat(countToAdd) || 0);

    if (bucket.codDollar < 0) bucket.codDollar = 0;
    if (bucket.dodDollar < 0) bucket.dodDollar = 0;
    if (bucket.totalCount < 0) bucket.totalCount = 0;

    return ledgerAppliedDelta(before, bucket);
}

export function commitRevenueBucketDelta(scanDateStr: string, bucket: string, codToAdd: LedgerValue, dodToAdd: LedgerValue, countToAdd: LedgerValue): { applied: LedgerApplied; server: Promise<LedgerServerDelta | null> } {
    if (!codToAdd && !dodToAdd && !countToAdd) return { applied: { cod: 0, dod: 0, count: 0 }, server: Promise.resolve(null) };
    if (bucket === 'daily') {
        const applied = applyLedgerBucketDelta(dataState.dailyRevenueData, scanDateStr, codToAdd, dodToAdd, countToAdd);
        return { applied, server: commitDailyRevenueDelta(scanDateStr, codToAdd, dodToAdd, countToAdd, applied) };
    }
    const ymKey = scanDateStr.substring(0, 7);
    const applied = applyLedgerBucketDelta(dataState.monthlyRevenueData, ymKey, codToAdd, dodToAdd, countToAdd);
    return { applied, server: commitMonthlyRevenueDelta(ymKey, codToAdd, dodToAdd, countToAdd, applied) };
}

export function addRevenueToDailyAndMonthlyRecord(scanDateStr: string | null | undefined, codToAdd: LedgerValue, dodToAdd: LedgerValue, countToAdd: LedgerValue,
    companion?: LedgerCompanion | null, operationCurrent?: OperationCurrent) {
    const operationDb = firebaseState.db;
    const operationAuth = firebaseState.authGeneration;
    if (!scanDateStr) scanDateStr = getFormattedDate();
    const ymKey = scanDateStr.substring(0, 7);
    const appliedDaily = applyLedgerBucketDelta(dataState.dailyRevenueData, scanDateStr, codToAdd, dodToAdd, countToAdd);
    const dailyServer = commitDailyRevenueDelta(scanDateStr, codToAdd, dodToAdd, countToAdd, appliedDaily, false, companion);
    const appliedMonthly = applyLedgerBucketDelta(dataState.monthlyRevenueData, ymKey, codToAdd, dodToAdd, countToAdd);
    const monthlyServer = commitMonthlyRevenueDelta(ymKey, codToAdd, dodToAdd, countToAdd, appliedMonthly, false, companion);
    return {
        isCurrent: () => operationDb === firebaseState.db && operationAuth === firebaseState.authGeneration && (!operationCurrent || operationCurrent()),
        scanDate: scanDateStr,
        daily: appliedDaily, monthly: appliedMonthly,
        dailyServer: dailyServer,
        monthlyServer: alignMonthlyLedgerToDaily(ymKey, dailyServer, monthlyServer, operationCurrent)
    };
}

export const LEDGER_OP_RING_MAX = 12;

export function ledgerOpRingOf(record: LedgerOpsView): LedgerRing {
    const ring: LedgerRing = {};
    const ops = record && typeof record === 'object' ? record.ops : null;
    if (!ops || typeof ops !== 'object') return ring;
    Object.keys(ops).forEach((key) => {
        const seq = (ops as Record<string, unknown>)[key];
        if (typeof seq === 'number' && isFinite(seq) && seq >= 1 && /^op_[0-9a-z_]{5,37}$/.test(key)) ring[key] = seq;
    });
    return ring;
}

export function ledgerOpRing(record: LedgerOpsView, op: string): LedgerRing {
    const ring = ledgerOpRingOf(record);
    const keys = Object.keys(ring);
    let top = keys.reduce((max, key) => Math.max(max, ring[key]), 0);
    if (!keys.length && record && typeof record === 'object') top = 1;
    ring[op] = top + 1;
    Object.keys(ring).sort((a, b) => ring[b] - ring[a]).slice(LEDGER_OP_RING_MAX).forEach((key) => { delete ring[key]; });
    return ring;
}

export function ledgerOpWitness(server: LedgerOpsView, prior: LedgerOpsView, op: string): LedgerWitness {
    if (!op || !server || typeof server !== 'object') return null;
    const ring = ledgerOpRingOf(server);
    const has = (key: string) => Object.prototype.hasOwnProperty.call(ring, key);
    if (server.op === op || has(op)) return 'applied';
    const before = ledgerOpRing(prior, op);
    delete before[op];
    if (Object.keys(before).some((key) => has(key) && ring[key] === before[key])) return 'not-applied';
    if ((!prior || typeof prior !== 'object') && Object.keys(ring).some((key) => ring[key] === 1)) return 'not-applied';
    return null;
}

export function ledgerRowProof(records: LedgerMap, proof: { before: { path: string; ops: LedgerRing }[]; token: string }): LedgerWitness {
    let verdict: LedgerWitness = null;
    for (const { path, ops } of proof.before) {
        const witnessed = ledgerOpWitness(records[path], { ops }, proof.token);
        if (witnessed === 'applied') return witnessed;
        const unnamed = path.startsWith('zoew_daily_revenue_cod_dod/') && !Object.keys(ops).length;
        if (witnessed || unnamed && Object.keys(ledgerOpRingOf(records[path])).length < LEDGER_OP_RING_MAX) verdict = 'not-applied';
    }
    return verdict;
}

export function ledgerTagged<T extends LedgerBucketView>(record: T, op: string | null | undefined, ring?: LedgerRing | null): T {
    if (!op) return record;
    return ring ? { ...record, op, ops: ring } : { ...record, op };
}

export function runLedgerTransaction<T extends LedgerNode>(ref: LedgerReference<T>, update: (current: T | null, op: string, ring: LedgerRing, keyed: boolean) => T | null | undefined, notAppliedRetries = 3,
    recordOf: (value: T | null | undefined) => LedgerRecord = (value) => value as LedgerRecord, event?: LedgerEventProof | null, connectionIntent?: LedgerSendIntent) {
    const sdk = firebaseState.fb;
    let op = event ? event.token : 'op_';
    if (!event) {
        try {
            const bytes = new Uint8Array(12);
            crypto.getRandomValues(bytes);
            bytes.forEach((b) => { op += (b % 36).toString(36); });
        } catch (e) {
            op = 'op_';
            for (let i = 0; i < 12; i++) op += Math.floor(Math.random() * 36).toString(36);
        }
    }
    const send = (retries: number): Promise<LedgerTransactionResult<T>> => {
        if (!sdk) throw new TypeError('LEDGER_BACKEND_MISSING');
        let lastDelta: LedgerDelta | null = null;
        let replayed = false;
        let proposalBefore: LedgerRecord = null;
        const epoch = !sdk.__supabase && typeof sdk.connectionEpoch === 'function' ? sdk.connectionEpoch(ref as BackendReference<T>) : null;
        const updater: LedgerUpdater<T> = (current) => {
            const record = recordOf(current);
            if (!event && ledgerTokenSeen(record, op)) {
                if (!lastDelta) throw Object.assign(new Error('Ledger operation outcome unknown'), { txOutcome: 'unknown' });
                replayed = true;
                return current;
            }
            if (lastDelta && epoch !== null && epoch !== sdk.connectionEpoch?.(ref as BackendReference<T>)
                && ledgerOpWitness(record, proposalBefore, op) !== 'not-applied') throw Object.assign(new Error('Ledger operation outcome unknown'), { txOutcome: 'unknown' });
            const before = ledgerTotalsOf(record);
            if (!lastDelta) proposalBefore = record && typeof record === 'object' ? JSON.parse(JSON.stringify(record)) : record;
            const next = update(current, op, ledgerOpRing(recordOf(current), op), !!event);
            if (next !== undefined) lastDelta = ledgerAppliedDelta(before, ledgerTotalsOf(recordOf(next)));
            return next;
        };
        if (connectionIntent) updater.connectionIntent = { ...connectionIntent, token: op, keyed: !!event };
        updater.txOutcomeWitness = event
            ? (server: T | null, prior: T | null) => event.witness(recordOf(server), recordOf(prior))
            : (server: T | null, prior: T | null) => ledgerOpWitness(recordOf(server), recordOf(prior), op);
        return sdk.runTransaction(ref as BackendReference<T>, updater).then((result) => replayed && result && result.committed ? { ...result, txAppliedDelta: lastDelta } : result).catch((error) => {
            if (error && error.txOutcome === 'not-applied' && retries > 0) return send(retries - 1);
            throw error;
        });
    };
    return send(notAppliedRetries);
}

export function ledgerJournalRecord(value: unknown, intent: { bucket?: unknown; key?: unknown }): LedgerRecord {
    return intent.bucket === 'daily' ? value as LedgerRecord : value && typeof value === 'object' ? (value as LedgerMap)[intent.key as string] : null;
}

export function ledgerJournalWitness(value: unknown, prior: unknown, intent: LedgerJournalIntent): LedgerWitness {
    const record = ledgerJournalRecord(value, intent);
    if (intent.kind === 'ledger-event') {
        const entry = ledgerDedOf(record, intent.trashId);
        if (entry && entry.at === intent.at && (intent.mode !== 'undo' || entry.back && entry.undo)) return 'applied';
    }
    return ledgerOpWitness(record, ledgerJournalRecord(prior, intent), intent.token);
}

export function ledgerJournalSuperseded(value: unknown, sent: unknown, intent: LedgerJournalIntent) {
    const mine = ledgerOpRing(ledgerJournalRecord(sent, intent), intent.token)[intent.token];
    const ring = ledgerOpRingOf(ledgerJournalRecord(value, intent));
    return Object.keys(ring).filter((key) => ring[key] > mine).length >= LEDGER_OP_RING_MAX;
}

export function ledgerJournalUpdate(value: unknown, intent: LedgerJournalIntent) {
    const daily = intent.bucket === 'daily';
    const months: LedgerMap = !daily && value && typeof value === 'object' ? value as LedgerMap : {};
    const record = daily ? value as LedgerRecord : months[intent.key] || null;
    const ring = ledgerOpRing(record, intent.token);
    let cod = intent.cod; let dod = intent.dod; let count = intent.count; let undone: LedgerDeduction | undefined;
    if (intent.kind === 'ledger-event') {
        const decision = ledgerEventDecision(daily, intent.mode, record, intent.trashId, intent.at, intent.prior, intent.deductionPrior);
        if (decision.state !== 'apply') return;
        const size = intent.mode === 'undo' && decision.entry ? decision.entry : intent.amounts;
        if (!size) throw new TypeError('LEDGER_AMOUNTS_MISSING');
        undone = decision.entry;
        cod = decision.sign * ledgerNumber(size.cod); dod = decision.sign * ledgerNumber(size.dod); count = decision.sign * ledgerNumber(size.count);
    }
    const before = ledgerTotalsOf(record);
    const after = ledgerDeltaWithClamp(before, cod, dod, count, daily ? 'Daily' : 'Monthly', intent.key);
    let next: LedgerBucketView = ledgerCarryDed(record, after);
    if (intent.kind === 'ledger-event' && intent.keyed) {
        const applied = ledgerAppliedDelta(before, after);
        if (intent.mode === 'undo' && !undone) throw new TypeError('LEDGER_UNDO_ENTRY_MISSING');
        const entry = intent.mode === 'undo' && undone
            ? { at: intent.at as number, cod: undone.cod, dod: undone.dod, count: undone.count, back: true, undo: true }
            : { at: intent.at as number, cod: -applied.cod, dod: -applied.dod, count: -applied.count };
        next = { ...next, ded: { ...(next.ded || {}), [intent.trashId as string]: ledgerDedValue(entry) } };
    }
    const tagged = ledgerTagged(next, intent.token, ring);
    if (daily) return tagged;
    months[intent.key] = tagged;
    return ledgerLatestMonths(months);
}

export function ledgerEventToken(trashId: unknown, at: unknown, mode: unknown) {
    const text = String(trashId) + '|' + String(at) + '|' + String(mode);
    let a = 0x811c9dc5;
    let b = 0x9747b28c;
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        a = Math.imul(a ^ c, 0x01000193) >>> 0;
        b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
        b = (b ^ (b >>> 13)) >>> 0;
    }
    return 'op_k' + String(mode) + a.toString(36).padStart(7, '0') + b.toString(36).padStart(7, '0');
}

export function ledgerRecordTokens(record: LedgerOpsView) {
    const tokens = Object.keys(ledgerOpRingOf(record));
    const op = record && typeof record === 'object' ? record.op : null;
    if (typeof op === 'string' && /^op_[0-9a-z_]{5,37}$/.test(op) && tokens.indexOf(op) === -1) tokens.push(op);
    return tokens;
}

export function ledgerTokenSeen(record: LedgerOpsView, token: string | null | undefined) {
    return !!token && ledgerRecordTokens(record).indexOf(token) !== -1;
}

export function ledgerPriorSeen(record: LedgerOpsView, prior: LedgerTokens) {
    if (!Array.isArray(prior) || !prior.length) return false;
    const seen = ledgerRecordTokens(record);
    return prior.some((token) => seen.indexOf(token) !== -1);
}

export function ledgerReceiptsStand(record: LedgerRecord) {
    const tokens = Object.keys(ledgerOpRingOf(record));
    if (tokens.length < LEDGER_OP_RING_MAX) return false;
    const receipts = Object.keys(record?.ded && typeof record.ded === 'object' ? record.ded : {}).flatMap((trashId) => {
        const entry = ledgerDedOf(record, trashId);
        return entry ? [ledgerEventToken(trashId, entry.at, 'd'), ledgerEventToken(trashId, entry.at, 'u')] : [];
    });
    return tokens.every((token) => !/^op_k[du][0-9a-z]{14}$/.test(token) || receipts.includes(token))
        && (receipts.length > 0 || tokens.every((token) => /^op_m[0-9a-f]{32}$/.test(token)));
}

export function ledgerDedOf(record: LedgerRecord, trashId: unknown): LedgerDeduction | null {
    const ded = record && typeof record === 'object' && record.ded && typeof record.ded === 'object' ? record.ded : null;
    const entry = ded && typeof trashId === 'string' ? ded[trashId] as LedgerDeductionView | null | undefined : null;
    if (!entry || typeof entry !== 'object' || typeof entry.at !== 'number' || !isFinite(entry.at) || entry.at <= 0) return null;
    return {
        at: entry.at,
        cod: Math.max(0, ledgerNumber(entry.cod)),
        dod: Math.max(0, ledgerNumber(entry.dod)),
        count: Math.max(0, ledgerNumber(entry.count)),
        back: entry.back === true,
        undo: entry.undo === true
    };
}

export function ledgerDedValue(entry: LedgerDeductionInput): LedgerDeductionRecord {
    const value: LedgerDeductionRecord = { at: entry.at, cod: entry.cod, dod: entry.dod, count: entry.count };
    if (entry.back) value.back = true;
    if (entry.undo) value.undo = true;
    return value;
}

export function ledgerCarryDed<T extends LedgerTotals>(record: LedgerRecord, next: T): T & { ded?: Record<string, LedgerDeductionRecord> } {
    const ded = record && typeof record === 'object' && record.ded && typeof record.ded === 'object' ? record.ded : null;
    if (!ded) return next;
    const kept: Record<string, LedgerDeductionRecord> = {};
    Object.keys(ded).forEach((trashId) => {
        if (!/^[a-zA-Z0-9_-]{1,64}$/.test(trashId)) return;
        const entry = ledgerDedOf(record, trashId);
        if (entry) kept[trashId] = ledgerDedValue(entry);
    });
    return Object.keys(kept).length ? { ...next, ded: kept } : next;
}

export function ledgerTotalsOf(record: LedgerRecord): LedgerTotals {
    return {
        codDollar: parseFloat(record && record.codDollar) || 0,
        dodDollar: parseFloat(record && record.dodDollar) || 0,
        totalCount: parseFloat(record && record.totalCount) || 0
    };
}

export function ledgerMonthTrimmed(months: unknown, ymKey: string) {
    const kept = months && typeof months === 'object' && !Array.isArray(months) ? months as LedgerMap : {};
    return !Object.prototype.hasOwnProperty.call(ledgerLatestMonths({ ...kept, [ymKey]: kept[ymKey] || {} }), ymKey);
}

export function ledgerLatestMonths(months: LedgerMap): LedgerMap {
    const latest: LedgerMap = {};
    Object.keys(months).sort().reverse().slice(0, 3).forEach((key) => {
        latest[key] = months[key];
    });
    return latest;
}

export function ledgerMirrorStep(map: LedgerMap | null | undefined, key: string, token: string, before: LedgerBucketView, after: LedgerBucketView) {
    if (!map || typeof map !== 'object') return;
    if (map[key] && ledgerTokenSeen(map[key], token)) return;
    const delta = ledgerAppliedDelta(before, after);
    if (!delta.cod && !delta.dod && !delta.count) return;
    applyLedgerBucketDelta(map, key, delta.cod, delta.dod, delta.count);
}

export function ledgerEventDecision(daily: boolean, mode: string | undefined, record: LedgerRecord, trashId: unknown, at: number | undefined, prior: LedgerTokens, deductionPrior: LedgerTokens): LedgerApplyDecision | LedgerSettledDecision {
    const tokenD = ledgerEventToken(trashId, at, 'd');
    const tokenU = ledgerEventToken(trashId, at, 'u');
    const entry = ledgerDedOf(record, trashId);
    const same = !!entry && entry.at === at;
    const untouchedSince = (tokens: LedgerTokens) => ledgerPriorSeen(record, tokens)
        || Array.isArray(tokens) && tokens.length > 0 && !(entry && entry.at > Number(at)) && ledgerReceiptsStand(record);
    if (mode !== 'undo') {
        if (same) return { state: entry.back ? 'restored' : 'already', entry };
        if (ledgerTokenSeen(record, tokenD)) return { state: 'already' };
        if (prior && !untouchedSince(prior)) return { state: 'unknown' };
        return { state: 'apply', sign: -1 };
    }
    if (same && entry.back) return { state: 'already', undo: entry.undo, entry };
    if (same) return { state: 'apply', sign: 1, entry };
    if (daily) {
        if (ledgerTokenSeen(record, tokenU)) return { state: 'already', undo: true };
        if (ledgerTokenSeen(record, tokenD)) return { state: 'unknown' };
        return { state: untouchedSince(prior) ? 'absent' : 'unknown' };
    }
    if (ledgerTokenSeen(record, tokenU)) return { state: 'already' };
    if (prior && !untouchedSince(prior)) return { state: 'unknown' };
    if (deductionPrior && !ledgerTokenSeen(record, tokenD)) return { state: untouchedSince(deductionPrior) ? 'absent' : 'unknown' };
    return { state: 'unknown' };
}

export function commitLedgerEventStep(bucket: string, scanDateStr: string, trashId: string, at: number, mode: string, amounts: LedgerAmounts | null, prior: LedgerTokens,
    deductionPrior?: LedgerTokens): Promise<LedgerStepVerdict> {
    const daily = bucket === 'daily';
    const undo = mode === 'undo';
    const ymKey = String(scanDateStr).substring(0, 7);
    const token = ledgerEventToken(trashId, at, undo ? 'u' : 'd');
    const root = daily ? firebaseState.dbRefDailyRevenue : firebaseState.dbRefMonthlyRevenue;
    if (!firebaseState.fb || !firebaseState.db || !root) {
        return Promise.resolve({ state: 'failed' });
    }
    const ref: BackendReference<LedgerNode> = daily ? firebaseState.fb.ref(firebaseState.db, `zoew_daily_revenue_cod_dod/${scanDateStr}`) : root;
    const recordOf: (value: LedgerNode | null | undefined) => LedgerRecord = daily ? (value) => value as LedgerRecord
        : (value) => (value && typeof value === 'object' ? (value as LedgerMap)[ymKey] : null);
    const operationDb = firebaseState.db;
    const operationAuth = firebaseState.authGeneration;
    const current = () => operationDb === firebaseState.db && operationAuth === firebaseState.authGeneration;
    let verdict: LedgerStepVerdict | null = null;
    const update = (value: LedgerNode | null, op: string, ring: LedgerRing, keyed: boolean): LedgerNode | undefined => {
        verdict = null;
        const months: LedgerMap = !daily && value && typeof value === 'object' ? value as LedgerMap : {};
        const record = daily ? value as LedgerRecord : (months[ymKey] || null);
        if (!daily && ledgerMonthTrimmed(months, ymKey)) {
            verdict = { state: 'already', trimmed: true };
            return undefined;
        }
        const decision = ledgerEventDecision(daily, mode, record, trashId, at, prior, deductionPrior);
        if (decision.state !== 'apply') {
            verdict = decision;
            return undefined;
        }
        const size = undo && decision.entry ? decision.entry : amounts;
        if (!size) throw new TypeError('LEDGER_AMOUNTS_MISSING');
        const sign = decision.sign;
        const before = ledgerTotalsOf(record);
        const after = ledgerDeltaWithClamp(before, sign * ledgerNumber(size.cod), sign * ledgerNumber(size.dod), sign * ledgerNumber(size.count),
            daily ? 'Daily' : 'Monthly', daily ? scanDateStr : ymKey);
        const applied = ledgerAppliedDelta(before, after);
        let next: LedgerBucketView = ledgerCarryDed(record, after);
        let entry: LedgerDeductionInput | null = decision.entry || null;
        if (keyed) {
            if (undo && !decision.entry) throw new TypeError('LEDGER_UNDO_ENTRY_MISSING');
            entry = undo && decision.entry
                ? { at, cod: decision.entry.cod, dod: decision.entry.dod, count: decision.entry.count, back: true, undo: true }
                : { at, cod: -applied.cod, dod: -applied.dod, count: -applied.count };
            next = { ...next, ded: { ...(next.ded || {}), [trashId]: ledgerDedValue(entry) } };
        }
        verdict = { state: 'applied', before, after, entry };
        const tagged = ledgerTagged(next, token, ring);
        if (daily) return tagged;
        months[ymKey] = tagged;
        return ledgerLatestMonths(months);
    };
    const witness = (server: LedgerRecord, prior2: LedgerRecord): LedgerWitness => {
        const entry = ledgerDedOf(server, trashId);
        if (entry && entry.at === at && (!undo || (entry.back && entry.undo))) return 'applied';
        return ledgerOpWitness(server, prior2, token);
    };
    return runLedgerTransaction(ref, update, 3, recordOf, { token, witness, requireReceipt: true }, { kind: 'ledger-event', bucket, key: daily ? scanDateStr : ymKey, trashId, at, mode, amounts, prior, deductionPrior }).then((result) => {
        if (!current()) return { state: 'stale' };
        if (!verdict) return { state: 'failed' };
        if (verdict.state !== 'applied') return verdict;
        if (!result || !result.committed) return { state: 'failed' };
        ledgerMirrorStep(daily ? dataState.dailyRevenueData : dataState.monthlyRevenueData, daily ? scanDateStr : ymKey, token, verdict.before, verdict.after);
        return verdict;
    }, (error) => {
        if (!current()) return { state: 'stale' };
        if (/permission[_ ]denied/i.test(String((error && (error.code || error.message)) || error))) return { state: 'failed' };
        return { state: error && error.txOutcome === 'unknown' ? 'unknown' : 'failed' };
    });
}

export function ledgerZeroDelta(): LedgerServerDelta {
    return { cod: 0, dod: 0, count: 0 };
}

export function ledgerRejectionVerdict(error: { txOutcome?: unknown } | null | undefined): LedgerServerDelta | null {
    return error && error.txOutcome === 'unknown' ? { cod: 0, dod: 0, count: 0, unknown: true } : null;
}

export function ledgerMarkUnknown(total: LedgerServerDelta, unknown: unknown): LedgerServerDelta {
    return unknown ? { ...total, unknown: true } : total;
}

export function ledgerServerVerdict(serverPromise: PromiseLike<LedgerServerReply> | LedgerServerReply): Promise<LedgerServerDelta> {
    return Promise.resolve(serverPromise).then(
        (serverApplied) => serverApplied || ledgerZeroDelta(),
        (error) => ledgerRejectionVerdict(error) || ledgerZeroDelta()
    );
}

export function ledgerMemoryCompensationClaimed(applied: LedgerApplied | null | undefined) {
    if (!applied || typeof applied !== 'object') return false;
    if (applied.memoryCompensated) return true;
    applied.memoryCompensated = true;
    return false;
}

export function revertLedgerBucketOnServer(scanDateStr: string, bucket: string, serverPromise: PromiseLike<LedgerServerReply> | LedgerServerReply, operationCurrent?: OperationCurrent) {
    const operationDb = firebaseState.db;
    const operationAuth = firebaseState.authGeneration;
    return ledgerServerVerdict(serverPromise).then((d) => {
        if (operationDb !== firebaseState.db || operationAuth !== firebaseState.authGeneration || operationCurrent && !operationCurrent()) return null;
        if (!d || (!d.cod && !d.dod && !d.count)) return null;
        const ymKey = scanDateStr.substring(0, 7);
        return bucket === 'daily'
            ? commitDailyRevenueDelta(scanDateStr, -d.cod, -d.dod, -d.count, d, true)
            : commitMonthlyRevenueDelta(ymKey, -d.cod, -d.dod, -d.count, d, true);
    }, () => null);
}

export function revertRevenueLedgerDelta(applied: LedgerRevenueApplied | null | undefined) {
    if (!applied || !applied.scanDate) return null;
    if (typeof applied.isCurrent === 'function' && !applied.isCurrent()) return null;
    if (applied.compensation) return applied;
    const scanDate = applied.scanDate;
    const daily = applied.daily || { cod: 0, dod: 0, count: 0 };
    const monthly = applied.monthly || { cod: 0, dod: 0, count: 0 };
    if ((daily.cod || daily.dod || daily.count) && !ledgerMemoryCompensationClaimed(daily)) {
        applyLedgerBucketDelta(dataState.dailyRevenueData, applied.scanDate, -daily.cod, -daily.dod, -daily.count);
    }
    if ((monthly.cod || monthly.dod || monthly.count) && !ledgerMemoryCompensationClaimed(monthly)) {
        applyLedgerBucketDelta(dataState.monthlyRevenueData, applied.scanDate.substring(0, 7), -monthly.cod, -monthly.dod, -monthly.count);
    }
    const compensate = (bucket: string, server: Promise<LedgerServerReply> | undefined) => ledgerServerVerdict(server).then(async (original) => {
        if (!original || original.unknown || typeof applied.isCurrent === 'function' && !applied.isCurrent()) return false;
        if (!original.cod && !original.dod && !original.count) return true;
        const reversed = await revertLedgerBucketOnServer(scanDate, bucket, Promise.resolve(original), () => typeof applied.isCurrent !== 'function' || applied.isCurrent());
        return !!reversed && !reversed.unknown && (['cod', 'dod', 'count'] as const).every((key) => Math.abs((Number(reversed[key]) || 0) + (Number(original[key]) || 0)) < 0.005);
    }, () => false);
    applied.compensation = Promise.all([compensate('daily', applied.dailyServer), compensate('monthly', applied.monthlyServer)])
        .then((done) => done.every(Boolean), () => false);
    return applied;
}

export function correctRevenueLedgerToActual(scanDateStr: string, applied: LedgerRevenueApplied | null | undefined, actualCod: LedgerValue, actualDod: LedgerValue, actualCount: LedgerValue) {
    const operationDb = firebaseState.db;
    const operationAuth = firebaseState.authGeneration;
    const current = () => operationDb === firebaseState.db && operationAuth === firebaseState.authGeneration
        && !(applied && typeof applied.isCurrent === 'function' && !applied.isCurrent());
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const desired = { cod: ledgerNumber(actualCod), dod: ledgerNumber(actualDod), count: ledgerNumber(actualCount) };
    return Promise.all([
        ledgerServerVerdict(applied && applied.dailyServer),
        ledgerServerVerdict(applied && applied.monthlyServer)
    ]).then((initial) => {
        if (!current()) return { ok: false, stale: true, daily: initial[0], monthly: initial[1] };
        const daily = initial[0];
        const monthly = initial[1];
        if (daily.unknown || monthly.unknown) return { ok: false, stale: false, pending: true, daily, monthly };
        const dailyNeed = {
            cod: r2(desired.cod - daily.cod),
            dod: r2(desired.dod - daily.dod),
            count: desired.count - daily.count
        };
        const monthlyNeed = {
            cod: r2(desired.cod - monthly.cod),
            dod: r2(desired.dod - monthly.dod),
            count: desired.count - monthly.count
        };
        const dailyNeeded = !!(dailyNeed.cod || dailyNeed.dod || dailyNeed.count);
        const monthlyNeeded = !!(monthlyNeed.cod || monthlyNeed.dod || monthlyNeed.count);
        const dailyFix = dailyNeeded
            ? commitRevenueBucketDelta(scanDateStr, 'daily', dailyNeed.cod, dailyNeed.dod, dailyNeed.count).server
            : Promise.resolve(ledgerZeroDelta());
        const monthlyFix = monthlyNeeded
            ? commitRevenueBucketDelta(scanDateStr, 'monthly', monthlyNeed.cod, monthlyNeed.dod, monthlyNeed.count).server
            : Promise.resolve(ledgerZeroDelta());
        const dailyStatus = Promise.resolve(dailyFix).then(
            (value) => ({ ok: !dailyNeeded || value !== null, delta: value || ledgerZeroDelta() }),
            (error) => ({ ok: false, delta: ledgerRejectionVerdict(error) || ledgerZeroDelta() })
        );
        const monthlyStatus = Promise.resolve(monthlyFix).then(
            (value) => ({ delta: value || ledgerZeroDelta() }),
            (error) => ({ delta: ledgerRejectionVerdict(error) || ledgerZeroDelta() })
        );
        return Promise.all([dailyStatus, monthlyStatus]).then((fixed) => {
            if (!current()) return { ok: false, stale: true, daily: daily, monthly: monthly };
            const unknownOutcome = !!(daily.unknown || monthly.unknown || fixed[0].delta.unknown || fixed[1].delta.unknown);
            const dailyTotal = ledgerMarkUnknown({
                cod: r2(daily.cod + fixed[0].delta.cod),
                dod: r2(daily.dod + fixed[0].delta.dod),
                count: daily.count + fixed[0].delta.count
            }, daily.unknown || fixed[0].delta.unknown);
            const monthlyTotal = ledgerMarkUnknown({
                cod: r2(monthly.cod + fixed[1].delta.cod),
                dod: r2(monthly.dod + fixed[1].delta.dod),
                count: monthly.count + fixed[1].delta.count
            }, monthly.unknown || fixed[1].delta.unknown);
            if (unknownOutcome) return { ok: false, stale: false, pending: true, daily: dailyTotal, monthly: monthlyTotal };
            return ledgerServerVerdict(alignMonthlyLedgerToDaily(
                scanDateStr.substring(0, 7),
                Promise.resolve(dailyTotal),
                Promise.resolve(monthlyTotal),
                current
            )).then((alignedMonthly) => ({
                ok: fixed[0].ok
                    && !unknownOutcome && !alignedMonthly.unknown
                    && dailyTotal.cod === desired.cod
                    && dailyTotal.dod === desired.dod
                    && dailyTotal.count === desired.count
                    && dailyTotal.cod === alignedMonthly.cod
                    && dailyTotal.dod === alignedMonthly.dod
                    && dailyTotal.count === alignedMonthly.count,
                stale: false,
                daily: dailyTotal,
                monthly: alignedMonthly
            }));
        });
    });
}

export function correctDailyLedgerToActual(scanDateStr: string, actualCod: LedgerValue, actualDod: LedgerValue, actualCount: LedgerValue) {
    const operationDb = firebaseState.db;
    const operationAuth = firebaseState.authGeneration;
    const current = () => operationDb === firebaseState.db && operationAuth === firebaseState.authGeneration;
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const desired = { cod: ledgerNumber(actualCod), dod: ledgerNumber(actualDod), count: ledgerNumber(actualCount) };
    return ledgerServerVerdict(commitRevenueBucketDelta(scanDateStr, 'daily', desired.cod, desired.dod, desired.count).server).then((first) => {
        if (!current()) return { ok: false, stale: true, daily: first };
        if (first.unknown) return { ok: false, stale: false, pending: true, daily: first };
        const need = { cod: r2(desired.cod - first.cod), dod: r2(desired.dod - first.dod), count: desired.count - first.count };
        if (!need.cod && !need.dod && !need.count) return { ok: true, stale: false, daily: first };
        return ledgerServerVerdict(commitRevenueBucketDelta(scanDateStr, 'daily', need.cod, need.dod, need.count).server).then((fix) => {
            if (!current()) return { ok: false, stale: true, daily: first };
            const total = ledgerMarkUnknown({ cod: r2(first.cod + fix.cod), dod: r2(first.dod + fix.dod), count: first.count + fix.count }, fix.unknown);
            return {
                ok: !total.unknown && total.cod === desired.cod && total.dod === desired.dod && total.count === desired.count,
                stale: false, pending: !!total.unknown, daily: total
            };
        });
    });
}

export function alignMonthlyLedgerToDaily(ymKey: string, dailyServer: Promise<LedgerServerReply>, monthlyServer: Promise<LedgerServerReply>, operationCurrent?: OperationCurrent): Promise<LedgerServerDelta> {
    const operationDb = firebaseState.db;
    const operationAuth = firebaseState.authGeneration;
    const monthlyVerdict = ledgerServerVerdict(monthlyServer);
    return Promise.all([ledgerServerVerdict(dailyServer), monthlyVerdict]).then((verdicts) => {
        const dailyApplied = verdicts[0];
        const monthlyApplied = verdicts[1];
        if (operationDb !== firebaseState.db || operationAuth !== firebaseState.authGeneration || operationCurrent && !operationCurrent()) return monthlyApplied;
        if (dailyApplied.unknown || monthlyApplied.unknown) return ledgerMarkUnknown(monthlyApplied, true);
        const cod = Math.round((dailyApplied.cod - monthlyApplied.cod) * 100) / 100;
        const dod = Math.round((dailyApplied.dod - monthlyApplied.dod) * 100) / 100;
        const count = dailyApplied.count - monthlyApplied.count;
        if (!cod && !dod && !count) return monthlyApplied;
        return ledgerServerVerdict(commitMonthlyRevenueDelta(ymKey, cod, dod, count, null, true)).then((fix) => ledgerMarkUnknown({
            cod: Math.round((monthlyApplied.cod + fix.cod) * 100) / 100,
            dod: Math.round((monthlyApplied.dod + fix.dod) * 100) / 100,
            count: monthlyApplied.count + fix.count
        }, monthlyApplied.unknown || fix.unknown || !!operationCurrent && !operationCurrent()), () => monthlyApplied);
    }).catch(() => monthlyVerdict);
}

export function ledgerDeltaCompanion(itemId: unknown, code: unknown, cod?: unknown, dod?: unknown, priorCod?: unknown, priorDod?: unknown, createdAt?: unknown): LedgerCompanion | null {
    if (!itemId || !/^[a-zA-Z0-9_-]+$/.test(String(itemId)) || !code) return null;
    const companion: LedgerCompanion = { path: 'zoew_scan_history_cod_dod/' + itemId, code: String(code) };
    if (typeof cod === 'number' && isFinite(cod)) companion.wantCod = cod;
    if (typeof dod === 'number' && isFinite(dod)) companion.wantDod = dod;
    if (typeof priorCod === 'number' && isFinite(priorCod)) companion.priorCod = priorCod;
    if (typeof priorDod === 'number' && isFinite(priorDod)) companion.priorDod = priorDod;
    if (typeof createdAt === 'number' && isFinite(createdAt) && createdAt > 0) companion.createdAt = createdAt;
    return companion;
}

export function ledgerCompanionCopyState(roots: unknown, companion: LedgerCompanion | null | undefined) {
    if (!companion || !(Number(companion.createdAt) > 0) || !Array.isArray(roots)) return 'absent';
    const createdAt = Number(companion.createdAt);
    for (const root of roots) {
        if (!root || typeof root !== 'object') continue;
        for (const id of Object.keys(root)) {
            const node = root[id];
            const list = node && typeof node === 'object' ? node.barcodes : null;
            const barcodes: ParcelBarcode[] = Array.isArray(list) ? list : list && typeof list === 'object' ? Object.keys(list).map((k) => (list as Record<string, ParcelBarcode>)[k]) : [];
            const copy = barcodes.find((b) => b && b.code === companion.code && Number(b.createdAt) === createdAt);
            if (copy) return ledgerCompanionState({ barcodes: [copy] }, companion);
        }
    }
    return 'absent';
}

export function ledgerCompanionState(item: unknown, companion: LedgerCompanion) {
    const list = item && typeof item === 'object' ? (item as LedgerCompanionItem).barcodes : null;
    const barcodes: ParcelBarcode[] = Array.isArray(list) ? list : list && typeof list === 'object' ? Object.keys(list).map((k) => (list as Record<string, ParcelBarcode>)[k]) : [];
    const createdAt = Number(companion && companion.createdAt);
    const found = barcodes.find((b) => b && b.code === companion.code && (!(createdAt > 0) || Number(b.createdAt) === createdAt)) || null;
    if (!found) return 'absent';
    const near = (actual: LedgerValue, expected: unknown) => typeof expected !== 'number' || Math.abs((parseFloat(actual) || 0) - expected) < 0.005;
    if (near(found.cod, companion.wantCod) && near(found.dod, companion.wantDod)) return 'holds';
    if (typeof companion.priorCod === 'number' && near(found.cod, companion.priorCod) && near(found.dod, companion.priorDod)) return 'prior';
    return 'unknown';
}

export function ledgerDeltaIntent(bucket: string, key: string, cod: LedgerValue, dod: LedgerValue, count: LedgerValue, companion?: LedgerCompanion | null) {
    const intent: LedgerSendIntent = { kind: 'revenue-delta', bucket, key, cod, dod, count };
    if (companion && typeof companion === 'object' && companion.path && companion.code) intent.companion = companion;
    return intent;
}

function captureLedgerSession() {
    const operationDb = firebaseState.db;
    const operationAuth = firebaseState.authGeneration;
    return () => firebaseState.db === operationDb && firebaseState.authGeneration === operationAuth;
}

export function commitDailyRevenueDelta(scanDateStr: string, codToAdd: LedgerValue, dodToAdd: LedgerValue, countToAdd: LedgerValue, appliedDelta: LedgerApplied | null | undefined,
    serverOnly?: boolean, companion?: LedgerCompanion | null): Promise<LedgerServerDelta | null> {
    const operationIsCurrent = captureLedgerSession();
    const applied = appliedDelta || { cod: ledgerNumber(codToAdd), dod: ledgerNumber(dodToAdd), count: ledgerNumber(countToAdd) };
    const recordRef = serverOnly ? null : dataState.dailyRevenueData[scanDateStr];
    const rollbackMemory = () => {
        if (operationIsCurrent() && recordRef && dataState.dailyRevenueData[scanDateStr] === recordRef && !ledgerMemoryCompensationClaimed(applied)) {
            revertLedgerRecordInMemory(recordRef, applied);
            refreshCurrentHistoryView();
        }
    };
    if (!firebaseState.dbRefDailyRevenue) {
        rollbackMemory();
        return Promise.resolve(null);
    }
    const sdk = firebaseState.fb;
    const operationDb = firebaseState.db;
    if (!sdk || !operationDb) throw new TypeError('LEDGER_BACKEND_MISSING');
    const dateRef = sdk.ref(operationDb, `zoew_daily_revenue_cod_dod/${scanDateStr}`);
    let serverBefore: LedgerTotals | null = null;
    let serverAfter: LedgerTotals | null = null;
    return runLedgerTransaction(dateRef, (current, op, ring) => {
        serverBefore = {
            codDollar: parseFloat(current && current.codDollar) || 0,
            dodDollar: parseFloat(current && current.dodDollar) || 0,
            totalCount: parseFloat(current && current.totalCount) || 0
        };
        serverAfter = ledgerCarryDed(current, ledgerDeltaWithClamp(serverBefore, codToAdd, dodToAdd, countToAdd, 'Daily', scanDateStr));
        return ledgerTagged(serverAfter, op, ring);
    }, 3, (value) => value, null, ledgerDeltaIntent('daily', scanDateStr, codToAdd, dodToAdd, countToAdd, companion)).then((result) => {
        if (result && result.committed && result.txAppliedDelta) return result.txAppliedDelta;
        if (!result || !result.committed || !serverBefore || !serverAfter) {
            rollbackMemory();
            if (operationIsCurrent()) showToast("⚠️ បរាជ័យក្នុងការ Save Daily Revenue!");
            return null;
        }
        return ledgerAppliedDelta(serverBefore, serverAfter);
    }, (error) => {
        rollbackMemory();
        if (operationIsCurrent()) showToast("⚠️ បរាជ័យក្នុងការ Save Daily Revenue!");
        return ledgerRejectionVerdict(error);
    });
}

export function commitMonthlyRevenueDelta(ymKey: string, codToAdd: LedgerValue, dodToAdd: LedgerValue, countToAdd: LedgerValue, appliedDelta: LedgerApplied | null | undefined,
    serverOnly?: boolean, companion?: LedgerCompanion | null): Promise<LedgerServerDelta | null> {
    const operationIsCurrent = captureLedgerSession();
    const applied = appliedDelta || { cod: ledgerNumber(codToAdd), dod: ledgerNumber(dodToAdd), count: ledgerNumber(countToAdd) };
    const recordRef = serverOnly ? null : dataState.monthlyRevenueData[ymKey];
    const rollbackMemory = () => {
        if (operationIsCurrent() && recordRef && dataState.monthlyRevenueData[ymKey] === recordRef && !ledgerMemoryCompensationClaimed(applied)) {
            revertLedgerRecordInMemory(recordRef, applied);
        }
    };
    if (!firebaseState.dbRefMonthlyRevenue) {
        rollbackMemory();
        return Promise.resolve(null);
    }
    let serverBefore: LedgerTotals | null = null;
    let serverAfter: LedgerTotals | null = null;
    return runLedgerTransaction(firebaseState.dbRefMonthlyRevenue, (current, op, ring) => {
        const months = (current && typeof current === 'object') ? current : {};
        const existing = months[ymKey] || {};
        serverBefore = {
            codDollar: parseFloat(existing.codDollar) || 0,
            dodDollar: parseFloat(existing.dodDollar) || 0,
            totalCount: parseFloat(existing.totalCount) || 0
        };
        serverAfter = ledgerDeltaWithClamp(serverBefore, codToAdd, dodToAdd, countToAdd, 'Monthly', ymKey);
        months[ymKey] = ledgerTagged(ledgerCarryDed(existing, serverAfter), op, ring);
        return ledgerLatestMonths(months);
    }, 3, (value) => (value && typeof value === 'object' ? value[ymKey] : null), null, ledgerDeltaIntent('monthly', ymKey, codToAdd, dodToAdd, countToAdd, companion)).then((result) => {
        if (result && result.committed && result.txAppliedDelta) return result.txAppliedDelta;
        if (!result || !result.committed || !serverBefore || !serverAfter) {
            rollbackMemory();
            if (operationIsCurrent()) showToast("⚠️ បរាជ័យក្នុងការ Save Monthly Revenue!");
            return null;
        }
        const storedMonths = result.snapshot ? result.snapshot.val() : null;
        const storedMonth = (storedMonths && typeof storedMonths === 'object') ? storedMonths[ymKey] : null;
        if (!storedMonth || typeof storedMonth !== 'object') return ledgerZeroDelta();
        return ledgerAppliedDelta(serverBefore, storedMonth);
    }, (error) => {
        rollbackMemory();
        if (operationIsCurrent()) showToast("⚠️ បរាជ័យក្នុងការ Save Monthly Revenue!");
        return ledgerRejectionVerdict(error);
    });
}

export const LEDGER_COMPANION_RULES = Object.freeze({ state: ledgerCompanionState, copy: ledgerCompanionCopyState, witness: ledgerJournalWitness, update: ledgerJournalUpdate, superseded: ledgerJournalSuperseded });
