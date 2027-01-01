/** ⛔ ការពិនិត្យ «យករួច» រៀងរាល់នាទី មិនដើរលើបញ្ជីទាំងមូលម្តងទៀតទេ ពេលគ្មានអ្វីប្តូរ ៖ ហាងធំលើទូរស័ព្ទយឺតមិនត្រូវគាំងរាល់នាទី។ */
import { beforeEach, expect, it, vi } from 'vitest';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import { PICKUP_HEAL_CONFIRM_MS, healPickupMismatches } from '../../../../ZoeW/src/features/pickup-self-heal';

const look = vi.hoisted(() => ({ walks: 0, found: [] as any[], settled: [] as string[] }));
vi.mock('../../../../ZoeW/src/domain/pickup-heal', () => ({
    findPickupMismatches: () => { look.walks++; return look.found; },
    settlePickupCopies: async (day: string) => { look.settled.push(day); return true; }
}));
vi.mock('../../../../ZoeW/src/services/db-listeners', () => ({}));
vi.mock('../../../../ZoeW/src/services/listener-health', async (original) => ({ ...(await original<any>()), anyDbListenerViewIsStale: () => false }));
vi.mock('../../../../ZoeW/src/core/clock', async (load) => ({ ...(await load<any>()), cleanupClockIsTrustworthy: () => true }));
vi.mock('../../../../ZoeW/src/core/session-verification', async (load) => ({ ...(await load<any>()), sessionVerificationRequired: () => false }));
vi.mock('../../../../ZoeW/src/core/shop-scope', async (load) => ({ ...(await load<any>()), shopScopePending: () => false, liveShopScope: () => 'shop-a' }));

const VIEWS = ['scanHistory', 'deletedItems', 'dailyPickupData', 'dailyCollectedData'] as const;
const replace = (view: typeof VIEWS[number]) => { (dataState as any)[view] = Array.isArray(dataState[view]) ? [] : {}; };
beforeEach(() => {
    look.walks = 0; look.found = []; look.settled = [];
    Object.assign(firebaseState, { db: {}, isDatabaseConnected: true });
    VIEWS.forEach(replace);
});

it('ទិន្នន័យត្រូវ ហើយមិនប្តូរ ➜ ដើរតែម្តង', async () => {
    for (let minute = 0; minute < 30; minute++) await healPickupMismatches(minute * 60000);
    expect(look.walks).toBe(1);
});

it.each(VIEWS)('%s ថ្មីពី Server ➜ ពិនិត្យម្តងទៀត', async (view) => {
    await healPickupMismatches(0);
    replace(view);
    await healPickupMismatches(60000);
    await healPickupMismatches(120000);
    expect(look.walks).toBe(2);
});

it('ឃើញខុស ➜ ពិនិត្យរាល់នាទី ហើយកែពេលខុសជាប់គ្នា ៥ នាទី ទោះទិន្នន័យមិនប្តូរ', async () => {
    look.found = [{ id: 'r1', inTrash: false, day: '2026-09-20', keys: ['C1'], owed: 'x' }];
    for (let at = 0; at < PICKUP_HEAL_CONFIRM_MS; at += 60000) await healPickupMismatches(at);
    expect(look.settled).toEqual([]);
    await healPickupMismatches(PICKUP_HEAL_CONFIRM_MS);
    expect(look.settled).toEqual(['2026-09-20']);
    expect(look.walks).toBe(6);
});
