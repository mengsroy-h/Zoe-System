/**
 * ⛔ ផ្ទាំងលក្ខខណ្ឌប្រើប្រាស់ (សំណើម្ចាស់គម្រោង) ៖ អ្នកប្រើអាន ហើយចុច «យល់ព្រម» ឬ «មិនយល់ព្រម» មុន App boot។
 *    · «យល់ព្រម» បិទរហូតដល់អានដល់ចប់ ➜ ចុចបាន ➜ កត់ key `TERMS_ACCEPT_KEY` = `TERMS_VERSION` ហើយហៅ `onAccept` តែម្តង
 *    · អត្ថបទខ្លីពេញ ១ អេក្រង់ ➜ «យល់ព្រម» ចុចបានភ្លាម (មិនជាប់គាំងដោយគ្មានការរមូរ)
 *    · អេក្រង់ធំឡើងក្រោយបើក (បង្វិល · ប្តូរទំហំ) រហូតអត្ថបទពេញ ១ អេក្រង់ ➜ «យល់ព្រម» ចុចបាន (មិនជាប់គាំង)
 *    · «មិនយល់ព្រម» ➜ ផ្ទាំងបញ្ជាក់ ➜ «អានម្តងទៀត» ឬ «ចាកចេញ» ➜ មិនកត់ key · មិនហៅ `onAccept`
 *    · កំណែផ្សេង (ឬ key ខូច) ➜ មិនរាប់ថាយល់ព្រម ➜ ផ្ទាំងបង្ហាញម្តងទៀត
 *    · ទំនាក់ទំនង = Telegram អ្នកលក់ដដែលនឹងប្រអប់ Config/Activation (`SELLER_TELEGRAM_HANDLE`)
 *    · App Android ៖ `App` មិនទាន់ mount ➜ គ្មាននរណាស្តាប់ Back និងកំណត់ពណ៌ម៉ោង/ថ្មលើអេក្រង់ ➜ ផ្ទាំងនេះធ្វើខ្លួនឯង (A914)
 *    · លេខផ្នែករៀងគ្នា ១ ២ ៣ … ទំនាក់ទំនងចុងគេ · ប្រយោគ «សរសេរចូល Server ZTO តែពេល Sign» ត្រូវពិតតាមកូដ Function ៖ ផ្លូវសរសេរថ្មីទៅ ZTO ➜ តេស្តធ្លាក់ ➜ កែលក្ខខណ្ឌជាមុន
 *    ការវាស់ build ផលិតកម្មពិត (ឧបករណ៍ថ្មី ➜ គ្មាន navbar) នៅក្នុង `npm run smoke`។
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { uiState } from '../../../../ZoeW/src/core/state';
import { TermsGate } from '../../../../ZoeW/src/app/components/TermsGate';
import { SELLER_TELEGRAM_HANDLE } from '../../../../ZoeW/src/app/components/shell/SellerTelegramLink';
import { TERMS_SECTIONS, TERMS_VERSION, TERMS_VERSION_LABEL, termsAccepted } from '../../../../ZoeW/src/core/terms';
import { TERMS_ACCEPT_KEY } from '../../../../ZoeW/src/core/storage-keys';
import { byId, mount, step, unmount } from './native/react-harness';

const phone = vi.hoisted(() => ({ back: new Set<() => void>(), style: vi.fn(async (_options: { style: string; bar?: string }) => {}) }));
const native = vi.hoisted(() => ({
    minimizeApp: vi.fn(async () => {}),
    addListener: async (name: string, run: () => void) => { if (name === 'backButton') phone.back.add(run); return { remove: async () => { phone.back.delete(run); } }; }
}));
vi.mock('@capacitor/app', () => ({ App: native }));
vi.mock('@capacitor/core', () => ({ SystemBarsStyle: { Dark: 'DARK', Light: 'LIGHT', Default: 'DEFAULT' }, SystemBars: { setStyle: phone.style } }));

let layout = { scrollHeight: 1200, clientHeight: 400 };
const saved: Record<string, PropertyDescriptor | undefined> = {};

function stubLayout(): void {
    for (const key of ['scrollHeight', 'clientHeight'] as const) {
        saved[key] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, key);
        Object.defineProperty(HTMLElement.prototype, key, { configurable: true, get() { return layout[key]; } });
    }
}

function restoreLayout(): void {
    for (const key of Object.keys(saved)) {
        const d = saved[key];
        if (d) Object.defineProperty(HTMLElement.prototype, key, d);
        else delete (HTMLElement.prototype as any)[key];
    }
}

function scrollBodyTo(top: number): void {
    const body = byId('termsGateBody');
    step(() => {
        body.scrollTop = top;
        body.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
}

/* Vitest ប្រគល់ module ពិតឲ្យ `import()` ទី ២ ដែលមកមុន `import()` ទី ១ ចប់ ➜ រង់ចាំការចុះឈ្មោះស្តាប់ Back សិន */
const listening = () => vi.waitFor(() => expect(phone.back.size).toBe(1));

