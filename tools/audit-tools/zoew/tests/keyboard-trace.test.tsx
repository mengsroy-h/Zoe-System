/**
 * ⛔ ឧបករណ៍វាស់ keyboard បណ្ដោះអាសន្ន (សំណើម្ចាស់គម្រោង ៖ «សរសេរកូដសម្រាប់វាស់ វាហ្មងទៅ ពេលកែគ្រប់យ៉ាងរួចស្អាតចាំដកកូដវាស់ចេញវិញ»)។
 *    ☰ ➜ ឧបករណ៍ ➜ 🔬 បើក ➜ កត់ព្រឹត្តិការណ៍ (focus · touch · scroll · resize · visualViewport) និងរូបរាងរាល់ frame ក្រោយព្រឹត្តិការណ៍
 *    keyboard រយៈ `KEYBOARD_TRACE_BURST_MS` (តែពេលតម្លៃប្រែ) · 📋 ចម្លងទៅ clipboard (មិនបាន ➜ អត្ថបទឲ្យចម្លងដោយដៃ) · ✕ បិទ។
 *    ការអះអាង ៖ បិទ ➜ គ្មានបន្ទាត់ · បើក ➜ បន្ទាត់មាន id គោលដៅ និងតម្លៃ viewport · តម្លៃក្នុងប្រអប់ (លេខទូរស័ព្ទ · Barcode) មិនដែលចូលការវាស់ ·
 *    ពិដានបន្ទាត់ · បើកវិញពេលបើក App ដោយ storage · បិទ ➜ ដក storage និងបន្ទាត់។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLifecycleScope } from '../../../../ZoeW/src/app/lifecycle/scope';
import {
    KEYBOARD_TRACE_MAX_LINES, clearKeyboardTrace, copyKeyboardTrace, keyboardTraceState, keyboardTraceText, listenKeyboardTrace,
    KEYBOARD_TRACE_VARIANTS, cycleKeyboardTraceVariant, recordKeyboardTrace, toggleKeyboardTrace
} from '../../../../ZoeW/src/app/behaviors/keyboard-trace';
import { keyboardTraceVariant } from '../../../../ZoeW/src/app/behaviors/keyboard-trace-variant';
import { KEYBOARD_TRACE_KEY, KEYBOARD_TRACE_VARIANT_KEY } from '../../../../ZoeW/src/core/storage-keys';
import { KeyboardTraceBar } from '../../../../ZoeW/src/app/components/KeyboardTraceBar';
import { mount, step, unmount } from './native/react-harness';

function field(id: string, value: string): HTMLInputElement {
    const el = document.createElement('input');
    el.id = id;
    el.value = value;
    document.body.appendChild(el);
    return el;
}

describe('ឧបករណ៍វាស់ keyboard', () => {
    let scope: ReturnType<typeof createLifecycleScope>;

    beforeEach(() => {
        localStorage.removeItem(KEYBOARD_TRACE_KEY);
        scope = createLifecycleScope();
        listenKeyboardTrace(scope);
    });

    afterEach(() => {
        if (keyboardTraceState.on) toggleKeyboardTrace();
        scope.dispose();
        document.body.innerHTML = '';
        localStorage.removeItem(KEYBOARD_TRACE_KEY);
    });

    it('បិទ ➜ គ្មានការកត់ · បើក ➜ កត់ focus ជាមួយ id និង viewport · មិនកត់តម្លៃប្រអប់', () => {
        const input = field('hwScannerInput', '012345678');
        input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        expect(keyboardTraceText()).toBe('');
        toggleKeyboardTrace();
        expect(keyboardTraceState.on).toBe(true);
        expect(localStorage.getItem(KEYBOARD_TRACE_KEY)).toBe('1');
        input.focus();
        input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        const text = keyboardTraceText();
        expect(text).toMatch(/^ZoeW keyboard trace · /);
        expect(text).toMatch(/focusin #hwScannerInput \| ih=\d+ vvh=/);
        expect(text).toContain('ae=#hwScannerInput');
        expect(text).not.toContain('012345678');
    });

    it('របៀបសាក v0–v3 ៖ បិទ ➜ v0 ជានិច្ច · ប្តូរវិលជុំ · រក្សាពេលបើក App · បិទ ➜ ដក storage', () => {
        cycleKeyboardTraceVariant();
        expect(keyboardTraceVariant()).toBe(0);
        toggleKeyboardTrace();
        expect(keyboardTraceVariant()).toBe(0);
        for (let i = 1; i < KEYBOARD_TRACE_VARIANTS; i++) {
            cycleKeyboardTraceVariant();
            expect(keyboardTraceVariant()).toBe(i);
            expect(keyboardTraceState.variant).toBe(i);
            expect(localStorage.getItem(KEYBOARD_TRACE_VARIANT_KEY)).toBe(String(i));
            expect(keyboardTraceText()).toContain('variant-' + i);
        }
        cycleKeyboardTraceVariant();
        expect(keyboardTraceVariant()).toBe(0);
        cycleKeyboardTraceVariant();
        toggleKeyboardTrace();
        expect(keyboardTraceVariant()).toBe(0);
        expect(keyboardTraceState.variant).toBe(0);
        expect(localStorage.getItem(KEYBOARD_TRACE_VARIANT_KEY)).toBeNull();
        toggleKeyboardTrace();
        expect(keyboardTraceVariant()).toBe(0);
    });

    it('ពិដានបន្ទាត់ · សម្អាតទុកតែក្បាល', () => {
        toggleKeyboardTrace();
        for (let i = 0; i < KEYBOARD_TRACE_MAX_LINES + 50; i++) recordKeyboardTrace('touchstart', document.body);
        expect(keyboardTraceText().split('\n').length).toBe(KEYBOARD_TRACE_MAX_LINES);
        expect(keyboardTraceState.lines).toBe(KEYBOARD_TRACE_MAX_LINES);
        clearKeyboardTrace();
        expect(keyboardTraceText().split('\n').length).toBeLessThan(10);
        expect(keyboardTraceText()).toContain(' clear ');
    });

    it('frame កត់តែពេលតម្លៃប្រែ', () => {
        toggleKeyboardTrace();
        field('searchPhoneInput', '').focus();
        const before = keyboardTraceText().split('\n').length;
        recordKeyboardTrace('frame', null);
        recordKeyboardTrace('frame', null);
        expect(keyboardTraceText().split('\n').length).toBe(before);
        const height = window.innerHeight;
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: height - 300 });
        recordKeyboardTrace('frame', null);
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
        expect(keyboardTraceText().split('\n').length).toBe(before + 1);
        expect(keyboardTraceText()).toMatch(new RegExp('\\d+ ~ ih=' + (height - 300) + ' .*ae=#searchPhoneInput'));
    });

    it('បើកវិញពេលបើក App ដោយ storage · បិទ ➜ ដក storage និងបន្ទាត់', () => {
        scope.dispose();
        localStorage.setItem(KEYBOARD_TRACE_KEY, '1');
        scope = createLifecycleScope();
        listenKeyboardTrace(scope);
        expect(keyboardTraceState.on).toBe(true);
        toggleKeyboardTrace();
        expect(keyboardTraceState.on).toBe(false);
        expect(localStorage.getItem(KEYBOARD_TRACE_KEY)).toBeNull();
        expect(keyboardTraceText()).toBe('');
        window.dispatchEvent(new Event('resize'));
        expect(keyboardTraceText()).toBe('');
    });

    it('📋 ចម្លង ៖ clipboard ➜ អត្ថបទពេញ · clipboard បដិសេធ ➜ បង្ហាញអត្ថបទឲ្យចម្លងដោយដៃ', async () => {
        toggleKeyboardTrace();
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
        await copyKeyboardTrace();
        expect(writeText).toHaveBeenCalledWith(keyboardTraceText());
        expect(keyboardTraceState.text).toBe('');
        writeText.mockRejectedValueOnce(new Error('denied'));
        await copyKeyboardTrace();
        expect(keyboardTraceState.text).toBe(keyboardTraceText());
    });

    it('របាវាស់ ៖ លាក់ពេលបិទ · បង្ហាញប៊ូតុង ៤ ពេលបើក', () => {
        mount(<KeyboardTraceBar />);
        expect(document.getElementById('keyboardTraceBar')).toBeNull();
        step(() => toggleKeyboardTrace());
        const bar = document.getElementById('keyboardTraceBar');
        expect(bar).not.toBeNull();
        expect(bar!.querySelectorAll('button').length).toBe(4);
        step(() => toggleKeyboardTrace());
        expect(document.getElementById('keyboardTraceBar')).toBeNull();
        unmount();
    });
});
