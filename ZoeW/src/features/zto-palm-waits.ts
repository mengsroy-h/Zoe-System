import { elapsedSince } from '../core/elapsed';
import { liveShopScope } from '../core/shop-scope';
import { appLocalStore, safeStoreGet, safeStoreRemove, safeStoreSet } from '../core/storage';
import { ZTO_PALM_WAITS_KEY } from '../core/storage-keys';

export type ZtoPalmWait = { at: number; serverAt: number; signed: boolean; waited: number };

const waits = new Map<string, ZtoPalmWait>();
const kept = { shop: '', tickAt: 0 };

function loadZtoPalmWaits() {
    const shop = liveShopScope();
    if (!shop || kept.shop === shop) return;
    waits.clear();
    Object.assign(kept, { shop, tickAt: 0 });
    try {
        const raw = JSON.parse(safeStoreGet(appLocalStore, ZTO_PALM_WAITS_KEY) || 'null');
        if (!raw || raw.shop !== shop || !raw.waits || typeof raw.waits !== 'object') return;
        for (const [key, waited] of Object.entries(raw.waits)) {
            if (typeof waited === 'number' && Number.isFinite(waited)) waits.set(key, { at: 0, serverAt: 0, signed: waited < 0, waited: Math.max(0, waited) });
        }
    } catch (e) { waits.clear(); }
}

export function ztoPalmWaitOf(key: string) {
    loadZtoPalmWaits();
    return waits.get(key);
}

export function noteZtoPalmWait(key: string, answer: { at: number; serverAt: number; signed: boolean } | null) {
    loadZtoPalmWaits();
    if (answer) waits.set(key, { ...answer, waited: answer.signed ? 0 : waits.get(key)?.waited || 0 });
    else waits.delete(key);
}

export function tickZtoPalmWaits(pauseMaxMs: number) {
    loadZtoPalmWaits();
    const passed = kept.tickAt ? Math.min(elapsedSince(kept.tickAt), pauseMaxMs) : 0;
    kept.tickAt = Date.now();
    waits.forEach((wait) => { wait.waited += passed; });
}

export function settleZtoPalmWaits(ripe: { has: (key: string) => boolean }) {
    for (const key of [...waits.keys()]) if (!ripe.has(key)) waits.delete(key);
    if (waits.size) safeStoreSet(appLocalStore, ZTO_PALM_WAITS_KEY, JSON.stringify({ shop: kept.shop, waits: Object.fromEntries([...waits].map(([key, wait]) => [key, wait.signed ? -1 : wait.waited])) }));
    else safeStoreRemove(appLocalStore, ZTO_PALM_WAITS_KEY);
    return [...waits.values()];
}

export function forgetZtoPalmWaits() {
    waits.clear();
    Object.assign(kept, { shop: '', tickAt: 0 });
    safeStoreRemove(appLocalStore, ZTO_PALM_WAITS_KEY);
}
