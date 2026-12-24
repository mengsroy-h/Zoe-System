/**
 * ⛔ UI-1 ៖ កុំព្យូទ័រ (scanner ដៃ) ៖ បិទប្រអប់ (Escape · Enter · ប៊ូតុង) ខណៈ cursor នៅក្នុងប្រអប់អក្សររបស់ប្រអប់នោះ ➜ `safeFocusScanner()` ឃើញ
 *    `document.activeElement` នៅជាប្រអប់អក្សរ (browser ផ្លាស់ focus ចេញពីធាតុដែលលាក់តែនៅការគូរបន្ទាប់) ➜ ឈប់ ➜ focus ធ្លាក់ទៅ `body` ➜
 *    ការស្កេនបន្ទាប់ពី scanner ដៃបាត់។ ⛔ ប្រអប់អក្សរនៅក្នុងប្រអប់ដែលបិទហើយ មិនមែនជាការវាយរបស់អ្នកប្រើទេ ➜ scanner ត្រូវទទួល focus ·
 *    ទិសផ្ទុយ ៖ ប្រអប់អក្សរខាងក្រៅប្រអប់ (ស្វែងរកលេខ) ឬប្រអប់នៅបើក ➜ មិនលួច focus។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { securityState, uiState } from '../../../../ZoeW/src/core/state';
import { closeModal, openModalHelper } from '../../../../ZoeW/src/ui/modal';
import { AppPages } from '../../../../ZoeW/src/app/components/AppPages';
import { ExchangeRateModal } from '../../../../ZoeW/src/app/components/modals/ExchangeRateModal';
import { PhoneModal } from '../../../../ZoeW/src/app/components/modals/PhoneModal';
import '../../../../ZoeW/src/app/flush';
import { byId, mount, step, unmount } from './native/react-harness';

beforeEach(() => {
    step(() => {
        uiState.modalDisplay = {};
        uiState.modalStack = [];
        uiState.isModalOpen = false;
        securityState.appIsLocked = false;
    });
    mount(<><AppPages /><ExchangeRateModal /><PhoneModal /></>);
});

afterEach(() => { vi.restoreAllMocks(); unmount(); document.body.innerHTML = ''; });

const active = () => (document.activeElement as HTMLElement | null)?.id || '';

describe('UI-1 ៖ បិទប្រអប់ ➜ scanner ដៃទទួល focus វិញ (កុំព្យូទ័រ)', () => {
    it('ជាន់អប្បបរមា ៖ ធាតុពិតត្រូវ React គូរ · scanner ទទួល focus បាន', () => {
        expect(byId('hwScannerInput').tagName).toBe('INPUT');
        expect(byId('exchangeRateInput').tagName).toBe('INPUT');
        byId('hwScannerInput').focus();
        expect(active()).toBe('hwScannerInput');
    });

    it('⛔ cursor នៅក្នុងប្រអប់អក្សររបស់ប្រអប់ ➜ បិទ ➜ scanner ទទួល focus', () => {
        step(() => openModalHelper('exchangeRateModal'));
        byId('exchangeRateInput').focus();
        expect(active()).toBe('exchangeRateInput');
        step(() => closeModal('exchangeRateModal'));
        expect(active()).toBe('hwScannerInput');
    });

    it('ទិសផ្ទុយ ៖ ប្រអប់ពីរ ➜ បិទប្រអប់លើ ➜ ប្រអប់ក្រោមនៅបើក ➜ scanner មិនលួច focus', () => {
        step(() => openModalHelper('phoneModal'));
        step(() => openModalHelper('exchangeRateModal'));
        byId('exchangeRateInput').focus();
        step(() => closeModal('exchangeRateModal'));
        expect(active()).not.toBe('hwScannerInput');
    });

    it('ទិសផ្ទុយ ៖ ប្រអប់អក្សរខាងក្រៅប្រអប់ (អ្នកប្រើកំពុងវាយ) ➜ បិទប្រអប់ ➜ focus នៅដដែល', () => {
        step(() => openModalHelper('exchangeRateModal'));
        const outside = document.querySelector('.page-side input[type="text"], .page-side input[type="search"], .page-side input[type="tel"]') as HTMLElement | null;
        expect(outside).not.toBe(null);
        outside!.focus();
        step(() => closeModal('exchangeRateModal'));
        expect(document.activeElement).toBe(outside);
    });

    it('ទិសផ្ទុយ ៖ ទូរស័ព្ទ (គ្មានម៉ាស៊ីនស្កេនដៃ) ➜ បិទប្រអប់មិនទាញ focus ទៅប្រអប់ស្កេន · App ចាក់សោ ក៏មិនទាញ', () => {
        const closing = () => {
            step(() => openModalHelper('exchangeRateModal'));
            byId('exchangeRateInput').focus();
            step(() => closeModal('exchangeRateModal'));
            return active();
        };
        const agent = vi.spyOn(navigator, 'userAgent', 'get');
        for (const phone of ['Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)', 'Mozilla/5.0 (Linux; Android 16; Pixel 10) Mobile']) {
            agent.mockReturnValue(phone);
            expect(closing()).not.toBe('hwScannerInput');
        }
        agent.mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
        expect(closing()).toBe('hwScannerInput');
        (document.activeElement as HTMLElement).blur();
        step(() => { securityState.appIsLocked = true; });
        expect(closing()).not.toBe('hwScannerInput');
    });
});
