import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountKeygenPage } from './helpers/keygen-page';

// ZoeKeyGen ៖ អ្វីដែលអ្នកលក់ឃើញ និងចុចលើទំព័រដើម · បញ្ជីហាង · បញ្ជី Key · ប្រអប់ថ្ងៃ ៖ កូដពិតទាំងមូល រួមទាំងកូដពេលបើកទំព័រ
const NOW = Date.UTC(2026, 8, 20, 5), MIN = 60000, DAY = 86400000;
const ORIGIN = 'https://synthetic-shop.supabase.co';
const iso = (ms: number) => new Date(ms).toISOString();
const date = (ms: number) => new Date(ms).toLocaleDateString('km-KH', { timeZone: 'Asia/Phnom_Penh' });
const el = (id: string) => document.getElementById(id) as any;
const text = (id: string) => (el(id).textContent || '').trim();
const click = (target: Element) => target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const hidden = (id: string) => el(id).classList.contains('hidden');
const tab = () => [...el('appContainer').classList].filter((name: string) => name.startsWith('kg-tab-'));
const opened = () => [...document.querySelectorAll('.modal.active')].map((modal) => modal.id);
const rows = (id: string) => [...el(id).querySelectorAll('.kg-attn')].map((row: any) => {
    const button = row.querySelector('button').dataset;
    return [row.querySelector('b').textContent, row.querySelector('.kg-attn-text > span').textContent, button.kgKind, button.kgId, button.kgDo];
});
const attention = (id: string) => el('kgAttentionList').querySelector(`button[data-kg-id="${id}"]`);
const cards = () => [...el('sbTenantListBody').querySelectorAll('[data-tenant-card]')].map((card: any) => card.dataset.tenantCard);
const card = (id: string) => el('sbTenantListBody').querySelector(`[data-tenant-card="${id}"]`);
const shopButton = (id: string, action: string, user = '') => el('sbTenantListBody').querySelector(`button[data-tenant-id="${id}"][data-action="${action}"]${user ? `[data-username="${user}"]` : ''}`);
const input = (id: string, value: string) => { el(id).value = value; el(id).dispatchEvent(new Event('input', { bubbles: true })); };
const shop = (id: string, name: string, branch: string, until: number, revoked = false) => ({ id, name, branch_code: branch, expires_at: iso(until), revoked });
const key = (id: string, until: number, changes: any = {}) => ({ id, note: 'note-' + id, scope: 'ZOE', paths: ['ZOE'], revoked: false, expiresAt: until, maxDevices: 1, seatDevices: [], inconsistent: false,
    ...changes, perApp: { ZOE: { revoked: changes.revoked === true, expiresAt: until, ...(changes.secure ? { seatProtocol: 2 } : {}) } } });
const policy = (id: string, branch: string) => ({ mode: 'palm', scope: ORIGIN + '#' + id, branch, epoch: 1, valid: true, changedAt: NOW - DAY, changedBy: 'seller' });

let ctx: any, run: (code: string) => any, start: () => () => void, stop: () => void;
const intervals: Array<[() => void, number]> = [];
const toasts = () => [...el('toastContainer').children].map((toast: any) => toast.textContent);

beforeEach(() => {
    intervals.length = 0;
    (window as any).ZoeLicense = { getServerNow: () => NOW, getTrustedServerNow: () => NOW, getServerTimeGeneration: () => 1, getServerTimeOffset: () => 0, syncServerTime: vi.fn(async () => true) };
    ({ ctx, run, start } = mountKeygenPage({ setInterval: (fn: () => void, ms: number) => intervals.push([fn, ms]) }));
    ctx.saved = {
        shops: [shop('t-live', 'ហាងក', 'AAA', NOW + 90 * DAY), shop('t-soon', 'ហាងខ', 'BBB', NOW + 2 * DAY), shop('t-past', 'ហាងគ', 'CCC', NOW - 3 * DAY),
            shop('t-shut', 'ហាងឃ', 'DDD', NOW - DAY, true), shop('t-unset', 'ហាងង', 'EEE', NOW + 60 * DAY)],
        members: [{ tenant_id: 't-live', user_id: 'u1', username: 'dara', role: 'owner' }, { tenant_id: 't-soon', user_id: 'u3', username: 'sophea', role: 'owner' }],
        devices: [{ tenant_id: 't-live', user_id: 'u1', model: 'iPhone 17', platform: 'iOS', serial: 'S1', last_seen: iso(NOW - MIN) },
            { tenant_id: 't-live', user_id: 'u9', model: '', platform: 'Android', serial: 'S2', last_seen: iso(NOW - 2 * DAY) },
            { tenant_id: 't-soon', user_id: 'u3', model: 'Pixel', platform: 'Android', serial: 'S3', last_seen: iso(NOW - 5 * 60 * MIN) }],
        policies: { 't-live': policy('t-live', 'AAA'), 't-soon': policy('t-soon', 'BBB'), 't-past': policy('t-past', 'CCC'), 't-shut': policy('t-shut', 'DDD') },
        keys: [key('KEYFAR', NOW + 90 * DAY), key('KEYSOON', NOW + 5 * DAY), key('KEYSAFE', NOW + DAY, { secure: true, secureIssued: true }), key('KEYOFF', NOW - DAY)]
    };
    stop = start();
    run('closeModal("pinSetupModal")');
});
afterEach(() => {
    stop();
    delete (window as any).ZoeLicense;
    document.body.innerHTML = '';
    document.documentElement.className = '';
    vi.restoreAllMocks();
});

