import { isValidKey, nameCompare } from '../core/rtdb-key';
export { INVALID_KEY_RE, isValidKey, nameCompare, tryParseInt, utf8Length } from '../core/rtdb-key';
import { REGISTRY_RELEASES_ROOT, registryPurgeIntent, registryPurgeReceiptMatches, registryPurgeRowOps } from '../domain/registry-purge-proof';
import { txDisconnectResolving } from './tx-disconnect';
import { elapsedSince } from '../core/elapsed';
import { SERVER_CLOCK_DIVERGENCE_MS } from '../core/clock';
import { SB_DOCS_CACHE_VERSION, docsCacheRecordIsValid } from './supabase-docs-cache';
import { scanTransportIntent, scanTransportReceipt } from '../domain/scan-transport-proof';
import { SCAN_OPERATIONS_ROOT } from '../domain/scan-protocol';
import { WRITE_JOURNAL_MAX_BYTES } from './write-journal';

export const INVALID_PATH_RE = /[[\].#$\u0000-\u001F\u007F]/;
const ARRAY_KEY_RE = /^(0|[1-9]\d*)$/;
const MAX_DEPTH = 32;

export const SB_RPC_TIMEOUT_MS = 20000;
export const SB_SERVER_SAMPLE_MAX_RTT_MS = SB_RPC_TIMEOUT_MS;
export const SB_TX_MAX_RETRIES = 25;
export const SB_RETRY_STEPS_MS = [1000, 2000, 4000, 8000, 15000, 30000];
export const SB_POLL_REALTIME_MS = 300000;
export const SB_POLL_FALLBACK_MS = 30000;
export const SB_REALTIME_RETRY_STEPS_MS = [5000, 15000, 30000, 60000];
export const SB_CLOCK_SKEW_WARN_MS = 5 * 60 * 1000;
export const SB_PULL_PAGE = 2000;
export const SB_PULL_MAX_RESTARTS = 2;
export const SB_DOCS_CACHE_LOAD_MAX_MS = 3000;
export const SB_DOCS_CACHE_FIRST_SAVE_MS = 1500;
export const SB_DOCS_CACHE_MIN_INTERVAL_MS = 30000;
export const SB_OPS_PER_WRITE = 500;
export const SB_OP_REPLAY_SAFE_MS = 24 * 60 * 60 * 1000;
export const SB_WRITE_LOCK_PREFIX = 'zoew-sb-write:';
export const SB_SERVER_NOW_FRESH_MS = 10 * 60 * 1000;
export const SB_SELF_ECHO_GRACE_MS = 200;
export const SB_WRITE_SLOT_AGING_MS = 4000;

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

export function sbReplayRefusalProvesUnsent(error) {
    return error instanceof SbRpcError && SB_REPLAY_REFUSAL_PROOFS.some((proof) => proof.code === error.code && proof.message === error.message
        && (proof.detail === null || proof.detail === (error.detail || '')));
}

export const SB_PURGE_REFUSAL_PROOFS = Object.freeze([
    { code: 'PT409', message: 'purge-source-conflict' }
].map((proof) => Object.freeze(proof)));

export function sbPurgeRefusalProvesUnsent(error) {
    return error instanceof SbRpcError && SB_PURGE_REFUSAL_PROOFS.some((proof) => proof.code === error.code && proof.message === error.message);
}

const sbLedgerTagged = (value) => !!value && typeof value === 'object' && !Array.isArray(value) && typeof value.op === 'string';

const sbLedgerIntent = (intent) => !!intent && typeof intent === 'object' && (!!intent.companion || intent.kind === 'revenue-delta' || intent.kind === 'ledger-event');

const sbLedgerBody = (record) => {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return record === undefined ? null : record;
    const body = { ...record };
    delete body.op;
    delete body.ops;
    return body;
};

const sbMonthMoved = (base, next) => canonicalJson(sbLedgerBody(next))
    !== canonicalJson(sbLedgerBody(base === undefined || base === null ? { codDollar: 0, dodDollar: 0, totalCount: 0 } : base));

export function sbPlainCasRow(row) {
    return !!row && !row.intent && Array.isArray(row.ops) && row.ops.length > 0 && row.ops.every((op) => op && op.k === 'cas'
        && (!sbLedgerTagged(op.v) || !!op.x && typeof op.x === 'object' && !Array.isArray(op.x) && !sbMonthMoved(op.x, op.v))
        && !(Array.isArray(op.p) && op.p.length === 1 && op.p[0] === 'zoew_monthly_revenue_cod_dod'
            && op.v && typeof op.v === 'object' && Object.keys(op.v).some((month) => sbLedgerTagged(op.v[month]))
            && Object.keys(op.v).some((month) => sbMonthMoved(op.x && typeof op.x === 'object' ? op.x[month] : null, op.v[month]))));
}

export class SbNetworkError extends Error {
    unsent: boolean;
    constructor(message, unsent = false) {
        super(message);
        this.name = 'SbNetworkError';
        if (unsent) this.unsent = true;
    }
}

export class SbRpcError extends Error {
    code: string;
    status: number;
    detail: string;
    constructor(message, code, status, detail) {
        super(message);
        this.name = 'SbRpcError';
        this.code = code || '';
        this.status = status || 0;
        this.detail = detail || '';
    }
}

export class SbIncrement {
    delta: number;
    constructor(delta) {
        this.delta = delta;
    }
}

export function parsePath(path) {
    if (path === undefined || path === null || path === '') return [];
    if (typeof path !== 'string') throw new Error('Invalid path: expected a string');
    if (INVALID_PATH_RE.test(path)) throw new Error('Invalid path "' + path + '": paths must not contain ".", "#", "$", "[", or "]"');
    return path.split('/').filter((s) => s.length > 0);
}

function describe(path) {
    return '/' + path.join('/');
}

export function toCanonical(value, where, depth?) {
    const level = depth || 0;
    if (level > MAX_DEPTH) throw new Error('Value at ' + where + ' is nested too deeply');
    if (value === null) return null;
    if (value === undefined) throw new Error('Value contains undefined in property \'' + where + '\'');
    if (value instanceof SbIncrement) throw new Error('increment() is only valid at the write location: ' + where);
    const kind = typeof value;
    if (kind === 'number') {
        if (!Number.isFinite(value)) throw new Error('Value contains NaN or Infinity in property \'' + where + '\'');
        return value || 0;
    }
    if (kind === 'string' || kind === 'boolean') return value;
    if (kind !== 'object') throw new Error('Value contains a ' + kind + ' in property \'' + where + '\'');
    const out = Object.create(null);
    for (const key of Object.keys(value)) {
        if (!isValidKey(key)) throw new Error('Invalid key "' + key + '" in property \'' + where + '\'');
        const child = toCanonical(value[key], where + '/' + key, level + 1);
        if (child !== null) out[key] = child;
    }
    return Object.keys(out).length ? out : null;
}

export function exportVal(node) {
    if (node === null || typeof node !== 'object') return node === undefined ? null : node;
    const keys = Object.keys(node).sort(nameCompare);
    const obj = {};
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
        const array = [];
        for (const key in obj) array[key] = obj[key];
        return array;
    }
    return obj;
}

export function canonicalJson(node) {
    if (node === null || typeof node !== 'object') return JSON.stringify(node === undefined ? null : node);
    const keys = Object.keys(node).sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(node[k])).join(',') + '}';
}

export function getAt(node, segs) {
    let cur = node;
    for (const s of segs) {
        if (cur === null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, s)) return null;
        cur = cur[s];
    }
    return cur === undefined ? null : cur;
}

export function setAt(node, segs, value) {
    if (!segs.length) return value;
    const base = node !== null && typeof node === 'object' ? Object.assign(Object.create(null), node) : Object.create(null);
    const child = setAt(base[segs[0]] === undefined ? null : base[segs[0]], segs.slice(1), value);
    if (child === null) delete base[segs[0]];
    else base[segs[0]] = child;
    return Object.keys(base).length ? base : null;
}

function sameDocNode(a, b) {
    if (a === b) return true;
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => sameDocNode(a[key], b[key]));
}

function cloneCanonical(node) {
    return node === null || typeof node !== 'object' ? node : JSON.parse(JSON.stringify(node));
}

export function firebaseLikeError(code, path, reason?) {
    const text = code === 'permission_denied' ? 'Client doesn\'t have permission to access the desired data.'
        : code === 'disconnect' ? 'The transaction was interrupted by a lost connection.'
            : (reason || 'Unknown Error');
    const err: any = new Error(code + ' at ' + describe(path) + ': ' + text);
    err.code = code.toUpperCase();
    return err;
}

function disconnectError() {
    const err: any = new Error('disconnect');
    err.code = 'DISCONNECT';
    return err;
}

