import { securityState, uiState } from '../../core/state';
import type { LifecycleScope } from '../../platform/lifecycle-scope';
import { elementTarget, nodeTarget } from '../../ui/dom-target';

export const SECOND_TAP_MS = 350;
export const SECOND_TAP_SLOP_PX = 40;

interface Press { on: Element; x: number; y: number; doneAt: number }

let press: Press | null = null;
let strayOn: Element | null = null;
let layersSeen = '';
let layersChangedAt = -Infinity;

function pressedPart(target: EventTarget | null): Element | null {
    const el = elementTarget(target);
    if (!el || typeof el.closest !== 'function') return null;
    return el.closest('button, a, input, select, textarea, summary, label') || el.closest('.modal') || el;
}

function stillUnderFinger(last: Press): boolean {
    const hit = document.elementFromPoint(last.x, last.y);
    return !!hit && last.on.contains(hit);
}

function followsPress(last: Press, e: PointerEvent): boolean {
    if (Math.hypot(e.clientX - last.x, e.clientY - last.y) > SECOND_TAP_SLOP_PX) return false;
    if (e.timeStamp - Math.max(last.doneAt, layersChangedAt) > SECOND_TAP_MS) return false;
    return !last.on.contains(nodeTarget(e.target)) && !stillUnderFinger(last);
}

function notePress(e: PointerEvent): void {
    if (!e.isPrimary || e.button !== 0) return;
    const on = pressedPart(e.target);
    if (press && on && followsPress(press, e)) {
        strayOn = on;
        return;
    }
    strayOn = null;
    press = on ? { on, x: e.clientX, y: e.clientY, doneAt: e.timeStamp } : null;
}

function forgetPress(): void {
    press = null;
    strayOn = null;
}

function isStray(target: EventTarget | null): boolean {
    const node = nodeTarget(target);
    return !!strayOn && !!node && (strayOn.contains(node) || node.contains(strayOn));
}

function holdStrayFocus(e: Event): void {
    if (isStray(e.target)) e.preventDefault();
}

function holdStrayClick(e: Event): void {
    if (isStray(e.target)) {
        strayOn = null;
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
    }
    const last = press;
    if (!last) return;
    last.doneAt = Infinity;
    setTimeout(() => { last.doneAt = performance.now(); }, 0);
}

function layersNow(): string {
    return [uiState.modalStack.join(), uiState.drawerOpen, uiState.notifyDrawerOpen, uiState.moreMenuOpen, securityState.appIsLocked].join('|');
}

function noteLayers(): void {
    const layers = layersNow();
    if (layers === layersSeen) return;
    layersSeen = layers;
    layersChangedAt = performance.now();
}

export function listenSecondTap(scope: LifecycleScope): void {
    forgetPress();
    layersSeen = layersNow();
    layersChangedAt = -Infinity;
    scope.listen(window, 'pointerdown', notePress, { capture: true, passive: true });
    scope.listen(window, 'pointercancel', forgetPress, { capture: true, passive: true });
    scope.listen(window, 'keydown', forgetPress, { capture: true, passive: true });
    scope.listen(window, 'mousedown', holdStrayFocus, { capture: true });
    scope.listen(window, 'click', holdStrayClick, { capture: true });
    scope.onDispose(uiState.subscribe(noteLayers));
    scope.onDispose(securityState.subscribe(noteLayers));
}
