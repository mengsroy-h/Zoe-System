import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { securityState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { LOOKUP_KEY_DB_TIMEOUT_MS, forgetStoredLookupSecretKey, rememberLookupSecretKey, restoreLookupSecretKey } from '../../../../ZoeW/src/services/crypto';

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
