import { elapsedSince } from '../core/elapsed';
import { SB_DOCS_CACHE_VERSION } from './supabase-docs-cache';
import { quietFailure, quietly } from '../core/quiet';

export const SB_DOCS_CACHE_LOAD_MAX_MS = 3000;
export const SB_DOCS_CACHE_FIRST_SAVE_MS = 1500;
export const SB_DOCS_CACHE_MIN_INTERVAL_MS = 30000;

type DocsCacheStore = {
    load: (scope: string) => unknown;
    save: (scope: string, rec: unknown) => unknown;
    clear: () => unknown;
};

export type DocsCacheOptions = {
    docsCache?: DocsCacheStore | null;
    docsCacheFirstSaveMs?: number;
    docsCacheMinIntervalMs?: number;
    docsCacheLoadMaxMs?: number;
};

export type DocsCacheView = {
    readonly closed: boolean;
    readonly authed: boolean;
    readonly syncing: boolean;
    readonly cursor: number;
    readonly serverTenant: string | null;
    readonly pullStage: unknown;
    readonly server: Map<string, Map<string, { v: unknown; s: number }>>;
};

export function createDocsCacheLink(opt: DocsCacheOptions, view: DocsCacheView) {
    const docsCache = opt.docsCache || null;
    const cacheFirstSaveMs = opt.docsCacheFirstSaveMs || SB_DOCS_CACHE_FIRST_SAVE_MS;
    const cacheMinIntervalMs = opt.docsCacheMinIntervalMs || SB_DOCS_CACHE_MIN_INTERVAL_MS;
    const cacheLoadMaxMs = opt.docsCacheLoadMaxMs || SB_DOCS_CACHE_LOAD_MAX_MS;
    let cacheScope: string | null = null;
    let cacheTried = false;
    let cacheTenant: string | null = null;
    let cacheSaveTimer: ReturnType<typeof setTimeout> | null = null;
    let lastCacheSaveAt = 0;
    let cacheGeneration = 0;

    const setCacheScope = (nextScope: string | null) => {
        if (nextScope === cacheScope) return;
        cacheScope = nextScope;
        cacheTried = false;
    };

    const claimDocsCacheLoad = () => {
        if (!docsCache || !cacheScope || cacheTried) return false;
        cacheTried = true;
        return true;
    };

    const retryDocsCache = () => { cacheTried = false; };

    const expectCacheTenant = (tenant: string | null) => { cacheTenant = tenant; };

    const loadCacheWithin = (scope: string) => new Promise<unknown>((resolve) => {
        let finished = false;
        let timer: ReturnType<typeof setTimeout> | null = null;
        const finish = (value: unknown) => {
            if (finished) return;
            finished = true;
            if (timer !== null) clearTimeout(timer);
            resolve(value);
        };
        timer = setTimeout(() => finish(null), cacheLoadMaxMs);
        try {
            Promise.resolve((docsCache as DocsCacheStore).load(scope)).then(finish, () => finish(null));
        } catch (e) {
            finish(null);
        }
    });

    const clearDocsCache = () => {
        if (!docsCache) return;
        try { Promise.resolve(docsCache.clear()).catch(quietly('supabase-docs-cache-link')); } catch (e) { quietFailure('supabase-docs-cache-link', e); }
    };

    const saveDocsCacheNow = () => {
        if (view.closed || !view.authed || !cacheScope || !view.serverTenant || view.cursor <= 0 || view.pullStage) return;
        if (view.syncing) { scheduleCacheSave(); return; }
        const docs: unknown[] = [];
        view.server.forEach((entries, root) => entries.forEach((entry, key) => { if (entry.v !== null) docs.push([root, key, entry.v, entry.s]); }));
        const scope = cacheScope;
        const generation = cacheGeneration;
        lastCacheSaveAt = Date.now();
        try {
            Promise.resolve((docsCache as DocsCacheStore).save(scope, { v: SB_DOCS_CACHE_VERSION, scope, tenant: view.serverTenant, cursor: view.cursor, docs })).then(() => {
                if (generation !== cacheGeneration) clearDocsCache();
            }, quietly('supabase-docs-cache-link'));
        } catch (e) { quietFailure('supabase-docs-cache-link', e); }
    };

    function scheduleCacheSave() {
        if (!docsCache || !cacheScope || !view.serverTenant || cacheSaveTimer || view.closed) return;
        const wait = lastCacheSaveAt ? Math.max(cacheFirstSaveMs, cacheMinIntervalMs - elapsedSince(lastCacheSaveAt)) : cacheFirstSaveMs;
        cacheSaveTimer = setTimeout(() => {
            cacheSaveTimer = null;
            saveDocsCacheNow();
        }, wait);
    }

    const cancelCacheSave = () => {
        if (cacheSaveTimer) { clearTimeout(cacheSaveTimer); cacheSaveTimer = null; }
    };

    const resetDocsCache = () => {
        cancelCacheSave();
        cacheGeneration++;
        cacheTried = false;
        cacheTenant = null;
        lastCacheSaveAt = 0;
        clearDocsCache();
    };

    return {
        setCacheScope, claimDocsCacheLoad, retryDocsCache, expectCacheTenant, loadCacheWithin,
        scheduleCacheSave, cancelCacheSave, resetDocsCache,
        cacheScope: () => cacheScope,
        cacheTenant: () => cacheTenant
    };
}
