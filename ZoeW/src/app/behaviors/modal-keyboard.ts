import { modalIsOpen } from '../../core/modals';
import { securityState, uiState } from '../../core/state';
import { scrollWindowToTop } from '../../platform/document-io';
import { isAndroidDevice, isNativeAndroid } from '../../platform/native';
import { modalElement } from '../components/modals/Modal';
import { commitNow } from '../flush';
import { topmostModal } from '../lifecycle/layers';
import type { LifecycleScope } from '../../platform/lifecycle-scope';
import { blurActiveElement, elementOf, focusElementWithoutScroll, pressElement, resetVisualViewportPan, visualViewportKeyboardInset } from '../refs';
import { KEYBOARD_MIN_INSET_PX, noteKeyboardViewport } from './chrome-autohide';
import { ENTRY_SEARCH_FIELDS, entrySearchMovesField } from './entry-search';
import { catchIOSSearchSyntheticTap, tapEndedInPlace } from './ios-viewport';
import { stopPanelGlide } from './panel-motion';
import { activePanelSections, usesIOSPanelHandoff } from './panels';
import { elementTarget, htmlTarget, nodeTarget } from '../../ui/dom-target';
import { forgetKeyboardMemory, keyboardKind, keyboardScreenKey, loadKeyboardMemory, rememberKeyboardInset, rememberedKeyboardInset } from './keyboard-memory';
import { MODAL_KEYBOARD_GAP_PX, MODAL_TAP_TYPES, PAGE_TAP_FIELDS, fieldCardOf, inputViewField, iosTapFieldOf, keyboardVisibleViewport, modalContentOf, modalKeyboardFitFor, modalKeyboardHoldFitFor, modalKeyboardViewport, naturalBoxOf, revealFocusedModalField, sameNode, setModalKeyboardFit, softKeyboardShown, textEntryField, viewForInset, visibleViewportHeight } from './keyboard-view';
import { endModalGlides, glideKeyboardLayer, glideModalCard, modalCardShownTop, resetModalGlides, topmostModalCard } from './modal-glide';
import { IOS_KEYBOARD_SETTLE_MS, NATIVE_TAP_FOCUS_MS, PAGE_TAP_PHONE_MAX_WIDTH, SEARCH_PULL_UP_MAX_WIDTH, androidPageKeyboard, caretHide, clearPageRaiseTimer, endPageRaise, handOverRaiseToPicker, hideCaretWhileGliding, lowerPageField, notePageFieldInput, notePageKeyboardResize, pageFieldBox, pageFieldRaiseFor, pageFieldStaysAboveKeyboard, pageKeyboardManaged, pageRaise, pageRaiseNeeded, pageTapField, raisePageField, resetPageRaise, settlePageRaise, showCaret } from './page-field-raise';
import type { ModalNaturalBox } from './keyboard-view';

export { glideCurveAt, glideCurveFrom } from './glide-curve';
export type { GlideCurve } from './glide-curve';
export { MODAL_FIELD_MARGIN_PX, MODAL_KEYBOARD_GAP_PX, iosTapFieldOf, keyboardVisibleViewport, modalKeyboardFitFor, modalKeyboardHoldFitFor, modalKeyboardViewport, revealFocusedModalField, revealUpTo, softKeyboardShown } from './keyboard-view';
export type { ModalNaturalBox } from './keyboard-view';
export { KEYBOARD_MEMORY_MAX, rememberedKeyboardInset } from './keyboard-memory';
export { IOS_KEYBOARD_SETTLE_MS, NATIVE_TAP_FOCUS_MS, PAGE_CARET_HIDE_MAX_MS, PAGE_KEYBOARD_GAP_PX, PAGE_RAISE_HOLD_MAX_MS, PAGE_RAISE_SNAP_CLEAR_RATIO, PAGE_RAISE_TOP_MARGIN_PX, PAGE_TAP_KEYBOARD_RATIO, PAGE_TAP_PHONE_KEYBOARD_RATIO, PAGE_TAP_PHONE_MAX_WIDTH, pageFieldRaiseFor, pageFieldStaysAboveKeyboard } from './page-field-raise';
export { MODAL_GLIDE_ANDROID_CURVE, MODAL_GLIDE_ANDROID_MS, MODAL_GLIDE_CURVE, MODAL_GLIDE_MS } from './modal-glide';

export const MODAL_TAP_SLOP_PX = 10;
export const MODAL_TAP_MAX_MS = 500;
export const CAUGHT_CLICK_MS = 800;

export const KEYBOARD_SETTLE_MS = 400;
export const KEYBOARD_TRUST_MS = 1000;

export const FILE_PICKER_SETTLE_MS = 2500;
export const FILE_PICKER_SCROLL_QUIET_MS = 200;
export const TAP_FOCUS_MOVE_MAX_PX = 45;

export const IOS_KEYBOARD_FORECAST_MS = 1200;

export const PAGE_PAN_GUARD_MS = 1500;

const PAGE_PART_CONTROLS = 'a, button, input, select, textarea, label, [role="button"], [tabindex]';

let modalWasOpen = false;
let modalStackSeen: string[] = [];
let modalDisplaySeen: Record<string, string> = {};
let keyboardOpenSeen = false;
let measureQueued = false;
let naturalBox: (ModalNaturalBox & { id: string; layout: number; width: number }) | null = null;
type SyntheticClickHold = { field: HTMLElement; until: number };

