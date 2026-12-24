/**
 * ⛔ ហាង Supabase មិនត្រូវទាញ SDK Firebase ពេលបើក App (មិនត្រូវការ) — តែ loader ត្រូវ fail-open ៖ Config Firebase · គ្មាន Config ·
 *    storage បោះ ➜ ទាញដូចធម្មតា។ ទិសផ្ទុយ ៖ ប្តូរ Config ទៅ Firebase ក្នុងវគ្គដដែល ➜ `waitForFirebaseSDK()` ទាញវាពេលត្រូវការ (មិនរង់ចាំ
 *    ការផ្ទុកដែលមិនដែលចាប់ផ្តើម)។
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { waitForFirebaseSDK } from '../../../../ZoeW/src/services/network';

const LOADER = fs.readFileSync(path.join(__dirname, '../../../../ZoeW', 'public', 'firebase-loader.js'), 'utf8');

function runLoader(storage: 'supabase' | 'firebase' | 'none' | 'throws', module: (url: string) => Promise<unknown> = () => new Promise(() => {})) {
    const imports: string[] = [];
    const store: Record<string, string> = {};
    if (storage === 'supabase') store.zoew_firebase_config = JSON.stringify({ supabaseUrl: 'https://abc.supabase.co', supabaseKey: 'sb_publishable_x' });
    if (storage === 'firebase') store.zoew_firebase_config = JSON.stringify({ databaseURL: 'https://x.firebaseio.com', apiKey: 'k' });
    const win: any = {
        dispatchEvent: vi.fn(() => true),
    };
    Object.defineProperty(win, 'localStorage', {
        get() {
            if (storage === 'throws') throw new Error('SecurityError');
            return { getItem: (k: string) => (k in store ? store[k] : null) };
        },
    });
    const ctx = vm.createContext({
        window: win,
        Event: class { constructor(public type: string) {} },
        Promise,
        JSON,
        __imp: (url: string) => { imports.push(url); return module(url); },
    });
    vm.runInContext(LOADER.replace(/\bimport\(/g, '__imp('), ctx);
    return { win, imports };
}

afterEach(() => {
    delete (window as any).loadFirebaseSDK;
    delete (window as any).firebaseSDK;
});

describe('firebase-loader ៖ ទាញ SDK Firebase តែពេលត្រូវការ', () => {
    it('Config Supabase ➜ មិនទាញ SDK Firebase ពេលបើក App', () => {
        const { imports, win } = runLoader('supabase');
        expect(imports).toEqual([]);
        expect(typeof win.loadFirebaseSDK).toBe('function');
    });

    it('Config Firebase ➜ ទាញ app · auth · database ពេលបើក App', () => {
        const { imports } = runLoader('firebase');
        expect(imports.length).toBe(3);
        expect(imports.every((u) => u.startsWith('https://www.gstatic.com/firebasejs/'))).toBe(true);
    });

    it('fail-open ៖ គ្មាន Config ឬ storage បោះ ➜ ទាញដូចធម្មតា', () => {
        expect(runLoader('none').imports.length).toBe(3);
        expect(runLoader('throws').imports.length).toBe(3);
    });

    it('⛔ module ទាំង ៣ មកដល់ ➜ App ទទួលមុខងារពិតគ្រប់ឈ្មោះ (WebSocket មុន) រួចប្រកាស · module ណាមួយបរាជ័យ ➜ មិនប្រកាស មិនបោះ', async () => {
        const order: string[] = [];
        const module = (url: string) => Promise.resolve(new Proxy({} as any, {
            get: (_target, name) => (name === 'then' ? undefined : name === 'forceWebSockets' ? () => { order.push('websocket'); } : url.replace(/.*firebase-|\.js/g, '') + '.' + String(name))
        }));
        const { win } = runLoader('firebase', module);
        win.dispatchEvent.mockImplementation((event: any) => { order.push(event.type); return true; });
        await vi.waitFor(() => expect(order).toEqual(['websocket', 'firebasesdkready']));
        const sdk = win.firebaseSDK;
        expect([sdk.initializeApp, sdk.signInWithEmailAndPassword, sdk.runTransaction, sdk.increment]).toEqual(
            ['app.initializeApp', 'auth.signInWithEmailAndPassword', 'database.runTransaction', 'database.increment']);
        expect(Object.entries(sdk).filter(([name, value]) => !String(value).endsWith('.' + name))).toEqual([]);
        expect(Object.keys(sdk).length).toBeGreaterThanOrEqual(25);
        const failed = runLoader('firebase', (url) => (url.includes('auth') ? Promise.reject(new Error('offline')) : module(url)));
        await new Promise((resolve) => setTimeout(resolve, 10));
        expect([failed.win.firebaseSDK, failed.win.dispatchEvent.mock.calls.length]).toEqual([undefined, 0]);
    });

    it('Config Supabase ➜ loadFirebaseSDK() ទាញម្តងគត់ ទោះហៅច្រើនដង', () => {
        const { imports, win } = runLoader('supabase');
        win.loadFirebaseSDK();
        win.loadFirebaseSDK();
        expect(imports.length).toBe(3);
    });

    it('ទិសផ្ទុយ ៖ waitForFirebaseSDK() ហៅ loadFirebaseSDK() ពេល SDK មិនទាន់មាន ហើយ resolve ពេល SDK មកដល់', async () => {
        const sdk = { initializeApp: () => null };
        (window as any).loadFirebaseSDK = vi.fn(() => {
            (window as any).firebaseSDK = sdk;
            window.dispatchEvent(new Event('firebasesdkready'));
        });
        await expect(waitForFirebaseSDK(1000)).resolves.toBe(sdk);
        expect((window as any).loadFirebaseSDK).toHaveBeenCalledTimes(1);
    });

    it('SDK មានរួច ➜ មិនហៅ loadFirebaseSDK() ទៀត', async () => {
        const sdk = { initializeApp: () => null };
        (window as any).firebaseSDK = sdk;
        (window as any).loadFirebaseSDK = vi.fn();
        await expect(waitForFirebaseSDK(1000)).resolves.toBe(sdk);
        expect((window as any).loadFirebaseSDK).not.toHaveBeenCalled();
    });
});
