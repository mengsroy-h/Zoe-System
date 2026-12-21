import { useLayoutEffect } from 'react';
import { chromeTrackState, firebaseState, uiState } from '../../../core/state';
import { sessionVerificationRequired } from '../../../core/session-verification';
import { viewState } from '../../../core/view-state';
import { useStoreValue } from '../../hooks/useStore';
import { androidWebKeyboardCover } from '../../behaviors/android-web-keyboard';
import { keyboardTraceState } from '../../behaviors/keyboard-trace';

let capturedBaseTitle: string | null = null;

export function documentBaseTitle(): string {
    if (capturedBaseTitle === null) capturedBaseTitle = document.title;
    return capturedBaseTitle;
}

function useBodyClass(className: string, on: boolean): void {
    useLayoutEffect(() => {
        document.body.classList.toggle(className, on);
    }, [className, on]);
}

function useHtmlVar(name: string, value: string): void {
    useLayoutEffect(() => {
        if (value) document.documentElement.style.setProperty(name, value);
    }, [name, value]);
}

export function DocumentEffects() {
    const scrollLocked = useStoreValue(uiState, (s) => s.isModalOpen);
    const chromeHidden = useStoreValue(uiState, (s) => s.chromeHidden);
    const keyboardOpen = useStoreValue(uiState, (s) => s.keyboardOpen);
    const iosKeyboardInset = useStoreValue(uiState, (s) => s.iosKeyboardInset);
    const traceVariant = useStoreValue(keyboardTraceState, (s) => s.variant);
    const iosKeyboardListFixed = useStoreValue(uiState, (s) => s.iosKeyboardListFixed);
    const iosKeyboardSuggestFixed = useStoreValue(uiState, (s) => s.iosKeyboardSuggestFixed);
    const modalViewportTop = useStoreValue(uiState, (s) => s.modalViewportTop);
    const modalViewportHeight = useStoreValue(uiState, (s) => s.modalViewportHeight);
    const keyboardCover = useStoreValue(uiState, (s) => s.keyboardCover);
    const androidKeyboard = useStoreValue(uiState, androidWebKeyboardCover) > 0;
    const appLocked = useStoreValue(viewState, (s) => s.appLockOpen);
    const sessionVerifying = useStoreValue(firebaseState, sessionVerificationRequired);
    const bootRevealing = useStoreValue(viewState, (s) => s.bootRevealing);
    const perfLite = useStoreValue(viewState, (s) => s.perfLite);
    const title = useStoreValue(viewState, (s) => s.documentTitle);
    const themeDark = useStoreValue(uiState, (s) => s.themeDark);
    const chromeTracking = useStoreValue(chromeTrackState, (s) => s.shift >= 0);

    useLayoutEffect(() => {
        document.body.style.overflow = scrollLocked ? 'hidden' : '';
    }, [scrollLocked]);

    useLayoutEffect(() => {
        document.documentElement.dataset.theme = themeDark ? 'dark' : 'light';
    }, [themeDark]);

    useBodyClass('app-locked', appLocked || sessionVerifying);
    useBodyClass('boot-reveal', bootRevealing);
    useBodyClass('perf-lite', perfLite);
    useBodyClass('chrome-hidden', chromeHidden || keyboardOpen || androidKeyboard);
    useBodyClass('chrome-tracking', chromeTracking);
    useBodyClass('keyboard-open', keyboardOpen);
    useBodyClass('kb-trace-v2', traceVariant === 2);
    useBodyClass('ios-keyboard', iosKeyboardInset > 0);
    useBodyClass('ios-keyboard-list-fixed', iosKeyboardInset > 0 && iosKeyboardListFixed);
    useBodyClass('ios-keyboard-suggest-fixed', iosKeyboardInset > 0 && iosKeyboardSuggestFixed);
    useBodyClass('modal-keyboard', modalViewportHeight > 0);
    useBodyClass('android-keyboard', androidKeyboard);

    useHtmlVar('--chrome-top', useStoreValue(uiState, (s) => s.chromeTopVar));
    useHtmlVar('--tabbar-height', useStoreValue(uiState, (s) => s.tabbarHeightVar));
    useHtmlVar('--page-extension', useStoreValue(uiState, (s) => s.pageExtensionVar));
    useHtmlVar('--chrome-bottom', useStoreValue(uiState, (s) => s.chromeBottomVar));
    useHtmlVar('--ios-keyboard-inset', iosKeyboardInset > 0 ? iosKeyboardInset + 'px' : '0px');
    useHtmlVar('--modal-kb-pan', modalViewportHeight > 0 ? modalViewportTop + 'px' : '0px');
    useHtmlVar('--modal-kb-line', modalViewportHeight > 0 ? (modalViewportTop + modalViewportHeight) + 'px' : '100%');
    useHtmlVar('--keyboard-cover', keyboardCover > 0 ? keyboardCover + 'px' : '0px');

    useLayoutEffect(() => {
        const base = documentBaseTitle();
        const next = title === null ? base : title;
        if (document.title !== next) document.title = next;
    }, [title]);

    return null;
}
