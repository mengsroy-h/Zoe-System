import { SbSnapshot, applyOpsToDocs, describe, docKey, firebaseLikeError, getAt, sameDocNode, sbQueryRange, sbRangeNode } from './supabase-rtdb-nodes';
import type { SbQuery, GetDoc, SbRange, SnapshotReference } from './supabase-rtdb-nodes';
import type { DocEntry, DocMap, LiveState } from './supabase-live';
import type { BackendSnapshot } from './backend-types';
import type { PendingWrite, SbNode, SbOp, SbTree, SupabaseHooks, SupabaseReference, SupabaseReplyDoc } from './supabase-types';
import type { createServerClock } from './supabase-server-clock';

type SnapshotCallback = (snapshot: BackendSnapshot) => void;
type Listener = { ref: SnapshotReference; path: string[]; range: SbRange | null; cb: SnapshotCallback; errCb?: ((error: Error) => void) | undefined; fired: boolean; last: SbNode; cancelled: boolean };
type InfoListener = { ref: SnapshotReference; path: string[]; cb: SnapshotCallback; errCb?: ((error: Error) => void) | undefined; kind: 'connected' | 'offset'; fired: boolean; last: string | null };
type ClockView = Pick<ReturnType<typeof createServerClock>, 'offsetKnown' | 'serverOffset' | 'serverClockSample' | 'serverClockSampleVersion'>;

function docAt(getDoc: GetDoc, path: string[]): SbNode {
    const [root = '', key = ''] = path;
    if (path.length === 1) return getDoc(root, null);
    return getAt(getDoc(root, key), path.slice(2));
}

export function createDocView(live: LiveState, pending: PendingWrite[], hooks: SupabaseHooks, clock: ClockView, requestSync: () => void) {
    const { offsetKnown, serverOffset, serverClockSample, serverClockSampleVersion } = clock;

    const server = new Map<string, DocMap>();

    const listeners = new Set<Listener>();

    const infoListeners = new Set<InfoListener>();

    const answeredSeqs = new Map<string, number | undefined>();

    const dirtyRoots = new Set<string>();

    const markDirty = (root: string) => { if (!live.dirtyAll) dirtyRoots.add(root); };

    const markAllDirty = () => { live.dirtyAll = true; dirtyRoots.clear(); };

    const markOpsDirty = (ops: SbOp[]) => { for (const [root = ''] of ops.map((op) => op.p)) markDirty(root); };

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
            if (!w.overlay || w.scope !== live.authScope || w.topic !== live.tenantTopic) continue;
            applyOpsToDocs(getDoc, w.ops).forEach((v, k) => overlay.set(k, v));
        }
        return getDoc;
    };

    const valueAt = (path: string[], docs?: GetDoc | null): SbNode => {
        const getDoc = docs || effectiveDocs();
        if (!path.length) {
            const out = Object.create(null);
            const roots = new Set(server.keys());
            for (const w of pending) if (w.overlay && w.scope === live.authScope && w.topic === live.tenantTopic) for (const [root = ''] of w.ops.map((op) => op.p)) roots.add(root);
            roots.forEach((root) => {
                const v = getDoc(root, null);
                if (v !== null) out[root] = v;
            });
            return Object.keys(out).length ? out : null;
        }
        return docAt(getDoc, path);
    };

    const serverValueAt = (path: string[]) => docAt(serverDoc, path);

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
        const seq = d.s ?? 0;
        answeredSeqs.set(d.r + '/' + d.k, seq);
        putDoc(d.r, d.k, d.v ?? null, seq);
    };

    const fireListener = (l: Listener, getDoc?: GetDoc) => {
        if (live.closed || !live.ready || l.cancelled || !listeners.has(l)) return;
        const node = sbRangeNode(valueAt(l.path, getDoc), l.range);
        if (l.fired && sameDocNode(node, l.last)) return;
        l.fired = true;
        l.last = node;
        try { l.cb(new SbSnapshot(l.ref, node)); } catch (e) { hooks.onListenerError(e); }
    };

    const notify = () => {
        if (live.closed || !live.ready) return;
        const all = live.dirtyAll;
        const roots = new Set(dirtyRoots);
        live.dirtyAll = false;
        dirtyRoots.clear();
        let getDoc: GetDoc | null = null;
        listeners.forEach((l) => {
            const [root] = l.path;
            if (!all && l.fired && !(root !== undefined ? roots.has(root) : roots.size > 0)) return;
            if (!getDoc) getDoc = effectiveDocs();
            fireListener(l, getDoc);
        });
    };

    const fireInfo = () => {
        infoListeners.forEach((l) => {
            if (l.kind === 'offset' && !offsetKnown()) return;
            const value = l.kind === 'connected' ? live.connected : (offsetKnown() ? serverOffset() : 0);
            const json = JSON.stringify(l.kind === 'offset' && offsetKnown() ? [value, live.connected, serverClockSampleVersion()] : value);
            if (l.fired && json === l.last) return;
            l.fired = true;
            l.last = json;
            const snapshot = new SbSnapshot(l.ref, value);
            if (l.kind === 'offset') snapshot.serverClockSample = serverClockSample() as ZoeServerTimeSample | null;
            try { l.cb(snapshot); } catch (e) { hooks.onListenerError(e); }
        });
    };

    const setConnected = (value: boolean) => {
        value = !!value && live.online && navigator.onLine !== false;
        if (live.connected === value) return;
        live.connected = value;
        fireInfo();
    };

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

    const onValue = <T>(ref: SupabaseReference<T>, cb: (snapshot: BackendSnapshot<T>) => void, errCb?: (error: Error) => void) => {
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
        if (live.forbidden || !live.ready) {
            requestSync();
        } else {
            Promise.resolve().then(() => fireListener(l));
        }
        return () => { l.cancelled = true; listeners.delete(l); };
    };

    const off = (ref: SupabaseReference) => {
        const key = describe(ref._path);
        const range = sbQueryRange(ref);
        const sameRange = (l: Listener) => !range || (!!l.range && l.range.start === range.start && l.range.endBefore === range.endBefore);
        listeners.forEach((l) => { if (describe(l.path) === key && sameRange(l)) { l.cancelled = true; listeners.delete(l); } });
        infoListeners.forEach((l) => { if (describe(l.path) === key) infoListeners.delete(l); });
    };

    const forgetFired = () => {
        listeners.forEach((l) => { l.fired = false; l.last = null; });
    };

    const clearListeners = () => {
        listeners.clear();
        infoListeners.clear();
    };

    const snapshotDocs = () => {
        const out: Record<string, DocEntry> = {};
        server.forEach((docs, root) => docs.forEach((entry, key) => { out[docKey(root, key)] = entry; }));
        return out;
    };

    return { server, answeredSeqs, markAllDirty, markOpsDirty, clearServerView, serverValueAt, putDocIn, putDoc, putAnsweredDoc, notify, fireInfo, setConnected, cancelListenersWith, onValue, off, forgetFired, clearListeners, snapshotDocs };
}

export type DocView = ReturnType<typeof createDocView>;
