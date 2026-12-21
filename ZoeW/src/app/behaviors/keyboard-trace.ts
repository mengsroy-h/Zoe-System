import { createStore, registerStore } from '../../core/store';
import { uiState } from '../../core/state';
import { appLocalStore, safeStoreGet, safeStoreRemove, safeStoreSet } from '../../core/storage';
import { KEYBOARD_TRACE_KEY, KEYBOARD_TRACE_VARIANT_KEY } from '../../core/storage-keys';
import { viewState } from '../../core/view-state';
import { APP_VERSION } from '../../core/version';
import { isAndroidDevice, isNativeAndroid } from '../../platform/native';
import { showToast } from '../../ui/toast';
import { elementOf } from '../refs';
import type { LifecycleScope } from '../lifecycle/scope';
import { setKeyboardTraceVariant } from './keyboard-trace-variant';
import { activePanelSections, usesIOSPanelHandoff } from './panels';

export const KEYBOARD_TRACE_MAX_LINES = 900;
export const KEYBOARD_TRACE_BURST_MS = 1500;
export const KEYBOARD_TRACE_LIVE_GAP_MS = 200;
export const KEYBOARD_TRACE_VARIANTS = 4;
export const KEYBOARD_TRACE_VARIANT_NAMES = ['ដូចបច្ចុប្បន្ន', 'គ្មានការរអិល', 'រអិលលឿន ៩០ ms', 'មិនទាញទំព័រត្រឡប់'];

const TRACE_BODY_CLASSES = ['keyboard-open', 'android-keyboard', 'chrome-hidden', 'modal-keyboard', 'ios-keyboard', 'ios-keyboard-list-fixed'];
const BURST_EVENTS = new Set(['focusin', 'focusout', 'touchend', 'vv-resize', 'vv-scroll', 'resize', 'keydown']);

export interface KeyboardTraceView {
    on: boolean;
    live: string;
    lines: number;
    text: string;
    variant: number;
}

export const keyboardTraceState = createStore<KeyboardTraceView>('keyboardTraceState', { on: false, live: '', lines: 0, text: '', variant: 0 });
registerStore(keyboardTraceState);

interface TraceSample {
    ih: number;
    vvh: number;
    vvt: number;
    sy: number;
    ap: number;
    ae: string;
    fr: string;
    kb: string;
    cls: string;
    md: string;
    dh: number;
    mt: number;
}

let traceLines: string[] = [];
let traceStart = 0;
let traceOn = false;
let burstUntil = 0;
let burstFrame = 0;
let lastSampleKey = '';
let lastLiveAt = -Infinity;
let traceVariant = 0;

function applyTraceVariant(): void {
    keyboardTraceState.variant = traceOn ? traceVariant : 0;
    setKeyboardTraceVariant(traceOn ? traceVariant : 0);
}

function loadTraceVariant(): void {
    const n = parseInt(String(safeStoreGet(appLocalStore, KEYBOARD_TRACE_VARIANT_KEY) || '0'), 10);
    traceVariant = Number.isFinite(n) && n >= 0 && n < KEYBOARD_TRACE_VARIANTS ? n : 0;
}

export function cycleKeyboardTraceVariant(): void {
    if (!traceOn) return;
    traceVariant = (traceVariant + 1) % KEYBOARD_TRACE_VARIANTS;
    safeStoreSet(appLocalStore, KEYBOARD_TRACE_VARIANT_KEY, String(traceVariant));
    applyTraceVariant();
    recordKeyboardTrace('variant-' + traceVariant, null);
    showToast('ℹ️ របៀប v' + traceVariant + ' ៖ ' + KEYBOARD_TRACE_VARIANT_NAMES[traceVariant]);
}

function round1(n: number): number {
    return Number.isFinite(n) ? Math.round(n * 10) / 10 : -1;
}

function shortIdOf(target: EventTarget | null): string {
    const el = target as Element | null;
    if (!el || typeof el.tagName !== 'string') return target === window ? 'window' : target === document ? 'document' : '-';
    if (el.id) return '#' + el.id;
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/)[0] : '';
    return el.tagName.toLowerCase() + (cls ? '.' + cls : '');
}

