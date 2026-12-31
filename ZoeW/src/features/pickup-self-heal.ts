import { cleanupClockIsTrustworthy, getServerNow } from '../core/clock';
import { sessionVerificationRequired } from '../core/session-verification';
import { liveShopScope, shopScopePending } from '../core/shop-scope';
import { dataState, firebaseState } from '../core/state';
import { DB_LISTENER_KEY_DAILY_COLLECTED, DB_LISTENER_KEY_DAILY_PICKUP, DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_HISTORY } from '../core/text';
import { type PickupMismatch, findPickupMismatches, settlePickupCopies } from '../domain/pickup-heal';
import { pickupIntentsLive, readPickupJournal } from '../domain/pickup-journal';
import { anyDbListenerViewIsStale } from '../services/listener-health';
import { quietlyAs } from '../core/quiet';

export const PICKUP_HEAL_CONFIRM_MS = 5 * 60 * 1000;
export const PICKUP_HEAL_RETRY_MAX_MS = 60 * 60 * 1000;
const PICKUP_HEAL_COPIES_MAX = 40;
const PICKUP_HEAL_VIEWS = [DB_LISTENER_KEY_DAILY_PICKUP, DB_LISTENER_KEY_DAILY_COLLECTED, DB_LISTENER_KEY_HISTORY, DB_LISTENER_KEY_DELETED];

const pickupSightings = new Map<string, { due: number; gap: number }>();
let pickupHealRunning = false;
let pickupSettledViews = new WeakSet<object>();

const pickupHealSources = (): object[] => [dataState.scanHistory, dataState.deletedItems, dataState.dailyPickupData, dataState.dailyCollectedData];

function pickupHealReady() {
    return !!firebaseState.db && firebaseState.isDatabaseConnected && !shopScopePending() && !sessionVerificationRequired()
        && cleanupClockIsTrustworthy() && !anyDbListenerViewIsStale(PICKUP_HEAL_VIEWS);
}

function dueMismatches(session: string, now: number) {
    const views = pickupHealSources();
    if (views.every((view) => pickupSettledViews.has(view))) return [];
    const found = findPickupMismatches(), seen = new Set<string>();
    pickupSettledViews = new WeakSet(found.length ? [] : views);
    const live = found.length ? new Set(readPickupJournal().filter((entry) => pickupIntentsLive.has(entry.id)).flatMap((entry) => entry.keys)) : null;
    const due = found.filter((mismatch) => {
        if (mismatch.keys.some((key) => live?.has(key))) return false;
        const name = sightingName(session, mismatch), sighting = pickupSightings.get(name);
        seen.add(name);
        if (!sighting) pickupSightings.set(name, { due: now + PICKUP_HEAL_CONFIRM_MS, gap: PICKUP_HEAL_CONFIRM_MS });
        return !!sighting && now >= sighting.due;
    });
    [...pickupSightings.keys()].forEach((name) => { if (!seen.has(name)) pickupSightings.delete(name); });
    return due;
}

function sightingName(session: string, mismatch: PickupMismatch) {
    return [session, mismatch.inTrash, mismatch.id, mismatch.owed].join('|');
}

export async function healPickupMismatches(now = getServerNow()): Promise<void> {
    if (pickupHealRunning || !pickupHealReady()) return;
    pickupHealRunning = true;
    const { db, authGeneration } = firebaseState;
    try {
        const session = liveShopScope() + '|' + authGeneration, due = dueMismatches(session, now);
        const days = new Map<string, PickupMismatch[]>();
        due.slice(0, PICKUP_HEAL_COPIES_MAX).forEach((mismatch) => days.set(mismatch.day, [...(days.get(mismatch.day) || []), mismatch]));
        for (const [day, copies] of days) {
            const current = () => firebaseState.db === db && firebaseState.authGeneration === authGeneration;
            if (!current() || !pickupHealReady()) return;
            if (await settlePickupCopies(day, copies, current).catch(quietlyAs('pickup-heal', false))) continue;
            copies.forEach((mismatch) => {
                const sighting = pickupSightings.get(sightingName(session, mismatch));
                if (!sighting) return;
                sighting.gap = Math.min(sighting.gap * 2, PICKUP_HEAL_RETRY_MAX_MS);
                sighting.due = now + sighting.gap;
            });
        }
    } catch (error) {
        if (window.ZoeErrors) ZoeErrors.capture(error, { zone: 'data', context: 'pickup self heal failed' });
    } finally { pickupHealRunning = false; }
}