function click(id: string): void {
    step(() => { byId(id).click(); });
}

beforeEach(() => {
    localStorage.clear();
    layout = { scrollHeight: 1200, clientHeight: 400 };
    stubLayout();
});

afterEach(() => {
    unmount();
    restoreLayout();
    localStorage.clear();
});

describe('ផ្ទាំងលក្ខខណ្ឌប្រើប្រាស់ ZoeW', () => {
    it('បង្ហាញគ្រប់ផ្នែក និង Telegram អ្នកលក់', () => {
        mount(<TermsGate onAccept={() => {}} />);
        const text = byId('termsGate').textContent || '';
        for (const section of TERMS_SECTIONS) {
            expect(text).toContain(section.title);
            expect(text).toContain(section.body);
        }
        const link = byId('termsGate').querySelector('a[href="https://t.me/' + SELLER_TELEGRAM_HANDLE + '"]');
        expect(link).toBeTruthy();
        expect(/[\u0E00-\u0E7F]/.test(text)).toBe(false);
        expect(TERMS_VERSION_LABEL).toMatch(/^[០-៩]+$/);
        expect(text).toContain('កំណែ ' + TERMS_VERSION_LABEL + ' ');
    });

    it('លេខផ្នែករៀងគ្នា ហើយទំនាក់ទំនងនៅចុងគេ', () => {
        mount(<TermsGate onAccept={() => {}} />);
        const heads = [...byId('termsGateBody').querySelectorAll('h2')].map((h) => h.textContent || '');
        expect(heads.map((h) => h.split('. ')[0])).toEqual(heads.map((_h, i) => '០១២៣៤៥៦៧៨៩'[i + 1]));
        expect(heads.at(-1)).toContain('ទំនាក់ទំនង');
        expect(new Set(TERMS_SECTIONS.map((section) => section.title.split('. ')[1])).size).toBe(TERMS_SECTIONS.length);
    });

    it('⛔ «សរសេរចូល Server ZTO តែពេល Sign» ៖ ផ្លូវដែល Function ហៅទៅ ZTO ក្រៅពីការអាន មានតែក្នុង Sign', () => {
        const reads = ['/scan/get/order/detail', '/scan/page/scan', '/getUserInfo', '/zto/system/v1/doLogin', '/zto/basic/v1/billInfoQuery', '/zto/basic/v2/newBusinessCheck',
            '/zto/collect/v1/queryPreOrderByBillCode', '/zto/dispatch/v1/queryDispatchList', '/zto/locus/v1/queryTrackInfo', '/zto/picture/v1/querySignPic'];
        const signWrites = ['/zto/basic/v1/saveBillPic', '/zto/basic/v1/saveScanInfo', '/zto/sign/log/v1/add', '/zto/sign/log/v1/deleteByBillCode'];
        const root = path.resolve(__dirname, '../../../../ZoeW/netlify/functions');
        const files = readdirSync(root, { recursive: true }).map(String).filter((name) => /\.(js|cjs|mjs)$/.test(name));
        const found = new Map<string, Set<string>>();
        for (const name of files) {
            const source = readFileSync(path.join(root, name), 'utf8');
            for (const [, route] of source.matchAll(/(?:https:\/\/[a-z-]+\.ztoglobal\.(?:com|net))?(\/(?:(?:zto|scan)\/[A-Za-z0-9/_-]+|getUserInfo))['"`]/g)) found.set(route, (found.get(route) || new Set()).add(path.basename(name)));
        }
        expect([...found.keys()].sort()).toEqual([...reads, ...signWrites].sort());
        for (const route of signWrites) expect([...found.get(route)!].filter((name) => name !== 'zto-palm.js'), route).toEqual(['zto-palm-sign.js']);
        const palm = readFileSync(path.join(root, '_shared/zto-palm.js'), 'utf8');
        expect(signWrites.filter((route) => palm.includes("requestPalm('" + route)), 'zto-palm.js គ្រាន់តែស្គាល់ឈ្មោះផ្លូវ (header) មិនសរសេរ').toEqual([]);
        expect(TERMS_SECTIONS.filter((section) => section.body.includes('សរសេរចូល Server ZTO តែពេលចុះបញ្ជីទទួលកញ្ចប់ (Sign)'))).toHaveLength(1);
    });

    it('«យល់ព្រម» បិទរហូតអានដល់ចប់ ហើយកត់កំណែពេលចុច', () => {
        const onAccept = vi.fn();
        mount(<TermsGate onAccept={onAccept} />);
        const agree = byId('termsAgreeBtn') as HTMLButtonElement;
        expect(agree.disabled).toBe(true);
        click('termsAgreeBtn');
        expect(onAccept).not.toHaveBeenCalled();
        expect(localStorage.getItem(TERMS_ACCEPT_KEY)).toBe(null);
        scrollBodyTo(300);
        expect((byId('termsAgreeBtn') as HTMLButtonElement).disabled).toBe(true);
        scrollBodyTo(800);
        expect((byId('termsAgreeBtn') as HTMLButtonElement).disabled).toBe(false);
        click('termsAgreeBtn');
        expect(onAccept).toHaveBeenCalledTimes(1);
        expect(localStorage.getItem(TERMS_ACCEPT_KEY)).toBe(String(TERMS_VERSION));
        expect(termsAccepted()).toBe(true);
    });

    it('អត្ថបទពេញ ១ អេក្រង់ ➜ ចុច «យល់ព្រម» បានភ្លាម', () => {
        layout = { scrollHeight: 400, clientHeight: 400 };
        const onAccept = vi.fn();
        mount(<TermsGate onAccept={onAccept} />);
        expect((byId('termsAgreeBtn') as HTMLButtonElement).disabled).toBe(false);
        click('termsAgreeBtn');
        expect(onAccept).toHaveBeenCalledTimes(1);
    });

    it('អេក្រង់ធំឡើង (បង្វិល · ប្តូរទំហំ) រហូតអត្ថបទពេញ ១ អេក្រង់ ➜ «យល់ព្រម» ចុចបាន ដោយមិនបាច់រមូរ', () => {
        mount(<TermsGate onAccept={() => {}} />);
        expect((byId('termsAgreeBtn') as HTMLButtonElement).disabled).toBe(true);
        layout = { scrollHeight: 900, clientHeight: 900 };
        step(() => { window.dispatchEvent(new Event('resize')); });
        expect((byId('termsAgreeBtn') as HTMLButtonElement).disabled).toBe(false);
    });

    it('«មិនយល់ព្រម» ➜ បញ្ជាក់ ➜ «អានម្តងទៀត» ឬ «ចាកចេញ» មិនកត់ key', () => {
        const onAccept = vi.fn();
        mount(<TermsGate onAccept={onAccept} />);
        click('termsDeclineBtn');
        expect(byId('termsGate').getAttribute('data-terms-stage')).toBe('confirm');
        click('termsBackBtn');
        expect(byId('termsGate').getAttribute('data-terms-stage')).toBe('read');
        click('termsDeclineBtn');
        click('termsLeaveBtn');
        expect(byId('termsGate').getAttribute('data-terms-stage')).toBe('left');
        expect(document.getElementById('termsAgreeBtn')).toBe(null);
        click('termsReopenBtn');
        expect(byId('termsGate').getAttribute('data-terms-stage')).toBe('read');
        expect((byId('termsAgreeBtn') as HTMLButtonElement).disabled).toBe(true);
        expect(onAccept).not.toHaveBeenCalled();
        expect(localStorage.getItem(TERMS_ACCEPT_KEY)).toBe(null);
    });

    it.each([['android', 1], ['web', 0]] as const)('«ចាកចេញ» លើ %s ➜ បង្រួម App %i ដង', async (platform, times) => {
        native.minimizeApp.mockClear();
        (window as any).Capacitor = { isNativePlatform: () => platform === 'android', getPlatform: () => platform };
        try {
            mount(<TermsGate onAccept={() => {}} />);
            if (times) await listening();
            click('termsDeclineBtn');
            expect(native.minimizeApp).not.toHaveBeenCalled();
            click('termsLeaveBtn');
            if (times) await vi.waitFor(() => expect(native.minimizeApp).toHaveBeenCalled());
            else await new Promise((resolve) => setTimeout(resolve, 20));
            expect(native.minimizeApp).toHaveBeenCalledTimes(times);
            expect(byId('termsGate').getAttribute('data-terms-stage')).toBe('left');
        } finally { delete (window as any).Capacitor; }
    });

    it('កំណែផ្សេង ឬ key ខូច ➜ មិនរាប់ថាយល់ព្រម', () => {
        expect(termsAccepted()).toBe(false);
        localStorage.setItem(TERMS_ACCEPT_KEY, String(TERMS_VERSION - 1));
        expect(termsAccepted()).toBe(false);
        localStorage.setItem(TERMS_ACCEPT_KEY, 'true');
        expect(termsAccepted()).toBe(false);
        localStorage.setItem(TERMS_ACCEPT_KEY, String(TERMS_VERSION));
        expect(termsAccepted()).toBe(true);
    });
});

describe('App Android ៖ ផ្ទាំងលក្ខខណ្ឌមុន App ចាប់ផ្តើម', () => {
    const stage = () => byId('termsGate').getAttribute('data-terms-stage');
    const back = async () => { await listening(); step(() => { for (const run of [...phone.back]) run(); }); };
    beforeEach(() => { (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' }; native.minimizeApp.mockClear(); phone.style.mockClear(); });
    afterEach(async () => { delete (window as any).Capacitor; uiState.themeDark = false; unmount(); await vi.waitFor(() => expect(phone.back.size).toBe(0)); });

    it('⛔ Back ៖ អានលក្ខខណ្ឌ ➜ បង្រួម App · ផ្ទាំងសួរ ➜ បិទផ្ទាំងសួរ · ក្រោយ «ចាកចេញ» ➜ បង្រួម App · មិនកត់ key', async () => {
        mount(<TermsGate onAccept={() => {}} />);
        await back();
        expect(native.minimizeApp).toHaveBeenCalledTimes(1);
        expect(stage()).toBe('read');
        click('termsDeclineBtn');
        await back();
        expect(stage()).toBe('read');
        expect(native.minimizeApp).toHaveBeenCalledTimes(1);
        click('termsDeclineBtn');
        click('termsLeaveBtn');
        await vi.waitFor(() => expect(native.minimizeApp).toHaveBeenCalledTimes(2));
        await back();
        expect(native.minimizeApp).toHaveBeenCalledTimes(3);
        expect(stage()).toBe('left');
        expect(localStorage.getItem(TERMS_ACCEPT_KEY)).toBe(null);
    });

    it('«យល់ព្រម» ➜ ផ្ទាំងលែងស្តាប់ Back (App ស្តាប់ខ្លួនឯង) ទោះការចុះឈ្មោះស្តាប់មកក្រោយផ្ទាំងបាត់', async () => {
        layout = { scrollHeight: 400, clientHeight: 400 };
        mount(<TermsGate onAccept={() => {}} />);
        await listening();
        const run = [...phone.back][0];
        unmount();
        step(run);
        expect(native.minimizeApp).not.toHaveBeenCalled();
        mount(<TermsGate onAccept={() => {}} />);
        unmount();
        await new Promise((done) => setTimeout(done, 20));
        expect(phone.back.size).toBe(0);
    });

    it('⛔ «យល់ព្រម» មុនទូរស័ព្ទឆ្លើយការចុះឈ្មោះ ➜ ចម្លើយយឺតត្រូវបានដោះចេញ (App មិនស្តាប់ Back ២ ដង)', async () => {
        const register = native.addListener;
        let answer = () => {};
        const asked = vi.fn();
        native.addListener = async (name, run) => { asked(name); await new Promise<void>((done) => { answer = done; }); return register(name, run); };
        try {
            mount(<TermsGate onAccept={() => {}} />);
            await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(1));
            unmount();
            answer();
            await new Promise((done) => setTimeout(done, 20));
            expect(phone.back.size).toBe(0);
        } finally { native.addListener = register; }
    });

    for (const dark of [false, true]) {
        it('⛔ ម៉ោង និងថ្មលើអេក្រង់មើលឃើញលើផ្ទៃ' + (dark ? 'ងងឹត' : 'ភ្លឺ'), async () => {
            uiState.themeDark = dark;
            mount(<TermsGate onAccept={() => {}} />);
            await listening();
            const last = (bar: string) => phone.style.mock.calls.map(([o]) => o).filter((o) => !o.bar || o.bar === bar).at(-1)?.style;
            expect([last('StatusBar'), last('NavigationBar')]).toEqual(dark ? ['DARK', 'DARK'] : ['LIGHT', 'LIGHT']);
        });
    }

    it('web និង iPhone ៖ មិនហៅមុខងារទូរស័ព្ទ', async () => {
        delete (window as any).Capacitor;
        mount(<TermsGate onAccept={() => {}} />);
        await new Promise((done) => setTimeout(done, 20));
        expect(phone.back.size).toBe(0);
        expect(phone.style).not.toHaveBeenCalled();
    });
});
