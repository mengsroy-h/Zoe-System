// ⛔ ច្រកចូល App ពិត (`src/main.tsx`) ៖ `terms-gate.test.tsx` វាស់ផ្ទាំងលក្ខខណ្ឌតែឯង ➜ បើ `main.tsx` មិនបើក App ក្រោយ «យល់ព្រម»
//    អ្នកប្រើថ្មីជាប់លើផ្ទាំងលក្ខខណ្ឌ ដោយតេស្តនៅបៃតង។
import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TERMS_ACCEPT_KEY } from '../../../../ZoeW/src/core/storage-keys';

vi.mock('../../../../ZoeW/src/app/App', () => ({ App: () => <main id="openedApp">App</main> }));

const start = async () => {
    vi.resetModules();
    document.body.innerHTML = '<div id="root"></div>';
    await act(async () => { await import('../../../../ZoeW/src/main'); });
};
const shown = () => [!!document.getElementById('termsGate'), !!document.getElementById('openedApp')];

beforeEach(() => { localStorage.clear(); });
afterEach(() => { document.body.innerHTML = ''; localStorage.clear(); });

it('ឧបករណ៍ថ្មី ៖ ផ្ទាំងលក្ខខណ្ឌមុន · ចុច «យល់ព្រម» ➜ App បើកភ្លាម · បើកលើកក្រោយ ➜ ចូល App ត្រង់', async () => {
    await start();
    expect(shown()).toEqual([true, false]);
    const agree = [...document.querySelectorAll('#termsGate button')].find((button) => (button.textContent || '').trim() === 'យល់ព្រម') as HTMLButtonElement;
    expect(agree.disabled).toBe(false);
    await act(async () => { agree.click(); });
    expect(shown()).toEqual([false, true]);
    expect(localStorage.getItem(TERMS_ACCEPT_KEY)).toBeTruthy();
    await start();
    expect(shown()).toEqual([false, true]);
});
