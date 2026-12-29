import { isValidKey, nameCompare } from '../core/rtdb-key';
export { INVALID_KEY_RE, isValidKey, nameCompare, tryParseInt, utf8Length } from '../core/rtdb-key';
import { REGISTRY_RELEASES_ROOT, registryPurgeRowOps } from '../domain/registry-purge-proof';
import { docsCacheRecordIsValid } from './supabase-docs-cache';
import type { CachedDocs } from './supabase-docs-cache';
import { WRITE_JOURNAL_MAX_BYTES } from './write-journal';
import { createWriteSlot, writeSlotPriority } from './supabase-write-slot';
export { SB_WRITE_SLOT_AGING_MS } from './supabase-write-slot';
import { createServerClock } from './supabase-server-clock';
export { SB_CLOCK_SKEW_WARN_MS, SB_SERVER_NOW_FRESH_MS } from './supabase-server-clock';
import { createDocsCacheLink } from './supabase-docs-cache-link';
export { SB_DOCS_CACHE_FIRST_SAVE_MS, SB_DOCS_CACHE_LOAD_MAX_MS, SB_DOCS_CACHE_MIN_INTERVAL_MS } from './supabase-docs-cache-link';
import { createRealtimeLink } from './supabase-realtime-link';
import { createBatchRpc } from './supabase-batch-rpc';
import { createPickupResetRpc } from './supabase-pickup-reset-rpc';
import { runTransaction } from './supabase-transaction';
import { createRecoveryState, recoverWrites } from './supabase-write-recovery';
import type { BackendSnapshot, BackendTransactionResult } from './backend-types';
import type { TransactionUpdater } from './supabase-transaction';
import type { LedgerJournalIntent } from '../domain/ledger';
import type { RegistryPurgeIntent } from '../domain/registry-purge-proof';
import type { PendingWrite, SbFailure, SbNode, SbOp, SbTree, SupabaseDatabase, SupabaseDatabaseOptions, SupabaseHooks, SupabaseReference, SupabaseReplyDoc, SupabaseRules, SupabaseTransport, SupabaseWriteReply } from './supabase-types';
import type { WriteJournalIntent, WriteJournalRow } from './write-journal';

type Timer = ReturnType<typeof setTimeout>;
type DocEntry = { v: SbNode; s: number };
type DocMap = Map<string, DocEntry>;
type GetDoc = (root: string, key: string | null) => SbNode;
type Settle = (value: unknown) => void;
type SyncWaiter = { resolve: () => void; reject: (error: unknown) => void };
type SnapshotCallback = (snapshot: BackendSnapshot) => void;
type Listener = { ref: SnapshotReference; path: string[]; range: SbRange | null; cb: SnapshotCallback; errCb?: (error: Error) => void; fired: boolean; last: SbNode; cancelled: boolean };
type InfoListener = { ref: SnapshotReference; path: string[]; cb: SnapshotCallback; errCb?: (error: Error) => void; kind: 'connected' | 'offset'; fired: boolean; last: string | null };
type QueuedWrite = PendingWrite & { scope: string; topic: string; path: string[]; purge: boolean; opId: string; epoch: number; lostAttempts: number; journalRow?: WriteJournalRow; uncertain?: boolean; sentAfter?: number };
type PullPatch = { p: string[]; v: SbNode };
type PullRow = { r: string; k: string; v?: SbNode; s: number; d?: PullPatch[] };
type PullReply = { rows: PullRow[]; seq: number; head?: number | null; reset?: boolean; more?: boolean; tenant?: string };
type AppliedReply = { docs?: SupabaseReplyDoc[]; replayed?: unknown; seq?: unknown; startSeq?: unknown };
type ReadReply = { docs: SupabaseReplyDoc[] } | null | undefined;
type WriteReply = NonNullable<SupabaseWriteReply> & { replayed?: boolean };
type PurgeProof = { outcome: string; proof?: string; [key: string]: unknown };
type PurgeReply = { ok: boolean; seq: number; now: number; replayed?: boolean; docs: SupabaseReplyDoc[]; purge: PurgeProof };
type LedgerRules = NonNullable<SupabaseRules['ledgerCompanion']>;
type PurgeRules = NonNullable<SupabaseRules['registryPurge']>;
type Journal = NonNullable<SupabaseRules['writeJournal']>;

type SbNodeLike = SbNode | undefined;
type SnapshotReference = { _db?: unknown; _path?: string[]; key?: string | null } | null | undefined;
type SbRange = { start: string | null; endBefore: string | null };
export { SB_REALTIME_RETRY_STEPS_MS, SB_SELF_ECHO_GRACE_MS } from './supabase-realtime-link';

export const INVALID_PATH_RE = /[[\].#$\u0000-\u001F\u007F]/;
const ARRAY_KEY_RE = /^(0|[1-9]\d*)$/;
const MAX_DEPTH = 32;

export const SB_RPC_TIMEOUT_MS = 20000;
export const SB_SERVER_SAMPLE_MAX_RTT_MS = SB_RPC_TIMEOUT_MS;
export const SB_TX_MAX_RETRIES = 25;
export const SB_RETRY_STEPS_MS = [1000, 2000, 4000, 8000, 15000, 30000];
export const SB_POLL_REALTIME_MS = 300000;
export const SB_POLL_FALLBACK_MS = 30000;
export const SB_PULL_PAGE = 2000;
export const SB_PULL_MAX_RESTARTS = 2;
export const SB_OPS_PER_WRITE = 500;
export const SB_OP_REPLAY_SAFE_MS = 24 * 60 * 60 * 1000;
export const SB_WRITE_LOCK_PREFIX = 'zoew-sb-write:';

export const SB_REPLAY_REFUSAL_PROOFS = Object.freeze([
    { code: '42501', message: 'permission_denied', detail: null },
    { code: '22023', message: 'quota_exceeded', detail: 'bytes' },
    { code: '22023', message: 'invalid_path', detail: '' },
    { code: '22023', message: 'invalid_op', detail: 'overlap' },
    { code: '22023', message: 'invalid_data', detail: 'root' },
    { code: '22023', message: 'invalid_data', detail: 'depth' },
    { code: '22023', message: 'invalid_data', detail: 'number' },
    { code: '22023', message: 'invalid_data', detail: 'key' }
].map((proof) => Object.freeze(proof)));

export function sbReplayRefusalProvesUnsent(error: unknown): error is SbRpcError {
    return error instanceof SbRpcError && SB_REPLAY_REFUSAL_PROOFS.some((proof) => proof.code === error.code && proof.message === error.message
        && (proof.detail === null || proof.detail === (error.detail || '')));
}

export const SB_PURGE_REFUSAL_PROOFS = Object.freeze([
    { code: 'PT409', message: 'purge-source-conflict' }
].map((proof) => Object.freeze(proof)));

export function sbPurgeRefusalProvesUnsent(error: unknown): error is SbRpcError {
    return error instanceof SbRpcError && SB_PURGE_REFUSAL_PROOFS.some((proof) => proof.code === error.code && proof.message === error.message);
}

const sbLedgerTagged = (value: SbNodeLike) => !!value && typeof value === 'object' && !Array.isArray(value) && typeof value.op === 'string';

const sbLedgerIntent = (intent: { companion?: unknown; kind?: unknown } | null | undefined) => !!intent && typeof intent === 'object' && (!!intent.companion || intent.kind === 'revenue-delta' || intent.kind === 'ledger-event');

const sbLedgerBody = (record: SbNodeLike): SbNode => {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return record === undefined ? null : record;
    const body = { ...record };
    delete body.op;
    delete body.ops;
    return body;
};

const sbMonthMoved = (base: SbNodeLike, next: SbNodeLike) => canonicalJson(sbLedgerBody(next))
    !== canonicalJson(sbLedgerBody(base === undefined || base === null ? { codDollar: 0, dodDollar: 0, totalCount: 0 } : base));

export function sbPlainCasRow(row: { intent?: unknown; ops: SbOp[] } | null | undefined) {
    return !!row && !row.intent && Array.isArray(row.ops) && row.ops.length > 0 && row.ops.every((op) => op && op.k === 'cas'
        && (!sbLedgerTagged(op.v) || !!op.x && typeof op.x === 'object' && !Array.isArray(op.x) && !sbMonthMoved(op.x, op.v))
        && !(Array.isArray(op.p) && op.p.length === 1 && op.p[0] === 'zoew_monthly_revenue_cod_dod'
            && op.v && typeof op.v === 'object' && Object.keys(op.v).some((month) => sbLedgerTagged((op.v as SbTree)[month]))
            && Object.keys(op.v).some((month) => sbMonthMoved(op.x && typeof op.x === 'object' ? op.x[month] : null, (op.v as SbTree)[month]))));
}

export class SbNetworkError extends Error {
    unsent: boolean | undefined;
    constructor(message?: string, unsent = false) {
        super(message);
        this.name = 'SbNetworkError';
        if (unsent) this.unsent = true;
    }
}

export class SbRpcError extends Error {
    code: string;
    status: number;
    detail: string;
    constructor(message?: string, code?: string | null, status?: number | null, detail?: string | null) {
        super(message);
        this.name = 'SbRpcError';
        this.code = code || '';
        this.status = status || 0;
        this.detail = detail || '';
    }
}

export class SbIncrement {
    delta: number;
    constructor(delta: number) {
        this.delta = delta;
    }
}

export function parsePath(path: unknown): string[] {
    if (path === undefined || path === null || path === '') return [];
    if (typeof path !== 'string') throw new Error('Invalid path: expected a string');
    if (INVALID_PATH_RE.test(path)) throw new Error('Invalid path "' + path + '": paths must not contain ".", "#", "$", "[", or "]"');
    return path.split('/').filter((s) => s.length > 0);
}

export function describe(path: readonly string[]) {
    return '/' + path.join('/');
}

export function toCanonical(value: unknown, where: string, depth?: number): SbNode {
    const level = depth || 0;
    if (level > MAX_DEPTH) throw new Error('Value at ' + where + ' is nested too deeply');
    if (value === null) return null;
    if (value === undefined) throw new Error('Value contains undefined in property \'' + where + '\'');
    if (value instanceof SbIncrement) throw new Error('increment() is only valid at the write location: ' + where);
    const kind = typeof value;
    if (kind === 'number') {
        if (!Number.isFinite(value)) throw new Error('Value contains NaN or Infinity in property \'' + where + '\'');
        return value as number || 0;
    }
    if (kind === 'string' || kind === 'boolean') return value as string | boolean;
    if (kind !== 'object') throw new Error('Value contains a ' + kind + ' in property \'' + where + '\'');
    const out = Object.create(null);
    for (const key of Object.keys(value)) {
        if (!isValidKey(key)) throw new Error('Invalid key "' + key + '" in property \'' + where + '\'');
        const child = toCanonical((value as Record<string, unknown>)[key], where + '/' + key, level + 1);
        if (child !== null) out[key] = child;
    }
    return Object.keys(out).length ? out : null;
}

export function exportVal(node: SbNodeLike): unknown {
    if (node === null || typeof node !== 'object') return node === undefined ? null : node;
    const keys = Object.keys(node).sort(nameCompare);
    const obj: Record<string, unknown> = {};
    let numKeys = 0;
    let maxKey = 0;
    let allIntegerKeys = true;
    for (const key of keys) {
        const child = exportVal(node[key]);
        if (key === '__proto__') Object.defineProperty(obj, key, { value: child, enumerable: true, writable: true, configurable: true });
        else obj[key] = child;
        numKeys++;
        if (allIntegerKeys && ARRAY_KEY_RE.test(key)) maxKey = Math.max(maxKey, Number(key));
        else allIntegerKeys = false;
    }
    if (allIntegerKeys && maxKey < 2 * numKeys) {
        const array: unknown[] = [];
        for (const key in obj) (array as unknown as Record<string, unknown>)[key] = obj[key];
        return array;
    }
    return obj;
}

export function canonicalJson(node: unknown): string {
    if (node === null || typeof node !== 'object') return JSON.stringify(node === undefined ? null : node);
    const keys = Object.keys(node).sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson((node as Record<string, unknown>)[k])).join(',') + '}';
}

