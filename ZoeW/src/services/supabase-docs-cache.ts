import { openIdbStore } from '../core/idb-store';
import { quietFailure } from '../core/quiet';
import { isRecord } from '../core/check';
import { isNode } from './supabase-node';
import type { SbNode } from './supabase-types';

export type CachedDocs = { v: number; scope: string; tenant: string; cursor: number; docs: Array<[string, string, SbNode, number]> };
type SettleDone = (value: unknown) => boolean;

export const SB_DOCS_CACHE_DB = 'zoew_sb_docs_v1';
export const SB_DOCS_CACHE_STORE = 'c';
export const SB_DOCS_CACHE_VERSION = 1;
export const SB_DOCS_CACHE_TIMEOUT_MS = 3000;

export function docsCacheRecordIsValid(rec: unknown, scope: unknown): rec is CachedDocs {
    if (!isRecord(rec) || rec.v !== SB_DOCS_CACHE_VERSION || rec.scope !== scope) return false;
    if (typeof rec.tenant !== 'string' || !rec.tenant) return false;
    if (typeof rec.cursor !== 'number' || !Number.isFinite(rec.cursor) || rec.cursor <= 0) return false;
    if (!Array.isArray(rec.docs)) return false;
    for (const d of rec.docs) {
        if (!Array.isArray(d) || d.length !== 4) return false;
        if (typeof d[0] !== 'string' || !d[0] || typeof d[1] !== 'string' || !d[1]) return false;
        if (d[2] === null || !isNode(d[2])) return false;
        if (typeof d[3] !== 'number' || !Number.isFinite(d[3]) || d[3] <= 0) return false;
    }
    return true;
}

function docsCacheFactory() {
    try {
        return typeof indexedDB !== 'undefined' && indexedDB ? indexedDB : null;
    } catch (e) {
        return null;
    }
}

function docsCacheSettle(run: (done: SettleDone) => void): Promise<unknown> {
    return new Promise((resolve) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | null = null;
        const done = (value: unknown) => {
            if (settled) return false;
            settled = true;
            if (timer !== null) { try { clearTimeout(timer); } catch (e) { quietFailure('supabase-docs-cache', e); } }
            resolve(value);
            return true;
        };
        try {
            timer = setTimeout(() => done(null), SB_DOCS_CACHE_TIMEOUT_MS);
        } catch (e) {
            done(null);
            return;
        }
        try {
            run(done);
        } catch (e) {
            done(null);
        }
    });
}

function armDocsCacheDeadline(done: (value: null) => unknown) {
    try {
        setTimeout(() => done(null), SB_DOCS_CACHE_TIMEOUT_MS);
        return true;
    } catch (e) {
        return false;
    }
}

function openDocsCacheDb() {
    return openIdbStore(SB_DOCS_CACHE_DB, SB_DOCS_CACHE_STORE, docsCacheFactory, armDocsCacheDeadline);
}

function runDocsCache(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest) {
    return docsCacheSettle((done) => {
        openDocsCacheDb().then((db) => {
            if (!db) { done(null); return; }
            const finish = (value: unknown) => {
                try { db.close(); } catch (e) { quietFailure('supabase-docs-cache', e); }
                done(value);
            };
            try {
                const tx = db.transaction(SB_DOCS_CACHE_STORE, mode);
                let result: unknown;
                tx.oncomplete = () => finish(result === undefined ? true : result);
                tx.onabort = () => finish(null);
                tx.onerror = () => finish(null);
                const req = action(tx.objectStore(SB_DOCS_CACHE_STORE));
                if (req) req.onsuccess = () => { result = req.result; };
            } catch (e) {
                finish(null);
            }
        }, () => done(null));
    });
}

export function createIdbDocsCache() {
    return {
        load: (scope: string) => runDocsCache('readonly', (store) => store.get(scope))
            .then((rec) => (docsCacheRecordIsValid(rec, scope) ? rec : null), () => null),
        save: (scope: string, rec: unknown) => runDocsCache('readwrite', (store) => {
            store.clear();
            return store.put(rec, scope);
        }).then((r) => r !== null, () => false),
        clear: () => runDocsCache('readwrite', (store) => store.clear()).then((r) => r !== null, () => false)
    };
}

export function forgetSupabaseDocsCache() {
    return docsCacheSettle((done) => {
        const factory = docsCacheFactory();
        if (!factory) { done(false); return; }
        const req = factory.deleteDatabase(SB_DOCS_CACHE_DB);
        req.onsuccess = () => done(true);
        req.onerror = () => done(false);
        req.onblocked = () => done(false);
    }).then((r) => r === true, () => false);
}
