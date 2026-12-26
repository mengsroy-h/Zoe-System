// ផ្ទាំង Sign គូរពី state ពិត ៖ ស្ថានភាពកញ្ចប់នីមួយៗ · ចំនួនដែលស្កេន · ចំនួនដែលអាច Sign · ប៊ូតុងពិនិត្យ · ក្បាលថ្ងៃ · សារ GPS
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PalmSignQueueModal } from '../../../../ZoeW/src/app/components/modals/PalmSignQueueModal';
import { ZtoPalmSignModal } from '../../../../ZoeW/src/app/components/modals/ZtoPalmSignModal';
import { attachPalmSignStream, refTo } from '../../../../ZoeW/src/app/refs';
import { palmSignState } from '../../../../ZoeW/src/core/palm-sign-state';
import { dataState, securityState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { palmSignOutboxState } from '../../../../ZoeW/src/features/palm-sign-outbox';
import { acceptPalmSignBarcode, palmSignBlocked, cancelPalmSignConfirmation, checkZtoPalmSignStages, confirmPalmSignWarning, palmSignReadyCodes, recheckZtoPalmSign, removePalmSignScan, submitZtoPalmSign } from '../../../../ZoeW/src/features/zto-palm-sign';
import { capturePalmSignPhoto, palmSignLocation } from '../../../../ZoeW/src/services/palm-sign-camera';
import { byId, mount, step, unmount } from './native/react-harness';

const gps = vi.hoisted(() => ({ listeners: new Set<() => void>() }));
const camera = vi.hoisted(() => ({ log: [] as string[], opens: 0 }));
vi.mock('../../../../ZoeW/src/services/palm-sign-camera', () => ({ palmSignLocation: { status: 'idle' }, startPalmSignLocation: () => () => {},
    startPalmSignCamera: () => { const id = ++camera.opens; camera.log.push('បើក ' + id); return () => { camera.log.push('បិទ ' + id); }; },
    subscribePalmSignLocation: (cb: () => void) => { gps.listeners.add(cb); return () => { gps.listeners.delete(cb); }; }, capturePalmSignPhoto: vi.fn(), palmSignPhotoFromFile: vi.fn(), palmSignFramePhoto: vi.fn() }));
vi.mock('../../../../ZoeW/src/features/zto-palm-sign', async (original) => ({ ...await original<any>(), checkZtoPalmSignStages: vi.fn(async () => {}), recheckZtoPalmSign: vi.fn(async () => {}),
    confirmPalmSignWarning: vi.fn(async () => {}), cancelPalmSignConfirmation: vi.fn(), submitZtoPalmSign: vi.fn(async () => {}) }));

const PHOTO = '/9j/AAECAwQF/9k=';
const PALM = { enabled: true, url: 'https://zoew.test/.netlify/functions/zto-order-detail?palm=1&billCode={code}' };
const blank = () => ({ codes: [], selectedCodes: [], photos: {}, checked: {}, checking: false, dispatching: {}, dispatchResults: [], results: [], warnings: {}, problemScans: {}, confirmation: null,
    busy: false, message: '', signMan: 'អ្នកទទួល', itemId: 'r1', itemOf: {}, dayOf: {}, signWaiting: [] });
type Row = { photo?: boolean; checked?: boolean; dispatch?: [string, string?]; dispatching?: boolean; result?: [string, string, boolean?]; item?: string; day?: string };
function show(rows: Record<string, Row>, extra: any = {}) {
    const codes = Object.keys(rows), pick = (test: (row: Row) => unknown) => Object.fromEntries(codes.filter((code) => test(rows[code])).map((code) => [code, true]));
    step(() => Object.assign(palmSignState, blank(), {
        codes, selectedCodes: codes.filter((code) => rows[code].photo), photos: Object.fromEntries(codes.filter((code) => rows[code].photo).map((code) => [code, PHOTO])),
        checked: pick((row) => row.checked), dispatching: pick((row) => row.dispatching),
        dispatchResults: codes.filter((code) => rows[code].dispatch).map((code) => ({ code, state: rows[code].dispatch![0], message: rows[code].dispatch![1] || '', proof: rows[code].dispatch![0] === 'dispatched' ? 'p' : '' })),
        results: codes.filter((code) => rows[code].result).map((code) => ({ code, state: rows[code].result![0], message: rows[code].result![1], saved: rows[code].result![2] })),
        itemOf: Object.fromEntries(codes.map((code) => [code, rows[code].item || 'r1'])), dayOf: Object.fromEntries(codes.map((code) => [code, rows[code].day || '2026-12-23']))
    }, extra));
}
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>('#ztoPalmSignModal ' + selector)];
const states = () => Object.fromEntries(all('.palm-sign-code').map((row) => [row.querySelector('.palm-sign-code-no')!.textContent,
    [row.querySelector('.palm-sign-state')!.textContent, row.querySelector('.palm-sign-state')!.className.split(' ')[1], !!row.querySelector('.palm-sign-remove')]]));