function bodyClassesNow(): string {
    const names = document.body && typeof document.body.className === 'string' ? document.body.className.split(/\s+/) : [];
    return TRACE_BODY_CLASSES.filter((name) => names.includes(name)).join(',');
}

function mainShiftNow(): number {
    const { main } = activePanelSections();
    if (!main) return 0;
    const m = /^matrix(3d)?\(([^)]*)\)$/.exec(String(getComputedStyle(main).transform || ''));
    if (!m) return 0;
    const parts = m[2].split(',').map((n) => parseFloat(n));
    return round1(m[1] ? parts[13] : parts[5]);
}

function sampleNow(): TraceSample {
    const vv = window.visualViewport;
    const pages = elementOf('appPages');
    const scroller = document.scrollingElement;
    const active = document.activeElement;
    const box = active && active !== document.body && typeof active.getBoundingClientRect === 'function' ? active.getBoundingClientRect() : null;
    return {
        ih: window.innerHeight,
        vvh: vv ? round1(vv.height) : -1,
        vvt: vv ? round1(vv.offsetTop) : -1,
        sy: scroller ? round1(scroller.scrollTop) : -1,
        ap: pages ? round1(pages.scrollTop) : -1,
        ae: shortIdOf(active),
        fr: box ? Math.round(box.top) + '..' + Math.round(box.bottom) : '',
        kb: (uiState.keyboardOpen ? 'open' : '-') + '/' + Math.round(uiState.keyboardCover || 0),
        cls: bodyClassesNow(),
        md: viewState.entryModeShown,
        dh: scroller ? round1(scroller.scrollHeight) : -1,
        mt: mainShiftNow()
    };
}

function sampleText(s: TraceSample): string {
    return 'ih=' + s.ih + ' vvh=' + s.vvh + ' vvt=' + s.vvt + ' sy=' + s.sy + ' ap=' + s.ap
        + ' ae=' + s.ae + (s.fr ? ' fr=' + s.fr : '') + ' kb=' + s.kb + ' md=' + s.md + ' dh=' + s.dh + (s.mt ? ' mt=' + s.mt : '') + (s.cls ? ' cls=' + s.cls : '');
}

function pushLine(line: string): void {
    traceLines.push(line);
    if (traceLines.length > KEYBOARD_TRACE_MAX_LINES) traceLines.splice(0, traceLines.length - KEYBOARD_TRACE_MAX_LINES);
    keyboardTraceState.lines = traceLines.length;
}

function updateLive(s: TraceSample, force: boolean): void {
    const now = performance.now();
    if (!force && now - lastLiveAt < KEYBOARD_TRACE_LIVE_GAP_MS) return;
    lastLiveAt = now;
    keyboardTraceState.live = 'ih ' + s.ih + ' · vv ' + s.vvh + '@' + s.vvt + ' · sy ' + s.sy + ' · ap ' + s.ap;
}

export function recordKeyboardTrace(ev: string, target: EventTarget | null): void {
    if (!traceOn) return;
    const s = sampleNow();
    const key = sampleText(s);
    const at = Math.round(performance.now() - traceStart);
    if (ev === 'frame') {
        if (key === lastSampleKey) return;
        pushLine(at + ' ~ ' + key);
    } else {
        pushLine(at + ' ' + ev + ' ' + shortIdOf(target) + ' | ' + key);
    }
    lastSampleKey = key;
    updateLive(s, ev !== 'frame');
    if (BURST_EVENTS.has(ev)) startBurst();
}

function startBurst(): void {
    burstUntil = performance.now() + KEYBOARD_TRACE_BURST_MS;
    if (burstFrame) return;
    const tick = () => {
        burstFrame = 0;
        if (!traceOn) return;
        recordKeyboardTrace('frame', null);
        if (performance.now() < burstUntil) burstFrame = requestAnimationFrame(tick);
    };
    burstFrame = requestAnimationFrame(tick);
}

function platformText(): string {
    if (isNativeAndroid()) return 'apk';
    if (usesIOSPanelHandoff()) return 'ios-standalone';
    const standalone = typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
    return (isAndroidDevice() ? 'android' : 'web') + (standalone ? '-pwa' : '-browser');
}

