import { cancelLicenseInvitation } from '../../features/license-invitations';
import { securityState, uiState } from '../../core/state';
import { sessionVerificationRequired } from '../../core/session-verification';
import { viewState } from '../../core/view-state';
import { isRootScreen } from '../../core/modals';
import { relockAppAfterAway } from '../../features/app-lock';
import { noteAppLockAway } from '../../features/app-lock-screen';
import { runSessionExpiryCheck } from '../../features/session';
import { setEntryScanMode } from '../../features/scan-remove';
import { isNativeAndroid } from '../../platform/native';
import { readNativeSleptMs } from '../../platform/boot-clock';
import { setServerClockSuspensionProbe } from '../../core/clock';
import { switchAppPage } from '../../ui/page-nav';
import { isSideDrawerOpen } from '../../ui/drawer-state';
import { createBackHistory, screenOf, type BackHistory, type Screen } from './back-history';
import { closeTopmostLayer, topmostModal } from './layers';
import type { LifecycleScope } from '../../platform/lifecycle-scope';
import { elementOf } from '../refs';
import { statusBarToneFor, type StatusBarTone } from './status-bar-tone';
import { quietly } from '../../core/quiet';

export function setupNativeShell(scope: LifecycleScope): void {
    if (!isNativeAndroid()) return;
    setServerClockSuspensionProbe(readNativeSleptMs);
    scope.onDispose(() => { setServerClockSuspensionProbe(null); });
    const history = createBackHistory(() => screenOf(uiState));
    scope.onDispose(uiState.subscribe(history.observe));
    Promise.all([import('@capacitor/app'), import('@capacitor/core')]).then(async ([{ App }, core]) => {
        if (scope.disposed) return;
        await Promise.all([
            App.addListener('backButton', () => { if (!scope.disposed) handleNativeBack(() => { App.minimizeApp().catch(quietly('native-shell')); }, history); }),
            App.addListener('pause', () => { if (!scope.disposed) noteAppLockAway(); }),
            App.addListener('resume', () => { if (!scope.disposed) { relockAppAfterAway(); runSessionExpiryCheck(); } })
        ].map((pending) => pending.then((handle) => {
            scope.onDispose(() => { handle.remove().catch(quietly('native-shell')); });
        })));
        if (scope.disposed) return;
        const { SystemBars, SystemBarsStyle, SystemBarType } = core;
        if (!SystemBars) return;
        let applied = '';
        let appliedNav = '';
        const applyBarStyles = () => {
            if (scope.disposed) return;
            const status = measureStatusBarTone();
            if (status !== applied) {
                applied = status;
                SystemBars.setStyle({ style: status === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light, bar: SystemBarType.StatusBar }).catch(quietly('native-shell'));
            }
            const nav = measureNavigationBarTone();
            if (nav !== appliedNav) {
                appliedNav = nav;
                SystemBars.setStyle({ style: nav === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light, bar: SystemBarType.NavigationBar }).catch(quietly('native-shell'));
            }
        };
        applyBarStyles();
        scope.listen(window, 'resize', applyBarStyles);
        let frame = 0;
        let afterFrame: ReturnType<typeof setTimeout> | null = null;
        let settle: ReturnType<typeof setTimeout> | null = null;
        let layers = statusBarLayerSignature();
        const scheduleBarStyles = () => {
            const next = statusBarLayerSignature();
            if (next === layers) return;
            layers = next;
            if (!frame && !afterFrame) {
                frame = requestAnimationFrame(() => {
                    frame = 0;
                    afterFrame = setTimeout(() => { afterFrame = null; applyBarStyles(); }, 0);
                });
            }
            if (settle) clearTimeout(settle);
            settle = setTimeout(() => { settle = null; applyBarStyles(); }, STATUS_BAR_SETTLE_MS);
        };
        scope.onDispose(uiState.subscribe(scheduleBarStyles));
        scope.onDispose(securityState.subscribe(scheduleBarStyles));
        scope.onDispose(viewState.subscribe(scheduleBarStyles));
        scope.onDispose(() => {
            if (frame) cancelAnimationFrame(frame);
            if (afterFrame) clearTimeout(afterFrame);
            if (settle) clearTimeout(settle);
        });
    }).catch((e) => {
        if (window.ZoeErrors) ZoeErrors.capture(e, { context: 'Native shell setup failed' });
    });
}

