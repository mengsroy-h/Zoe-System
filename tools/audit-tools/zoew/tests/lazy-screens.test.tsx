/**
 * ផ្ទាំងដែលផ្ទុកពេលក្រោយ (`app/lazy-screen.ts` · `app/later-screens.ts`) ៖ អ្នកប្រើចុចមុនផ្ទុករួច ➜ ការងាររត់ម្តងគត់
 * ក្រោយផ្ទាំងចូល DOM · ផ្ទុកមិនបាន ➜ សារម្តង ហើយចុចម្តងទៀតសាកវិញ · ចាកចេញមុនផ្ទុក ➜ មិនទាញកូដ មិនគាំង។
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LAZY_SCREEN_FAILED_TEXT, lazyScreen } from '../../../../ZoeW/src/app/lazy-screen';
import { LazyWindow } from '../../../../ZoeW/src/app/components/LazyWindow';
import { uiState } from '../../../../ZoeW/src/core/state';

const Probe = () => <div id="lazyProbe">ផ្ទាំង</div>;
type Parts = { Probe: typeof Probe; open: (seen: string[]) => void };
const open = (seen: string[]) => { seen.push(document.getElementById('lazyProbe') ? 'មាន DOM' : 'គ្មាន DOM'); };
const flush = async () => { await act(async () => { for (let turn = 0; turn < 8; turn++) await Promise.resolve(); }); };
const captured = vi.fn();
let root: Root, host: HTMLElement;

beforeEach(() => {
    captured.mockClear();
    vi.stubGlobal('ZoeErrors', { capture: captured });
    uiState.toasts = [];
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
});
afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
});

it('ចុចមុនផ្ទុករួច ២ ដង ➜ ទាញកូដម្តង · រាល់ការងាររត់ក្រោយផ្ទាំងចូល DOM', async () => {
    let answer: (parts: Parts) => void = () => {};
    const fetchParts = vi.fn(() => new Promise<Parts>((resolve) => { answer = resolve; }));
    const screen = lazyScreen('probe', fetchParts), seen: string[] = [];
    await act(async () => root.render(<LazyWindow screen={screen} show={(parts) => <parts.Probe />} />));
    screen.run((parts) => parts.open(seen));
    screen.run((parts) => parts.open(seen));
    await flush();
    expect(fetchParts).toHaveBeenCalledOnce();
    expect([seen, host.innerHTML]).toEqual([[], '']);
    answer({ Probe, open });
    await flush();
    expect(seen).toEqual(['មាន DOM', 'មាន DOM']);
    screen.run((parts) => parts.open(seen));
    expect(seen, 'ផ្ទុករួច ➜ រត់ភ្លាមក្នុងការចុចដដែល (file picker និងកាមេរ៉ាត្រូវការ)').toHaveLength(3);
    expect(fetchParts).toHaveBeenCalledOnce();
});

it('ផ្ទុកមិនបាន (គ្មានបណ្តាញ ឬ deploy ថ្មី) ➜ សារម្តង · កំហុសទៅ Sentry · ចុចម្តងទៀតសាកវិញ', async () => {
    const fetchParts = vi.fn<() => Promise<Parts>>().mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module')).mockResolvedValue({ Probe, open });
    const screen = lazyScreen('probe', fetchParts), seen: string[] = [];
    await act(async () => root.render(<LazyWindow screen={screen} show={(parts) => <parts.Probe />} />));
    screen.run((parts) => parts.open(seen));
    await flush();
    expect(uiState.toasts.map((one) => one.msg)).toEqual([LAZY_SCREEN_FAILED_TEXT]);
    expect(captured.mock.calls.map(([, extra]) => extra)).toEqual([{ zone: 'boot', context: 'lazy screen', screen: 'probe' }]);
    expect([seen, screen.ready()]).toEqual([[], null]);
    screen.run((parts) => parts.open(seen));
    await flush();
    expect(seen).toEqual(['មាន DOM']);
    expect(uiState.toasts).toHaveLength(1);
});

it('App ពិត ៖ ចាកចេញមុនផ្ទុក ➜ មិនទាញកូដ · ការចុចដំបូងបើកផ្ទាំងពិត (ផ្ទាំងដែលមិនទាន់ចូល DOM បើកមិនបាន)', async () => {
    vi.resetModules();
    const later = await import('../../../../ZoeW/src/app/later-screens');
    later.resetHealthCheck();
    later.clearSheetImportSession();
    expect([later.healthScreen.ready(), later.lookupScreen.ready(), later.sheetScreen.ready()]).toEqual([null, null, null]);
    (await import('../../../../ZoeW/src/app/lifecycle/app-calls')).connectAppCalls();
    const { ACTION_REGISTRY } = await import('../../../../ZoeW/src/app/action-registry');
    const { modalIsOpen } = await import('../../../../ZoeW/src/core/modals');
    const { closeModal } = await import('../../../../ZoeW/src/ui/modal');
    const { AppShell } = await import('../../../../ZoeW/src/app/components/AppShell');
    const react = await import('react');
    const freshRoot = (await import('react-dom/client')).createRoot(document.body.appendChild(document.createElement('div')));
    await react.act(async () => freshRoot.render(<AppShell />));
    for (const name of ['drawerLookupApiFlow', 'startNextStepZto']) {
        expect(document.getElementById('lookupApiConfigModal') === null, name).toBe(name === 'drawerLookupApiFlow');
        (ACTION_REGISTRY[name] as () => void)();
        await vi.waitFor(() => expect(modalIsOpen('pinSetupModal'), name).toBe(true), 5000);
        expect(document.querySelectorAll('#lookupApiConfigModal'), 'ប្រអប់កំណត់ ZTO ចូល DOM មុនផ្ទាំង PIN').toHaveLength(1);
        closeModal('pinSetupModal');
    }
    expect(document.getElementById('healthCheckModal')).toBeNull();
    (ACTION_REGISTRY.openHealthCheck as () => void)();
    await vi.waitFor(() => expect(modalIsOpen('healthCheckModal')).toBe(true), 5000);
    expect(document.querySelectorAll('#healthCheckModal')).toHaveLength(1);
    expect(document.getElementById('sheetImportModal')).toBeNull();
    later.resetHealthCheck();
    await react.act(async () => freshRoot.unmount());
});

it('ផ្ទុកជាមុនពេល App ទំនេរ ➜ ការចុចដំបូងមិនរង់ចាំ · App បិទមុន ➜ មិនទាញ', async () => {
    vi.resetModules();
    const idle: (() => void)[] = [];
    vi.stubGlobal('requestIdleCallback', (run: () => void) => { idle.push(run); return 1; });
    const later = await import('../../../../ZoeW/src/app/later-screens');
    const { createLifecycleScope } = await import('../../../../ZoeW/src/platform/lifecycle-scope');
    const closed = createLifecycleScope(), alive = createLifecycleScope();
    later.prefetchLaterScreens(closed);
    closed.dispose();
    idle.shift()!();
    await flush();
    expect(later.healthScreen.ready()).toBeNull();
    later.prefetchLaterScreens(alive);
    idle.shift()!();
    await vi.waitFor(() => expect([later.healthScreen.ready(), later.lookupScreen.ready(), later.sheetScreen.ready()].every(Boolean)).toBe(true));
    alive.dispose();
});