let modalTap: { id: number; x: number; y: number; at: number; field: HTMLElement } | null = null;
let pagePartTap: { id: number; x: number; y: number; at: number; field: HTMLElement; hold: boolean } | null = null;
let heldPartClick: SyntheticClickHold | null = null;
let modalButtonTap: { id: number; x: number; y: number; at: number; button: HTMLButtonElement } | null = null;
let pressedModalButton: { button: HTMLButtonElement; until: number } | null = null;
let composingField: EventTarget | null = null;
let modalFocusRefused = false;
let modalTapFocused: HTMLElement | null = null;

let keyboardSession: { w: number; h: number; seen: string; settled: boolean } | null = null;
let keyboardSettleTimer: ReturnType<typeof setTimeout> | null = null;

let touchesDown = 0;
let caughtClick: SyntheticClickHold | null = null;
let lastTouchEndAt = -Infinity;
let tapFocusTouch: { id: number; x: number; y: number } | null = null;
let lastTouchTarget: EventTarget | null = null;
let iosKeyboard: { inset: number; settled: boolean; applied: number } | null = null;
let iosForecast = 0;
let iosForecastMissed = false;
let iosClosing = false;
let iosKeyboardTimer: ReturnType<typeof setTimeout> | null = null;

let pageFocusAt = -Infinity;

let pageRefocus: { field: HTMLElement; until: number } | null = null;
let filePickerMenu = false;
let filePickerAt = -Infinity;
let filePickerScrollTimer: ReturnType<typeof setTimeout> | null = null;

export function measureKeyboardCover(): void {
    const view = keyboardVisibleViewport();
    const android = trackAndroidKeyboard();
    if (view && !android) rememberKeyboardInset(keyboardScreenKey(), visualViewportKeyboardInset());
    const cover = view ? Math.max(0, Math.round(window.innerHeight) - view.top - view.height) : 0;
    if (uiState.keyboardCover !== cover) uiState.keyboardCover = cover;
}

function clearKeyboardSettle(): void {
    if (keyboardSettleTimer !== null) clearTimeout(keyboardSettleTimer);
    keyboardSettleTimer = null;
}

function endKeyboardSession(): void {
    keyboardSession = null;
    clearKeyboardSettle();
}

function keyboardLayoutShrank(): boolean {
    const s = keyboardSession;
    return !!s && Math.round(window.innerWidth) === s.w && s.h - Math.round(window.innerHeight) >= KEYBOARD_MIN_INSET_PX;
}

function sessionInset(s: NonNullable<typeof keyboardSession>): number {
    return Math.round(window.innerWidth) === s.w ? s.h - visibleViewportHeight() : 0;
}

function settleAndroidKeyboard(s: NonNullable<typeof keyboardSession>, inset: number): void {
    keyboardSettleTimer = null;
    if (keyboardSession !== s || sessionInset(s) !== inset) return;
    rememberKeyboardInset(s.w + 'x' + s.h + '|', inset);
    if (s.settled) return;
    s.settled = true;
    if (uiState.isModalOpen && uiState.modalViewportHeight > 0) measureModalKeyboard();
}

function trackAndroidKeyboard(): boolean {
    if (!isAndroidDevice()) {
        if (keyboardSession) endKeyboardSession();
        return false;
    }
    const w = Math.round(window.innerWidth);
    const layout = Math.round(window.innerHeight);
    if (!Number.isFinite(w) || !Number.isFinite(layout) || layout <= 0) {
        endKeyboardSession();
        return true;
    }
    let s = keyboardSession;
    if (s && s.w !== w) {
        endKeyboardSession();
        s = null;
    }
    if (!s) {
        if (uiState.keyboardOpen || layout - visibleViewportHeight() < KEYBOARD_MIN_INSET_PX) return true;
        s = keyboardSession = { w, h: layout, seen: '', settled: false };
    }
    if (layout > s.h) s.h = layout;
    const inset = sessionInset(s);
    if (inset < KEYBOARD_MIN_INSET_PX) {
        endKeyboardSession();
        return true;
    }
    const shrank = s.h - layout >= KEYBOARD_MIN_INSET_PX;
    if (shrank) s.settled = true;
    const seen = inset + (shrank ? '|shrank' : '|view');
    if (seen === s.seen) return true;
    s.seen = seen;
    clearKeyboardSettle();
    if (!shrank && isNativeAndroid()) return true;
    const session = s;
    keyboardSettleTimer = setTimeout(() => settleAndroidKeyboard(session, inset), shrank ? KEYBOARD_SETTLE_MS : KEYBOARD_TRUST_MS);
    return true;
}

function learnedKeyboardView(view: { top: number; height: number }): { top: number; height: number } {
    const s = keyboardSession;
    if (!s || s.settled || Math.round(window.innerWidth) !== s.w || Math.round(window.innerHeight) !== s.h) return view;
    const learned = loadKeyboardMemory()[s.w + 'x' + s.h + '|' + keyboardKind(document.activeElement)];
    if (learned === undefined || !(learned >= KEYBOARD_MIN_INSET_PX) || learned >= s.h) return view;
    return { top: view.top, height: Math.max(0, Math.min(s.h - learned, s.h - view.top)) };
}