export function getAt(node: SbNodeLike, segs: readonly string[]): SbNode {
    let cur = node;
    for (const s of segs) {
        if (cur === null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, s)) return null;
        cur = cur[s];
    }
    return cur === undefined ? null : cur;
}

export function setAt(node: SbNodeLike, segs: readonly string[], value: SbNode): SbNode {
    if (!segs.length) return value;
    const base = node !== null && typeof node === 'object' ? Object.assign(Object.create(null), node) : Object.create(null);
    const child = setAt(base[segs[0]] === undefined ? null : base[segs[0]], segs.slice(1), value);
    if (child === null) delete base[segs[0]];
    else base[segs[0]] = child;
    return Object.keys(base).length ? base : null;
}

function sameDocNode(a: SbNodeLike, b: SbNodeLike): boolean {
    if (a === b) return true;
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => sameDocNode(a[key], b[key]));
}

export function cloneCanonical<T>(node: T): T {
    return node === null || typeof node !== 'object' ? node : JSON.parse(JSON.stringify(node));
}

export function firebaseLikeError(code: string, path: readonly string[], reason?: string): SbFailure {
    const text = code === 'permission_denied' ? 'Client doesn\'t have permission to access the desired data.'
        : code === 'disconnect' ? 'The transaction was interrupted by a lost connection.'
            : (reason || 'Unknown Error');
    const err = new Error(code + ' at ' + describe(path) + ': ' + text) as SbFailure;
    err.code = code.toUpperCase();
    return err;
}

export function disconnectError(): SbFailure {
    const err = new Error('disconnect') as SbFailure;
    err.code = 'DISCONNECT';
    return err;
}

