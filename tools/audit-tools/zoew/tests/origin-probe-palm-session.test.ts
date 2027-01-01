/**
 * ⛔ A746 ការត្រួតជុំ ៣ ៖ ការសួរប្រភពពី ZTO Palm ដែល session ផុត (401 ZTO_AUTH_EXPIRED) ត្រូវប្រាប់ Login ZTO Palm ឲ្យ Login ឡើងវិញ
 *    ដូចការ Lookup ធម្មតា ដើម្បីការសួរលើកក្រោយទៅដល់ ZTO ពិត (មិនមែនរាប់ការសួរបរាជ័យដដែល រហូតដកកញ្ចប់ចិន ឬក្នុងស្រុកនៅ ៧ ថ្ងៃ)។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rejected = vi.hoisted(() => ({ calls: [] as any[] }));
vi.mock('../../../../ZoeW/src/features/zto-palm-session', async (importOriginal) => {
    const actual: any = await importOriginal();
    return { ...actual, noteZtoPalmSessionRejected: (cfg: any) => { rejected.calls.push(cfg); return true; } };
});

import { firebaseState } from '../../../../ZoeW/src/core/state';
import { getServerNow } from '../../../../ZoeW/src/core/clock';
import { ABANDON_AGE_MS } from '../../../../ZoeW/src/domain/time-limits';
import { barcodeOrigin, noteKnownOrigins, originProbeHolds } from '../../../../ZoeW/src/features/origin-probe';

const FIREBASE_HOST = 'https://shop.firebaseio.com';
const asked: string[] = [];
const reply = { status: 401, body: { code: 'ZTO_AUTH_EXPIRED', provider: 'zto-palm' } as any };
const flush = async (n = 100) => { for (let i = 0; i < n; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };

beforeEach(() => {
    rejected.calls.length = 0;
    reply.status = 401;
    reply.body = { code: 'ZTO_AUTH_EXPIRED', provider: 'zto-palm' };
    asked.length = 0;
    localStorage.clear();
    firebaseState.db = { name: 'palm-db-' + Math.random(), app: { options: { databaseURL: FIREBASE_HOST } } } as any;
    localStorage.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: FIREBASE_HOST }));
    localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, shop: FIREBASE_HOST,
        url: window.location.origin + '/.netlify/functions/zto-order-detail?palm=1&barcode={barcode}' }));
    vi.stubGlobal('fetch', vi.fn(async (input: any) => {
        asked.push(String(input));
        return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'Content-Type': 'application/json' } });
    }));
});

afterEach(() => {
    firebaseState.db = null;
    vi.unstubAllGlobals();
});

it('ប្រភពដែលហាងមុនបានដឹង មិនត្រូវប្រើក្នុង Database ហាងផ្សេង (រយៈពេលទុកខុសគ្នាតាមប្រទេស)', () => {
    noteKnownOrigins([{ code: 'UN0000000777', from: 'China' }]);
    expect(barcodeOrigin({ id: 'a' } as any, 'UN0000000777')).not.toBe('');
    firebaseState.db = { name: 'palm-db-next', app: { options: { databaseURL: FIREBASE_HOST } } } as any;
    expect(barcodeOrigin({ id: 'a' } as any, 'UN0000000777')).toBe('');
});

describe('A746 ៖ ការសួរប្រភព ZTO Palm session ផុត', () => {
    it('401 ZTO_AUTH_EXPIRED ➜ ប្រាប់ Login ZTO Palm ឲ្យ Login ឡើងវិញ · កញ្ចប់នៅរង់ចាំ (មិនដកភ្លាម)', async () => {
        const now = getServerNow();
        const createdAt = now - ABANDON_AGE_MS - 3600000;
        const row = { id: 'id_palm', isClosed: false, createdAt, barcodes: [{ code: 'UN0000000500', isClosed: false, createdAt }] };
        expect(originProbeHolds(row, createdAt, now, true).has('UN0000000500')).toBe(true);
        for (let i = 0; i < 50 && !asked.some((u) => u.includes('UN0000000500')); i++) await flush(10);
        await flush();
        expect(asked.some((u) => u.includes('UN0000000500')), 'បានសួរ ZTO').toBe(true);
        expect(rejected.calls, 'session ផុត ➜ Login ឡើងវិញ').toHaveLength(1);
        expect(originProbeHolds(row, createdAt, now, true).has('UN0000000500'), 'ការសួរមិនទាន់អស់ ➜ នៅរង់ចាំ').toBe(true);
    }, 30000);

    it('Palm ឆ្លើយ found:true តែគ្មានប្រភព (អានដំណើរកញ្ចប់ queryTrackInfo មិនបាន) ➜ មិនរាប់ថាឆ្លើយ ៖ កញ្ចប់នៅរង់ចាំ ហើយសួរម្តងទៀតក្រោយ', async () => {
        reply.status = 200;
        reply.body = { success: true, found: true, barcode: 'UN0000000501', provider: 'zto-palm', phone: '012345678' };
        const now = getServerNow();
        const createdAt = now - ABANDON_AGE_MS - 3600000;
        const row = { id: 'id_palm', isClosed: false, createdAt, barcodes: [{ code: 'UN0000000501', isClosed: false, createdAt }] };
        expect(originProbeHolds(row, createdAt, now, true).has('UN0000000501')).toBe(true);
        for (let i = 0; i < 50 && !asked.some((u) => u.includes('UN0000000501')); i++) await flush(10);
        await flush();
        expect(asked.filter((u) => u.includes('UN0000000501'))).toHaveLength(1);
        expect(originProbeHolds(row, createdAt, now, true).has('UN0000000501'), 'មិនទាន់ដឹងប្រភព ➜ នៅរង់ចាំ').toBe(true);
        expect(rejected.calls).toHaveLength(0);
    }, 30000);
});

it('ប្តូរហាងពេលកំពុងសួរប្រភពកញ្ចប់ហាងមុន ➜ កញ្ចប់ហាងថ្មីនៅតែត្រូវសួរ (មិនជាប់រង់ចាំរហូត)', async () => {
    const now = getServerNow(), createdAt = now - ABANDON_AGE_MS - 3600000;
    const row = (code: string) => ({ id: 'id_' + code, isClosed: false, createdAt, barcodes: [{ code, isClosed: false, createdAt }] });
    vi.stubGlobal('fetch', vi.fn((input: any) => {
        asked.push(String(input));
        return String(input).includes('UN0000000601') ? new Promise<Response>(() => {}) : Promise.resolve(new Response(JSON.stringify({ success: true, found: true, barcode: 'UN0000000602', from: 'China' }), { status: 200 }));
    }));
    expect(originProbeHolds(row('UN0000000601'), createdAt, now, true).has('UN0000000601')).toBe(true);
    for (let i = 0; i < 50 && !asked.length; i++) await flush(10);
    expect(asked.filter((u) => u.includes('UN0000000601'))).toHaveLength(1);
    firebaseState.db = { name: 'palm-db-next', app: { options: { databaseURL: FIREBASE_HOST } } } as any;
    expect(originProbeHolds(row('UN0000000602'), createdAt, now, true).has('UN0000000602')).toBe(true);
    for (let i = 0; i < 50 && !asked.some((u) => u.includes('UN0000000602')); i++) await flush(10);
    expect(asked.filter((u) => u.includes('UN0000000602'))).toHaveLength(1);
}, 30000);