const signIn = (admin = true) => run(`
    auth = { currentUser: { uid: 'seller', email: 'seller@example.com' }, app: { options: { databaseURL: 'https://license.example.com' } } };
    isSignedInUiActive = true; authButtonIsLoggedIn = true; keygenLastActivityAt = sbAdminLastUseAt = keygenIdleStamp();
    ${admin ? `sbAdminSession = { url: '${ORIGIN}', key: 'publishable', operation: captureSensitiveSession(true) };
    sbTenantCache = saved.shops; sbMemberCache = saved.members; sbDeviceCache = saved.devices; sbPolicyCache = saved.policies; sbPolicyReadFailed = false;` : ''}
    keyListCache = saved.keys;
    renderKeyList(); renderSbTenantList();`);
// ពាក្យបញ្ជាទៅ Supabase និងការអានឡើងវិញ ៖ កត់ទុកតែប៉ុណ្ណោះ (ផ្លូវពិតវាស់ដោយ `keygen-supabase-admin-test`)
const recordRpc = () => {
    const sent: any[] = [];
    ctx.record = async (_session: unknown, name: string, args: any) => { sent.push([name, args]); return { ok: true, body: [] }; };
    run('sbAdminRpc = record; sbAdminRefresh = async () => {};');
    return sent;
};

describe('ទំព័រដើម', () => {
    it('ហាងជិតផុត · Key ជិតផុត · ហាងដែលមិនទាន់កំណត់ការស្តារ ➜ រាយតាមអ្វីផុតមុន · ហាងបិទ និង Key ផុតរួចមិនរំខាន', () => {
        signIn();
        expect([text('kgHomeShopText'), text('kgHomeKeyText'), text('kgHomeLiveText'), hidden('kgHomeLiveText'), hidden('kgLiveCard')])
            .toEqual(['៥ ហាង · ៣ សកម្ម', '៤ Key · អតិថិជន Firebase · ១ មិនទាន់ផ្ទៀង', '១ ហាងកំពុងប្រើឥឡូវ', false, false]);
        expect(rows('kgAttentionList')).toEqual([
            ['ហាងគ', 'ផុតកំណត់ ៣ ថ្ងៃមុន (' + date(NOW - 3 * DAY) + ')', 'shop', 't-past', 'sb-extend'],
            ['ហាងខ', 'ផុតក្នុង ២ ថ្ងៃ (' + date(NOW + 2 * DAY) + ')', 'shop', 't-soon', 'sb-extend'],
            ['Key · note-KEYSOON', 'ផុតក្នុង ៥ ថ្ងៃ (' + date(NOW + 5 * DAY) + ')', 'key', 'KEYSOON', 'extend'],
            ['ហាងង', 'ការស្តារ ៖ ⚠️ មិនទាន់កំណត់', 'shop', 't-unset', 'sb-restore']
        ]);
        expect(rows('kgLiveList')).toEqual([['ហាងក', '១ ឧបករណ៍ · dara (iPhone 17)', 'shop', 't-live', 'sb-open']]);
    });

    it('ហាងមាន ៤ ឧបករណ៍កំពុងប្រើ ➜ ចំនួនពេញ · ៣ ឈ្មោះដំបូង · អ្នកប្រើដែលអានមិនឃើញមិនបង្កើតឈ្មោះ', () => {
        ctx.saved.devices = ['u1', 'u9', 'u3', 'u1'].map((user, i) => ({ tenant_id: 't-live', user_id: user, model: i ? '' : 'iPhone 17', serial: 'S' + i, last_seen: iso(NOW - i * MIN) }));
        signIn();
        expect(rows('kgLiveList').map((row) => row[1])).toEqual(['៤ ឧបករណ៍ · dara (iPhone 17) · គណនីមិនស្គាល់ · sophea · …']);
    });

    it('អានឧបករណ៍ ឬហាងមិនបាន ➜ ប្រាប់ថាមិនដឹង មិនមែន «គ្មានអ្នកប្រើ» · ទទេពិត ➜ ប្រាប់ថាគ្មានអ្វីត្រូវធ្វើ', () => {
        signIn();
        run('sbDeviceReadFailed = true; refreshKgStatus();');
        expect([text('kgLiveList'), hidden('kgHomeLiveText')]).toEqual(['⚠️ អានបញ្ជីឧបករណ៍មិនបាន — មិនដឹងថាហាងណាកំពុងប្រើ', true]);
        run('sbDeviceReadFailed = false; sbTenantReadFailed = true; refreshKgStatus();');
        expect([text('kgHomeShopText'), hidden('kgLiveCard'), text('kgLiveList')]).toEqual(['⚠️ អានបញ្ជីហាងមិនបាន', true, '']);
        expect(rows('kgAttentionList').map((row) => row[3])).toEqual(['KEYSOON']);
        run('sbTenantReadFailed = false; sbTenantCache = []; sbDeviceCache = []; keyListCache = []; refreshKgStatus();');
        expect([text('kgHomeShopText'), text('kgHomeKeyText'), text('kgLiveList'), text('kgAttentionList')])
            .toEqual(['០ ហាង · ០ សកម្ម', '០ Key · អតិថិជន Firebase', 'មិនទាន់មានហាងកំពុងប្រើក្នុង ១០ នាទីចុងក្រោយ', '✅ មិនទាន់មានអ្វីត្រូវធ្វើ']);
    });

    it('«ជំហានបន្ទាប់» ៖ ចូលប្រព័ន្ធ ➜ ចូល Supabase ➜ Base URL ➜ រួចរាល់ · ចុចម្តងៗនាំទៅកន្លែងត្រូវបំពេញ', () => {
        const next = () => click(el('kgNextBtn'));
        run('refreshKgStatus()');
        expect([text('kgNextBtn'), text('kgChipLogin'), text('kgHomeKeyText'), text('kgHomeShopText')]).toEqual(['➡️ ជំហានបន្ទាប់ ៖ ចូលប្រព័ន្ធ', '🔐 មិនទាន់ចូល', '—', 'ចូល Supabase Admin ដើម្បីមើលហាង']);
        next();
        expect(opened()).toEqual(['loginModal']);
        run('closeModal("loginModal")');
        signIn(false);
        el('appContainer').classList.remove('hidden');
        expect([text('kgNextBtn'), text('kgChipLogin'), el('kgChipLogin').classList.contains('on'), text('kgSessionUser')])
            .toEqual(['➡️ ជំហានបន្ទាប់ ៖ ចូល Supabase Admin ដើម្បីគ្រប់គ្រងហាង', '🔐 ចូលរួច', true, 'seller@example.com']);
        next();
        expect([tab(), document.activeElement!.id]).toEqual([['kg-tab-shop'], 'sbAdminUrlInput']);
        signIn();
        el('setupLinkUrlInput').value = '';
        run('refreshKgStatus()');
        expect([text('kgNextBtn'), text('setupLinkBaseShow')]).toEqual(['➡️ ជំហានបន្ទាប់ ៖ កំណត់ Base URL របស់ ZoeW (សម្រាប់ Link អញ្ជើញ)', 'មិនទាន់កំណត់']);
        next();
        expect([tab(), document.activeElement!.id]).toEqual([['kg-tab-settings'], 'setupLinkUrlInput']);
        el('setupLinkUrlInput').value = 'https://zoew.example/app?x=1#y';
        run('saveSetupLinkBaseUrl()');
        expect([text('kgNextBtn'), el('kgNextBtn').classList.contains('done'), text('setupLinkBaseShow'), el('setupLinkUrlInput').value])
            .toEqual(['✅ រួចរាល់ — បង្កើត ឬគ្រប់គ្រងហាងបាន', true, 'https://zoew.example/app', 'https://zoew.example/app']);
        next();
        expect([tab(), document.activeElement!.id]).toEqual([['kg-tab-shop'], 'sbNewShopBtn']);
    });

    it('Base URL ៖ អត្ថបទខុសមិនរក្សាទុក · លុបចោល ➜ ត្រឡប់ទៅ «មិនទាន់កំណត់» · បើកទំព័រវិញ ➜ បំពេញឡើងវិញ', () => {
        const save = (value: string) => { el('setupLinkUrlInput').value = value; run('saveSetupLinkBaseUrl()'); return text('setupLinkBaseShow'); };
        expect(save('https://zoew.example/')).toBe('https://zoew.example/');
        expect(save('http://zoew.example/')).toBe('https://zoew.example/');
        expect(save('zoew')).toBe('https://zoew.example/');
        expect(ctx.alert.mock.calls.map(([message]: [string]) => message)).toEqual(Array(2).fill('សូមបញ្ចូល Base URL ត្រឹមត្រូវ (ចាប់ផ្តើមដោយ https://)!'));
        el('setupLinkUrlInput').value = '';
        run('restoreSetupLinkBaseUrl()');
        expect(el('setupLinkUrlInput').value).toBe('https://zoew.example/');
        expect(save('  ')).toBe('មិនទាន់កំណត់');
        run('restoreSetupLinkBaseUrl()');
        expect(el('setupLinkUrlInput').value).toBe('');
    });
});