const button = (text: string) => all('button').find((el) => el.textContent!.includes(text)) as HTMLButtonElement | undefined;
const READY: Row = { photo: true, checked: true, dispatch: ['dispatched'] };

beforeEach(() => {
    Object.assign(palmSignState, blank());
    Object.assign(dataState, { scanHistory: [], exchangeRateRiel: 4100 });
    palmSignLocation.status = 'idle';
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify(PALM));
    uiState.modalDisplay = { ...uiState.modalDisplay, ztoPalmSignModal: 'flex' };
    mount(<ZtoPalmSignModal />);
});
afterEach(() => { unmount(); appLocalStore.removeItem('zoew_lookup_api_config'); uiState.modalDisplay = { ...uiState.modalDisplay, ztoPalmSignModal: 'none' }; Object.assign(palmSignState, blank()); vi.clearAllMocks(); vi.restoreAllMocks(); });

it('កញ្ចប់នីមួយៗបង្ហាញស្ថានភាពរបស់ខ្លួន · រូបដែល Sign រួច ក្នុងជួរ ឬមិនដឹងលទ្ធផល ដកមិនបាន ➜ គ្មានប៊ូតុង «✕» · រាប់តែកញ្ចប់ដែលអាច Sign', () => {
    show({
        W1: {}, W2: { dispatch: ['dispatched'] }, W3: { photo: true }, W4: { photo: true, checked: true }, OK1: READY, D1: { photo: true, checked: true, dispatching: true },
        D2: { photo: true, checked: true, dispatch: ['failed', 'ZTO បដិសេធ'] }, D3: { photo: true, checked: true, dispatch: ['unknown', 'មិនទាន់ដឹង'] },
        Q1: { ...READY, result: ['queued', 'ក្នុងជួរ'] }, U1: { ...READY, result: ['unknown', 'មិនដឹងលទ្ធផល'] }, S1: { ...READY, result: ['signed', 'Sign រួច', true] },
        S2: { ...READY, result: ['signed', 'មិនទាន់កត់', false] }, S3: { result: ['signed', 'Sign នៅ ZTO', true] }, F1: { ...READY, result: ['failed', 'រក្សាទុកមិនបាន'] }
    });
    expect(states()).toEqual({
        W1: ['⏳ រង់ចាំស្កេន', 'is-wait', false], W2: ['🚚 ចែកចាយរួច · ⏳ រង់ចាំស្កេន', 'is-wait', false],
        W3: ['⚠️ មិនទាន់ពិនិត្យ ZTO — ចុច «🔄 ពិនិត្យស្ថានភាព ZTO»', 'is-warn', true], W4: ['✅ បានស្កេន', 'is-ready', true], OK1: ['✅ រួចរាល់ Sign', 'is-ok', true], D1: ['⏳ កំពុងចែកចាយក្នុង ZTO…', 'is-ready', true],
        D2: ['ZTO បដិសេធ', 'is-error', true], D3: ['មិនទាន់ដឹង', 'is-warn', true], Q1: ['ក្នុងជួរ', 'is-warn', false], U1: ['មិនដឹងលទ្ធផល', 'is-warn', false],
        S1: ['Sign រួច', 'is-ok', false], S2: ['មិនទាន់កត់', 'is-warn', false], S3: ['Sign នៅ ZTO', 'is-ok', false], F1: ['រក្សាទុកមិនបាន', 'is-error', true]
    });
    step(() => { palmSignState.checking = true; });
    expect(states().W3, 'កំពុងពិនិត្យពិត (A981)').toEqual(['⏳ កំពុងពិនិត្យ ZTO…', 'is-ready', true]);
    step(() => { palmSignState.checking = false; });
    expect(all('.palm-sign-list-head')[0].textContent).toBe('📦 កញ្ចប់ 14 📷 បានស្កេន 12/14');
    expect([button('✍️ Sign')!.textContent, button('✍️ Sign')!.disabled]).toEqual(['✍️ Sign (2)', false]);
    expect(palmSignReadyCodes(), 'ច្បាប់ដែលផ្ញើពិត ដូចចំនួនលើប៊ូតុង').toEqual(['OK1', 'F1']);
});

