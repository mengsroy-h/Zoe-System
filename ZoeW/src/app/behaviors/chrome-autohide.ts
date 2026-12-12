import { uiState } from '../../core/state';
import { hideAppChrome, showAppChrome } from '../../ui/chrome-autohide';
import { isNativeAndroid } from '../../platform/native';
import { commitNow } from '../flush';
import { activeElementIsTextField, elementOf } from '../refs';

export function appChromeElements() {
    return {
        navbar: elementOf('navbar'),
        tabbar: elementOf('pageTabBar')
    };
}

export function measureAppChromeSize() {
    const { navbar, tabbar } = appChromeElements();
    if (navbar) {
        const topHeight = navbar.offsetHeight;
        if (topHeight > 0) uiState.chromeTopVar = topHeight + 'px';
    }
    if (tabbar) {
        const pageHeight = document.body.getBoundingClientRect().height;
        const pageExtension = Math.max(0, Math.round(pageHeight - window.innerHeight));
        const bottomHeight = Math.round(tabbar.offsetHeight + pageExtension);
        uiState.tabbarHeightVar = Math.round(tabbar.offsetHeight) + 'px';
        uiState.pageExtensionVar = pageExtension + 'px';
        if (bottomHeight > 0) uiState.chromeBottomVar = bottomHeight + 'px';
    }
    commitNow();
}

export function scrollerOf(target) {
    let node = (target && target.nodeType === 1) ? target : null;
    while (node) {
        if (node.scrollHeight - node.clientHeight > 1) {
            const overflowY = window.getComputedStyle(node).overflowY;
            if (overflowY === 'auto' || overflowY === 'scroll') return node;
        }
        node = node.parentElement;
    }
    return null;
}

export function scrollTopInRange(el) {
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    return Math.min(Math.max(el.scrollTop, 0), max);
}

export const CHROME_SCROLL_INTENT_MS = 1200;

export const CHROME_FLIP_SETTLE_MS = 250;

export const KEYBOARD_MIN_INSET_PX = 120;

export const KEYBOARD_INTENT_MS = 1500;

const keyboardViewport = { width: 0, height: 0, low: 0, intentAt: -Infinity };

function opensKeyboard(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null;
    if (!el || el.nodeType !== 1) return false;
    if (el.isContentEditable) return true;
    if (el.tagName === 'TEXTAREA') return true;
    if (el.tagName !== 'INPUT') return false;
    return !/^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/i.test((el as HTMLInputElement).type || '');
}

export function noteKeyboardIntent(event: Event) {
    if (opensKeyboard(event.target)) keyboardViewport.intentAt = performance.now();
}

function setKeyboardBase(width: number, height: number) {
    keyboardViewport.width = width;
    keyboardViewport.height = height;
    keyboardViewport.low = height;
}

export function noteKeyboardViewport() {
    if (!isNativeAndroid()) {
        if (uiState.keyboardOpen) uiState.keyboardOpen = false;
        return;
    }
    const width = window.innerWidth;
    const height = window.innerHeight;
    if (width !== keyboardViewport.width) {
        setKeyboardBase(width, height);
        if (uiState.keyboardOpen) uiState.keyboardOpen = false;
        return;
    }
    if (uiState.keyboardOpen) {
        keyboardViewport.low = Math.min(keyboardViewport.low, height);
        if (keyboardViewport.height - height < KEYBOARD_MIN_INSET_PX || height - keyboardViewport.low >= KEYBOARD_MIN_INSET_PX) {
            setKeyboardBase(width, height);
            uiState.keyboardOpen = false;
        }
        return;
    }
    const intent = activeElementIsTextField() && performance.now() - keyboardViewport.intentAt <= KEYBOARD_INTENT_MS;
    if (intent && keyboardViewport.height - height >= KEYBOARD_MIN_INSET_PX) {
        keyboardViewport.low = height;
        uiState.keyboardOpen = true;
        return;
    }
    setKeyboardBase(width, height);
}

export const FINGER_DIRECTION_SLOP_PX = 6;

export function chromeFollowsFinger() {
    return document.documentElement.classList.contains('ios-standalone');
}