describe('ប្រអប់ថ្ងៃ', () => {
    const ok = () => el('kgAskOkBtn').disabled;
    const chips = () => [...document.querySelectorAll('#kgAskQuick .on')].map((chip) => chip.textContent);

    it('«⏳ ពន្យារ» ពីទំព័រដើម ➜ ផ្ទាំងហាង · កាតនោះបើក · ថ្ងៃផុតថ្មីគិតពីថ្ងៃផុតដែលនៅសល់ · បញ្ជាក់ ➜ ផ្ញើថ្ងៃត្រឹមត្រូវទៅហាងត្រឹមត្រូវ', async () => {
        const sent = recordRpc();
        signIn();
        click(attention('t-soon'));
        expect([tab(), opened(), card('t-soon').dataset.open, card('t-live').dataset.open]).toEqual([['kg-tab-shop'], ['kgAskModal'], 'true', 'false']);
        expect([text('kgAskTitle'), el('kgAskDaysInput').value, text('kgAskPreview'), ok(), chips(), document.activeElement!.id])
            .toEqual(['⏳ ពន្យារ «ហាងខ»', '30', 'ផុតថ្មីប្រមាណ ៖ ' + date(NOW + 32 * DAY), false, ['+30'], 'kgAskDaysInput']);
        click(el('kgAskQuick').querySelector('[data-args="[90]"]'));
        expect([el('kgAskDaysInput').value, text('kgAskPreview'), chips()]).toEqual(['90', 'ផុតថ្មីប្រមាណ ៖ ' + date(NOW + 92 * DAY), ['+90']]);
        input('kgAskDaysInput', '45');
        expect([text('kgAskPreview'), chips()]).toEqual(['ផុតថ្មីប្រមាណ ៖ ' + date(NOW + 47 * DAY), []]);
        click(el('kgAskOkBtn'));
        await vi.waitFor(() => expect(sent).toHaveLength(1));
        expect(sent).toEqual([['admin_extend_tenant', { p_tenant_id: 't-soon', p_days: 45, p_expected_expires_at: iso(NOW + 2 * DAY) }]]);
        expect(opened()).toEqual([]);
    });

    it('ហាងផុតរួច ➜ គិតពីថ្ងៃនេះ មិនមែនពីថ្ងៃដែលផុត', () => {
        signIn();
        click(attention('t-past'));
        expect(text('kgAskPreview')).toBe('ផុតថ្មីប្រមាណ ៖ ' + date(NOW + 30 * DAY));
    });

    it('ចំនួនថ្ងៃខុស ➜ ប៊ូតុងបិទ និងប្រាប់មូលហេតុ · បិទប្រអប់ ➜ មិនផ្ញើអ្វី ហើយបើកម្តងទៀតបាន', async () => {
        const sent = recordRpc();
        signIn();
        click(attention('t-soon'));
        const max = run('SB_TENANT_DAYS_MAX');
        for (const wrong of ['', '0', '-5', '1.5', String(max + 1)]) {
            input('kgAskDaysInput', wrong);
            expect([ok(), el('kgAskPreview').classList.contains('bad'), text('kgAskPreview')], wrong).toEqual([true, true, '⚠️ ចំនួនថ្ងៃត្រូវជាលេខគត់ ១ ដល់ ' + run(`khmerNumber(${max})`)]);
            run('confirmKgAsk()');
            expect(opened(), wrong).toEqual(['kgAskModal']);
        }
        input('kgAskDaysInput', String(max));
        expect([ok(), el('kgAskPreview').classList.contains('bad')]).toEqual([false, false]);
        el('kgAskModal').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        expect(opened()).toEqual([]);
        await Promise.resolve();
        run('confirmKgAsk()');
        click(attention('t-soon'));
        expect([opened(), el('kgAskDaysInput').value]).toEqual([['kgAskModal'], '30']);
        run('cancelKgAsk()');
        await new Promise((done) => setTimeout(done));
        expect(sent).toEqual([]);
    });

    it('«🔄 កំណត់» ការស្តារ ➜ ត្រូវជ្រើសមួយមុន · ការជ្រើសដែលឃើញគឺការជ្រើសដែលផ្ញើ', async () => {
        const sent = recordRpc();
        signIn();
        click(attention('t-unset'));
        expect([text('kgAskTitle'), ok(), hidden('kgAskDaysBox'), hidden('kgAskChoiceBox')]).toEqual(['🔄 ការស្តារ «ហាងង»', true, true, false]);
        const cookie = document.querySelector('#kgAskChoiceBox input[value="cookie"]') as HTMLInputElement;
        cookie.checked = true;
        cookie.dispatchEvent(new Event('change', { bubbles: true }));
        expect([ok(), [...document.querySelectorAll('#kgAskChoiceBox .kg-choice.on input')].map((radio: any) => radio.value)]).toEqual([false, ['cookie']]);
        click(el('kgAskOkBtn'));
        await vi.waitFor(() => expect(sent).toHaveLength(1));
        expect(sent).toEqual([['admin_set_restore_policy', { p_tenant_id: 't-unset', p_restore_mode: 'cookie', p_restore_scope: ORIGIN, p_expected_epoch: 0 }]]);
    });

    it('«⏳ បន្ថែម» Key ➜ ផ្ទាំង Key · ប្រអប់របស់ Key នោះ · ថ្ងៃផុតថ្មីប្រែតាមចំនួនថ្ងៃ · Key សុវត្ថិភាពប្រាប់ថាថ្ងៃពិតនៅ Server', () => {
        const quick = () => [...document.querySelectorAll('#extendModal [data-act="setExtendDays"].on')].map((chip) => chip.textContent);
        signIn();
        click(attention('KEYSOON'));
        expect([tab(), opened(), run('extendTargetId'), text('extendPreview'), hidden('extendPreview'), quick()])
            .toEqual([['kg-tab-key'], ['extendModal'], 'KEYSOON', 'ផុតថ្មីប្រមាណ ៖ ' + date(NOW + 35 * DAY), false, ['+30']]);
        expect(el('keyListBody').querySelector('[data-open="true"] code').textContent).toBe('KEYSOON');
        click(document.querySelector('#extendModal [data-args="[180]"]')!);
        expect([el('extendDaysInput').value, text('extendPreview'), quick()]).toEqual(['180', 'ផុតថ្មីប្រមាណ ៖ ' + date(NOW + 185 * DAY), ['+180']]);
        input('extendDaysInput', '0');
        expect([hidden('extendPreview'), quick()]).toEqual([true, []]);
        run("openExtendModal('KEYOFF')");
        expect(text('extendPreview')).toBe('ផុតថ្មីប្រមាណ ៖ ' + date(NOW + 30 * DAY));
        run("openExtendModal('KEYSAFE')");
        expect(text('extendPreview')).toBe('ℹ️ ថ្ងៃផុតពិតរបស់ Key សុវត្ថិភាពនៅលើ Server សុវត្ថិភាព');
    });
});

