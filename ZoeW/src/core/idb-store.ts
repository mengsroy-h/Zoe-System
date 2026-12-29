import { quietFailure } from './quiet';

export function openIdbStore(name: string, storeName: string, getFactory: () => IDBFactory | null | undefined, armDeadline: (done: (value: null) => void) => boolean): Promise<IDBDatabase | null> {
    return new Promise((resolve) => {
        let settled = false;
        const done = (value: IDBDatabase | null) => { if (!settled) { settled = true; resolve(value); } };
        if (!armDeadline(done)) { done(null); return; }
        try {
            const factory = getFactory();
            if (!factory) { done(null); return; }
            const req = factory.open(name, 1);
            req.onupgradeneeded = () => {
                try {
                    const db = req.result;
                    if (db && !db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName);
                } catch (e) { done(null); }
            };
            req.onsuccess = () => {
                if (settled) {
                    try { req.result.close(); } catch (e) { quietFailure('idb-store', e); }
                    return;
                }
                done(req.result || null);
            };
            req.onerror = () => done(null);
            req.onblocked = () => done(null);
        } catch (e) {
            done(null);
        }
    });
}