export function setupChromeAutoHide() {
    const pages = elementOf('appPages');
    const { navbar, tabbar } = appChromeElements();
    if (!pages || !navbar || !tabbar) return;

    const TOP_ZONE = 56;
    const HIDE_AFTER = 36;
    const SHOW_AFTER = 48;
    const BOTTOM_ZONE = 24;
    const MAX_STEP = 120;

    const lastTops = new WeakMap();
    const pendingScrollers = new Set<Element>();
    let travel = 0;
    let scrollFrame = null;
    let touching = false;
    let inputAt = -Infinity;
    let flipAt = -Infinity;
    let flipsSinceInput = 0;
    let hiddenSeen = uiState.chromeHidden;
    let fingerDir = 0;
    let fingerStart = NaN;
    let fingerExtreme = NaN;
    let fingerTarget = null;
    let fingerX = NaN;
    let fingerY0 = NaN;
    let fingerAxis = '';
    let touchInput = false;

    const noteInput = (byTouch = touchInput) => {
        inputAt = performance.now();
        flipsSinceInput = 0;
        touchInput = byTouch;
    };
    const fingerY = (event) => {
        const point = event.touches && event.touches[0];
        const y = point ? Number(point.clientY) : NaN;
        return Number.isFinite(y) ? y : NaN;
    };
    const fingerXOf = (event) => {
        const point = event.touches && event.touches[0];
        const x = point ? Number(point.clientX) : NaN;
        return Number.isFinite(x) ? x : NaN;
    };
    const noteTouch = (event) => {
        touching = !!(event.touches && event.touches.length);
        if (event.type === 'touchstart') {
            fingerDir = 0;
            fingerStart = fingerY(event);
            fingerExtreme = fingerStart;
            fingerY0 = fingerStart;
            fingerX = fingerXOf(event);
            fingerAxis = event.touches && event.touches.length > 1 ? 'pinch' : '';
            fingerTarget = event.target;
        }
        noteInput(true);
    };
    const noteTouchMove = (event) => {
        noteInput(true);
        if (event.touches && event.touches.length > 1) fingerAxis = 'pinch';
        const y = fingerY(event);
        if (!Number.isFinite(y)) return;
        if (!Number.isFinite(fingerStart)) { fingerStart = y; fingerExtreme = y; fingerY0 = y; return; }
        if (!fingerAxis) {
            const x = fingerXOf(event);
            const dx = Number.isFinite(x) && Number.isFinite(fingerX) ? Math.abs(x - fingerX) : 0;
            const dy = Math.abs(y - fingerY0);
            if (Math.max(dx, dy) >= FINGER_DIRECTION_SLOP_PX) fingerAxis = dx > dy ? 'x' : 'y';
        }
        if (fingerDir > 0) {
            fingerExtreme = Math.min(fingerExtreme, y);
            if (y - fingerExtreme >= FINGER_DIRECTION_SLOP_PX) { fingerDir = -1; fingerStart = fingerExtreme; fingerExtreme = y; }
        } else if (fingerDir < 0) {
            fingerExtreme = Math.max(fingerExtreme, y);
            if (fingerExtreme - y >= FINGER_DIRECTION_SLOP_PX) { fingerDir = 1; fingerStart = fingerExtreme; fingerExtreme = y; }
        } else if (y - fingerStart <= -FINGER_DIRECTION_SLOP_PX) { fingerDir = 1; fingerExtreme = y; }
        else if (y - fingerStart >= FINGER_DIRECTION_SLOP_PX) { fingerDir = -1; fingerExtreme = y; }
        if (chromeFollowsFinger()) followFinger(y);
        else if (fingerDir < 0 && y - fingerStart >= SHOW_AFTER) showAtScrollerTop();
    };
    const followFinger = (y) => {
        if (fingerAxis !== 'y' || window.innerWidth >= 992) return;
        if (performance.now() - flipAt < CHROME_FLIP_SETTLE_MS) return;
        const target = fingerTarget && fingerTarget.nodeType === 1 ? fingerTarget : null;
        if (!target || target.closest('.modal, .side-drawer') || navbar.contains(target) || tabbar.contains(target)) return;
        if (fingerDir > 0 && fingerStart - y >= HIDE_AFTER && !uiState.chromeHidden) hideAppChrome();
        else if (fingerDir < 0 && y - fingerStart >= SHOW_AFTER && uiState.chromeHidden) showAppChrome();
    };
    const showAtScrollerTop = () => {
        if (!uiState.chromeHidden || window.innerWidth >= 992) return;
        if (performance.now() - flipAt < CHROME_FLIP_SETTLE_MS) return;
        const target = fingerTarget && fingerTarget.nodeType === 1 ? fingerTarget : null;
        if (!target || target.closest('.modal, .side-drawer')) return;
        const scroller = scrollerOf(target);
        if (scroller && scrollTopInRange(scroller) > 1) return;
        showAppChrome();
    };
    const noteWheel = (event) => {
        noteInput(false);
        fingerDir = event.deltaY > 0 ? 1 : (event.deltaY < 0 ? -1 : 0);
    };
    const noteOtherInput = () => {
        noteInput(false);
        fingerDir = 0;
    };
    const notePointerMove = (event) => { if (event.buttons && event.pointerType !== 'touch') noteOtherInput(); };
    const userIsScrolling = (now) => (touching || now - inputAt <= CHROME_SCROLL_INTENT_MS)
        && flipsSinceInput === 0 && now - flipAt >= CHROME_FLIP_SETTLE_MS;
    const againstFinger = (delta, now) => fingerDir !== 0 && (touching || now - inputAt <= CHROME_SCROLL_INTENT_MS)
        && (delta > 0 ? 1 : -1) !== fingerDir;
    uiState.subscribe(() => {
        if (uiState.chromeHidden === hiddenSeen) return;
        hiddenSeen = uiState.chromeHidden;
        flipAt = performance.now();
        flipsSinceInput++;
    });

    const processScroller = (el, now) => {
        if (!el || typeof el.scrollTop !== 'number') return;
        if (el.closest('.modal, .side-drawer')) return;
        const top = scrollTopInRange(el);
        const seen = lastTops.get(el);
        lastTops.set(el, top);
        if (seen === undefined) return;
        const delta = top - seen;
        if (!delta) return;
        if (touchInput && chromeFollowsFinger() && (touching || now - inputAt <= CHROME_SCROLL_INTENT_MS)) { travel = 0; return; }
        if (againstFinger(delta, now)) return;
        if (top <= TOP_ZONE) { travel = 0; showAppChrome(); return; }
        if (!userIsScrolling(now)) { travel = 0; return; }
        const step = Math.max(-MAX_STEP, Math.min(MAX_STEP, delta));
        if (step > 0) {
            const roomBelow = el.scrollHeight - top - el.clientHeight;
            if (roomBelow <= BOTTOM_ZONE) { travel = 0; return; }
        }
        if ((step > 0) !== (travel > 0)) travel = 0;
        travel += step;
        if (travel > HIDE_AFTER) { travel = 0; hideAppChrome(); }
        else if (travel < -SHOW_AFTER) { travel = 0; showAppChrome(); }
    };

    const processScroll = () => {
        scrollFrame = null;
        const scrolled = [...pendingScrollers];
        pendingScrollers.clear();
        if (window.innerWidth >= 992) { showAppChrome(); return; }
        const now = performance.now();
        for (const el of scrolled) processScroller(el, now);
    };

    const onScroll = (event) => {
        pendingScrollers.add((event.target && event.target.nodeType === 1) ? event.target : pages);
        if (scrollFrame !== null) return;
        scrollFrame = requestAnimationFrame(processScroll);
    };

    const listenOptions = { capture: true, passive: true };
    document.addEventListener('scroll', onScroll, listenOptions);
    document.addEventListener('touchstart', noteTouch, listenOptions);
    document.addEventListener('touchmove', noteTouchMove, listenOptions);
    document.addEventListener('touchend', noteTouch, listenOptions);
    document.addEventListener('touchcancel', noteTouch, listenOptions);
    document.addEventListener('wheel', noteWheel, listenOptions);
    document.addEventListener('keydown', noteOtherInput, listenOptions);
    document.addEventListener('pointerdown', (event) => { if (event.pointerType === 'touch') noteInput(true); else noteOtherInput(); }, listenOptions);
    document.addEventListener('pointermove', notePointerMove, listenOptions);
    document.addEventListener('focusin', noteKeyboardIntent, listenOptions);
    document.addEventListener('pointerdown', noteKeyboardIntent, listenOptions);
    window.addEventListener('resize', () => {
        noteKeyboardViewport();
        measureAppChromeSize();
        if (window.innerWidth >= 992) showAppChrome();
    });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', measureAppChromeSize);
    if (window.ResizeObserver) {
        const chromeSizeObserver = new ResizeObserver(measureAppChromeSize);
        chromeSizeObserver.observe(navbar);
        chromeSizeObserver.observe(tabbar);
    }
    noteKeyboardViewport();
    measureAppChromeSize();
    setTimeout(measureAppChromeSize, 300);
}