describe('បញ្ជីហាង', () => {
    const counts = () => Object.fromEntries([...document.querySelectorAll('#sbTenantFilterBar [data-filter]')].map((chip: any) => [chip.dataset.filter, chip.querySelector('span').textContent]));
    const filter = (name: string) => click(document.querySelector(`#sbTenantFilterBar [data-filter="${name}"]`)!);

    it('តម្រងរាប់តាមស្ថានភាពពិត · ហាងជិតផុតនៅតែសកម្ម · ស្វែងរកតាមឈ្មោះហាង សាខា ឬគណនី', () => {
        signIn();
        expect(counts()).toEqual({ all: '៥', live: '១', active: '៣', soon: '១', off: '២' });
        for (const [name, ids] of [['live', ['t-live']], ['active', ['t-live', 't-soon', 't-unset']], ['soon', ['t-soon']], ['off', ['t-past', 't-shut']], ['all', ['t-live', 't-soon', 't-past', 't-shut', 't-unset']]] as Array<[string, string[]]>) {
            filter(name);
            expect(cards(), name).toEqual(ids);
        }
        for (const [query, ids] of [['ហាងគ', ['t-past']], ['bbb', ['t-soon']], ['SOPHEA', ['t-soon']], ['dara', ['t-live']], ['គ្មានសោះ', []]] as Array<[string, string[]]>) {
            input('sbTenantSearchInput', query);
            expect(cards(), query).toEqual(ids);
        }
        expect(text('sbTenantListBody')).toBe('គ្មានហាងត្រូវនឹងការស្វែងរក ឬតម្រងនេះ');
    });

    it('«មើល» ហាងកំពុងប្រើ ពេលតម្រង និងការស្វែងរកលាក់វា ➜ បង្ហាញកាតនោះ បើក ហើយរមូរទៅ', () => {
        const scrolled: string[] = [];
        vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: any) { scrolled.push(this.dataset.tenantCard); });
        signIn();
        filter('off');
        input('sbTenantSearchInput', 'ហាងគ');
        expect(card('t-live')).toBeNull();
        click(el('kgLiveList').querySelector('button'));
        expect([tab(), el('sbTenantSearchInput').value, card('t-live').dataset.open, scrolled]).toEqual([['kg-tab-shop'], '', 'true', ['t-live']]);
        expect(cards()).toHaveLength(5);
    });

    it('ម្រាមដៃកំពុងចុចលើបញ្ជី ➜ ការធ្វើបច្ចុប្បន្នភាពមិនប្តូរប៊ូតុងក្រោមម្រាមដៃ · លែងដៃ ➜ គូរថ្មី', async () => {
        signIn();
        const button = shopButton('t-live', 'sb-toggle');
        button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        run("sbTenantCache = sbTenantCache.map((row) => row.id === 't-live' ? { ...row, name: 'ហាងថ្មី' } : row); renderSbTenantListQuiet();");
        expect([button.isConnected, card('t-live').querySelector('b').textContent]).toEqual([true, 'ហាងក']);
        document.dispatchEvent(new Event('pointerup', { bubbles: true }));
        await vi.waitFor(() => expect(card('t-live').querySelector('b').textContent).toBe('ហាងថ្មី'));
        expect(button.isConnected).toBe(false);
        run("sbTenantCache = saved.shops; renderSbTenantListQuiet();");
        expect(card('t-live').querySelector('b').textContent).toBe('ហាងក');
    });

    it('ប៊ូតុងក្នុងជួរហាង ➜ ធ្វើតែលើហាង និងគណនីនោះ', async () => {
        const sent = recordRpc();
        ctx.confirm = vi.fn(() => true);
        signIn();
        click(shopButton('t-live', 'sb-toggle'));
        expect([card('t-live').dataset.open, shopButton('t-live', 'sb-toggle').getAttribute('aria-expanded')]).toEqual(['true', 'true']);
        click(shopButton('t-live', 'sb-reset-member', 'dara'));
        await vi.waitFor(() => expect(sent).toHaveLength(1));
        expect([sent[0], el('sbResetUsernameInput').value]).toEqual([['admin_issue_reset_code', { p_username: 'dara', p_valid_hours: run('SB_RESET_VALID_HOURS') }], 'dara']);
        await vi.waitFor(() => expect(run('sbAdminBusy')).toBe(false));
        click(shopButton('t-soon', 'sb-remove-member', 'sophea'));
        await vi.waitFor(() => expect(sent).toHaveLength(2));
        expect(sent[1]).toEqual(['admin_remove_member', expect.objectContaining({ p_tenant_id: 't-soon' })]);
        await vi.waitFor(() => expect(run('sbAdminBusy')).toBe(false));
        click(shopButton('t-shut', 'sb-revoke'));
        await vi.waitFor(() => expect(sent).toHaveLength(3));
        expect(sent[2]).toEqual(['admin_update_tenant', { p_tenant_id: 't-shut', p_revoked: false }]);
    });

    it('«🔗 API ស្វែងរក» ➜ ផ្ទាំង Link ជាមួយ Config និងហាងនោះជ្រើសរួច · ហាងផុតកំណត់មិនទៅ', () => {
        signIn();
        el('setupLinkResultText').textContent = 'https://old.example/#setup=x';
        click(shopButton('t-past', 'sb-lookup'));
        expect([tab(), text('setupLinkResultText')]).toEqual([['kg-tab-home'], 'https://old.example/#setup=x']);
        click(shopButton('t-unset', 'sb-lookup'));
        expect([tab(), el('setupLookupTenantSelect').value, el('setupLookupIncludeCheckbox').checked, text('setupLinkResultText'), JSON.parse(el('setupLinkConfigInput').value)])
            .toEqual([['kg-tab-link'], 't-unset', true, '', { supabaseUrl: ORIGIN, supabaseKey: 'publishable' }]);
        expect([...el('setupLookupTenantSelect').options].map((option: any) => option.value)).toEqual(['', 't-live', 't-soon', 't-unset']);
        expect(toasts()).toEqual(['ℹ️ បំពេញ URL API និង Header សម្រាប់ «ហាងង» រួចបង្កើត Link។']);
    });

    it('អានឧបករណ៍ឡើងវិញ ➜ អាយុគិតតាមម៉ោង Server មិនមែនម៉ោងម៉ាស៊ីន · អានមិនបាន ➜ រក្សាបញ្ជីចាស់ ហើយប្រាប់', async () => {
        signIn();
        const server = NOW + 40 * DAY;
        ctx.answer = { ok: true, status: 200, body: [{ tenant_id: 't-soon', user_id: 'u3', serial: 'OLD', last_seen: iso(server - 3 * DAY) }, { tenant_id: 't-soon', user_id: 'u3', model: 'Pixel', serial: 'NEW', last_seen: iso(server - MIN) }] };
        ctx.clock = { ok: true, status: 200, body: server };
        run('sbAdminList = async () => answer; sbAdminRequest = async () => clock;');
        await run('sbActivityRefresh(true)');
        expect(rows('kgLiveList')).toEqual([['ហាងខ', '១ ឧបករណ៍ · sophea (Pixel)', 'shop', 't-soon', 'sb-open']]);
        expect([...card('t-soon').querySelectorAll('.seat-device-line')].map((line: any) => [line.dataset.live, line.textContent.split(' · ').slice(-1)[0]]))
            .toEqual([['on', 'ប្រើចុងក្រោយ ១ នាទីមុន'], ['off', 'ប្រើចុងក្រោយ ៣ ថ្ងៃមុន (' + date(server - 3 * DAY) + ')']]);
        expect(card('t-soon').querySelector('.seat-device-line').textContent).toBe('Pixel · Serial NEW · sophea · ប្រើចុងក្រោយ ១ នាទីមុន');
        const clock = (ms: number) => new Date(ms).toLocaleTimeString('km-KH', { timeZone: 'Asia/Phnom_Penh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
        expect(text('sbLiveLegend')).toContain(clock(server));
        ctx.answer = { ok: false, status: 503, body: null };
        await run('sbActivityRefresh(true)');
        expect(rows('kgLiveList')).toHaveLength(1);
        expect(text('sbLiveLegend')).toContain('⚠️ ធ្វើបច្ចុប្បន្នភាពមិនបាន');
    });

    it('ជួរហាងនីមួយៗប្រាប់ ៖ កំពុងប្រើប៉ុន្មានឧបករណ៍ · ប្រើចុងក្រោយពេលណា · មិនបានប្រើប៉ុន្មានថ្ងៃ · មិនដឹង', () => {
        ctx.saved.devices.push({ tenant_id: 't-past', user_id: 'u5', serial: 'S5', last_seen: iso(NOW - 9 * DAY) });
        signIn();
        const said = () => ['t-live', 't-soon', 't-past', 't-unset'].map((id) => card(id).querySelector('.kg-live-text').textContent);
        expect(said()).toEqual(['កំពុងប្រើ · ១ ឧបករណ៍', 'ប្រើចុងក្រោយ ៥ ម៉ោងមុន', 'មិនបានប្រើ ៩ ថ្ងៃ', 'មិនទាន់មានឧបករណ៍ចូលហាង']);
        run('sbDeviceReadFailed = true; renderSbTenantList()');
        expect(new Set(said())).toEqual(new Set(['⚠️ អានឧបករណ៍មិនបាន']));
    });

    it('បញ្ជីហាងអានឡើងវិញ ➜ ហាងដែលបានជ្រើសសម្រាប់ Setup Link នៅដដែល · ហាងនោះបិទ ➜ ដោះការជ្រើស', () => {
        signIn();
        el('setupLookupTenantSelect').value = 't-soon';
        run('renderSbTenantList()');
        expect(el('setupLookupTenantSelect').value).toBe('t-soon');
        run("sbTenantCache = sbTenantCache.map((row) => row.id === 't-soon' ? { ...row, revoked: true } : row); renderSbTenantList();");
        expect(el('setupLookupTenantSelect').value).toBe('');
    });

    it('«➕ ហាងថ្មី» ៖ មិនទាន់ចូល Supabase ➜ ប្រាប់ និងដាក់ទស្សន៍ទ្រនិចកន្លែងត្រូវបំពេញ · ចូលរួច ➜ បើកទម្រង់', () => {
        signIn(false);
        el('sbAdminUrlInput').value = '';
        run('kgStartNewShop()');
        expect([tab(), document.activeElement!.id, hidden('sbNewShopBox'), toasts()]).toEqual([['kg-tab-shop'], 'sbAdminUrlInput', true, ['ℹ️ សូមចូល Supabase Admin មុន ទើបបង្កើតហាងបាន']]);
        el('sbAdminUrlInput').value = ORIGIN;
        run('kgStartNewShop()');
        expect(document.activeElement!.id).toBe('sbAdminPasswordInput');
        signIn();
        run('kgStartNewShop()');
        expect([hidden('sbNewShopBox'), document.activeElement!.id]).toEqual([false, 'sbTenantNameInput']);
        run('kgStartNewShop()');
        expect(hidden('sbNewShopBox')).toBe(false);
        run('kgToggleNewShop()');
        expect(hidden('sbNewShopBox')).toBe(true);
        run('kgToggleNewShop()');
        expect(hidden('sbNewShopBox')).toBe(false);
    });
});