function fitModalToKeyboard(view: { top: number; height: number }): boolean {
    const id = topmostModal();
    const modal = id ? modalElement(id) : null;
    const content = modal ? modalContentOf(modal) : null;
    if (!id || !modal || !content) {
        naturalBox = null;
        return setModalKeyboardFit(null);
    }
    const now = uiState.modalKeyboardFit;
    if (!naturalBox || naturalBox.id !== id || !now || now.id !== id) {
        if (now) {
            uiState.modalKeyboardFit = null;
            commitNow();
        }
        naturalBox = Object.assign({ id, layout: window.innerHeight, width: window.innerWidth }, naturalBoxOf(modal, content));
    }
    if (isAndroidDevice()) {
        const room = learnedKeyboardView(view);
        const fit = modalKeyboardHoldFitFor(naturalBox, room, naturalBox.layout);
        if (now && now.id === id && androidFitStaysUp(fit, room)) return false;
        return setModalKeyboardFit(Object.assign({ id }, fit));
    }
    const fit = modalKeyboardFitFor(naturalBox, view);
    return setModalKeyboardFit(fit ? Object.assign({ id }, fit) : null);
}

function androidFitStaysUp(next: { top: number }, view: { top: number; height: number }): boolean {
    const now = uiState.modalKeyboardFit;
    if (!now || !naturalBox || now.id !== naturalBox.id || next.top <= now.top || window.innerWidth !== naturalBox.width) return false;
    const height = Math.min(naturalBox.height, now.max);
    return Number.isFinite(height) && now.top >= view.top && now.top + height <= view.top + view.height;
}

function androidHeldFitView(): { top: number; height: number } | null {
    const now = uiState.modalKeyboardFit;
    if (!(uiState.keyboardOpen || keyboardLayoutShrank()) || !now || !naturalBox || now.id !== naturalBox.id || now.id !== topmostModal() || !isAndroidDevice()) return null;
    const height = Math.round(window.innerHeight);
    return Number.isFinite(height) && height > 0 ? { top: 0, height } : null;
}

export function measureModalKeyboard(): void {
    trackAndroidKeyboard();
    trackIOSKeyboard();
    const now = topmostModalCard();
    const shown = now ? modalCardShownTop(now.card) : NaN;
    placeModalForKeyboard();
    glideKeyboardLayer(glideModalCard(shown, true));
}

function clearIOSKeyboardTimer(): void {
    if (iosKeyboardTimer !== null) clearTimeout(iosKeyboardTimer);
    iosKeyboardTimer = null;
}

function resetIOSKeyboard(): void {
    clearIOSKeyboardTimer();
    iosKeyboard = null;
    iosForecast = 0;
    iosClosing = false;
}

function settleIOSKeyboard(): void {
    iosKeyboardTimer = null;
    if (iosForecast && !iosKeyboard) iosForecastMissed = true;
    iosForecast = 0;
    if (iosKeyboard) {
        iosKeyboard.settled = true;
        iosKeyboard.applied = 0;
    }
    if (uiState.isModalOpen) measureModalKeyboard();
}

function waitIOSKeyboard(ms: number): void {
    clearIOSKeyboardTimer();
    iosKeyboardTimer = setTimeout(settleIOSKeyboard, ms);
}

function trackIOSKeyboard(): void {
    if (isAndroidDevice()) {
        if (iosKeyboard || iosForecast || iosClosing) resetIOSKeyboard();
        return;
    }
    const inset = keyboardVisibleViewport() ? Math.round(visualViewportKeyboardInset()) : 0;
    if (!inset) {
        if (!iosKeyboard) return;
        resetIOSKeyboard();
        return;
    }
    if (iosKeyboard && Math.abs(iosKeyboard.inset - inset) < 2) return;
    if (!iosKeyboard) iosKeyboard = { inset, settled: false, applied: 0 };
    iosKeyboard.inset = inset;
    iosKeyboard.settled = false;
    waitIOSKeyboard(IOS_KEYBOARD_SETTLE_MS);
}

function iosModalKeyboardViewport(): { top: number; height: number } | null {
    if (!uiState.isModalOpen || iosClosing) return null;
    const real = keyboardVisibleViewport();
    const session = iosKeyboard;
    if (iosForecast && !(session && session.settled)) return viewForInset(iosForecast, real ? real.top : 0);
    if (!real || !session) return real;
    if (session.settled) return real;
    if (!session.applied) session.applied = session.inset;
    return viewForInset(session.applied, real.top);
}

function forecastModalKeyboard(field: HTMLElement): void {
    if (isAndroidDevice() || !uiState.isModalOpen || !field.closest('.modal') || (iosForecastMissed && !iosKeyboard)) return;
    const inset = rememberedKeyboardInset(field);
    if (!(inset >= KEYBOARD_MIN_INSET_PX)) return;
    const now = iosKeyboard ? iosKeyboard.inset : 0;
    if (now && Math.abs(now - inset) < 2) return;
    iosForecast = inset;
    iosClosing = false;
    if (iosKeyboard) {
        iosKeyboard.settled = false;
        iosKeyboard.applied = 0;
    }
    waitIOSKeyboard(IOS_KEYBOARD_FORECAST_MS);
    measureModalKeyboard();
}

