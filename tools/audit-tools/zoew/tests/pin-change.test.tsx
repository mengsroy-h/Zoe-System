/**
 * ⛔ «🔑 ប្តូរ PIN» (សំណើម្ចាស់) ៖ PIN ចាស់ត្រូវផ្ទៀងតាមប្រអប់ PIN ធម្មតា (`requestPinBeforeConfig(…, 'changePin')`) ➜ វាយ PIN ថ្មី ២ ដង ➜
 *    អ្វីៗដែលកូនសោ PIN ចាស់អ៊ិនគ្រីប (Header · Token Palm · Refresh token · key ក្នុង URL · Sheet `u`/`p` · ការងារ Sign) អ៊ិនគ្រីបឡើងវិញដោយ PIN ថ្មី
 *    ➜ មុខងារនៅប្រើបាន មិនបាច់ Login ZTO ឬកំណត់ API ឡើងវិញ។ ច្បាប់ ៖ PIN ថ្មីខុសទម្រង់ · មិនដូចគ្នា · ដូច PIN ចាស់ ➜ គ្មានអ្វីប្រែ ·
 *    ការងារ Sign កំពុងផ្ញើ (busy) ឬការកំណត់ប្រែពេលកំពុងប្តូរ ➜ គ្មានអ្វីប្រែ (Sign ត្រឡប់វិញ) · ការសរសេរ storage បរាជ័យ ➜ ត្រឡប់ទាំងអស់ ·
 *    ជោគជ័យ ➜ hash ថ្មី · លុបរាប់ PIN ខុស · ដកក្រយៅដៃ/មុខ (ត្រូវបើកឡើងវិញ) · គោលដៅ `openChangePinModal` មិនមែនឈ្មោះដែលប៊ូតុងហៅបាន ·
 *    tab ផ្សេងឃើញ hash ប្រែ ➜ បោះកូនសោក្នុងអង្គចងចាំចោល (មិនបន្តអ៊ិនគ្រីបដោយកូនសោចាស់)។
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

const keyLog = vi.hoisted(() => [] as { step: string; key?: unknown }[]);
vi.mock('../../../../ZoeW/src/services/crypto', async (original) => ({
    ...await original<any>(),
    forgetStoredLookupSecretKey: vi.fn(async () => { keyLog.push({ step: 'forget' }); return true; }),
    rememberLookupSecretKey: vi.fn(async (key: unknown) => { keyLog.push({ step: 'remember', key }); return true; })
}));

vi.mock('../../../../ZoeW/src/services/palm-sign-outbox-store', async (original) => ({
    ...await original<any>(),
    prepareSignJobReseal: vi.fn(async () => [{ before: { id: 'r1' }, after: { id: 'r1' } }]),
    commitSignJobReseal: vi.fn(async () => true)
}));

import { securityState, sheetImportState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { modalIsOpen } from '../../../../ZoeW/src/core/modals';
import { ACTION_REGISTRY } from '../../../../ZoeW/src/app/action-registry';
import { ACTION_ALLOWLIST } from '../../../../ZoeW/src/core/runtime';
import { setFieldValue } from '../../../../ZoeW/src/app/refs';
import { BIOMETRIC_STORAGE_KEY, SHEET_IMPORT_STORE_KEY } from '../../../../ZoeW/src/core/storage-keys';
import { deriveLookupSecretKey, hashPin } from '../../../../ZoeW/src/services/crypto';
import { PIN_PROMPT_MESSAGES } from '../../../../ZoeW/src/features/pin';
import { commitSignJobReseal, prepareSignJobReseal, signOutboxActivity } from '../../../../ZoeW/src/services/palm-sign-outbox-store';
import { refreshPalmSignQueue } from '../../../../ZoeW/src/features/palm-sign-outbox';
import { palmSignConnectionKey } from '../../../../ZoeW/src/services/palm-sign-transport';
import { createLifecycleScope } from '../../../../ZoeW/src/platform/lifecycle-scope';
import { closeModal } from '../../../../ZoeW/src/ui/modal';
import { dismissModal } from '../../../../ZoeW/src/ui/modal-stack';
import {
    cancelChangePinFlow, drawerChangePinFlow, listenPinHashChanges, openChangePinModal, PIN_CHANGE_SESSION_MS, resetChangePin, saveChangedSecurityPin
} from '../../../../ZoeW/src/features/pin-change';
import { ChangePinModal } from '../../../../ZoeW/src/app/components/modals/ChangePinModal';
import { PinModal } from '../../../../ZoeW/src/app/components/modals/PinModal';
import { PinSetupModal } from '../../../../ZoeW/src/app/components/modals/PinSetupModal';
import { mount, step, unmount } from './native/react-harness';
import { deriveSheetImportKey } from '../../../../ZoeW/src/features/sheet-key';

const registeredOutbox = { ...signOutboxActivity };
const outboxIdle = vi.fn(() => true);
const outboxRefresh = vi.fn(async () => {});
const OLD = '135790';
const NEW = '246802';
const LOOKUP = 'zoew_lookup_api_config';
const SEALED = ['headerValueEnc', 'palmTokenEnc', 'palmRefreshTokenEnc', 'urlKeyEnc'] as const;

async function seal(key: CryptoKey, text: string) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text));
    return { iv: Array.from(iv), data: Array.from(new Uint8Array(data)) };
}
async function open(key: CryptoKey, enc: any) {
    try {
        return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(enc.iv) }, key, new Uint8Array(enc.data)));
    } catch { return null; }
}
const stored = (key: string) => appLocalStore.getItem(key);

let oldKey: CryptoKey;
let oldSheetKey: CryptoKey;
let foreignKey: CryptoKey;
let oldHash: string;
let snapshot: Record<string, string | null>;

/** កូនសោ PIN ចាស់ថេរ ➜ គណនាម្តង (PBKDF2 ពិត 150,000 ជុំ) ៖ គណនាឡើងវិញរាល់ករណី ធ្វើឲ្យតេស្តផុតពិដានលើម៉ាស៊ីនយឺត (A1105) */
beforeAll(async () => {
    oldKey = (await deriveLookupSecretKey(OLD)) as CryptoKey;
    oldSheetKey = (await deriveSheetImportKey(OLD)) as CryptoKey;
    foreignKey = (await deriveLookupSecretKey('999999')) as CryptoKey;
    oldHash = await hashPin(OLD);
});