function headerLines(): string[] {
    const root = getComputedStyle(document.documentElement);
    const body = document.body ? getComputedStyle(document.body) : null;
    return [
        'ZoeW keyboard trace · ' + APP_VERSION + ' · ' + platformText() + ' · v' + traceVariant + ' ' + KEYBOARD_TRACE_VARIANT_NAMES[traceVariant],
        'ua=' + navigator.userAgent,
        'screen=' + screen.width + 'x' + screen.height + ' dpr=' + window.devicePixelRatio + ' iw=' + window.innerWidth + ' ih=' + window.innerHeight,
        'dark=' + (uiState.themeDark ? 1 : 0) + ' htmlBg=' + root.backgroundColor + ' bodyBg=' + (body ? body.backgroundColor : '-')
            + ' scheme=' + root.colorScheme
    ];
}

function recordKeyDown(e: KeyboardEvent): void {
    if (e.key === 'Enter' || e.key === 'Tab' || e.key === 'Unidentified') recordKeyboardTrace('keydown', e.target);
}

export function listenKeyboardTrace(scope: LifecycleScope): void {
    const opts = { capture: true, passive: true };
    for (const type of ['focusin', 'focusout', 'touchstart', 'touchend', 'touchcancel', 'mousedown', 'click', 'change', 'scroll']) {
        scope.listen(document, type, (e: Event) => recordKeyboardTrace(type, e.target), opts);
    }
    scope.listen(document, 'keydown', recordKeyDown, opts);
    scope.listen(window, 'resize', (e: Event) => recordKeyboardTrace('resize', e.target), opts);
    const vv = window.visualViewport;
    scope.listen(vv, 'resize', () => recordKeyboardTrace('vv-resize', vv), { passive: true });
    scope.listen(vv, 'scroll', () => recordKeyboardTrace('vv-scroll', vv), { passive: true });
    if (safeStoreGet(appLocalStore, KEYBOARD_TRACE_KEY) === '1') startTrace();
}

function startTrace(): void {
    if (traceOn) return;
    traceOn = true;
    loadTraceVariant();
    applyTraceVariant();
    traceStart = performance.now();
    traceLines = headerLines();
    lastSampleKey = '';
    keyboardTraceState.on = true;
    keyboardTraceState.text = '';
    recordKeyboardTrace('start', null);
}

function stopTrace(): void {
    traceOn = false;
    applyTraceVariant();
    if (burstFrame) cancelAnimationFrame(burstFrame);
    burstFrame = 0;
    burstUntil = 0;
    traceLines = [];
    keyboardTraceState.on = false;
    keyboardTraceState.live = '';
    keyboardTraceState.lines = 0;
    keyboardTraceState.text = '';
}

export function toggleKeyboardTrace(): void {
    if (traceOn) {
        safeStoreRemove(appLocalStore, KEYBOARD_TRACE_KEY);
        safeStoreRemove(appLocalStore, KEYBOARD_TRACE_VARIANT_KEY);
        stopTrace();
        showToast('ℹ️ បិទការវាស់ keyboard ហើយ');
        return;
    }
    safeStoreSet(appLocalStore, KEYBOARD_TRACE_KEY, '1');
    startTrace();
    showToast('ℹ️ កំពុងវាស់ keyboard ៖ សាកបើក keyboard ដូចពេលមានបញ្ហា រួចចុច 📋 ចម្លង');
}

export function keyboardTraceText(): string {
    return traceLines.join('\n');
}

export function clearKeyboardTrace(): void {
    if (!traceOn) return;
    traceStart = performance.now();
    traceLines = headerLines();
    lastSampleKey = '';
    keyboardTraceState.text = '';
    recordKeyboardTrace('clear', null);
}

export async function copyKeyboardTrace(): Promise<void> {
    const text = keyboardTraceText();
    try {
        await navigator.clipboard.writeText(text);
        showToast('✅ បានចម្លងការវាស់ ' + traceLines.length + ' បន្ទាត់ ៖ បិទភ្ជាប់ក្នុងការសន្ទនា');
    } catch (e) {
        keyboardTraceState.text = text;
        showToast('⚠️ ចម្លងស្វ័យប្រវត្តិមិនបាន ៖ សូមចុចសង្កត់លើអត្ថបទ រួចជ្រើស «ចម្លង»');
    }
}
