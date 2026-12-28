/**
 * ⛔ ផ្ទាំងជូនដំណឹង 🔔 (សំណើម្ចាស់គម្រោង) ៖ កញ្ចប់ជិតដល់ពេលត្រឡប់ · ព័ត៌មានកំណែ · សារថែទាំ · «Powered By ZoeW»។
 * ⛔ «ជិតដល់ពេលត្រឡប់» ត្រូវសួរ **អ្នកសម្រេចដដែល** នឹងការសម្អាត ៧ ថ្ងៃ (`barcodeAbandonIsRipe`) ➜ គ្មានរូបមន្តព្រំដែនទី ២
 *    ដែលនិយាយផ្ទុយនឹងអ្វីដែលប្រព័ន្ធដកចេញពិត ៖ ការវាស់ចុះលើ **ព្រំដែនពិត** (៧ ថ្ងៃ ± ១ ms) មិនមែនលេខងាយ។
 * ⛔ «គ្មាន» ជាការអះអាងអំពីអាជីវកម្ម ➜ ទិដ្ឋភាពប្រវត្តិមិនស្រស់ = «វាស់មិនបាន» មិនមែន «គ្មានកញ្ចប់» (ច្បាប់ «បញ្ជីទទេ ↔ សិទ្ធិវាស់»)។
 * ⛔ សារថែទាំទៅដល់ App តាម `public/announcements.json` ដែល deploy ជាមួយ App ➜ **រាល់ PR ដែលឡើងកំណែត្រូវជំនួសធាតុ
 *    `update` តែមួយគត់ដោយសារនៃកំណែនោះ** (= `APP_VERSION`) ➜ PR ដែលកែ App ដោយគ្មានសារ ➜ ធ្លាក់។ សំណើម្ចាស់គម្រោង ៖
 *    «កុំរក្សាទុកច្រើនពេក ប្រាប់តែមួយចុងក្រោយ» ➜ ធាតុ `update` ច្រើនជាង ១ ➜ ធ្លាក់។ សារ `maintenance`
 *    ឈរលើគេបានដោយមិនឡើងកំណែ (`version-bump-scope` មិនរាប់ `announcements.json` ជាកូដ ship)។
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { dbListenerFailedPaths, dbListenerPendingPaths, DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_HISTORY, VIEW_NOT_MEASURABLE_NOTICE } from '../../../../ZoeW/src/core/text';
import { APP_VERSION } from '../../../../ZoeW/src/core/version';
import { barcodeAbandonIsRipe } from '../../../../ZoeW/src/domain/barcode';
import { ABANDON_AGE_MS } from '../../../../ZoeW/src/domain/time-limits';
import { clearSensitiveModalFields } from '../../../../ZoeW/src/features/session';
import {
    NOTIFY_EMPTY_EXPIRY_TEXT, NOTIFY_EMPTY_REMOVED_TEXT, NOTIFY_FEED_CACHE_KEY, NOTIFY_HOUR_MS, NOTIFY_EXPIRY_HOURS_MAX,
    NOTIFY_REMOVED_SEEN_KEY, NOTIFY_SEEN_KEY, compareVersions, expiryScheduleTimes, fetchNotifyFeed, hoursUntilAbandon, nearExpiryView,
    newerAppVersion, notifyBadgeCount, openNotifyDrawer, refreshNotifyRemovedView, refreshNotifyView, removedParcelsView,
    combinedNotifyFeed, dismissNotifyFeed, initNotifications, markNotifyFeedSeen, NOTIFY_DISMISSED_KEY, NOTIFY_FEED_MIN_GAP_MS, notifyPeriodicTick, sanitizeFeed
} from '../../../../ZoeW/src/features/notifications';
import { clearDbListenerRecovery, handleDbListenerError, initDatabaseListeners } from '../../../../ZoeW/src/services/db-listeners';
import { closeSideDrawer, isSideDrawerOpen, openSideDrawer } from '../../../../ZoeW/src/ui/page-nav';
import { showUpdateAvailableBanner } from '../../../../ZoeW/src/ui/boot-splash';
import { AppNavbar } from '../../../../ZoeW/src/app/components/AppNavbar';
import { NotifyDrawer } from '../../../../ZoeW/src/app/components/NotifyDrawer';
import { DrawerBackdrop } from '../../../../ZoeW/src/app/components/DrawerBackdrop';
import { SideDrawer } from '../../../../ZoeW/src/app/components/SideDrawer';
import { mount, step, unmount } from './native/react-harness';

const NOW = Date.UTC(2026, 8, 29, 5, 0, 0);
const DAY = 24 * NOTIFY_HOUR_MS;
const FEED_FILE = path.resolve(__dirname, '../../../../ZoeW', 'public', 'announcements.json');

function item(id: string, createdAt: number, barcodes: any[], extra: any = {}) {
    return { id, phone: '0' + id.replace(/\D/g, '').padStart(8, '1'), createdAt, barcodes, ...extra };
}

beforeEach(() => {
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    try { localStorage.clear(); } catch {}
    uiState.notifyFeed = [];
    uiState.notifySeenIds = [];
    uiState.notifyView = null;
    (uiState as any).notifyRemovedView = null;
    (uiState as any).notifyRemovedSeenIds = [];
    uiState.updateReady = false;
    uiState.notifyFeedFetchedAt = 0;
    uiState.notifyFeedInFlight = false;
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    firebaseState.isDatabaseInitialized = true;
    firebaseState.serverClockTrusted = true;
    firebaseState.serverTimeOffsetMs = 0;
});

afterEach(() => {
    unmount();
    closeSideDrawer();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('ជិតដល់ពេលត្រឡប់ ៖ ព្រំដែនដដែលនឹងការសម្អាត ៧ ថ្ងៃ', () => {
    it('ភស្តុតាង Sign ក្នុង DB មិនរំលឹកត្រឡប់ ទោះ local isClosed នៅ false', () => {
        const createdAt = NOW - ABANDON_AGE_MS + NOTIFY_HOUR_MS;
        const signed = { code: 'SIGNED', isClosed: false, ztoSignedAt: NOW - NOTIFY_HOUR_MS };
        const history = [item('SIGNED1', createdAt, [signed])];
        const before = JSON.stringify(history);
        expect(hoursUntilAbandon(signed, createdAt, NOW)).toBe(-1);
        expect(nearExpiryView(history, NOW, false)).toMatchObject({ measurable: true, packages: 0, customers: 0, rows: [] });
        expect(JSON.stringify(history)).toBe(before);
    });

    it('កាលវិភាគ Push រំលង Sign ពិត ហើយរក្សាកញ្ចប់បើកក្នុងជួរដូចគ្នា', () => {
        const createdAt = NOW - ABANDON_AGE_MS + NOTIFY_HOUR_MS;
        const open = { code: 'OPEN', isClosed: false };
        const history = [item('MIXED1', createdAt, [
            { code: 'SIGNED', isClosed: false, ztoSignedAt: NOW - NOTIFY_HOUR_MS }, open
        ])];
        const before = JSON.stringify(history);
        expect(expiryScheduleTimes(history, NOW)).toEqual(expiryScheduleTimes([item('OPEN1', createdAt, [open])], NOW));
        expect(nearExpiryView(history, NOW, false)).toMatchObject({ packages: 1, customers: 1 });
        expect(JSON.stringify(history)).toBe(before);
    });

    it.each([undefined, null, 0, -1, NaN, Infinity, 'signed'])('ភស្តុតាង Sign មិនត្រឹមត្រូវ %j មិនបិទការរំលឹកកញ្ចប់បើក', (ztoSignedAt) => {
        const createdAt = NOW - ABANDON_AGE_MS + NOTIFY_HOUR_MS;
        const history = [item('OPEN1', createdAt, [{ code: 'OPEN', isClosed: false, ztoSignedAt }])];
        expect(nearExpiryView(history, NOW, false)).toMatchObject({ packages: 1, customers: 1 });
        expect(expiryScheduleTimes(history, NOW)).toHaveLength(1);
    });

    it('ព្រំដែន ២៤ ម៉ោង និងព្រំដែនផុតកំណត់ ចុះលើ barcodeAbandonIsRipe ពិត (± ១ ms)', () => {
        const open = { code: 'B1', isClosed: false };
        expect(hoursUntilAbandon(open, NOW - ABANDON_AGE_MS, NOW)).toBe(1);
        expect(hoursUntilAbandon(open, NOW - ABANDON_AGE_MS - 1, NOW)).toBe(0);
        expect(barcodeAbandonIsRipe(open, NOW - ABANDON_AGE_MS - 1, NOW)).toBe(true);
        expect(hoursUntilAbandon(open, NOW - ABANDON_AGE_MS + DAY, NOW)).toBe(-1);
        expect(hoursUntilAbandon(open, NOW - ABANDON_AGE_MS + DAY - 1, NOW)).toBe(NOTIFY_EXPIRY_HOURS_MAX);
        expect(hoursUntilAbandon({ code: 'B2', isClosed: true }, NOW - ABANDON_AGE_MS - DAY, NOW)).toBe(-1);
        const restored = { code: 'B3', isClosed: false, restoredAt: NOW - 3 * DAY };
        expect(hoursUntilAbandon(restored, NOW - ABANDON_AGE_MS - DAY, NOW)).toBe(-1);
    });

    it('រាប់តែ barcode បើក · ជួរដេកបិទ/កំពុង Clear/កំពុងស្តារ មិនរាប់ · តម្រៀបតាមពេលនៅសល់', () => {
        const old = NOW - ABANDON_AGE_MS + 2 * NOTIFY_HOUR_MS;
        const history = [
            item('A1', old, [{ code: 'A', isClosed: false, locker: 'L-2' }, { code: 'B', isClosed: true }]),
            item('A2', NOW - ABANDON_AGE_MS - 5, [{ code: 'C', isClosed: false }, { code: 'D', isClosed: false }]),
            item('A3', old, [{ code: 'E', isClosed: false }], { isClosed: true }),
            item('A4', old, [{ code: 'F', isClosed: false }], { clearClaim: { token: 't' } }),
            item('A5', old, [{ code: 'G', isClosed: false }], { restoreClaimId: 'x', restoreClaimToken: 'y' }),
            item('A6', NOW - DAY, [{ code: 'H', isClosed: false }]),
            { id: 'A7', phone: '0777', createdAt: old, barcodes: [{ code: 'LEGACY', isClosed: false }] }
        ];
        const view = nearExpiryView(history, NOW, false);
        expect(view.measurable).toBe(true);
        expect(view.packages).toBe(4);
        expect(view.customers).toBe(3);
        expect(view.rows.map((r) => r.key)).toEqual(['A2', 'A1', 'A7']);
        expect(view.rows[0]).toMatchObject({ count: 2, hoursLeft: 0 });
        expect(view.rows[1]).toMatchObject({ count: 1, hoursLeft: 3, locker: 'L-2' });
    });

    it('ទិដ្ឋភាពប្រវត្តិមិនស្រស់ ➜ «វាស់មិនបាន» មិនមែន «គ្មាន» ហើយមិនរាប់ចូល badge', () => {
        const history = [item('S1', NOW - ABANDON_AGE_MS, [{ code: 'S', isClosed: false }])];
        dbListenerPendingPaths.add(DB_LISTENER_KEY_HISTORY);
        const stale = nearExpiryView(history, NOW, true);
        expect(stale.measurable).toBe(false);
        expect(stale.packages).toBe(0);
        expect(stale.rows).toEqual([]);
        expect(stale.emptyText).toBe(VIEW_NOT_MEASURABLE_NOTICE);
        expect(notifyBadgeCount(stale, [], [])).toBe(0);
        dbListenerPendingPaths.clear();
        const fresh = nearExpiryView([], NOW, false);
        expect(fresh.emptyText).toBe(NOTIFY_EMPTY_EXPIRY_TEXT);
    });

    it('មិនទាន់ចូលប្រព័ន្ធ (Database មិនទាន់ភ្ជាប់) ➜ «វាស់មិនបាន» មិនមែន «គ្មានកញ្ចប់»', () => {
        firebaseState.isDatabaseInitialized = false;
        refreshNotifyView();
        expect(uiState.notifyView!.measurable).toBe(false);
        expect(uiState.notifyView!.emptyText).toBe(VIEW_NOT_MEASURABLE_NOTICE);
        firebaseState.isDatabaseInitialized = true;
        refreshNotifyView();
        expect(uiState.notifyView!.emptyText).toBe(NOTIFY_EMPTY_EXPIRY_TEXT);
    });
});

describe('សារថែទាំ/កំណែ ៖ announcements.json', () => {
    const raw = JSON.parse(readFileSync(FEED_FILE, 'utf8'));

    it('⛔ ធាតុ update ថ្មីបំផុតជាកំណែបច្ចុប្បន្ន (APP_VERSION) ➜ រាល់ការឡើងកំណែត្រូវមានសារ', () => {
        const firstUpdate = raw.items.find((it: any) => it && it.kind === 'update');
        expect(firstUpdate && firstUpdate.version).toBe(APP_VERSION);
    });

    it('⛔ ទុកតែធាតុ update ចុងក្រោយមួយ (សំណើម្ចាស់គម្រោង ៖ កុំរក្សាទុកច្រើនពេក)', () => {
        const updates = raw.items.filter((it: any) => it && it.kind === 'update');
        expect(updates.map((it: any) => it.version)).toEqual([APP_VERSION]);
    });

    it('គ្រប់ធាតុឆ្លងការត្រង (គ្មានធាតុបាត់ស្ងាត់) · id មិនស្ទួន · អត្ថបទខ្មែរ · គ្មានកំណែលើស App', () => {
        const clean = sanitizeFeed(raw)!;
        expect(clean).toHaveLength(raw.items.length);
        expect(new Set(clean.map((i) => i.id)).size).toBe(clean.length);
        for (const it of clean) {
            expect(/[ក-៿]/.test(it.title + it.body), it.id).toBe(true);
            if (it.version) expect(compareVersions(it.version, APP_VERSION), it.id).toBeLessThanOrEqual(0);
        }
        const versions = clean.filter((i) => i.version).map((i) => i.version);
        const sorted = versions.slice().sort((a, b) => compareVersions(b, a));
        expect(versions).toEqual(sorted);
    });

    it('⛔ គ្មានចំណុចបាត់ស្ងាត់ ៖ ចំណុចនីមួយៗក្នុងឯកសារឆ្លងការត្រងទាំងអស់ (ពិដានចំណុចរបស់ការត្រង)', () => {
        const clean = sanitizeFeed(raw)!;
        raw.items.forEach((it: any, i: number) => {
            const want = Array.isArray(it.points) ? it.points.length : 0;
            expect(clean[i].points.length, it.id).toBe(want);
        });
    });

    it('ការត្រងបដិសេធរូបរាងខុស ដោយមិនបោះ', () => {
        expect(sanitizeFeed(null)).toBeNull();
        expect(sanitizeFeed({ items: 'x' })).toBeNull();
        expect(sanitizeFeed({ items: [null, 5, { id: 'a', kind: 'bad', title: 't' }, { id: 'b', kind: 'notice', title: '' }] })).toEqual([]);
        const one = sanitizeFeed({ items: [{ id: 'm1', kind: 'maintenance', title: 'ថែទាំ', version: '1.2', points: ['ក', 5] }] })!;
        expect(one[0]).toMatchObject({ id: 'm1', version: '', points: ['ក'] });
    });

    it('កំណែថ្មីជាង App ➜ ប្រាប់ · ស្មើ ឬចាស់ជាង ➜ មិនប្រាប់', () => {
        const [a, b, c] = APP_VERSION.split('.').map(Number);
        expect(newerAppVersion([{ version: a + '.' + b + '.' + (c + 1) } as any])).toBe(a + '.' + b + '.' + (c + 1));
        expect(newerAppVersion([{ version: APP_VERSION } as any])).toBe('');
        expect(compareVersions('2.10.0', '2.9.9')).toBe(1);
    });
});

describe('ការទាញសារ ៖ network-only តាម fetch ពិតរបស់ App', () => {
    it('ជោគជ័យ ➜ ផ្ទុក + cache ក្នុង localStorage · ក្រៅបណ្តាញ ➜ មិនហៅ (លើកលែងអ្នកប្រើបើក)', async () => {
        const calls: string[] = [];
        vi.stubGlobal('fetch', vi.fn((url: string, opts: any) => {
            calls.push(url + '|' + (opts && opts.cache));
            return Promise.resolve(new Response(JSON.stringify({ items: [{ id: 'n1', kind: 'notice', title: 'សារ' }] }), { status: 200 }));
        }));
        expect(await fetchNotifyFeed(true)).toBe(true);
        expect(calls[0]).toBe('./announcements.json|no-store');
        expect(uiState.notifyFeed.map((i) => i.id)).toEqual(['n1']);
        expect(JSON.parse(localStorage.getItem(NOTIFY_FEED_CACHE_KEY)!).items[0].id).toBe('n1');
        expect(await fetchNotifyFeed(false)).toBe(false);
        expect(calls).toHaveLength(1);
    });

    it('server ឆ្លើយខូច/ធ្លាក់ ➜ រក្សាសារចាស់ មិនបោះ', async () => {
        uiState.notifyFeed = [{ id: 'keep', kind: 'notice', title: 'ចាស់', body: '', points: [], version: '', date: '' }];
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('not json', { status: 200 }))));
        expect(await fetchNotifyFeed(true)).toBe(false);
        vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));
        expect(await fetchNotifyFeed(true)).toBe(false);
        expect(uiState.notifyFeed.map((i) => i.id)).toEqual(['keep']);
        expect(uiState.notifyFeedInFlight).toBe(false);
    });
});

it('អានដំណឹងថ្មី ➜ ដំណឹងដែលបានអានពីមុន (ទោះមិននៅក្នុង feed ពេលនេះ) មិនត្រឡប់ជា «ថ្មី»', () => {
    const item = (id: string) => ({ id, kind: 'maintenance', title: id, body: '', date: '2026-12-01', points: [] }) as any;
    uiState.notifySeenIds = ['seller-old', 'feed-old'];
    uiState.notifyFeed = [item('feed-old'), item('feed-new')];
    uiState.notifySellerFeed = [];
    markNotifyFeedSeen();
    expect([...uiState.notifySeenIds].sort()).toEqual(['feed-new', 'feed-old', 'seller-old']);
    expect(JSON.parse(localStorage.getItem(NOTIFY_SEEN_KEY)!).sort()).toEqual(['feed-new', 'feed-old', 'seller-old']);
    expect(notifyBadgeCount(null, combinedNotifyFeed(uiState.notifyFeed, [item('seller-old')]), uiState.notifySeenIds)).toBe(0);
});

describe('🔔 ក្រោយបិទ ហើយបើក App ឡើងវិញ', () => {
    const news = (id: string) => ({ id, kind: 'maintenance', title: id, body: '', date: '2026-12-01', points: [], version: '' });
    const store = (key: string, value: unknown) => localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
    let calls: string[] = [];
    beforeEach(() => {
        calls = [];
        uiState.notifySellerFeed = [];
        uiState.notifyDismissedIds = [];
        vi.stubGlobal('fetch', vi.fn((url: string) => { calls.push(String(url)); return Promise.reject(new TypeError('offline')); }));
    });

    it('អ្វីដែលបានអាន បានលុប និងដំណឹងចុងក្រោយ នៅចាំ ➜ មិនរាប់ជា «ថ្មី» ម្តងទៀត · ទាញដំណឹងថ្មីភ្លាម', async () => {
        store(NOTIFY_SEEN_KEY, ['read', 7, null]);
        store(NOTIFY_REMOVED_SEEN_KEY, ['parcel-1', {}, 'parcel-2']);
        store(NOTIFY_DISMISSED_KEY, ['gone']);
        store(NOTIFY_FEED_CACHE_KEY, { items: [news('read'), news('fresh'), news('gone')] });
        initNotifications();
        expect([uiState.notifySeenIds, uiState.notifyRemovedSeenIds, uiState.notifyDismissedIds, uiState.notifyFeed.map((it) => it.id)])
            .toEqual([['read'], ['parcel-1', 'parcel-2'], ['gone'], ['read', 'fresh', 'gone']]);
        expect(calls).toHaveLength(1);
        await vi.waitFor(() => expect(uiState.notifyFeedInFlight).toBe(false));
        expect(dismissNotifyFeed()).toBe(2);
        expect(uiState.notifySeenIds).toEqual(['read', 'fresh', 'gone']);
    });

    it('អ្វីដែលចាំខូចទម្រង់ ➜ ចាប់ផ្តើមទទេ មិនបោះ · ដំណឹងដែលទាញរួចមិនត្រូវ cache ជាន់', async () => {
        for (const broken of ['{', '"text"', '{"a":1}']) {
            for (const key of [NOTIFY_SEEN_KEY, NOTIFY_REMOVED_SEEN_KEY, NOTIFY_DISMISSED_KEY, NOTIFY_FEED_CACHE_KEY]) store(key, broken);
            Object.assign(uiState, { notifySeenIds: ['x'], notifyRemovedSeenIds: ['x'], notifyDismissedIds: ['x'], notifyFeed: [] });
            initNotifications();
            expect([uiState.notifySeenIds, uiState.notifyRemovedSeenIds, uiState.notifyDismissedIds, uiState.notifyFeed]).toEqual([[], [], [], []]);
            await vi.waitFor(() => expect(uiState.notifyFeedInFlight).toBe(false));
        }
        store(NOTIFY_FEED_CACHE_KEY, { items: [news('old')] });
        uiState.notifyFeed = [news('newer')] as any;
        initNotifications();
        expect(uiState.notifyFeed.map((it) => it.id)).toEqual(['newer']);
    });

    it('អានដំណឹងដដែលម្តងទៀត ➜ មិនសរសេរទូរស័ព្ទម្តងទៀត', () => {
        uiState.notifyFeed = [news('a'), news('b')] as any;
        markNotifyFeedSeen();
        store(NOTIFY_SEEN_KEY, 'untouched');
        markNotifyFeedSeen();
        expect(localStorage.getItem(NOTIFY_SEEN_KEY)).toBe('untouched');
        uiState.notifyFeed = [news('a'), news('c')] as any;
        markNotifyFeedSeen();
        expect(JSON.parse(localStorage.getItem(NOTIFY_SEEN_KEY)!)).toEqual(['b', 'a', 'c']);
    });

    it('App បើកចោល ➜ ចំនួនកញ្ចប់ជិតដល់ពេលត្រឡប់ធ្វើបច្ចុប្បន្នភាពខ្លួនឯង · ទាញដំណឹងមិនញឹកជាងមួយនាទី', async () => {
        const clock = vi.spyOn(Date, 'now').mockReturnValue(NOW);
        dataState.scanHistory = [item('T1', NOW - ABANDON_AGE_MS + 3 * NOTIFY_HOUR_MS, [{ code: 'T1' }])] as any;
        initNotifications();
        expect((uiState.notifyView as any).packages).toBe(1);
        expect(calls).toHaveLength(1);
        await vi.waitFor(() => expect(uiState.notifyFeedInFlight).toBe(false));
        dataState.scanHistory = [...dataState.scanHistory, item('T2', NOW - ABANDON_AGE_MS + 4 * NOTIFY_HOUR_MS, [{ code: 'T2' }])] as any;
        clock.mockReturnValue(NOW + NOTIFY_FEED_MIN_GAP_MS - 1000);
        notifyPeriodicTick();
        expect([(uiState.notifyView as any).packages, calls.length]).toEqual([2, 1]);
        clock.mockReturnValue(NOW + NOTIFY_FEED_MIN_GAP_MS + 1000);
        notifyPeriodicTick();
        expect(calls).toHaveLength(2);
        await vi.waitFor(() => expect(uiState.notifyFeedInFlight).toBe(false));
    });
});

describe('ផ្ទាំង 🔔 ក្នុង UI ពិត', () => {
    function stubFeed() {
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ items: [] }), { status: 200 }))));
    }

    it('ប៊ូតុង 🔔 ជំនួស «Powered By ZoeW» ក្នុង navbar ➜ ស្លាកនោះរស់នៅក្នុងផ្ទាំងជូនដំណឹង', () => {
        mount(<><AppNavbar /><DrawerBackdrop /><SideDrawer /><NotifyDrawer /></>);
        const navbar = document.querySelector('.app-navbar')!;
        expect(navbar.textContent).not.toContain('Powered By ZoeW');
        expect(document.getElementById('navNotifyBtn')).toBeTruthy();
        expect(document.getElementById('notifyDrawer')!.querySelector('.drawer-foot')!.textContent).toContain('Powered By ZoeW');
    });

    it('badge = កញ្ចប់ជិតដល់ពេលត្រឡប់ + សារមិនទាន់អាន + កំណែថ្មី · បិទផ្ទាំង ➜ សារបានអាន', () => {
        stubFeed();
        dataState.scanHistory = [item('U1', Date.now() - ABANDON_AGE_MS + NOTIFY_HOUR_MS, [{ code: 'U', isClosed: false }, { code: 'V', isClosed: false }])];
        uiState.notifyFeed = [{ id: 'n1', kind: 'maintenance', title: 'ថែទាំ', body: '', points: [], version: '', date: '' }];
        mount(<><AppNavbar /><DrawerBackdrop /><SideDrawer /><NotifyDrawer /></>);
        step(() => { openNotifyDrawer(); });
        expect(document.getElementById('notifyDrawer')!.className).toContain('open');
        expect(document.getElementById('drawerBackdrop')!.className).toContain('open');
        expect(isSideDrawerOpen()).toBe(true);
        step(() => { document.getElementById('notifyExpiryHead')!.click(); });
        expect(document.getElementById('notifyExpiryList')!.children).toHaveLength(1);
        expect(document.getElementById('navNotifyBadge')!.textContent).toBe('3');
        expect(document.querySelector('.notify-new-tag')).toBeTruthy();
        step(() => { showUpdateAvailableBanner(); });
        expect(document.getElementById('navNotifyBadge')!.textContent).toBe('4');
        step(() => { closeSideDrawer(); });
        expect(isSideDrawerOpen()).toBe(false);
        expect(JSON.parse(localStorage.getItem(NOTIFY_SEEN_KEY)!)).toEqual(['n1']);
        expect(document.getElementById('navNotifyBadge')!.textContent).toBe('3');
    });

    it('ផ្ទាំង React និង badge រំលឹកតែកញ្ចប់មិនទាន់ Sign ពី snapshot ដូចគ្នា', () => {
        stubFeed();
        const now = Date.now();
        const createdAt = now - ABANDON_AGE_MS + NOTIFY_HOUR_MS;
        dataState.scanHistory = [
            item('S1', createdAt, [{ code: 'SIGNED', isClosed: false, ztoSignedAt: now - NOTIFY_HOUR_MS }]),
            item('O2', createdAt, [{ code: 'OPEN', isClosed: false }])
        ];
        const before = JSON.stringify(dataState.scanHistory);
        mount(<><AppNavbar /><DrawerBackdrop /><NotifyDrawer /></>);
        step(() => { openNotifyDrawer(); });
        step(() => { document.getElementById('notifyExpiryHead')!.click(); });
        expect(document.getElementById('notifyExpiryList')!.children).toHaveLength(1);
        expect(document.getElementById('notifyExpiryList')!.textContent).toContain(dataState.scanHistory[1].phone);
        expect(document.getElementById('notifyExpiryList')!.textContent).not.toContain(dataState.scanHistory[0].phone);
        expect(document.getElementById('navNotifyBadge')!.textContent).toBe('1');
        expect(JSON.stringify(dataState.scanHistory)).toBe(before);
    });

    it('ផ្ទាំង ២ មិនបើកជាន់គ្នា (ផ្ទៃខាងក្រោយតែមួយ · Back/PTR ឃើញស្រទាប់តែមួយ)', () => {
        stubFeed();
        mount(<><DrawerBackdrop /><SideDrawer /><NotifyDrawer /></>);
        step(() => { openNotifyDrawer(); });
        step(() => { openSideDrawer(); });
        expect(uiState.notifyDrawerOpen).toBe(false);
        expect(uiState.drawerOpen).toBe(true);
        step(() => { openNotifyDrawer(); });
        expect(uiState.drawerOpen).toBe(false);
        expect(uiState.notifyDrawerOpen).toBe(true);
    });

    it('⛔ ចាកចេញ ➜ លេខទូរស័ព្ទក្នុងបញ្ជីជិតដល់ពេលត្រឡប់មិនសល់ក្នុង DOM', () => {
        stubFeed();
        dataState.scanHistory = [item('P1', Date.now() - ABANDON_AGE_MS + NOTIFY_HOUR_MS, [{ code: 'P', isClosed: false }])];
        mount(<><DrawerBackdrop /><NotifyDrawer /></>);
        step(() => { openNotifyDrawer(); });
        step(() => { document.getElementById('notifyExpiryHead')!.click(); });
        const phone = dataState.scanHistory[0].phone;
        expect(document.getElementById('notifyDrawer')!.textContent).toContain(phone);
        step(() => { dataState.scanHistory = []; clearSensitiveModalFields(); });
        expect(document.getElementById('notifyDrawer')!.textContent).not.toContain(phone);
        expect(uiState.notifyDrawerOpen).toBe(false);
    });
});

function trashItem(id: string, deletedAt: number, barcodes: any[], extra: any = {}) {
    return { id, phone: '0' + id.replace(/\D/g, '').padStart(8, '2'), deletedAt, barcodes, trashReason: 'returned', isFromDeletion: false, ...extra };
}

describe('📤 កញ្ចប់ដែលដករួច ៖ ធុងសំរាម «ត្រឡប់» (សំណើម្ចាស់គម្រោង)', () => {
    it('រាប់តែ trashReasonOf() = returned · ដក/យករួច/លុប/កំពុងស្តារ/ចាស់គ្មាន trashReason មិនរាប់ · ថ្មីបំផុតមុន', () => {
        const deleted = [
            trashItem('T1', NOW - 5 * NOTIFY_HOUR_MS, [{ code: 'A', locker: 'L-1' }, { code: 'B' }]),
            trashItem('T2', NOW - 30 * 60 * 1000, [{ code: 'C' }]),
            trashItem('T3', NOW - NOTIFY_HOUR_MS, [{ code: 'D' }], { trashReason: 'remove' }),
            trashItem('T4', NOW - NOTIFY_HOUR_MS, [{ code: 'E' }], { trashReason: 'pickup', isFromDeletion: true }),
            trashItem('T5', NOW - NOTIFY_HOUR_MS, [{ code: 'F' }], { trashReason: 'delete', isFromDeletion: true }),
            trashItem('T6', NOW - NOTIFY_HOUR_MS, [{ code: 'G' }], { restoreClaim: { token: 't', at: NOW } }),
            { id: 'T7', phone: '0999', deletedAt: NOW - NOTIFY_HOUR_MS, barcodes: [{ code: 'H' }], isFromDeletion: false },
            trashItem('T8', NOW - 2 * NOTIFY_HOUR_MS, [{ code: 'I' }], { phone: trashItem('T1', 0, []).phone }),
            null,
            5
        ];
        const view = removedParcelsView(deleted, NOW, false, []);
        expect(view.measurable).toBe(true);
        expect(view.packages).toBe(4);
        expect(view.customers).toBe(2);
        expect(view.unseen).toBe(4);
        expect(view.rows.map((r) => r.key)).toEqual(['T2', 'T8', 'T1']);
        expect(view.rows[2]).toMatchObject({ count: 2, locker: 'L-1', hoursAgo: 5, isNew: true });
        expect(view.rows[0]).toMatchObject({ count: 1, hoursAgo: 0 });
        const seen = removedParcelsView(deleted, NOW, false, ['T1']);
        expect(seen.unseen).toBe(2);
        expect(seen.rows.find((r) => r.key === 'T1')!.isNew).toBe(false);
    });

    it('ទិដ្ឋភាពធុងសំរាមមិនស្រស់ ឬ Database មិនទាន់ភ្ជាប់ ➜ «វាស់មិនបាន» មិនមែន «គ្មាន» ហើយមិនរាប់ចូល badge', () => {
        const deleted = [trashItem('S1', NOW - NOTIFY_HOUR_MS, [{ code: 'S' }])];
        const stale = removedParcelsView(deleted, NOW, true, []);
        expect(stale).toMatchObject({ measurable: false, packages: 0, customers: 0, unseen: 0, rows: [], emptyText: VIEW_NOT_MEASURABLE_NOTICE });
        expect(notifyBadgeCount(nearExpiryView([], NOW, false), [], [], stale)).toBe(0);
        dataState.deletedItems = deleted;
        firebaseState.isDatabaseInitialized = false;
        refreshNotifyRemovedView();
        expect((uiState as any).notifyRemovedView.measurable).toBe(false);
        firebaseState.isDatabaseInitialized = true;
        dbListenerPendingPaths.add(DB_LISTENER_KEY_DELETED);
        refreshNotifyRemovedView();
        expect((uiState as any).notifyRemovedView).toMatchObject({ measurable: false, packages: 0, unseen: 0, emptyText: VIEW_NOT_MEASURABLE_NOTICE });
        dbListenerPendingPaths.clear();
        refreshNotifyRemovedView();
        expect((uiState as any).notifyRemovedView.packages).toBe(1);
        dataState.deletedItems = [];
        refreshNotifyRemovedView();
        expect((uiState as any).notifyRemovedView.emptyText).toBe(NOTIFY_EMPTY_REMOVED_TEXT);
        expect(notifyBadgeCount(nearExpiryView([], NOW, false), [], [], removedParcelsView(deleted, NOW, false, []))).toBe(1);
    });

    it('listener ធុងសំរាមពិត (initDatabaseListeners) ➜ ផ្ទាំងធ្វើបច្ចុប្បន្នភាពភ្លាម មិនរង់ចាំប្រវត្តិ', () => {
        const callbacks: Record<string, (snap: any) => void> = {};
        const saved = { db: firebaseState.db, fb: firebaseState.fb, del: firebaseState.dbRefDeleted };
        try {
            firebaseState.db = {} as any;
            firebaseState.fb = { onValue: (ref: any, cb: any) => { callbacks[ref] = cb; return () => {}; }, off: () => {} } as any;
            firebaseState.dbRefDeleted = 'DEL' as any;
            expect(initDatabaseListeners()).toBe(true);
            const at = Date.now() - NOTIFY_HOUR_MS;
            callbacks.DEL({ val: () => ({ X1: trashItem('X1', at, [{ code: 'X' }, { code: 'Y' }]) }) });
            expect((uiState as any).notifyRemovedView.measurable).toBe(true);
            expect((uiState as any).notifyRemovedView.packages).toBe(2);
        } finally {
            firebaseState.db = saved.db;
            firebaseState.fb = saved.fb;
            firebaseState.dbRefDeleted = saved.del;
        }
    });

    it('UI ពិត ៖ បញ្ជី + ស្លាក «ថ្មី» · badge រាប់កញ្ចប់ដកដែលមិនទាន់មើល · បិទផ្ទាំង ➜ បានមើល', () => {
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ items: [] }), { status: 200 }))));
        dataState.deletedItems = [trashItem('R1', Date.now() - 3 * NOTIFY_HOUR_MS, [{ code: 'R', locker: 'L-9' }, { code: 'S' }])];
        mount(<><AppNavbar /><DrawerBackdrop /><SideDrawer /><NotifyDrawer /></>);
        step(() => { openNotifyDrawer(); });
        step(() => { document.getElementById('notifyRemovedHead')!.click(); });
        const list = document.getElementById('notifyRemovedList')!;
        expect(list.children).toHaveLength(1);
        expect(list.textContent).toContain(dataState.deletedItems[0].phone);
        expect(list.textContent).toContain('L-9');
        expect(list.querySelector('.notify-new-tag')).toBeTruthy();
        expect(document.getElementById('notifyRemovedSummary')!.textContent).toContain('2');
        expect(document.getElementById('navNotifyBadge')!.textContent).toBe('2');
        step(() => { closeSideDrawer(); });
        expect(JSON.parse(localStorage.getItem(NOTIFY_REMOVED_SEEN_KEY)!)).toEqual(['R1']);
        expect(document.getElementById('navNotifyBadge')).toBeNull();
        step(() => { openNotifyDrawer(); });
        expect(document.getElementById('notifyRemovedList')!.querySelector('.notify-new-tag')).toBeNull();
        const row = { phone: '0961234567', locker: '', count: 1, isNew: false };
        step(() => { uiState.notifyRemovedView = { measurable: true, packages: 3, customers: 1, unseen: 0, emptyText: '', rows: [{ ...row, key: 'a', hoursAgo: 0 }, { ...row, key: 'b', hoursAgo: 5 }, { ...row, key: 'c', hoursAgo: -1 }] } as any; });
        expect(Array.from(document.querySelectorAll('#notifyRemovedList .notify-expiry-left'), (el) => el.textContent)).toEqual(['ទើបដក', 'ដកមុន 5 ម៉ោង', '']);
    });

    it('⛔ ចាកចេញ ➜ លេខទូរស័ព្ទក្នុងបញ្ជីកញ្ចប់ដករួចមិនសល់ក្នុង DOM', () => {
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ items: [] }), { status: 200 }))));
        dataState.deletedItems = [trashItem('Q1', Date.now() - NOTIFY_HOUR_MS, [{ code: 'Q' }])];
        mount(<><DrawerBackdrop /><NotifyDrawer /></>);
        step(() => { openNotifyDrawer(); });
        step(() => { document.getElementById('notifyRemovedHead')!.click(); });
        const phone = dataState.deletedItems[0].phone;
        expect(document.getElementById('notifyDrawer')!.textContent).toContain(phone);
        step(() => { dataState.deletedItems = []; clearSensitiveModalFields(); });
        expect(document.getElementById('notifyDrawer')!.textContent).not.toContain(phone);
        expect((uiState as any).notifyRemovedView).toBeNull();
    });
});


it.each([[false, 0], [true, NaN], [true, Infinity]])('រំលឹក៖ history ស្រស់ ប៉ុន្តែម៉ោងមិនទាន់ទុកចិត្ត %s/%s មិនអះអាងថាវាស់បាន', (trusted, offset) => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW + 9 * DAY);
    dataState.scanHistory = [item('CLOCK1', NOW - ABANDON_AGE_MS + NOTIFY_HOUR_MS, [{ code: 'CLOCK1', isClosed: false }])] as any;
    firebaseState.serverClockTrusted = trusted as boolean;
    firebaseState.serverTimeOffsetMs = offset as number;
    refreshNotifyView();
    expect(uiState.notifyView).toMatchObject({ measurable: false, packages: 0, customers: 0, rows: [], emptyText: VIEW_NOT_MEASURABLE_NOTICE });
    firebaseState.serverClockTrusted = true;
    firebaseState.serverTimeOffsetMs = -9 * DAY;
    refreshNotifyView();
    expect(uiState.notifyView).toEqual(nearExpiryView(dataState.scanHistory, NOW, false));
    expect(uiState.notifyView!.packages).toBe(1);
});


describe('ភាពស្រស់នៃផ្ទាំងជូនដំណឹងពេល listener ដាច់', () => {
    it.each([DB_LISTENER_KEY_HISTORY, DB_LISTENER_KEY_DELETED])('ផ្ទាំងដែលបើករួចបង្ហាញវាស់មិនបានភ្លាមសម្រាប់ %s', (key) => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const view = { measurable: true, packages: 2, customers: 1, rows: [], emptyText: '', unseen: 2 };
        uiState.notifyView = { ...view };
        uiState.notifyRemovedView = { ...view };
        uiState.notifyDrawerOpen = true;
        mount(<><AppNavbar /><NotifyDrawer /></>);
        const unaffected = key === DB_LISTENER_KEY_HISTORY ? uiState.notifyRemovedView : uiState.notifyView;
        try {
            step(() => { handleDbListenerError(new Error('permission_denied'), key); });
            const failed = key === DB_LISTENER_KEY_HISTORY ? uiState.notifyView : uiState.notifyRemovedView;
            expect(failed).toMatchObject({ measurable: false, packages: 0, customers: 0, rows: [], emptyText: VIEW_NOT_MEASURABLE_NOTICE });
            const head = document.getElementById(key === DB_LISTENER_KEY_HISTORY ? 'notifyExpiryHead' : 'notifyRemovedHead')!;
            expect(head.querySelector('.notify-group-count')!.textContent).toBe('—');
            expect(key === DB_LISTENER_KEY_HISTORY ? uiState.notifyRemovedView : uiState.notifyView).toBe(unaffected);
            const identity = failed;
            step(() => { handleDbListenerError(new Error('permission_denied'), key); });
            expect(key === DB_LISTENER_KEY_HISTORY ? uiState.notifyView : uiState.notifyRemovedView).toBe(identity);
        } finally {
            clearDbListenerRecovery();
            firebaseState.dbListenersFailed = false;
            firebaseState.dbListenerOutageNoticeShown = false;
        }
    });
});


it('ភ្ជាប់ listener ឡើងវិញលាក់ចំនួនចាស់រហូត snapshot នីមួយៗមកដល់', () => {
    const saved = { db: firebaseState.db, fb: firebaseState.fb, history: firebaseState.dbRefHistory, deleted: firebaseState.dbRefDeleted };
    const callbacks: Record<string, (snapshot: any) => void> = {};
    vi.useFakeTimers();
    try {
        firebaseState.db = {} as any;
        firebaseState.fb = { onValue: (ref: any, cb: any) => { callbacks[ref] = cb; return () => {}; }, off: () => {} } as any;
        firebaseState.dbRefHistory = 'HISTORY' as any;
        firebaseState.dbRefDeleted = 'DELETED' as any;
        uiState.notifyView = { measurable: true, packages: 3, customers: 1, rows: [], emptyText: '' };
        uiState.notifyRemovedView = { measurable: true, packages: 2, customers: 1, unseen: 2, rows: [], emptyText: '' };
        mount(<NotifyDrawer />);
        step(() => { initDatabaseListeners(); });
        expect(uiState.notifyView!.measurable).toBe(false);
        expect(uiState.notifyRemovedView!.measurable).toBe(false);
        step(() => { callbacks.DELETED({ val: () => null }); });
        expect(uiState.notifyRemovedView).toMatchObject({ measurable: true, packages: 0 });
        expect(uiState.notifyView!.measurable).toBe(false);
        step(() => { callbacks.HISTORY({ val: () => null }); vi.advanceTimersByTime(120); });
        expect(uiState.notifyView).toMatchObject({ measurable: true, packages: 0 });
        expect(uiState.notifyRemovedView).toMatchObject({ measurable: true, packages: 0 });
    } finally {
        clearDbListenerRecovery();
        firebaseState.db = saved.db;
        firebaseState.fb = saved.fb;
        firebaseState.dbRefHistory = saved.history;
        firebaseState.dbRefDeleted = saved.deleted;
        vi.clearAllTimers();
        vi.useRealTimers();
    }
});