async function seedDevice() {
    appLocalStore.setItem('zoew_security_pin_hash', oldHash);
    appLocalStore.setItem(LOOKUP, JSON.stringify({
        enabled: true, url: 'https://zoew.example/.netlify/functions/zto-order-detail', shop: 'https://shop-a.firebaseio.com', headerName: 'X-Zoe-Proxy-Key',
        headerValueEnc: await seal(oldKey, 'proxy-secret'), palmTokenEnc: await seal(oldKey, 'palm-token'),
        palmRefreshTokenEnc: await seal(foreignKey, 'orphan-refresh'), urlKeyEnc: await seal(oldKey, 'sheet-url-key'), palmAccount: { siteCode: '85501' }
    }));
    appLocalStore.setItem(SHEET_IMPORT_STORE_KEY, JSON.stringify({ v: 1, shop: 'https://shop-a.firebaseio.com', u: await seal(oldSheetKey, 'https://script.google.com/x'), p: await seal(oldSheetKey, 'import-pass') }));
    appLocalStore.setItem(BIOMETRIC_STORAGE_KEY, JSON.stringify({ v: 2, mode: 'prf', credentialId: 'abc', iv: [1], data: [2] }));
    appLocalStore.setItem('zoew_pin_fail_count', '3');
    securityState.lookupSecretKey = oldKey;
    sheetImportState.sheetImportKey = oldSheetKey;
    snapshot = Object.fromEntries([LOOKUP, SHEET_IMPORT_STORE_KEY, 'zoew_security_pin_hash'].map((k) => [k, stored(k)]));
}

function typeNew(first: string, second: string) {
    step(() => { setFieldValue('changePinNewInput', first); setFieldValue('changePinConfirmInput', second); });
}

async function save() {
    let done: Promise<unknown> | undefined;
    step(() => { done = saveChangedSecurityPin(); });
    await done;
    step(() => {});
}