describe('បញ្ជី Key · ដំណឹង', () => {
    it('ប៊ូតុងនីមួយៗក្នុងជួរ Key ➜ សកម្មភាពរបស់វា លើ Key នោះប៉ុណ្ណោះ', () => {
        const called: string[] = [];
        ctx.called = called;
        for (const name of ['toggleRevokeKey', 'openExtendModal', 'setKeySeatLimit', 'releaseKeySeat', 'openSecureSeatInventory', 'manageSecureSeats', 'openSecureKeySetup']) run(`${name} = (id) => { called.push('${name}:' + id); }`);
        signIn();
        const press = (id: string) => {
            called.length = 0;
            const actions = [...el('keyListBody').querySelectorAll(`button[data-key-id="${id}"]`)].map((button: any) => button.dataset.action);
            for (const action of actions) click(el('keyListBody').querySelector(`button[data-key-id="${id}"][data-action="${action}"]`));
            return Object.fromEntries(actions.filter((action) => action !== 'key-toggle').map((action, i) => [action, called[i]]));
        };
        expect(press('KEYFAR')).toEqual({ revoke: 'toggleRevokeKey:KEYFAR', extend: 'openExtendModal:KEYFAR', devices: 'setKeySeatLimit:KEYFAR', release: 'releaseKeySeat:KEYFAR', 'secure-seats': 'manageSecureSeats:KEYFAR' });
        expect(press('KEYSAFE')).toEqual({ 'secure-inventory': 'openSecureSeatInventory:KEYSAFE', revoke: 'toggleRevokeKey:KEYSAFE', extend: 'openExtendModal:KEYSAFE', devices: 'setKeySeatLimit:KEYSAFE', release: 'releaseKeySeat:KEYSAFE', 'secure-setup': 'openSecureKeySetup:KEYSAFE' });
        const open = () => [...el('keyListBody').querySelectorAll('[data-open="true"] code')].map((code: any) => code.textContent);
        expect(open()).toEqual(['KEYFAR', 'KEYSAFE']);
        click(el('keyListBody').querySelector('button[data-key-id="KEYFAR"][data-action="key-toggle"]'));
        expect(open()).toEqual(['KEYSAFE']);
    });

    it('លុបដំណឹង ➜ លុបតែដំណឹងនោះ', () => {
        const called: string[] = [];
        ctx.called = called;
        run('deleteNotice = (id) => { called.push(id); }');
        run(`noticeListCache = [{ id: 'n1', at: ${NOW}, kind: 'notice', title: 'ក' }, { id: 'n2', at: ${NOW}, kind: 'notice', title: 'ខ' }]; renderNoticeList();`);
        click(el('noticeListBody').querySelector('button[data-notice-id="n2"]'));
        click(el('noticeListBody'));
        expect(called).toEqual(['n2']);
    });
});

