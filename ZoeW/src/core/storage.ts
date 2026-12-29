export const appLocalStore = (function () { try { return window.localStorage; } catch (e) { return null; } })();

export const appSessionStore = (function () { try { return window.sessionStorage; } catch (e) { return null; } })();

export function safeStoreGet(store: Pick<Storage, 'getItem'> | null | undefined, key: string): string | null {
    try { return store ? store.getItem(key) : null; } catch (e) { return null; }
}

export function safeStoreSet(store: Pick<Storage, 'setItem'> | null | undefined, key: string, value: unknown): boolean {
    try { return store ? (store.setItem(key, String(value)), true) : false; } catch (e) { return false; }
}

export function safeStoreRemove(store: Pick<Storage, 'removeItem'> | null | undefined, key: string): boolean {
    try { return store ? (store.removeItem(key), true) : false; } catch (e) { return false; }
}

export const STORAGE_ACTION_ROOM = 16384;

export const STORAGE_FULL_TEXT = 'ឧបករណ៍នេះរក្សាទុកកំណត់ត្រាមិនបាន (ទំហំផ្ទុកពេញ)។ សូមទុក App បើករង់ចាំ Sync ឬលុបរូប និង App ដែលមិនប្រើ រួចសាកម្ដងទៀត។';

export function storeHasRoom(store: Storage | null | undefined): boolean {
    const key = '__zoew_room_' + Math.random().toString(36).slice(2);
    const text = 'x'.repeat(STORAGE_ACTION_ROOM);
    const kept = safeStoreSet(store, key, text) && safeStoreGet(store, key) === text;
    return safeStoreRemove(store, key) && kept;
}

export function storageRefused(error: { code?: unknown; message?: unknown } | null | undefined): boolean {
    return /write.journal.unavailable/i.test(`${error?.code} ${error?.message}`);
}