describe('ប៊ូតុងពិនិត្យ ZTO បង្ហាញតែពេលត្រូវការ', () => {
    const STAGES = '🔄 ពិនិត្យស្ថានភាព ZTO', RESULT = '🔄 ពិនិត្យ ZTO';
    const shown = () => [button(STAGES), all('button').find((el) => el.textContent === RESULT)].map((el) => !!el);
    it.each<[string, Record<string, Row>, any, boolean[]]>([
        ['ពិនិត្យរួចទាំងអស់', { A: READY, B: { checked: true } }, {}, [false, false]],
        ['កញ្ចប់មួយមិនទាន់ពិនិត្យ', { A: READY, B: {} }, {}, [true, false]],
        ['កំពុងពិនិត្យ', { A: READY, B: {} }, { checking: true }, [false, false]],
        ['មិនទាន់ពិនិត្យ តែ Sign រួច', { A: { result: ['signed', 'រួច', true] }, B: { checked: true } }, {}, [false, false]],
        ['លទ្ធផលមិនដឹង', { A: { checked: true, result: ['unknown', '?'] } }, {}, [false, true]],
        ['Sign រួច តែមិនទាន់កត់ក្នុង App', { A: { checked: true, result: ['signed', 'រួច', false] } }, {}, [false, true]],
        ['Sign រួចមិនទាន់ពិនិត្យ + កញ្ចប់ផ្សេងមិនដឹងលទ្ធផល', { A: { result: ['signed', 'រួច', true] }, B: { checked: true, result: ['unknown', '?'] } }, {}, [false, true]],
        ['កំពុងផ្ញើក្នុងជួរ', { A: { checked: true, result: ['queued', '⏳'] } }, {}, [false, false]]
    ])('%s', (_name, rows, extra, expected) => {
        show(rows, extra);
        expect(shown()).toEqual(expected);
        if (shown()[0]) { step(() => button(STAGES)!.click()); expect(checkZtoPalmSignStages).toHaveBeenCalledTimes(1); }
        if (shown()[1]) { step(() => all('button').find((el) => el.textContent === RESULT)!.click()); expect(recheckZtoPalmSign).toHaveBeenCalledTimes(1); }
    });
});

it('កញ្ចប់ពីជួរច្រើនថ្ងៃ ➜ ក្បាលថ្ងៃមួយក្នុងមួយជួរ ជាមួយចំនួនកញ្ចប់របស់វា', () => {
    show({ A: { item: 'r1', day: '2026-12-23' }, B: { item: 'r1', day: '2026-12-23' }, C: { item: 'r1', day: '2026-12-23' }, D: { item: 'r2', day: '2026-12-20' } });
    expect(all('.palm-sign-day').map((row) => [...row.children].map((el) => el.textContent))).toEqual([['📅 2026-12-23 · ជួរដែលបានចុច', '3 កញ្ចប់'], ['📅 2026-12-20', '1 កញ្ចប់']]);
    show({ A: { item: 'r1' }, B: { item: 'r1' } });
    expect(all('.palm-sign-day')).toEqual([]);
});

