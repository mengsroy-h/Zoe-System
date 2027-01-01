import type { SbNode, SbFailure, SupabaseDatabase, SbOp } from './supabase-types';
import { isValidKey, nameCompare } from '../core/rtdb-key';
import { fieldsOf } from '../core/check';

export type GetDoc = (root: string, key: string | null) => SbNode;

export type SbNodeLike = SbNode | undefined;

export type SnapshotReference = { _db?: unknown; _path?: string[]; key?: string | null } | null | undefined;

export type SbRange = { start: string | null; endBefore: string | null };

export const INVALID_PATH_RE = /[[\].#$\u0000-\u001F\u007F]/;

const ARRAY_KEY_RE = /^(0|[1-9]\d*)$/;

export const MAX_DEPTH = 32;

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
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) throw new Error('Value contains NaN or Infinity in property \'' + where + '\'');
        return value || 0;
    }
    if (typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value !== 'object') throw new Error('Value contains a ' + typeof value + ' in property \'' + where + '\'');
    const fields = fieldsOf(value), out = Object.create(null);
    for (const key of Object.keys(value)) {
        if (!isValidKey(key)) throw new Error('Invalid key "' + key + '" in property \'' + where + '\'');
        const child = toCanonical(fields[key], where + '/' + key, level + 1);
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
    const fields = fieldsOf(node);
    return '{' + Object.keys(node).sort().map((k) => JSON.stringify(k) + ':' + canonicalJson(fields[k])).join(',') + '}';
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
    const [head, ...rest] = segs;
    if (head === undefined) return value;
    const base = node !== null && typeof node === 'object' ? Object.assign(Object.create(null), node) : Object.create(null);
    const child = setAt(base[head] === undefined ? null : base[head], rest, value);
    if (child === null) delete base[head];
    else base[head] = child;
    return Object.keys(base).length ? base : null;
}

export function sameDocNode(a: SbNodeLike, b: SbNodeLike): boolean {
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

export function sbOrderByKey() {
    return new SbQueryConstraint('orderByKey', null);
}

export function sbStartAt(value: string) {
    return new SbQueryConstraint('startAt', value);
}

export function sbEndBefore(value: string) {
    return new SbQueryConstraint('endBefore', value);
}

export class SbQuery {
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

export function sbQueryRange(ref: unknown): SbRange | null {
    return ref instanceof SbQuery ? { start: ref._start, endBefore: ref._endBefore } : null;
}

export function sbRangeNode(node: SbNode, range: SbRange | null): SbNode {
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

export class SbRef {
    _db: SupabaseDatabase;
    _path: string[];
    key: string | null;
    constructor(db: SupabaseDatabase, path: string[]) {
        this._db = db;
        this._path = path;
        this.key = path[path.length - 1] ?? null;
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

export function docKey(root: string, key: string) {
    return root + '/' + key;
}

export function opDocKeys(op: Pick<SbOp, 'p'>) {
    const [root = '', key = ''] = op.p;
    if (op.p.length === 1) return ['#' + root];
    return [docKey(root, key)];
}

export function keysOverlap(a: readonly string[], b: readonly string[]) {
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

export function applyOpsToDocs(getDoc: (root: string, key: string | null) => SbNode, ops: readonly SbOp[]) {
    const touched = new Map<string, SbNode>();
    const docOf = (root: string, key: string): SbNode => {
        const k = docKey(root, key);
        return touched.has(k) ? touched.get(k) as SbNode : getDoc(root, key);
    };
    for (const op of ops) {
        const [root = '', key = '', ...sub] = op.p;
        if (op.p.length === 1) {
            for (const key of Object.keys(getDoc(root, null) || {})) touched.set(docKey(root, key), null);
            for (const k of Array.from(touched.keys())) {
                if (k.startsWith(root + '/')) touched.set(k, null);
            }
            if (op.v && typeof op.v === 'object') {
                for (const [name, value] of Object.entries(op.v)) touched.set(docKey(root, name), value);
            }
            continue;
        }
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

export class SbQueryConstraint {
    type: string;
    value: string | null;
    constructor(type: string, value: string | null) {
        this.type = type;
        this.value = value;
    }
}

export const writeOpsFor = (path: string[], value: unknown): SbOp[] => {
    if (value instanceof SbIncrement) {
        if (path.length < 2) throw new Error('increment() needs a path below a node');
        return [{ k: 'inc', p: path, d: value.delta }];
    }
    return [{ k: 'set', p: path, v: toCanonical(value, describe(path)) }];
};

export const assertWritable = (fn: string, path: string[]) => {
    if (!path.length) throw new Error(fn + '() on the database root is not supported');
    if (path[0] === '.info') throw new Error(fn + '() failed: ' + describe(path) + ' is read-only');
};
