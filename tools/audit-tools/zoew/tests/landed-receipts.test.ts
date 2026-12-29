/**
 * 🧾 `settleLandedReceipts()` ៖ ការស្តារ ឬ «លុបប្រវត្តិ» ចប់លើ Server ហើយ តែទូរស័ព្ទដាច់មុនលុបបង្កាន់ដៃ ➜ នាទីបន្ទាប់ App លុបបង្កាន់ដៃរបស់ខ្លួន។
 *    ⛔ បង្កាន់ដៃជាភស្តុតាងថាការងារចប់ ➜ មិនប៉ះពេលជួរនៅ ការងារកំពុងរត់ ការកត់ «យករួច» នៅរង់ចាំវា ឬបង្កាន់ដៃរបស់ការងារផ្សេង។
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_HISTORY, dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { liveShopScope } from '../../../../ZoeW/src/core/shop-scope';
import { PICKUP_JOURNAL_V2_PREFIX, pickupPendingSummary } from '../../../../ZoeW/src/domain/pickup';
import { noteClearReceipt, storedClearReceipts } from '../../../../ZoeW/src/features/clear-history';
import { settleLandedReceipts } from '../../../../ZoeW/src/features/landed-receipts';
import { restoreInFlight, saveRestoreClaim, storedRestoreClaims } from '../../../../ZoeW/src/features/restore';
import { acceptFixtureSession, configureFixtureBackend } from './helpers/accepted-session';
import { activeRestoreClaims } from '../../../../ZoeW/src/domain/restore-claim';

const ID = 'id_1758000000001_aaaa1';
const server = new Map<string, unknown>(), asked: string[] = [], during = new Map<string, () => void>();
let refused = '';

type Kind = { root: string; receipts: string; view: 'deletedItems' | 'scanHistory'; listener: string; note: (token: string) => void; noted: () => { token?: string } | undefined; busy: (on: boolean) => void };
const KINDS: Record<string, Kind> = {
    'ការស្តារ': { root: 'zoew_recently_deleted_cod_dod', receipts: 'zoew_restore_finalizations', view: 'deletedItems', listener: DB_LISTENER_KEY_DELETED,
        note: (token) => saveRestoreClaim(ID, { token, targetId: ID, finals: [5], spent: true }), noted: () => storedRestoreClaims()[ID], busy: (on) => { if (on) restoreInFlight.add(ID); else restoreInFlight.delete(ID); } },
    'លុបប្រវត្តិ': { root: 'zoew_scan_history_cod_dod', receipts: 'zoew_clear_history_finalizations', view: 'scanHistory', listener: DB_LISTENER_KEY_HISTORY,
        note: (token) => noteClearReceipt(ID, token), noted: () => storedClearReceipts()[ID], busy: (on) => { dataState.clearHistoryInFlight = on; } }
} as any;

beforeEach(() => {
    appLocalStore.clear();
    server.clear(); asked.length = 0; during.clear(); refused = '';
    configureFixtureBackend('landed');
    const read = (path: string) => {
        asked.push(path); during.get(path)?.();
        if (refused && path.startsWith(refused)) throw new Error('unavailable');
        return server.get(path) ?? null;
    };
    Object.assign(firebaseState, {
        db: { app: { options: { databaseURL: firebaseState.firebaseConfig.databaseURL } } }, auth: { currentUser: { uid: 'u1' } }, sessionExpiryCheck: 'live', serverClockTrusted: true, isDatabaseConnected: true, isDatabaseInitialized: true,
        fb: {
            ref: (_db: unknown, path: string) => ({ path }),
            get: async ({ path }: { path: string }) => { const value = read(path); return { exists: () => value !== null, val: () => value }; },
            runTransaction: async ({ path }: { path: string }, change: (value: unknown) => unknown) => {
                asked.push('tx ' + path);
                const next = change(server.get(path) ?? null);
                if (next === null) server.delete(path); else if (next !== undefined) server.set(path, next);
                return { committed: next !== undefined };
            }
        }
    });
    acceptFixtureSession();
    dataState.deletedItems = []; dataState.scanHistory = [];
});
afterEach(() => {
    for (const kind of Object.values(KINDS)) { kind.busy(false); dbListenerFailedPaths.delete(kind.listener); dbListenerPendingPaths.delete('other'); }
    activeRestoreClaims.clear();
    dataState.deletedItems = []; dataState.scanHistory = [];
    Object.assign(firebaseState, { db: null, fb: null, auth: null, sessionExpiryCheck: '', serverClockTrusted: false, isDatabaseConnected: false, isDatabaseInitialized: false });
});

describe.each(Object.keys(KINDS))('%s', (name) => {
    const kind = KINDS[name], receipt = `${kind.receipts}/${ID}`, row = `${kind.root}/${ID}`;
    const owe = (token = 'mine') => { kind.note('mine'); server.set(receipt, { token, targetId: ID, finalizedAt: 5 }); };
    const kept = () => { expect(server.has(receipt)).toBe(true); expect(kind.noted()?.token).toBe('mine'); };

    it('ជួរចេញហើយ ➜ លុបបង្កាន់ដៃលើ Server និងក្នុងទូរស័ព្ទ', async () => {
        owe();
        await settleLandedReceipts();
        expect(server.has(receipt)).toBe(false);
        expect(kind.noted()).toBeUndefined();
    });

    it('គ្មានអ្វីជំពាក់ ➜ មិនសួរ Server', async () => {
        await settleLandedReceipts();
        expect(asked).toEqual([]);
    });

    it.each<[string, () => void]>([
        ['ជួរនៅលើអេក្រង់', () => { dataState[kind.view] = [{ id: ID }]; }],
        ['បញ្ជីលើអេក្រង់មិនទាន់ថ្មី', () => { dbListenerFailedPaths.add(kind.listener); }],
        ['បញ្ជីណាមួយកំពុងមក', () => { dbListenerPendingPaths.add('other'); }],
        ['ការសរសេរមិនទាន់ចប់', () => { firebaseState.db.recoveryState = () => ({ blocked: 0, recovering: false, pending: 1 }); }],
        ['ការងារដដែលកំពុងរត់', () => kind.busy(true)],
        ['មិនទាន់ផ្ទៀងគណនី', () => { firebaseState.sessionExpiryCheck = 'checking'; }],
        ['ហាងផ្សេង', () => { firebaseState.db.app.options.databaseURL = 'https://other.firebaseio.com'; }],
        ['App កំពុងបើកការភ្ជាប់', () => { firebaseState.isInitializingFirebase = true; }]
    ])('%s ➜ ទុកដដែល មិនសួរ Server', async (_why, set) => {
        owe();
        set();
        await settleLandedReceipts();
        firebaseState.isInitializingFirebase = false;
        firebaseState.db.app.options.databaseURL = firebaseState.firebaseConfig.databaseURL;
        expect(asked).toEqual([]);
        kept();
    });

    it('ជួរនៅលើ Server ទោះអេក្រង់មិនបង្ហាញ ➜ ទុកដដែល', async () => {
        owe();
        server.set(row, { id: ID });
        await settleLandedReceipts();
        kept();
    });

    it.each([kind.root, kind.receipts])('Server មិនឆ្លើយ (%s) ➜ ទុកដដែល ហើយលើកក្រោយលុប', async (root) => {
        owe();
        refused = root;
        await settleLandedReceipts();
        kept();
        refused = '';
        await settleLandedReceipts();
        expect(server.has(receipt)).toBe(false);
        expect(kind.noted()).toBeUndefined();
    });

    it('បង្កាន់ដៃរបស់ការងារផ្សេង ➜ មិនប៉ះលើ Server', async () => {
        owe('another');
        await settleLandedReceipts();
        expect(server.has(receipt)).toBe(true);
        expect(kind.noted()).toBeUndefined();
    });

    it('គ្មានបង្កាន់ដៃលើ Server ➜ មិនផ្ញើការលុប (Server បដិសេធការលុបអ្វីដែលគ្មាន) · កំណត់ចំណាំចេញ', async () => {
        kind.note('mine');
        await settleLandedReceipts();
        expect(asked.filter((path) => path.startsWith('tx '))).toEqual([]);
        expect(kind.noted()).toBeUndefined();
    });

    it('កំណត់ចំណាំខូច ➜ មិនសួរ Server', async () => {
        kind.note('mine');
        const key = Array.from({ length: appLocalStore.length }, (_, index) => appLocalStore.key(index)!).find((name) => name.endsWith('_v1') && (appLocalStore.getItem(name) || '').includes(ID))!, notes = JSON.parse(appLocalStore.getItem(key)!);
        appLocalStore.setItem(key, JSON.stringify({ [ID]: { ...notes[ID], token: undefined }, 'a/b': notes[ID] }));
        await settleLandedReceipts();
        expect(asked).toEqual([]);
    });

    it.each(['mine', 'another'])('ប្តូរគណនីពេលកំពុងសួរ (បង្កាន់ដៃ %s) ➜ មិនលុប', async (token) => {
        owe(token);
        during.set(receipt, () => { firebaseState.authGeneration++; });
        await settleLandedReceipts();
        kept();
    });

    it('ហៅពីរដងព្រមគ្នា ➜ សួរ Server ម្តង', async () => {
        owe();
        await Promise.all([settleLandedReceipts(), settleLandedReceipts()]);
        expect(asked.filter((path) => path === row)).toHaveLength(1);
    });

    it('ការងារថ្មីលើ id ដដែលចាប់ផ្តើមពេលកំពុងសួរ ➜ ទុកកំណត់ចំណាំថ្មី', async () => {
        owe();
        during.set(receipt, () => kind.note('newer'));
        await settleLandedReceipts();
        expect(kind.noted()?.token).toBe('newer');
    });
});

describe('ការស្តារ ៖ ភស្តុតាងដែល «យករួច» ត្រូវការ', () => {
    const receipt = 'zoew_restore_finalizations/' + ID, stored = () => storedRestoreClaims()[ID];
    beforeEach(() => { saveRestoreClaim(ID, { token: 'mine', targetId: ID, finals: [5], spent: true }); server.set(receipt, { token: 'mine', targetId: ID, finalizedAt: 5 }); });
    const entry = (more: object) => appLocalStore.setItem(PICKUP_JOURNAL_V2_PREFIX + 'pk1', JSON.stringify({ id: 'pk1', protocol: 2, date: '2026-09-20', keys: ['C1'], scope: liveShopScope(), uid: 'u1', ...more }));

    it('ការកត់ «យករួច» នៅរង់ចាំបង្កាន់ដៃនេះ ➜ ទុកដដែល', async () => {
        entry({ protocol: 3, kind: 'restore', stage: 'started', owner: 'phone', locked: true, item: ID, at: 5, pickupResetEpoch: 0, allowedAddKeys: [], restorePlan: { v: 1, phone: '0960001111', phoneKey: '0960001111', targets: [],
            finalization: { token: 'mine', targetId: ID, finalizedAt: 5 }, consumption: { v: 1, kind: 'restore', sourceId: ID, targetId: ID, token: 'mine', generation: 1, deletedAt: 1, rowBirth: 1, actorUid: 'u1', scope: liveShopScope() } } });
        expect(pickupPendingSummary().reasons, 'ការកត់ត្រូវមានទម្រង់ត្រឹមត្រូវ').toEqual(['recovery-pending']);
        await settleLandedReceipts();
        expect(server.has(receipt)).toBe(true);
        expect(stored()?.token).toBe('mine');
    });

    it('អានការកត់ «យករួច» មិនបាន ➜ ទុកដដែល', async () => {
        appLocalStore.setItem(PICKUP_JOURNAL_V2_PREFIX + 'pk1', '{');
        await settleLandedReceipts();
        expect(server.has(receipt)).toBe(true);
        expect(stored()?.token).toBe('mine');
    });

    it('ការកត់ «យករួច» របស់កញ្ចប់ផ្សេង ➜ មិនរាំង', async () => {
        entry({});
        await settleLandedReceipts();
        expect(server.has(receipt)).toBe(false);
        expect(stored()).toBeUndefined();
    });

    it('បង្កាន់ដៃដែលទូរស័ព្ទនេះមិនបានផ្ញើ ➜ មិនប៉ះលើ Server', async () => {
        server.set(receipt, { token: 'mine', targetId: ID, finalizedAt: 6 });
        await settleLandedReceipts();
        expect(server.has(receipt)).toBe(true);
        expect(stored()).toBeUndefined();
    });

    it('ការស្តារមិនទាន់ដល់ជំហានចុងក្រោយ ➜ មិនមានបង្កាន់ដៃត្រូវសួរ · កំណត់ចំណាំចេញ', async () => {
        saveRestoreClaim(ID, null);
        saveRestoreClaim(ID, { token: 'mine', targetId: ID });
        activeRestoreClaims.set(ID, { token: 'mine', targetId: ID });
        await settleLandedReceipts();
        expect(asked).toEqual(['zoew_recently_deleted_cod_dod/' + ID]);
        expect(server.has(receipt)).toBe(true);
        expect(stored()).toBeUndefined();
        expect(activeRestoreClaims.has(ID)).toBe(false);
    });

    it('ការស្តារថ្មីលើ id ដដែលកំពុងរត់ ➜ មិនលុបការចងចាំរបស់វា', async () => {
        activeRestoreClaims.set(ID, { token: 'newer', targetId: ID });
        await settleLandedReceipts();
        expect(activeRestoreClaims.get(ID)?.token).toBe('newer');
    });

    it('អ្នកប្រើចុចស្តារពេលកំពុងសួរ ➜ ទុកកំណត់ចំណាំ', async () => {
        server.delete(receipt);
        during.set(receipt, () => { restoreInFlight.add(ID); });
        await settleLandedReceipts();
        expect(stored()?.token).toBe('mine');
    });
});
