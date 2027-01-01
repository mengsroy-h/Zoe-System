import { quietFailure, quietly } from '../../core/quiet';
import { uiState } from '../../core/state';
import { isAndroidDevice } from '../../platform/native';
import { elementTarget, htmlTarget } from '../../ui/dom-target';
import { animateElement, elementOf, refreshFieldCaret, resetVisualViewportPan, setElementScrollTop } from '../refs';
import { ENTRY_SEARCH_FIELDS, entrySearchMovesField } from './entry-search';
import { rememberedKeyboardInset } from './keyboard-memory';
import { MODAL_KEYBOARD_GAP_PX, PAGE_TAP_FIELDS, keyboardVisibleViewport, sameNode, textEntryField, translateYOf } from './keyboard-view';
import { PANEL_GLIDE_HOLD_MAX_MS, PANEL_SEARCH_GLIDE, PANEL_SEARCH_GLIDE_MS, beginPanelGlideSnapPause, panelGlideFrom } from './panel-motion';
import { activePanelSections, panelIsCollapsed, usesIOSPanelHandoff } from './panels';
import type { PanelGlide } from './panel-motion';

export const PAGE_TAP_KEYBOARD_RATIO = 0.5;
export const PAGE_TAP_PHONE_KEYBOARD_RATIO = 0.45;
export const PAGE_TAP_PHONE_MAX_WIDTH = 600;
export const NATIVE_TAP_FOCUS_MS = 1000;
export const IOS_KEYBOARD_SETTLE_MS = 400;
export const PAGE_RAISE_TOP_MARGIN_PX = 12;
export const PAGE_KEYBOARD_GAP_PX = 24;
export const PAGE_RAISE_SNAP_CLEAR_RATIO = 0.35;
export const PAGE_RAISE_HOLD_MAX_MS = 300000;
export const PAGE_CARET_HIDE_MAX_MS = PANEL_SEARCH_GLIDE_MS + PANEL_GLIDE_HOLD_MAX_MS + 200;
export const SEARCH_PULL_UP_MAX_WIDTH = 992;
export let pageRaise: { field: HTMLElement; by: number; page: string; release: () => void } | null = null;
let pageRaiseTimer: ReturnType<typeof setTimeout> | null = null;
let pageGlides: PanelGlide[] = [];
export let caretHide: { field: HTMLElement; anim: Animation } | null = null;

export function pageTapField(el: Element | null): boolean {
    if (!el) return false;
    if (PAGE_TAP_FIELDS.some((name) => elementOf(name) === el)) return true;
    if (window.innerWidth >= SEARCH_PULL_UP_MAX_WIDTH || uiState.currentAppPage !== 'entry') return false;
    return ENTRY_SEARCH_FIELDS.some((name) => elementOf(name) === el) && !entrySearchMovesField();
}

export function androidPageKeyboard(): boolean {
    return !usesIOSPanelHandoff() && isAndroidDevice();
}

export function pageKeyboardManaged(): boolean {
    return usesIOSPanelHandoff() || isAndroidDevice();
}

function expectedKeyboardLine(el: HTMLElement, height: number): number {
    const seen = rememberedKeyboardInset(el);
    const phone = window.innerWidth < PAGE_TAP_PHONE_MAX_WIDTH && height > window.innerWidth;
    return height - (seen > 0 ? seen : Math.round(height * (phone ? PAGE_TAP_PHONE_KEYBOARD_RATIO : PAGE_TAP_KEYBOARD_RATIO)));
}

function glideShiftOf(el: Element): number {
    const { side, main } = activePanelSections();
    const section = [side, main].find((s) => !!s && s.contains(el));
    return section ? translateYOf(String(getComputedStyle(section).transform || '')) : 0;
}

export function pageFieldBox(el: Element): { top: number; bottom: number; height: number } {
    const box = el.getBoundingClientRect();
    const shift = glideShiftOf(el);
    return { top: box.top - shift, bottom: box.bottom - shift, height: box.height };
}