it('ស្ថានភាព GPS ប្តូរពេលផ្ទាំងបើក ➜ សារប្តូរតាម · ទីតាំងមក ➜ សារបាត់ · បិទផ្ទាំង ➜ ឈប់ស្តាប់', () => {
    const resized: string[] = [];
    const add = vi.spyOn(window, 'addEventListener').mockImplementation((name) => { resized.push('+' + name); });
    const drop = vi.spyOn(window, 'removeEventListener').mockImplementation((name) => { resized.push('-' + name); });
    show({ A: {} });
    step(() => { palmSignState.generation++; });
    const hint = () => all('.palm-sign-hint').map((el) => el.textContent!.trim()).filter((text) => /📍|⚠️/.test(text));
    const turn = (status: typeof palmSignLocation.status) => { step(() => { palmSignLocation.status = status; gps.listeners.forEach((cb) => cb()); }); return hint().join(); };
    expect(hint()).toEqual([]);
    expect(gps.listeners.size).toBe(1);
    expect(turn('waiting')).toContain('កំពុងរកទីតាំង GPS');
    expect(turn('denied')).toContain('សូមអនុញ្ញាតទីតាំង');
    expect(turn('unavailable')).toContain('មិនទាន់ទទួល GPS');
    expect(turn('ready')).toBe('');
    step(() => { uiState.modalDisplay = { ...uiState.modalDisplay, ztoPalmSignModal: 'none' }; });
    expect(gps.listeners.size).toBe(0);
    const count = (sign: string) => resized.filter((name) => name === sign + 'resize').length;
    expect([count('+') > 0, count('+') + 1]).toEqual([true, count('-')]);
    add.mockRestore(); drop.mockRestore();
});

it('កញ្ចប់ដែល Sign រួច ៖ ដករូប ឬស្កេនម្តងទៀតមិនប្រែអ្វី', () => {
    Object.assign(palmSignState, { mode: true, generation: 7 });
    show({ A: { ...READY, result: ['signed', 'រួច', true] }, B: READY });
    step(() => { removePalmSignScan('A'); removePalmSignScan('B'); });
    expect(Object.keys(palmSignState.photos)).toEqual(['A']);
    let taken: unknown;
    step(() => { taken = acceptPalmSignBarcode('A', PHOTO); });
    expect([taken, palmSignState.message, palmSignState.selectedCodes]).toEqual([true, '✅ A Sign រួចហើយ', ['A']]);
});

it('ស្ទ្រីមកាមេរ៉ាចូលវីដេអូរបស់ផ្ទាំង Sign ហើយចេញពេលបិទ', async () => {
    const video = document.createElement('video');
    const play = vi.fn(async () => {});
    Object.defineProperty(video, 'play', { value: play });
    Object.defineProperty(video, 'srcObject', { value: null, writable: true });
    refTo('palmSignVideo')(video);
    try {
        const stream = { id: 'cam' } as unknown as MediaStream;
        await attachPalmSignStream(stream);
        expect([video.srcObject, play.mock.calls.length]).toEqual([stream, 1]);
        await attachPalmSignStream(null);
        expect([video.srcObject, play.mock.calls.length]).toEqual([null, 1]);
    } finally { refTo('palmSignVideo')(null); }
    await expect(attachPalmSignStream(null), 'ផ្ទាំងបិទរួច').resolves.toBeUndefined();
});

const flushed = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); step(() => {}); };
const typeInto = (id: string, value: string) => step(() => {
    const field = byId(id) as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
});