function noteIOSFieldFocus(e: FocusEvent): void {
    if (isAndroidDevice()) return;
    const field = textEntryField(e.target);
    if (!field) {
        if (iosClosing && inputViewField(e.target)) {
            iosClosing = false;
            if (uiState.isModalOpen) measureModalKeyboard();
        }
        return;
    }
    if (touchesDown > 0) return;
    iosClosing = false;
    const tapped = performance.now() - lastTouchEndAt < NATIVE_TAP_FOCUS_MS;
    if (iosKeyboard || (tapped && lastTouchTarget === field)) forecastModalKeyboard(field);
}

function noteIOSFieldBlur(e: FocusEvent): void {
    if (isAndroidDevice() || !uiState.isModalOpen || !inputViewField(e.target) || inputViewField(e.relatedTarget)) return;
    if (!iosKeyboard && !iosForecast) return;
    iosClosing = true;
    iosForecast = 0;
    measureModalKeyboard();
}

function placeModalForKeyboard(): void {
    modalWasOpen = uiState.isModalOpen;
    modalStackSeen = uiState.modalStack;
    modalDisplaySeen = uiState.modalDisplay;
    keyboardOpenSeen = uiState.keyboardOpen;
    const view = isAndroidDevice() ? modalKeyboardViewport() : iosModalKeyboardViewport();
    const top = view ? view.top : 0;
    const height = view ? view.height : 0;
    let changed = false;
    const fit = uiState.modalKeyboardFit;
    const pan = top - uiState.modalViewportTop;
    if (pan && fit && isNativeAndroid() && uiState.keyboardOpen) {
        changed = setModalKeyboardFit({ ...fit, top: fit.top + pan, shift: fit.shift + pan });
    }
    if (uiState.modalViewportTop !== top) { uiState.modalViewportTop = top; changed = true; }
    if (uiState.modalViewportHeight !== height) { uiState.modalViewportHeight = height; changed = true; }
    if (!view) {
        const held = androidHeldFitView();
        if (!held || !naturalBox || !androidFitStaysUp(modalKeyboardHoldFitFor(naturalBox, held, naturalBox.layout), held)) {
            naturalBox = null;
            if (setModalKeyboardFit(null)) changed = true;
        }
        if (changed) commitNow();
        return;
    }
    if (fitModalToKeyboard(view)) changed = true;
    if (changed) commitNow();
    revealFocusedModalField();
}

function queueModalMeasure(scope: LifecycleScope): void {
    if (measureQueued) return;
    measureQueued = true;
    queueMicrotask(() => {
        measureQueued = false;
        if (scope.disposed) return;
        commitNow();
        measureModalKeyboard();
    });
}

function noteModalFocus(): void {
    if (uiState.isModalOpen && uiState.modalViewportHeight > 0) measureModalKeyboard();
}

function revealAfterResize(): void {
    if (uiState.isModalOpen && uiState.modalViewportHeight === 0) revealFocusedModalField();
}

