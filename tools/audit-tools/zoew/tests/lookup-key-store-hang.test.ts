import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { securityState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { LOOKUP_KEY_DB_TIMEOUT_MS, forgetStoredLookupSecretKey, rememberLookupSecretKey, restoreLookupSecretKey } from '../../../../ZoeW/src/services/crypto';
import { SB_DOCS_CACHE_TIMEOUT_MS, createIdbDocsCache, forgetSupabaseDocsCache } from '../../../../ZoeW/src/services/supabase-docs-cache';

// ឃ្លាំងកូនសោ (IndexedDB) ដែលមិនឆ្លើយសោះ ៖ ការដោះសោ App ការប្តូរលេខសម្ងាត់ និងការបើក App ត្រូវបន្តក្រោយពិដាន មិនជាប់គាំង

let opened = 0;
const state = async (work: Promise<unknown>) => {
    let settled: unknown = 'រង់ចាំ';
    void work.then((value) => { settled = value; }, () => { settled = 'បរាជ័យ'; });
    await vi.advanceTimersByTimeAsync(0);
    return { now: () => settled };
};

beforeEach(() => {
    vi.useFakeTimers();
    opened = 0;
    appLocalStore.clear();
    securityState.lookupSecretKey = null;
    vi.stubGlobal('indexedDB', { open: () => { opened++; return {}; } });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); securityState.lookupSecretKey = null; appLocalStore.clear(); });

it.each([
    ['រក្សាកូនសោ', () => rememberLookupSecretKey({ type: 'secret' } as any), false],
    ['ស្តារកូនសោពេលបើក App', () => restoreLookupSecretKey(), false],
    ['លុបកូនសោពេលចាកចេញ', () => forgetStoredLookupSecretKey(), true]
])('%s ៖ ឃ្លាំងមិនឆ្លើយ ➜ ចប់ត្រឹមពិដាន', async (_name, run, result) => {
    const work = await state(run());
    expect(opened).toBe(1);
    await vi.advanceTimersByTimeAsync(LOOKUP_KEY_DB_TIMEOUT_MS - 1);
    expect(work.now()).toBe('រង់ចាំ');
    await vi.advanceTimersByTimeAsync(1);
    expect(work.now()).toBe(result);
    expect(securityState.lookupSecretKey).toBeNull();
});

it('Browser គ្មានឃ្លាំង ➜ ចប់ភ្លាម មិនរង់ចាំពិដាន', async () => {
    vi.stubGlobal('indexedDB', undefined);
    expect((await state(rememberLookupSecretKey({ type: 'secret' } as any))).now()).toBe(false);
});

// ឃ្លាំងតូចធ្វើតាម IndexedDB ៖ ចម្លើយមកក្រោយ microtask · អាចឲ្យធ្លាក់នៅជំហានណាមួយ · នាឡិកាក្លែងមិនដើរ ➜ ពិដាន ៣ វិនាទីមិនអាចជួយបាំងកំហុស
const store = (fail = '') => {
    const kept = new Map<string, unknown>();
    const live = new Set<object>();
    const later = (run: () => void) => { void Promise.resolve().then(run); };
    const connect = () => ({
        objectStoreNames: { contains: () => true },
        close() { live.delete(this); },
        transaction: () => {
            if (fail === 'transaction') throw new Error('closing');
            const tx: any = {};
            const act = (value: () => unknown) => {
                const req: any = {};
                later(() => {
                    if (fail === 'request') { req.onerror?.(); tx.onerror?.(); }
                    else if (fail === 'abort') tx.onabort();
                    else if (fail === 'error') tx.onerror();
                    else { req.result = value(); req.onsuccess?.(); later(() => tx.oncomplete?.()); }
                });
                return req;
            };
            tx.objectStore = () => ({
                put: (value: unknown, id: string) => act(() => { kept.set(id, value); return id; }),
                get: (id: string) => act(() => kept.get(id)),
                delete: (id: string) => act(() => { kept.delete(id); }),
                clear: () => act(() => { kept.clear(); })
            });
            return tx;
        }
    });
    vi.stubGlobal('indexedDB', { open: () => {
        const req: any = {};
        later(() => {
            if (fail === 'open') req.onerror();
            else if (fail === 'blocked') req.onblocked();
            else { req.result = connect(); live.add(req.result); req.onsuccess(); }
        });
        return req;
    }, deleteDatabase: () => {
        const req: any = {};
        later(() => {
            if (fail === 'open') req.onerror();
            else if (fail === 'blocked') req.onblocked();
            else { kept.clear(); req.onsuccess(); }
        });
        return req;
    } });
    return { kept, live: () => live.size };
};

