/**
 * ⛔ ប្រអប់ «⚙️ ភ្ជាប់ប្រព័ន្ធ» (សំណើម្ចាស់គម្រោង) ៖ ជ្រើស Firebase/Supabase · វាល Supabase · បិទភ្ជាប់ Setup Link · QR ពីរូបភាព។
 * ⛔ ផ្លូវ Setup Link ទាំង ៤ (URL `?setup=` · កាមេរ៉ា · រូបភាព · បិទភ្ជាប់) ឆ្លង `applySetupPayload()` តែមួយ ➜ `invite` ត្រូវចងចាំ
 *    ⛔ មិនមែនដាក់ក្នុង textarea (ពេលរក្សាទុក `normalizeFirebaseConfig()` បោះវាលក្រៅបញ្ជីចោល ➜ កូដអញ្ជើញបាត់ ៖ ផ្លូវកាមេរ៉ាធ្លាប់ធ្វើបែបនេះ)។
 *    Link ចាស់ដែលមាន `dsn` ៖ DSN មិនអនុវត្តទេ (ការសម្រេចម្ចាស់ ៖ កំហុសទៅតែ `APP_DSN`)។
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../ZoeW/src/services/firebase-init', () => ({ initFirebase: vi.fn() }));
vi.mock('../../../../ZoeW/src/platform/document-io', async (orig) => {
    const real: any = await orig();
    return Object.assign({}, real, {
        loadScratchImage: (_url: string, onLoad: (img: any) => void) => { onLoad({ naturalWidth: 3000, naturalHeight: 2000 }); return {}; },
        createScratchCanvas: () => ({ width: 0, height: 0, getContext: () => ({ drawImage: () => {} }) })
    });
});

import * as scanEngine from '../../../../ZoeW/src/services/scan-engine';
import { ConfigModal } from '../../../../ZoeW/src/app/components/modals/ConfigModal';
import { ConfigQrScanModal } from '../../../../ZoeW/src/app/components/modals/ConfigQrScanModal';
import { LoginModal } from '../../../../ZoeW/src/app/components/modals/LoginModal';
import { PinModal } from '../../../../ZoeW/src/app/components/modals/PinModal';
import { PinSetupModal } from '../../../../ZoeW/src/app/components/modals/PinSetupModal';
import { ActivationModal } from '../../../../ZoeW/src/app/components/modals/ActivationModal';
import { APP_LOCK_EXCUSE_SELECTOR } from '../../../../ZoeW/src/features/app-lock';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { firebaseState, securityState, uiState } from '../../../../ZoeW/src/core/state';
import { modalIsOpen } from '../../../../ZoeW/src/core/modals';
import { fieldValue } from '../../../../ZoeW/src/app/refs';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { applySetupLinkFromInput, applySetupLinkFromUrl, applySetupLinkText, openConfigModal, parseSetupLinkText, saveFirebaseConfig, selectConfigBackend, toggleConfigManual } from '../../../../ZoeW/src/features/config';
import { decodeConfigQrDataUrl, handleConfigQrResult } from '../../../../ZoeW/src/features/config-qr';
import { clearPendingInvite, hasPendingInvite } from '../../../../ZoeW/src/features/account';
import { openModalHelper } from '../../../../ZoeW/src/ui/modal';
import { initFirebase } from '../../../../ZoeW/src/services/firebase-init';
import { loginWithFirebase } from '../../../../ZoeW/src/features/auth';
import { clearSensitiveModalFields } from '../../../../ZoeW/src/features/session';
import { closeModal } from '../../../../ZoeW/src/ui/modal';
import { byId, mount, step, unmount } from './native/react-harness';

const SB = { supabaseUrl: 'https://abcd1234.supabase.co', supabaseKey: 'sb_publishable_' + 'k'.repeat(24) };
const FB = { apiKey: 'A', databaseURL: 'https://x.firebaseio.com', projectId: 'p' };
const enc = (o: object) => btoa(unescape(encodeURIComponent(JSON.stringify(o))));
const link = (o: object) => 'https://zoew.example/?setup=' + encodeURIComponent(enc(o));
const toastTexts = () => uiState.toasts.map((t: any) => t.msg);

beforeEach(() => {
    // Install the decoder seam after the circular UI/engine module graph is initialized.
    vi.spyOn(scanEngine, 'scanEngineReady').mockReturnValue(true);
    vi.spyOn(scanEngine, 'decodeBarcodeFromCanvasManual').mockImplementation(async () => (globalThis as any).__qrText || '');
    if (appLocalStore) appLocalStore.clear();
    clearPendingInvite();
    viewState.backendKind = 'firebase';
    viewState.configBackend = 'firebase';
    uiState.toasts = [];
    (window as any).ZoeErrors = { init: vi.fn(), capture: vi.fn() };
    (window as any).alert = vi.fn();
    vi.mocked(initFirebase).mockReset();
    mount(<ConfigModal />);
});

afterEach(() => {
    unmount();
    vi.restoreAllMocks();
    delete (globalThis as any).__qrText;
});

describe('ប្រអប់ Config ៖ ជ្រើស Firebase / Supabase', () => {
    it('Firebase (លំនាំដើម) ៖ textarea បង្ហាញ · វាល Supabase លាក់ · ការជ្រើស Supabase ប្តូរ', () => {
        step(() => openConfigModal());
        expect(byId('firebaseConfigInput').className).not.toContain('hidden');
        expect(byId('sbUrlInput').closest('.cfg-supabase')!.className).toContain('hidden');
        step(() => selectConfigBackend('supabase'));
        expect(byId('firebaseConfigInput').className).toContain('hidden');
        expect(byId('sbUrlInput').closest('.cfg-supabase')!.className).not.toContain('hidden');
        const radios = Array.from(document.querySelectorAll('input[name="configBackend"]')) as HTMLInputElement[];
        expect(radios.map((r) => r.checked)).toEqual([false, true]);
    });

    it('Supabase ៖ រក្សាទុកពីវាល ➜ Config Supabase ក្នុង storage · បើកម្តងទៀតបំពេញវាលវិញ', () => {
        step(() => { openConfigModal(); selectConfigBackend('supabase'); });
        step(() => {
            (byId('sbUrlInput') as HTMLInputElement).value = SB.supabaseUrl + '/';
            (byId('sbKeyInput') as HTMLInputElement).value = SB.supabaseKey;
        });
        step(() => saveFirebaseConfig());
        expect(JSON.parse(appLocalStore!.getItem('zoew_firebase_config')!)).toEqual(SB);
        step(() => { selectConfigBackend('firebase'); (byId('sbUrlInput') as HTMLInputElement).value = ''; });
        step(() => openConfigModal());
        expect(viewState.configBackend).toBe('supabase');
        expect(fieldValue('sbUrlInput')).toBe(SB.supabaseUrl);
    });

    it('Supabase ៖ វាលទទេ ➜ សារ Supabase (មិនមែន «apiKey») · Secret key ➜ បដិសេធ', () => {
        const alerts: string[] = [];
        (window as any).alert = (m: any) => { alerts.push(String(m)); };
        step(() => { openConfigModal(); selectConfigBackend('supabase'); });
        step(() => saveFirebaseConfig());
        step(() => {
            (byId('sbUrlInput') as HTMLInputElement).value = SB.supabaseUrl;
            (byId('sbKeyInput') as HTMLInputElement).value = 'sb_secret_' + 'z'.repeat(30);
        });
        step(() => saveFirebaseConfig());
        expect(alerts[0]).toMatch(/supabaseUrl និង supabaseKey/);
        expect(alerts[1]).toMatch(/Rotate/);
        expect(appLocalStore!.getItem('zoew_firebase_config')).toBe(null);
    });

    it('ទិសផ្ទុយ ៖ Firebase ដូចមុន (textarea ➜ storage)', () => {
        step(() => openConfigModal());
        step(() => { (byId('firebaseConfigInput') as HTMLTextAreaElement).value = 'const firebaseConfig = ' + JSON.stringify(FB) + ';'; });
        step(() => saveFirebaseConfig());
        expect(JSON.parse(appLocalStore!.getItem('zoew_firebase_config')!)).toEqual(FB);
    });
});

describe('ឧបករណ៍ថ្មី ៖ ចូលប្រព័ន្ធមុនភ្ជាប់ Server', () => {
    it.each([['គ្មាន PIN', null, ['pinSetupModal']], ['មាន PIN', 'saved-hash', ['pinModal']]] as const)('%s ➜ ប្រាប់ឲ្យភ្ជាប់ប្រព័ន្ធ ហើយបើកផ្ទាំង PIN ត្រឹមត្រូវ', (_name, pin, opened) => {
        unmount();
        const auth = firebaseState.auth;
        try {
            firebaseState.auth = null as any;
            uiState.modalDisplay = {}; uiState.isModalOpen = false; securityState.pinTargetAction = null;
            if (pin) appLocalStore!.setItem('zoew_security_pin_hash', pin);
            mount(<><LoginModal /><PinModal /><PinSetupModal /></>);
            step(() => loginWithFirebase());
            expect(vi.mocked(window.alert).mock.calls.map(([text]) => text)).toEqual([expect.stringContaining('ភ្ជាប់ប្រព័ន្ធជាមុនសិន')]);
            expect(['pinModal', 'pinSetupModal', 'configModal'].filter((id) => modalIsOpen(id as any))).toEqual(opened);
            step(() => { closeModal('pinModal'); closeModal('pinSetupModal'); });
        } finally { firebaseState.auth = auth; securityState.pinTargetAction = null; uiState.modalDisplay = {}; uiState.isModalOpen = false; }
    });
});

describe('ទំនាក់ទំនងបង្កើតគណនី (Telegram @mengsroyhun) ក្នុងប្រអប់ Config', () => {
    // សំណើម្ចាស់គម្រោង (Deep audit ជុំ ៣) ៖ អ្នកដែលមិនទាន់មានគណនី/Setup Link ត្រូវឃើញផ្លូវទាក់ទងក្នុងប្រអប់ «⚙️ ភ្ជាប់ប្រព័ន្ធ»
    const contactLinks = () => Array.from(document.querySelectorAll('#configModal a[href="https://t.me/mengsroyhun"]')) as HTMLAnchorElement[];
    const visible = (el: Element) => !el.closest('.hidden');

    for (const backend of ['firebase', 'supabase'] as const) {
        it(`${backend} ៖ តំណ Telegram មួយ ឃើញ (មិននៅក្រោម .hidden) · អត្ថបទប្រាប់ «បង្កើតគណនី»`, () => {
            step(() => { openConfigModal(); selectConfigBackend(backend); });
            const links = contactLinks();
            expect(links.length).toBe(1);
            expect(visible(links[0])).toBe(true);
            expect(links[0].textContent).toBe('@mengsroyhun');
            const line = links[0].closest('p')!;
            expect(line.textContent).toMatch(/បង្កើតគណនី/);
            expect(line.textContent).toMatch(/Telegram/);
        });
    }

    it('⛔ បើកក្នុងផ្ទាំងថ្មី (noopener) ➜ ការចាកចេញទៅ Telegram ជាការចាកចេញដោយចេតនា (App lock មិនសួរ PIN ពេលត្រឡប់)', () => {
        step(() => openConfigModal());
        const a = contactLinks()[0];
        expect(a.target).toBe('_blank');
        expect(a.rel.split(/\s+/)).toEqual(expect.arrayContaining(['noopener', 'noreferrer']));
        expect(a.matches(APP_LOCK_EXCUSE_SELECTOR)).toBe(true);
    });

    it('⛔ ប្រភពតែមួយ ៖ តំណក្នុង Config ដូចតំណក្នុងប្រអប់ Activation បេះបិទ', () => {
        unmount();
        mount(<><ConfigModal /><ActivationModal /></>);
        const act = document.querySelector('#activationModal a[href^="https://t.me/"]')!;
        expect(act).not.toBe(null);
        expect(contactLinks()[0].outerHTML).toBe(act.outerHTML);
    });
});

describe('ពណ៌ + logo តាម backend (សំណើម្ចាស់គម្រោង)', () => {
    const css = readFileSync(resolve(__dirname, '../../../../ZoeW', 'src', 'styles', 'react-root.css'), 'utf8');
    const rule = (sel: string) => {
        const at = css.indexOf(sel + ' {');
        return at === -1 ? '' : css.slice(at, css.indexOf('}', at));
    };

    it('ជម្រើសនីមួយៗមាន logo របស់ខ្លួន (SVG ក្នុងកូដ · aria-hidden · គ្មានធនធានខាងក្រៅ) · is-on ប្តូរតាមការជ្រើស', () => {
        step(() => openConfigModal());
        const fb = document.querySelector('#configModal .cfg-choice-item.cfg-fb')!;
        const sb = document.querySelector('#configModal .cfg-choice-item.cfg-sb')!;
        for (const [chip, name] of [[fb, 'Firebase'], [sb, 'Supabase']] as const) {
            const mark = chip.querySelector('svg.cfg-mark')!;
            expect(mark).not.toBeNull();
            expect(mark.getAttribute('aria-hidden')).toBe('true');
            expect(mark.querySelector('path')!.getAttribute('d')!.length).toBeGreaterThan(40);
            expect(chip.innerHTML).not.toMatch(/https?:\/\//);
            expect(chip.textContent!.trim()).toBe(name);
        }
        expect(fb.className).toContain('is-on');
        expect(sb.className).not.toContain('is-on');
        step(() => selectConfigBackend('supabase'));
        expect(fb.className).not.toContain('is-on');
        expect(sb.className).toContain('is-on');
    });

    it('CSS ៖ Firebase = ពណ៌លឿង/ទឹកក្រូច · Supabase = ពណ៌បៃតង លើជម្រើស · ប៊ូតុងរក្សាទុក · ខ្សែលើប្រអប់ (តាម :has ➜ DOM parity មិនប្រែ)', () => {
        expect(rule('#configModal .cfg-choice-item.cfg-fb.is-on')).toMatch(/border-color:\s*#FFA000/i);
        expect(rule('#configModal .cfg-choice-item.cfg-sb.is-on')).toMatch(/border-color:\s*#3ECF8E/i);
        expect(rule('#configModal:has(.cfg-fb.is-on) #configSaveBtn')).toMatch(/background-color:\s*#FFCA28/i);
        expect(rule('#configModal:has(.cfg-sb.is-on) #configSaveBtn')).toMatch(/background-color:\s*#3ECF8E/i);
        expect(rule('#configModal:has(.cfg-manual:not(.hidden) .cfg-fb.is-on) .modal-content,\n#configModal:has(.cfg-link-card.cfg-fb) .modal-content')).toMatch(/inset 0 4px 0 #FFA000/i);
        expect(rule('#configModal:has(.cfg-manual:not(.hidden) .cfg-sb.is-on) .modal-content,\n#configModal:has(.cfg-link-card.cfg-sb) .modal-content')).toMatch(/inset 0 4px 0 #3ECF8E/i);
        expect(byId('configSaveBtn').closest('#configManualSection')).not.toBeNull();
    });

    it('⛔ 🔘 គ្មានស្រមោលការ៉េ ៖ radio/switch លាក់ដោយ CSS (មិនទទួល box-shadow របស់វាលអក្សរ) · រង្វង់ផ្តោតលើស្លាកពេលប្រើក្តារចុច', () => {
        const hide = rule('#configModal .cfg-manual-toggle input,\n#configModal .cfg-choice-item input');
        expect(hide).toMatch(/opacity:\s*0/);
        expect(hide).toMatch(/box-shadow:\s*none/);
        expect(hide).toMatch(/pointer-events:\s*none/);
        expect(rule('#configModal .cfg-manual-toggle:has(input:focus-visible) .cfg-switch,\n#configModal .cfg-choice-item:has(input:focus-visible)')).toMatch(/outline:\s*2px solid/);
        step(() => openConfigModal());
        for (const input of Array.from(document.querySelectorAll('#configModal input[type="radio"], #configModal input[type="checkbox"]'))) {
            expect(input.closest('.cfg-choice-item, .cfg-manual-toggle'), (input as HTMLInputElement).name || input.id).not.toBeNull();
        }
    });
});

describe('⛔ រក្សាទុក Config ➜ ប្រអប់ចូលប្រព័ន្ធរបស់ប្រព័ន្ធចាស់មិនលេចមួយភ្លែត', () => {
    // ម្ចាស់គម្រោងរាយការណ៍ ៖ Config ចាស់ Firebase (មិនទាន់ចូល ➜ ប្រអប់ចូលប្រព័ន្ធបើកនៅខាងក្រោម) ➜ បើក Setup Link/⚙️ ➜ រក្សាទុក
    // Config Supabase ➜ ប្រអប់ «អ៊ីមែល/User ID» លេចមួយភ្លែត (ខណៈ chunk Supabase កំពុងផ្ទុក) រួចបាត់ពេល session ស្តារ។ ប្រអប់នោះជារបស់
    // ប្រព័ន្ធចាស់ ➜ ត្រូវបិទពេលរក្សាទុក · auth របស់ប្រព័ន្ធថ្មីជាអ្នកសម្រេចបើកវាវិញ (គ្មាន session ➜ `showLoginModalWithPrefill()`)
    it('រក្សាទុក Config Supabase ពីលើប្រអប់ចូលប្រព័ន្ធ ➜ បិទទាំង ២ ភ្លាម មុន initFirebase', () => {
        vi.mocked(initFirebase).mockClear();
        let loginAtInit = '';
        vi.mocked(initFirebase).mockImplementation((() => { loginAtInit = String(uiState.modalDisplay.loginModal); return Promise.resolve(true); }) as any);
        unmount();
        mount(<><ConfigModal /><LoginModal /></>);
        step(() => openModalHelper('loginModal'));
        expect(uiState.modalDisplay.loginModal).toBe('flex');
        step(() => { openConfigModal(); selectConfigBackend('supabase'); });
        step(() => {
            (byId('sbUrlInput') as HTMLInputElement).value = SB.supabaseUrl;
            (byId('sbKeyInput') as HTMLInputElement).value = SB.supabaseKey;
        });
        step(() => saveFirebaseConfig());
        expect(initFirebase).toHaveBeenCalledTimes(1);
        expect(loginAtInit).toBe('none');
        expect(uiState.modalDisplay.loginModal).toBe('none');
        expect(uiState.modalDisplay.configModal).toBe('none');
        vi.mocked(initFirebase).mockReset();
    });

    it('ទិសផ្ទុយ ៖ Config ខុស ➜ មិនរក្សាទុក ➜ ប្រអប់ចូលប្រព័ន្ធនៅដដែល', () => {
        (window as any).alert = () => {};
        vi.mocked(initFirebase).mockClear();
        unmount();
        mount(<><ConfigModal /><LoginModal /></>);
        step(() => openModalHelper('loginModal'));
        step(() => { openConfigModal(); selectConfigBackend('supabase'); });
        step(() => saveFirebaseConfig());
        expect(initFirebase).not.toHaveBeenCalled();
        expect(uiState.modalDisplay.loginModal).toBe('flex');
    });
});

describe('Setup Link ៖ បិទភ្ជាប់ · កាមេរ៉ា · រូបភាព ➜ ផ្លូវតែមួយ ➜ ភ្ជាប់ភ្លាម (សំណើម្ចាស់គម្រោង)', () => {
    const stored = () => JSON.parse(appLocalStore!.getItem('zoew_firebase_config') || 'null');

    it('បិទភ្ជាប់ Link Supabase (+ invite + dsn ចាស់) ➜ រក្សាទុក + ភ្ជាប់ភ្លាម · invite ចងចាំ · dsn មិនអនុវត្ត · ប្រអប់បិទ', () => {
        step(() => openConfigModal());
        let ok: any;
        step(() => { ok = applySetupLinkText(link(Object.assign({ invite: 'INV-CODE-1', dsn: 'https://08e04427f9f600406e39508e7ec988ce@o1.ingest.sentry.io/2' }, SB))); });
        expect(ok).toBe(true);
        expect(stored()).toEqual(SB);
        expect(initFirebase).toHaveBeenCalledTimes(1);
        expect(uiState.modalDisplay.configModal).toBe('none');
        expect(viewState.configBackend).toBe('supabase');
        expect(hasPendingInvite()).toBe(true);
        expect(document.getElementById('sentryDsnInput')).toBe(null);
        expect(fieldValue('setupLinkInput')).toBe('');
        expect(toastTexts()).toContain('✅ Setup Link ត្រឹមត្រូវ ➜ បានរក្សាទុក Config ៖ abcd1234.supabase.co');
    });

    it('ប៊ូតុង «ប្រើ Link» ៖ Link ក្នុងប្រអប់ ➜ ភ្ជាប់ · ប្រអប់ Config បិទរួច ➜ មិនធ្វើអ្វី', () => {
        step(() => openConfigModal());
        step(() => { (byId('setupLinkInput') as HTMLInputElement).value = link(SB); });
        step(() => byId('setupLinkApplyBtn').click());
        expect([stored(), vi.mocked(initFirebase).mock.calls.length, uiState.modalDisplay.configModal]).toEqual([SB, 1, 'none']);
        step(() => { (byId('setupLinkInput') as HTMLInputElement).value = link(FB); });
        step(() => applySetupLinkFromInput());
        expect([stored(), vi.mocked(initFirebase).mock.calls.length]).toEqual([SB, 1]);
    });

    it('⛔ កាមេរ៉ា ៖ ភ្ជាប់ភ្លាម · invite មិនត្រូវបាត់ (មិនដាក់ក្នុង textarea)', () => {
        step(() => { openConfigModal(); securityState.configQrScanActive = true; });
        step(() => handleConfigQrResult(link(Object.assign({ invite: 'INV-CODE-2' }, SB))));
        expect(hasPendingInvite()).toBe(true);
        expect(fieldValue('firebaseConfigInput')).not.toContain('INV-CODE-2');
        expect(viewState.configBackend).toBe('supabase');
        expect(stored()).toEqual(SB);
        expect(initFirebase).toHaveBeenCalledTimes(1);
        expect(toastTexts()).toContain('✅ QR ត្រឹមត្រូវ ➜ បានរក្សាទុក Config ៖ abcd1234.supabase.co');
    });

    it('⛔ កាមេរ៉ា ៖ QR ខុសនៅមុខកាមេរ៉ា (ឌិកូដរាល់រូបភាព) ➜ សារតែមួយ មិនលោតរាល់រូបភាព · អត្ថបទផ្ទាំងប្រាប់អ្វីដែល App ធ្វើពិត', () => {
        unmount();
        mount(<><ConfigModal /><ConfigQrScanModal /></>);
        step(() => { openConfigModal(); securityState.configQrScanActive = true; });
        for (let i = 0; i < 25; i++) step(() => handleConfigQrResult('https://www.zto.com/promo?x=1'));
        expect(toastTexts()).toEqual(['❌ QR នេះមិនមែនជា Setup Link ត្រឹមត្រូវទេ!']);
        for (let i = 0; i < 25; i++) step(() => handleConfigQrResult('https://zoew.example/?setup=@@@@'));
        expect(toastTexts()).toHaveLength(2);
        expect(stored()).toBe(null);
        expect(securityState.configQrScanActive).toBe(true);
        const words = document.querySelector('#configQrScanModal p')!.textContent!;
        step(() => handleConfigQrResult(link(SB)));
        expect(stored()).toEqual(SB);
        expect(initFirebase).toHaveBeenCalledTimes(1);
        expect(words).toContain('រក្សាទុក Config ហើយភ្ជាប់ Server ភ្លាម');
        expect(words).not.toContain('មិនទាន់រក្សាទុក');
    });

    it('QR ពីរូបភាព ៖ Link Firebase ➜ ភ្ជាប់ភ្លាម · QR មិនមែន Link ➜ សារ · គ្មាន QR ➜ សារ (មិនរក្សាទុក)', async () => {
        const engine = await import('../../../../ZoeW/src/services/scan-engine');
        expect(engine.buildReaderOptions(true, ['QRCode'])).toEqual({ formats: ['QRCode'], tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, maxNumberOfSymbols: 1 });
        step(() => openConfigModal());
        (globalThis as any).__qrText = link(FB);
        step(() => decodeConfigQrDataUrl('data:image/png;base64,AAAA'));
        await new Promise((r) => setTimeout(r, 0));
        step(() => {});
        expect(stored()).toEqual(FB);
        expect(viewState.configBackend).toBe('firebase');
        expect(toastTexts()).toContain('✅ QR ពីរូបភាព ត្រឹមត្រូវ ➜ បានរក្សាទុក Config ៖ x.firebaseio.com');
        appLocalStore!.clear();
        vi.mocked(initFirebase).mockClear();
        step(() => openConfigModal());
        (globalThis as any).__qrText = 'hello';
        step(() => decodeConfigQrDataUrl('data:image/png;base64,AAAA'));
        await new Promise((r) => setTimeout(r, 0));
        (globalThis as any).__qrText = '';
        step(() => decodeConfigQrDataUrl('data:image/png;base64,AAAA'));
        await new Promise((r) => setTimeout(r, 0));
        step(() => {});
        expect(toastTexts().some((t) => /មិនមែនជា Setup Link/.test(t))).toBe(true);
        expect(toastTexts().some((t) => /រកមិនឃើញ QR/.test(t))).toBe(true);
        expect(stored()).toBe(null);
        expect(initFirebase).not.toHaveBeenCalled();
    });

    it('⛔ Link ដែល Config ខុស (Secret key) ➜ មិនរក្សាទុក · មិនប្រកាស ✅ · បើកផ្នែកបំពេញដោយដៃឲ្យឃើញវាល', () => {
        step(() => openConfigModal());
        let ok: any;
        step(() => { ok = applySetupLinkText(link({ supabaseUrl: SB.supabaseUrl, supabaseKey: 'sb_secret_' + 'z'.repeat(30) })); });
        expect(ok).toBe(false);
        expect(stored()).toBe(null);
        expect(initFirebase).not.toHaveBeenCalled();
        expect((window as any).alert).toHaveBeenCalled();
        expect(toastTexts().some((t) => t.startsWith('✅'))).toBe(false);
        expect(viewState.configManual).toBe(true);
        expect(byId('configManualSection').className).not.toContain('hidden');
        expect(uiState.modalDisplay.configModal).toBe('flex');
    });

    it('⛔ Setup Link ពី URL (បើកពីខាងក្រៅ) ➜ មិនរក្សាទុកស្វ័យប្រវត្តិ ៖ កាតបង្ហាញ Server គោលដៅ ➜ ចុច «✅ ភ្ជាប់» ទើបភ្ជាប់', () => {
        const before = window.location.href;
        (window as any).happyDOM.setURL(new URL('/?setup=' + encodeURIComponent(enc(Object.assign({ invite: 'INV-CODE-3' }, SB))), before).href);
        expect(window.location.search).toContain('setup=');
        try {
            step(() => applySetupLinkFromUrl());
            expect(window.location.search).toBe('');
            expect(typeof securityState.pinTargetAction).toBe('function');
            expect(document.getElementById('configLinkCard')).toBe(null);
            expect(toastTexts()).toEqual([]);
            step(() => (securityState.pinTargetAction as any)());
            expect(toastTexts().join('\n')).toContain('ពិនិត្យ Server ខាងក្រោម ហើយចុច «✅ ភ្ជាប់»');
            expect(stored()).toBe(null);
            expect(initFirebase).not.toHaveBeenCalled();
            const card = byId('configLinkCard');
            expect(card.textContent).toContain('Supabase');
            expect(card.textContent).toContain('abcd1234.supabase.co');
            expect(card.textContent).toContain('កូដអញ្ជើញ');
            expect(byId('configManualSection').className).toContain('hidden');
            step(() => (byId('configLinkConnectBtn') as HTMLButtonElement).click());
            expect(stored()).toEqual(SB);
            expect(initFirebase).toHaveBeenCalledTimes(1);
            expect(hasPendingInvite()).toBe(true);
            expect(viewState.configPendingLink).toBe(null);
        } finally {
            (window as any).happyDOM.setURL(before);
        }
    });

    it('ប្រអប់បើកថ្មី ៖ មានតែ ស្កេន QR · QR ពីរូបភាព · Setup Link · switch «ដោយដៃ» ➜ ចុច switch ➜ ជម្រើស Server + វាល + ប៊ូតុងរក្សាទុក', () => {
        step(() => { viewState.configManual = true; viewState.configPendingLink = { backend: 'firebase', host: 'x', invite: false, official: true }; });
        step(() => openConfigModal());
        expect(viewState.configManual).toBe(false);
        expect(document.getElementById('configLinkCard')).toBe(null);
        const visible = (el: Element) => !el.closest('.hidden');
        for (const id of ['setupLinkInput', 'setupLinkApplyBtn', 'configManualToggle']) expect(visible(byId(id)), id).toBe(true);
        expect(visible(document.querySelector('#configModal .cfg-scan-btn')!)).toBe(true);
        expect(visible(document.querySelector('#configModal .cfg-image-btn')!)).toBe(true);
        for (const id of ['firebaseConfigInput', 'sbUrlInput', 'configSaveBtn']) expect(visible(byId(id)), id).toBe(false);
        expect((byId('configManualToggle') as HTMLInputElement).checked).toBe(false);
        step(() => (byId('configManualToggle') as HTMLInputElement).click());
        expect(viewState.configManual).toBe(true);
        expect((byId('configManualToggle') as HTMLInputElement).checked).toBe(true);
        for (const id of ['firebaseConfigInput', 'configSaveBtn']) expect(visible(byId(id)), id).toBe(true);
        step(() => toggleConfigManual());
        expect(visible(byId('configSaveBtn'))).toBe(false);
    });

    it('parseSetupLinkText ៖ URL · payload ទទេៗ · មិនមែន Link · payload ខូច', () => {
        expect((parseSetupLinkText(link(SB)) as any).parsed.supabaseUrl).toBe(SB.supabaseUrl);
        expect((parseSetupLinkText(enc(FB)) as any).parsed.apiKey).toBe('A');
        expect(parseSetupLinkText('hello')).toEqual({ error: 'not-link' });
        expect(parseSetupLinkText('https://x.example/?setup=' + enc({ nope: 1 }))).toEqual({ error: 'bad' });
    });

    it('⛔ អត្ថបទមាន % ខូច ➜ សារ «មិនត្រឹមត្រូវ» (មិនបោះ URIError ចេញពី handler)', () => {
        for (const bad of ['%'.repeat(20), 'setup=%E0%A4%A' + 'A'.repeat(20), 'AAAAAAAAAAAAAAAA%zz']) {
            expect(() => parseSetupLinkText(bad)).not.toThrow();
            expect((parseSetupLinkText(bad) as any).parsed).toBeUndefined();
        }
        step(() => openConfigModal());
        uiState.toasts = [];
        let ok: any;
        expect(() => { ok = applySetupLinkText('%'.repeat(20)); }).not.toThrow();
        expect(ok).toBe(false);
        expect(toastTexts().some((t) => /Setup Link មិនត្រឹមត្រូវ/.test(t))).toBe(true);
    });

    it('⛔ QR ពីរូបភាព ២ ជាន់គ្នា ៖ រូបចាស់ដែលឌិកូដចប់ក្រោយ មិនសរសេរជាន់រូបថ្មី · បិទប្រអប់ ➜ គ្មានសារ', async () => {
        const scan: any = await import('../../../../ZoeW/src/services/scan-engine');
        const release: Array<() => void> = [];
        const texts = [link(Object.assign({}, FB, { apiKey: 'OLD' })), link(Object.assign({}, FB, { apiKey: 'NEW' }))];
        scan.decodeBarcodeFromCanvasManual.mockImplementation(() => {
            const text = texts[release.length];
            return new Promise((resolve) => { release.push(() => resolve(text)); });
        });
        try {
            step(() => openConfigModal());
            step(() => decodeConfigQrDataUrl('data:image/png;base64,AAAA'));
            step(() => decodeConfigQrDataUrl('data:image/png;base64,BBBB'));
            release[1]();
            await new Promise((r) => setTimeout(r, 0));
            release[0]();
            await new Promise((r) => setTimeout(r, 0));
            step(() => {});
            expect(JSON.parse(appLocalStore!.getItem('zoew_firebase_config')!).apiKey).toBe('NEW');
            expect(JSON.parse(fieldValue('firebaseConfigInput')).apiKey).toBe('NEW');
            expect(initFirebase).toHaveBeenCalledTimes(1);
            uiState.toasts = [];
            step(() => openConfigModal());
            step(() => decodeConfigQrDataUrl('data:image/png;base64,CCCC'));
            step(() => { uiState.modalDisplay = Object.assign({}, uiState.modalDisplay, { configModal: false }); });
            texts.push('');
            release[2]();
            await new Promise((r) => setTimeout(r, 0));
            expect(toastTexts()).toEqual([]);
            expect(initFirebase).toHaveBeenCalledTimes(1);
        } finally {
            scan.decodeBarcodeFromCanvasManual.mockImplementation(async () => (globalThis as any).__qrText || '');
        }
    });
});

describe('កាត Setup Link ពី URL ៖ ចងនឹង Link ខ្លួនឯង · host ពេញ · DSN តែពេលចុច (review 2.49.6)', () => {
    const stored = () => JSON.parse(appLocalStore!.getItem('zoew_firebase_config') || 'null');
    const openFromUrl = (payload: object) => {
        const before = window.location.href;
        (window as any).happyDOM.setURL(new URL('/?setup=' + encodeURIComponent(enc(payload)), before).href);
        try {
            step(() => applySetupLinkFromUrl());
            step(() => (securityState.pinTargetAction as any)());
        } finally {
            (window as any).happyDOM.setURL(before);
        }
    };

    it('⛔ «✅ ភ្ជាប់» ភ្ជាប់ Server ដែលកាតបង្ហាញ ទោះអ្នកប្រើប្តូរជម្រើស Server ក្នុងផ្នែកដោយដៃ', () => {
        appLocalStore!.setItem('zoew_firebase_config', JSON.stringify(SB));
        openFromUrl(FB);
        expect(byId('configLinkCard').textContent).toContain('x.firebaseio.com');
        step(() => { toggleConfigManual(); selectConfigBackend('supabase'); });
        step(() => (byId('configLinkConnectBtn') as HTMLButtonElement).click());
        expect(stored()).toEqual(FB);
        expect(initFirebase).toHaveBeenCalledTimes(1);
        expect(viewState.configPendingLink).toBe(null);
    });

    it('⛔ Link ផ្សេងចូលក្នុងប្រអប់ (ខូច) ➜ កាតចាស់បាត់ (មិនបង្ហាញ Server ដែលវាលលែងមាន)', () => {
        openFromUrl(FB);
        expect(document.getElementById('configLinkCard')).not.toBe(null);
        step(() => { applySetupLinkText(link({ supabaseUrl: SB.supabaseUrl, supabaseKey: 'sb_secret_' + 'z'.repeat(30) })); });
        expect(stored()).toBe(null);
        expect(document.getElementById('configLinkCard')).toBe(null);
        expect(viewState.configPendingLink).toBe(null);
        expect(viewState.configManual).toBe(true);
    });

    it('⛔ host វែង ➜ កាតបង្ហាញ host ពេញ (domain ចុងក្រោយមិនបាត់) · host ក្រៅ domain ផ្លូវការ ➜ ព្រមាន', () => {
        const longUrl = 'https://zoewshop12abcdefghijk.supabase.co.' + 'x'.repeat(50) + '.attacker-sb.net';
        openFromUrl({ supabaseUrl: longUrl, supabaseKey: SB.supabaseKey });
        const card = byId('configLinkCard');
        expect(card.textContent).toContain(new URL(longUrl).host);
        expect(card.textContent).toContain('attacker-sb.net');
        expect(document.getElementById('configLinkWarn')).not.toBe(null);
        step(() => closeModal('configModal'));
        openFromUrl(SB);
        expect(byId('configLinkCard').textContent).toContain('abcd1234.supabase.co');
        expect(document.getElementById('configLinkWarn')).toBe(null);
        step(() => closeModal('configModal'));
        for (const db of ['https://x.firebaseio.com', 'https://x-default-rtdb.asia-southeast1.firebasedatabase.app']) {
            openFromUrl(Object.assign({}, FB, { databaseURL: db }));
            expect(document.getElementById('configLinkWarn'), db).toBe(null);
            step(() => closeModal('configModal'));
        }
        openFromUrl(Object.assign({}, FB, { databaseURL: 'https://x.firebaseio.com.evil.example' }));
        expect(document.getElementById('configLinkWarn')).not.toBe(null);
    });

    it('⛔ Link URL ចាស់ដែលមាន `dsn` ៖ DSN មិនអនុវត្តទេ (គ្មានវាល · កាតគ្មាន Sentry) · «✅ ភ្ជាប់» រក្សាតែ Config', () => {
        const dsn = 'https://ffffffffffffffffffffffffffffffff@o1.ingest.sentry.io/9';
        openFromUrl(Object.assign({ dsn }, SB));
        expect(document.getElementById('sentryDsnInput')).toBe(null);
        expect(byId('configLinkCard').textContent).not.toContain('Sentry');
        step(() => (byId('configLinkConnectBtn') as HTMLButtonElement).click());
        expect(stored()).toEqual(SB);
        expect(Object.keys((window as any).ZoeErrors).sort()).toEqual(['capture', 'init']);
    });

    it('logo ក្នុងកាត + ផ្នែកដោយដៃ ៖ id gradient SVG មិនស្ទួន · រាល់ fill="url(#…)" យោង gradient ដែលមានពិត', () => {
        openFromUrl(SB);
        const ids = Array.from(document.querySelectorAll('#configModal linearGradient')).map((g) => g.id);
        expect(ids.length).toBeGreaterThanOrEqual(3);
        expect(new Set(ids).size).toBe(ids.length);
        const refs = Array.from(document.querySelectorAll('#configModal path[fill^="url(#"]')).map((el) => el.getAttribute('fill')!.slice(5, -1));
        expect(refs.length).toBe(ids.length);
        for (const ref of refs) expect(ids).toContain(ref);
    });

    it('⛔ ចាកចេញ (clearSensitiveModalFields) ➜ កាត Link ដែលមិនទាន់ចុច និង switch ដោយដៃត្រូវសម្អាត', () => {
        openFromUrl(FB);
        step(() => toggleConfigManual());
        expect(viewState.configPendingLink).not.toBe(null);
        step(() => clearSensitiveModalFields());
        expect(viewState.configPendingLink).toBe(null);
        expect(viewState.configManual).toBe(false);
    });

    it('⛔ QR ពីរូបភាព ២ ជាន់គ្នា (លំដាប់បញ្ច្រាស) ៖ រូបចាស់ឌិកូដចប់មុន ខណៈរូបថ្មីនៅរង់ចាំ ➜ មិនរក្សាទុក · រូបថ្មីទើបភ្ជាប់', async () => {
        const scan: any = await import('../../../../ZoeW/src/services/scan-engine');
        const release: Array<() => void> = [];
        const texts = [link(Object.assign({}, FB, { apiKey: 'OLD' })), link(Object.assign({}, FB, { apiKey: 'NEW' }))];
        scan.decodeBarcodeFromCanvasManual.mockImplementation(() => {
            const text = texts[release.length];
            return new Promise((resolve) => { release.push(() => resolve(text)); });
        });
        try {
            step(() => openConfigModal());
            step(() => decodeConfigQrDataUrl('data:image/png;base64,AAAA'));
            step(() => decodeConfigQrDataUrl('data:image/png;base64,BBBB'));
            release[0]();
            await new Promise((r) => setTimeout(r, 0));
            step(() => {});
            expect(stored()).toBe(null);
            expect(initFirebase).not.toHaveBeenCalled();
            expect(uiState.modalDisplay.configModal).toBe('flex');
            release[1]();
            await new Promise((r) => setTimeout(r, 0));
            step(() => {});
            expect(stored().apiKey).toBe('NEW');
            expect(initFirebase).toHaveBeenCalledTimes(1);
        } finally {
            scan.decodeBarcodeFromCanvasManual.mockImplementation(async () => (globalThis as any).__qrText || '');
        }
    });

    it('CSS ៖ រង្វង់ផ្តោតក្តារចុចលើ switch/ជម្រើស Server មានផ្លូវបម្រុងដោយគ្មាន :has() (WebView ចាស់)', () => {
        const css = readFileSync(resolve(__dirname, '../../../../ZoeW', 'src', 'styles', 'react-root.css'), 'utf8');
        const at = css.indexOf('@supports not selector(:has(*))');
        expect(at).toBeGreaterThan(-1);
        const block = css.slice(at, css.indexOf('}\n}', at) + 3);
        const selector = block.slice(block.indexOf('{') + 1, block.indexOf('{', block.indexOf('{') + 1));
        expect(selector).toContain('#configModal .cfg-manual-toggle input:focus-visible + .cfg-switch');
        expect(selector).toContain('#configModal .cfg-choice-item input:focus-visible + .cfg-mark');
        expect(selector).not.toContain(':has(');
        expect(block).toMatch(/outline:\s*2px solid/);
    });
});
