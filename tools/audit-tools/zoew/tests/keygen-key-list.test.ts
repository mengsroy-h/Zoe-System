import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountKeygenPage } from './helpers/keygen-page';

const NOW = Date.UTC(2026, 8, 20, 5);
const DAY = 86400000;
let ctx: any;
let run: (code: string) => any;
const row = (id: string, expiresAt: number | null, changes: any = {}) => ({ id, note: 'note-' + id, scope: 'ZOE', paths: ['ZOE'], revoked: false, expiresAt, maxDevices: 1,
    seatDevices: [], inconsistent: false, ...changes, perApp: { ZOE: { revoked: changes.revoked === true, expiresAt, ...(changes.secure ? { seatProtocol: 2 } : {}) } } });
const chips = () => Object.fromEntries([...document.querySelectorAll('#keyFilterBar [data-filter]')].map((chip) => [chip.getAttribute('data-filter'), chip.querySelector('span')!.textContent]));
const chosen = () => [...document.querySelectorAll('#keyFilterBar [data-filter]')].filter((chip) => chip.classList.contains('on') || chip.getAttribute('aria-pressed') === 'true')
    .map((chip) => [chip.getAttribute('data-filter'), chip.classList.contains('on'), chip.getAttribute('aria-pressed')]);
const shown = () => [...document.querySelectorAll('#keyListBody .kg-item code')].map((el) => el.textContent);

beforeEach(() => {
    (window as any).ZoeLicense = { getServerNow: () => NOW, getServerTimeOffset: () => 40, syncServerTime: vi.fn(async () => true), getTrustedServerNow: () => NOW };
    ({ ctx, run } = mountKeygenPage());
    ctx.rows = [row('GOOD', NOW + 90 * DAY), row('SOON', NOW + 2 * DAY), row('PAST', NOW - DAY), row('CLOSED', NOW + 90 * DAY, { revoked: true }), row('SEATS', NOW - DAY, { secure: true })];
    run('keyListCache = rows; renderKeyList();');
});
afterEach(() => { delete (window as any).ZoeLicense; document.body.innerHTML = ''; });

describe('KeyGen ៖ បញ្ជី Key', () => {
    it('ចំនួនលើតម្រងរាប់ Key តាមស្ថានភាពពិត ៖ Key ជិតផុតនៅតែសកម្ម ហើយ Key ឧបករណ៍សុវត្ថិភាពមិនចូលតម្រងណា', () => {
        expect(run('KG_SOON_MS')).toBeGreaterThan(2 * DAY);
        expect(chips()).toEqual({ all: '៥', active: '២', soon: '១', off: '២' });
        expect(chosen()).toEqual([['all', true, 'true']]);
        expect(shown()).toEqual(['GOOD', 'SOON', 'PAST', 'CLOSED', 'SEATS']);
    });

    it.each([['active', ['GOOD', 'SOON']], ['soon', ['SOON']], ['off', ['PAST', 'CLOSED']], ['all', ['GOOD', 'SOON', 'PAST', 'CLOSED', 'SEATS']]])('តម្រង «%s» បង្ហាញតែ Key ក្នុងក្រុមនោះ ហើយប៊ូតុងតែមួយសម្គាល់ថាជ្រើស', (filter, ids) => {
        run(`setKeyFilter('off'); setKeyFilter('${filter}');`);
        expect(shown()).toEqual(ids);
        expect(chosen()).toEqual([[filter, true, 'true']]);
        expect([...document.querySelectorAll('#keyFilterBar [aria-pressed="false"]')]).toHaveLength(3);
    });

    it('Key ដែល Server សុវត្ថិភាពគ្រប់គ្រង ➜ មិនបង្ហាញថាផុត ឬសកម្មតាមបញ្ជីចាស់', () => {
        const item = [...document.querySelectorAll('#keyListBody .kg-item')].find((el) => el.querySelector('code')!.textContent === 'SEATS')!;
        expect(item.querySelector('.badge-expired')).toBeNull();
        expect(item.querySelector('.badge-active')).toBeNull();
        expect(item.querySelector('[data-action="secure-inventory"]')).not.toBeNull();
    });
});

describe('KeyGen ៖ អ្នកស្តាប់ការតភ្ជាប់ និងម៉ោង Server', () => {
    const listeners: Record<string, { next: (snap: any) => void }> = {};
    const off = vi.fn();
    const send = (path: string, value: unknown) => listeners[path].next({ val: () => value });
    beforeEach(() => {
        off.mockReset();
        ctx.sdk = { off, onValue: (ref: any, next: any) => { listeners[ref.path] = { next }; return () => {}; } };
        run("db = {}; fb = sdk; dbRefConnected = { path: 'connected' }; dbRefServerTimeOffset = { path: 'offset' }; auth = null;");
    });

    it('offset 0 មុនភ្ជាប់មិនមែនម៉ោង Server ៖ រង់ចាំដល់ភ្ជាប់ពិតទើបយកម៉ោង ហើយដាស់អ្នករង់ចាំ', async () => {
        const woken = vi.fn();
        ctx.woken = woken;
        run('serverTimeSyncWaiters = [woken]; attachInfoListeners();');
        send('offset', 0);
        expect((window as any).ZoeLicense.syncServerTime).not.toHaveBeenCalled();
        send('connected', true);
        send('offset', 0);
        await vi.waitFor(() => expect(woken).toHaveBeenCalledOnce());
        expect(run('[serverTimeSynced, serverTimeOffsetMs].join()')).toBe('true,40');
        run('clearReconnectWatchdog();');
    });

    it('ដោះអ្នកស្តាប់របស់ Config ចាស់ ➜ off ទាំងពីរ ហើយចម្លើយយឺតមិនប្រែថា «ភ្ជាប់»', () => {
        run('attachInfoListeners();');
        off.mockReset();
        run('detachInfoListeners();');
        expect(off.mock.calls.map(([ref]) => ref.path)).toEqual(['connected', 'offset']);
        send('connected', true);
        expect(run('isDatabaseConnected')).toBe(false);
        expect(run('hasEverConnectedToDatabase')).toBe(false);
    });
});