describe('ប៊ូតុង និងវាលក្នុងផ្ទាំង Sign ធ្វើការពិត', () => {
    const key = (name: string) => () => {
        const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
        byId('palmSignBarcode').dispatchEvent(event);
        return event.defaultPrevented;
    };
    const submit = () => { byId('palmSignBarcode').closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); return true; };
    it.each<[string, () => boolean]>([['Enter ពីម៉ាស៊ីនស្កេន', key('Enter')], ['Tab ពីម៉ាស៊ីនស្កេន', key('Tab')], ['ប៊ូតុង «＋ បន្ថែម»', submit]])('%s ➜ ថតរូបនៅពេលនោះ ហើយដាក់លើកញ្ចប់ត្រឹមត្រូវ', async (_name, act) => {
        vi.mocked(capturePalmSignPhoto).mockResolvedValue(PHOTO);
        show({ A: {}, B: {} });
        typeInto('palmSignBarcode', 'B');
        let prevented = false;
        step(() => { prevented = act(); });
        await flushed();
        expect(prevented).toBe(true);
        expect([palmSignState.photos, palmSignState.selectedCodes]).toEqual([{ B: PHOTO }, ['B']]);
        expect((byId('palmSignBarcode') as HTMLInputElement).value, 'វាលទទេសម្រាប់កញ្ចប់បន្ទាប់').toBe('');
        expect(states().B[0]).toBe('⚠️ មិនទាន់ពិនិត្យ ZTO — ចុច «🔄 ពិនិត្យស្ថានភាព ZTO»');
    });

    it('អក្សរធម្មតា ឬវាលទទេ + Enter ➜ មិនថតរូប · កំពុងថត ➜ មិនថតស្ទួន ហើយវាលទទួលកញ្ចប់បន្ទាប់បាន (A862)', async () => {
        let ready!: (photo: string) => void;
        vi.mocked(capturePalmSignPhoto).mockImplementation(() => new Promise((resolve) => { ready = resolve; }));
        show({ A: {}, B: {} });
        step(() => { key('Enter')(); });
        typeInto('palmSignBarcode', 'B');
        step(() => { key('5')(); });
        expect(capturePalmSignPhoto).not.toHaveBeenCalled();
        step(() => { key('Enter')(); });
        await flushed();
        const box = byId('palmSignBarcode') as HTMLInputElement;
        expect([box.value, box.disabled, all('.palm-sign-camera-idle').length], 'កាមេរ៉ានៅបើក · វាលទទេរង់ចាំកញ្ចប់បន្ទាប់').toEqual(['', false, 0]);
        const readyB = ready;
        typeInto('palmSignBarcode', 'B');
        step(() => { submit(); });
        expect(capturePalmSignPhoto, 'កញ្ចប់ដដែលកំពុងថត').toHaveBeenCalledTimes(1);
        typeInto('palmSignBarcode', 'A');
        step(() => { submit(); });
        expect(capturePalmSignPhoto).toHaveBeenCalledTimes(2);
        ready('/9j/A');
        readyB(PHOTO);
        await flushed();
        expect(palmSignState.photos, 'រូបនីមួយៗចូលកញ្ចប់របស់វា').toEqual({ A: '/9j/A', B: PHOTO });
    });

    it('បិទផ្ទាំងពេលកំពុងថត ➜ រូបមិនចូលការងារ Sign ថ្មី', async () => {
        let ready!: (photo: string) => void;
        vi.mocked(capturePalmSignPhoto).mockImplementation(() => new Promise((resolve) => { ready = resolve; }));
        show({ A: {} });
        typeInto('palmSignBarcode', 'A');
        step(() => { key('Enter')(); });
        step(() => { palmSignState.generation++; });
        ready(PHOTO);
        await flushed();
        expect(palmSignState.photos).toEqual({});
    });

    it.each([['ផ្ទាំងនៅដដែល', false], ['ផ្ទាំងត្រូវបិទ ហើយបើកសម្រាប់អតិថិជនផ្សេង', true]])('ថតរូបមិនបាន ៖ %s', async (_name, moved) => {
        let fail!: (error: Error) => void;
        vi.mocked(capturePalmSignPhoto).mockImplementation(() => new Promise((_resolve, reject) => { fail = reject; }));
        uiState.toasts = [];
        show({ A: {} });
        typeInto('palmSignBarcode', 'A');
        step(() => { key('Enter')(); });
        if (moved) step(() => { palmSignState.generation++; });
        fail(new Error('camera gone'));
        await flushed();
        const said = [palmSignState.message, ...uiState.toasts.map((toast: any) => toast.msg)].filter((text) => text.includes('ចាប់រូបភាពមិនបាន'));
        expect(said.length > 0).toBe(!moved);
    });

    it('«🔄 កាមេរ៉ា» ចុចម្ដងណាក៏បិទកាមេរ៉ាចាស់ រួចបើកថ្មី', () => {
        camera.log.length = 0; camera.opens = 0;
        show({ A: {} });
        step(() => { palmSignState.generation++; });
        const before = camera.log.length;
        const current = camera.opens;
        for (let i = 0; i < 3; i++) step(() => { button('🔄 កាមេរ៉ា')!.click(); });
        expect(camera.log.slice(before)).toEqual([0, 1, 2].flatMap((i) => ['បិទ ' + (current + i), 'បើក ' + (current + i + 1)]));
    });

    it.each<[string, Record<string, Row>, any, boolean]>([
        ['នៅមានកញ្ចប់ត្រូវស្កេន', { A: {}, B: READY }, {}, true], ['កំពុង Sign', { A: {} }, { busy: true }, false],
        ['សារព្រមានពី ZTO រង់ចាំចម្លើយ', { A: {} }, { confirmation: { code: 'A', message: 'x', current: () => true } }, false],
        ['Sign រួចទាំងអស់', { A: { ...READY, result: ['signed', 'Sign រួច', true] } }, {}, false]
    ])('«🔄 កាមេរ៉ា» បង្ហាញតែពេលស្កេនបាន ៖ %s', (_name, rows, extra, wanted) => {
        show(rows, extra);
        expect(!!button('🔄 កាមេរ៉ា')).toBe(wanted);
    });
    it('ឈ្មោះអ្នកទទួលដែលវាយ ចូលការងារ Sign · គ្មានឈ្មោះ ➜ ប៊ូតុង Sign បិទ', () => {
        show({ A: READY }, { signMan: '' });
        const sign = () => all('.palm-sign-submit')[0] as HTMLButtonElement;
        expect(sign().disabled).toBe(true);
        typeInto('palmSignName', 'សុខា');
        expect(palmSignState.signMan).toBe('សុខា');
        expect([sign().disabled, sign().textContent]).toEqual([false, '✍️ Sign (1)']);
        step(() => { sign().click(); });
        expect(submitZtoPalmSign).toHaveBeenCalledTimes(1);
    });

    it('សារព្រមានពី ZTO ៖ «បញ្ជាក់ និងបន្ត» និង «បោះបង់» ហៅផ្លូវរៀងខ្លួន', () => {
        show({ A: READY }, { confirmation: { code: 'A', message: 'ព្រមាន' } });
        expect(all('[role="alertdialog"]')[0].textContent).toContain('⚠️ បញ្ជាក់កញ្ចប់ · A');
        const inside = (text: string) => all('[role="alertdialog"] button').find((el) => el.textContent === text)!;
        step(() => { inside('បោះបង់').click(); });
        expect([vi.mocked(cancelPalmSignConfirmation).mock.calls.length, vi.mocked(confirmPalmSignWarning).mock.calls.length]).toEqual([1, 0]);
        step(() => { inside('បញ្ជាក់ និងបន្ត').click(); });
        expect([vi.mocked(cancelPalmSignConfirmation).mock.calls.length, vi.mocked(confirmPalmSignWarning).mock.calls.length]).toEqual([1, 1]);
    });

    it('✕ ដកតែរូបកញ្ចប់នោះ · «📷» និង «🖼» បើកវាលរូបរៀងខ្លួន · «បិទ» បិទផ្ទាំង', () => {
        show({ A: READY, B: READY });
        step(() => { all('[aria-label="ដករូប A"]')[0].click(); });
        expect([Object.keys(palmSignState.photos), palmSignState.selectedCodes]).toEqual([['B'], ['B']]);
        const opened: string[] = [];
        for (const id of ['palmSignPhotoInput', 'palmSignGalleryInput']) byId(id).addEventListener('click', (event) => { opened.push(id); event.preventDefault(); });
        step(() => { all('[aria-label="ថតរូបកញ្ចប់"]')[0].click(); });
        step(() => { all('[aria-label="ជ្រើសរូបពី Gallery"]')[0].click(); });
        expect(opened).toEqual(['palmSignPhotoInput', 'palmSignGalleryInput']);
        step(() => { all('.palm-sign-actions .btn-cancel')[0].click(); });
        expect(uiState.modalDisplay.ztoPalmSignModal).not.toBe('flex');
        expect(all('.palm-sign-content')).toEqual([]);
    });
});

