import { afterEach, expect, it } from 'vitest';
import { reportPalmSignRefusal } from '../../../../ZoeW/src/services/palm-sign-report';
import { APP_VERSION } from '../../../../ZoeW/src/core/version';

// ZTO បដិសេធ Sign ➜ Sentry ៖ ផ្ញើតែ code · reason · stage · httpStatus · ចំនួនសាក · នាទីក្នុងជួរ (ជាជាន់) · កំណែ — គ្មានតម្លៃដែលមកពី ZTO ក្រៅទម្រង់
const captured: { message: string; extra: any }[] = [];
function install(capture = (error: any, extra: any) => { captured.push({ message: String(error?.message), extra }); }) {
    captured.length = 0;
    (window as any).ZoeErrors = { capture };
}
afterEach(() => { delete (window as any).ZoeErrors; });

it('ទម្រង់ព្រឹត្តិការណ៍ ៖ zone palm-sign · message តាម code និង reason · កំណែ App', () => {
    install();
    reportPalmSignRefusal({ stage: 'receipt', code: 'ZTO_PALM_SIGN_MANUAL_REVIEW_REQUIRED', reason: 'different_request', status: 409, attempts: 2, queuedMs: 90000 });
    expect(captured).toEqual([{ message: 'ZTO Palm Sign refused: ZTO_PALM_SIGN_MANUAL_REVIEW_REQUIRED · different_request',
        extra: { zone: 'palm-sign', context: 'palm sign receipt', stage: 'receipt', code: 'ZTO_PALM_SIGN_MANUAL_REVIEW_REQUIRED', reason: 'different_request', httpStatus: 409, attempts: 2, queuedMinutes: 1, version: APP_VERSION } }]);
});

it('code ឬ reason ក្រៅទម្រង់ (barcode · ឈ្មោះ · សារ) ➜ UNKNOWN / មិនផ្ញើ', () => {
    install();
    for (const code of ['77130500000012', 'zto_lower', 'សុខា', { a: 1 }, 'A'.repeat(80), undefined]) reportPalmSignRefusal({ stage: 'dispatch', code, reason: 'ផ្ទះលេខ ១២ 012 345 678' });
    expect(captured.map((c) => [c.extra.code, c.extra.reason, c.message])).toEqual(Array(6).fill(['UNKNOWN', undefined, 'ZTO Palm Sign refused: UNKNOWN']));
    expect(JSON.stringify(captured)).not.toMatch(/77130500000012|សុខា|ផ្ទះ|012 345/);
});

it('នាទីក្នុងជួរជាជាន់ (0 · 1–9 · 10/20…/50 · 60+) · status/attempts មិនត្រឹមត្រូវ ➜ មិនផ្ញើ', () => {
    install();
    const minute = 60000;
    for (const queuedMs of [0, 30000, 9.5 * minute, 25 * minute, 59 * minute, 600 * minute, -1, NaN, undefined]) reportPalmSignRefusal({ stage: 'receipt', code: 'X', queuedMs });
    expect(captured.map((c) => c.extra.queuedMinutes)).toEqual([0, 0, 9, 20, 50, 60, undefined, undefined, undefined]);
    reportPalmSignRefusal({ stage: 'receipt', code: 'X', status: 9999, attempts: -1 });
    reportPalmSignRefusal({ stage: 'receipt', code: 'X', status: 401, attempts: 500 });
    expect(captured.slice(-2).map((c) => [c.extra.httpStatus, c.extra.attempts])).toEqual([[undefined, undefined], [401, 50]]);
});

it('គ្មាន ZoeErrors ឬ capture បោះកំហុស ➜ Sign មិនរងផលប៉ះពាល់', () => {
    expect(() => reportPalmSignRefusal({ stage: 'receipt', code: 'X' })).not.toThrow();
    install(() => { throw new Error('sentry down'); });
    expect(() => reportPalmSignRefusal({ stage: 'receipt', code: 'X' })).not.toThrow();
});