function modalTapField(target: EventTarget | null): HTMLElement | null {
    const el = (iosTapFieldOf(target) || target) as HTMLInputElement | null;
    if (!el || typeof el.closest !== 'function' || (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA')) return null;
    if (!MODAL_TAP_TYPES.has(String(el.type || '').toLowerCase()) || el.disabled || el.readOnly) return null;
    if (document.activeElement === el && (el === modalTapFocused || keyboardVisibleViewport())) return null;
    const modal = el.closest('.modal');
    if (modal) return modal.id && modalIsOpen(modal.id) ? el : null;
    if (el.closest('.app-lock')) return securityState.appIsLocked && usesIOSPanelHandoff() && pageFieldStaysAboveKeyboard(el) ? el : null;
    return !uiState.isModalOpen && pageTapField(el) && (pageFieldStaysAboveKeyboard(el) || pageFieldRaiseFor(el) > 0) ? el : null;
}

export function pageFieldPartOf(target: EventTarget | null): HTMLElement | null {
    const node = elementTarget(target);
    if (!node || typeof node.closest !== 'function' || !pageKeyboardManaged() || uiState.isModalOpen) return null;
    for (const name of PAGE_TAP_FIELDS) {
        const field = elementOf<HTMLInputElement>(name);
        const card: Element | null = field && node !== field ? fieldCardOf(field) : null;
        if (!field || !card || !card.contains(node)) continue;
        const control = node.closest(PAGE_PART_CONTROLS);
        const ownLabel = !!control && !!field.labels && Array.prototype.includes.call(field.labels, control);
        return control && !ownLabel && card.contains(control) ? null : field;
    }
    return null;
}

function pagePickerOf(target: EventTarget | null): HTMLElement | null {
    const node = elementTarget(target);
    const picker = node && typeof node.closest === 'function' ? inputViewField(node.closest('select, input')) : null;
    if (!picker || textEntryField(picker) || !usesIOSPanelHandoff() || uiState.isModalOpen) return null;
    const { side, main } = activePanelSections();
    return (side && side.contains(picker)) || (main && main.contains(picker)) ? picker : null;
}

function pickerTakingFocus(e: FocusEvent): HTMLElement | null {
    const recentTap = performance.now() - lastTouchEndAt < NATIVE_TAP_FOCUS_MS ? lastTouchTarget : null;
    const picker = pagePickerOf(e.relatedTarget) || pagePickerOf(recentTap);
    return picker && !sameNode(e.target, picker) ? picker : null;
}

function pageTapTarget(target: EventTarget | null): HTMLElement | null {
    const el = (iosTapFieldOf(target) || target) as HTMLElement | null;
    return el && textEntryField(el) && !uiState.isModalOpen && pageTapField(el) ? el : null;
}

function startNativePageTap(e: TouchEvent): boolean {
    if (!usesIOSPanelHandoff() || !e.touches || e.touches.length !== 1) return false;
    const field = pageTapTarget(e.target);
    if (!field) return false;
    const focused = sameNode(document.activeElement, field);
    const phone = window.innerWidth < PAGE_TAP_PHONE_MAX_WIDTH;
    if (focused ? softKeyboardShown() || !phone || modalTapField(e.target) !== null : !filePickerMenu) return false;
    pageRefocus = { field, until: performance.now() + NATIVE_TAP_FOCUS_MS };
    return true;
}

function pageRefocusTarget(target: EventTarget | null): HTMLElement | null {
    const refocus = pageRefocus;
    const field = refocus && performance.now() <= refocus.until ? pageTapTarget(target) : null;
    return field && refocus && sameNode(field, refocus.field) ? refocus.field : null;
}

function finishNativePageTap(e: FocusEvent): boolean {
    const refocus = pageRefocus;
    if (!refocus || !sameNode(e.target, refocus.field)) return false;
    pageRefocus = null;
    tapFocusTouch = null;
    if (performance.now() > refocus.until || document.activeElement !== refocus.field) return true;
    focusElementWithoutScroll(refocus.field);
    raisePageField(refocus.field, pageFieldRaiseFor(refocus.field));
    return true;
}

function noteFilePicker(e: Event): void {
    const el = e.target as HTMLInputElement | null;
    const file = !!el && el.tagName === 'INPUT' && String(el.type).toLowerCase() === 'file';
    if (e.type === 'click') {
        if (!file || !usesIOSPanelHandoff()) return;
        filePickerMenu = true;
        filePickerAt = performance.now();
    } else if (!file) filePickerMenu = false;
}

function startPagePickerTap(e: TouchEvent): void {
    const picker = pagePickerOf(e.target);
    if (!picker) return;
    const { side, main } = activePanelSections();
    if (side) stopPanelGlide(side);
    if (main) stopPanelGlide(main);
    const active = document.activeElement;
    if (!e.touches || e.touches.length !== 1 || !pageRaise || !sameNode(active, pageRaise.field) || !textEntryField(active) || !softKeyboardShown()) return;
    handOverRaiseToPicker(picker);
    blurActiveElement();
}

function notePageFieldBlur(e: FocusEvent): void {
    if (caretHide && e.target === caretHide.field) showCaret(false);
    if (!pageRaise || !sameNode(e.target, pageRaise.field)) return;
    if (pageRefocus && sameNode(e.target, pageRefocus.field)) return;
    const picker = pickerTakingFocus(e);
    if (!picker) {
        lowerPageField();
        return;
    }
    handOverRaiseToPicker(picker);
}

function notePageFieldFocus(e: FocusEvent): void {
    if (pageTapField(elementTarget(e.target))) pageFocusAt = performance.now();
    const caretField = htmlTarget(e.target);
    if (caretField) hideCaretWhileGliding(caretField);
}

export function notePageViewportPan(): void {
    const vv = window.visualViewport;
    if (!vv || !(vv.offsetTop > 0) || !androidPageKeyboard() || uiState.isModalOpen || touchesDown > 0) return;
    if (performance.now() - pageFocusAt > PAGE_PAN_GUARD_MS || !pageTapField(document.activeElement)) return;
    clearPageRaiseTimer();
    settlePageRaise();
}

function clearFilePickerScrollTimer(): void {
    if (filePickerScrollTimer !== null) clearTimeout(filePickerScrollTimer);
    filePickerScrollTimer = null;
}

function restorePageFieldDocumentScroll(): void {
    clearFilePickerScrollTimer();
    if (performance.now() - filePickerAt >= FILE_PICKER_SETTLE_MS) {
        restorePageFieldDocumentScrollNow();
        return;
    }
    filePickerScrollTimer = setTimeout(() => {
        filePickerScrollTimer = null;
        restorePageFieldDocumentScrollNow();
    }, FILE_PICKER_SCROLL_QUIET_MS);
}

function restorePageFieldDocumentScrollNow(): void {
    const raise = pageRaise;
    const y = window.scrollY || 0;
    if (!raise || !(y > 0) || touchesDown > 0 || uiState.isModalOpen || !usesIOSPanelHandoff() || !sameNode(document.activeElement, raise.field) || !textEntryField(raise.field)) return;
    const vv = window.visualViewport;
    const height = vv ? Math.round(vv.height) : 0;
    const box = pageFieldBox(raise.field);
    if (!(height > 0) || !(box.height > 0) || box.top + y < 0 || box.bottom + y + MODAL_KEYBOARD_GAP_PX > height) return;
    scrollWindowToTop();
}

export function settleDocumentScroll(): void {
    if (usesIOSPanelHandoff() && (softKeyboardShown() || textEntryField(document.activeElement))) return;
    scrollWindowToTop();
}

function noteTouchesDown(e: TouchEvent): void {
    touchesDown = e.touches ? e.touches.length : 0;
    const first = e.changedTouches && e.changedTouches.length ? e.changedTouches[0] : null;
    if (e.type === 'touchstart') tapFocusTouch = first ? { id: first.identifier, x: first.clientX, y: first.clientY } : null;
    if (e.type !== 'touchend' && e.type !== 'touchcancel') return;
    if (e.type === 'touchcancel' || touchLeftTap(e)) tapFocusTouch = null;
    lastTouchEndAt = performance.now();
    lastTouchTarget = e.type === 'touchend' && e.changedTouches && e.changedTouches.length ? e.changedTouches[0]?.target ?? null : null;
}

function endTapFocus(e: Event): void {
    if (!tapFocusTouch || touchesDown > 0) return;
    const node = elementTarget(e.target);
    const label = node && typeof node.closest === 'function' ? node.closest('label') : null;
    const control = (label ? label.control : null) || inputViewField(node);
    if (control && !sameNode(document.activeElement, control)) return;
    tapFocusTouch = null;
}

function touchLeftTap(e: TouchEvent): boolean {
    const start = tapFocusTouch;
    const list = e.changedTouches;
    if (!start || !list) return false;
    for (let i = 0; i < list.length; i++) {
        const t = list[i];
        if (t && t.identifier === start.id) return Math.abs(t.clientX - start.x) > TAP_FOCUS_MOVE_MAX_PX || Math.abs(t.clientY - start.y) > TAP_FOCUS_MOVE_MAX_PX;
    }
    return false;
}

function keyboardFocusStaysInView(field: HTMLElement, view: { top: number; height: number }): boolean {
    const modal = field.closest('.modal');
    if (modal) return !!modal.id && modalIsOpen(modal.id);
    if (uiState.isModalOpen) return false;
    if (ENTRY_SEARCH_FIELDS.some((name) => elementOf(name) === field) && entrySearchMovesField()) return true;
    if (elementOf('searchPhoneInput') === field && window.innerWidth < SEARCH_PULL_UP_MAX_WIDTH) return true;
    const box = pageFieldBox(field);
    return box.height > 0 && box.top >= view.top && box.bottom + MODAL_KEYBOARD_GAP_PX <= view.top + view.height;
}

function keepKeyboardFocusInPlace(e: FocusEvent): void {
    if (finishNativePageTap(e)) return;
    const tapFocus = !!tapFocusTouch && (touchesDown > 0 || performance.now() - lastTouchEndAt < NATIVE_TAP_FOCUS_MS);
    tapFocusTouch = null;
    if (tapFocus || touchesDown > 0 || !usesIOSPanelHandoff()) return;
    const field = inputViewField(e.target);
    const view = field ? keyboardVisibleViewport() : null;
    if (!field || !view || document.activeElement !== field) return;
    const raise = keyboardFocusStaysInView(field, view) ? 0 : pageAccessoryRaise(field, view);
    if (raise === null) return;
    focusElementWithoutScroll(field);
    if (raise > 0) raisePageField(field, raise);
}

function pageAccessoryRaise(field: HTMLElement, view: { top: number; height: number }): number | null {
    if (uiState.isModalOpen || !pageTapField(field)) return null;
    const need = pageRaiseNeeded(field, view.top + view.height);
    return need > 0 ? need : null;
}

function notePagePartTouchStart(e: TouchEvent): boolean {
    const field = pageFieldPartOf(e.target);
    if (!field || !e.touches || e.touches.length !== 1) return false;
    const hold = document.activeElement === field && (androidPageKeyboard() || softKeyboardShown());
    if (!hold && !(androidPageKeyboard() && modalTapField(field) === field)) return false;
    const t = e.touches[0];
    if (!t) return false;
    pagePartTap = { id: t.identifier, x: t.clientX, y: t.clientY, at: e.timeStamp, field, hold };
    return true;
}

function finishPagePartTap(e: TouchEvent): boolean {
    const part = pagePartTap;
    pagePartTap = null;
    if (!part || pageFieldPartOf(e.target) !== part.field || !tapEndedInPlace(e, part, MODAL_TAP_SLOP_PX, MODAL_TAP_MAX_MS)) return false;
    if (part.hold && document.activeElement === part.field) {
        heldPartClick = { field: part.field, until: performance.now() + CAUGHT_CLICK_MS };
        return true;
    }
    e.preventDefault();
    focusCaughtField(part.field);
    return true;
}

export function noteModalTouchStart(e: TouchEvent): void {
    noteTouchesDown(e);
    startPagePickerTap(e);
    modalTap = null;
    pagePartTap = null;
    heldPartClick = null;
    caughtClick = null;
    if (modalFocusRefused || notePagePartTouchStart(e) || startNativePageTap(e)) return;
    const ios = usesIOSPanelHandoff();
    if (!ios && !isAndroidDevice()) return;
    const field = modalTapField(e.target);
    if (!field || !e.touches || e.touches.length !== 1) return;
    if (!ios && ((field.closest('.modal') && !isNativeAndroid()) || (document.activeElement === field && uiState.keyboardOpen))) return;
    const t = e.touches[0];
    if (!t) return;
    modalTap = { id: t.identifier, x: t.clientX, y: t.clientY, at: e.timeStamp, field };
}

function keyboardButtonOf(target: EventTarget | null): HTMLButtonElement | null {
    const el = elementTarget(target);
    const button = el && typeof el.closest === 'function' ? el.closest('button') : null;
    const modal = button && !button.disabled ? button.closest('.modal') : null;
    if (!button || !modal || !modal.id || !modalIsOpen(modal.id) || composingField) return null;
    const field = textEntryField(document.activeElement);
    return field && modal.contains(field) && softKeyboardShown() ? button : null;
}

export function noteModalButtonTouchStart(e: TouchEvent): void {
    modalButtonTap = null;
    pressedModalButton = null;
    if (!usesIOSPanelHandoff() || !e.touches || e.touches.length !== 1) return;
    const button = keyboardButtonOf(e.target);
    if (!button) return;
    const t = e.touches[0];
    if (!t) return;
    modalButtonTap = { id: t.identifier, x: t.clientX, y: t.clientY, at: e.timeStamp, button };
}

export function tapModalButtonKeepingKeyboard(e: TouchEvent): void {
    const tap = modalButtonTap;
    modalButtonTap = null;
    if (!tap || keyboardButtonOf(e.target) !== tap.button || !tapEndedInPlace(e, tap, MODAL_TAP_SLOP_PX, MODAL_TAP_MAX_MS)) return;
    e.preventDefault();
    pressElement(tap.button);
    pressedModalButton = { button: tap.button, until: performance.now() + CAUGHT_CLICK_MS };
}

export function swallowPressedButtonClick(e: Event): void {
    const pressed = pressedModalButton;
    if (!pressed) return;
    if (performance.now() > pressed.until) {
        pressedModalButton = null;
        return;
    }
    const target = nodeTarget(e.target);
    if (!target || (target !== pressed.button && !pressed.button.contains(target))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type === 'click') pressedModalButton = null;
}

export function noteComposition(e: Event): void {
    composingField = e.type === 'compositionstart' ? e.target : null;
}

export function forgetModalTap(e?: TouchEvent): void {
    modalTap = null;
    pagePartTap = null;
    modalButtonTap = null;
    if (e) noteTouchesDown(e);
}

function forgetModalTapFocus(): void {
    modalTapFocused = null;
}

function forgetIOSTapFocus(): void {
    if (usesIOSPanelHandoff()) modalTapFocused = null;
}

export function focusModalFieldWithoutScroll(e: TouchEvent): void {
    noteTouchesDown(e);
    if (finishPagePartTap(e)) return;
    const tap = modalTap;
    modalTap = null;
    if (!tap || modalTapField(e.target) !== tap.field || !tapEndedInPlace(e, tap, MODAL_TAP_SLOP_PX, MODAL_TAP_MAX_MS)) return;
    e.preventDefault();
    focusCaughtField(tap.field);
}

function focusCaughtField(field: HTMLElement): void {
    const page = pageTapField(field);
    if (page && androidPageKeyboard()) resetVisualViewportPan();
    if (document.activeElement === field) blurActiveElement();
    if (!focusElementWithoutScroll(field)) {
        modalFocusRefused = true;
        return;
    }
    modalTapFocused = field;
    if (usesIOSPanelHandoff()) caughtClick = { field, until: performance.now() + CAUGHT_CLICK_MS };
    else if (field.closest('.modal')) revealFocusedModalField();
    if (page) raisePageField(field, pageFieldRaiseFor(field));
}

function syntheticTapClick(e: MouseEvent): boolean {
    return !e.defaultPrevented && e.button === 0 && touchesDown === 0 && performance.now() - lastTouchEndAt <= CAUGHT_CLICK_MS && usesIOSPanelHandoff();
}

function focusSyntheticTapField(e: MouseEvent): void {
    if (!syntheticTapClick(e) || catchIOSSearchSyntheticTap(e) || modalFocusRefused) return;
    const field = modalTapField(e.target) || pageRefocusTarget(e.target);
    if (!field) return;
    e.preventDefault();
    focusCaughtField(field);
}

export function appLockPinFocusOptions(): FocusOptions | undefined {
    commitNow();
    const pin = elementOf('appLockPinInput');
    return pin && usesIOSPanelHandoff() && pageFieldStaysAboveKeyboard(pin) ? { preventScroll: true } : undefined;
}

function keepsSyntheticClickHold(e: Event, hold: SyntheticClickHold, swallows: (target: Node, field: HTMLElement) => boolean): boolean {
    if (performance.now() > hold.until || document.activeElement !== hold.field) return false;
    const target = nodeTarget(e.target);
    if (!target || !swallows(target, hold.field)) return true;
    e.preventDefault();
    return e.type !== 'click';
}

function heldPartTarget(target: Node, field: HTMLElement): boolean {
    return target !== field && !field.contains(target) && (pageFieldPartOf(target) === field || iosTapFieldOf(target) === field);
}

function caughtFieldTarget(target: Node, field: HTMLElement): boolean {
    return target === field || field.contains(target) || iosTapFieldOf(target) === field;
}

function swallowHeldPartClick(e: Event): void {
    if (heldPartClick && !keepsSyntheticClickHold(e, heldPartClick, heldPartTarget)) heldPartClick = null;
}

function swallowCaughtClick(e: Event): void {
    if (caughtClick && !keepsSyntheticClickHold(e, caughtClick, caughtFieldTarget)) caughtClick = null;
}

function swallowSyntheticClick(e: Event): void {
    swallowHeldPartClick(e);
    swallowCaughtClick(e);
    swallowPressedButtonClick(e);
}

export function listenModalKeyboard(scope: LifecycleScope): void {
    modalWasOpen = false;
    modalStackSeen = uiState.modalStack;
    modalDisplaySeen = uiState.modalDisplay;
    keyboardOpenSeen = uiState.keyboardOpen;
    measureQueued = false;
    naturalBox = null;
    modalTap = null;
    pagePartTap = null;
    heldPartClick = null;
    modalButtonTap = null;
    pressedModalButton = null;
    composingField = null;
    modalFocusRefused = false;
    modalTapFocused = null;
    forgetKeyboardMemory();
    endKeyboardSession();
    resetModalGlides();
    touchesDown = 0;
    caughtClick = null;
    resetPageRaise();
    pageRefocus = null;
    filePickerMenu = false;
    filePickerAt = -Infinity;
    clearFilePickerScrollTimer();
    lastTouchEndAt = -Infinity;
    pageFocusAt = -Infinity;
    tapFocusTouch = null;
    lastTouchTarget = null;
    iosForecastMissed = false;
    resetIOSKeyboard();
    if (uiState.modalViewportTop !== 0) uiState.modalViewportTop = 0;
    if (uiState.modalViewportHeight !== 0) uiState.modalViewportHeight = 0;
    if (uiState.modalKeyboardFit) uiState.modalKeyboardFit = null;
    if (uiState.keyboardCover !== 0) uiState.keyboardCover = 0;
    scope.listen(window, 'resize', trackAndroidKeyboard);
    scope.listen(window, 'resize', revealAfterResize);
    scope.listen(document, 'touchstart', noteModalTouchStart, { capture: true, passive: true });
    scope.listen(document, 'touchend', focusModalFieldWithoutScroll, { capture: true, passive: false });
    scope.listen(document, 'touchstart', noteModalButtonTouchStart, { capture: true, passive: true });
    scope.listen(document, 'touchend', tapModalButtonKeepingKeyboard, { capture: true, passive: false });
    scope.listen(document, 'touchcancel', forgetModalTap, { capture: true, passive: true });
    scope.listen(document, 'compositionstart', noteComposition, { capture: true });
    scope.listen(document, 'compositionend', noteComposition, { capture: true });
    scope.listen(document, 'focusin', forgetModalTapFocus, { capture: true });
    scope.listen(window, 'blur', forgetIOSTapFocus);
    scope.listen(document, 'focus', keepKeyboardFocusInPlace, { capture: true });
    scope.listen(document, 'focusin', noteIOSFieldFocus, { capture: true });
    scope.listen(document, 'focusout', noteIOSFieldBlur, { capture: true });
    scope.listen(document, 'focusout', notePageFieldBlur, { capture: true });
    scope.listen(document, 'focusin', notePageFieldFocus, { capture: true });
    scope.listen(document, 'input', notePageFieldInput, { capture: true });
    scope.listen(window, 'scroll', restorePageFieldDocumentScroll, { passive: true });
    scope.listen(document, 'mousedown', swallowSyntheticClick, { capture: true });
    scope.listen(document, 'click', swallowSyntheticClick, { capture: true });
    scope.listen(document, 'click', noteFilePicker, { capture: true, passive: true });
    scope.listen(window, 'click', endTapFocus, { passive: true });
    scope.listen(document, 'focusin', noteFilePicker, { capture: true, passive: true });
    scope.listen(document, 'mousedown', focusSyntheticTapField, { capture: true });
    scope.onDispose(() => {
        endKeyboardSession();
        clearFilePickerScrollTimer();
        resetIOSKeyboard();
        endModalGlides();
        caughtClick = null;
        endPageRaise();
        naturalBox = null;
        modalTap = null;
        modalTapFocused = null;
        uiState.modalViewportTop = 0;
        uiState.modalViewportHeight = 0;
        uiState.modalKeyboardFit = null;
        uiState.keyboardCover = 0;
    });
    const vv = window.visualViewport;
    if (!vv) return;
    scope.listen(vv, 'resize', noteKeyboardViewport);
    scope.listen(vv, 'resize', measureModalKeyboard);
    scope.listen(vv, 'scroll', measureModalKeyboard);
    scope.listen(vv, 'resize', measureKeyboardCover);
    scope.listen(vv, 'scroll', measureKeyboardCover);
    scope.listen(vv, 'resize', notePageKeyboardResize);
    scope.listen(vv, 'scroll', notePageViewportPan);
    measureKeyboardCover();
    scope.listen(document, 'focusin', noteModalFocus);
    scope.onDispose(uiState.subscribe(() => {
        if (uiState.keyboardOpen !== keyboardOpenSeen) {
            keyboardOpenSeen = uiState.keyboardOpen;
            measureKeyboardCover();
            if (uiState.isModalOpen || uiState.modalViewportHeight > 0) queueModalMeasure(scope);
        }
        if (uiState.isModalOpen === modalWasOpen && uiState.modalStack === modalStackSeen && uiState.modalDisplay === modalDisplaySeen) return;
        modalWasOpen = uiState.isModalOpen;
        modalStackSeen = uiState.modalStack;
        modalDisplaySeen = uiState.modalDisplay;
        queueModalMeasure(scope);
    }));
}
