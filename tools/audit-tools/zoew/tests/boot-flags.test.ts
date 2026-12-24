/**
 * ⛔ `boot-flags.js` រត់មុនកូដ App ៖ កូដ App ដួល ➜ នេះជាអ្វីដែលនៅសល់។ `boot-animation-test.js` អានអត្ថបទរបស់វា ហើយធ្វើឲ្យ bundle ដួលតែក្នុង ZoeW ➜
 *    ZoeKeyGen ដែលសំណាញ់ឈប់ធ្វើការ (ជាប់ក្រោមផ្ទាំងស) និងអក្សរខ្មែរដែលមិនដែលបើក នៅតែបៃតង។ តេស្តនេះរត់ឯកសារពិតរបស់ App ទាំងពីរ។
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.join(__dirname, '../../../..');
const run = (app: string) => new Function(readFileSync(path.join(ROOT, app, 'boot-flags.js'), 'utf8'))();
const loading = (on: boolean) => vi.spyOn(document, 'readyState', 'get').mockReturnValue(on ? 'loading' : 'complete');
const domReady = () => document.dispatchEvent(new Event('DOMContentLoaded'));
const splash = () => document.getElementById('bootSplash')!;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); document.body.replaceChildren(); document.head.querySelector('#webFontCss')?.remove(); });

it.each(['ZoeW/public', 'ZoeKeyGen'])('%s ៖ អក្សររបស់ App បើកពេល DOM រួច (media print ➜ all) · DOM រួចមុន script ➜ បើកភ្លាម', (app) => {
    const link = document.createElement('link');
    link.id = 'webFontCss'; link.media = 'print';
    loading(true);
    run(app);
    document.head.append(link);
    expect(link.media, 'មុន DOM រួច').toBe('print');
    domReady();
    expect(link.media).toBe('all');
    link.media = 'print';
    loading(false);
    run(app);
    expect(link.media, 'DOM រួចស្រាប់').toBe('all');
});

it('⛔ ZoeKeyGen ៖ កូដ App ដួល ➜ ផ្ទាំងបើក App រលាយក្រោយ ៦ វិ. ហើយបាត់ទាំងស្រុង · App ដកផ្ទាំងរួច ➜ មិនប៉ះទៀត', () => {
    loading(true);
    run('ZoeKeyGen');
    document.body.innerHTML = '<div class="boot-splash" id="bootSplash"></div>';
    domReady();
    vi.advanceTimersByTime(5999);
    expect(splash().className).toBe('boot-splash');
    vi.advanceTimersByTime(1);
    expect(splash().className).toBe('boot-splash boot-splash-out');
    vi.advanceTimersByTime(700);
    expect(splash().className).toBe('boot-splash boot-splash-out boot-splash-gone');

    document.body.innerHTML = '<div class="boot-splash boot-splash-out" id="bootSplash"></div>';
    loading(false);
    run('ZoeKeyGen');
    vi.advanceTimersByTime(7000);
    expect(splash().className).toBe('boot-splash boot-splash-out');
});