function newOpId() {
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

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

class SbSnapshot {
    ref: any;
    key: string | null;
    _node: any;
    serverClockSample: any;
    constructor(ref, node) {
        this.ref = ref;
        this.key = ref ? ref.key : null;
        this._node = node === undefined ? null : node;
    }
    val() {
        return exportVal(this._node);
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
    child(path) {
        const segs = parsePath(path);
        return new SbSnapshot(this.ref ? this.ref.child(path) : null, getAt(this._node, segs));
    }
    hasChild(path) {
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
    forEach(cb) {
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
    constructor(type, value) {
        this.type = type;
        this.value = value;
    }
}

export function sbOrderByKey() {
    return new SbQueryConstraint('orderByKey', null);
}

export function sbStartAt(value) {
    return new SbQueryConstraint('startAt', value);
}

export function sbEndBefore(value) {
    return new SbQueryConstraint('endBefore', value);
}

class SbQuery {
    _db: any;
    _path: string[];
    _start: string | null;
    _endBefore: string | null;
    ref: SbRef;
    constructor(ref, start, endBefore) {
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

export function sbQuery(ref, ...constraints) {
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

function sbQueryRange(ref) {
    return ref instanceof SbQuery ? { start: ref._start, endBefore: ref._endBefore } : null;
}

function sbRangeNode(node, range) {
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
    _db: any;
    _path: string[];
    key: string | null;
    constructor(db, path) {
        this._db = db;
        this._path = path;
        this.key = path.length ? path[path.length - 1] : null;
    }
    get parent() {
        return this._path.length ? new SbRef(this._db, this._path.slice(0, -1)) : null;
    }
    get root() {
        return new SbRef(this._db, []);
    }
    child(path) {
        if (typeof path !== 'string' || !path.length) throw new Error('Invalid path "' + path + '": paths must be non-empty strings');
        return new SbRef(this._db, this._path.concat(parsePath(path)));
    }
    toString() {
        return 'supabase:' + describe(this._path);
    }
    isEqual(other) {
        return !!other && other._db === this._db && describe(other._path) === describe(this._path);
    }
}

function docKey(root, key) {
    return root + '/' + key;
}

function opDocKeys(op) {
    if (op.p.length === 1) return ['#' + op.p[0]];
    return [docKey(op.p[0], op.p[1])];
}

function keysOverlap(a, b) {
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

function applyOpsToDocs(getDoc, ops) {
    const touched = new Map();
    const docOf = (root, key) => {
        const k = docKey(root, key);
        return touched.has(k) ? touched.get(k) : getDoc(root, key);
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

export function createSupabaseDatabase(transport, hooks, options?) {
    const opt = options || {};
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
    const docsCache = opt.docsCache || null;
    const writeJournal = opt.writeJournal || null;
    const liveWriteIds = new Set<string>();
    const writeLocks = new Map<string, () => void | Promise<void>>();
    const webLocks = () => (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function' ? navigator.locks : null);
    const holdWrite = (opId) => {
        liveWriteIds.add(opId);
        const locks = webLocks();
        if (!locks || writeLocks.has(opId)) return;
        let release;
        const held = new Promise<void>((resolve) => { release = resolve; });
        let granted = false;
        return new Promise<void>((resolve, reject) => {
            writeLocks.set(opId, () => { release(); if (!granted) reject(disconnectError()); });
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
    const dropWrite = (opId) => {
        liveWriteIds.delete(opId);
        const release = writeLocks.get(opId);
        if (!release) return;
        writeLocks.delete(opId);
        return release();
    };
    const claimRow = async (opId) => {
        if (liveWriteIds.has(opId)) return false;
        const locks = webLocks();
        if (!locks) {
            liveWriteIds.add(opId);
            return true;
        }
        let release;
        const held = new Promise<void>((resolve) => { release = resolve; });
        let released: Promise<void>;
        const granted = await new Promise<boolean>((resolve, reject) => {
            try {
                released = locks.request(SB_WRITE_LOCK_PREFIX + opId, { ifAvailable: true }, (lock) => { resolve(!!lock); return lock ? held : undefined; })
                    .then(() => {}, (error) => { reject(error); });
            } catch (e) { reject(e); }
        });
        if (!granted) return false;
        if (liveWriteIds.has(opId)) { release(); return false; }
        liveWriteIds.add(opId);
        writeLocks.set(opId, () => { release(); return released; });
        return true;
    };
    const companionRecoveries = new Map<string, () => boolean>();
    let companionRetryRequired = false;
    let recoveryBlocked = 0;
    let recoveredContext = null;
    let recoveringWrites = null;
    let retiredWrites = [];
    const cancelJournalRow = (row) => {
        if (!writeJournal || !row || row.discarded === true) return true;
        try { if (writeJournal.remove(row.scope, row.topic, row.opId)) return true; }
        catch (e) { hooks.onListenerError(e); }
        try { return writeJournal.put(Object.assign({}, row, { stage: 'unresolved', discarded: true })) === true; }
        catch (e) { hooks.onListenerError(e); return false; }
    };
    const cacheFirstSaveMs = opt.docsCacheFirstSaveMs || SB_DOCS_CACHE_FIRST_SAVE_MS;
    const cacheMinIntervalMs = opt.docsCacheMinIntervalMs || SB_DOCS_CACHE_MIN_INTERVAL_MS;
    const cacheLoadMaxMs = opt.docsCacheLoadMaxMs || SB_DOCS_CACHE_LOAD_MAX_MS;
    const server = new Map();
    const listeners = new Set();
    const infoListeners = new Set();
    const pending = [];
    let cursor = 0;
    let pullFullHead = null;
    let cacheScope = null;
    let cacheTried = false;
    let cacheTenant = null;
    let serverTenant = null;
    let cacheSaveTimer = null;
    let lastCacheSaveAt = 0;
    let cacheGeneration = 0;
    let sessionEpoch = 0;
    let authScope = null;
    let ready = false;
    let pullStage = null;
    let pullStageAbove = 0;
    let pullStageFrom = 0;
    const answeredSeqs = new Map();
    let syncing = false;
    let wantSync = false;
    const syncWaiters: Array<{ resolve: () => void; reject: (error: any) => void }> = [];
    let activeSyncBatch: Array<{ resolve: () => void; reject: (error: any) => void }> = [];
    const settleSyncBatch = (batch, error?) => {
        for (const waiter of batch) {
            if (error) waiter.reject(error);
            else waiter.resolve();
        }
    };
    const rejectAllSyncWaiters = (error) => {
        settleSyncBatch(activeSyncBatch.splice(0), error);
        settleSyncBatch(syncWaiters.splice(0), error);
    };
    let online = true;
    let connected = false;
    let serverOffset = 0;
    let serverNowSeen = 0;
    let serverNowSeenAt = 0;
    const serverNowIsOld = () => serverTimeStale || !(serverNowSeen > 0) || elapsedSince(serverNowSeenAt) > SB_SERVER_NOW_FRESH_MS;
    let serverTimeStale = false;
    let offsetKnown = false;
    let serverClockSample = null;
    let serverClockSampleVersion = 0;
    let retryAttempt = 0;
    let retryTimer = null;
    let pollTimer = null;
    let realtimeHealthy = false;
    let unsubscribeRealtime = null;
    let realtimeGeneration = 0;
    let realtimeRetryTimer = null;
    let realtimeRetryAttempt = 0;
    let clockSkewWarned = false;
    let tenantTopic = null;
    let forbidden = null;
    let closed = false;
    let authed = false;
    const waiters = new Set();
    const dirtyRoots = new Set();
    let dirtyAll = true;
    let writeSlotBusy = false;
    let writeSlotGen = 0;
    let writeSlotOrder = 0;
    const writeSlotQueue: Array<{ priority: number; seq: number; queuedAt: number; grant: () => void; cancel: () => void }> = [];
    let writeRpcInFlight = 0;
    let deferredSyncSeq = 0;
    let deferredSyncTimer: ReturnType<typeof setTimeout> | null = null;
    let barcodeHoldersRpc = true;
    const batchRpcMissing: string[] = [];
    const db: any = { _sb: true };

    const clearDeferredSync = () => {
        deferredSyncSeq = 0;
        if (deferredSyncTimer) { clearTimeout(deferredSyncTimer); deferredSyncTimer = null; }
    };
    const flushDeferredSync = () => {
        if (!deferredSyncSeq) return;
        if (deferredSyncSeq <= cursor) {
            clearDeferredSync();
            return;
        }
        if (writeRpcInFlight === 0) {
            const target = deferredSyncSeq;
            clearDeferredSync();
            if (target > cursor) requestSync();
        }
    };
    const writeSlotPriority = (fn: string, args: any) => {
        if (fn !== 'zoe_write' || !Array.isArray(args?.p_ops) || !args.p_ops.length) return 6;
        const ops = args.p_ops;
        for (const op of ops) {
            if (Array.isArray(op?.p) && op.p[0] === SCAN_OPERATIONS_ROOT) {
                const phase = op.v && typeof op.v === 'object' ? op.v.phase : null;
                if (phase === 'committed' || phase === 'cancelled') return 6;
                if (phase === 'prepared') return 3;
                if (phase === 'admitted') return 1;
            }
        }
        if (ops.length === 1 && Array.isArray(ops[0]?.p)) {
            const root = ops[0].p[0];
            if (root === 'zoew_barcode_registry') return 2;
            if (root === 'zoew_monthly_revenue_cod_dod') return 4;
            if (root === 'zoew_scan_history_cod_dod') return 5;
        }
        return 6;
    };
    const grantNextWriteSlot = () => {
        if (writeSlotBusy || !writeSlotQueue.length) return;
        let bestIdx = 0;
        let best = writeSlotQueue[0];
        let bestPrio = elapsedSince(best.queuedAt) >= SB_WRITE_SLOT_AGING_MS ? 99 : best.priority;
        for (let i = 1; i < writeSlotQueue.length; i++) {
            const cand = writeSlotQueue[i];
            const prio = elapsedSince(cand.queuedAt) >= SB_WRITE_SLOT_AGING_MS ? 99 : cand.priority;
            if (prio > bestPrio || prio === bestPrio && cand.seq < best.seq) {
                bestIdx = i;
                best = cand;
                bestPrio = prio;
            }
        }
        writeSlotQueue.splice(bestIdx, 1);
        writeSlotBusy = true;
        best.grant();
    };
    const wakeAllWriteSlotWaiters = () => {
        writeSlotGen++;
        writeSlotBusy = false;
        const list = writeSlotQueue.splice(0);
        for (const entry of list) entry.cancel();
    };
    const acquireWriteSlot = async (epoch: number, admitted: () => boolean, priority: number) => {
        if (closed || epoch !== sessionEpoch || !admitted()) throw new SbNetworkError('local session closed', true);
        const slotGen = writeSlotGen;
        if (!writeSlotBusy) {
            writeSlotBusy = true;
        } else {
            await new Promise<void>((resolve, reject) => {
                writeSlotQueue.push({
                    priority,
                    seq: ++writeSlotOrder,
                    queuedAt: Date.now(),
                    grant: resolve,
                    cancel: () => reject(new SbNetworkError('local session closed', true))
                });
            });
        }
        let released = false;
        const release = () => {
            if (released) return;
            released = true;
            if (slotGen !== writeSlotGen) return;
            writeSlotBusy = false;
            grantNextWriteSlot();
        };
        if (closed || epoch !== sessionEpoch || !admitted()) {
            release();
            throw new SbNetworkError('local session closed', true);
        }
        return release;
    };

    const markDirty = (root) => { if (!dirtyAll) dirtyRoots.add(root); };
    const markAllDirty = () => { dirtyAll = true; dirtyRoots.clear(); };
    const markOpsDirty = (ops) => { for (const op of ops) markDirty(op.p[0]); };
    const clearServerView = () => { server.clear(); markAllDirty(); };

    const serverDoc = (root, key) => {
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
        const overlay = new Map();
        const getDoc = (root, key) => {
            if (key === null) {
                const base = serverDoc(root, null) || {};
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
            return overlay.has(k) ? overlay.get(k) : serverDoc(root, key);
        };
        for (const w of pending) {
            if (!w.overlay || w.scope !== authScope || w.topic !== tenantTopic) continue;
            applyOpsToDocs(getDoc, w.ops).forEach((v, k) => overlay.set(k, v));
        }
        return getDoc;
    };

    const valueAt = (path, docs?) => {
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

    const serverValueAt = (path) => {
        if (path.length === 1) return serverDoc(path[0], null);
        return getAt(serverDoc(path[0], path[1]), path.slice(2));
    };

    const putDocIn = (target, root, key, value, seq) => {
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

    const putDoc = (root, key, value, seq) => putDocIn(server, root, key, value, seq);

    const putAnsweredDoc = (d) => {
        answeredSeqs.set(d.r + '/' + d.k, d.s);
        putDoc(d.r, d.k, d.v === undefined ? null : d.v, d.s);
    };

    const loadCacheWithin = (scope) => new Promise<any>((resolve) => {
        let finished = false;
        let timer = null;
        const finish = (value) => {
            if (finished) return;
            finished = true;
            if (timer !== null) clearTimeout(timer);
            resolve(value);
        };
        timer = setTimeout(() => finish(null), cacheLoadMaxMs);
        try {
            Promise.resolve(docsCache.load(scope)).then(finish, () => finish(null));
        } catch (e) {
            finish(null);
        }
    });

    const seedFromCache = (rec) => {
        for (const d of rec.docs) putDoc(d[0], d[1], d[2], d[3]);
        cursor = rec.cursor;
        cacheTenant = rec.tenant;
    };

    const clearDocsCache = () => {
        if (!docsCache) return;
        try { Promise.resolve(docsCache.clear()).catch(() => {}); } catch (e) {}
    };

    const saveDocsCacheNow = () => {
        if (closed || !authed || !cacheScope || !serverTenant || cursor <= 0 || pullStage) return;
        if (syncing) { scheduleCacheSave(); return; }
        const docs = [];
        server.forEach((entries, root) => entries.forEach((entry, key) => { if (entry.v !== null) docs.push([root, key, entry.v, entry.s]); }));
        const scope = cacheScope;
        const generation = cacheGeneration;
        lastCacheSaveAt = Date.now();
        try {
            Promise.resolve(docsCache.save(scope, { v: SB_DOCS_CACHE_VERSION, scope, tenant: serverTenant, cursor, docs })).then(() => {
                if (generation !== cacheGeneration) clearDocsCache();
            }, () => {});
        } catch (e) {}
    };

    function scheduleCacheSave() {
        if (!docsCache || !cacheScope || !serverTenant || cacheSaveTimer || closed) return;
        const wait = lastCacheSaveAt ? Math.max(cacheFirstSaveMs, cacheMinIntervalMs - elapsedSince(lastCacheSaveAt)) : cacheFirstSaveMs;
        cacheSaveTimer = setTimeout(() => {
            cacheSaveTimer = null;
            saveDocsCacheNow();
        }, wait);
    }

    const fireListener = (l, getDoc?) => {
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
        let getDoc = null;
        listeners.forEach((l: any) => {
            if (!all && l.fired && !(l.path.length ? roots.has(l.path[0]) : roots.size > 0)) return;
            if (!getDoc) getDoc = effectiveDocs();
            fireListener(l, getDoc);
        });
    };

    const fireInfo = () => {
        infoListeners.forEach((l: any) => {
            if (l.kind === 'offset' && !offsetKnown) return;
            const value = l.kind === 'connected' ? connected : (offsetKnown ? serverOffset : 0);
            const json = JSON.stringify(l.kind === 'offset' && offsetKnown ? [value, connected, serverClockSampleVersion] : value);
            if (l.fired && json === l.last) return;
            l.fired = true;
            l.last = json;
            const snapshot = new SbSnapshot(l.ref, value);
            if (l.kind === 'offset') snapshot.serverClockSample = serverClockSample;
            try { l.cb(snapshot); } catch (e) { hooks.onListenerError(e); }
        });
    };

    const setConnected = (value) => {
        value = !!value && online && (navigator.onLine as boolean) !== false;
        if (connected === value) return;
        connected = value;
        fireInfo();
    };

    const noteServerTime = (now, t0, wallStarted) => {
        const sampledAt = performance.now();
        const roundTrip = sampledAt - t0;
        const wallNow = Date.now();
        const wallRoundTrip = wallNow - wallStarted;
        if (typeof now !== 'number' || !Number.isFinite(now) || now <= 0 || !Number.isFinite(roundTrip) || roundTrip < 0 || roundTrip > SB_SERVER_SAMPLE_MAX_RTT_MS
            || !Number.isFinite(wallRoundTrip) || Math.abs(wallRoundTrip - roundTrip) > SERVER_CLOCK_DIVERGENCE_MS) return;
        const epochMs = now;
        const estimateEpochMs = Math.round(now + roundTrip / 2);
        serverClockSample = Object.freeze({ epochMs, estimateEpochMs, uncertaintyMs: Math.max(roundTrip, wallRoundTrip), monotonicMs: sampledAt, wallMs: wallNow, source: 'supabase-rpc' });
        serverClockSampleVersion++;
        serverOffset = estimateEpochMs - wallNow;
        serverNowSeen = now;
        serverNowSeenAt = wallNow;
        serverTimeStale = false;
        offsetKnown = true;
        if (!clockSkewWarned && Math.abs(serverOffset) > SB_CLOCK_SKEW_WARN_MS && hooks.onClockSkew) {
            clockSkewWarned = true;
            hooks.onClockSkew(serverOffset);
        }
        fireInfo();
    };

    const rpc = async (fn, args, intent?, unjournaled?, writeTopic?, ownerCurrent?) => {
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
            let journalRow = null;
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
                    ops: args.p_ops, queuedAt: Date.now() }, { writeProtocol: 2, stage: 'sent', sentAfter: priorMaySent && prior.sentAfter > 0 ? prior.sentAfter : serverNowSeen },
                    priorMaySent ? { uncertain: true } : {});
                if (sbLedgerIntent(intent) && !journalRow.intent) journalRow.intent = intent;
                if (!writeJournal.put(journalRow)) {
                    if (prior && !priorMaySent && typeof ownerCurrent === 'function') writeJournal.remove(prior.scope, prior.topic, prior.opId);
                    throw new SbRpcError('write journal unavailable', 'write_journal', 0, '');
                }
            }
            let data;
            try {
                if (!admitted()) throw new SbNetworkError('local session closed', true);
                data = await transport.rpc(fn === 'zoe_write' ? 'zoe_write_v2' : fn,
                    fn === 'zoe_write' ? Object.assign({}, args, { p_expected_tenant: topic.slice(4) }) : args, rpcTimeoutMs);
                if (!admitted()) throw new SbNetworkError('local session closed');
                if (fn === 'zoe_write' && (!data || typeof data !== 'object' || Array.isArray(data)
                    || data.ok !== true && data.conflict !== true)) throw new SbRpcError('write reply unreadable', 'bad_response', 0, '');
            } catch (e) {
                if (journalRow) {
                    let retained = null;
                    try { retained = writeJournal.list(journalRow.scope, journalRow.topic).find((row) => row.opId === journalRow.opId); }
                    catch (error) { hooks.onListenerError(error); }
                    if (retained && retained.discarded !== true) {
                        if (e instanceof SbNetworkError && e.unsent) {
                            if (retained.stage !== 'unresolved') retained.stage = retained.uncertain
                                ? !authed || authScope !== retained.scope || tenantTopic !== retained.topic ? 'cancelled' : 'sent' : 'queued';
                            writeJournal.put(retained);
                        } else if (e instanceof SbNetworkError || e instanceof SbRpcError && e.code === 'bad_response') {
                            retained.uncertain = true;
                            if (retained.stage !== 'unresolved') retained.stage = !authed || authScope !== retained.scope || tenantTopic !== retained.topic ? 'cancelled' : 'sent';
                            writeJournal.put(retained);
                        } else if (soleDeltaRow(retained) && (!retained.uncertain || sbReplayRefusalProvesUnsent(e))) writeJournal.put(unsentRow(retained));
                        else if (retained.uncertain && !sbPlainCasRow(retained)) { retained.stage = 'unresolved'; writeJournal.put(retained); }
                        else writeJournal.remove(retained.scope, retained.topic, retained.opId);
                    }
                }
                if (fn === 'zoe_write' && e instanceof SbRpcError && e.code === 'bad_response') throw new SbNetworkError('write reply unreadable');
                throw e;
            }
            if (journalRow && admitted() && (data.ok || data.conflict && (!journalRow.uncertain || journalRow.sentAfter > 0 && Number.isFinite(data.now)
                && data.now - journalRow.sentAfter >= 0 && data.now - journalRow.sentAfter <= SB_OP_REPLAY_SAFE_MS))) {
                if (data.ok && journalRow.intent && journalRow.intent.follows) writeJournal.remove(journalRow.scope, journalRow.topic, journalRow.intent.follows);
                if (data.ok || !soleDeltaRow(journalRow)) writeJournal.remove(journalRow.scope, journalRow.topic, journalRow.opId);
                else writeJournal.put(unsentRow(journalRow));
            }
            if (!closed && epoch === sessionEpoch && topic === tenantTopic) {
                if (fn === 'zoe_now') noteServerTime(data, t0, wallStarted);
                else if (fn !== 'zoe_purge_execute_v1' && fn !== 'zoe_purge_status_v1'
                    && fn !== 'zoe_pickup_reset_execute_v1' && fn !== 'zoe_pickup_reset_status_v1'
                    && data && typeof data === 'object' && typeof data.now === 'number') noteServerTime(data.now, t0, wallStarted);
            }
            return data;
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
    const retireUnproven = (row) => {
        const owner = row.topic === 'zoe:' + serverTenant ? unprovenOwner(row.ops, row.intent) : '';
        return owner && writeJournal.remove(row.scope, row.topic, row.opId) === true ? owner : '';
    };
    const purgeLikeOps = (ops) => ops.some(op => op?.p?.[0] === REGISTRY_RELEASES_ROOT && op.v !== null
        || op?.p?.[0] === 'zoew_trash_consumptions' && op.v?.kind === 'purge')
        || ops.some(op => op?.p?.[0] === 'zoew_recently_deleted_cod_dod' && op.v === null)
            && ops.some(op => op?.p?.[0] === 'zoew_barcode_registry' && op.v === null);
    const purgeScopedIntent = (row) => {
        if (!purgeRules || !row || typeof row.scope !== 'string' || typeof row.topic !== 'string' || !row.topic.startsWith('zoe:')
            || row.topic.length <= 4 || !/^[A-Za-z0-9_-]{16,64}$/.test(row.opId) || row.intent) return null;
        const split = row.scope.lastIndexOf('|');
        const uid = row.scope.slice(split + 1);
        const intent = split > 0 && uid ? purgeRules.intent(row.ops) : null;
        if (!intent || !intent.receipts.every(receipt => receipt.releasedBy === uid && receipt.scope === row.scope.slice(0, split) + '#' + row.topic.slice(4))) return null;
        return intent;
    };
    const purgeContext = async (row) => {
        const intent = row?.v === 1 && row.writeProtocol === 3 ? purgeScopedIntent(row) : null;
        if (!intent || typeof row.purgeHash !== 'string' || !/^[a-f0-9]{64}$/.test(row.purgeHash)
            || await purgeRules.hash(row.ops) !== row.purgeHash) throw new SbRpcError('purge context unverified', 'purge_context', 0, '');
        const first = intent.receipts[0];
        return { v: 1, tenant: row.topic.slice(4), actorUid: first.releasedBy, opId: row.opId, hash: row.purgeHash,
            sourceId: intent.sourceId, generation: first.generation, deletedAt: first.deletedAt, rowBirth: first.rowBirth, rowCount: first.rowCount };
    };
    const purgeRpc = async (row, readOnly) => {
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
            const age = serverNowSeen - prior.sentAfter;
            if (!(prior.stage === 'purge-queued' && prior.sentAfter === 0 && !prior.uncertain
                || (prior.stage === 'sent' || prior.stage === 'cancelled') && prior.sentAfter > 0 && age >= 0 && age <= SB_OP_REPLAY_SAFE_MS)) {
                throw new SbRpcError('purge journal changed', 'purge_context', 0, '');
            }
            if (serverNowIsOld()) throw new SbNetworkError('server time unavailable', true);
            const sent = Object.assign({}, prior, { stage: 'sent', awaitingRecovery: false,
                sentAfter: prior.sentAfter > 0 ? prior.sentAfter : serverNowSeen });
            if (!(sent.sentAfter > 0) || JSON.stringify(sent).length > WRITE_JOURNAL_MAX_BYTES || !writeJournal.put(sent)) {
                throw new SbRpcError('write journal unavailable', 'write_journal', 0, '');
            }
        }
        let data;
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
    const companionRow = (row) => !!(ledgerRules && row && row.intent && typeof row.intent === 'object' && row.intent.kind === 'revenue-delta'
        && row.intent.companion && typeof row.intent.companion === 'object' && typeof row.intent.companion.path === 'string'
        && Array.isArray(row.ops) && row.ops.length === 1 && row.ops[0].k === 'cas');
    const standaloneDelta = (intent) => !!(ledgerRules && intent && typeof intent === 'object' && intent.kind === 'revenue-delta' && !intent.companion);
    const standaloneDeltaRow = (row) => !!(row && standaloneDelta(row.intent) && Array.isArray(row.ops) && row.ops.length === 1 && row.ops[0].k === 'cas');
    const neverSentRow = (row) => row.stage === 'queued' && row.uncertain !== true;
    const unsentRow = (row) => ({ ...row, stage: 'queued', sentAfter: 0, uncertain: false });
    const soleDeltaRow = (row) => standaloneDeltaRow(row) && !writeJournal.list(row.scope, row.topic).some((x) => x.opId === row.intent.follows);
    const deltaRows = (scope, topic, intent) => writeJournal.list(scope, topic).filter((row) => row.intent && row.intent.token === intent.token && row.opId !== intent.follows);
    const queueDelta = (scope, topic, opId, op, intent) => {
        const earlier = deltaRows(scope, topic, intent).filter((row) => neverSentRow(row) && row.opId !== opId);
        if (!writeJournal.put(unsentRow({ v: 1, scope, topic, opId, ops: [op], queuedAt: Date.now(), writeProtocol: 2, intent }))) return;
        for (const row of earlier) writeJournal.remove(scope, topic, row.opId);
    };
    const companionDecision = (row) => {
        const intent = row.intent;
        const op = row.ops[0];
        let held = intent.companion ? ledgerRules.state(exportVal(cloneCanonical(serverValueAt(parsePath(intent.companion.path)))), intent.companion) : 'holds';
        if (held === 'absent' && typeof ledgerRules.copy === 'function' && Number(intent.companion.createdAt) > 0) {
            held = ledgerRules.copy(['zoew_scan_history_cod_dod', 'zoew_recently_deleted_cod_dod']
                .map((root) => exportVal(cloneCanonical(serverValueAt(parsePath(root))))), intent.companion);
        }
        const witnessed = ledgerRules.witness(exportVal(cloneCanonical(serverValueAt(op.p))), exportVal(cloneCanonical(op.x === undefined ? null : op.x)), intent);
        if (witnessed === 'applied') {
            if (held !== 'prior') return null;
            const undo = { ...intent, token: String(intent.token).replace(/^op_/, 'op_r'), cod: -(Number(intent.cod) || 0), dod: -(Number(intent.dod) || 0), count: -(Number(intent.count) || 0) };
            delete undo.companion;
            return undo;
        }
        if (held !== 'holds') return null;
        if (witnessed !== 'not-applied' && !neverSentRow(row) && typeof ledgerRules.superseded === 'function'
            && ledgerRules.superseded(exportVal(cloneCanonical(serverValueAt(op.p))), exportVal(cloneCanonical(op.x === undefined ? null : op.x)), intent)) return 'hold';
        const apply = { ...intent };
        delete apply.companion;
        return apply;
    };
    const ledgerFollowUp = async ({ intent, opId }, current) => {
        if (!current()) return false;
        const updater: any = Object.assign((latest) => {
            if (!current() || ledgerRules.witness(latest, null, intent) === 'applied') return;
            return ledgerRules.update(latest, intent);
        }, { connectionIntent: { ...intent, follows: opId }, txOutcomeWitness: (server, prior) => ledgerRules.witness(server, prior, intent) });
        try {
            const result = await db.runTransaction(db.ref(intent.bucket === 'daily' ? 'zoew_daily_revenue_cod_dod/' + intent.key : 'zoew_monthly_revenue_cod_dod'), updater);
            return !!(result && (result.committed || ledgerRules.witness(result.snapshot?.val(), null, intent) === 'applied'));
        } catch (e) { hooks.onListenerError(e); return false; }
    };
    const recoverWrites = () => {
        const admitted = writeSessionWitness();
        if (!writeJournal || !authed || !authScope || !tenantTopic || !admitted()) return Promise.resolve();
        const context = authScope + '\n' + tenantTopic;
        if (recoveredContext === context && !companionRetryRequired) return Promise.resolve();
        if (recoveringWrites) return recoveringWrites;
        const scope = authScope; const topic = tenantTopic; const epoch = sessionEpoch;
        const current = () => !closed && authed && scope === authScope && topic === tenantTopic && epoch === sessionEpoch && admitted();
        const followUps = [];
        const holdRow = (row) => {
            const owner = retireUnproven(row);
            if (owner) retiredWrites.push({ owner, ops: row.ops, context });
            else recoveryBlocked++;
        };
        const running = (async () => {
            recoveryBlocked = 0;
            companionRetryRequired = false;
            let rows;
            try {
                const kept = writeJournal.list(scope, topic);
                const waits = (row) => standaloneDeltaRow(row) && neverSentRow(row);
                rows = [...kept.filter((row) => !waits(row)), ...kept.filter(waits)];
            } catch (e) {
                if (current()) {
                    recoveryBlocked = 1;
                    recoveredContext = context;
                    if (typeof hooks.onWriteRecovery === 'function') hooks.onWriteRecovery({ blocked: 1 });
                }
                return;
            }
            const companions = [];
            try {
                for (const listed of rows) {
                    if (!current()) return;
                    const owner = companionRecoveries.get(listed.opId);
                    if (owner && !owner()) {
                        companionRecoveries.delete(listed.opId);
                        await dropWrite(listed.opId);
                        if (!current()) return;
                    }
                    if (!(await claimRow(listed.opId))) continue;
                    const kept = current() ? writeJournal.list(scope, topic) : [];
                    const row = kept.find((x) => x.opId === listed.opId);
                    if (!row || kept.some((x) => x.intent && x.intent.follows === row.opId)) {
                        dropWrite(listed.opId);
                        if (!current()) return;
                        continue;
                    }
                    if (row.intent && row.intent.follows) writeJournal.remove(scope, topic, row.intent.follows);
                    if (row.discarded === true || standaloneDeltaRow(row) && neverSentRow(row) && deltaRows(scope, topic, row.intent).length > 1) {
                        writeJournal.remove(scope, topic, row.opId);
                        dropWrite(row.opId);
                        continue;
                    }
                    if (row.awaitingRecovery === true) {
                        holdRow(row);
                        dropWrite(row.opId);
                        continue;
                    }
                    if (row.writeProtocol === 3) {
                        try {
                            const answer = await purgeRpc(row, true);
                            if (!current()) return;
                            if (answer.purge.outcome === 'applied') {
                                if (!writeJournal.remove(scope, topic, row.opId)) recoveryBlocked++;
                                requestSync();
                            } else {
                                const age = serverNowSeen - row.sentAfter;
                                const unsent = row.stage === 'purge-queued' && row.sentAfter === 0 && !row.uncertain;
                                if (unsent || (row.stage === 'sent' || row.stage === 'cancelled') && row.sentAfter > 0 && age >= 0 && age <= SB_OP_REPLAY_SAFE_MS) {
                                    const applied = await purgeRpc(row, false);
                                    if (!current()) return;
                                    if (applied.purge.outcome === 'applied') {
                                        if (!writeJournal.remove(scope, topic, row.opId)) recoveryBlocked++;
                                        requestSync();
                                    } else holdRow(row);
                                } else holdRow(row);
                            }
                        } catch (error) {
                            if (error instanceof SbNetworkError) throw error;
                            if (sbPurgeRefusalProvesUnsent(error)) {
                                if (!writeJournal.remove(scope, topic, row.opId) && current()) recoveryBlocked++;
                                requestSync();
                            } else if (current()) {
                                if (error.code === 'purge_context') recoveryBlocked++;
                                else holdRow(row);
                                hooks.onListenerError(error);
                            }
                        }
                        finally { dropWrite(row.opId); }
                        continue;
                    }
                    if (row.writeProtocol !== 2 && !(row.stage === 'queued' && row.sentAfter === 0 && !row.uncertain)) {
                        if (topic === 'zoe:' + serverTenant && sbPlainCasRow(row)) writeJournal.remove(scope, topic, row.opId);
                        else recoveryBlocked++;
                        dropWrite(row.opId);
                        continue;
                    }
                    if (companionRow(row)) { companions.push(row); continue; }
                    let undecided = null;
                    try {
                        const scan = scanTransportIntent(row.ops);
                        if (scan && topic === 'zoe:' + serverTenant) {
                            const answer = await rpc('zoe_read', { p_root: SCAN_OPERATIONS_ROOT, p_key: scan.operation.id });
                            if (!current()) return;
                            const receipt = Array.isArray(answer?.docs) ? answer.docs.find(doc => doc.k === scan.operation.id)?.v : null;
                            const uid = scope.slice(scope.lastIndexOf('|') + 1);
                            if (scanTransportReceipt(scan, receipt, uid)) {
                                writeJournal.remove(scope, topic, row.opId);
                                continue;
                            }
                        }
                        const purge = registryPurgeIntent(row.ops) || purgeRules?.intent(row.ops);
                        const releasingUid = scope.slice(scope.lastIndexOf('|') + 1);
                        if (purge && topic === 'zoe:' + serverTenant && purge.receipts.every(receipt => receipt.releasedBy === releasingUid)) {
                            const receipts = await Promise.all(purge.receipts.map(async receipt => {
                                const answer = await rpc('zoe_read', { p_root: REGISTRY_RELEASES_ROOT, p_key: receipt.id });
                                return Array.isArray(answer?.docs) ? answer.docs.find(doc => doc.k === receipt.id)?.v : null;
                            }));
                            if (!current()) return;
                            if (receipts.every((receipt, index) => registryPurgeReceiptMatches(purge.receipts[index], receipt))) {
                                writeJournal.remove(scope, topic, row.opId);
                                continue;
                            }
                        }
                        if (purgeLikeOps(row.ops) && (!purge || row.ops.length > SB_OPS_PER_WRITE)) { recoveryBlocked++; continue; }
                        const age = serverNowSeen - row.sentAfter;
                        if (topic !== 'zoe:' + serverTenant || row.stage === 'unresolved' || (row.stage !== 'queued' || row.uncertain === true)
                            && (!(row.sentAfter > 0) || !(age >= 0 && age <= SB_OP_REPLAY_SAFE_MS))) {
                            if (topic === 'zoe:' + serverTenant && sbPlainCasRow(row)) writeJournal.remove(scope, topic, row.opId);
                            else if (topic === 'zoe:' + serverTenant && standaloneDeltaRow(row)) undecided = row;
                            else holdRow(row);
                            continue;
                        }
                        let res;
                        try { res = await rpc('zoe_write', { p_op_id: row.opId, p_ops: row.ops }, undefined, false, row.topic); }
                        catch (error) {
                            if (!(error instanceof SbRpcError) || error.status === 401 || error.message === 'forbidden') throw error;
                            if (!current()) return;
                            if (writeJournal.list(scope, topic).some((x) => x.opId === row.opId)) {
                                const unsent = sbReplayRefusalProvesUnsent(error);
                                if (standaloneDeltaRow(row) && (unsent || neverSentRow(row))) undecided = unsentRow(row);
                                else if (unsent) writeJournal.remove(scope, topic, row.opId);
                                else holdRow(row);
                            }
                            hooks.onListenerError(error);
                            continue;
                        }
                        if (!current()) return;
                        if (res && res.ok) applyWriteResult(res);
                        else if (res && res.conflict && (sbPlainCasRow(row) || row.sentAfter > 0 && Number.isFinite(res.now)
                            && res.now - row.sentAfter >= 0 && res.now - row.sentAfter <= SB_OP_REPLAY_SAFE_MS)) {
                            if (standaloneDeltaRow(row)) undecided = unsentRow(row);
                            else writeJournal.remove(scope, topic, row.opId);
                        } else if (standaloneDeltaRow(row)) undecided = row;
                        else holdRow(row);
                    } finally { if (undecided) companions.push(undecided); else dropWrite(row.opId); }
                }
                for (const row of companions) {
                    if (!current()) return;
                    if (topic !== 'zoe:' + serverTenant) { recoveryBlocked++; continue; }
                    const decided = companionDecision(row);
                    if (decided === 'hold') recoveryBlocked++;
                    else if (decided) {
                        followUps.push({ intent: decided, opId: row.opId });
                        companionRecoveries.set(row.opId, current);
                    } else writeJournal.remove(scope, topic, row.opId);
                }
            } finally {
                for (const row of companions) if (companionRecoveries.get(row.opId) !== current) dropWrite(row.opId);
            }
            if (current()) {
                recoveredContext = context;
                const retired = retiredWrites.filter((row) => row.context === context);
                retiredWrites = [];
                if (typeof hooks.onWriteRecovery === 'function') hooks.onWriteRecovery({ blocked: recoveryBlocked, retired });
            }
        })();
        recoveringWrites = running;
        running.finally(() => { if (recoveringWrites === running) recoveringWrites = null; }).then(async () => {
            let failed = 0;
            try {
                for (const followUp of followUps) {
                    if (!current()) return;
                    const settled = await ledgerFollowUp(followUp, current);
                    if (settled) writeJournal.remove(scope, topic, followUp.opId);
                    if (!current()) return;
                    if (!settled) failed++;
                }
            } finally {
                for (const followUp of followUps) {
                    if (companionRecoveries.get(followUp.opId) === current) {
                        dropWrite(followUp.opId);
                        companionRecoveries.delete(followUp.opId);
                    }
                }
                if (current() && followUps.length) {
                    recoveryBlocked += failed;
                    if (failed) companionRetryRequired = true;
                    if (typeof hooks.onWriteRecovery === 'function') hooks.onWriteRecovery({ blocked: recoveryBlocked });
                }
            }
        }).catch(() => {});
        return running;
    };

    const waitForWriteRecovery = async () => {
        if (!writeJournal) return;
        if (!ready || recoveredContext !== authScope + '\n' + tenantTopic) {
            await new Promise<void>((resolve) => {
                const wait = () => { if (closed || ready && recoveredContext === authScope + '\n' + tenantTopic) resolve(); else waiters.add(wait); };
                wait();
            });
        }
        if (recoveryBlocked) throw Object.assign(firebaseLikeError('write_recovery_pending', []), { txOutcome: 'not-applied', noRetry: true });
    };

    const wakeWaiters = () => {
        const list = Array.from(waiters);
        waiters.clear();
        list.forEach((fn: any) => fn());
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

    const cancelListenersWith = (error) => {
        listeners.forEach((l: any) => {
            if (l.cancelled) return;
            l.cancelled = true;
            listeners.delete(l);
            if (l.errCb) {
                try { l.errCb(Object.assign(firebaseLikeError('permission_denied', l.path), { shopRefused: true })); } catch (e) { hooks.onListenerError(e); }
            }
        });
        void error;
    };

    const applyPull = (res) => {
        if (!res || !Array.isArray(res.rows)) throw new SbRpcError('bad pull response', 'bad_response', 0, '');
        if (res.reset) {
            if (!pullStage) pullStageFrom = cursor;
            pullStage = new Map();
            pullStageAbove = typeof res.head === 'number' && Number.isFinite(res.head) ? Math.max(res.seq, res.head) : res.seq;
        }
        const target = pullStage || server;
        const updates = [];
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
        }, realtimeHealthy ? SB_POLL_REALTIME_MS : pollFallbackMs);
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
                        if (!syncIsCurrent()) { cacheTried = false; wantSync = true; continue; }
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
                if (docsCache && cacheScope && !cacheTried) {
                    cacheTried = true;
                    if (cursor === 0 && server.size === 0) {
                        const scope = cacheScope;
                        const rec = await loadCacheWithin(scope);
                        if (closed) return;
                        if (!syncIsCurrent()) { cacheTried = false; settleSyncBatch(activeSyncBatch.splice(0), new SbNetworkError('stale-sync', true)); wantSync = true; continue; }
                        if (scope === cacheScope && authed && cursor === 0 && server.size === 0 && docsCacheRecordIsValid(rec, scope)) seedFromCache(rec);
                    }
                }
                try {
                    let restarts = 0;
                    let staleSession = false;
                    let pullComplete = false;
                    for (let page = 0; page < 1000; page++) {
                        const args: any = { p_since: cursor, p_limit: pullPage };
                        if (cursor > 0 && pullFullHead !== null) args.p_full_head = pullFullHead;
                        let res;
                        try { res = await rpc(deltaPull ? 'zoe_pull_delta' : 'zoe_pull', args); }
                        catch (e) {
                            if (!deltaPull || !(e instanceof SbRpcError) || e.code !== 'PGRST202') throw e;
                            deltaPull = false;
                            res = await rpc('zoe_pull', args);
                        }
                        if (closed) return;
                        if (!syncIsCurrent()) { staleSession = true; break; }
                        if (cacheTenant !== null) {
                            const sameShop = !!res && typeof res.tenant === 'string' && res.tenant === cacheTenant;
                            cacheTenant = null;
                            if (!sameShop || res.reset) clearServerView();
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
                    await recoverWrites();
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
                    settleSyncBatch(activeSyncBatch.splice(0), new SbNetworkError(e?.message || 'sync-failed', true));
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

    const scheduleRealtimeRetry = () => {
        if (realtimeRetryTimer || closed) return;
        const step = SB_REALTIME_RETRY_STEPS_MS[Math.min(realtimeRetryAttempt++, SB_REALTIME_RETRY_STEPS_MS.length - 1)];
        realtimeRetryTimer = setTimeout(() => {
            realtimeRetryTimer = null;
            if (realtimeHealthy || closed) return;
            stopRealtime();
            startRealtime();
        }, step);
    };

    const startRealtime = () => {
        if (unsubscribeRealtime || !tenantTopic || !online || closed || !authed) return;
        const generation = ++realtimeGeneration;
        try {
            unsubscribeRealtime = transport.subscribe(tenantTopic, (payload) => {
                if (generation !== realtimeGeneration) return;
                const seq = payload && typeof payload.seq === 'number' ? payload.seq : Infinity;
                if (seq > cursor) {
                    if (writeRpcInFlight > 0 && Number.isFinite(seq)) {
                        if (seq > deferredSyncSeq) deferredSyncSeq = seq;
                        if (!deferredSyncTimer) {
                            deferredSyncTimer = setTimeout(() => {
                                deferredSyncTimer = null;
                                if (writeRpcInFlight > 0) return;
                                const target = deferredSyncSeq;
                                deferredSyncSeq = 0;
                                if (target > cursor) requestSync();
                            }, SB_SELF_ECHO_GRACE_MS);
                        }
                    } else {
                        requestSync();
                    }
                }
            }, (status) => {
                if (generation !== realtimeGeneration) return;
                const healthy = status === 'SUBSCRIBED';
                if (healthy && !realtimeHealthy) requestSync();
                const healthChanged = healthy !== realtimeHealthy;
                realtimeHealthy = healthy;
                if (healthy) realtimeRetryAttempt = 0;
                else scheduleRealtimeRetry();
                if (healthChanged || !pollTimer) schedulePoll();
            });
        } catch (e) {
            unsubscribeRealtime = null;
            realtimeHealthy = false;
            scheduleRealtimeRetry();
        }
    };

    const stopRealtime = () => {
        realtimeGeneration++;
        realtimeHealthy = false;
        clearDeferredSync();
        if (realtimeRetryTimer) { clearTimeout(realtimeRetryTimer); realtimeRetryTimer = null; }
        if (unsubscribeRealtime) { try { unsubscribeRealtime(); } catch (e) {} }
        unsubscribeRealtime = null;
    };

    const settleWrite = (w) => {
        if (w.opId) dropWrite(w.opId);
        const i = pending.indexOf(w);
        if (i === -1) return;
        pending.splice(i, 1);
        if (w.overlay) markOpsDirty(w.ops);
    };

    const applyWriteResult = (res, advanceCursor = true) => {
        const docs = res && Array.isArray(res.docs) ? res.docs : [];
        let complete = true;
        for (const d of docs) {
            if (!('v' in d)) { complete = false; continue; }
            if (typeof d.s === 'number' && d.s > 0) putAnsweredDoc(d);
        }
        if (advanceCursor && complete && !res.replayed && ready && !syncing && !pullStage
            && cursor > 0 && serverTenant !== null && tenantTopic === 'zoe:' + serverTenant
            && typeof res.seq === 'number' && Number.isSafeInteger(res.seq)
            && Number.isSafeInteger(res.startSeq) && res.startSeq === cursor && res.seq > cursor) {
            cursor = res.seq;
            scheduleCacheSave();
        }
        flushDeferredSync();
        if (!complete || res.replayed) requestSync();
    };

    const journalUnavailable = (path) => Object.assign(firebaseLikeError('write_journal_unavailable', path), { txOutcome: 'not-applied', noRetry: true });

    const rpcFailureToError = (e, path) => {
        if (e instanceof SbRpcError) {
            if (e.code === 'write_journal') return journalUnavailable(path);
            if (e.code === '42501' || e.status === 401 || e.status === 403) return firebaseLikeError('permission_denied', path);
            return firebaseLikeError(e.message || 'error', path, e.detail);
        }
        return firebaseLikeError('unknown', path, String((e && e.message) || e));
    };

    const waitDeps = async (w) => {
        const deps = pending.filter((x) => x !== w && x.seq < w.seq && keysOverlap(x.keys, w.keys));
        await Promise.all(deps.map((d) => d.done.catch(() => {})));
    };

    let writeSeq = 0;
    const enqueueWrite = (ops, path, overlay, purge = false) => {
        const w: any = { seq: ++writeSeq, since: performance.now(), ops, path, overlay, purge, keys: ops.flatMap(opDocKeys), opId: newOpId(), scope: authScope, topic: tenantTopic, epoch: sessionEpoch, lostAttempts: 0 };
        if (purge && !writeJournal) return Promise.reject(journalUnavailable(path));
        let resolveDone;
        let rejectDone;
        w.done = new Promise((res, rej) => { resolveDone = res; rejectDone = rej; });
        const refuseQueued = (error) => {
            if (!cancelJournalRow(w.journalRow) && authScope === w.scope && tenantTopic === w.topic) {
                recoveryBlocked++;
                Object.assign(error, { txOutcome: 'unknown', noRetry: true });
                if (typeof hooks.onWriteRecovery === 'function') hooks.onWriteRecovery({ blocked: recoveryBlocked });
            }
            settleWrite(w);
            notify();
            rejectDone(error);
        };
        const stopUnverifiedWrite = () => {
            const error = Object.assign(firebaseLikeError('write_recovery_pending', path), { txOutcome: 'unknown', noRetry: true });
            settleWrite(w); notify(); rejectDone(error);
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
                    recoveryBlocked++;
                    recoveredContext = null;
                    if (typeof hooks.onWriteRecovery === 'function') hooks.onWriteRecovery({ blocked: recoveryBlocked });
                }
                if (typeof hooks.onTxOutcomeUnknown === 'function') hooks.onTxOutcomeUnknown(path, w.topic);
            }
            const error = firebaseLikeError('write_recovery_pending', path);
            error.txOutcome = 'unknown';
            rejectDone(error);
            notify();
            requestSync();
        };
        const refreshRetainedWrite = () => {
            if (!writeJournal) return null;
            let retained;
            try { retained = writeJournal.list(w.scope, w.topic).find((row) => row.opId === w.opId); }
            catch (e) { holdUnknown(); return false; }
            if (!retained || retained.discarded === true) { stopUnverifiedWrite(); return false; }
            if (retained.stage === 'unresolved' || retained.awaitingRecovery === true || purge && (retained.writeProtocol !== 3
                || retained.purgeHash !== w.journalRow.purgeHash || canonicalJson(retained.ops) !== canonicalJson(ops))) { holdUnknown(); return false; }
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
                    rejectDone(Object.assign(firebaseLikeError(closed ? 'disconnect' : 'permission_denied', path), { txOutcome: 'not-applied', noRetry: true }));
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
                    rejectDone(firebaseLikeError(closed ? 'disconnect' : 'permission_denied', path));
                    return;
                }
                if (writeJournal) {
                    const retained = writeJournal.list(w.scope, w.topic).find((row) => row.opId === w.opId);
                    if (!retained || retained.discarded === true || retained.awaitingRecovery !== true) { stopUnverifiedWrite(); return; }
                    let purgeHash;
                    if (purge) {
                        if (!purgeScopedIntent(retained)) throw new SbRpcError('purge context unverified', 'purge_context', 0, '');
                        purgeHash = await purgeRules.hash(ops);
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
                    rejectDone(firebaseLikeError(closed ? 'disconnect' : 'permission_denied', path));
                    return;
                }
                refuseQueued(e); return;
            }
            for (;;) {
                if (closed) { settleWrite(w); rejectDone(firebaseLikeError('disconnect', path)); return; }
                await waitForLink();
                await waitForWriteSession();
                if (closed) continue;
                if (authScope !== w.scope || tenantTopic !== w.topic) {
                    if (authed) {
                        if (writeJournal) {
                            const row = writeJournal.list(w.scope, w.topic).find((x) => x.opId === w.opId);
                            if (row && (row.stage === 'queued' || row.stage === 'purge-queued')) cancelJournalRow(row);
                        }
                        settleWrite(w); notify(); rejectDone(firebaseLikeError('permission_denied', path)); return;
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
                        const now = await rpc('zoe_now', {});
                        if (closed || sendEpoch !== sessionEpoch || authScope !== w.scope || tenantTopic !== w.topic) continue;
                        if (w.uncertain) {
                            const age = now - w.sentAfter;
                            if (!(w.sentAfter > 0) || !Number.isFinite(now) || !(age >= 0 && age <= SB_OP_REPLAY_SAFE_MS)) {
                                holdUnknown(); return;
                            }
                        } else if (!Number.isFinite(now) || !(now > 0)) throw new SbNetworkError('server time unavailable', true);
                    }
                    const currentBasis = refreshRetainedWrite();
                    if (currentBasis === false) return;
                    if (currentBasis !== journalBasis) continue;
                    if (!w.uncertain) w.sentAfter = serverNowSeen;
                    sendingWrite = true;
                    let res;
                    if (purge) {
                        if (w.uncertain) {
                            res = await purgeRpc(w.journalRow, true);
                            if (res.purge.outcome !== 'applied') res = null;
                        }
                        if (!res) res = await purgeRpc(w.journalRow, false);
                        if (res.purge.outcome !== 'applied' || sendEpoch !== sessionEpoch || authScope !== w.scope || tenantTopic !== w.topic) { holdUnknown(); return; }
                        if (!writeJournal.remove(w.scope, w.topic, w.opId)) { holdUnknown(); return; }
                    } else res = await rpc('zoe_write', { p_op_id: w.opId, p_ops: ops.map((o) => Object.assign({}, o)) }, undefined, false, w.topic);
                    if (sendEpoch === sessionEpoch && authScope === w.scope && tenantTopic === w.topic) {
                        retryAttempt = 0;
                        setConnected(true);
                        if (!purge || res.purge.proof === 'operation') applyWriteResult(res, !purge);
                    }
                    settleWrite(w);
                    notify();
                    if (purge) requestSync();
                    resolveDone(res);
                    return;
                } catch (e) {
                    if (e instanceof SbNetworkError) {
                        if (sendingWrite && !e.unsent) w.uncertain = true;
                        else serverTimeStale = true;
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
                        rejectDone(Object.assign(rpcFailureToError(e, path), { txOutcome: 'not-applied', noRetry: true }));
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
                    rejectDone(rpcFailureToError(e, path));
                    return;
                }
            }
        })();
        return w.done;
    };

    const writeOpsFor = (path, value) => {
        if (value instanceof SbIncrement) {
            if (path.length < 2) throw new Error('increment() needs a path below a node');
            return [{ k: 'inc', p: path, d: value.delta }];
        }
        return [{ k: 'set', p: path, v: toCanonical(value, describe(path)) }];
    };

    db.ref = (path?) => {
        if (path === undefined) return new SbRef(db, []);
        if (typeof path !== 'string' || !path.length) throw new Error('Invalid path "' + path + '": paths must be non-empty strings');
        const info = path.match(/^\/*\.info(\/|$)/);
        if (info) return new SbRef(db, ['.info'].concat(parsePath(path.slice(info[0].length))));
        return new SbRef(db, parsePath(path));
    };

    const assertWritable = (fn, path) => {
        if (!path.length) throw new Error(fn + '() on the database root is not supported');
        if (path[0] === '.info') throw new Error(fn + '() failed: ' + describe(path) + ' is read-only');
    };

    db.onValue = (ref, cb, errCb) => {
        if (ref._path[0] === '.info') {
            const kind = ref._path[1] === 'connected' ? 'connected' : ref._path[1] === 'serverTimeOffset' ? 'offset' : null;
            if (!kind) throw new Error('Unsupported .info path ' + describe(ref._path));
            const l = { ref, path: ref._path, cb, errCb, kind, fired: false, last: null };
            infoListeners.add(l);
            Promise.resolve().then(fireInfo);
            return () => infoListeners.delete(l);
        }
        const range = sbQueryRange(ref);
        const l: any = { ref: range ? ref.ref : ref, path: ref._path, range, cb, errCb, fired: false, last: null, cancelled: false };
        listeners.add(l);
        if (forbidden || !ready) {
            requestSync();
        } else {
            Promise.resolve().then(() => fireListener(l));
        }
        return () => { l.cancelled = true; listeners.delete(l); };
    };

    db.off = (ref) => {
        const key = describe(ref._path);
        const range = sbQueryRange(ref);
        const sameRange = (l) => !range || (!!l.range && l.range.start === range.start && l.range.endBefore === range.endBefore);
        listeners.forEach((l: any) => { if (describe(l.path) === key && sameRange(l)) { l.cancelled = true; listeners.delete(l); } });
        infoListeners.forEach((l: any) => { if (describe(l.path) === key) infoListeners.delete(l); });
    };

    db.getForHealth = async (ref, timeoutMs, ownerCurrent = () => true, signal?: AbortSignal) => {
        const epoch = sessionEpoch;
        const scope = authScope;
        const topic = tenantTopic;
        const deadline = performance.now() + timeoutMs;
        const current = () => !closed && epoch === sessionEpoch && scope === authScope
            && topic === tenantTopic && !signal?.aborted && ownerCurrent();
        if (!current()) throw disconnectError();
        const path = ref._path;
        if (ref._db !== db || path.length !== 2) throw new Error('Health read requires a document reference');
        let res;
        try {
            res = await transport.rpc('zoe_read', { p_root: path[0], p_key: path[1] }, timeoutMs,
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
        return new SbSnapshot(ref, res.docs.length ? res.docs[0].v : null);
    };

    db.findBarcodeHolders = async (code: string) => {
        const epoch = sessionEpoch;
        const scope = authScope;
        const topic = tenantTopic;
        const current = () => !closed && epoch === sessionEpoch && scope === authScope && topic === tenantTopic;
        if (!current()) throw disconnectError();
        if (!barcodeHoldersRpc || typeof code !== 'string' || !code.length) return null;
        let res;
        try {
            res = await rpc('zoe_find_barcode_holders', { p_code: code });
            if (!res || !Array.isArray(res.docs)) throw new SbRpcError('bad read response', 'bad_response', 0, '');
            for (const d of res.docs) {
                if (!d || typeof d.r !== 'string' || typeof d.k !== 'string'
                    || d.r !== 'zoew_scan_history_cod_dod' && d.r !== 'zoew_recently_deleted_cod_dod') {
                    throw new SbRpcError('bad read response', 'bad_response', 0, '');
                }
            }
        } catch (e) {
            if (!current()) throw disconnectError();
            if (e instanceof SbRpcError && e.code === 'PGRST202') {
                barcodeHoldersRpc = false;
                return null;
            }
            if (e instanceof SbNetworkError) {
                setConnected(false);
                scheduleRetry();
                throw new Error('Client is offline.');
            }
            throw rpcFailureToError(e, ['zoew_scan_history_cod_dod']);
        }
        if (!current()) throw disconnectError();
        const history = Object.create(null);
        const trash = Object.create(null);
        for (const d of res.docs) {
            if (typeof d.s === 'number' && d.s > 0) putAnsweredDoc(d);
            if (d.v === null || d.v === undefined) continue;
            if (d.r === 'zoew_scan_history_cod_dod') history[d.k] = cloneCanonical(d.v);
            else trash[d.k] = cloneCanonical(d.v);
        }
        notify();
        return [Object.keys(history).length ? exportVal(history) : null, Object.keys(trash).length ? exportVal(trash) : null];
    };

    const batchCommit = async (name: string, items, ownerCurrent) => {
        const epoch = sessionEpoch;
        const scope = authScope;
        const topic = tenantTopic;
        const admitted = writeSessionWitness();
        const current = () => !closed && authed && epoch === sessionEpoch && scope === authScope && topic === tenantTopic && admitted()
            && (typeof ownerCurrent !== 'function' || ownerCurrent());
        if (batchRpcMissing.indexOf(name) !== -1) return null;
        if (!current() || typeof topic !== 'string' || !topic.startsWith('zoe:') || topic.length <= 4
            || !Array.isArray(items) || !items.length) throw Object.assign(disconnectError(), { txOutcome: 'not-applied', noRetry: true });
        await waitForWriteRecovery();
        if (!current()) throw Object.assign(disconnectError(), { txOutcome: 'not-applied', noRetry: true });
        await waitForLink();
        if (!current()) throw Object.assign(disconnectError(), { txOutcome: 'not-applied', noRetry: true });
        let res;
        try {
            res = await rpc(name, { p_expected_tenant: topic.slice(4), p_items: items }, undefined, undefined, undefined, current);
        } catch (e) {
            if (e instanceof SbRpcError && e.code === 'PGRST202') {
                batchRpcMissing.push(name);
                if (!current()) throw Object.assign(disconnectError(), { txOutcome: 'not-applied', noRetry: true });
                return null;
            }
            if (current()) requestSync();
            throw e;
        }
        if (!current()) throw Object.assign(disconnectError(), { txOutcome: 'unknown', noRetry: true });
        const readable = !!res && typeof res === 'object' && !Array.isArray(res) && res.ok === true
            && Number.isSafeInteger(res.seq) && Number.isSafeInteger(res.startSeq) && res.seq >= res.startSeq
            && Array.isArray(res.docs) && Array.isArray(res.results) && res.results.length === items.length
            && res.docs.every((d) => !!d && typeof d === 'object' && typeof d.r === 'string' && typeof d.k === 'string' && 'v' in d
                && Number.isSafeInteger(d.s) && d.s > res.startSeq && d.s <= res.seq)
            && res.results.every((r, i) => !!r && typeof r === 'object' && typeof r.status === 'string'
                && r.opId === (typeof items[i]?.opId === 'string' ? items[i].opId : null));
        if (!readable) {
            requestSync();
            throw Object.assign(new SbRpcError('batch commit reply unreadable', 'bad_response', 0, ''), { txOutcome: 'unknown', noRetry: true });
        }
        applyWriteResult(res, true);
        notify();
        return { ok: true, seq: res.seq, startSeq: res.startSeq, now: res.now, docs: [], results: cloneCanonical(res.results), rpc: name };
    };

    db.commitScanOperations = (items, ownerCurrent?) => batchCommit('zoe_scan_commit_v3', items, ownerCurrent);

    db.cleanupPickupBatch = (items, ownerCurrent?) => batchCommit('zoe_pickup_cleanup_v1', items, ownerCurrent);

    db.get = async (ref) => {
        const epoch = sessionEpoch;
        const scope = authScope;
        const topic = tenantTopic;
        const current = () => !closed && epoch === sessionEpoch && scope === authScope && topic === tenantTopic;
        if (!current()) throw disconnectError();
        const path = ref._path;
        if (path[0] === '.info') return new SbSnapshot(ref, path[1] === 'connected' ? connected : serverOffset);
        if (!path.length) throw new Error('get() on the database root is not supported');
        let res;
        try {
            res = await rpc('zoe_read', { p_root: path[0], p_key: path.length > 1 ? path[1] : null });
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
        let node = null;
        if (path.length === 1) {
            const out = Object.create(null);
            for (const d of (res && res.docs) || []) if (d.v !== null && d.v !== undefined) out[d.k] = d.v;
            node = Object.keys(out).length ? out : null;
        } else {
            const doc = ((res && res.docs) || []).find((d) => d.k === path[1]);
            node = getAt(doc ? doc.v : null, path.slice(2));
        }
        notify();
        return new SbSnapshot(ref, node);
    };

    db.set = (ref, value) => {
        const path = ref._path;
        assertWritable('set', path);
        const ops = writeOpsFor(path, value);
        return enqueueWrite(ops, path, true).then(() => undefined);
    };

    db.update = (ref, values) => {
        const base = ref._path;
        if (base[0] === '.info') assertWritable('update', base);
        if (values === null || typeof values !== 'object' || Array.isArray(values)) {
            throw new Error('update() failed: first argument must be an object containing the children to replace');
        }
        const ops = [];
        const paths = [];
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
        const writes = [];
        for (let i = 0; i < ops.length; i += SB_OPS_PER_WRITE) writes.push(enqueueWrite(ops.slice(i, i + SB_OPS_PER_WRITE), base, true));
        return Promise.all(writes).then(() => undefined);
    };

    const pickupResetRequest = (ref, raw, ownerCurrent) => {
        const path = Array.isArray(ref?._path) ? ref._path.slice() : [];
        const scope = authScope, topic = tenantTopic, epoch = sessionEpoch;
        const fail = () => Object.assign(firebaseLikeError('pickup_reset_context', path), { txOutcome: 'not-applied', noRetry: true });
        let request;
        try { request = JSON.parse(JSON.stringify(raw)); } catch (error) { throw fail(); }
        const names = ['tenant', 'actorUid', 'context', 'attemptId', 'casText'];
        const split = typeof scope === 'string' ? scope.lastIndexOf('|') : -1;
        const admitted = writeSessionWitness();
        const sessionCurrent = () => !closed && authed && scope === authScope && topic === tenantTopic && epoch === sessionEpoch && admitted();
        const current = () => {
            try { return sessionCurrent() && (ownerCurrent === undefined || typeof ownerCurrent === 'function' && ownerCurrent()); }
            catch (error) { return false; }
        };
        if (!pickupResetRules || !current() || ref?._db !== db || path.length !== 2 || path[0] !== 'zoew_daily_pickup_cod_dod'
            || !request || typeof request !== 'object' || Array.isArray(request) || Object.keys(request).length !== names.length
            || !names.every(name => Object.prototype.hasOwnProperty.call(request, name)) || split <= 0
            || typeof topic !== 'string' || !topic.startsWith('zoe:') || topic.length <= 4 || request.tenant !== topic.slice(4)
            || request.actorUid !== scope.slice(split + 1) || !request.actorUid || request.context?.scope !== scope.slice(0, split) + '#' + request.tenant
            || path[1] !== request.context?.day) throw fail();
        const cas = pickupResetRules.cas(request.casText);
        if (!cas || cas.day !== path[1]) throw fail();
        return { path, scope, topic, current, sessionCurrent, request, cas, fail };
    };

    const pickupResetReply = (res, expected, cas, status) => {
        if (!res || typeof res !== 'object' || Array.isArray(res) || !Number.isSafeInteger(res.seq) || res.seq < 0
            || !Number.isSafeInteger(res.now) || res.now <= 0 || !Array.isArray(res.docs)
            || res.replayed !== undefined && typeof res.replayed !== 'boolean') return null;
        const reset = res.reset;
        const unknown = { ...expected, outcome: 'unknown', proof: 'none' };
        const fullUnknown = !!reset && typeof reset === 'object' && !Array.isArray(reset)
            && Object.keys(reset).length === Object.keys(unknown).length && Object.keys(unknown).every(key => reset[key] === unknown[key]);
        const applied = pickupResetRules.receiptMatches(reset, expected);
        if (status) return res.ok === true && res.conflict !== true && res.docs.length === 0
            && (applied || fullUnknown) ? { outcome: applied ? 'applied' : 'unknown', pickupReset: applied ? cloneCanonical(reset) : null } : null;
        if (res.ok === false && res.conflict === true && res.docs.length === 0 && fullUnknown
            && Object.prototype.hasOwnProperty.call(res, 'value') && (res.value === null || typeof res.value === 'object' && !Array.isArray(res.value))) {
            try {
                const value = toCanonical(res.value, describe(cas.operation.p));
                if (canonicalJson(value) === canonicalJson(res.value)) return { committed: false, value };
            } catch (error) {}
            return null;
        }
        if (res.ok !== true || res.conflict === true || !applied) return null;
        if (res.replayed === true) return res.docs.length === 0 ? { committed: true, pickupReset: cloneCanonical(reset) } : null;
        const physical = toCanonical(cas.operation.v, describe(cas.operation.p));
        if (cas.operation.x && Object.prototype.hasOwnProperty.call(cas.operation.x, 'pickupResetApplied')) {
            physical.pickupResetApplied = { ...expected, proof: 'native-day' };
        }
        const doc = res.docs[0];
        if (res.docs.length !== 1 || !doc || Object.keys(doc).length !== 4 || doc.r !== cas.operation.p[0] || doc.k !== cas.day
            || doc.s !== res.seq || doc.s <= 0 || canonicalJson(doc.v) !== canonicalJson(physical)) return null;
        return { committed: true, pickupReset: cloneCanonical(reset), fresh: true };
    };

    db.executePickupReset = async (ref, raw, ownerCurrent?) => {
        const context = pickupResetRequest(ref, raw, ownerCurrent);
        const { path, scope, topic, current, sessionCurrent, request, cas, fail } = context;
        const gate: any = { seq: ++writeSeq, since: performance.now(), keys: opDocKeys({ p: path }), ops: [], overlay: false, scope, topic };
        let release;
        gate.done = new Promise<void>(resolve => { release = resolve; });
        pending.push(gate);
        let sent = false;
        try {
            await waitDeps(gate);
            if (!current()) throw fail();
            await waitForWriteRecovery();
            if (!current()) throw fail();
            const expected = await pickupResetRules.boundReceipt(request.tenant, request.actorUid, request.context, request.attemptId, request.casText, 'operation');
            if (!current() || !expected) throw fail();
            await waitForLink();
            if (!current()) throw fail();
            const started = performance.now();
            const wallStarted = Date.now();
            sent = true;
            const res = await rpc('zoe_pickup_reset_execute_v1', { p_expected_tenant: request.tenant, p_attempt_id: request.attemptId,
                p_context: request.context, p_cas_text: request.casText });
            const decided = pickupResetReply(res, expected, cas, false);
            if (!decided) throw fail();
            if (!current()) {
                if (!sessionCurrent() && decided.committed === true) return { committed: true, pickupReset: decided.pickupReset };
                throw fail();
            }
            noteServerTime(res.now, started, wallStarted);
            if (!decided.committed) {
                requestSync();
                return { committed: false, snapshot: new SbSnapshot(ref, cloneCanonical(decided.value)) };
            }
            if (decided.fresh) {
                applyWriteResult(res);
                notify();
                return { committed: true, pickupReset: decided.pickupReset, snapshot: new SbSnapshot(ref, cloneCanonical(serverValueAt(path))) };
            }
            requestSync();
            return { committed: true, pickupReset: decided.pickupReset };
        } catch (error) {
            if (!sent || error instanceof SbNetworkError && error.unsent
                || error instanceof SbRpcError && error.code !== 'bad_response' && error.code !== 'PT409') throw Object.assign(error, { txOutcome: 'not-applied', noRetry: true });
            const unknown = Object.assign(firebaseLikeError('disconnect', path), { txOutcome: 'unknown', txServerUnread: true, noRetry: true });
            if (sessionCurrent() && typeof hooks.onTxOutcomeUnknown === 'function') hooks.onTxOutcomeUnknown(path, topic);
            throw unknown;
        } finally {
            const index = pending.indexOf(gate);
            if (index !== -1) pending.splice(index, 1);
            release();
        }
    };

    db.pickupResetStatus = async (ref, raw, ownerCurrent?) => {
        const unknown = { outcome: 'unknown', pickupReset: null };
        try {
            const { current, request, cas } = pickupResetRequest(ref, raw, ownerCurrent);
            const expected = await pickupResetRules.boundReceipt(request.tenant, request.actorUid, request.context, request.attemptId, request.casText, 'operation');
            if (!current() || !expected) return unknown;
            const started = performance.now();
            const wallStarted = Date.now();
            const res = await rpc('zoe_pickup_reset_status_v1', { p_expected_tenant: request.tenant, p_attempt_id: request.attemptId,
                p_context: request.context, p_cas_text: request.casText });
            if (!current()) return unknown;
            const decided = pickupResetReply(res, expected, cas, true);
            if (!decided) return unknown;
            noteServerTime(res.now, started, wallStarted);
            return decided;
        } catch (error) { return unknown; }
    };

    db.runTransaction = (ref, updateFn) => {
        const path = ref._path;
        assertWritable('runTransaction', path);
        let outer;
        const advisory = updateFn.txAdvisory === true;
        const queued = !!writeJournal && !advisory && standaloneDelta(updateFn.connectionIntent);
        const run = async () => {
            const txScope = authScope;
            const txTopic = tenantTopic;
            const txEpoch = sessionEpoch;
            const admitted = writeSessionWitness();
            const endedWrite = () => Object.assign(firebaseLikeError('permission_denied', path), { txOutcome: 'not-applied', noRetry: true });
            const ownRows = () => {
                try { return deltaRows(txScope, txTopic, updateFn.connectionIntent); } catch (e) { hooks.onListenerError(e); return []; }
            };
            const decidesHere = () => admitted() && !closed && authScope === txScope && tenantTopic === txTopic;
            const gate: any = { seq: ++writeSeq, since: performance.now(), keys: opDocKeys({ p: path }), ops: [], overlay: false, scope: txScope, topic: txTopic };
            let release;
            gate.done = new Promise<void>((res) => { release = res; });
            pending.push(gate);
            try {
                let early = null;
                if (queued && !updateFn.connectionIntent.follows && txScope && txTopic && admitted()) {
                    const held = cloneCanonical(serverValueAt(path));
                    const planned = toCanonical(ledgerRules.update(exportVal(cloneCanonical(held)), updateFn.connectionIntent), describe(path));
                    gate.opId = newOpId();
                    early = Promise.resolve(holdWrite(gate.opId));
                    early.catch(() => {});
                    queueDelta(txScope, txTopic, gate.opId, { k: 'cas', p: path, x: held, v: planned }, updateFn.connectionIntent);
                }
                await waitDeps(gate);
                await waitForWriteRecovery();
                let base;
                if (ready && !forbidden) {
                    base = cloneCanonical(serverValueAt(path));
                } else {
                    await waitForLink();
                    const snap = await db.get(ref);
                    base = cloneCanonical(snap._node);
                }
                for (let attempt = 0; attempt < SB_TX_MAX_RETRIES; attempt++) {
                    const proposed = updateFn(exportVal(cloneCanonical(base)));
                    if (proposed === undefined) return { committed: false, snapshot: new SbSnapshot(ref, cloneCanonical(base)) };
                    const next = toCanonical(proposed, describe(path));
                    const op = { k: 'cas', p: path, x: base, v: next };
                    const opId = early ? gate.opId : newOpId();
                    gate.opId = opId;
                    await (early || holdWrite(opId));
                    early = null;
                    if (closed || authScope !== txScope || tenantTopic !== txTopic || sessionEpoch !== txEpoch) {
                        throw Object.assign(firebaseLikeError(closed ? 'disconnect' : 'permission_denied', path), { txOutcome: 'not-applied', noRetry: true });
                    }
                    if (queued && admitted()) queueDelta(txScope, txTopic, opId, op, updateFn.connectionIntent);
                    await waitForLink();
                    let res;
                    let lost = null;
                    let sentAfter = serverNowSeen;
                    let sentAt = Date.now();
                    let lostAttempts = 0;
                    const giveUp = () => {
                        lost.txOutcome = 'unknown';
                        lost.txServerUnread = true;
                        if (!advisory) hooks.onTxOutcomeUnknown(path, txTopic);
                        return lost;
                    };
                    let sendEpoch = sessionEpoch;
                    let replayExpired = false;
                    for (;;) {
                        if (!admitted()) throw lost ? giveUp() : endedWrite();
                        if (closed) throw lost ? giveUp() : firebaseLikeError('disconnect', path);
                        if (authScope !== txScope || tenantTopic !== txTopic) {
                            if (authed && !lost && writeJournal && !advisory) {
                                try {
                                    const unsentRow = writeJournal.list(txScope, txTopic).find((row) => row.opId === opId);
                                    if (unsentRow && unsentRow.uncertain !== true) writeJournal.remove(txScope, txTopic, opId);
                                } catch (e) { hooks.onListenerError(e); }
                            }
                            if (authed) throw lost ? giveUp() : firebaseLikeError('permission_denied', path);
                            await delay(retrySteps[Math.min(lostAttempts, retrySteps.length - 1)]);
                            continue;
                        }
                        sendEpoch = sessionEpoch;
                        let wrote = false;
                        try {
                            if (lost) {
                                const maybeExpired = !(sentAfter > 0) || elapsedSince(sentAt) >= SB_OP_REPLAY_SAFE_MS / 2;
                                if (maybeExpired) {
                                    let now;
                                    try { now = await rpc('zoe_now', {}); }
                                    catch (e) { throw e instanceof SbNetworkError ? new SbNetworkError(e.message, true) : e; }
                                    if (closed || sendEpoch !== sessionEpoch || authScope !== txScope || tenantTopic !== txTopic) continue;
                                    const age = sentAfter > 0 && typeof now === 'number' && Number.isFinite(now) ? now - sentAfter : NaN;
                                    if (!(age >= 0 && age <= SB_OP_REPLAY_SAFE_MS)) {
                                        await syncFresh();
                                        if (closed || sendEpoch !== sessionEpoch || authScope !== txScope || tenantTopic !== txTopic) continue;
                                        replayExpired = true;
                                        res = { ok: false, conflict: true, now: typeof now === 'number' && Number.isFinite(now) ? now : serverNowSeen, value: serverValueAt(path) };
                                        break;
                                    }
                                }
                            } else if (serverNowIsOld()) {
                                let now;
                                try { now = await rpc('zoe_now', {}); }
                                catch (e) { throw e instanceof SbNetworkError ? new SbNetworkError(e.message, true) : e; }
                                if (closed || sendEpoch !== sessionEpoch || authScope !== txScope || tenantTopic !== txTopic) continue;
                                if (typeof now !== 'number' || !Number.isFinite(now) || !(now > 0)) throw new SbNetworkError('server time unavailable', true);
                                sentAfter = now;
                                sentAt = Date.now();
                            }
                            wrote = true;
                            res = await rpc('zoe_write', { p_op_id: opId, p_ops: [op] }, updateFn.connectionIntent, advisory, txTopic, admitted);
                            break;
                        } catch (e) {
                            if (!(e instanceof SbNetworkError)) {
                                if (wrote && lost && !advisory && sbReplayRefusalProvesUnsent(e)) {
                                    if (writeJournal && !queued) {
                                        try { writeJournal.remove(txScope, txTopic, opId); } catch (error) { hooks.onListenerError(error); }
                                    }
                                    dropWrite(opId);
                                    throw Object.assign(rpcFailureToError(e, path), { txOutcome: 'not-applied', noRetry: true });
                                }
                                if (lost && !advisory) throw giveUp();
                                throw rpcFailureToError(e, path);
                            }
                            if (sendEpoch === sessionEpoch && authScope === txScope && tenantTopic === txTopic) { setConnected(false); scheduleRetry(); }
                            if (!lost && !e.unsent) {
                                lost = disconnectError();
                                txDisconnectResolving.set(outer, lost);
                            }
                            if (!closed) {
                                await delay(retrySteps[Math.min(lostAttempts++, retrySteps.length - 1)]);
                                await waitForLink();
                            }
                            if (closed) throw lost ? giveUp() : firebaseLikeError('disconnect', path);
                        }
                    }
                    dropWrite(opId);
                    if (sendEpoch === sessionEpoch && authScope === txScope && tenantTopic === txTopic) setConnected(true);
                    if (res && res.ok) {
                        const current = sendEpoch === sessionEpoch && authScope === txScope && tenantTopic === txTopic;
                        if (current) applyWriteResult(res);
                        notify();
                        const committed = { committed: true, snapshot: new SbSnapshot(ref, cloneCanonical(next)) };
                        if (lost) {
                            (committed as any).txOutcome = 'applied';
                            (committed as any).txProven = true;
                        }
                        return committed;
                    }
                    if (res && res.conflict) {
                        if (sendEpoch !== sessionEpoch || authScope !== txScope || tenantTopic !== txTopic) throw lost ? giveUp() : firebaseLikeError('permission_denied', path);
                        if (lost) {
                            const age = sentAfter > 0 && typeof res.now === 'number' && Number.isFinite(res.now) ? res.now - sentAfter : NaN;
                            if (!replayExpired && age >= 0 && age <= SB_OP_REPLAY_SAFE_MS) {
                                lost.txOutcome = 'not-applied';
                                throw lost;
                            }
                            let witnessed = null;
                            try {
                                witnessed = typeof updateFn.txOutcomeWitness === 'function'
                                    ? updateFn.txOutcomeWitness(exportVal(cloneCanonical(res.value === undefined ? null : res.value)), exportVal(cloneCanonical(base)))
                                    : null;
                            } catch (e) {
                                witnessed = null;
                            }
                            if ((witnessed === 'applied' || witnessed === 'not-applied') && writeJournal && !advisory) {
                                try { writeJournal.remove(txScope, txTopic, opId); } catch (e) { hooks.onListenerError(e); }
                            }
                            if (witnessed === 'applied') {
                                notify();
                                return { committed: true, snapshot: new SbSnapshot(ref, cloneCanonical(next)), txOutcome: 'applied' };
                            }
                            lost.txOutcome = witnessed === 'not-applied' ? 'not-applied' : 'unknown';
                            if (lost.txOutcome === 'unknown' && !advisory) hooks.onTxOutcomeUnknown(path, txTopic);
                            throw lost;
                        }
                        base = res.value === undefined ? null : res.value;
                        if (path.length >= 2) putDocFromConflict(path, base);
                        continue;
                    }
                    throw firebaseLikeError('unknown', path, 'bad transaction response');
                }
                throw firebaseLikeError('maxretry', path, 'Transaction had too many retries');
            } catch (error) {
                if (queued && !decidesHere() && ownRows().length) Object.assign(error, { txOutcome: 'unknown', txServerUnread: true, noRetry: true });
                throw error;
            } finally {
                if (queued && decidesHere()) {
                    for (const row of ownRows()) if (neverSentRow(row)) writeJournal.remove(txScope, txTopic, row.opId);
                }
                if (gate.opId) dropWrite(gate.opId);
                const i = pending.indexOf(gate);
                if (i !== -1) pending.splice(i, 1);
                release();
                if (outer) txDisconnectResolving.delete(outer);
                if (queued && !closed && authed && authScope === txScope && tenantTopic === txTopic && (sessionEpoch !== txEpoch || !admitted())) {
                    companionRetryRequired = true;
                    requestSync();
                }
            }
        };
        outer = run();
        return outer;
    };

    const putDocFromConflict = (path, value) => {
        if (path.length !== 2) return;
        const docs = server.get(path[0]);
        const entry = docs && docs.get(path[1]);
        if (entry && canonicalJson(entry.v) !== canonicalJson(value)) requestSync();
    };

    db.goOnline = () => {
        if (closed) return;
        online = true;
        wakeWaiters();
        startRealtime();
        requestSync();
    };

    db.goOffline = () => {
        online = false;
        serverTimeStale = true;
        stopRealtime();
        setConnected(false);
    };

    db.setTenantTopic = (topic) => {
        if (tenantTopic === topic) return;
        const changedShop = tenantTopic !== null && topic !== null;
        stopRealtime();
        tenantTopic = topic;
        if (changedShop) resetSyncView();
        startRealtime();
        if (authed && tenantTopic !== null) requestSync();
    };

    db.setAuthed = (value, scope?) => {
        const next = !!value;
        const nextScope = next && typeof scope === 'string' && scope ? scope : null;
        const changedScope = nextScope !== authScope;
        if (changedScope) {
            if (authScope !== null && nextScope !== null) resetSyncView();
            markAllDirty();
        }
        authScope = nextScope;
        if (nextScope !== cacheScope) {
            cacheScope = nextScope;
            cacheTried = false;
        }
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
        recoveredContext = null;
        recoveryBlocked = 0;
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
        if (cacheSaveTimer) { clearTimeout(cacheSaveTimer); cacheSaveTimer = null; }
        cacheGeneration++;
        cacheTried = false;
        cacheTenant = null;
        serverTenant = null;
        lastCacheSaveAt = 0;
        clearDocsCache();
        ready = false;
        forbidden = null;
        listeners.forEach((l: any) => { l.fired = false; l.last = null; });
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
        cacheScope = null;
        tenantTopic = null;
        resetSyncView();
    };

    db.onBrowserOnline = () => {
        wakeWaiters();
        if (online) { startRealtime(); requestSync(); }
    };

    db.onBrowserOffline = () => {
        serverTimeStale = true;
        setConnected(false);
    };

    db.start = () => {
        startRealtime();
        requestSync();
    };

    db.close = (reason) => {
        closed = true;
        wakeAllWriteSlotWaiters();
        clearDeferredSync();
        Array.from(writeLocks.keys()).forEach(dropWrite);
        stopRealtime();
        if (retryTimer) clearTimeout(retryTimer);
        if (pollTimer) clearTimeout(pollTimer);
        if (cacheSaveTimer) clearTimeout(cacheSaveTimer);
        retryTimer = null;
        pollTimer = null;
        cacheSaveTimer = null;
        rejectAllSyncWaiters(new SbNetworkError('closed', true));
        wakeWaiters();
        listeners.clear();
        infoListeners.clear();
        void reason;
    };

    db.isReady = () => ready;
    db.recoveryState = () => {
        const own = pending.filter(w => w.scope === authScope && w.topic === tenantTopic);
        return { blocked: recoveryBlocked, recovering: !!recoveringWrites || Array.from(companionRecoveries.values()).some(current => current()),
            pending: own.length, pendingSince: own.length ? own[0].since : null };
    };
    db.resumeAcceptedSession = () => {
        if (closed || !writeSessionCurrent()) return false;
        recoveredContext = null;
        wakeWaiters();
        if (authed && tenantTopic) requestSync();
        return true;
    };
    db.retryWriteRecovery = () => {
        recoveredContext = null;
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
        let rows = [];
        try { rows = writeJournal.list(scope, topic); }
        catch (e) { out.failed = 1; recoveryBlocked = Math.max(1, recoveryBlocked); return out; }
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
            recoveryBlocked = Math.max(out.failed, recoveryBlocked);
            if (typeof hooks.onWriteRecovery === 'function') hooks.onWriteRecovery({ blocked: recoveryBlocked });
            return out;
        }
        recoveredContext = null;
        recoveryBlocked = 0;
        requestSync();
        return out;
    };
    db.cursor = () => cursor;
    db.snapshotState = () => {
        const out = {};
        server.forEach((docs, root) => docs.forEach((entry, key) => { out[docKey(root, key)] = entry; }));
        return { cursor, docs: out };
    };

    return db;
}
