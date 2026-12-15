import { chromeTrackState, uiState } from '../../core/state';
import { elementOf } from '../refs';

const TRACE_KEEP_MS = 15000;
const TRACE_IDLE_MS = 2000;
const log: string[] = [];
let origin = 0;
let lastActivity = -Infinity;
let frame: number | null = null;
let lastFrameLine = '';

export function chromeTraceAvailable(): boolean {
    return typeof window !== 'undefined' && !!window.navigator && window.navigator.standalone === true;
}

function stamp(): number {
    return Math.round(performance.now() - origin);
}

function push(line: string) {
    log.push(line);
    if (log.length > 400 && log.length % 200 === 0) trim();
}

function trim() {
    const cut = stamp() - TRACE_KEEP_MS;
    let drop = 0;
    while (drop < log.length && Number(log[drop].split(',')[1]) < cut) drop++;
    if (drop) log.splice(0, drop);
}

function nameOf(target: EventTarget | null): string {
    const el = target && (target as Element).nodeType === 1 ? target as Element : null;
    if (!el) return 'doc';
    if (el.id) return el.id;
    const cls = typeof el.className === 'string' ? el.className.split(' ')[0] : '';
    return el.tagName.toLowerCase() + (cls ? '.' + cls : '');
}

function barTop(): number {
    const bar = elementOf('pageTabBar');
    return bar ? Math.round(bar.getBoundingClientRect().top) : -1;
}

function tick() {
    frame = null;
    const line = [Math.round(uiState.chromeTrackShift), uiState.chromeHidden ? 1 : 0, chromeTrackState.shift,
        document.body.classList.contains('chrome-tracking') ? 1 : 0, document.body.classList.contains('chrome-hidden') ? 1 : 0, barTop()].join(',');
    if (line !== lastFrameLine) { push('F,' + stamp() + ',' + line); lastFrameLine = line; }
    else push('f,' + stamp());
    if (performance.now() - lastActivity < TRACE_IDLE_MS) frame = requestAnimationFrame(tick);
}

function wake() {
    lastActivity = performance.now();
    if (frame === null) frame = requestAnimationFrame(tick);
}

function onTouch(event: TouchEvent) {
    const list = event.type === 'touchend' || event.type === 'touchcancel' ? event.changedTouches : event.touches;
    const point = list && list[0];
    const y = point ? Math.round(point.clientY) : '';
    const x = point ? Math.round(point.clientX) : '';
    push('T' + event.type.charAt(5) + ',' + stamp() + ',' + (event.touches ? event.touches.length : 0) + ',' + y + ',' + x + ',' + (event.cancelable ? 1 : 0) + ',' + nameOf(event.target));
    wake();
}

function onScroll(event: Event) {
    const el = event.target && (event.target as Element).nodeType === 1 ? event.target as HTMLElement : document.scrollingElement as HTMLElement | null;
    if (!el) return;
    push('S,' + stamp() + ',' + nameOf(event.target) + ',' + Math.round(el.scrollTop) + ',' + el.scrollHeight + ',' + el.clientHeight);
    wake();
}

function onPointer(event: PointerEvent) {
    push('P' + event.type.charAt(7) + ',' + stamp() + ',' + event.pointerType + ',' + Math.round(event.clientY));
}

export function setupChromeTrace(): void {
    if (!chromeTraceAvailable()) return;
    origin = performance.now();
    push('I,0,' + window.innerWidth + 'x' + window.innerHeight + ',' + (navigator.userAgent || '').slice(0, 160));
    const options = { capture: true, passive: true };
    document.addEventListener('touchstart', onTouch, options);
    document.addEventListener('touchmove', onTouch, options);
    document.addEventListener('touchend', onTouch, options);
    document.addEventListener('touchcancel', onTouch, options);
    document.addEventListener('scroll', onScroll, options);
    document.addEventListener('pointerdown', onPointer, options);
    document.addEventListener('pointercancel', onPointer, options);
    let seen = '';
    uiState.subscribe(() => {
        const now = [uiState.chromeHidden ? 1 : 0, uiState.historyExpanded ? 1 : 0, uiState.isModalOpen ? 1 : 0, uiState.keyboardOpen ? 1 : 0, uiState.drawerOpen ? 1 : 0].join(',');
        if (now === seen) return;
        seen = now;
        push('U,' + stamp() + ',' + now);
    });
}

export function chromeTraceText(): string {
    trim();
    return 'ZTRACE1\n' + log.join('\n');
}

export async function copyChromeTrace(): Promise<boolean> {
    const text = chromeTraceText();
    try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch (e) { }
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '0';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);
    let done = false;
    try { done = document.execCommand('copy'); } catch (e) { done = false; }
    area.remove();
    return done;
}