export function pageFieldStaysAboveKeyboard(el: HTMLElement): boolean {
    const height = window.innerHeight;
    if (!Number.isFinite(height) || height <= 0) return false;
    const box = pageFieldBox(el);
    return Number.isFinite(box.bottom) && box.height > 0 && box.top >= 0 && box.bottom + MODAL_KEYBOARD_GAP_PX <= expectedKeyboardLine(el, height);
}

export function pageRaiseNeeded(el: HTMLElement, line: number): number {
    return pageRaiseWithGap(el, line, PAGE_KEYBOARD_GAP_PX) || pageRaiseWithGap(el, line, MODAL_KEYBOARD_GAP_PX);
}

function pageRaiseWithGap(el: HTMLElement, line: number, gap: number): number {
    if (!pageKeyboardManaged() || window.innerWidth >= SEARCH_PULL_UP_MAX_WIDTH || uiState.isModalOpen) return 0;
    const pages = elementOf('appPages');
    const { side, main } = activePanelSections();
    if (!pages || !side || !main) return 0;
    const inSide = side.contains(el);
    if (!inSide && !main.contains(el)) return 0;
    const box = pageFieldBox(el);
    const need = Math.ceil(box.bottom + gap - line);
    if (!Number.isFinite(need) || need <= 0 || !(box.height > 0)) return 0;
    const top = pages.getBoundingClientRect().top;
    const pad = parseFloat(getComputedStyle(pages).paddingTop);
    const scrolled = pages.scrollTop;
    const snapAt = pageFieldBox(main).top - top + scrolled;
    if (box.top - need < top + (pad > 0 ? pad : 0) + PAGE_RAISE_TOP_MARGIN_PX || need > pages.scrollHeight - pages.clientHeight - scrolled) return 0;
    if (!inSide) return scrolled + need <= snapAt ? need : 0;
    return snapAt - (scrolled + need) > pages.clientHeight * PAGE_RAISE_SNAP_CLEAR_RATIO ? need : 0;
}

export function pageFieldRaiseFor(el: HTMLElement): number {
    const height = window.innerHeight;
    return Number.isFinite(height) && height > 0 ? pageRaiseNeeded(el, expectedKeyboardLine(el, height)) : 0;
}

function glidePageScroll(to: number): number {
    const pages = elementOf('appPages');
    if (!pages) return 0;
    const { side, main } = activePanelSections();
    const from = pages.scrollTop;
    const parts = [side, main].filter((el): el is HTMLElement => !!el).map((el) => ({ el, top: el.getBoundingClientRect().top }));
    setElementScrollTop(pages, to);
    const moved = pages.scrollTop - from;
    if (moved) pageGlides = parts.map((p) => panelGlideFrom(p.el, p.top, PANEL_SEARCH_GLIDE)).filter((g): g is PanelGlide => !!g);
    return moved;
}

export function showCaret(refresh: boolean): void {
    const hide = caretHide;
    caretHide = null;
    if (!hide) return;
    try { hide.anim.cancel(); } catch (e) { quietFailure('modal-keyboard', e); }
    if (refresh && document.activeElement === hide.field) refreshFieldCaret(hide.field);
}

export function hideCaretWhileGliding(field: HTMLElement): void {
    if (!usesIOSPanelHandoff() || document.activeElement !== field || !textEntryField(field)) return;
    const { side, main } = activePanelSections();
    const running = pageGlides.filter((g) => g.running());
    if (!running.length || !((side && side.contains(field)) || (main && main.contains(field)))) return;
    showCaret(false);
    const anim = animateElement(field, [{ caretColor: 'transparent' }, { caretColor: 'transparent' }], { duration: PAGE_CARET_HIDE_MAX_MS });
    if (!anim) return;
    if (anim.finished && typeof anim.finished.then === 'function') anim.finished.then(() => {}, quietly('modal-keyboard'));
    const hide = { field, anim };
    caretHide = hide;
    const settle = () => {
        if (caretHide === hide) showCaret(true);
    };
    Promise.all(running.map((g) => g.settled())).then(settle, settle);
}

