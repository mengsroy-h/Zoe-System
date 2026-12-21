/**
 * ⛔ រាយការណ៍ម្ចាស់គម្រោង (វីដេអូ IMG_1101 · iPhone PWA · Android PWA មិនអី) ៖ ស្វែងរកលេខ ➜ ចុច «⋯» ➜ ចុចស្វែងរកម្តងទៀត ➜ ទំព័រលោតឡើង
 *    (navbar បាត់ · បញ្ជីលេខទូរស័ព្ទជាន់ម៉ោង · keyboard បើក) ហើយនៅដដែលរហូតបិទ keyboard · ម្តងទៀតលោតចុះ (ចន្លោះទទេខាងលើ)។
 *    Chromium (touch) ៖ ស្ថានភាព App ដូចគ្នាបេះបិទរវាងការចុចធម្មតា និងការចុចក្រោយ «⋯» ➜ មូលហេតុនៅ iOS ៖ keyboard រំកិល document
 *    (`window.scrollY` ≠ ០) ដើម្បីបង្ហាញប្រអប់តាមទីតាំង *មុន* ការទាញឡើង ➜ App កែតែពេល `visualViewport` `resize` ➜ ការរំកិលដែលមកក្រោយ resize នៅជាប់។
 * ⛔ ច្បាប់ ៖ iOS standalone (`html.ios-standalone` ចាក់សោ root ➜ `#appPages` ជាអ្នករមូរតែមួយ ➜ document រំកិល = artifact របស់ keyboard) ·
 *    ពេលប្រអប់ស្វែងរកលេខទាញឡើង (`dataPanelSearchFocus`) ឬប្រអប់ (modal) បើក (ប្រអប់តម្រូវខ្លួនពីលើ keyboard ដោយខ្លួនឯង · រាយការណ៍ ៖ «បញ្ចូលច្រើន»
 *    ពេលខ្លះទំព័ររអិលឡើង navbar បាត់) ➜ document រំកិល (`scroll` លើ window · `visualViewport`) ➜ ត្រឡប់ ០ ·
 *    ទិសផ្ទុយ ៖ Android/web ធម្មតា · ប្រអប់វាយផ្សេងក្រៅ modal (iOS ត្រូវរំកិលដើម្បីបង្ហាញវា) · document មិនរំកិល · ការរមូរខាងក្នុង (`#appPages`) ➜ មិនប៉ះ។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { uiState } from '../../../../ZoeW/src/core/state';
import * as iosViewport from '../../../../ZoeW/src/app/behaviors/ios-viewport';

let scrollY = 0;
let scrollCalls: any[] = [];
let vv: EventTarget;
const listeners: Array<[EventTarget, string, any]> = [];

function scope() {
    return {
        disposed: false,
        listen(target: EventTarget | null | undefined, type: string, handler: any, options?: any) {
            if (!target) return;
            target.addEventListener(type, handler, options);
            listeners.push([target, type, handler]);
        },
        every() {}, onLoad() {}, onDispose() {}, dispose() {}
    } as any;
}

function setIOSStandalone(on: boolean) {
    Object.defineProperty(window.navigator, 'standalone', { configurable: true, value: on ? true : undefined });
    Object.defineProperty(window, 'CSS', { configurable: true, value: { supports: (p: string, v: string) => on && p === '-webkit-touch-callout' && v === 'none' } });
}

beforeEach(() => {
    scrollY = 0;
    scrollCalls = [];
    vv = new EventTarget();
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrollY });
    window.scrollTo = ((x: any, y: any) => { scrollCalls.push([x, y]); scrollY = typeof y === 'number' ? y : 0; }) as any;
    setIOSStandalone(true);
    uiState.dataPanelSearchFocus = true;
    (iosViewport as any).listenIOSDocumentScroll(scope());
});

afterEach(() => {
    listeners.splice(0).forEach(([t, type, h]) => t.removeEventListener(type, h));
    uiState.dataPanelSearchFocus = false;
    vi.restoreAllMocks();
});

const pan = (target: EventTarget, y: number) => { scrollY = y; target.dispatchEvent(new Event('scroll')); };

describe('iOS PWA ៖ keyboard រំកិល document ខណៈស្វែងរកលេខ ➜ ត្រឡប់ ០', () => {
    it('⛔ document រំកិល ២៥០px ក្រោយ keyboard (scroll លើ window) ➜ scrollTo(0, 0)', () => {
        pan(window, 250);
        expect(scrollCalls).toEqual([[0, 0]]);
        expect(scrollY).toBe(0);
    });

    it('⛔ visualViewport រំកិល (keyboard បញ្ចប់ចលនា) ➜ ត្រឡប់ ០', () => {
        pan(vv, 180);
        expect(scrollCalls).toEqual([[0, 0]]);
    });

    it('⛔ ខ្សែភ្ជាប់ ៖ boot ចង listener នេះ (មិនត្រឹម visualViewport resize)', () => {
        const boot = readFileSync(path.join(__dirname, '../../../../ZoeW', 'src', 'app', 'lifecycle', 'boot.ts'), 'utf8');
        expect(boot).toMatch(/listenIOSDocumentScroll\(scope\)/);
    });

    it('ទិសផ្ទុយ ៖ Android/web (មិនមែន iOS standalone) ➜ មិនប៉ះ', () => {
        setIOSStandalone(false);
        pan(window, 250);
        expect(scrollCalls).toEqual([]);
    });

    it('ទិសផ្ទុយ ៖ ប្រអប់ស្វែងរកមិនទាញឡើង (ប្រអប់ផ្សេងដែល iOS ត្រូវរំកិលដើម្បីបង្ហាញ) ➜ មិនប៉ះ', () => {
        uiState.dataPanelSearchFocus = false;
        pan(window, 250);
        expect(scrollCalls).toEqual([]);
    });

    it('⛔ ប្រអប់ (modal) បើក ➜ document រំកិល (keyboard ពីប្រអប់វាយក្នុងប្រអប់ ឧ. «បញ្ចូលច្រើន») ➜ ត្រឡប់ ០ ទោះមិនស្វែងរក · Android ➜ មិនប៉ះ', () => {
        uiState.dataPanelSearchFocus = false;
        uiState.isModalOpen = true;
        try {
            pan(window, 260);
            pan(vv, 140);
            expect(scrollCalls).toEqual([[0, 0], [0, 0]]);
            scrollCalls = [];
            setIOSStandalone(false);
            pan(window, 260);
            expect(scrollCalls).toEqual([]);
        } finally {
            uiState.isModalOpen = false;
        }
    });

    it('ទិសផ្ទុយ ៖ document មិនរំកិល · ការរមូរខាងក្នុង (#appPages) ➜ មិនហៅ scrollTo', () => {
        pan(window, 0);
        const inner = document.createElement('div');
        document.body.appendChild(inner);
        scrollY = 0;
        inner.dispatchEvent(new Event('scroll'));
        expect(scrollCalls).toEqual([]);
        inner.remove();
    });
});

describe('⛔ 🔬 iPhone PWA ៖ កាមេរ៉ាបិទ · Parcel · ∧/∨ ពី Barcode ទៅប្រអប់ស្វែងរកបញ្ជី ➜ ប្រអប់រអិលឡើង ➜ iOS រំកិល document ១–៣៤ px (ការវាស់ទី ៦ ៖ ទាញ ០ នៅ ២៤ px ➜ iOS រំកិលម្ដងទៀត) ➜ App ទាញត្រឡប់ ០ រាល់ scroll ➜ ញ័រ («ពេលអត់បើក កាម៉េរា ដូចញ័រ ពេលចុច∧/∨» · main ក៏ញ័រ)', () => {
    afterEach(() => {
        uiState.panelGliding = false;
        uiState.isModalOpen = false;
    });

    it('⛔ ផ្ទាំងកំពុងរអិល ➜ ការរំកិលតូច (≤ IOS_GLIDE_PAN_MAX_PX) ទុកឲ្យ iOS (មិនទាញរាល់ scroll) ➜ ការរអិលចប់ ➜ ត្រឡប់ ០ ម្ដង', () => {
        uiState.panelGliding = true;
        pan(window, 1);
        pan(vv, 3);
        pan(window, 13);
        pan(vv, 23);
        pan(window, 29);
        pan(vv, 34);
        expect(scrollCalls).toEqual([]);
        uiState.panelGliding = false;
        expect(scrollCalls).toEqual([[0, 0]]);
        expect(scrollY).toBe(0);
    });

    it('ការរអិលចប់ ហើយ iOS ត្រឡប់ ០ ដោយខ្លួនឯង ➜ មិនហៅ scrollTo', () => {
        uiState.panelGliding = true;
        pan(window, 4);
        pan(window, 0);
        uiState.panelGliding = false;
        expect(scrollCalls).toEqual([]);
    });

    it('ទិសផ្ទុយ ៖ ផ្ទាំងកំពុងរអិល តែ document រំកិលធំ (keyboard ១៦១ px) ➜ ត្រឡប់ ០ ភ្លាម', () => {
        uiState.panelGliding = true;
        pan(window, iosViewport.IOS_GLIDE_PAN_MAX_PX + 1);
        expect(scrollCalls).toEqual([[0, 0]]);
        scrollCalls = [];
        pan(window, 161);
        expect(scrollCalls).toEqual([[0, 0]]);
    });

    it('ទិសផ្ទុយ ៖ ប្រអប់ (modal) បើក ខណៈផ្ទាំងរអិល ➜ ត្រឡប់ ០ ភ្លាម · មិនរអិល ➜ ត្រឡប់ ០ ភ្លាម', () => {
        uiState.isModalOpen = true;
        uiState.panelGliding = true;
        pan(window, 5);
        expect(scrollCalls).toEqual([[0, 0]]);
        uiState.isModalOpen = false;
        uiState.panelGliding = false;
        scrollCalls = [];
        pan(window, 5);
        expect(scrollCalls).toEqual([[0, 0]]);
    });
});
