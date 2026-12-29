import { lazyScreen } from './lazy-screen';
import type { LifecycleScope } from '../platform/lifecycle-scope';

export const sheetScreen = lazyScreen('sheetImport', () => import('./screens/sheet-import'));
export const healthScreen = lazyScreen('healthCheck', () => import('./screens/health-check'));

export function clearSheetImportSession(): void {
    sheetScreen.ready()?.clearSheetImportSession();
}

export function resetHealthCheck(): void {
    healthScreen.ready()?.resetHealthCheck();
}

const LATER_SCREENS_IDLE_MAX_MS = 4000;
const LATER_SCREENS_FALLBACK_MS = 1500;

export function loadLaterScreens(): Promise<void> {
    return Promise.all([sheetScreen.load(), healthScreen.load()]).then(() => undefined);
}

export function prefetchLaterScreens(scope: LifecycleScope): void {
    const start = () => {
        if (!scope.disposed) loadLaterScreens().catch(() => {});
    };
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(start, { timeout: LATER_SCREENS_IDLE_MAX_MS });
    else setTimeout(start, LATER_SCREENS_FALLBACK_MS);
}