export function handleNativeBack(minimize: () => void, history?: BackHistory): void {
    const top = isSideDrawerOpen() ? null : topmostModal();
    if (top === 'activationModal') {
        cancelLicenseInvitation();
        viewState.seatEnrollmentEpoch++;
        viewState.seatEnrollmentBusy = false;
    }
    if (securityState.appIsLocked || sessionVerificationRequired()) { minimize(); return; }
    if (!uiState.moreMenuOpen && isRootScreen(top)) { minimize(); return; }
    if (closeTopmostLayer({ includeMoreMenu: true })) return;
    const target = history ? history.popTarget() : null;
    if (target) { restoreScreen(target); return; }
    if (uiState.currentAppPage !== 'data') { switchAppPage('data'); return; }
    minimize();
}

function restoreScreen(target: Screen): void {
    if (uiState.currentAppPage !== target.page) switchAppPage(target.page);
    if (target.page === 'entry' && target.mode && uiState.entryScanMode !== target.mode) setEntryScanMode(target.mode);
}

export function statusBarLayerSignature(): string {
    const shown = uiState.modalDisplay || {};
    const modals = Object.keys(shown).filter((id) => shown[id] === 'flex').sort().join(',');
    return [modals, uiState.drawerOpen ? 1 : 0, uiState.notifyDrawerOpen ? 1 : 0, uiState.moreMenuOpen ? 1 : 0,
        securityState.appIsLocked ? 1 : 0, viewState.appLockOpen ? 1 : 0, viewState.bootSplashPhase, uiState.themeDark ? 1 : 0].join('|');
}

export function statusBarInsetPx(): number {
    const probe = elementOf('safeAreaProbe');
    if (!probe) return 0;
    return parseFloat(window.getComputedStyle(probe).paddingTop) || 0;
}

export function navigationBarInsetPx(): number {
    const probe = elementOf('safeAreaProbe');
    if (!probe) return 0;
    return parseFloat(window.getComputedStyle(probe).paddingBottom) || 0;
}

export const STATUS_BAR_SETTLE_MS = 320;

const STATUS_BAR_SAMPLE_XS = [0.08, 0.3, 0.5, 0.7, 0.92];

export function measureStatusBarTone(): StatusBarTone {
    const inset = statusBarInsetPx();
    return measureBarTone(inset, inset / 2, 'Status bar tone measure failed');
}

export function measureNavigationBarTone(): StatusBarTone {
    const inset = navigationBarInsetPx();
    return measureBarTone(inset, window.innerHeight - inset / 2, 'Navigation bar tone measure failed');
}

function measureBarTone(inset: number, y: number, failure: string): StatusBarTone {
    if (!(inset > 0)) return 'light';
    try {
        const opacityOf = new Map<Element, number>();
        const effectiveOpacity = (el: Element | null): number => {
            if (!el) return 1;
            const known = opacityOf.get(el);
            if (known !== undefined) return known;
            const own = parseFloat(window.getComputedStyle(el).opacity);
            const value = (Number.isFinite(own) ? own : 1) * effectiveOpacity(el.parentElement);
            opacityOf.set(el, value);
            return value;
        };
        const samples = STATUS_BAR_SAMPLE_XS.map((fx) => document.elementsFromPoint(window.innerWidth * fx, y)
            .map((el) => ({ color: window.getComputedStyle(el).backgroundColor, opacity: effectiveOpacity(el) })));
        return statusBarToneFor(inset, samples);
    } catch (e) {
        if (window.ZoeErrors) ZoeErrors.capture(e, { context: failure });
        return 'light';
    }
}