export function newOpId() {
    const bytes = new Uint8Array(18);
    try {
        crypto.getRandomValues(bytes);
    } catch (e) {
        for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    let out = 'w';
    bytes.forEach((b) => { out += alphabet[b & 63]; });
    return out;
}

export function delay(ms: number): Promise<unknown> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export class SbSnapshot<T = unknown> {
    ref: SbRef | null;
    key: string | null;
    _node: SbNode;
    serverClockSample: ZoeServerTimeSample | null | undefined;
    constructor(ref: SnapshotReference, node: SbNodeLike) {
        this.ref = ref as SbRef | null;
        this.key = ref ? ref.key as string | null : null;
        this._node = node === undefined ? null : node;
    }
    val(): T | null {
        return exportVal(this._node) as T | null;
    }
    exportVal() {
        return this.val();
    }
    toJSON() {
        return this.val();
    }
    exists() {
        return this._node !== null;
    }
    child(path: string) {
        const segs = parsePath(path);
        return new SbSnapshot(this.ref ? this.ref.child(path) : null, getAt(this._node, segs));
    }
    hasChild(path: string) {
        return getAt(this._node, parsePath(path)) !== null;
    }
    hasChildren() {
        return this._node !== null && typeof this._node === 'object';
    }
    numChildren() {
        return this._node !== null && typeof this._node === 'object' ? Object.keys(this._node).length : 0;
    }
    size() {
        return this.numChildren();
    }
    forEach(cb: (child: SbSnapshot) => boolean | void) {
        if (this._node === null || typeof this._node !== 'object') return false;
        for (const key of Object.keys(this._node).sort(nameCompare)) {
            if (cb(new SbSnapshot(this.ref ? this.ref.child(key) : null, this._node[key])) === true) return true;
        }
        return false;
    }
}

class SbQueryConstraint {
    type: string;
    value: string | null;
    constructor(type: string, value: string | null) {
        this.type = type;
        this.value = value;
    }
}

export function sbOrderByKey() {
    return new SbQueryConstraint('orderByKey', null);
}

export function sbStartAt(value: string) {
    return new SbQueryConstraint('startAt', value);
}

export function sbEndBefore(value: string) {
    return new SbQueryConstraint('endBefore', value);
}

class SbQuery {
    _db: unknown;
    _path: string[];
    _start: string | null;
    _endBefore: string | null;
    ref: SbRef;
    constructor(ref: SbRef, start: string | null, endBefore: string | null) {
        this._db = ref._db;
        this._path = ref._path;
        this._start = start;
        this._endBefore = endBefore;
        this.ref = ref;
    }
    get key() {
        return this.ref.key;
    }
    toString() {
        return this.ref.toString();
    }
}

export function sbQuery(ref: unknown, ...constraints: unknown[]) {
    if (!(ref instanceof SbRef)) throw new Error('query() expects a database reference');
    if (ref._path[0] === '.info') throw new Error('query() on ' + describe(ref._path) + ' is not supported');
    let ordered = false;
    let start = null;
    let endBefore = null;
    for (const constraint of constraints) {
        if (!(constraint instanceof SbQueryConstraint)) throw new Error('query() received an unsupported constraint');
        if (constraint.type === 'orderByKey') {
            if (ordered) throw new Error('query() can only order by key once');
            ordered = true;
        } else if (typeof constraint.value !== 'string' || !constraint.value.length) {
            throw new Error(constraint.type + '() with orderByKey() expects a non-empty string key');
        } else if (constraint.type === 'startAt') {
            if (start !== null) throw new Error('startAt() can only be set once');
            start = constraint.value;
        } else if (constraint.type === 'endBefore') {
            if (endBefore !== null) throw new Error('endBefore() can only be set once');
            endBefore = constraint.value;
        }
    }
    if (!ordered && (start !== null || endBefore !== null)) throw new Error('query() bounds require orderByKey()');
    return new SbQuery(ref, start, endBefore);
}

function sbQueryRange(ref: unknown): SbRange | null {
    return ref instanceof SbQuery ? { start: ref._start, endBefore: ref._endBefore } : null;
}

function sbRangeNode(node: SbNode, range: SbRange | null): SbNode {
    if (!range) return node;
    if (node === null || typeof node !== 'object') return null;
    const out = Object.create(null);
    let kept = 0;
    for (const key of Object.keys(node)) {
        if (range.start !== null && nameCompare(key, range.start) < 0) continue;
        if (range.endBefore !== null && nameCompare(key, range.endBefore) >= 0) continue;
        out[key] = node[key];
        kept++;
    }
    return kept ? out : null;
}

class SbRef {
    _db: SupabaseDatabase;
    _path: string[];
    key: string | null;
    constructor(db: SupabaseDatabase, path: string[]) {
        this._db = db;
        this._path = path;
        this.key = path.length ? path[path.length - 1] : null;
    }
    get parent(): SbRef | null {
        return this._path.length ? new SbRef(this._db, this._path.slice(0, -1)) : null;
    }
    get root(): SbRef {
        return new SbRef(this._db, []);
    }
    child(path: string): SbRef {
        if (typeof path !== 'string' || !path.length) throw new Error('Invalid path "' + path + '": paths must be non-empty strings');
        return new SbRef(this._db, this._path.concat(parsePath(path)));
    }
    toString() {
        return 'supabase:' + describe(this._path);
    }
    isEqual(other: { _db?: unknown; _path: string[] } | null | undefined): boolean {
        return !!other && other._db === this._db && describe(other._path) === describe(this._path);
    }
}

function docKey(root: string, key: string) {
    return root + '/' + key;
}

export function opDocKeys(op: Pick<SbOp, 'p'>) {
    if (op.p.length === 1) return ['#' + op.p[0]];
    return [docKey(op.p[0], op.p[1])];
}

function keysOverlap(a: readonly string[], b: readonly string[]) {
    for (const x of a) {
        for (const y of b) {
            if (x === y) return true;
            if (x[0] === '#' && y.startsWith(x.slice(1) + '/')) return true;
            if (y[0] === '#' && x.startsWith(y.slice(1) + '/')) return true;
            if (x[0] === '#' && y[0] === '#' && x === y) return true;
        }
    }
    return false;
}

function applyOpsToDocs(getDoc: (root: string, key: string | null) => SbNode, ops: readonly SbOp[]) {
    const touched = new Map<string, SbNode>();
    const docOf = (root: string, key: string): SbNode => {
        const k = docKey(root, key);
        return touched.has(k) ? touched.get(k) as SbNode : getDoc(root, key);
    };
    for (const op of ops) {
        const root = op.p[0];
        if (op.p.length === 1) {
            for (const key of Object.keys(getDoc(root, null) || {})) touched.set(docKey(root, key), null);
            for (const k of Array.from(touched.keys())) {
                if (k.startsWith(root + '/')) touched.set(k, null);
            }
            if (op.v && typeof op.v === 'object') {
                for (const key of Object.keys(op.v)) touched.set(docKey(root, key), op.v[key]);
            }
            continue;
        }
        const key = op.p[1];
        const sub = op.p.slice(2);
        const doc = docOf(root, key);
        if (op.k === 'inc') {
            const cur = getAt(doc, sub);
            touched.set(docKey(root, key), setAt(doc, sub, (typeof cur === 'number' ? cur : 0) + op.d));
        } else {
            touched.set(docKey(root, key), setAt(doc, sub, op.v));
        }
    }
    return touched;
}

export function createSupabaseDatabase(transport: SupabaseTransport, hooks: SupabaseHooks, options?: SupabaseDatabaseOptions | null): SupabaseDatabase {
    const opt: SupabaseDatabaseOptions = options || {};
    const writeSessionWitness = () => {
        if (typeof hooks.writeSessionWitness !== 'function') return () => true;
        try {
            const witness = hooks.writeSessionWitness();
            return () => { try { return typeof witness === 'function' && witness() === true; } catch (error) { return false; } };
        } catch (error) { return () => false; }
    };
    const writeSessionCurrent = () => writeSessionWitness()();
    const rpcTimeoutMs = opt.rpcTimeoutMs || SB_RPC_TIMEOUT_MS;
    const retrySteps = opt.retryStepsMs || SB_RETRY_STEPS_MS;
    const pollFallbackMs = opt.pollFallbackMs || SB_POLL_FALLBACK_MS;
    const pullPage = opt.pullPage || SB_PULL_PAGE;
    let deltaPull = opt.deltaPull === true;
    const writeJournal = opt.writeJournal || null;
    const liveWriteIds = new Set<string>();
    const writeLocks = new Map<string, () => void | Promise<void>>();
    const webLocks = () => (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function' ? navigator.locks : null);
    const holdWrite = (opId: string) => {
        liveWriteIds.add(opId);
        const locks = webLocks();
        if (!locks || writeLocks.has(opId)) return;
        let release: (() => void) | undefined;
        const held = new Promise<void>((resolve) => { release = resolve; });
        let granted = false;
        return new Promise<void>((resolve, reject) => {
            writeLocks.set(opId, () => { (release as () => void)(); if (!granted) reject(disconnectError()); });
            try {
                locks.request(SB_WRITE_LOCK_PREFIX + opId, () => {
                    if (closed || !liveWriteIds.has(opId)) { reject(disconnectError()); return; }
                    granted = true;
                    resolve();
                    return held;
                }).catch(reject);
            } catch (error) { reject(error); }
        }).catch(() => {
            dropWrite(opId);
            throw Object.assign(firebaseLikeError('write_lock_unavailable', []), { txOutcome: 'not-applied', noRetry: true });
        });
    };
    const dropWrite = (opId: string) => {
        liveWriteIds.delete(opId);
        const release = writeLocks.get(opId);
        if (!release) return;
        writeLocks.delete(opId);
        return release();
    };
    const claimRow = async (opId: string) => {
        if (liveWriteIds.has(opId)) return false;
        const locks = webLocks();
        if (!locks) {
            liveWriteIds.add(opId);
            return true;
        }
        let release: (() => void) | undefined;
        const held = new Promise<void>((resolve) => { release = resolve; });
        let released: Promise<void>;
        const granted = await new Promise<boolean>((resolve, reject) => {
            try {
                released = locks.request(SB_WRITE_LOCK_PREFIX + opId, { ifAvailable: true }, (lock) => { resolve(!!lock); return lock ? held : undefined; })
                    .then(() => {}, (error) => { reject(error); });
            } catch (e) { reject(e); }
        });
        if (!granted) return false;
        if (liveWriteIds.has(opId)) { (release as unknown as () => void)(); return false; }
        liveWriteIds.add(opId);
        writeLocks.set(opId, () => { (release as () => void)(); return released; });
        return true;
    };
    const recovery = createRecoveryState(hooks);
    const cancelJournalRow = (row: WriteJournalRow | null | undefined) => {
        if (!writeJournal || !row || row.discarded === true) return true;
        try { if (writeJournal.remove(row.scope, row.topic, row.opId)) return true; }
        catch (e) { hooks.onListenerError(e); }
        try { return writeJournal.put(Object.assign({}, row, { stage: 'unresolved', discarded: true })) === true; }
        catch (e) { hooks.onListenerError(e); return false; }
    };
    const server = new Map<string, DocMap>();
    const listeners = new Set<Listener>();
    const infoListeners = new Set<InfoListener>();
    const pending: PendingWrite[] = [];
    let cursor = 0;
    let pullFullHead: number | null = null;
    let serverTenant: string | null = null;
    let sessionEpoch = 0;
    let authScope: string | null = null;
    let ready = false;
    let pullStage: Map<string, DocMap> | null = null;
    let pullStageAbove = 0;
    let pullStageFrom = 0;
    const answeredSeqs = new Map<string, number | undefined>();
    let syncing = false;
    let wantSync = false;
    const syncWaiters: SyncWaiter[] = [];
    let activeSyncBatch: SyncWaiter[] = [];
    const settleSyncBatch = (batch: SyncWaiter[], error?: unknown) => {
        for (const waiter of batch) {
            if (error) waiter.reject(error);
            else waiter.resolve();
        }
    };
    const rejectAllSyncWaiters = (error: unknown) => {
        settleSyncBatch(activeSyncBatch.splice(0), error);
        settleSyncBatch(syncWaiters.splice(0), error);
    };
    let online = true;
    let connected = false;
    const { serverNowIsOld, markServerTimeStale, noteServerTime, serverNowSeen, serverOffset, offsetKnown, serverClockSample, serverClockSampleVersion }
        = createServerClock(SB_SERVER_SAMPLE_MAX_RTT_MS, hooks, () => fireInfo());
    let retryAttempt = 0;
    let retryTimer: Timer | null = null;
    let pollTimer: Timer | null = null;
    let tenantTopic: string | null = null;
    let forbidden: SbRpcError | null = null;
    let closed = false;
    let authed = false;
    const waiters = new Set<() => void>();
    const dirtyRoots = new Set<string>();
    let dirtyAll = true;
    let writeRpcInFlight = 0;
    const db = { _sb: true } as SupabaseDatabase;
    const sessionView = {
        get closed() { return closed; },
        get authed() { return authed; },
        get sessionEpoch() { return sessionEpoch; },
        get authScope() { return authScope; },
        get tenantTopic() { return tenantTopic; },
        get ready() { return ready; },
        get forbidden() { return forbidden; },
        get serverTenant() { return serverTenant; }
    };
    const { acquireWriteSlot, wakeAllWriteSlotWaiters } = createWriteSlot((epoch) => !closed && epoch === sessionEpoch,
        () => new SbNetworkError('local session closed', true));

    const { startRealtime, stopRealtime, clearDeferredSync, flushDeferredSync, realtimeHealthy } = createRealtimeLink(transport, {
        get closed() { return closed; },
        get authed() { return authed; },
        get online() { return online; },
        get tenantTopic() { return tenantTopic; },
        get cursor() { return cursor; },
        get writeRpcInFlight() { return writeRpcInFlight; },
        get pollTimer() { return pollTimer; }
    }, requestSync, () => schedulePoll());

    const markDirty = (root: string) => { if (!dirtyAll) dirtyRoots.add(root); };
    const markAllDirty = () => { dirtyAll = true; dirtyRoots.clear(); };
    const markOpsDirty = (ops: SbOp[]) => { for (const op of ops) markDirty(op.p[0]); };
    const clearServerView = () => { server.clear(); markAllDirty(); };

    const serverDoc: GetDoc = (root, key) => {
        const docs = server.get(root);
        if (key === null) {
            if (!docs) return null;
            const out = Object.create(null);
            docs.forEach((entry, k) => { if (entry.v !== null) out[k] = entry.v; });
            return Object.keys(out).length ? out : null;
        }
        const entry = docs && docs.get(key);
        return entry ? entry.v : null;
    };

    const effectiveDocs = () => {
        const overlay = new Map<string, SbNode>();
        const getDoc: GetDoc = (root, key) => {
            if (key === null) {
                const base = serverDoc(root, null) as SbTree | null || {};
                const out = Object.assign(Object.create(null), base);
                overlay.forEach((v, k) => {
                    if (k.startsWith(root + '/')) {
                        const name = k.slice(root.length + 1);
                        if (v === null) delete out[name];
                        else out[name] = v;
                    }
                });
                return Object.keys(out).length ? out : null;
            }
            const k = docKey(root, key);
            return overlay.has(k) ? overlay.get(k) as SbNode : serverDoc(root, key);
        };
        for (const w of pending) {
            if (!w.overlay || w.scope !== authScope || w.topic !== tenantTopic) continue;
            applyOpsToDocs(getDoc, w.ops).forEach((v, k) => overlay.set(k, v));
        }
        return getDoc;
    };

    const valueAt = (path: string[], docs?: GetDoc | null): SbNode => {
        const getDoc = docs || effectiveDocs();
        if (!path.length) {
            const out = Object.create(null);
            const roots = new Set(server.keys());
            for (const w of pending) if (w.overlay && w.scope === authScope && w.topic === tenantTopic) for (const op of w.ops) roots.add(op.p[0]);
            roots.forEach((root) => {
                const v = getDoc(root, null);
                if (v !== null) out[root] = v;
            });
            return Object.keys(out).length ? out : null;
        }
        if (path.length === 1) return getDoc(path[0], null);
        return getAt(getDoc(path[0], path[1]), path.slice(2));
    };

    const serverValueAt = (path: string[]) => {
        if (path.length === 1) return serverDoc(path[0], null);
        return getAt(serverDoc(path[0], path[1]), path.slice(2));
    };

    const putDocIn = (target: Map<string, DocMap>, root: string, key: string, value: SbNode, seq: number) => {
        let docs = target.get(root);
        const entry = docs && docs.get(key);
        if (entry && seq < entry.s) return false;
        if (entry && seq === entry.s && seq > 0 && sameDocNode(entry.v, value)) return false;
        if (!docs) { docs = new Map(); target.set(root, docs); }
        if (value === null) docs.set(key, { v: null, s: seq });
        else docs.set(key, { v: value, s: seq });
        if (target === server) markDirty(root);
        return true;
    };

    const putDoc = (root: string, key: string, value: SbNode, seq: number) => putDocIn(server, root, key, value, seq);

    const putAnsweredDoc = (d: SupabaseReplyDoc) => {
        answeredSeqs.set(d.r + '/' + d.k, d.s);
        putDoc(d.r, d.k, d.v === undefined ? null : d.v as SbNode, d.s as number);
    };

    const seedFromCache = (rec: CachedDocs) => {
        for (const d of rec.docs) putDoc(d[0], d[1], d[2] as SbNode, d[3]);
        cursor = rec.cursor;
        expectCacheTenant(rec.tenant);
    };

    const { setCacheScope, claimDocsCacheLoad, retryDocsCache, expectCacheTenant, loadCacheWithin, scheduleCacheSave, cancelCacheSave, resetDocsCache, cacheScope, cacheTenant }
        = createDocsCacheLink(opt, {
            get closed() { return closed; },
            get authed() { return authed; },
            get syncing() { return syncing; },
            get cursor() { return cursor; },
            get serverTenant() { return serverTenant; },
            get pullStage() { return pullStage; },
            server
        });

    const fireListener = (l: Listener, getDoc?: GetDoc) => {
        if (closed || !ready || l.cancelled || !listeners.has(l)) return;
        const node = sbRangeNode(valueAt(l.path, getDoc), l.range);
        if (l.fired && sameDocNode(node, l.last)) return;
        l.fired = true;
        l.last = node;
        try { l.cb(new SbSnapshot(l.ref, node)); } catch (e) { hooks.onListenerError(e); }
    };

    const notify = () => {
        if (closed || !ready) return;
        const all = dirtyAll;
        const roots = new Set(dirtyRoots);
        dirtyAll = false;
        dirtyRoots.clear();
        let getDoc: GetDoc | null = null;
        listeners.forEach((l) => {
            if (!all && l.fired && !(l.path.length ? roots.has(l.path[0]) : roots.size > 0)) return;
            if (!getDoc) getDoc = effectiveDocs();
            fireListener(l, getDoc);
        });
    };

    const fireInfo = () => {
        infoListeners.forEach((l) => {
            if (l.kind === 'offset' && !offsetKnown()) return;
            const value = l.kind === 'connected' ? connected : (offsetKnown() ? serverOffset() : 0);
            const json = JSON.stringify(l.kind === 'offset' && offsetKnown() ? [value, connected, serverClockSampleVersion()] : value);
            if (l.fired && json === l.last) return;
            l.fired = true;
            l.last = json;
            const snapshot = new SbSnapshot(l.ref, value);
            if (l.kind === 'offset') snapshot.serverClockSample = serverClockSample() as ZoeServerTimeSample | null;
            try { l.cb(snapshot); } catch (e) { hooks.onListenerError(e); }
        });
    };

    const setConnected = (value: boolean) => {
        value = !!value && online && (navigator.onLine as boolean) !== false;
        if (connected === value) return;
        connected = value;
        fireInfo();
    };

    const rpc = async <R = unknown>(fn: string, args: Record<string, unknown>, intent?: unknown, unjournaled?: boolean, writeTopic?: string | null, ownerCurrent?: () => boolean): Promise<R> => {
        const mutation = fn === 'zoe_write' || fn === 'zoe_purge_execute_v1' || fn === 'zoe_pickup_reset_execute_v1'
            || fn === 'zoe_scan_commit_v3' || fn === 'zoe_pickup_cleanup_v1';
        const sessionCurrent = mutation ? writeSessionWitness() : () => true;
        const admitted = () => sessionCurrent() && (typeof ownerCurrent !== 'function' || ownerCurrent());
        if (!admitted()) throw new SbNetworkError('local session closed', true);
        const epoch = sessionEpoch;
        const topic = fn === 'zoe_write' ? writeTopic : tenantTopic;
        const releaseWriteSlot = mutation ? await acquireWriteSlot(epoch, admitted, writeSlotPriority(fn, args)) : null;
        if (mutation) writeRpcInFlight++;
        try {
            const t0 = performance.now();
            const wallStarted = Date.now();
            let journalRow: WriteJournalRow | null = null;
            if (fn === 'zoe_write' && (typeof topic !== 'string' || !topic.startsWith('zoe:') || topic.length <= 4)) {
                throw new SbRpcError('write context unavailable', 'write_context', 0, '');
            }
            if (fn === 'zoe_write' && writeJournal && !unjournaled) {
                if (!authScope || !topic) throw new SbRpcError('write context unavailable', 'write_context', 0, '');
                const prior = writeJournal.list(authScope, topic).find((row) => row.opId === args.p_op_id);
                if (prior && prior.writeProtocol !== 2 && !(prior.stage === 'queued' && prior.sentAfter === 0 && !prior.uncertain)) {
                    throw new SbRpcError('write protocol unverified', 'write_protocol', 0, '');
                }
                const priorMaySent = !!prior && (prior.stage !== 'queued' || prior.uncertain === true);
                journalRow = Object.assign({}, prior || { v: 1, scope: authScope, topic, opId: args.p_op_id,
                    ops: args.p_ops, queuedAt: Date.now() }, { writeProtocol: 2, stage: 'sent', sentAfter: priorMaySent && prior.sentAfter > 0 ? prior.sentAfter : serverNowSeen() },
                    priorMaySent ? { uncertain: true } : {}) as WriteJournalRow;
                if (sbLedgerIntent(intent as WriteJournalIntent | undefined) && !journalRow.intent) journalRow.intent = intent as WriteJournalIntent;
                if (!writeJournal.put(journalRow)) {
                    if (prior && !priorMaySent && typeof ownerCurrent === 'function') writeJournal.remove(prior.scope, prior.topic, prior.opId);
                    throw new SbRpcError('write journal unavailable', 'write_journal', 0, '');
                }
            }
            let data: WriteReply | null;
            try {
                if (!admitted()) throw new SbNetworkError('local session closed', true);
                data = await transport.rpc(fn === 'zoe_write' ? 'zoe_write_v2' : fn,
                    fn === 'zoe_write' ? Object.assign({}, args, { p_expected_tenant: (topic as string).slice(4) }) : args, rpcTimeoutMs);
                if (!admitted()) throw new SbNetworkError('local session closed');
                if (fn === 'zoe_write' && (!data || typeof data !== 'object' || Array.isArray(data)
                    || data.ok !== true && data.conflict !== true)) throw new SbRpcError('write reply unreadable', 'bad_response', 0, '');
            } catch (e) {
                if (journalRow) {
                    let retained: WriteJournalRow | null | undefined = null;
                    try { retained = (writeJournal as Journal).list(journalRow.scope, journalRow.topic).find((row) => row.opId === (journalRow as WriteJournalRow).opId); }
                    catch (error) { hooks.onListenerError(error); }
                    if (retained && retained.discarded !== true) {
                        if (e instanceof SbNetworkError && e.unsent) {
                            if (retained.stage !== 'unresolved') retained.stage = retained.uncertain
                                ? !authed || authScope !== retained.scope || tenantTopic !== retained.topic ? 'cancelled' : 'sent' : 'queued';
                            (writeJournal as Journal).put(retained);
                        } else if (e instanceof SbNetworkError || e instanceof SbRpcError && e.code === 'bad_response') {
                            retained.uncertain = true;
                            if (retained.stage !== 'unresolved') retained.stage = !authed || authScope !== retained.scope || tenantTopic !== retained.topic ? 'cancelled' : 'sent';
                            (writeJournal as Journal).put(retained);
                        } else if (soleDeltaRow(retained) && (!retained.uncertain || sbReplayRefusalProvesUnsent(e))) (writeJournal as Journal).put(unsentRow(retained));
                        else if (retained.uncertain && !sbPlainCasRow(retained)) { retained.stage = 'unresolved'; (writeJournal as Journal).put(retained); }
                        else (writeJournal as Journal).remove(retained.scope, retained.topic, retained.opId);
                    }
                }
                if (fn === 'zoe_write' && e instanceof SbRpcError && e.code === 'bad_response') throw new SbNetworkError('write reply unreadable');
                throw e;
            }
            if (journalRow && admitted() && ((data as WriteReply).ok || (data as WriteReply).conflict && (!journalRow.uncertain || journalRow.sentAfter > 0 && Number.isFinite((data as WriteReply).now)
                && ((data as WriteReply).now as number) - journalRow.sentAfter >= 0 && ((data as WriteReply).now as number) - journalRow.sentAfter <= SB_OP_REPLAY_SAFE_MS))) {
                if ((data as WriteReply).ok && journalRow.intent && journalRow.intent.follows) (writeJournal as Journal).remove(journalRow.scope, journalRow.topic, journalRow.intent.follows);
                if ((data as WriteReply).ok || !soleDeltaRow(journalRow)) (writeJournal as Journal).remove(journalRow.scope, journalRow.topic, journalRow.opId);
                else (writeJournal as Journal).put(unsentRow(journalRow));
            }
            if (!closed && epoch === sessionEpoch && topic === tenantTopic) {
                if (fn === 'zoe_now') noteServerTime(data, t0, wallStarted);
                else if (fn !== 'zoe_purge_execute_v1' && fn !== 'zoe_purge_status_v1'
                    && fn !== 'zoe_pickup_reset_execute_v1' && fn !== 'zoe_pickup_reset_status_v1'
                    && data && typeof data === 'object' && typeof data.now === 'number') noteServerTime(data.now, t0, wallStarted);
            }
            return data as R;
        } finally {
            if (mutation) {
                writeRpcInFlight--;
                if (releaseWriteSlot) releaseWriteSlot();
                Promise.resolve().then(() => Promise.resolve().then(flushDeferredSync));
            }
        }
    };

    const ledgerRules = opt.ledgerCompanion && typeof opt.ledgerCompanion.state === 'function' && typeof opt.ledgerCompanion.witness === 'function'
        && typeof opt.ledgerCompanion.update === 'function' ? opt.ledgerCompanion : null;
    const purgeRules = opt.registryPurge && typeof opt.registryPurge.intent === 'function' && typeof opt.registryPurge.hash === 'function'
        ? opt.registryPurge : null;
    const pickupResetRules = opt.pickupReset && typeof opt.pickupReset.boundReceipt === 'function'
        && typeof opt.pickupReset.receiptMatches === 'function' && typeof opt.pickupReset.cas === 'function' ? opt.pickupReset : null;
    const unprovenOwner = typeof opt.unprovenWrite === 'function' ? opt.unprovenWrite : () => '';
    const retireUnproven = (row: WriteJournalRow) => {
        const owner = row.topic === 'zoe:' + serverTenant ? unprovenOwner(row.ops, row.intent) : '';
        return owner && (writeJournal as Journal).remove(row.scope, row.topic, row.opId) === true ? owner : '';
    };
    const purgeLikeOps = (ops: SbOp[]) => ops.some(op => op?.p?.[0] === REGISTRY_RELEASES_ROOT && op.v !== null
        || op?.p?.[0] === 'zoew_trash_consumptions' && (op.v as SbTree | null | undefined)?.kind === 'purge')
        || ops.some(op => op?.p?.[0] === 'zoew_recently_deleted_cod_dod' && op.v === null)
            && ops.some(op => op?.p?.[0] === 'zoew_barcode_registry' && op.v === null);
    const purgeScopedIntent = (row: WriteJournalRow | null | undefined): RegistryPurgeIntent | null => {
        if (!purgeRules || !row || typeof row.scope !== 'string' || typeof row.topic !== 'string' || !row.topic.startsWith('zoe:')
            || row.topic.length <= 4 || !/^[A-Za-z0-9_-]{16,64}$/.test(row.opId) || row.intent) return null;
        const split = row.scope.lastIndexOf('|');
        const uid = row.scope.slice(split + 1);
        const intent = split > 0 && uid ? purgeRules.intent(row.ops) : null;
        if (!intent || !intent.receipts.every(receipt => receipt.releasedBy === uid && receipt.scope === row.scope.slice(0, split) + '#' + row.topic.slice(4))) return null;
        return intent;
    };
    const purgeContext = async (row: WriteJournalRow): Promise<Record<string, unknown> & { tenant: string }> => {
        const intent = row?.v === 1 && row.writeProtocol === 3 ? purgeScopedIntent(row) : null;
        if (!intent || typeof row.purgeHash !== 'string' || !/^[a-f0-9]{64}$/.test(row.purgeHash)
            || await (purgeRules as PurgeRules).hash(row.ops) !== row.purgeHash) throw new SbRpcError('purge context unverified', 'purge_context', 0, '');
        const first = intent.receipts[0];
        return { v: 1, tenant: row.topic.slice(4), actorUid: first.releasedBy, opId: row.opId, hash: row.purgeHash,
            sourceId: intent.sourceId, generation: first.generation, deletedAt: first.deletedAt, rowBirth: first.rowBirth, rowCount: first.rowCount };
    };
    const purgeRpc = async (row: WriteJournalRow, readOnly: boolean) => {
        const admitted = writeSessionWitness();
        if (!admitted()) throw new SbNetworkError('local session closed', true);
        const epoch = sessionEpoch;
        const context = await purgeContext(row);
        if (!admitted()) throw new SbNetworkError('local session closed', true);
        if (closed || !authed || epoch !== sessionEpoch || row.scope !== authScope || row.topic !== tenantTopic || row.topic !== 'zoe:' + serverTenant) {
            throw new SbRpcError('purge context changed', 'purge_context', 0, '');
        }
        if (!readOnly) {
            const prior = writeJournal?.list(row.scope, row.topic).find(item => item.opId === row.opId);
            if (!prior || prior.discarded === true || prior.writeProtocol !== 3 || prior.purgeHash !== row.purgeHash
                || prior.awaitingRecovery === true || canonicalJson(prior.ops) !== canonicalJson(row.ops)) throw new SbRpcError('purge journal unverified', 'purge_context', 0, '');
            const age = serverNowSeen() - prior.sentAfter;
            if (!(prior.stage === 'purge-queued' && prior.sentAfter === 0 && !prior.uncertain
                || (prior.stage === 'sent' || prior.stage === 'cancelled') && prior.sentAfter > 0 && age >= 0 && age <= SB_OP_REPLAY_SAFE_MS)) {
                throw new SbRpcError('purge journal changed', 'purge_context', 0, '');
            }
            if (serverNowIsOld()) throw new SbNetworkError('server time unavailable', true);
            const sent = Object.assign({}, prior, { stage: 'sent', awaitingRecovery: false,
                sentAfter: prior.sentAfter > 0 ? prior.sentAfter : serverNowSeen() });
            if (!(sent.sentAfter > 0) || JSON.stringify(sent).length > WRITE_JOURNAL_MAX_BYTES || !(writeJournal as Journal).put(sent)) {
                throw new SbRpcError('write journal unavailable', 'write_journal', 0, '');
            }
        }
        let data: PurgeReply;
        const t0 = performance.now();
        const wallStarted = Date.now();
        const rowOps = (typeof purgeRules?.rowOps === 'function' ? purgeRules.rowOps : registryPurgeRowOps)(row.ops);
        try {
            if (!rowOps) throw new SbRpcError('purge context unverified', 'purge_context', 0, '');
            data = await rpc(readOnly ? 'zoe_purge_status_v1' : 'zoe_purge_execute_v1', {
                p_expected_tenant: context.tenant, p_op_id: row.opId, p_ops: cloneCanonical(rowOps)
            }, undefined, undefined, undefined, admitted);
            const proof = data?.purge;
            if (!data || data.ok !== true || !Number.isSafeInteger(data.seq) || data.seq < 0 || !Number.isFinite(data.now) || !(data.now > 0)
                || !Array.isArray(data.docs) || !proof || Object.keys(proof).length !== Object.keys(context).length + 2
                || !Object.keys(context).every(key => proof[key] === context[key])
                || !(proof.outcome === 'applied' && (proof.proof === 'operation' || proof.proof === 'release-set')
                    || proof.outcome === 'unknown' && proof.proof === 'none')
                || (readOnly || proof.proof !== 'operation') && data.docs.length) throw new SbRpcError('purge reply unreadable', 'bad_response', 0, '');
            if (data.docs.length) {
                const expected = new Map(rowOps.map(op => [op.p.join('/'), op.v]));
                const seen = new Set();
                if (data.docs.length !== expected.size || data.docs.some(doc => {
                    const key = doc?.r + '/' + doc?.k;
                    if (!expected.has(key) || seen.has(key) || !Number.isSafeInteger(doc.s) || doc.s < 0 || doc.s > data.seq
                        || !Object.prototype.hasOwnProperty.call(doc, 'v') || canonicalJson(doc.v) !== canonicalJson(expected.get(key))) return true;
                    seen.add(key); return false;
                })) throw new SbRpcError('purge effects unreadable', 'bad_response', 0, '');
            } else if (!readOnly && proof.proof === 'operation' && data.replayed !== true) {
                data.docs = rowOps.filter(op => op.v === null).map(op => ({ r: op.p[0], k: op.p[1], v: null, s: data.seq }));
            }
            if (!closed && epoch === sessionEpoch && row.scope === authScope && row.topic === tenantTopic) noteServerTime(data.now, t0, wallStarted);
        } catch (error) {
            if (!readOnly && writeJournal) {
                const retained = writeJournal.list(row.scope, row.topic).find(item => item.opId === row.opId);
                if (retained && retained.discarded !== true) writeJournal.put(Object.assign({}, retained, error instanceof SbNetworkError && error.unsent
                    && !retained.uncertain ? { stage: 'purge-queued', sentAfter: 0 } : { uncertain: true }));
            }
            throw error;
        }
        return data;
    };
    const companionRow = (row: WriteJournalRow | null | undefined) => !!(ledgerRules && row && row.intent && typeof row.intent === 'object' && row.intent.kind === 'revenue-delta'
        && row.intent.companion && typeof row.intent.companion === 'object' && typeof (row.intent.companion as { path?: unknown }).path === 'string'
        && Array.isArray(row.ops) && row.ops.length === 1 && row.ops[0].k === 'cas');
    const standaloneDelta = (intent: WriteJournalIntent | null | undefined) => !!(ledgerRules && intent && typeof intent === 'object' && intent.kind === 'revenue-delta' && !intent.companion);
    const standaloneDeltaRow = (row: WriteJournalRow | null | undefined) => !!(row && standaloneDelta(row.intent) && Array.isArray(row.ops) && row.ops.length === 1 && row.ops[0].k === 'cas');
    const neverSentRow = (row: { stage?: string; uncertain?: boolean }) => row.stage === 'queued' && row.uncertain !== true;
    const unsentRow = (row: WriteJournalRow): WriteJournalRow => ({ ...row, stage: 'queued', sentAfter: 0, uncertain: false });
    const soleDeltaRow = (row: WriteJournalRow) => standaloneDeltaRow(row) && !(writeJournal as Journal).list(row.scope, row.topic).some((x) => x.opId === (row.intent as WriteJournalIntent).follows);
    const deltaRows = (scope: string, topic: string, intent: WriteJournalIntent | undefined) => (writeJournal as Journal).list(scope, topic).filter((row) => row.intent && row.intent.token === (intent as WriteJournalIntent).token && row.opId !== (intent as WriteJournalIntent).follows);
    const queueDelta = (scope: string, topic: string, opId: string, op: SbOp, intent: WriteJournalIntent) => {
        const earlier = deltaRows(scope, topic, intent).filter((row) => neverSentRow(row) && row.opId !== opId);
        if (!(writeJournal as Journal).put(unsentRow({ v: 1, scope, topic, opId, ops: [op], queuedAt: Date.now(), writeProtocol: 2, intent } as WriteJournalRow))) return;
        for (const row of earlier) (writeJournal as Journal).remove(scope, topic, row.opId);
    };
    const companionDecision = (row: WriteJournalRow): LedgerJournalIntent | 'hold' | null => {
        const intent = row.intent as LedgerJournalIntent;
        const op = row.ops[0];
        let held = intent.companion ? (ledgerRules as LedgerRules).state(exportVal(cloneCanonical(serverValueAt(parsePath((intent.companion as { path: string }).path)))), intent.companion) : 'holds';
        if (held === 'absent' && typeof (ledgerRules as LedgerRules).copy === 'function' && Number((intent.companion as { createdAt?: number }).createdAt) > 0) {
            held = (ledgerRules as LedgerRules).copy(['zoew_scan_history_cod_dod', 'zoew_recently_deleted_cod_dod']
                .map((root) => exportVal(cloneCanonical(serverValueAt(parsePath(root))))), intent.companion);
        }
        const witnessed = (ledgerRules as LedgerRules).witness(exportVal(cloneCanonical(serverValueAt(op.p))), exportVal(cloneCanonical(op.x === undefined ? null : op.x)), intent);
        if (witnessed === 'applied') {
            if (held !== 'prior') return null;
            const undo = { ...intent, token: String(intent.token).replace(/^op_/, 'op_r'), cod: -(Number(intent.cod) || 0), dod: -(Number(intent.dod) || 0), count: -(Number(intent.count) || 0) };
            delete (undo as LedgerJournalIntent).companion;
            return undo;
        }
        if (held !== 'holds') return null;
        if (witnessed !== 'not-applied' && !neverSentRow(row) && typeof (ledgerRules as LedgerRules).superseded === 'function'
            && (ledgerRules as LedgerRules).superseded(exportVal(cloneCanonical(serverValueAt(op.p))), exportVal(cloneCanonical(op.x === undefined ? null : op.x)), intent)) return 'hold';
        const apply = { ...intent };
        delete apply.companion;
        return apply;
    };
    const ledgerFollowUp = async ({ intent, opId }: { intent: LedgerJournalIntent; opId: string }, current: () => boolean) => {
        if (!current()) return false;
        const updater = Object.assign((latest: unknown) => {
            if (!current() || (ledgerRules as LedgerRules).witness(latest, null, intent) === 'applied') return;
            return (ledgerRules as LedgerRules).update(latest, intent);
        }, { connectionIntent: { ...intent, follows: opId }, txOutcomeWitness: (server: unknown, prior: unknown) => (ledgerRules as LedgerRules).witness(server, prior, intent) });
        try {
            const result = await db.runTransaction<unknown>(db.ref(intent.bucket === 'daily' ? 'zoew_daily_revenue_cod_dod/' + intent.key : 'zoew_monthly_revenue_cod_dod'), updater);
            return !!(result && (result.committed || (ledgerRules as LedgerRules).witness(result.snapshot?.val(), null, intent) === 'applied'));
        } catch (e) { hooks.onListenerError(e); return false; }
    };
    const waitForWriteRecovery = async () => {
        if (!writeJournal) return;
        if (!ready || !recovery.recoveredFor(authScope + '\n' + tenantTopic)) {
            await new Promise<void>((resolve) => {
                const wait = () => { if (closed || ready && recovery.recoveredFor(authScope + '\n' + tenantTopic)) resolve(); else waiters.add(wait); };
                wait();
            });
        }
        if (recovery.blocked()) throw Object.assign(firebaseLikeError('write_recovery_pending', []), { txOutcome: 'not-applied', noRetry: true });
    };

    const wakeWaiters = () => {
        const list = Array.from(waiters);
        waiters.clear();
        list.forEach((fn) => fn());
    };

    const waitForLink = () => new Promise<void>((resolve) => {
        if (closed || (online && (navigator.onLine as boolean) !== false)) { resolve(); return; }
        waiters.add(resolve);
    });

    const waitForWriteSession = () => new Promise<void>((resolve) => {
        const wait = () => { if (closed || writeSessionCurrent()) resolve(); else waiters.add(wait); };
        wait();
    });

    const waitForSessionView = () => new Promise<void>((resolve) => {
        const wait = () => { if (closed || ready) resolve(); else waiters.add(wait); };
        wait();
    });

    const cancelListenersWith = (error: unknown) => {
        listeners.forEach((l) => {
            if (l.cancelled) return;
            l.cancelled = true;
            listeners.delete(l);
            if (l.errCb) {
                try { l.errCb(Object.assign(firebaseLikeError('permission_denied', l.path), { shopRefused: true })); } catch (e) { hooks.onListenerError(e); }
            }
        });
        void error;
    };

    const applyPull: (res: PullReply | null | undefined) => asserts res is PullReply = (res) => {
        if (!res || !Array.isArray(res.rows)) throw new SbRpcError('bad pull response', 'bad_response', 0, '');
        if (res.reset) {
            if (!pullStage) pullStageFrom = cursor;
            pullStage = new Map();
            pullStageAbove = typeof res.head === 'number' && Number.isFinite(res.head) ? Math.max(res.seq, res.head) : res.seq;
        }
        const target = pullStage || server;
        const updates: Array<PullRow & { v: SbNode }> = [];
        for (const row of res.rows) {
            let value = row.v === undefined ? null : row.v;
            if (Object.prototype.hasOwnProperty.call(row, 'd')) {
                const previous = target.get(row.r)?.get(row.k);
                if (previous && previous.s >= row.s) continue;
                if (res.reset || !previous || previous.v === null || !Array.isArray(row.d)) throw new SbRpcError('delta basis missing', 'bad_delta', 0, '');
                value = previous.v;
                for (const patch of row.d) {
                    if (!patch || !Array.isArray(patch.p) || patch.p.length > MAX_DEPTH || !patch.p.every(isValidKey) || !Object.prototype.hasOwnProperty.call(patch, 'v'))
                        throw new SbRpcError('invalid delta', 'bad_delta', 0, '');
                    value = setAt(value, patch.p, patch.v);
                }
            }
            updates.push({ ...row, v: value });
        }
        for (const row of updates) putDocIn(target, row.r, row.k, row.v, row.s);
        if (pullStage && !res.more) {
            const stage = pullStage;
            const regressed = pullStageFrom > pullStageAbove;
            pullStage = null;
            pullStageFrom = 0;
            server.forEach((docs, root) => docs.forEach((entry, key) => {
                if (entry.s > pullStageAbove && (!regressed || answeredSeqs.get(root + '/' + key) === entry.s)) putDocIn(stage, root, key, entry.v, entry.s);
            }));
            clearServerView();
            stage.forEach((docs, root) => server.set(root, docs));
        }
    };

    const scheduleRetry = () => {
        if (retryTimer || closed) return;
        const step = retrySteps[Math.min(retryAttempt, retrySteps.length - 1)];
        retryAttempt++;
        retryTimer = setTimeout(() => {
            retryTimer = null;
            requestSync();
        }, step);
    };

    const schedulePoll = () => {
        if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
        if (closed || !online) return;
        pollTimer = setTimeout(() => {
            pollTimer = null;
            requestSync();
        }, realtimeHealthy() ? SB_POLL_REALTIME_MS : pollFallbackMs);
    };

    const runSync = async () => {
        syncing = true;
        try {
            while (wantSync && !closed) {
                wantSync = false;
                activeSyncBatch = syncWaiters.splice(0);
                const epoch = sessionEpoch;
                const syncScope = authScope;
                const syncTopic = tenantTopic;
                const syncAuthed = authed;
                const syncIsCurrent = () => epoch === sessionEpoch && syncScope === authScope && syncTopic === tenantTopic && syncAuthed === authed;
                if (!online || (navigator.onLine as boolean) === false) { settleSyncBatch(activeSyncBatch.splice(0), new SbNetworkError('offline', true)); setConnected(false); break; }
                if (!authed) {
                    settleSyncBatch(activeSyncBatch.splice(0), new SbNetworkError('unauthenticated', true));
                    try {
                        await transport.ping(rpcTimeoutMs);
                        if (closed) return;
                        if (!syncIsCurrent()) { retryDocsCache(); wantSync = true; continue; }
                        retryAttempt = 0;
                        setConnected(true);
                    } catch (e) {
                        if (closed) return;
                        if (!syncIsCurrent()) { wantSync = true; continue; }
                        setConnected(false);
                        scheduleRetry();
                        break;
                    }
                    continue;
                }
                if (claimDocsCacheLoad()) {
                    if (cursor === 0 && server.size === 0) {
                        const scope = cacheScope();
                        const rec = await loadCacheWithin(scope as string);
                        if (closed) return;
                        if (!syncIsCurrent()) { retryDocsCache(); settleSyncBatch(activeSyncBatch.splice(0), new SbNetworkError('stale-sync', true)); wantSync = true; continue; }
                        if (scope === cacheScope() && authed && cursor === 0 && server.size === 0 && docsCacheRecordIsValid(rec as Partial<CachedDocs> | null, scope)) seedFromCache(rec as CachedDocs);
                    }
                }
                try {
                    let restarts = 0;
                    let staleSession = false;
                    let pullComplete = false;
                    for (let page = 0; page < 1000; page++) {
                        const args: { p_since: number; p_limit: number; p_full_head?: number } = { p_since: cursor, p_limit: pullPage };
                        if (cursor > 0 && pullFullHead !== null) args.p_full_head = pullFullHead;
                        let res: PullReply | null | undefined;
                        try { res = await rpc(deltaPull ? 'zoe_pull_delta' : 'zoe_pull', args); }
                        catch (e) {
                            if (!deltaPull || !(e instanceof SbRpcError) || e.code !== 'PGRST202') throw e;
                            deltaPull = false;
                            res = await rpc('zoe_pull', args);
                        }
                        if (closed) return;
                        if (!syncIsCurrent()) { staleSession = true; break; }
                        if (cacheTenant() !== null) {
                            const sameShop = !!res && typeof res.tenant === 'string' && res.tenant === cacheTenant();
                            expectCacheTenant(null);
                            if (!sameShop || (res as PullReply).reset) clearServerView();
                            if (!sameShop) {
                                cursor = 0;
                                pullFullHead = null;
                                page = -1;
                                continue;
                            }
                        }
                        if (serverTenant !== null && res && typeof res.tenant === 'string' && res.tenant && res.tenant !== serverTenant) {
                            if (++restarts > SB_PULL_MAX_RESTARTS) throw new SbRpcError('pull keeps restarting', 'pull_restart', 0, '');
                            clearServerView();
                            pullStage = null;
                            pullStageAbove = 0;
                            pullStageFrom = 0;
                            serverTenant = null;
                            cursor = 0;
                            pullFullHead = null;
                            page = -1;
                            continue;
                        }
                        if (res && res.reset && page > 0 && ++restarts > SB_PULL_MAX_RESTARTS) {
                            throw new SbRpcError('pull keeps restarting', 'pull_restart', 0, '');
                        }
                        applyPull(res);
                        cursor = res.seq;
                        if (typeof res.tenant === 'string' && res.tenant) serverTenant = res.tenant;
                        if (res.reset) pullFullHead = res.more && typeof res.head === 'number' && Number.isFinite(res.head) ? res.head : null;
                        if (!res.more) {
                            pullFullHead = null;
                            pullComplete = true;
                            answeredSeqs.clear();
                            break;
                        }
                    }
                    if (staleSession) { settleSyncBatch(activeSyncBatch.splice(0), new SbNetworkError('stale-sync', true)); wantSync = true; continue; }
                    if (!pullComplete) throw new SbRpcError('pull incomplete', 'pull_incomplete', 0, '');
                    settleSyncBatch(activeSyncBatch.splice(0));
                    await recoverWrites(sessionView, recovery, recoveryTools);
                    if (!syncIsCurrent()) { wantSync = true; continue; }
                    forbidden = null;
                    retryAttempt = 0;
                    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
                    setConnected(true);
                    ready = true;
                    wakeWaiters();
                    notify();
                    hooks.onSynced();
                    schedulePoll();
                    scheduleCacheSave();
                } catch (e) {
                    if (closed) return;
                    if (!syncIsCurrent()) { settleSyncBatch(activeSyncBatch.splice(0), new SbNetworkError('stale-sync', true)); wantSync = true; continue; }
                    if (e instanceof SbRpcError && e.code === 'bad_delta') {
                        cursor = 0; pullFullHead = null; pullStage = null;
                    }
                    if (e instanceof SbRpcError && (e.code === '42501' || e.status === 401 || e.status === 403)) {
                        settleSyncBatch(activeSyncBatch.splice(0), e);
                        forbidden = e;
                        setConnected(true);
                        cancelListenersWith(e);
                        hooks.onForbidden(e);
                        break;
                    }
                    settleSyncBatch(activeSyncBatch.splice(0), new SbNetworkError((e as Error)?.message || 'sync-failed', true));
                    setConnected(false);
                    scheduleRetry();
                    break;
                }
            }
        } finally {
            syncing = false;
            rejectAllSyncWaiters(new SbNetworkError('sync-stopped', true));
        }
    };

    function requestSync() {
        if (closed) return;
        wantSync = true;
        if (!syncing) runSync();
    }

    const syncFresh = () => new Promise<void>((resolve, reject) => {
        if (closed) { reject(new SbNetworkError('closed', true)); return; }
        syncWaiters.push({ resolve, reject });
        requestSync();
    });

    const settleWrite = (w: PendingWrite) => {
        if (w.opId) dropWrite(w.opId);
        const i = pending.indexOf(w);
        if (i === -1) return;
        pending.splice(i, 1);
        if (w.overlay) markOpsDirty(w.ops);
    };

    const applyWriteResult = (res: AppliedReply | null | undefined, advanceCursor = true) => {
        const docs = res && Array.isArray(res.docs) ? res.docs : [];
        let complete = true;
        for (const d of docs) {
            if (!('v' in d)) { complete = false; continue; }
            if (typeof d.s === 'number' && d.s > 0) putAnsweredDoc(d);
        }
        if (advanceCursor && complete && !(res as AppliedReply).replayed && ready && !syncing && !pullStage
            && cursor > 0 && serverTenant !== null && tenantTopic === 'zoe:' + serverTenant
            && typeof (res as AppliedReply).seq === 'number' && Number.isSafeInteger((res as AppliedReply).seq)
            && Number.isSafeInteger((res as AppliedReply).startSeq) && (res as AppliedReply).startSeq === cursor && (res as { seq: number }).seq > cursor) {
            cursor = (res as { seq: number }).seq;
            scheduleCacheSave();
        }
        flushDeferredSync();
        if (!complete || (res as AppliedReply).replayed) requestSync();
    };

    const journalUnavailable = (path: string[]) => Object.assign(firebaseLikeError('write_journal_unavailable', path), { txOutcome: 'not-applied', noRetry: true });

    const rpcFailureToError = (e: unknown, path: string[]) => {
        if (e instanceof SbRpcError) {
            if (e.code === 'write_journal') return journalUnavailable(path);
            if (e.code === '42501' || e.status === 401 || e.status === 403) return firebaseLikeError('permission_denied', path);
            return firebaseLikeError(e.message || 'error', path, e.detail);
        }
        return firebaseLikeError('unknown', path, String((e && (e as Error).message) || e));
    };

    const waitDeps = async (w: PendingWrite) => {
        const deps = pending.filter((x) => x !== w && x.seq < w.seq && keysOverlap(x.keys, w.keys));
        await Promise.all(deps.map((d) => (d.done as Promise<unknown>).catch(() => {})));
    };

    let writeSeq = 0;
    const nextWriteSeq = () => ++writeSeq;
    const enqueueWrite = (ops: SbOp[], path: string[], overlay: boolean, purge = false): Promise<unknown> => {
        const w: QueuedWrite = { seq: ++writeSeq, since: performance.now(), ops, path, overlay, purge, keys: ops.flatMap(opDocKeys), opId: newOpId(), scope: authScope as string, topic: tenantTopic as string, epoch: sessionEpoch, lostAttempts: 0 };
        if (purge && !writeJournal) return Promise.reject(journalUnavailable(path));
        let resolveDone: Settle | undefined;
        let rejectDone: Settle | undefined;
        w.done = new Promise((res, rej) => { resolveDone = res; rejectDone = rej; });
        const refuseQueued = (error: unknown) => {
            if (!cancelJournalRow(w.journalRow) && authScope === w.scope && tenantTopic === w.topic) {
                recovery.block();
                Object.assign(error as object, { txOutcome: 'unknown', noRetry: true });
                recovery.report();
            }
            settleWrite(w);
            notify();
            (rejectDone as unknown as Settle)(error);
        };
        const stopUnverifiedWrite = () => {
            const error = Object.assign(firebaseLikeError('write_recovery_pending', path), { txOutcome: 'unknown', noRetry: true });
            settleWrite(w); notify(); (rejectDone as unknown as Settle)(error);
        };
        const holdUnknown = () => {
            let owned = '';
            if (writeJournal) {
                try {
                    const row = writeJournal.list(w.scope, w.topic).find((x) => x.opId === w.opId);
                    owned = row ? retireUnproven(row) : '';
                    if (row && !owned) writeJournal.put(Object.assign({}, row, { stage: 'unresolved', uncertain: true }));
                } catch (e) { hooks.onListenerError(e); }
            }
            settleWrite(w);
            if (authScope === w.scope && tenantTopic === w.topic) {
                if (!owned) {
                    recovery.block();
                    recovery.forget();
                    recovery.report();
                }
                if (typeof hooks.onTxOutcomeUnknown === 'function') hooks.onTxOutcomeUnknown(path, w.topic);
            }
            const error = firebaseLikeError('write_recovery_pending', path);
            error.txOutcome = 'unknown';
            (rejectDone as unknown as Settle)(error);
            notify();
            requestSync();
        };
        const refreshRetainedWrite = () => {
            if (!writeJournal) return null;
            let retained: WriteJournalRow | undefined;
            try { retained = writeJournal.list(w.scope, w.topic).find((row) => row.opId === w.opId); }
            catch (e) { holdUnknown(); return false; }
            if (!retained || retained.discarded === true) { stopUnverifiedWrite(); return false; }
            if (retained.stage === 'unresolved' || retained.awaitingRecovery === true || purge && (retained.writeProtocol !== 3
                || retained.purgeHash !== (w.journalRow as WriteJournalRow).purgeHash || canonicalJson(retained.ops) !== canonicalJson(ops))) { holdUnknown(); return false; }
            if (retained.uncertain === true || retained.stage === 'sent' || retained.stage === 'cancelled') {
                w.uncertain = true;
                w.sentAfter = retained.sentAfter;
            }
            return canonicalJson([retained.stage, retained.uncertain === true, retained.sentAfter]);
        };
        pending.push(w);
        if (overlay) {
            markOpsDirty(ops);
            notify();
        }
        (async () => {
            try {
                const lockReady = holdWrite(w.opId);
                if (lockReady) await lockReady;
                if (closed || authScope !== w.scope || tenantTopic !== w.topic || sessionEpoch !== w.epoch) {
                    settleWrite(w);
                    notify();
                    (rejectDone as unknown as Settle)(Object.assign(firebaseLikeError(closed ? 'disconnect' : 'permission_denied', path), { txOutcome: 'not-applied', noRetry: true }));
                    return;
                }
                if (writeJournal) {
                    w.journalRow = { v: 1, scope: w.scope, topic: w.topic, opId: w.opId,
                        ops, writeProtocol: purge ? 3 : 2, stage: purge ? 'purge-queued' : 'unresolved', awaitingRecovery: true, sentAfter: 0, queuedAt: Date.now() };
                    if (!w.scope || !w.topic || purge && JSON.stringify(w.journalRow).length > WRITE_JOURNAL_MAX_BYTES || !writeJournal.put(w.journalRow)) {
                        throw journalUnavailable(path);
                    }
                }
                await waitDeps(w);
                await waitForWriteRecovery();
                if (closed || authScope !== w.scope || tenantTopic !== w.topic || sessionEpoch !== w.epoch) {
                    settleWrite(w);
                    notify();
                    (rejectDone as unknown as Settle)(firebaseLikeError(closed ? 'disconnect' : 'permission_denied', path));
                    return;
                }
                if (writeJournal) {
                    const retained = writeJournal.list(w.scope, w.topic).find((row) => row.opId === w.opId);
                    if (!retained || retained.discarded === true || retained.awaitingRecovery !== true) { stopUnverifiedWrite(); return; }
                    let purgeHash: string | null | undefined;
                    if (purge) {
                        if (!purgeScopedIntent(retained)) throw new SbRpcError('purge context unverified', 'purge_context', 0, '');
                        purgeHash = await (purgeRules as PurgeRules).hash(ops);
                        if (closed || authScope !== w.scope || tenantTopic !== w.topic || sessionEpoch !== w.epoch) throw new SbRpcError('purge context changed', 'purge_context', 0, '');
                        if (typeof purgeHash !== 'string' || !/^[a-f0-9]{64}$/.test(purgeHash)) throw new SbRpcError('purge hash unavailable', 'purge_context', 0, '');
                        const latest = writeJournal.list(w.scope, w.topic).find(row => row.opId === w.opId);
                        if (!latest || latest.discarded === true || latest.awaitingRecovery !== true || canonicalJson(latest) !== canonicalJson(retained)) { stopUnverifiedWrite(); return; }
                    }
                    const admitted = Object.assign({}, retained, { stage: purge ? 'purge-queued' : 'queued', awaitingRecovery: false }, purge ? { purgeHash } : {});
                    if (purge && JSON.stringify(admitted).length > WRITE_JOURNAL_MAX_BYTES) throw journalUnavailable(path);
                    if (!writeJournal.put(admitted)) throw journalUnavailable(path);
                    w.journalRow = admitted;
                }
            }
            catch (e) {
                if (closed || authScope !== w.scope || tenantTopic !== w.topic || sessionEpoch !== w.epoch) {
                    settleWrite(w);
                    notify();
                    (rejectDone as unknown as Settle)(firebaseLikeError(closed ? 'disconnect' : 'permission_denied', path));
                    return;
                }
                refuseQueued(e); return;
            }
            for (;;) {
                if (closed) { settleWrite(w); (rejectDone as unknown as Settle)(firebaseLikeError('disconnect', path)); return; }
                await waitForLink();
                await waitForWriteSession();
                if (closed) continue;
                if (authScope !== w.scope || tenantTopic !== w.topic) {
                    if (authed) {
                        if (writeJournal) {
                            const row = writeJournal.list(w.scope, w.topic).find((x) => x.opId === w.opId);
                            if (row && (row.stage === 'queued' || row.stage === 'purge-queued')) cancelJournalRow(row);
                        }
                        settleWrite(w); notify(); (rejectDone as unknown as Settle)(firebaseLikeError('permission_denied', path)); return;
                    }
                    await delay(retrySteps[Math.min(retryAttempt, retrySteps.length - 1)]);
                    continue;
                }
                if (!ready) { await waitForSessionView(); continue; }
                const sendEpoch = sessionEpoch;
                let sendingWrite = false;
                try {
                    const journalBasis = refreshRetainedWrite();
                    if (journalBasis === false) return;
                    if (w.uncertain || serverNowIsOld()) {
                        const now = await rpc<number>('zoe_now', {});
                        if (closed || sendEpoch !== sessionEpoch || authScope !== w.scope || tenantTopic !== w.topic) continue;
                        if (w.uncertain) {
                            const age = now - (w.sentAfter as number);
                            if (!((w.sentAfter as number) > 0) || !Number.isFinite(now) || !(age >= 0 && age <= SB_OP_REPLAY_SAFE_MS)) {
                                holdUnknown(); return;
                            }
                        } else if (!Number.isFinite(now) || !(now > 0)) throw new SbNetworkError('server time unavailable', true);
                    }
                    const currentBasis = refreshRetainedWrite();
                    if (currentBasis === false) return;
                    if (currentBasis !== journalBasis) continue;
                    if (!w.uncertain) w.sentAfter = serverNowSeen();
                    sendingWrite = true;
                    let res: PurgeReply | WriteReply | null | undefined;
                    if (purge) {
                        if (w.uncertain) {
                            res = await purgeRpc(w.journalRow as WriteJournalRow, true);
                            if ((res as PurgeReply).purge.outcome !== 'applied') res = null;
                        }
                        if (!res) res = await purgeRpc(w.journalRow as WriteJournalRow, false);
                        if ((res as PurgeReply).purge.outcome !== 'applied' || sendEpoch !== sessionEpoch || authScope !== w.scope || tenantTopic !== w.topic) { holdUnknown(); return; }
                        if (!(writeJournal as Journal).remove(w.scope, w.topic, w.opId)) { holdUnknown(); return; }
                    } else res = await rpc('zoe_write', { p_op_id: w.opId, p_ops: ops.map((o) => Object.assign({}, o)) }, undefined, false, w.topic) as WriteReply;
                    if (sendEpoch === sessionEpoch && authScope === w.scope && tenantTopic === w.topic) {
                        retryAttempt = 0;
                        setConnected(true);
                        if (!purge || (res as PurgeReply).purge.proof === 'operation') applyWriteResult(res, !purge);
                    }
                    settleWrite(w);
                    notify();
                    if (purge) requestSync();
                    (resolveDone as unknown as Settle)(res);
                    return;
                } catch (e) {
                    if (e instanceof SbNetworkError) {
                        if (sendingWrite && !e.unsent) w.uncertain = true;
                        else markServerTimeStale();
                        if (sendEpoch === sessionEpoch && authScope === w.scope && tenantTopic === w.topic) { setConnected(false); scheduleRetry(); }
                        await delay(retrySteps[Math.min(Math.max(retryAttempt, w.lostAttempts++), retrySteps.length - 1)]);
                        continue;
                    }
                    if (w.uncertain && !purge && sbReplayRefusalProvesUnsent(e) || purge && sendingWrite && sbPurgeRefusalProvesUnsent(e)) {
                        if (writeJournal) {
                            try { writeJournal.remove(w.scope, w.topic, w.opId); } catch (error) { hooks.onListenerError(error); }
                        }
                        settleWrite(w);
                        notify();
                        (rejectDone as unknown as Settle)(Object.assign(rpcFailureToError(e, path), { txOutcome: 'not-applied', noRetry: true }));
                        return;
                    }
                    if (w.uncertain || purge) { holdUnknown(); return; }
                    if (e instanceof SbRpcError) {
                        refuseQueued(rpcFailureToError(e, path));
                        notify();
                        return;
                    }
                    settleWrite(w);
                    notify();
                    (rejectDone as unknown as Settle)(rpcFailureToError(e, path));
                    return;
                }
            }
        })();
        return w.done as Promise<unknown>;
    };

    const writeOpsFor = (path: string[], value: unknown): SbOp[] => {
        if (value instanceof SbIncrement) {
            if (path.length < 2) throw new Error('increment() needs a path below a node');
            return [{ k: 'inc', p: path, d: value.delta }];
        }
        return [{ k: 'set', p: path, v: toCanonical(value, describe(path)) }];
    };

    db.ref = <T>(path?: string): SupabaseReference<T> => {
        if (path === undefined) return new SbRef(db, []);
        if (typeof path !== 'string' || !path.length) throw new Error('Invalid path "' + path + '": paths must be non-empty strings');
        const info = path.match(/^\/*\.info(\/|$)/);
        if (info) return new SbRef(db, ['.info'].concat(parsePath(path.slice(info[0].length))));
        return new SbRef(db, parsePath(path));
    };

    const assertWritable = (fn: string, path: string[]) => {
        if (!path.length) throw new Error(fn + '() on the database root is not supported');
        if (path[0] === '.info') throw new Error(fn + '() failed: ' + describe(path) + ' is read-only');
    };

    db.onValue = <T>(ref: SupabaseReference<T>, cb: (snapshot: BackendSnapshot<T>) => void, errCb?: (error: Error) => void) => {
        if (ref._path[0] === '.info') {
            const kind = ref._path[1] === 'connected' ? 'connected' : ref._path[1] === 'serverTimeOffset' ? 'offset' : null;
            if (!kind) throw new Error('Unsupported .info path ' + describe(ref._path));
            const l: InfoListener = { ref, path: ref._path, cb: cb as SnapshotCallback, errCb, kind, fired: false, last: null };
            infoListeners.add(l);
            Promise.resolve().then(fireInfo);
            return () => infoListeners.delete(l);
        }
        const range = sbQueryRange(ref);
        const l: Listener = { ref: range ? (ref as unknown as SbQuery).ref : ref, path: ref._path, range, cb: cb as SnapshotCallback, errCb, fired: false, last: null, cancelled: false };
        listeners.add(l);
        if (forbidden || !ready) {
            requestSync();
        } else {
            Promise.resolve().then(() => fireListener(l));
        }
        return () => { l.cancelled = true; listeners.delete(l); };
    };

    db.off = (ref: SupabaseReference) => {
        const key = describe(ref._path);
        const range = sbQueryRange(ref);
        const sameRange = (l: Listener) => !range || (!!l.range && l.range.start === range.start && l.range.endBefore === range.endBefore);
        listeners.forEach((l) => { if (describe(l.path) === key && sameRange(l)) { l.cancelled = true; listeners.delete(l); } });
        infoListeners.forEach((l) => { if (describe(l.path) === key) infoListeners.delete(l); });
    };

    db.getForHealth = async <T>(ref: SupabaseReference<T>, timeoutMs: number, ownerCurrent = () => true, signal?: AbortSignal) => {
        const epoch = sessionEpoch;
        const scope = authScope;
        const topic = tenantTopic;
        const deadline = performance.now() + timeoutMs;
        const current = () => !closed && epoch === sessionEpoch && scope === authScope
            && topic === tenantTopic && !signal?.aborted && ownerCurrent();
        if (!current()) throw disconnectError();
        const path = ref._path;
        if (ref._db !== db || path.length !== 2) throw new Error('Health read requires a document reference');
        let res: ReadReply;
        try {
            res = await transport.rpc<ReadReply>('zoe_read', { p_root: path[0], p_key: path[1] }, timeoutMs,
                { observational: true, current, deadline, signal });
        } catch (e) {
            if (!current()) throw disconnectError();
            if (e instanceof SbNetworkError && e.message === 'timeout') throw new Error('Health database read timed out');
            throw e;
        }
        if (!current()) throw disconnectError();
        if (!res || !Array.isArray(res.docs)) throw new SbRpcError('bad read response', 'bad_response', 0, '');
        if (res.docs.length > 1 || res.docs.some(d => !d || d.r !== path[0] || d.k !== path[1] || d.v === undefined)) {
            throw new SbRpcError('bad read response', 'bad_response', 0, '');
        }
        return new SbSnapshot<T>(ref, res.docs.length ? res.docs[0].v as SbNode : null) as BackendSnapshot<T>;
    };

    const { findBarcodeHolders, commitScanOperations, cleanupPickupBatch } = createBatchRpc(sessionView, {
        rpc, writeSessionWitness, waitForWriteRecovery, waitForLink, requestSync, setConnected, scheduleRetry,
        applyWriteResult, putAnsweredDoc, notify, rpcFailureToError
    });
    db.findBarcodeHolders = findBarcodeHolders as SupabaseDatabase['findBarcodeHolders'];
    db.commitScanOperations = commitScanOperations as SupabaseDatabase['commitScanOperations'];
    db.cleanupPickupBatch = cleanupPickupBatch as SupabaseDatabase['cleanupPickupBatch'];

    db.get = async <T>(ref: SupabaseReference<T>) => {
        const epoch = sessionEpoch;
        const scope = authScope;
        const topic = tenantTopic;
        const current = () => !closed && epoch === sessionEpoch && scope === authScope && topic === tenantTopic;
        if (!current()) throw disconnectError();
        const path = ref._path;
        if (path[0] === '.info') return new SbSnapshot<T>(ref, path[1] === 'connected' ? connected : serverOffset()) as BackendSnapshot<T>;
        if (!path.length) throw new Error('get() on the database root is not supported');
        let res: ReadReply;
        try {
            res = await rpc<ReadReply>('zoe_read', { p_root: path[0], p_key: path.length > 1 ? path[1] : null });
            if (!res || !Array.isArray(res.docs)) throw new SbRpcError('bad read response', 'bad_response', 0, '');
        } catch (e) {
            if (!current()) throw disconnectError();
            if (e instanceof SbNetworkError) {
                setConnected(false);
                scheduleRetry();
                throw new Error('Client is offline.');
            }
            throw rpcFailureToError(e, path);
        }
        if (!current()) throw disconnectError();
        for (const d of (res && res.docs) || []) {
            if (typeof d.s === 'number' && d.s > 0) putAnsweredDoc(d);
        }
        let node: SbNode = null;
        if (path.length === 1) {
            const out = Object.create(null);
            for (const d of (res && res.docs) || []) if (d.v !== null && d.v !== undefined) out[d.k] = d.v;
            node = Object.keys(out).length ? out : null;
        } else {
            const doc = ((res && res.docs) || []).find((d) => d.k === path[1]);
            node = getAt(doc ? doc.v as SbNode : null, path.slice(2));
        }
        notify();
        return new SbSnapshot<T>(ref, node) as BackendSnapshot<T>;
    };

    db.set = <T>(ref: SupabaseReference<T>, value: NoInfer<T> | null) => {
        const path = ref._path;
        assertWritable('set', path);
        const ops = writeOpsFor(path, value);
        return enqueueWrite(ops, path, true).then(() => undefined);
    };

    db.update = (ref: SupabaseReference, values: Record<string, unknown>) => {
        const base = ref._path;
        if (base[0] === '.info') assertWritable('update', base);
        if (values === null || typeof values !== 'object' || Array.isArray(values)) {
            throw new Error('update() failed: first argument must be an object containing the children to replace');
        }
        const ops: SbOp[] = [];
        const paths: string[][] = [];
        for (const rel of Object.keys(values)) {
            const full = base.concat(parsePath(rel));
            assertWritable('update', full);
            paths.push(full);
            ops.push(...writeOpsFor(full, values[rel]));
        }
        const seen = new Set(paths.map(describe));
        if (seen.size !== paths.length) throw new Error('update() failed: the same path is written twice');
        for (const full of paths) {
            for (let n = 1; n < full.length; n++) {
                const prefix = describe(full.slice(0, n));
                if (seen.has(prefix)) throw new Error('update() failed: path ' + prefix + ' is an ancestor of another path ' + describe(full));
            }
        }
        if (!ops.length) return Promise.resolve();
        if (purgeLikeOps(ops)) {
            if (!purgeRules?.intent(ops)) throw Object.assign(firebaseLikeError('write_recovery_pending', base), { txOutcome: 'not-applied', noRetry: true });
            return enqueueWrite(ops, base, true, true).then(() => undefined);
        }
        if (ops.length > SB_OPS_PER_WRITE && ops.some((op) => op.k === 'inc')) {
            throw new Error('update() failed: ' + ops.length + ' paths with increment() exceed the atomic write limit of ' + SB_OPS_PER_WRITE);
        }
        const writes: Array<Promise<unknown>> = [];
        for (let i = 0; i < ops.length; i += SB_OPS_PER_WRITE) writes.push(enqueueWrite(ops.slice(i, i + SB_OPS_PER_WRITE), base, true));
        return Promise.all(writes).then(() => undefined);
    };

    const { executePickupReset, pickupResetStatus } = createPickupResetRpc(db, sessionView, {
        rpc, writeSessionWitness, waitDeps, waitForWriteRecovery, waitForLink, noteServerTime, requestSync,
        applyWriteResult, notify, serverValueAt, nextWriteSeq, pending
    }, pickupResetRules, hooks);
    db.executePickupReset = executePickupReset as unknown as SupabaseDatabase['executePickupReset'];
    db.pickupResetStatus = pickupResetStatus as unknown as SupabaseDatabase['pickupResetStatus'];

    const putDocFromConflict = (path: string[], value: SbNode) => {
        if (path.length !== 2) return;
        const docs = server.get(path[0]);
        const entry = docs && docs.get(path[1]);
        if (entry && canonicalJson(entry.v) !== canonicalJson(value)) requestSync();
    };

    const recoveryTools = {
        hooks, writeJournal, purgeRules, writeSessionWitness, retireUnproven, claimRow, dropWrite, purgeRpc, purgeLikeOps, rpc, requestSync,
        serverNowSeen, companionRow, companionDecision, ledgerFollowUp, standaloneDeltaRow, neverSentRow, unsentRow, deltaRows, applyWriteResult
    };
    const transactionTools = {
        db, hooks, writeJournal, ledgerRules, retrySteps, pending, rpc, assertWritable, writeSessionWitness, standaloneDelta, deltaRows,
        queueDelta, neverSentRow, nextWriteSeq, requireCompanionRetry: recovery.requireRetry, holdWrite, dropWrite, waitDeps,
        waitForWriteRecovery, waitForLink, syncFresh, requestSync, scheduleRetry, setConnected, serverValueAt, serverNowSeen, serverNowIsOld,
        applyWriteResult, putDocFromConflict, notify, rpcFailureToError
    };
    db.runTransaction = <T>(ref: SupabaseReference<T>, updateFn: (value: NoInfer<T> | null) => NoInfer<T> | null | undefined) =>
        runTransaction(sessionView, transactionTools, ref, updateFn as TransactionUpdater) as Promise<BackendTransactionResult<T>>;

    db.goOnline = () => {
        if (closed) return;
        online = true;
        wakeWaiters();
        startRealtime();
        requestSync();
    };

    db.goOffline = () => {
        online = false;
        markServerTimeStale();
        stopRealtime();
        setConnected(false);
    };

    db.setTenantTopic = (topic: string | null) => {
        if (tenantTopic === topic) return;
        const changedShop = tenantTopic !== null && topic !== null;
        stopRealtime();
        tenantTopic = topic;
        if (changedShop) resetSyncView();
        startRealtime();
        if (authed && tenantTopic !== null) requestSync();
    };

    db.setAuthed = (value: boolean, scope?: string | null) => {
        const next = !!value;
        const nextScope = next && typeof scope === 'string' && scope ? scope : null;
        const changedScope = nextScope !== authScope;
        if (changedScope) {
            if (authScope !== null && nextScope !== null) resetSyncView();
            markAllDirty();
        }
        authScope = nextScope;
        setCacheScope(nextScope);
        if (authed === next) { if (authed && changedScope) requestSync(); return; }
        authed = next;
        if (authed) {
            startRealtime();
            requestSync();
        } else {
            stopRealtime();
        }
    };

    const resetSyncView = () => {
        recovery.reset();
        sessionEpoch++;
        wakeAllWriteSlotWaiters();
        clearDeferredSync();
        clearServerView();
        cursor = 0;
        pullFullHead = null;
        pullStage = null;
        pullStageAbove = 0;
        pullStageFrom = 0;
        answeredSeqs.clear();
        serverTenant = null;
        resetDocsCache();
        ready = false;
        forbidden = null;
        listeners.forEach((l) => { l.fired = false; l.last = null; });
        markAllDirty();
        setConnected(false);
        rejectAllSyncWaiters(new SbNetworkError('stale-sync', true));
    };

    db.resetForSignOut = () => {
        if (writeJournal && authScope && tenantTopic) {
            try {
                for (const row of writeJournal.list(authScope, tenantTopic)) {
                    if (row.discarded === true) writeJournal.remove(authScope, tenantTopic, row.opId);
                    else if (row.awaitingRecovery === true) cancelJournalRow(row);
                    else if (row.stage !== 'queued' && !(row.stage === 'purge-queued' && row.sentAfter === 0 && !row.uncertain)) { row.stage = 'cancelled'; writeJournal.put(row); }
                }
            } catch (e) { hooks.onListenerError(e); }
        }
        stopRealtime();
        authScope = null;
        authed = false;
        setCacheScope(null);
        tenantTopic = null;
        resetSyncView();
    };

    db.onBrowserOnline = () => {
        wakeWaiters();
        if (online) { startRealtime(); requestSync(); }
    };

    db.onBrowserOffline = () => {
        markServerTimeStale();
        setConnected(false);
    };

    db.start = () => {
        startRealtime();
        requestSync();
    };

    db.close = (reason?: string) => {
        closed = true;
        wakeAllWriteSlotWaiters();
        clearDeferredSync();
        Array.from(writeLocks.keys()).forEach(dropWrite);
        stopRealtime();
        if (retryTimer) clearTimeout(retryTimer);
        if (pollTimer) clearTimeout(pollTimer);
        cancelCacheSave();
        retryTimer = null;
        pollTimer = null;
        rejectAllSyncWaiters(new SbNetworkError('closed', true));
        wakeWaiters();
        listeners.clear();
        infoListeners.clear();
        void reason;
    };

    db.isReady = () => ready;
    db.recoveryState = () => {
        const own = pending.filter(w => w.scope === authScope && w.topic === tenantTopic);
        return { blocked: recovery.blocked(), recovering: recovery.active(),
            pending: own.length, pendingSince: own.length ? own[0].since : null };
    };
    db.resumeAcceptedSession = () => {
        if (closed || !writeSessionCurrent()) return false;
        recovery.forget();
        wakeWaiters();
        if (authed && tenantTopic) requestSync();
        return true;
    };
    db.retryWriteRecovery = () => {
        recovery.forget();
        requestSync();
        return waitForWriteRecovery();
    };
    db.discardPendingWrites = async () => {
        const out: { count: number; paths: string[]; failed?: number } = { count: 0, paths: [] };
        if (!writeJournal || !authScope || !tenantTopic) return out;
        const scope = authScope;
        const topic = tenantTopic;
        const epoch = sessionEpoch;
        const admitted = writeSessionWitness();
        const current = () => !closed && scope === authScope && topic === tenantTopic && epoch === sessionEpoch && admitted();
        if (!current()) { out.failed = 1; return out; }
        let rows: WriteJournalRow[] = [];
        try { rows = writeJournal.list(scope, topic); }
        catch (e) { out.failed = 1; recovery.blockAtLeast(1); return out; }
        for (const listed of rows) {
            if (!(await claimRow(listed.opId))) continue;
            try {
                if (!current()) { out.failed = (out.failed || 0) + 1; return out; }
                const row = writeJournal.list(scope, topic).find((x) => x.opId === listed.opId);
                if (!row) continue;
                if (row.discarded === true) {
                    writeJournal.remove(scope, topic, row.opId);
                    continue;
                }
                if (!cancelJournalRow(row)) { out.failed = (out.failed || 0) + 1; continue; }
                for (const op of row.ops) out.paths.push(op.p.join('/'));
                out.count++;
            } finally { dropWrite(listed.opId); }
        }
        if (!current()) { out.failed = (out.failed || 0) + 1; return out; }
        if (out.failed) {
            recovery.blockAtLeast(out.failed);
            recovery.report();
            return out;
        }
        recovery.reset();
        requestSync();
        return out;
    };
    db.cursor = () => cursor;
    db.snapshotState = () => {
        const out: Record<string, DocEntry> = {};
        server.forEach((docs, root) => docs.forEach((entry, key) => { out[docKey(root, key)] = entry; }));
        return { cursor, docs: out };
    };

    return db;
}