it('ផ្ទាំង «ការងារ Sign» ៖ ផ្ទាំង «រង់ចាំ» និង «សង្គ្រោះ» ប្តូរទៅមក · ចាក់សោ ➜ លាក់លេខកញ្ចប់ · «បិទ»', () => {
    unmount();
    const job = (code: string, extra = {}) => ({ id: 'job-' + code, code, message: 'សារ ' + code, warning: false, phase: 'action', ...extra });
    Object.assign(palmSignOutboxState, { rows: [job('W1'), job('W2')], recoveryRows: [job('R1', { recovery: true })], message: '', unreadable: 0 });
    uiState.modalDisplay = { ...uiState.modalDisplay, palmSignQueueModal: 'flex' };
    try {
        mount(<PalmSignQueueModal />);
        const listed = () => [...document.querySelectorAll('#palmSignQueueModal h4')].map((el) => el.textContent);
        const tab = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('#palmSignQueueModal .sign-queue-tabs button')].find((el) => el.textContent === text)!;
        expect(listed()).toEqual(['W1', 'W2']);
        step(() => { tab('សង្គ្រោះ 1').click(); });
        expect([listed(), tab('សង្គ្រោះ 1').getAttribute('aria-pressed')]).toEqual([['R1'], 'true']);
        step(() => { tab('រង់ចាំ 2').click(); });
        expect([listed(), tab('រង់ចាំ 2').getAttribute('aria-pressed')]).toEqual([['W1', 'W2'], 'true']);
        step(() => { securityState.appIsLocked = true; });
        expect([listed(), document.getElementById('palmSignQueueModal')!.textContent!.includes('W1')]).toEqual([[], false]);
        step(() => { securityState.appIsLocked = false; });
        step(() => { document.querySelector<HTMLButtonElement>('#palmSignQueueModal .sign-queue-close button')!.click(); });
        expect(uiState.modalDisplay.palmSignQueueModal).not.toBe('flex');
    } finally {
        securityState.appIsLocked = false;
        Object.assign(palmSignOutboxState, { rows: [], recoveryRows: [] });
    }
});