function unchanged() {
    for (const [k, v] of Object.entries(snapshot)) expect(stored(k), k).toBe(v);
    expect(securityState.lookupSecretKey).toBe(oldKey);
}

beforeEach(async () => {
    appLocalStore.clear();
    keyLog.length = 0;
    vi.stubGlobal('alert', vi.fn());
    vi.mocked(prepareSignJobReseal).mockReset().mockResolvedValue([{ before: { id: 'r1' }, after: { id: 'r1' } }] as any);
    vi.mocked(commitSignJobReseal).mockReset().mockResolvedValue(true);
    outboxIdle.mockReset().mockReturnValue(true);
    outboxRefresh.mockReset().mockResolvedValue(undefined);
    signOutboxActivity.idle = outboxIdle;
    signOutboxActivity.refresh = outboxRefresh;
    await seedDevice();
    mount(<><PinModal /><PinSetupModal /><ChangePinModal /></>);
});

afterEach(() => {
    signOutboxActivity.idle = registeredOutbox.idle;
    signOutboxActivity.refresh = registeredOutbox.refresh;
    resetChangePin();
    unmount();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    securityState.lookupSecretKey = null;
    sheetImportState.sheetImportKey = null;
    appLocalStore.clear();
});

describe('🔑 ប្តូរ PIN', () => {
    it('ប៊ូតុង ☰ ➜ ប្រអប់ PIN «changePin» · គោលដៅមិនមែនឈ្មោះប៊ូតុង · គ្មាន PIN ➜ មិនបើកប្រអប់បង្កើត PIN', () => {
        expect(PIN_PROMPT_MESSAGES.changePin.verify).toMatch(/ប្តូរ PIN/);
        for (const name of ['drawerChangePinFlow', 'saveChangedSecurityPin', 'cancelChangePinFlow']) {
            expect(typeof ACTION_REGISTRY[name], name).toBe('function');
            expect(ACTION_ALLOWLIST, name).toContain(name);
        }
        expect(ACTION_REGISTRY.openChangePinModal).toBeUndefined();
        expect(ACTION_ALLOWLIST).not.toContain('openChangePinModal');
        step(() => { drawerChangePinFlow(); });
        expect(modalIsOpen('pinModal')).toBe(true);
        expect(viewState.pinPromptVerifyText).toBe(PIN_PROMPT_MESSAGES.changePin.verify);
        expect(securityState.pinTargetAction).toBe(openChangePinModal);
        step(() => { cancelChangePinFlow(); });
        appLocalStore.removeItem('zoew_security_pin_hash');
        step(() => { drawerChangePinFlow(); });
        expect(modalIsOpen('pinSetupModal')).toBe(false);
        expect(modalIsOpen('changePinModal')).toBe(false);
    });

    it('ជោគជ័យ ៖ អ្វីដែល PIN ចាស់អ៊ិនគ្រីប ➜ អានបានដោយ PIN ថ្មី · ជួរដែល PIN ចាស់អានមិនបាននៅដដែល · hash ថ្មី · ដកក្រយៅដៃ', async () => {
        const before = JSON.parse(stored(LOOKUP)!);
        const real = appLocalStore.setItem.bind(appLocalStore);
        const spy = vi.spyOn(appLocalStore, 'setItem').mockImplementation((k: string, v: string) => {
            if (k === 'zoew_security_pin_hash') keyLog.push({ step: 'hash' });
            return real(k, v);
        });
        const connectionBefore = await palmSignConnectionKey(before);
        expect(connectionBefore).toContain('palm-sign-connection');
        step(() => { openChangePinModal(OLD); });
        expect(modalIsOpen('changePinModal')).toBe(true);
        typeNew(NEW, NEW);
        await save();
        spy.mockRestore();
        expect(await palmSignConnectionKey(JSON.parse(stored(LOOKUP)!)), 'ការងារ Sign ដែលនៅក្នុងជួរ នៅជារបស់ការតភ្ជាប់ដដែល').toBe(connectionBefore);
        expect(keyLog.map((e) => e.step)).toEqual(['forget', 'hash', 'remember']);
        expect(keyLog[2].key).toBe(securityState.lookupSecretKey);
        const newKey = (await deriveLookupSecretKey(NEW)) as CryptoKey;
        const newSheetKey = (await deriveSheetImportKey(NEW)) as CryptoKey;
        expect(stored('zoew_security_pin_hash')).toBe(await hashPin(NEW));
        const after = JSON.parse(stored(LOOKUP)!);
        expect(await open(newKey, after.headerValueEnc)).toBe('proxy-secret');
        expect(await open(newKey, after.palmTokenEnc)).toBe('palm-token');
        expect(await open(newKey, after.urlKeyEnc)).toBe('sheet-url-key');
        expect(await open(oldKey, after.headerValueEnc)).toBeNull();
        expect(after.palmRefreshTokenEnc).toEqual(before.palmRefreshTokenEnc);
        expect({ ...after, ...Object.fromEntries(SEALED.map((f) => [f, 0])) }).toEqual({ ...before, ...Object.fromEntries(SEALED.map((f) => [f, 0])) });
        const sheet = JSON.parse(stored(SHEET_IMPORT_STORE_KEY)!);
        expect(await open(newSheetKey, sheet.u)).toBe('https://script.google.com/x');
        expect(await open(newSheetKey, sheet.p)).toBe('import-pass');
        expect(sheet.shop).toBe('https://shop-a.firebaseio.com');
        expect(vi.mocked(prepareSignJobReseal)).toHaveBeenCalledTimes(2);
        expect(vi.mocked(commitSignJobReseal).mock.calls[0][1]).toBe(true);
        expect(vi.mocked(commitSignJobReseal).mock.calls.every((c) => c[1] === true)).toBe(true);
        expect(await open(securityState.lookupSecretKey as CryptoKey, await seal(newKey, 'x'))).toBe('x');
        expect(sheetImportState.sheetImportKey).not.toBe(oldSheetKey);
        expect(await open(sheetImportState.sheetImportKey as CryptoKey, await seal(newSheetKey, 'y'))).toBe('y');
        expect(stored(BIOMETRIC_STORAGE_KEY)).toBeNull();
        expect(stored('zoew_pin_fail_count')).toBeNull();
        expect(modalIsOpen('changePinModal')).toBe(false);
        expect(JSON.stringify(viewState)).not.toContain(NEW);
        expect(outboxRefresh).toHaveBeenCalledTimes(1);
    });

    it('ជួរ Sign ពិតចុះឈ្មោះ idle/refresh ⛔ មិនមែនតម្លៃលំនាំដើម (លំនាំដើមបដិសេធការប្តូរ PIN គ្រប់ពេល)', () => {
        expect(registeredOutbox.refresh).toBe(refreshPalmSignQueue);
        expect(registeredOutbox.idle()).toBe(true);
    });

    it('PIN ថ្មីខុស ➜ គ្មានអ្វីប្រែ ហើយប្រាប់មូលហេតុ', async () => {
        step(() => { openChangePinModal(OLD); });
        for (const [a, b, text] of [['', '', 'PIN ថ្មី'], ['12345a', '12345a', '0-9'], ['１２３４５６', '１２３４５６', '0-9'], ['12345', '12345', '៦'],
            [NEW, '246800', 'មិនដូចគ្នា'], [OLD, OLD, 'ដូច PIN បច្ចុប្បន្ន']] as const) {
            typeNew(a, b);
            await save();
            expect(viewState.changePinError, a).toContain(text);
            unchanged();
            expect(modalIsOpen('changePinModal')).toBe(true);
        }
        expect(vi.mocked(commitSignJobReseal)).not.toHaveBeenCalled();
    });

    it('ការងារ Sign កំពុងផ្ញើ ➜ មិនប្តូរ · lease រស់ក្នុង IndexedDB ➜ មិនប្តូរ', async () => {
        step(() => { openChangePinModal(OLD); });
        outboxIdle.mockReturnValue(false);
        typeNew(NEW, NEW);
        await save();
        expect(viewState.changePinError).toContain('Sign');
        unchanged();
        outboxIdle.mockReturnValue(true);
        vi.mocked(prepareSignJobReseal).mockResolvedValue('busy' as any);
        await save();
        expect(viewState.changePinError).toContain('Sign');
        unchanged();
        expect(vi.mocked(commitSignJobReseal)).not.toHaveBeenCalled();
    });

    it('ការកំណត់ប្រែពេលកំពុងប្តូរ (tab ផ្សេង) ➜ ការងារ Sign ត្រឡប់ · PIN ចាស់នៅ', async () => {
        step(() => { openChangePinModal(OLD); });
        vi.mocked(commitSignJobReseal).mockImplementation(async (_pairs: any, forward: boolean) => {
            if (forward) appLocalStore.setItem(LOOKUP, JSON.stringify({ ...JSON.parse(stored(LOOKUP)!), palmTokenEnc: await seal(oldKey, 'rotated') }));
            return true;
        });
        typeNew(NEW, NEW);
        await save();
        snapshot[LOOKUP] = stored(LOOKUP);
        unchanged();
        expect(vi.mocked(commitSignJobReseal).mock.calls.map((c) => c[1])).toEqual([true, false]);
        expect(viewState.changePinError).toContain('ម្តងទៀត');
    });

    it('CAS ការងារ Sign បរាជ័យ ឬ IndexedDB error ➜ គ្មានអ្វីប្រែ', async () => {
        step(() => { openChangePinModal(OLD); });
        vi.mocked(commitSignJobReseal).mockResolvedValue(false);
        typeNew(NEW, NEW);
        await save();
        unchanged();
        expect(keyLog.map((e) => e.step)).toEqual(['forget', 'remember']);
        expect(keyLog[1].key).toBe(oldKey);
        vi.mocked(commitSignJobReseal).mockRejectedValue(new Error('outbox:timeout'));
        await save();
        unchanged();
        vi.mocked(commitSignJobReseal).mockResolvedValue(true);
        vi.mocked(prepareSignJobReseal).mockRejectedValue(new Error('outbox:blocked'));
        await save();
        unchanged();
    });

    it('សរសេរ hash ថ្មីបរាជ័យ ➜ ត្រឡប់ Lookup · Sheet · ការងារ Sign', async () => {
        step(() => { openChangePinModal(OLD); });
        const real = appLocalStore.setItem.bind(appLocalStore);
        let refused = 0;
        const spy = vi.spyOn(appLocalStore, 'setItem').mockImplementation((k: string, v: string) => {
            if (k === 'zoew_security_pin_hash' && v !== snapshot['zoew_security_pin_hash']) { refused++; throw new DOMException('full', 'QuotaExceededError'); }
            return real(k, v);
        });
        typeNew(NEW, NEW);
        await save();
        spy.mockRestore();
        expect(refused).toBe(1);
        unchanged();
        expect(vi.mocked(commitSignJobReseal).mock.calls.map((c) => c[1])).toEqual([true, false]);
        expect(viewState.changePinError).toContain('មិនបាន');
    });

    it('គ្មានការផ្ទៀង PIN ចាស់ ឬផុតពេល ➜ មិនប្តូរ · បោះបង់ ➜ សម្អាតវាល', async () => {
        typeNew(NEW, NEW);
        await save();
        unchanged();
        vi.useFakeTimers({ toFake: ['Date', 'performance'] });
        step(() => { openChangePinModal(OLD); });
        vi.advanceTimersByTime(PIN_CHANGE_SESSION_MS + 1000);
        typeNew(NEW, NEW);
        await save();
        unchanged();
        expect(modalIsOpen('changePinModal')).toBe(false);
        vi.useRealTimers();
        step(() => { openChangePinModal(OLD); });
        typeNew(NEW, NEW);
        step(() => { cancelChangePinFlow(); });
        expect(modalIsOpen('changePinModal')).toBe(false);
        expect((document.getElementById('changePinNewInput') as HTMLInputElement).value).toBe('');
        await save();
        unchanged();
    });

    it('session ចប់ពេលកំពុងប្តូរ (ចាកចេញ · ប្តូរ Backend · tab ផ្សេងប្តូរ PIN) ➜ កូនសោ PIN ចាស់មិនត្រឡប់មកវិញ ទាំងក្នុងអង្គចងចាំ និង IndexedDB', async () => {
        const scope = createLifecycleScope();
        onTestFinished(() => scope.dispose());
        listenPinHashChanges(scope);
        const ends: Record<string, () => void> = {
            logout: () => { securityState.lookupSecretKey = null; resetChangePin(); closeModal('changePinModal'); },
            otherTab: () => {
                appLocalStore.setItem('zoew_security_pin_hash', 'pbkdf2:bb');
                window.dispatchEvent(new StorageEvent('storage', { key: 'zoew_security_pin_hash', oldValue: snapshot['zoew_security_pin_hash'], newValue: 'pbkdf2:bb' }));
            }
        };
        const pairs = [{ before: { id: 'r1' }, after: { id: 'r1' } }] as any;
        for (const [name, end] of Object.entries(ends)) {
            for (const at of ['prepare', 'commit'] as const) {
                const label = name + ' · ' + at;
                await seedDevice();
                const savedHash = snapshot['zoew_security_pin_hash'];
                keyLog.length = 0;
                vi.mocked(prepareSignJobReseal).mockReset().mockResolvedValue(pairs);
                vi.mocked(commitSignJobReseal).mockReset().mockResolvedValue(true);
                if (at === 'prepare') vi.mocked(prepareSignJobReseal).mockImplementationOnce(async () => { end(); return pairs; });
                else vi.mocked(commitSignJobReseal).mockImplementationOnce(async () => { end(); return true; });
                step(() => { openChangePinModal(OLD); });
                typeNew(NEW, NEW);
                await save();
                expect(securityState.lookupSecretKey, label).toBeNull();
                expect(keyLog.filter((e) => e.step === 'remember'), label).toEqual([]);
                expect(stored('zoew_security_pin_hash'), label).toBe(name === 'otherTab' ? 'pbkdf2:bb' : savedHash);
                expect(stored(LOOKUP), label).toBe(snapshot[LOOKUP]);
                expect(vi.mocked(commitSignJobReseal).mock.calls.map((c) => c[1]), label).toEqual(at === 'commit' ? [true, false] : []);
                expect(modalIsOpen('changePinModal'), label).toBe(false);
            }
        }
    }, 20000);

    it('Back · Escape · ចុចផ្ទៃខាងក្រៅ ពេលកំពុងប្តូរ ➜ មិនកាត់ពាក់កណ្តាល · ការប្តូរបញ្ចប់', async () => {
        let openDuringSave: boolean | undefined;
        vi.mocked(commitSignJobReseal).mockImplementationOnce(async () => {
            dismissModal('changePinModal');
            openDuringSave = modalIsOpen('changePinModal');
            return true;
        });
        step(() => { openChangePinModal(OLD); });
        typeNew(NEW, NEW);
        await save();
        expect(openDuringSave).toBe(true);
        expect(stored('zoew_security_pin_hash')).toBe(await hashPin(NEW));
        expect(securityState.lookupSecretKey).not.toBeNull();
        expect(securityState.lookupSecretKey).not.toBe(oldKey);
        expect(modalIsOpen('changePinModal')).toBe(false);
        step(() => { openChangePinModal(NEW); });
        step(() => { dismissModal('changePinModal'); });
        expect(modalIsOpen('changePinModal')).toBe(false);
    });

    it('tab ផ្សេងប្តូរ PIN ➜ tab នេះបោះកូនសោក្នុងអង្គចងចាំចោល · hash ដដែល ➜ មិនប៉ះ', () => {
        const scope = createLifecycleScope();
        listenPinHashChanges(scope);
        window.dispatchEvent(new StorageEvent('storage', { key: 'zoew_lookup_api_config', oldValue: 'a', newValue: 'b' }));
        expect(securityState.lookupSecretKey).toBe(oldKey);
        window.dispatchEvent(new StorageEvent('storage', { key: 'zoew_security_pin_hash', oldValue: 'pbkdf2:aa', newValue: 'pbkdf2:aa' }));
        expect(securityState.lookupSecretKey).toBe(oldKey);
        window.dispatchEvent(new StorageEvent('storage', { key: 'zoew_security_pin_hash', oldValue: 'pbkdf2:aa', newValue: 'pbkdf2:bb' }));
        expect(securityState.lookupSecretKey).toBeNull();
        expect(sheetImportState.sheetImportKey).toBeNull();
        scope.dispose();
    });
});
