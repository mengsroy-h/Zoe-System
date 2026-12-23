import { securityState, uiState } from '../../core/state';
import { sessionVerificationRequired } from '../../core/session-verification';
import { modalElement } from '../components/modals/Modal';
import { topmostModal } from '../lifecycle/layers';
import type { LifecycleScope } from '../lifecycle/scope';
import { revealUpTo } from './modal-keyboard';
import { scannerEndsBurst } from './scanner-input';
import { blurActiveElement, elementOf, focusElementWithoutScroll } from '../refs';

const FOCUSABLE = 'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], summary, [tabindex]:not([tabindex="-1"])';
const FOCUS_OUTSIDE_LAYER = '.toast-container';

let tabBackwards = false;

export function focusTrapLayer(): HTMLElement | null {
    if (securityState.appIsLocked || sessionVerificationRequired()) {
        const pin = elementOf('appLockPinInput');
        return pin ? (pin.closest('.app-lock') as HTMLElement | null) : null;
    }
    if (!uiState.isModalOpen) {
        if (uiState.drawerOpen) return elementOf('sideDrawer');
        return uiState.notifyDrawerOpen ? elementOf('notifyDrawer') : null;
    }
    const id = topmostModal();
    return id ? modalElement(id) : null;
}

function foldedAway(el: HTMLElement): boolean {
    const folded = el.closest('details:not([open])');
    return !!folded && el.closest('summary')?.parentElement !== folded;
}

function focusableIn(layer: HTMLElement): HTMLElement[] {
    return Array.from(layer.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0 && window.getComputedStyle(el).visibility !== 'hidden' && !foldedAway(el));
}

export function keepFocusInLayer(e: FocusEvent): void {
    const target = e.target as HTMLElement | null;
    const layer = focusTrapLayer();
    if (!layer || !target || typeof target.closest !== 'function' || layer.contains(target) || target.closest(FOCUS_OUTSIDE_LAYER)) return;
    const items = focusableIn(layer);
    const next = items.length ? items[tabBackwards ? items.length - 1 : 0] : null;
    if (next && focusElementWithoutScroll(next)) return;
    if (document.activeElement === target) blurActiveElement();
}

function neighbourOf(from: HTMLElement, items: HTMLElement[], backwards: boolean): HTMLElement | null {
    const ahead = backwards ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
    const side = items.filter((el) => el !== from && (from.compareDocumentPosition(el) & ahead) !== 0);
    return (backwards ? side[side.length - 1] : side[0]) || null;
}

function finishTabMove(e: KeyboardEvent, layer: HTMLElement, from: HTMLElement): void {
    if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || focusTrapLayer() !== layer) return;
    let now = document.activeElement as HTMLElement | null;
    if (now === from && from.firstChild) {
        const next = neighbourOf(from, focusableIn(layer), e.shiftKey);
        if (next && focusElementWithoutScroll(next)) now = next;
    }
    if (now && now !== from && layer.contains(now)) revealUpTo(now, layer.parentElement);
}

function noteTabDirection(e: KeyboardEvent): void {
    if (e.key !== 'Tab' || e.defaultPrevented || scannerEndsBurst(e)) return;
    tabBackwards = e.shiftKey;
    const layer = focusTrapLayer();
    const active = document.activeElement as HTMLElement | null;
    if (!layer || active?.closest(FOCUS_OUTSIDE_LAYER)) return;
    const items = focusableIn(layer);
    if (active && layer.contains(active) && neighbourOf(active, items, tabBackwards)) {
        requestAnimationFrame(() => finishTabMove(e, layer, active));
        return;
    }
    e.preventDefault();
    const next = items[tabBackwards ? items.length - 1 : 0];
    if (next && focusElementWithoutScroll(next)) revealUpTo(next, layer.parentElement);
}

export function listenModalFocusTrap(scope: LifecycleScope): void {
    tabBackwards = false;
    scope.listen(document, 'keydown', noteTabDirection, { capture: true });
    scope.listen(document, 'focusin', keepFocusInLayer, { capture: true });
}
