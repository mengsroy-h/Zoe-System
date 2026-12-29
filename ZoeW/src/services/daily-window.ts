import { firebaseState } from '../core/state';
import { getZoneDateKey } from '../core/timezone';

export const DAILY_WINDOW_MONTHS = 3;

export const DAILY_ARCHIVE_RETRY_MS = 15000;

export const DAILY_ARCHIVE_WAIT_MS = 15000;

const DAILY_SCOPE_PATTERN = /^\d{4}-\d{2}(-\d{2})?$/;

const dailyArchiveWatchers = new Set<() => void>();

export function dailyWindowStartKey(ms: unknown) {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '';
    const today = getZoneDateKey(ms, 0);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) return '';
    let year = Number(today.slice(0, 4));
    let month = Number(today.slice(5, 7)) - (DAILY_WINDOW_MONTHS - 1);
    while (month < 1) {
        month += 12;
        year -= 1;
    }
    return String(year).padStart(4, '0') + '-' + String(month).padStart(2, '0') + '-01';
}

export function dailyScopeLoaded(scope = '') {
    const from = firebaseState.dailyWindowFrom;
    if (!from || firebaseState.dailyArchiveState === 'ready') return true;
    const key = String(scope === undefined || scope === null ? '' : scope);
    if (!DAILY_SCOPE_PATTERN.test(key)) return false;
    return (key.length === 7 ? key + '-01' : key) >= from;
}

export function dailyArchiveNote() {
    const from = firebaseState.dailyWindowFrom;
    if (!from || firebaseState.dailyArchiveState === 'ready') return null;
    return firebaseState.dailyArchiveState === 'failed'
        ? '⚠️ ទាញទិន្នន័យថ្ងៃមុន ' + from + ' មិនបាន — សូមពិនិត្យបណ្ដាញ ហើយបើកម្តងទៀត'
        : '⏳ កំពុងទាញទិន្នន័យថ្ងៃមុន ' + from + '…';
}

export function watchDailyArchive(watcher: () => void) {
    dailyArchiveWatchers.add(watcher);
    return () => { dailyArchiveWatchers.delete(watcher); };
}

export function waitDailyArchive(timeoutMs = DAILY_ARCHIVE_WAIT_MS) {
    if (dailyScopeLoaded('')) return Promise.resolve(true);
    if (firebaseState.dailyArchiveState !== 'pending') return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
        let stop = () => {};
        const finish = () => {
            clearTimeout(timer);
            stop();
            resolve(dailyScopeLoaded(''));
        };
        const timer = setTimeout(finish, timeoutMs);
        stop = watchDailyArchive(() => {
            if (dailyScopeLoaded('') || firebaseState.dailyArchiveState !== 'pending') finish();
        });
    });
}

export function notifyDailyArchiveWatchers() {
    dailyArchiveWatchers.forEach((watcher) => {
        try { watcher(); } catch (e) { if (window.ZoeErrors) ZoeErrors.capture(e, { zone: 'data', context: 'daily archive watcher' }); }
    });
}
