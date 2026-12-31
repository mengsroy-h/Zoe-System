import { uiState } from '../../core/state';
import { hideAppChrome, showAppChrome } from '../../ui/chrome-autohide';
import { isNativeAndroid } from '../../platform/native';
import { commitNow } from '../flush';
import { activeElementIsTextField, elementOf, takeScriptScrollTop } from '../refs';

type NodeLike = EventTarget & { nodeType?: number };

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

export function scrollerOf(target: NodeLike | null) {
    let node: HTMLElement | null = (target && target.nodeType === 1) ? target as HTMLElement : null;
    while (node) {
        if (node.scrollHeight - node.clientHeight > 1) {
            const overflowY = window.getComputedStyle(node).overflowY;
            if (overflowY === 'auto' || overflowY === 'scroll') return node;
        }
        node = node.parentElement;
    }
    return null;
}

export function scrollTopInRange(el: Element) {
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

export const CHROME_TRACK_SETTLE_MS = 140;

export const CHROME_TRACK_MIN_PX = 10;

export const CHROME_TOUCH_STALE_MS = 1000;

export const CHROME_FINGER_FRESH_MS = 120;

export const CHROME_TRACK_REVERSE_PX = 24;

export const CHROME_TRACK_CHAIN_MS = 300;

export function chromeTracksScroll() {
    return !!window.navigator && window.navigator.standalone === true;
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

    const lastTops = new WeakMap<Element, number>();
    const lastHeights = new WeakMap<Element, number>();
    const pendingScrollers = new Set<Element>();
    let travel = 0;
    let scrollFrame: number | null = null;
    let touching = false;
    let inputAt = -Infinity;
    let flipAt = -Infinity;
    let flipsSinceInput = 0;
    let hiddenSeen = uiState.chromeHidden;
    let fingerDir = 0;
    let fingerStart = NaN;
    let fingerExtreme = NaN;
    let fingerTarget: NodeLike | null = null;
    let trackShift = -1;
    let trackTimer: ReturnType<typeof setTimeout> | null = null;
    let trackEnding = false;
    let trackDir = 0;
    let trackFrom = 0;
    let motionDir = 0;
    let reverseTravel = 0;
    let touchAt = -Infinity;
    let trackChainAt = -Infinity;

    const noteInput = () => {
        inputAt = performance.now();
        flipsSinceInput = 0;
    };
    const fingerY = (event: TouchEvent) => {
        const point = event.touches && event.touches[0];
        const y = point ? Number(point.clientY) : NaN;
        return Number.isFinite(y) ? y : NaN;
    };
    const fingerDown = (now: number) => touching && now - touchAt < CHROME_TOUCH_STALE_MS;
    const noteTouch = (event: TouchEvent) => {
        touching = !!(event.touches && event.touches.length);
        touchAt = performance.now();
        if (event.type !== 'touchstart' && !touching && trackShift >= 0) scheduleTrackSettle();
        if (event.type === 'touchstart') {
            motionDir = 0;
            reverseTravel = 0;
            fingerDir = 0;
            fingerStart = fingerY(event);
            fingerExtreme = fingerStart;
            fingerTarget = event.target;
        }
        noteInput();
    };
    const noteTouchMove = (event: TouchEvent) => {
        noteInput();
        touchAt = inputAt;
        const y = fingerY(event);
        if (!Number.isFinite(y)) return;
        if (!Number.isFinite(fingerStart)) { fingerStart = y; fingerExtreme = y; return; }
        if (fingerDir > 0) {
            fingerExtreme = Math.min(fingerExtreme, y);
            if (y - fingerExtreme >= FINGER_DIRECTION_SLOP_PX) { fingerDir = -1; fingerStart = fingerExtreme; fingerExtreme = y; }
        } else if (fingerDir < 0) {
            fingerExtreme = Math.max(fingerExtreme, y);
            if (fingerExtreme - y >= FINGER_DIRECTION_SLOP_PX) { fingerDir = 1; fingerStart = fingerExtreme; fingerExtreme = y; }
        } else if (y - fingerStart <= -FINGER_DIRECTION_SLOP_PX) { fingerDir = 1; fingerExtreme = y; }
        else if (y - fingerStart >= FINGER_DIRECTION_SLOP_PX) { fingerDir = -1; fingerExtreme = y; }
        if (fingerDir < 0 && y - fingerStart >= SHOW_AFTER) showAtScrollerTop();
    };
    const showAtScrollerTop = (from = fingerTarget) => {
        if (!uiState.chromeHidden || window.innerWidth >= 992) return;
        if (performance.now() - flipAt < CHROME_FLIP_SETTLE_MS) return;
        const target = from && from.nodeType === 1 ? from as HTMLElement : null;
        if (!target || target.closest('.modal, .side-drawer')) return;
        for (let node: HTMLElement | null = target; node && node !== document.body; node = node.parentElement) {
            if (node.scrollTop > 1) return;
        }
        showAppChrome();
    };
    const noteWheel = (event: WheelEvent) => {
        noteInput();
        fingerDir = event.deltaY > 0 ? 1 : (event.deltaY < 0 ? -1 : 0);
        if (fingerDir < 0) showAtScrollerTop(event.target);
    };
    const noteOtherInput = () => {
        noteInput();
        fingerDir = 0;
    };
    const notePointerMove = (event: PointerEvent) => { if (event.buttons && event.pointerType !== 'touch') noteOtherInput(); };
    const userIsScrolling = (now: number) => (fingerDown(now) || now - inputAt <= CHROME_SCROLL_INTENT_MS)
        && flipsSinceInput === 0 && now - flipAt >= CHROME_FLIP_SETTLE_MS;
    const fingerSteers = (now: number) => fingerDown(now) && (!chromeTracksScroll() || now - touchAt <= CHROME_FINGER_FRESH_MS);
    const fingerMovedUp = (now: number) => fingerDir > 0 && (fingerDown(now) || now - inputAt <= CHROME_SCROLL_INTENT_MS);
    const clearTrackTimer = () => {
        if (trackTimer !== null) clearTimeout(trackTimer);
        trackTimer = null;
    };
    const endTrack = (hide: boolean) => {
        clearTrackTimer();
        const wasTracking = trackShift >= 0;
        trackShift = -1;
        trackEnding = true;
        try {
            if (hide) hideAppChrome(); else showAppChrome();
            if (wasTracking) uiState.chromeTrackShift = -1;
            commitNow();
        } finally { trackEnding = false; }
    };
    const scheduleTrackSettle = () => {
        clearTrackTimer();
        trackTimer = setTimeout(() => {
            trackTimer = null;
            if (trackShift < 0) return;
            if (fingerDown(performance.now())) { scheduleTrackSettle(); return; }
            const height = tabbar.offsetHeight || 0;
            const moved = Math.abs(trackShift - trackFrom);
            if (moved < CHROME_TRACK_MIN_PX) endTrack(trackFrom * 2 > height);
            else if (trackDir) endTrack(trackDir > 0);
            else endTrack(trackShift * 2 > height);
        }, CHROME_TRACK_SETTLE_MS);
    };
    const trackScroller = (_el: Element, top: number, delta: number, now: number) => {
        const userScroll = fingerDown(now) || now - inputAt <= CHROME_SCROLL_INTENT_MS || now - trackChainAt <= CHROME_TRACK_CHAIN_MS;
        if (userScroll) trackChainAt = now;
        if (top <= TOP_ZONE) { if (delta < 0 && (trackShift >= 0 || uiState.chromeHidden)) endTrack(false); return; }
        if (!userScroll) return;
        const height = tabbar.offsetHeight || 0;
        if (height <= 0) return;
        const base = trackShift >= 0 ? trackShift : (uiState.chromeHidden ? height : 0);
        const step = Math.max(-MAX_STEP, Math.min(MAX_STEP, delta));
        const dir = step > 0 ? 1 : -1;
        if (motionDir && dir !== motionDir) {
            reverseTravel += Math.abs(step);
            if (reverseTravel < CHROME_TRACK_REVERSE_PX) return;
        }
        motionDir = dir;
        reverseTravel = 0;
        const next = Math.max(0, Math.min(height, base + step));
        if (next === base && trackShift < 0) return;
        if (trackShift < 0) trackFrom = base;
        trackDir = step > 0 ? 1 : -1;
        if (next >= height) { endTrack(true); return; }
        if (next <= 0) { endTrack(false); return; }
        if (step > 0 && (uiState.isModalOpen || window.innerWidth >= 992)) return;
        trackShift = next;
        uiState.chromeTrackShift = Math.round(next);
        commitNow();
        scheduleTrackSettle();
    };
    uiState.subscribe(() => {
        if (trackShift >= 0 && !trackEnding && uiState.chromeTrackShift >= 0 && uiState.chromeHidden !== hiddenSeen) {
            clearTrackTimer();
            trackShift = -1;
            uiState.chromeTrackShift = -1;
        }
        if (uiState.chromeHidden === hiddenSeen) return;
        hiddenSeen = uiState.chromeHidden;
        flipAt = performance.now();
        flipsSinceInput++;
    });

    const trackedDelta = (el: Element, top: number, seen: number | undefined, scripted: number | undefined, now: number) => {
        const height = el.scrollHeight;
        const seenHeight = lastHeights.get(el);
        lastHeights.set(el, height);
        if (seen === undefined) return 0;
        const max = Math.max(0, height - el.clientHeight);
        const delta = top - (scripted === undefined ? seen : Math.min(Math.max(scripted, 0), max));
        if (!delta) return 0;
        if (delta < 0 && seenHeight !== undefined && height < seenHeight && top >= max - 1) return 0;
        if (fingerSteers(now) && fingerDir !== 0 && (delta > 0 ? 1 : -1) !== fingerDir) return 0;
        return delta;
    };

    const processScroller = (el: Element, now: number) => {
        if (!el || typeof el.scrollTop !== 'number') return;
        if (el.closest('.modal, .side-drawer')) return;
        const top = scrollTopInRange(el);
        const seen = lastTops.get(el);
        lastTops.set(el, top);
        const scripted = takeScriptScrollTop(el);
        const delta = trackedDelta(el, top, seen, scripted, now);
        if (chromeTracksScroll()) { if (delta) trackScroller(el, top, delta, now); return; }
        const scriptedToTop = scripted !== undefined && seen !== undefined && top < seen && !fingerMovedUp(now);
        if (top <= TOP_ZONE && (delta < 0 || scriptedToTop)) { travel = 0; showAppChrome(); return; }
        if (!delta) return;
        if (top <= TOP_ZONE) { travel = 0; return; }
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
        if (window.innerWidth >= 992) { if (trackShift >= 0) endTrack(false); else showAppChrome(); return; }
        const now = performance.now();
        for (const el of scrolled) processScroller(el, now);
    };

    const onScroll = (event: Event) => {
        pendingScrollers.add((event.target && (event.target as Element).nodeType === 1) ? event.target as Element : pages);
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
    document.addEventListener('pointerdown', (event) => { if (event.pointerType === 'touch') noteInput(); else noteOtherInput(); }, listenOptions);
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
