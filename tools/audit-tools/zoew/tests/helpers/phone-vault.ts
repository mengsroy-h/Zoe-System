/**
 * IndexedDB ក្លែងរបស់ទូរស័ព្ទសាកល្បង (`shop-lab.ts`) ៖ តែអ្វីដែលជួរ Sign ប្រើ (`services/palm-sign-outbox-store.ts`)។
 *   ទិន្នន័យនៅលើទូរស័ព្ទ ➜ រស់ក្រោយ App បិទ និងរួមរវាង tab · transaction មួយម្តងៗ ចុះទាំងស្រុង ឬមិនចុះសោះ (App បិទកណ្តាលទី = មិនចុះ)។
 */
import type { Device } from './shop-lab';

type Json = any;
export type Vault = { rows: Map<string, Json>; line: Turn[] };
type Turn = { device: Device; go: () => void };

/** វេនបន្ទាប់ ៖ tab ដែលបិទកណ្តាលទី លែងកាន់វេន។ */
export function nextTurn(vault: Vault) {
    while (vault.line[0]?.device.dead) vault.line.shift();
    vault.line[0]?.go();
}

/** @param own ចម្លងបៃទៅជា `Uint8Array` របស់ទំព័រ App (`instanceof` ក្នុង App ត្រូវពិត) */
export function indexedDbOf(device: Device, vault: Vault, own: (bytes: Uint8Array) => Uint8Array, full: () => boolean) {
    const copy = (row: Json) => row && { ...row, iv: own(row.iv), cipher: own(new Uint8Array(row.cipher)).buffer };
    const open = () => {
        const request: Json = {};
        const store = (tx: Json) => {
            const ask = (work: () => Json) => { const one: Json = {}; tx.asked.push({ one, work }); tx.pump(); return one; };
            const ofOwner = (owner: string) => [...tx.draft.values()].filter((row: Json) => row.owner === owner);
            return { transaction: tx, get: (id: string) => ask(() => copy(tx.draft.get(id))), getAll: () => ask(() => [...tx.draft.values()].map(copy)),
                add: (row: Json) => ask(() => { if (tx.draft.has(row.id)) throw new DOMException('exists', 'ConstraintError'); tx.write(row); }), put: (row: Json) => ask(() => tx.write(row)), delete: (id: string) => ask(() => { tx.draft.delete(id); }),
                index: () => ({ getAll: (owner: string) => ask(() => ofOwner(owner).map(copy)), getAllKeys: (owner: string) => ask(() => ofOwner(owner).map((row: Json) => row.id)), count: (owner: string) => ask(() => ofOwner(owner).length) }) };
        };
        const transaction = () => {
            const tx: Json = { asked: [], error: null, over: false, started: false, draft: null,
                write: (row: Json) => { if (full() && !tx.draft.has(row.id)) throw new DOMException('quota', 'QuotaExceededError'); tx.draft.set(row.id, copy(row)); },
                end: (tell: () => void) => { if (tx.over) return; tx.over = true; device.later(0, () => tell()); const at = vault.line.findIndex((turn) => turn === tx.turn); if (at >= 0) vault.line.splice(at, 1); nextTurn(vault); },
                abort: () => tx.end(() => tx.onabort?.()),
                pump: () => { if (!tx.started || tx.over || tx.ticking) return; tx.ticking = true; device.later(0, tx.step); },
                step: () => {
                    tx.ticking = false;
                    if (tx.over) return;
                    const turn = tx.asked.shift();
                    if (!turn) { vault.rows = tx.draft; tx.end(() => tx.oncomplete?.()); return; }
                    try { turn.one.result = turn.work(); } catch (error) { tx.error = error; tx.abort(); return; }
                    turn.one.onsuccess?.();
                    tx.pump();
                },
                objectStore: () => store(tx) };
            tx.turn = { device, go: () => { if (tx.started) return; tx.started = true; tx.draft = new Map(vault.rows); tx.pump(); } };
            vault.line.push(tx.turn);
            device.later(0, () => nextTurn(vault));
            return tx;
        };
        request.result = { createObjectStore: () => ({ createIndex() {} }), transaction, close() {} };
        device.later(0, () => { request.onupgradeneeded?.(); request.onsuccess?.(); });
        return request;
    };
    return { open };
}
