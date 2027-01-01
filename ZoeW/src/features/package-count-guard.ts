import { dataState, firebaseState } from '../core/state';
import { getServerNow } from '../core/clock';
import { getFormattedDate } from '../core/timezone';
import { liveShopScope, shopScopePending } from '../core/shop-scope';
import { DB_LISTENER_KEY_DAILY_PICKUP, DB_LISTENER_KEY_DAILY_REVENUE, DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_HISTORY } from '../core/text';
import { findPackageCountGaps, type PackageCountGap } from '../domain/package-count-guard';
import { dailyScopeLoaded } from '../services/daily-window';
import { forgetRestoredNotes, goneNotesOf } from '../services/day-count-note';
import { rowOperationActive } from '../services/row-operation-lock';
import { DAY_MS, TRASH_RETENTION_MS } from '../domain/time-limits';
import { moneyHeldOn } from './money-self-heal';
import { showToast } from '../ui/toast';
import { cleanupInFlight, readCleanupJournal, cleanupJournalScope } from '../domain/cleanup-journal';
import { dbListenerViewIsStale } from '../services/listener-health';
import { quietlyAs } from '../core/quiet';

export const PACKAGE_GUARD_CONFIRM_MS = 10 * 60 * 1000;
export const PACKAGE_GUARD_BREAK_MS = 3 * 60 * 1000;
const PACKAGE_GUARD_VIEWS = [DB_LISTENER_KEY_DAILY_REVENUE, DB_LISTENER_KEY_DAILY_PICKUP, DB_LISTENER_KEY_HISTORY, DB_LISTENER_KEY_DELETED];

const sightings = new Map<string, { at: number; day: string }>();
const reported = new Map<string, string>();
const notesRead = new Map<string, boolean>();
let lastLookAt = -Infinity;

function busyDays(): Set<string> {
    const days = new Set<string>();
    const scope = cleanupJournalScope();
    try {
        readCleanupJournal().forEach((entry) => { if (entry && entry.scope === scope && entry.trashItem && typeof entry.trashItem.scanDate === 'string') days.add(entry.trashItem.scanDate); });
    } catch (error) { days.add('*'); }
    (dataState.scanHistory || []).forEach((item) => {
        if (item && (item.clearClaim || rowOperationActive(item))) days.add(item.scanDate || '*');
    });
    (dataState.deletedItems || []).forEach((item) => {
        if (item && (item.restoreClaim || item.restoreClaimToken || rowOperationActive(item))) days.add(item.scanDate || '*');
    });
    return days;
}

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
    }).filter((gap) => !busy.has(gap.day) && dailyScopeLoaded(gap.day));
    const watchBroke = now - lastLookAt > PACKAGE_GUARD_BREAK_MS;
    lastLookAt = now;
    const seen = new Set<string>();
    const confirmed: PackageCountGap[] = [];
    gaps.forEach((gap) => {
        const key = scope + '|' + gap.day + '|' + gap.gap;
        seen.add(key);
        const first = sightings.get(key);
        if (first === undefined || watchBroke && !reported.has(key)) { sightings.set(key, { at: now, day: gap.day }); return; }
        if (now - first.at < PACKAGE_GUARD_CONFIRM_MS) return;
        if (!reported.has(key) && !notesRead.get(key) && goneNotesOf(gap.day).length) {
            if (!notesRead.has(key)) {
                notesRead.set(key, false);
                void forgetRestoredNotes(gap.day).catch(quietlyAs('package-count', false)).then((read) => { if (read) notesRead.set(key, true); else notesRead.delete(key); });
            }
            return;
        }
        confirmed.push(gap);
        if (reported.has(key)) return;
        reported.set(key, gap.day);
        if (window.ZoeErrors) ZoeErrors.capture(new Error('Package count gap: a parcel left history without reaching trash'), {
            zone: 'money', context: 'package count guard', date: gap.day, scanned: gap.scanned, picked: gap.picked, open: gap.open, kept: gap.kept, gap: gap.gap
        });
        if (!moneyHeldOn(scope + '|' + gap.day)) showToast('⚠️ ចំនួនកញ្ចប់ថ្ងៃ ' + gap.day + ' មិនត្រូវគ្នា ' + (gap.gap > 0 ? gap.gap : '−' + -gap.gap)
            + ' កញ្ចប់ (ស្កេន ' + gap.scanned + ' · យក ' + gap.picked + ' · នៅសល់ ' + gap.open + ') — សូមប្រាប់ Admin ពិនិត្យ');
    });
    Array.from(sightings.entries()).forEach(([key, sighting]) => { if (!seen.has(key) && !busy.has(sighting.day)) sightings.delete(key); });
    Array.from(notesRead.keys()).forEach((key) => { if (!seen.has(key)) notesRead.delete(key); });
    Array.from(reported.entries()).forEach(([key, day]) => { if (!seen.has(key) && !busy.has(day)) reported.delete(key); });
    return confirmed;
}
