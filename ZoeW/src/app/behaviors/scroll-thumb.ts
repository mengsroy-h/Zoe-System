import { scrollThumbState, uiState, type ScrollThumbView } from '../../core/state';
import { drawsOwnScrollThumb } from '../../platform/native';
import { isSideDrawerOpen } from '../../ui/page-nav';
import { renderNow } from '../flush';

export const SCROLL_THUMB_WIDTH_PX = 3;
export const SCROLL_THUMB_INSET_PX = 2;
export const SCROLL_THUMB_MIN_PX = 24;
export const SCROLL_THUMB_IDLE_MS = 900;
export const SCROLL_THUMB_MOVE_PX = 1;

type ThumbBand = { top: number; bottom: number };
type ThumbRect = ThumbBand & { right: number };

function pxOf(value: unknown) {
    const n = parseFloat(String(value || ''));
    return Number.isFinite(n) && n > 0 ? n : 0;
}

export function scrollThumbBand(rect: ThumbRect | null | undefined, viewportHeight: number, overlayOpen: boolean, chromeTop: number, chromeBottom: number, hiddenBottom = 0): ThumbBand | null {
    if (!rect || !(viewportHeight > 0)) return null;
    let top = Math.max(rect.top, 0);
    let bottom = Math.min(rect.bottom - Math.max(0, Number(hiddenBottom) || 0), viewportHeight);
    if (!overlayOpen) {
        top = Math.max(top, chromeTop);
        bottom = Math.min(bottom, viewportHeight - chromeBottom);
    }
    top += SCROLL_THUMB_INSET_PX;
    bottom -= SCROLL_THUMB_INSET_PX;
    return bottom - top >= SCROLL_THUMB_MIN_PX ? { top, bottom } : null;
}

const CLIPS_Y = new Set(['auto', 'scroll', 'hidden', 'clip']);

export function scrollerVisibleRect(el: Element, rect: ThumbRect): ThumbRect {
    let top = rect.top;
    let bottom = rect.bottom;
    for (let node = el.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
        if (!CLIPS_Y.has(window.getComputedStyle(node).overflowY)) continue;
        const box = node.getBoundingClientRect();
        const inner = box.top + (node.clientTop || 0);
        const end = inner + node.clientHeight;
        top = Math.max(top, inner);
        bottom = Math.min(bottom, end);
        for (const child of Array.from(node.children) as Element[]) {
            if (child.contains(el) || window.getComputedStyle(child).position !== 'sticky') continue;
            const r = child.getBoundingClientRect();
            if (r.height > 0 && r.top > top && r.top < bottom && r.bottom >= end - 1) bottom = r.top;
        }
    }
    return { top, bottom, right: rect.right };
}

export function scrollThumbGeometry(rect: ThumbRect | null | undefined, band: ThumbBand | null | undefined, scrollTop: number, scrollHeight: number, clientHeight: number, pixelRatio = 1) {
    const range = scrollHeight - clientHeight;
    if (!rect || !band || !(range > 1) || !(clientHeight > 0)) return null;
    const track = band.bottom - band.top;
    const h = Math.min(track, Math.max(SCROLL_THUMB_MIN_PX, Math.round(track * clientHeight / scrollHeight)));
    const ratio = Math.min(1, Math.max(0, scrollTop / range));
    const unit = pixelRatio > 0 && Number.isFinite(pixelRatio) ? pixelRatio : 1;
    return {
        x: Math.round(rect.right - SCROLL_THUMB_INSET_PX - SCROLL_THUMB_WIDTH_PX),
        y: Math.round((band.top + (track - h) * ratio) * unit) / unit,
        h
    };
}

export function scrollerMoved(rect: ThumbRect | null | undefined, now: ThumbRect | null | undefined) {
    if (!rect) return false;
    if (!now) return true;
    return Math.abs(now.top - rect.top) > SCROLL_THUMB_MOVE_PX || Math.abs(now.bottom - rect.bottom) > SCROLL_THUMB_MOVE_PX
        || Math.abs(now.right - rect.right) > SCROLL_THUMB_MOVE_PX;
}

function verticalScroller(el: Element | null): el is Element {
    if (!el || el.nodeType !== 1) return false;
    const overflowY = window.getComputedStyle(el).overflowY;
    return overflowY === 'auto' || overflowY === 'scroll';
}

export function setupScrollThumb() {
    if (!drawsOwnScrollThumb()) return false;
    const lastTop = new WeakMap<Element, number>();
    let pending: Element | null = null;
    let frame: number | null = null;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    let view: ScrollThumbView | null = null;
    let tracked: Element | null = null;
    let trackedRect: ThumbRect | null = null;
    let watchFrame: number | null = null;

    const publish = (next: ScrollThumbView) => {
        view = next;
        scrollThumbState.view = next;
        renderNow(scrollThumbState);
    };

    const hide = (cut?: boolean) => {
        if (idleTimer !== null) clearTimeout(idleTimer);
        idleTimer = null;
        if (watchFrame !== null) cancelAnimationFrame(watchFrame);
        watchFrame = null;
        tracked = null;
        trackedRect = null;
        if (view && view.shown) publish({ ...view, shown: false, cut: cut === true });
    };

    const watch = () => {
        watchFrame = null;
        if (!tracked || !view || !view.shown) return;
        const now = tracked.isConnected ? tracked.getBoundingClientRect() : null;
        if (scrollerMoved(trackedRect, now)) {
            hide(true);
            return;
        }
        watchFrame = requestAnimationFrame(watch);
    };

    const process = () => {
        frame = null;
        const el = pending;
        pending = null;
        if (!verticalScroller(el)) return;
        const top = el.scrollTop;
        if (lastTop.get(el) === top) return;
        lastTop.set(el, top);
        const rect = el.getBoundingClientRect();
        const inModal = el.closest('.modal') !== null;
        const inOverlay = inModal || el.closest('.side-drawer') !== null;
        const overlayOpen = !!uiState.isModalOpen || isSideDrawerOpen() || inOverlay;
        const chromeBottom = uiState.chromeHidden || uiState.keyboardOpen ? 0 : pxOf(uiState.tabbarHeightVar);
        const barSpace = el.closest('.page-main') ? pxOf(window.getComputedStyle(el).paddingBottom) : 0;
        const shown = inOverlay ? scrollerVisibleRect(el, rect) : rect;
        const band = scrollThumbBand(shown, window.innerHeight, overlayOpen, pxOf(uiState.chromeTopVar), chromeBottom, barSpace);
        const geo = scrollThumbGeometry(rect, band, top, el.scrollHeight, el.clientHeight, inModal ? window.devicePixelRatio : 1);
        if (!geo) return;
        publish({ ...geo, shown: true, cut: false });
        tracked = el;
        trackedRect = { top: rect.top, bottom: rect.bottom, right: rect.right };
        if (watchFrame === null) watchFrame = requestAnimationFrame(watch);
        if (idleTimer !== null) clearTimeout(idleTimer);
        idleTimer = setTimeout(() => hide(false), SCROLL_THUMB_IDLE_MS);
    };

    document.addEventListener('scroll', (event) => {
        const target = event.target && (event.target as Node).nodeType === 1 ? event.target as Element : null;
        if (!target) return;
        pending = target;
        if (frame !== null) return;
        frame = requestAnimationFrame(process);
    }, { capture: true, passive: true });
    return true;
}
