import { APP_LOCK_EXCUSE_SELECTOR, noteAppLockAway, relockAppAfterAway } from '../../features/app-lock';
import { endAppLockExcuse, noteAppLockExcuse } from '../../services/app-lock-state';

export function appLockClickIsExcusable(target: Element | null | undefined) {
    if (!target || typeof target.closest !== 'function') return false;
    if (target.closest(APP_LOCK_EXCUSE_SELECTOR)) return true;
    const label = target.closest('label[for]') as HTMLLabelElement | null;
    if (!label) return false;
    const bound = label.control;
    return !!bound && bound.tagName === 'INPUT' && (bound as HTMLInputElement).type === 'file';
}

export function setupAppLockAwayGuard() {
    document.addEventListener('click', (e) => {
        if (appLockClickIsExcusable(e.target as Element | null)) noteAppLockExcuse((e.target as Element).matches('input[type="file"][capture]') ? 2 : 1);
    }, true);
    const filesChosen = (e: Event) => {
        if (e.target instanceof HTMLInputElement && e.target.type === 'file') endAppLockExcuse();
    };
    document.addEventListener('change', filesChosen, true);
    document.addEventListener('cancel', filesChosen, true);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) noteAppLockAway();
        else relockAppAfterAway();
    });
    window.addEventListener('pagehide', () => noteAppLockAway(true));
    window.addEventListener('pageshow', (e) => { if (e.persisted) relockAppAfterAway(); });
}