describe('ពេលបើកទំព័រ', () => {
    it('ផ្ទាំងចុងក្រោយត្រូវបានចងចាំ · ឈ្មោះដែលគ្មាន ➜ ទំព័រដើម · ប៊ូតុងផ្ទាំងប្រាប់ថាមួយណាកំពុងបើក', () => {
        const active = () => [...document.querySelectorAll('#kgTabBar .kg-tab')].filter((button) => button.classList.contains('active')).map((button) => [(button as any).dataset.tab, button.getAttribute('aria-current')]);
        expect([tab(), active()]).toEqual([['kg-tab-home'], [['home', 'page']]]);
        click(document.querySelector('#kgTabBar [data-tab="key"]')!);
        expect([tab(), active(), document.querySelectorAll('#kgTabBar [aria-current="page"]').length]).toEqual([['kg-tab-key'], [['key', 'page']], 1]);
        document.dispatchEvent(new Event('DOMContentLoaded'));
        expect(tab()).toEqual(['kg-tab-key']);
        run("switchKgTab('gone')");
        expect(tab()).toEqual(['kg-tab-home']);
    });

    it('«⚙️» ៖ ចូលរួច ➜ ផ្ទាំងការកំណត់ · មិនទាន់ចូល ➜ សុំ PIN មុនបើក Config', () => {
        run('openKgSettings()');
        expect([tab(), opened()]).toEqual([['kg-tab-home'], ['pinSetupModal']]);
        run('closeModal("pinSetupModal")');
        signIn();
        run('openKgSettings()');
        expect([tab(), opened()]).toEqual([['kg-tab-settings'], []]);
    });

    it('ចុចផ្ទៃក្រៅប្រអប់ ➜ បិទ · ចុចក្នុងប្រអប់ ឬប្រអប់ដែលហាមបិទ ➜ នៅដដែល', () => {
        const press = (target: Element) => target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        run("openModalHelper('extendModal')");
        press(el('extendDaysInput'));
        expect(opened()).toEqual(['extendModal']);
        press(el('extendModal'));
        expect(opened()).toEqual([]);
        const locked = document.querySelector('.modal[data-nodismiss="true"]')!;
        run(`openModalHelper('${locked.id}')`);
        press(locked);
        expect(opened()).toEqual([locked.id]);
    });

    it('ប្រអប់ពីរបើកជាន់គ្នា ➜ ប្រអប់ខាងលើទទួល focus ទោះប្រអប់ក្រោមនៅមុនក្នុងទំព័រ', () => {
        vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as any);
        const [under, above] = [...document.querySelectorAll('.modal')].filter((modal) => ['configModal', 'extendModal'].includes(modal.id)).map((modal) => modal.id);
        run(`openModalHelper('${under}'); openModalHelper('${above}');`);
        el('kgTabBar').querySelector('button').focus();
        expect([el(above).contains(document.activeElement), el(under).contains(document.activeElement)]).toEqual([true, false]);
        run(`openModalHelper('${under}')`);
        el('kgTabBar').querySelector('button').focus();
        expect(el(under).contains(document.activeElement)).toBe(true);
    });

    it('ទុកចោលយូរ ➜ ម៉ោងរំលឹកដក Signing Key · Supabase Admin ហើយចាកចេញ · ប៉ះអេក្រង់ ឬ keyboard ➜ រាប់ថ្មី', () => {
        expect(intervals.map(([, ms]) => ms).sort((a, b) => a - b)).toEqual([1000, 30000, 30000, 30000, 60000]);
        const marks = () => run('JSON.stringify([signingKeyLastUseAt, sbAdminLastUseAt, keygenLastActivityAt].map((mark) => mark && mark.mono))');
        const old = () => run('signingPrivateKeyJwk = { d: "x" }; signingKeyLastUseAt = sbAdminLastUseAt = keygenLastActivityAt = { wall: Date.now() - 60000, mono: performance.now() - 60000 };');
        signIn();
        run("logoutApp = () => { authButtonIsLoggedIn = false; };");
        for (const type of ['pointerdown', 'keydown']) {
            old();
            const before = JSON.parse(marks());
            document.dispatchEvent(new Event(type, { bubbles: true }));
            expect(JSON.parse(marks()).every((mark: number, i: number) => mark - before[i] > 50000), type).toBe(true);
        }
        run('signingKeyLastUseAt = sbAdminLastUseAt = keygenLastActivityAt = 0;');
        intervals.filter(([, ms]) => ms === 30000).forEach(([fire]) => fire());
        expect(run('[signingPrivateKeyJwk === null, sbAdminSession === null, authButtonIsLoggedIn].join()')).toBe('true,true,false');
    });

    it('ចុច Enter ក្នុងទម្រង់ចូល ➜ ទំព័រមិនផ្ទុកឡើងវិញដោយខ្លួនឯង', () => {
        const submit = new Event('submit', { bubbles: true, cancelable: true });
        el('loginForm').dispatchEvent(submit);
        expect(submit.defaultPrevented).toBe(true);
    });

    it('ត្រឡប់មកទំព័រវិញ ➜ ពិនិត្យការតភ្ជាប់ និងអ្នកកំពុងប្រើ · កំពុងលាក់ ➜ មិនធ្វើ', () => {
        const called: string[] = [];
        ctx.called = called;
        for (const name of ['expireIdleSigningKey', 'expireIdleSbAdmin', 'expireIdleKeygenSession', 'renderConnectionStatus', 'retryFirebaseSdkNow', 'nudgeDatabaseConnection', 'retryPendingRoleCheck', 'sbActivityRefresh']) run(`${name} = () => { called.push('${name}'); }`);
        const away = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        document.dispatchEvent(new Event('visibilitychange'));
        expect(called).toEqual([]);
        away.mockReturnValue(false);
        document.dispatchEvent(new Event('visibilitychange'));
        expect(called).toEqual(['expireIdleSigningKey', 'expireIdleSbAdmin', 'expireIdleKeygenSession', 'renderConnectionStatus', 'retryFirebaseSdkNow', 'nudgeDatabaseConnection', 'retryPendingRoleCheck', 'sbActivityRefresh']);
        called.length = 0;
        intervals.find(([, ms]) => ms === 60000)![0]();
        expect(called).toEqual(['sbActivityRefresh']);
        called.length = 0;
        window.dispatchEvent(new Event('online'));
        expect(called).toEqual(['renderConnectionStatus', 'retryFirebaseSdkNow', 'nudgeDatabaseConnection', 'retryPendingRoleCheck']);
    });
});

