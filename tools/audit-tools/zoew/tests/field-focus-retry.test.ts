import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { focusElementWithoutScroll, focusField, pickedValue, refTo, replaceFieldText, restorePickedValue } from '../../../../ZoeW/src/app/refs';

// Browser មិន focus ប្រអប់វាយដែលនៅលាក់ (`display: none` ➜ `offsetParent` = null)។ ផ្ទាំងដែលទើបបើក
// បង្ហាញក្រោយមួយស៊ុម ➜ App ត្រូវ focus ម្តងទៀត បើមិនដូច្នេះ ម៉ាស៊ីនស្កេន ឬការវាយបាត់គ្រាប់ដំបូង។
let field: HTMLInputElement;
let hidden: boolean;
let focused: Array<FocusOptions | undefined>;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    hidden = true;
    focused = [];
    const modal = document.createElement('div');
    modal.className = 'modal';
    field = document.createElement('input');
    modal.append(field);
    document.body.append(modal);
    const real = field.focus.bind(field);
    Object.defineProperty(field, 'offsetParent', { configurable: true, get: () => (hidden ? null : modal) });
    field.focus = (options?: FocusOptions) => { focused.push(options); if (!hidden) real(options); };
    refTo('securityPinInput')(field);
});
afterEach(() => {
    refTo('securityPinInput')(null);
    document.querySelectorAll('.modal').forEach((el) => el.remove());
    vi.useRealTimers();
});

it('⛔ ផ្ទាំងមិនទាន់បង្ហាញ ➜ focus ម្តងទៀតក្រោយបង្ហាញ (មិនរំកិលទំព័រ)', () => {
    focusField('securityPinInput');
    expect(document.activeElement).not.toBe(field);
    hidden = false;
    vi.advanceTimersByTime(0);
    expect(document.activeElement).toBe(field);
    expect(focused).toEqual([{ preventScroll: true }, { preventScroll: true }]);
});

it('ទិសផ្ទុយ ៖ បង្ហាញរួច ➜ focus តែម្តង · ផ្ទាំងបិទមុន ➜ មិន focus ធាតុដែលដកចេញ', () => {
    hidden = false;
    focusField('securityPinInput');
    vi.advanceTimersByTime(0);
    expect(focused).toHaveLength(1);
    field.blur();
    hidden = true;
    focusField('securityPinInput');
    field.parentElement!.remove();
    hidden = false;
    vi.advanceTimersByTime(0);
    expect(focused).toHaveLength(2);
});

it('ម៉ាស៊ីនស្កេនដាក់អក្សរក្នុងប្រអប់ ➜ `input` តែពេលអក្សរប្រែ · caret នៅចុងតែពេលប្រអប់កំពុង focus · ផ្ទាំងបិទ ➜ ស្ងាត់', () => {
    hidden = false;
    const typed: string[] = [];
    field.addEventListener('input', () => { typed.push(field.value); });
    field.value = '1234';
    field.setSelectionRange(1, 1);
    replaceFieldText('securityPinInput', '1234');
    expect([typed, field.selectionStart], 'អក្សរដដែល · មិន focus ➜ មិនប៉ះអ្វី').toEqual([[], 1]);
    field.focus();
    replaceFieldText('securityPinInput', '1234');
    expect([typed, field.selectionStart], 'អក្សរដដែល · កំពុង focus ➜ caret ទៅចុង').toEqual([[], 4]);
    replaceFieldText('securityPinInput', '77');
    expect([typed, field.value, field.selectionStart]).toEqual([['77'], '77', 2]);
    refTo('securityPinInput')(null);
    replaceFieldText('securityPinInput', '99');
    expect([typed, field.value]).toEqual([['77'], '77']);
});

it('Tab ទៅប្រអប់ដែលមានអក្សរ ➜ caret នៅចុង · ប្រអប់ដែលកំពុង focus រួច ➜ caret នៅកន្លែងដដែល', () => {
    hidden = false;
    field.value = '123456';
    field.setSelectionRange(0, 0);
    expect(focusElementWithoutScroll(field)).toBe(true);
    expect(field.selectionStart).toBe(6);
    field.setSelectionRange(2, 2);
    expect(focusElementWithoutScroll(field)).toBe(true);
    expect(field.selectionStart).toBe(2);
});

it('ការស្កេនលើប្រអប់ថ្ងៃខែ ឬបញ្ជីជម្រើស ➜ តម្លៃដើមត្រឡប់មកវិញ · `input`/`change` តែពេលវាបានប្រែ', () => {
    const box = field.parentElement!;
    box.insertAdjacentHTML('beforeend', '<select id="pick"><option>ក</option><option>ខ</option></select><input id="day" type="date" value="2026-12-24">');
    for (const [id, other] of [['pick', 'ខ'], ['day', '2026-01-01']]) {
        const el = document.getElementById(id) as HTMLInputElement;
        const heard: string[] = [];
        for (const type of ['input', 'change']) el.addEventListener(type, () => { heard.push(type + ' ' + el.value); });
        el.focus();
        const before = pickedValue()!, first = before.value;
        restorePickedValue(before);
        expect([heard, el.value], id).toEqual([[], first]);
        el.value = other;
        restorePickedValue(before);
        expect([heard, el.value], id).toEqual([['input ' + first, 'change ' + first], first]);
    }
});
