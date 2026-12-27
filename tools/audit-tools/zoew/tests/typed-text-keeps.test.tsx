import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { palmSignState } from '../../../../ZoeW/src/core/palm-sign-state';
import { firebaseState, scanState, securityState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { ActivationModal } from '../../../../ZoeW/src/app/components/modals/ActivationModal';
import { ZtoPalmSignModal } from '../../../../ZoeW/src/app/components/modals/ZtoPalmSignModal';
import { noteScannerKeyDown, setupHardwareScanner } from '../../../../ZoeW/src/app/behaviors/scanner-input';
import { setPalmSignName } from '../../../../ZoeW/src/features/zto-palm-sign';

vi.mock('../../../../ZoeW/src/services/palm-sign-camera', async (load) => ({ ...await load<object>(), startPalmSignCamera: () => () => {}, startPalmSignLocation: () => () => {} }));

const SRC = resolve(import.meta.dirname, '../../../../ZoeW/src/app');
const CODE = '771300000101';
let root: Root | null = null, host: HTMLElement | null = null;

const settle = () => act(async () => { await Promise.resolve(); });
const box = (id: string) => document.getElementById(id) as HTMLInputElement;

async function mount(view: ReactElement) {
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    await act(async () => { root!.render(view); });
}

function browserPuts(el: HTMLInputElement, value: string, caret: number) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.setSelectionRange(caret, caret);
    el.dispatchEvent(new InputEvent('input', { bubbles: true }));
}

beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: (_: string, __: boolean, text: string) => {
        const el = document.activeElement as HTMLInputElement, at = el.selectionStart ?? el.value.length;
        browserPuts(el, el.value.slice(0, at) + text + el.value.slice(el.selectionEnd ?? at), at + text.length);
        return true;
    } });
    palmSignState.codes = [CODE];
    palmSignState.signMan = '';
    viewState.invitationCode = '';
    uiState.modalStack = ['ztoPalmSignModal'];
    uiState.isModalOpen = true;
    uiState.modalDisplay = { ...uiState.modalDisplay, ztoPalmSignModal: 'flex' };
    await mount(<><ZtoPalmSignModal /><ActivationModal /></>);
});

afterEach(async () => {
    await act(async () => { root?.unmount(); });
    host?.remove();
    uiState.modalStack = [];
    uiState.isModalOpen = false;
    uiState.modalDisplay = { ...uiState.modalDisplay, ztoPalmSignModal: 'none' };
    palmSignState.codes = [];
    palmSignState.signMan = '';
    viewState.invitationCode = '';
    Reflect.deleteProperty(document, 'execCommand');
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const HELD: Record<string, () => string> = { palmSignName: () => palmSignState.signMan, licenseInvitationCode: () => viewState.invitationCode };

describe('ប្រអប់អក្សរដែល store កាន់តម្លៃ', () => {
    it('បញ្ជីពេញ ៖ ប្រអប់អក្សរថ្មីដែលមាន value ត្រូវចូលតេស្តនេះ', () => {
        const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.tsx'));
        const found = files.flatMap((name) => [...readFileSync(join(SRC, name), 'utf8').matchAll(/<(?:input|textarea)\b(?:[^>]|=>)*?>/g)].map(([tag]) => tag)
            .filter((tag) => /\bvalue=\{/.test(tag) && !/\breadOnly\b/.test(tag)).map((tag) => (tag.match(/\bid="([^"]+)"/) || ['', tag])[1]));
        expect(found.sort()).toEqual([...Object.keys(HELD), 'palmSignBarcode'].sort());
    });

    it.each(Object.keys(HELD))('%s ៖ កែនៅកណ្តាលពាក្យ ➜ cursor នៅកន្លែងដែលវាយ', async (id) => {
        const el = box(id);
        el.focus();
        await act(async () => { browserPuts(el, 'SOKHA', 5); });
        await act(async () => { browserPuts(el, 'SOKXHA', 4); });
        expect([el.value, el.selectionStart, HELD[id]()]).toEqual(['SOKXHA', 4, 'SOKXHA']);
        await act(async () => { browserPuts(el, 'SOKXYHA', 5); });
        expect([el.value, el.selectionStart, HELD[id]()]).toEqual(['SOKXYHA', 5, 'SOKXYHA']);
    });

    it.each(Object.keys(HELD))('%s ៖ ក្តារចុចទូរស័ព្ទដែលផ្សំពាក្យ ➜ ប្រអប់មិនដកអក្សរចេញ សូម្បីមួយភ្លែត', async (id) => {
        const el = box(id);
        el.focus();
        const own = Object.getOwnPropertyDescriptor(el, 'value')!;
        const writes: string[] = [];
        Object.defineProperty(el, 'value', { ...own, set(value: string) { writes.push(value); own.set!.call(this, value); } });
        for (const text of ['D', 'DA', 'DAR', 'DARA']) {
            act(() => { browserPuts(el, text, text.length); expect(el.value).toBe(text); });
            await settle();
        }
        expect([el.value, HELD[id](), writes]).toEqual(['DARA', 'DARA', []]);
    });

    it('ឈ្មោះដែលជាប់សោពេលរង់ចាំ Sign ៖ ការវាយថែមមិនចូល', async () => {
        await act(async () => { setPalmSignName('ដារ៉ា'); });
        palmSignState.signWaiting = [CODE];
        await settle();
        await act(async () => { browserPuts(box('palmSignName'), 'ដារ៉ាX', 6); });
        expect([box('palmSignName').value, palmSignState.signMan]).toEqual(['ដារ៉ា', 'ដារ៉ា']);
        palmSignState.signWaiting = [];
    });
});

describe('ម៉ាស៊ីនស្កេន Bluetooth ផ្អាកកណ្តាលលេខ ពេល cursor នៅក្នុងផ្ទាំង Sign', () => {
    async function scanWithPause(at: number, pause: number) {
        let stamp = 100000;
        const key = (name: string) => {
            const event = new KeyboardEvent('keydown', { key: name, code: /^\d$/.test(name) ? 'Digit' + name : name, cancelable: true });
            Object.defineProperty(event, 'timeStamp', { value: stamp });
            noteScannerKeyDown(event);
        };
        for (let i = 0; i < CODE.length; i++) {
            const gap = i === at ? pause : 5;
            stamp += gap;
            await act(async () => { await vi.advanceTimersByTimeAsync(gap); });
            await act(async () => { key(CODE[i]); });
        }
        stamp += 5;
        await act(async () => { key('Enter'); await vi.advanceTimersByTimeAsync(1500); });
    }

    it.each([['palmSignName', 1, 300], ['palmSignName', 2, 300], ['palmSignName', 3, 100], ['palmSignName', 3, 900], ['palmSignBarcode', 2, 300], ['palmSignBarcode', 3, 900]] as const)(
        '%s ៖ ផ្អាកក្រោយខ្ទង់ទី %i (%i ms) ➜ គ្មានលេខណានៅសល់ក្នុងប្រអប់', async (id, at, pause) => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            securityState.appIsLocked = false;
            firebaseState.auth = null;
            scanState.pendingBarcode = '';
            setupHardwareScanner();
            await act(async () => { setPalmSignName('ដារ៉ា'); });
            box(id).focus();
            box(id).setSelectionRange(box(id).value.length, box(id).value.length);
            await scanWithPause(at, pause);
            await act(async () => { palmSignState.message = 'គូរឡើងវិញ'; });
            expect([box('palmSignName').value, palmSignState.signMan, box('palmSignBarcode').value]).toEqual(['ដារ៉ា', 'ដារ៉ា', '']);
        });
});
