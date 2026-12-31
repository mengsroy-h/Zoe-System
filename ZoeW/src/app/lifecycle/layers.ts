import { BACKDROP_KEEP_MODALS, modalMeta, openModalIds } from '../../core/modals';
import { uiState } from '../../core/state';
import { dismissModal } from '../../ui/modal-stack';
import { MORE_MENU_FOLLOW_MAX_MS, closeGlobalMoreMenu, moreMenuAnchor, moreMenuOpenedAt, moreMenuOpenedViewport, moreMenuOpenedWidth, moreMenuViewportKey } from '../../features/more-menu';
import { closeSideDrawer, isSideDrawerOpen } from '../../ui/drawer-state';
import { modalElement } from '../components/modals/Modal';
import { elementOf } from '../refs';
import { elementTarget, nodeTarget } from '../../ui/dom-target';

export function topmostModal(): string | null {
    let top: string | null = null;
    let topZ = -Infinity;
    openModalIds().forEach((id) => {
        const el = modalElement(id);
        if (!el) return;
        const parsed = parseInt(window.getComputedStyle(el).zIndex, 10);
        const z = isNaN(parsed) ? 0 : parsed;
        if (z >= topZ) { topZ = z; top = id; }
    });
    return top;
}

export function closeTopmostLayer(options: { includeMoreMenu: boolean }): boolean {
    if (options.includeMoreMenu && uiState.moreMenuOpen) {
        closeGlobalMoreMenu();
        return true;
    }
    if (isSideDrawerOpen()) {
        closeSideDrawer();
        return true;
    }
    const top = topmostModal();
    if (top) {
        dismissModal(top);
        return true;
    }
    return false;
}

export function modalBackdropTarget(target: EventTarget | null): string | null {
    for (const id of openModalIds()) {
        if (modalElement(id) !== target) continue;
        return modalMeta(id) && !BACKDROP_KEEP_MODALS.includes(id) ? id : null;
    }
    return null;
}

export function dismissGlobalMoreMenuOutside(e: Event) {
    const target = elementTarget(e.target);
    if (target && target.closest) {
        const menu = elementOf('globalMoreMenu');
        if (menu && menu.contains(target)) return;
        if (e.type === 'click' && target.closest('.more-btn, .header-more-btn')) return;
    }
    closeGlobalMoreMenu();
}

export const MORE_MENU_WHEEL_GAP_MS = 150;

let moreMenuInputAt = -Infinity;
let moreMenuWheelAt = -Infinity;

export function noteMoreMenuInput(event?: Event): void {
    const target = event ? nodeTarget(event.target) : null;
    const menu = elementOf('globalMoreMenu');
    const anchor = nodeTarget(moreMenuAnchor());
    if (target && target.nodeType === 1 && ((menu && menu.contains(target)) || (anchor && anchor.contains(target)))) return;
    const now = performance.now();
    if (event && event.type === 'wheel') {
        const continued = now - moreMenuWheelAt <= MORE_MENU_WHEEL_GAP_MS;
        moreMenuWheelAt = now;
        if (continued) return;
    }
    moreMenuInputAt = now;
}

export function moreMenuScrollDismisses(scrolled: EventTarget | null): boolean {
    const node = nodeTarget(scrolled);
    const menu = elementOf('globalMoreMenu');
    if (node && menu && node.nodeType === 1 && menu.contains(node)) return false;
    const anchor = nodeTarget(moreMenuAnchor());
    if (!anchor || !anchor.isConnected || !node || typeof node.contains !== 'function') return true;
    if (node.contains(anchor)) {
        if (!moreMenuFollowsLayout()) return true;
        return node.nodeType !== 9 && moreMenuViewportKey() === moreMenuOpenedViewport();
    }
    return moreMenuInputAt > moreMenuOpenedAt();
}

function moreMenuFollowsLayout(): boolean {
    const openedAt = moreMenuOpenedAt();
    return moreMenuInputAt <= openedAt && performance.now() - openedAt <= MORE_MENU_FOLLOW_MAX_MS;
}

export function moreMenuResizeDismisses(): boolean {
    if (window.innerWidth !== moreMenuOpenedWidth()) return true;
    return !moreMenuFollowsLayout();
}

export function dismissGlobalMoreMenuOnResize(): void {
    if (uiState.moreMenuOpen && moreMenuResizeDismisses()) closeGlobalMoreMenu();
}