it('រក្សាកូនសោ ➜ បើក App ម្តងទៀត ស្តារបាន · ចាកចេញ ➜ កូនសោលុបពិតពីឧបករណ៍ ហើយស្តារលែងបាន', async () => {
    const box = store();
    const key = { type: 'secret' } as any;
    expect((await state(rememberLookupSecretKey(key))).now()).toBe(true);
    expect([...box.kept.values()]).toEqual([key]);
    expect((await state(restoreLookupSecretKey())).now()).toBe(true);
    expect(securityState.lookupSecretKey).toBe(key);
    securityState.lookupSecretKey = null;
    expect((await state(forgetStoredLookupSecretKey())).now()).toBe(true);
    expect(box.kept.size).toBe(0);
    expect((await state(restoreLookupSecretKey())).now()).toBe(false);
    expect([securityState.lookupSecretKey, box.live()]).toEqual([null, 0]);
});

it.each(['open', 'blocked', 'transaction', 'request', 'abort', 'error'])('ឃ្លាំងធ្លាក់នៅ «%s» ➜ ចប់ភ្លាម មិនបោះ · ឃ្លាំងដែលបើកបានត្រូវបិទវិញ', async (fail) => {
    const box = store(fail);
    expect((await state(rememberLookupSecretKey({ type: 'secret' } as any))).now()).toBe(false);
    expect((await state(restoreLookupSecretKey())).now()).toBe(false);
    expect((await state(forgetStoredLookupSecretKey())).now()).toBe(true);
    expect([box.live(), securityState.lookupSecretKey]).toEqual([0, null]);
});

// ច្បាប់ចម្លងទិន្នន័យហាង Supabase ក្នុងឧបករណ៍ ៖ ឃ្លាំងខូចត្រូវស្មើ «គ្មានច្បាប់ចម្លង» ភ្លាម (ទាញពី server) មិនមែនធ្វើឲ្យ App រង់ចាំ
const DOCS = { v: 1, scope: 'https://a.example|u1', tenant: 't1', cursor: 5, docs: [['zoew_settings', 'exchange_rate', 4000, 5]] };
const cacheRun = async () => {
    const cache = createIdbDocsCache();
    return [(await state(cache.save(DOCS.scope, DOCS))).now(), (await state(cache.load(DOCS.scope))).now(), (await state(cache.clear())).now(), (await state(forgetSupabaseDocsCache())).now()];
};
it('ច្បាប់ចម្លងទិន្នន័យហាង ៖ រក្សាទុក ➜ អានវិញដដែល · ចាកចេញ ➜ លុបពិត', async () => {
    const box = store();
    const cache = createIdbDocsCache();
    expect(await cacheRun()).toEqual([true, DOCS, true, true]);
    expect((await state(cache.save(DOCS.scope, DOCS))).now()).toBe(true);
    expect([box.kept.size, (await state(forgetSupabaseDocsCache())).now(), box.kept.size, box.live()]).toEqual([1, true, 0, 0]);
});
it.each([['open', false], ['blocked', false], ['transaction', true], ['request', true], ['abort', true], ['error', true]] as const)('ច្បាប់ចម្លងទិន្នន័យហាង ធ្លាក់នៅ «%s» ➜ ចប់ភ្លាម មិនរង់ចាំពិដាន', async (fail, forgotten) => {
    const box = store(fail);
    expect(await cacheRun()).toEqual([false, null, false, forgotten]);
    expect(box.live()).toBe(0);
});
it('ច្បាប់ចម្លងទិន្នន័យហាង ៖ ឃ្លាំងមិនឆ្លើយ ➜ ចប់ត្រឹមពិដាន', async () => {
    vi.stubGlobal('indexedDB', { open: () => ({}), deleteDatabase: () => ({}) });
    const cache = createIdbDocsCache();
    const works = [await state(cache.save(DOCS.scope, DOCS)), await state(cache.load(DOCS.scope)), await state(cache.clear()), await state(forgetSupabaseDocsCache())];
    await vi.advanceTimersByTimeAsync(SB_DOCS_CACHE_TIMEOUT_MS - 1);
    expect(works.map((work) => work.now())).toEqual(['រង់ចាំ', 'រង់ចាំ', 'រង់ចាំ', 'រង់ចាំ']);
    await vi.advanceTimersByTimeAsync(1);
    expect(works.map((work) => work.now())).toEqual([false, null, false, false]);
});