function holdPageSnap(): () => void {
    return beginPanelGlideSnapPause(PAGE_RAISE_HOLD_MAX_MS);
}

function extendPageSnapHold(): void {
    holdPageSnap()();
}

export function raisePageField(field: HTMLElement, by: number): void {
    const pages = elementOf('appPages');
    if (!pages || !(by > 0)) return;
    const current = pageRaise && (pageRaise.field === field || !sameNode(document.activeElement, pageRaise.field)) ? pageRaise : null;
    const release = current ? current.release : holdPageSnap();
    const moved = glidePageScroll(pages.scrollTop + by);
    if (moved > 0) extendPageSnapHold();
    if (moved <= 0 && !current) {
        release();
        return;
    }
    pageRaise = { field, by: (current ? current.by : 0) + Math.max(0, moved), page: uiState.currentAppPage, release };
    hideCaretWhileGliding(field);
}

export function clearPageRaiseTimer(): void {
    if (pageRaiseTimer !== null) clearTimeout(pageRaiseTimer);
    pageRaiseTimer = null;
}

function dropPageRaise(): void {
    const raise = pageRaise;
    pageRaise = null;
    clearPageRaiseTimer();
    if (raise) raise.release();
}

export function lowerPageField(): void {
    const raise = pageRaise;
    pageRaise = null;
    clearPageRaiseTimer();
    if (!raise) return;
    const pages = elementOf('appPages');
    const sections = activePanelSections();
    if (pages && raise.page === uiState.currentAppPage && sections.side && !panelIsCollapsed(sections.panel)) {
        glidePageScroll(Math.max(0, pages.scrollTop - raise.by));
    }
    raise.release();
}

export function handOverRaiseToPicker(picker: HTMLElement): void {
    if (!pageRaise) return;
    pageRaise.field = picker;
    clearPageRaiseTimer();
    pageRaiseTimer = setTimeout(lowerUnlessRaiseFieldFocused, NATIVE_TAP_FOCUS_MS);
}

function lowerUnlessRaiseFieldFocused(): void {
    pageRaiseTimer = null;
    if (pageRaise && !sameNode(document.activeElement, pageRaise.field)) lowerPageField();
}

function pageKeyboardLine(): number | null {
    if (uiState.keyboardOpen) {
        const height = Math.round(window.innerHeight);
        return Number.isFinite(height) && height > 0 ? height : null;
    }
    const view = keyboardVisibleViewport();
    return view ? view.height : null;
}

function settleAndroidPageRaise(field: HTMLElement): void {
    const line = pageKeyboardLine();
    if (line === null) return;
    const box = pageFieldBox(field);
    const need = pageRaiseNeeded(field, line);
    if (need <= 0 && !(box.height > 0 && box.bottom + MODAL_KEYBOARD_GAP_PX <= line)) return;
    resetVisualViewportPan();
    raisePageField(field, need);
}

export function settlePageRaise(): void {
    pageRaiseTimer = null;
    const field = htmlTarget(document.activeElement);
    if (!field || !pageTapField(field) || uiState.isModalOpen) return;
    if (androidPageKeyboard()) {
        settleAndroidPageRaise(field);
        return;
    }
    const view = keyboardVisibleViewport();
    if (view) raisePageField(field, pageRaiseNeeded(field, view.top + view.height));
    else if (usesIOSPanelHandoff() && pageRaise && sameNode(field, pageRaise.field)) lowerPageField();
}

export function notePageKeyboardResize(): void {
    if (!pageKeyboardManaged() || !pageTapField(document.activeElement)) return;
    clearPageRaiseTimer();
    pageRaiseTimer = setTimeout(settlePageRaise, IOS_KEYBOARD_SETTLE_MS);
}

export function notePageFieldInput(e: Event): void {
    if (!pageKeyboardManaged() || e.target !== document.activeElement || !pageTapField(elementTarget(e.target))) return;
    clearPageRaiseTimer();
    settlePageRaise();
}

export function endPageRaise(): void {
    dropPageRaise();
    showCaret(false);
}

export function resetPageRaise(): void {
    endPageRaise();
    pageGlides = [];
}