describe('ទាញចុះដើម្បី Refresh (App ដែលដាក់លើអេក្រង់ iPhone)', () => {
    const reload = () => vi.spyOn(window.location, 'reload').mockImplementation(() => {});
    const touch = (kind: string, y?: number) => {
        const event: any = new Event(kind, { bubbles: true, cancelable: true });
        if (y !== undefined) event.touches = [{ clientY: y }];
        document.body.dispatchEvent(event);
        return event.defaultPrevented;
    };
    const pull = (to: number) => { touch('touchstart', 10); const held = touch('touchmove', to); return held; };
    const indicator = () => document.querySelector<HTMLElement>('.ptr-indicator')!;
    const standalone = (value: boolean) => Object.defineProperty(window.navigator, 'standalone', { configurable: true, value });
    beforeEach(() => { stop(); vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); standalone(true); ({ ctx, run, start } = mountKeygenPage({ setTimeout, clearTimeout, setInterval: () => 0 })); stop = start(); run('closeModal("pinSetupModal")'); });
    afterEach(() => { vi.useRealTimers(); delete (window.navigator as any).standalone; });

    it('ទាញដល់កម្រិត ➜ ផ្ទុកឡើងវិញម្តង · ទាញខ្លី ឬរុញឡើង ➜ មិនផ្ទុក', () => {
        const reloaded = reload();
        expect(pull(60)).toBe(true);
        expect([indicator().classList.contains('visible'), indicator().style.transform]).toEqual([true, 'translateY(0px)']);
        touch('touchend');
        expect([indicator().classList.contains('visible'), indicator().style.transform]).toEqual([false, 'translateY(-50px)']);
        expect(pull(5)).toBe(false);
        touch('touchend');
        vi.advanceTimersByTime(1000);
        expect(reloaded).not.toHaveBeenCalled();
        pull(400);
        expect(indicator().style.transform).toBe('translateY(110px)');
        touch('touchend');
        expect(pull(400)).toBe(false);
        touch('touchend');
        vi.advanceTimersByTime(1000);
        expect(reloaded).toHaveBeenCalledOnce();
    });

    it('ប្រអប់កំពុងបើក · Signing Key នៅក្នុងសតិ · រមូរចុះ ➜ ទាញមិនបាត់ការងារ', () => {
        const reloaded = reload();
        for (const [busy, free] of [["openModalHelper('extendModal')", "closeModal('extendModal')"], ["signingPrivateKeyJwk = { d: 'x' }", 'signingPrivateKeyJwk = null'], ['document.documentElement.scrollTop = 50', 'document.documentElement.scrollTop = 0']]) {
            run(busy);
            expect(pull(400), busy).toBe(false);
            touch('touchend');
            run(free);
        }
        touch('touchstart', 10);
        run("openModalHelper('extendModal')");
        expect(touch('touchmove', 400)).toBe(false);
        touch('touchend');
        vi.advanceTimersByTime(1000);
        expect(reloaded).not.toHaveBeenCalled();
    });

    it('ក្នុង browser ធម្មតា ➜ ទុកឲ្យ browser ធ្វើ', () => {
        stop();
        standalone(false);
        ({ ctx, run, start } = mountKeygenPage({ setInterval: () => 0 }));
        stop = start();
        run('closeModal("pinSetupModal")');
        expect([indicator(), pull(400)]).toEqual([null, false]);
    });
});