it('ផ្ទាំង «ការងារ Sign» ៖ គ្មានកញ្ចប់ ➜ គ្មានឆ្នូតទទេ · មានតែការងារដែលអានមិនបាន ➜ មិនប្រាប់ថា «គ្មានការងារ»', () => {
    unmount();
    const job = { id: 'job-W1', code: 'W1', message: 'សារ W1', warning: false, phase: 'action' };
    const seen = () => [document.querySelectorAll('#palmSignQueueModal .sign-queue-tabs').length, document.querySelectorAll('#palmSignQueueModal .sign-queue-tabs button').length,
        document.querySelector('#palmSignQueueModal .sign-queue-empty')?.textContent || '', document.querySelector('#palmSignQueueModal [role="alert"]')?.textContent || ''];
    Object.assign(palmSignOutboxState, { rows: [], recoveryRows: [], message: '', unreadable: 0 });
    uiState.modalDisplay = { ...uiState.modalDisplay, palmSignQueueModal: 'flex' };
    try {
        mount(<PalmSignQueueModal />);
        expect(seen()).toEqual([0, 0, 'គ្មានការងារ Sign រង់ចាំ។', '']);
        step(() => Object.assign(palmSignOutboxState, { message: '⚠️ អានមិនបាន ២', unreadable: 2 }));
        expect(seen()).toEqual([0, 0, '', '⚠️ អានមិនបាន ២']);
        step(() => Object.assign(palmSignOutboxState, { rows: [job] }));
        expect(seen()).toEqual([1, 1, '', '⚠️ អានមិនបាន ២']);
        step(() => Object.assign(palmSignOutboxState, { rows: [], recoveryRows: [{ ...job, recovery: true }], message: '', unreadable: 0 }));
        expect(seen()).toEqual([1, 1, '', '']);
    } finally { Object.assign(palmSignOutboxState, { rows: [], recoveryRows: [], message: '', unreadable: 0 }); }
});

it('ជួរកំពុងសរសេរ ៖ កញ្ចប់ដែលចូលជួរ Sign រួច ➜ មិនប្រាប់ឲ្យរង់ចាំ · កញ្ចប់មិនទាន់ Sign ➜ ប្រាប់', () => {
    dataState.scanHistory = [{ id: 'r1', phone: '012345678', isClosed: false, scanPending: { token: 'other_phone' }, barcodes: [{ code: 'Q', isClosed: false }, { code: 'N', isClosed: false }] }] as any;
    show({ Q: { ...READY, result: ['queued', 'ក្នុងជួរ'] }, N: READY });
    expect([palmSignBlocked('Q'), palmSignBlocked('N')]).toEqual(['', expect.stringContaining('⏳')]);
});
