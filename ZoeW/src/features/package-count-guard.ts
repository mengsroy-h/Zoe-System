import { dataState, firebaseState } from '../core/state';
import { getServerNow } from '../core/clock';
import { getFormattedDate } from '../core/timezone';
import { liveShopScope, shopScopePending } from '../core/shop-scope';
import { DB_LISTENER_KEY_DAILY_PICKUP, DB_LISTENER_KEY_DAILY_REVENUE, DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_HISTORY } from '../core/text';
import { findPackageCountGaps, type PackageCountGap } from '../domain/package-count-guard';
import { cleanupInFlight, cleanupJournalScope, readCleanupJournal } from '../domain/cleanup';
import { dbListenerViewIsStale } from '../services/db-listeners';
import { rowOperationActive } from '../services/row-operation-lock';
import { TRASH_RETENTION_MS } from './session';
import { showToast } from '../ui/toast';

// 🛡️ Runtime side of the package count guard (domain/package-count-guard.ts) · read-only · runs on the 60s cycle.
// A gap is reported only after it holds unchanged for PACKAGE_GUARD_CONFIRM_MS on fresh views (a cleanup, pickup or scan
// that is still settling moves it) · once per session for a day + gap · Sentry `zone: 'money'` + one toast.
// ⛔ never writes, never repairs: fixing a lost parcel stays the owner's decision.
export const PACKAGE_GUARD_CONFIRM_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const PACKAGE_GUARD_VIEWS = [DB_LISTENER_KEY_DAILY_REVENUE, DB_LISTENER_KEY_DAILY_PICKUP, DB_LISTENER_KEY_HISTORY, DB_LISTENER_KEY_DELETED];

const sightings = new Map<string, number>();
const reported = new Set<string>();

export function resetPackageCountGuard() {
    sightings.clear();
    reported.clear();
}

function busyDays(): Set<string> {
    const days = new Set<string>();
    const scope = cleanupJournalScope();
    try {
        readCleanupJournal().forEach((entry) => { if (entry && entry.scope === scope && entry.trashItem && typeof entry.trashItem.scanDate === 'string') days.add(entry.trashItem.scanDate); });
    } catch (error) { days.add('*'); }
    (dataState.scanHistory || []).forEach((item) => {
        if (item && (item.scanPending || item.pricePending || item.clearClaim || rowOperationActive(item))) days.add(item.scanDate || '*');
    });
    (dataState.deletedItems || []).forEach((item) => {
        if (item && (item.restoreClaim || item.restoreClaimToken || rowOperationActive(item))) days.add(item.scanDate || '*');
    });
    return days;
}

// never lets a guard fault break the 60s cycle it rides on
export function checkPackageCountGuard(now = getServerNow()): PackageCountGap[] {
    try {
        return runPackageCountGuard(now);
    } catch (error) {
        if (window.ZoeErrors) ZoeErrors.capture(error, { zone: 'data', context: 'package count guard failed' });
        return [];
    }
}

function runPackageCountGuard(now: number): PackageCountGap[] {
    if (!firebaseState.db || !firebaseState.isDatabaseConnected || shopScopePending()) return [];
    if (PACKAGE_GUARD_VIEWS.some((key) => dbListenerViewIsStale(key)) || cleanupInFlight.size) return [];
    const busy = busyDays();
    if (busy.has('*')) return [];
    const scope = liveShopScope() + '|' + firebaseState.authGeneration;
    const gaps = findPackageCountGaps({
        dailyRevenue: dataState.dailyRevenueData, dailyPickup: dataState.dailyPickupData,
        history: dataState.scanHistory, trash: dataState.deletedItems,
        sinceDay: getFormattedDate(new Date(now - TRASH_RETENTION_MS + DAY_MS))
    }).filter((gap) => !busy.has(gap.day));
    const seen = new Set<string>();
    const confirmed: PackageCountGap[] = [];
    gaps.forEach((gap) => {
        const key = scope + '|' + gap.day + '|' + gap.gap;
        seen.add(key);
        const first = sightings.get(key);
        if (first === undefined) { sightings.set(key, now); return; }
        if (now - first < PACKAGE_GUARD_CONFIRM_MS) return;
        confirmed.push(gap);
        if (reported.has(key)) return;
        reported.add(key);
        if (window.ZoeErrors) ZoeErrors.capture(new Error('Package count gap: a parcel left history without reaching trash'), {
            zone: 'money', context: 'package count guard', day: gap.day, scanned: gap.scanned, picked: gap.picked, open: gap.open, kept: gap.kept, gap: gap.gap
        });
        showToast('⚠️ ចំនួនកញ្ចប់ថ្ងៃ ' + gap.day + ' មិនត្រូវគ្នា ' + (gap.gap > 0 ? gap.gap : '−' + -gap.gap)
            + ' កញ្ចប់ (ស្កេន ' + gap.scanned + ' · យក ' + gap.picked + ' · នៅសល់ ' + gap.open + ') — សូមប្រាប់ Admin ពិនិត្យ');
    });
    Array.from(sightings.keys()).forEach((key) => { if (!seen.has(key)) sightings.delete(key); });
    return confirmed;
}
