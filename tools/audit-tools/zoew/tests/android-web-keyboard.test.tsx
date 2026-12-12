/**
 * ⛔ PWA Android ៖ ប្រអប់ប្រវត្តិឈរលើ keyboard ដូច APK និង PWA iOS (សំណើម្ចាស់គម្រោង ៖ «PWA លើ android ប្រអប់ប្រវត្តិមិនឈរលើ keyboard ពេល
 *    keyboard បើក មិនដូច APK និង PWA iOS ធ្វើអោយពេល keyboard បើក មើលមិនឃើញទិន្នន័យនៅក្រោមគេ» · រូប ១ APK · រូប ២ PWA Android)។
 *    Chrome Android រួញតែ visual viewport ពេល keyboard បើក (ប្លង់មិនរួញ) ➜ កាតប្រវត្តិលាតដល់បាតប្លង់ក្រោម keyboard។ APK ៖ WebView រួញ ➜
 *    `keyboard-open` + `chrome-hidden` ➜ កាតឈប់លើ keyboard។ iOS ៖ `--ios-keyboard-inset` ជា padding ក្រោម `.app-pages`។
 *    ឥឡូវ PWA/browser Android (មិនមែន APK) ពេលស្វែងរកលេខ (`search-focus`) ឬផ្ទាំងបង្រួម (`history-expanded`) ហើយ keyboard គ្រប
 *    (`uiState.keyboardCover` ពី visualViewport) ➜ body `android-keyboard` + `chrome-hidden` ➜ `.app-pages` padding ក្រោម = គម្រប + `--page-extension` + ៨ (ដូច padding របា Tab លាក់របស់ app.css)។
 *    ទិសផ្ទុយ ៖ APK · iOS · keyboard បិទ · ទំព័រធម្មតា · ≥ 992px · keyboard របស់ modal ឬផ្ទាំង ☰ · 🔔 មិនប្រែ (`uiState.keyboardOpen` មិនប៉ះ ➜ modal-keyboard ដដែល)។
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { uiState } from '../../../../ZoeW/src/core/state';
import { DocumentEffects } from '../../../../ZoeW/src/app/components/shell/DocumentEffects';
import { androidWebKeyboardCover } from '../../../../ZoeW/src/app/behaviors/android-web-keyboard';
import { mount, step, unmount } from './native/react-harness';

const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const css = readFileSync(path.resolve(__dirname, '../../../../ZoeW/src/styles/react-root.css'), 'utf8').replace(/\s+/g, ' ');

function setUA(ua: string) {
    Object.defineProperty(window.navigator, 'userAgent', { configurable: true, get: () => ua });
    Object.defineProperty(window.navigator, 'userAgentData', { configurable: true, get: () => undefined });
}

function setNative(on: boolean) {
    (window as any).Capacitor = on ? { isNativePlatform: () => true, getPlatform: () => 'android' } : undefined;
}

function setWidth(width: number) {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
}

const CLOSED = { keyboardCover: 0, dataPanelSearchFocus: false, historyExpanded: false, isModalOpen: false, drawerOpen: false, notifyDrawerOpen: false };

const hasClass = (c: string) => document.body.classList.contains(c);

function state(cover: number, search: boolean, expanded = false, overlay: 'modal' | 'drawer' | 'notify' | '' = '') {
    step(() => {
        uiState.keyboardCover = cover;
        uiState.dataPanelSearchFocus = search;
        uiState.historyExpanded = expanded;
        uiState.isModalOpen = overlay === 'modal';
        uiState.drawerOpen = overlay === 'drawer';
        uiState.notifyDrawerOpen = overlay === 'notify';
    });
}

function rulesFor(selector: string): string[] {
    const out: string[] = [];
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (m[1].split(',').map((x) => x.trim()).includes(selector)) out.push(m[2].trim());
    }
    return out;
}

describe('PWA Android ៖ កាតប្រវត្តិឈរលើ keyboard', () => {
    beforeAll(() => {
        setUA(ANDROID_UA);
        setNative(false);
        setWidth(412);
        mount(<DocumentEffects />);
    });
    afterEach(() => {
        setUA(ANDROID_UA);
        setNative(false);
        setWidth(412);
        state(0, false);
    });
    afterAll(() => { unmount(); setNative(false); });

    it('ស្វែងរកលេខ + keyboard គ្រប ➜ `android-keyboard` + `chrome-hidden` · `--keyboard-cover` · `keyboardOpen` មិនប៉ះ · keyboard បិទ ➜ ត្រឡប់', () => {
        state(318, true);
        expect(hasClass('android-keyboard')).toBe(true);
        expect(hasClass('chrome-hidden')).toBe(true);
        expect(hasClass('keyboard-open')).toBe(false);
        expect(uiState.keyboardOpen).toBe(false);
        expect(uiState.chromeHidden).toBe(false);
        expect(document.documentElement.style.getPropertyValue('--keyboard-cover')).toBe('318px');
        state(0, true);
        expect(hasClass('android-keyboard')).toBe(false);
        expect(hasClass('chrome-hidden')).toBe(false);
    });

    it('ផ្ទាំងបង្រួម (history-expanded) + keyboard គ្រប ➜ ដូចគ្នា', () => {
        state(300, false, true);
        expect(hasClass('android-keyboard')).toBe(true);
        expect(hasClass('chrome-hidden')).toBe(true);
    });

    it('ទិសផ្ទុយ ៖ ទំព័រធម្មតា · APK · iPhone · ≥ 992px ➜ មិនប្រែ', () => {
        state(318, false);
        expect(hasClass('android-keyboard')).toBe(false);
        expect(hasClass('chrome-hidden')).toBe(false);
        setNative(true);
        expect(androidWebKeyboardCover({ ...CLOSED, keyboardCover: 318, dataPanelSearchFocus: true })).toBe(0);
        setNative(false);
        setUA(IPHONE_UA);
        expect(androidWebKeyboardCover({ ...CLOSED, keyboardCover: 318, dataPanelSearchFocus: true })).toBe(0);
        setUA(ANDROID_UA);
        setWidth(1024);
        expect(androidWebKeyboardCover({ ...CLOSED, keyboardCover: 318, dataPanelSearchFocus: true })).toBe(0);
        setWidth(412);
        expect(androidWebKeyboardCover({ ...CLOSED, keyboardCover: 318, dataPanelSearchFocus: true })).toBe(318);
    });

    it('ទិសផ្ទុយ ៖ keyboard ជារបស់ modal ឬផ្ទាំង ☰ · 🔔 (ទោះកាតប្រវត្តិពង្រីក ឬស្វែងរកនៅបើក) ➜ ទំព័រក្រោយមិនប្រែ · របា Tab មិនរើ', () => {
        for (const overlay of ['modal', 'drawer', 'notify'] as const) {
            state(300, true, true, overlay);
            expect(hasClass('android-keyboard')).toBe(false);
            expect(hasClass('chrome-hidden')).toBe(false);
        }
        state(300, false, true);
        expect(hasClass('android-keyboard')).toBe(true);
    });

    it('CSS ៖ `.app-pages` padding ក្រោម = គម្រប keyboard + `--page-extension` + ៨ ក្នុងស្ថានភាពស្វែងរក និងផ្ទាំងបង្រួម', () => {
        const decl = 'padding-bottom: calc(var(--keyboard-cover, 0px) + var(--page-extension, 0px) + 8px);';
        for (const sel of ['body.android-keyboard .app-pages:has(> .app-page.active > .page-side.search-focus)',
            'body.android-keyboard .app-pages.history-expanded']) {
            expect(rulesFor(sel).some((body) => body.includes(decl))).toBe(true);
        }
    });
});
