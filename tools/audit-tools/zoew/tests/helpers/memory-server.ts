import { expect, vi } from 'vitest';
import { acceptServerClockOffset, resetServerClock } from '../../../../../ZoeW/src/core/clock';
import { dataState, firebaseState } from '../../../../../ZoeW/src/core/state';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../../ZoeW/src/core/text';
import { cleanupJournalLive } from '../../../../../ZoeW/src/domain/cleanup-journal';
import { acceptFixtureSession, configureFixtureBackend } from './accepted-session';

/** Server ក្នុងសតិ រាងដូច RTDB (null = លុប · ថ្នាំងទទេបាត់) ៖ តេស្តបង្ខំឲ្យការអាន/សរសេរនៅ path ណាមួយបរាជ័យ ឬធ្វើអ្វីមួយកណ្តាលទី។ គ្មាន rules ពិត។ */
export const SERVER_NOW = 1800000000000;
type Tree = Record<string, any>;
const copy = (value: any) => (value === undefined || value === null ? null : structuredClone(value));
const stored = (value: any): any => {
    if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) return copy(value);
    const kept = Object.entries(value).map(([key, part]) => [key, stored(part)]).filter(([, part]) => part !== null);
    return kept.length ? Object.fromEntries(kept) : null;
};
const partsOf = (path: string) => path.split('/').filter(Boolean);

export function memoryServer(label: string) {
    const root: Tree = {};
    const under = (paths: Set<string>, path: string) => [...paths].some((blocked) => path.startsWith(blocked));
    const server = {
        unreadable: new Set<string>(), denied: new Set<string>(), writes: [] as string[],
        onRead: undefined as ((path: string) => void) | undefined,
        onWrite: undefined as ((path: string) => void) | undefined,
        at: (path: string) => copy(partsOf(path).reduce<any>((node, key) => node?.[key], root)),
        put(path: string, value: any) {
            const keys = partsOf(path), last = keys.pop()!, trail: Tree[] = [root];
            for (const key of keys) trail.push(trail.at(-1)![key] ||= {});
            const kept = stored(value);
            if (kept !== null) { trail.at(-1)![last] = kept; return; }
            delete trail.at(-1)![last];
            for (let depth = keys.length; depth > 0 && !Object.keys(trail[depth]!).length; depth--) delete trail[depth - 1]![keys[depth - 1]!];
        }
    };
    const snapshot = (path: string) => { const value = server.at(path); return { val: () => copy(value), exists: () => value !== null }; };
    const write = (path: string, apply: () => void) => {
        server.onWrite?.(path);
        if (under(server.denied, path)) throw Object.assign(new Error('PERMISSION_DENIED'), { code: 'PERMISSION_DENIED', txOutcome: 'not-applied' });
        server.writes.push(path);
        apply();
    };
    const sdk = {
        ref: (_db: unknown, path = '') => ({ path }),
        get: async ({ path }: { path: string }) => {
            const found = snapshot(path);
            server.onRead?.(path);
            if (under(server.unreadable, path)) throw new Error('offline');
            return found;
        },
        update: async ({ path }: { path: string }, values: Tree) => {
            for (const [key, value] of Object.entries(values)) write([path, key].filter(Boolean).join('/'), () => server.put(path + '/' + key, value));
        },
        runTransaction: async ({ path }: { path: string }, updater: (value: any) => any) => {
            const next = updater(server.at(path));
            if (next === undefined) return { committed: false, snapshot: snapshot(path) };
            write(path, () => server.put(path, next));
            return { committed: true, snapshot: snapshot(path) };
        }
    };
    const start = () => {
        vi.useFakeTimers({ toFake: ['Date', 'performance'] }); vi.setSystemTime(SERVER_NOW);
        localStorage.clear(); configureFixtureBackend(label);
        Object.keys(root).forEach((key) => delete root[key]);
        server.unreadable.clear(); server.denied.clear(); server.writes.length = 0; server.onRead = server.onWrite = undefined;
        cleanupJournalLive.clear(); dbListenerPendingPaths.clear(); dbListenerFailedPaths.clear();
        const capture = vi.fn();
        vi.stubGlobal('ZoeErrors', { capture });
        Object.assign(dataState, { scanHistory: [], deletedItems: [], dailyPickupData: {}, dailyCollectedData: {} });
        Object.assign(firebaseState, { auth: { currentUser: { uid: 'owner' } }, authGeneration: 1, isDatabaseConnected: true, isInitializingFirebase: false,
            db: {}, fb: sdk, dbRefHistory: { path: 'zoew_scan_history_cod_dod' }, dbRefDeleted: { path: 'zoew_recently_deleted_cod_dod' },
            dbRefDailyRevenue: { path: 'zoew_daily_revenue_cod_dod' }, dbRefMonthlyRevenue: { path: 'zoew_monthly_revenue_cod_dod' },
            dbRefDailyPickup: { path: 'zoew_daily_pickup_cod_dod' }, dbRefDailyCollected: { path: 'zoew_daily_collected_cod_dod' } });
        acceptFixtureSession();
        resetServerClock();
        expect(acceptServerClockOffset(1, Object.freeze({ epochMs: SERVER_NOW, estimateEpochMs: SERVER_NOW, uncertaintyMs: 0, monotonicMs: performance.now(), wallMs: Date.now() }) as any, true)).toBe(true);
        firebaseState.sessionExpiryCheck = 'live';
        return capture;
    };
    const stop = () => { resetServerClock(); vi.unstubAllGlobals(); vi.useRealTimers(); };
    return Object.assign(server, { sdk, start, stop });
}
