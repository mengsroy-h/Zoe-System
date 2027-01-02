import { lazyScreen } from './lazy-screen';
import type { LifecycleScope } from '../platform/lifecycle-scope';
import { quietly } from '../core/quiet';

export const sheetScreen = lazyScreen('sheetImport', () => import('./screens/sheet-import'));
export const lookupScreen = lazyScreen('lookupSettings', () => import('./screens/lookup-settings'));
export const healthScreen = lazyScreen('healthCheck', () => import('./screens/health-check'));

export const clearSheetImportSession = (): void => sheetScreen.ready()?.clearSheetImportSession();

export const resetHealthCheck = (): void => healthScreen.ready()?.resetHealthCheck();

const LATER_SCREENS_IDLE_MAX_MS = 4000;
const LATER_SCREENS_FALLBACK_MS = 1500;

export function loadLaterScreens(): Promise<void> {
    return Promise.all([sheetScreen.load(), lookupScreen.load(), healthScreen.load()]).then(() => undefined);
}

export function prefetchLaterScreens(scope: LifecycleScope): void {
    const start = () => {
        if (!scope.disposed) loadLaterScreens().catch(quietly('later-screens'));
    };
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(start, { timeout: LATER_SCREENS_IDLE_MAX_MS });
    else setTimeout(start, LATER_SCREENS_FALLBACK_MS);
}
