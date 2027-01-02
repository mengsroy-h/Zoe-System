import { firebaseState, ztoState } from '../core/state';
import { captureClockOperation, getServerClockBounds, getServerNow } from '../core/clock';
import { elapsedSince } from '../core/elapsed';
import type { CaughtFailure } from './backend-types';

export const ZTO_SHOP_SWEEP_PATH = 'zoew_settings/zto_signed_sweep';
export const ZTO_SHOP_SWEEP_MARK_GAP_MS = 5 * 60 * 1000;
export const ZTO_SHOP_SWEEP_ACTIVE_MS = 60 * 60 * 1000;
export const ZTO_SHOP_SWEEP_KEPT_MS = 30 * 24 * 60 * 60 * 1000;

type SweepMarkWire = { activeAt?: unknown; completeAt?: unknown } | null | undefined;

function ztoShopSweepStamp(v: unknown): number {
    return typeof v === 'number' && isFinite(v) && v > 0 ? v : 0;
}

function ztoShopSweepSaneStamp(v: unknown): number {
    const at = ztoShopSweepStamp(v);
    const bounds = getServerClockBounds();
    return at && (!bounds || at <= bounds.upperMs + ZTO_SHOP_SWEEP_MARK_GAP_MS) ? at : 0;
}

export function resetZtoShopSweep() {
    const sdk = firebaseState.fb;
    const markRef = firebaseState.dbRefZtoSignedSweep;
    if (sdk && markRef && typeof sdk.off === 'function') { try { sdk.off(markRef); } catch (e) {} }
    ztoState.ztoShopSweep = { state: 'off', activeAt: 0, completeAt: 0, advancedAt: 0, failedAt: 0 };
    ztoState.ztoShopSweepWrote = { activeAt: 0, completeAt: 0 };
}

export function noteZtoShopSweep(val: SweepMarkWire) {
    const prev = ztoState.ztoShopSweep;
    const completeAt = ztoShopSweepSaneStamp(val && val.completeAt);
    ztoState.ztoShopSweep = {
        state: 'ok',
        activeAt: ztoShopSweepSaneStamp(val && val.activeAt),
        completeAt: completeAt,
        advancedAt: prev.state === 'ok' && completeAt > prev.completeAt ? Date.now() : prev.advancedAt,
        failedAt: 0
    };
}

export function noteZtoShopSweepError(err: CaughtFailure) {
    const denied = /permission[_ ]denied/i.test(String((err && (err.code || err.message)) || err));
    ztoState.ztoShopSweep = { state: denied ? 'denied' : 'failed', activeAt: 0, completeAt: 0, advancedAt: 0, failedAt: Date.now() };
}

export function attachZtoShopSweepListener(listenerGeneration: number, keepState?: boolean) {
    const sdk = firebaseState.fb;
    const markRef = firebaseState.dbRefZtoSignedSweep;
    if (!sdk || !markRef || typeof sdk.onValue !== 'function') return false;
    if (!keepState) ztoState.ztoShopSweep = { state: 'pending', activeAt: 0, completeAt: 0, advancedAt: 0, failedAt: 0 };
    sdk.onValue(markRef, (snapshot) => {
        if (listenerGeneration !== firebaseState.dbListenerGeneration) return;
        noteZtoShopSweep(snapshot.val());
    }, (err) => {
        if (listenerGeneration !== firebaseState.dbListenerGeneration) return;
        noteZtoShopSweepError(err);
    });
    return true;
}

export function retryZtoShopSweepListener() {
    const shop = ztoState.ztoShopSweep;
    if (shop.state !== 'denied' && shop.state !== 'failed') return false;
    if (shop.failedAt && elapsedSince(shop.failedAt) < ZTO_SHOP_SWEEP_MARK_GAP_MS) return false;
    const sdk = firebaseState.fb;
    const markRef = firebaseState.dbRefZtoSignedSweep;
    if (!sdk || !markRef) return false;
    if (typeof sdk.off === 'function') { try { sdk.off(markRef); } catch (e) {} }
    ztoState.ztoShopSweep = Object.assign({}, shop, { failedAt: Date.now() });
    return attachZtoShopSweepListener(firebaseState.dbListenerGeneration, true);
}

export function ztoShopSweepHolds(ripeAt: unknown): boolean {
    const shop = ztoState.ztoShopSweep;
    if (shop.state === 'pending' || shop.state === 'failed') return true;
    if (shop.state !== 'ok' || !shop.activeAt) return false;
    const bounds = getServerClockBounds();
    if (bounds && bounds.lowerMs - shop.activeAt > ZTO_SHOP_SWEEP_ACTIVE_MS) return false;
    return typeof ripeAt === 'number' && isFinite(ripeAt);
}

export function ztoShopSweepRests(): boolean {
    const shop = ztoState.ztoShopSweep;
    const bounds = getServerClockBounds();
    return shop.state === 'ok' && !!shop.activeAt && !!bounds && bounds.lowerMs - shop.activeAt <= ZTO_SHOP_SWEEP_KEPT_MS;
}

export function markZtoShopSweep(completeAt: number) {
    const sdk = firebaseState.fb;
    const markRef = firebaseState.dbRefZtoSignedSweep;
    if (!sdk || !markRef || typeof sdk.update !== 'function') return false;
    const clock = captureClockOperation();
    const markAuth = firebaseState.auth;
    const authUid = markAuth?.currentUser?.uid;
    const markAuthGeneration = firebaseState.authGeneration;
    const sessionGeneration = ztoState.ztoSessionGeneration;
    const current = () => clock.current() && sdk === firebaseState.fb && markRef === firebaseState.dbRefZtoSignedSweep
        && markAuth === firebaseState.auth && authUid === firebaseState.auth?.currentUser?.uid
        && markAuthGeneration === firebaseState.authGeneration && sessionGeneration === ztoState.ztoSessionGeneration;
    const now = getServerNow();
    if (!current()) return false;
    const wrote = ztoState.ztoShopSweepWrote;
    const lastActive = Math.max(ztoState.ztoShopSweep.activeAt, wrote.activeAt);
    const lastComplete = Math.max(ztoState.ztoShopSweep.completeAt, wrote.completeAt);
    const patch: { activeAt?: number; completeAt?: number } = {};
    if (ztoShopSweepStamp(completeAt) && completeAt - lastComplete >= ZTO_SHOP_SWEEP_MARK_GAP_MS) patch.completeAt = completeAt;
    if (patch.completeAt || !lastActive || now - lastActive >= ZTO_SHOP_SWEEP_MARK_GAP_MS) patch.activeAt = now;
    if (!patch.activeAt) return false;
    const reserved = { activeAt: patch.activeAt, completeAt: patch.completeAt || wrote.completeAt };
    ztoState.ztoShopSweepWrote = reserved;
    Promise.resolve().then(() => {
        if (!current()) {
            if (ztoState.ztoShopSweepWrote === reserved) ztoState.ztoShopSweepWrote = wrote;
            return;
        }
        return sdk.update(markRef, patch);
    }).catch(() => {});
    return true;
}
