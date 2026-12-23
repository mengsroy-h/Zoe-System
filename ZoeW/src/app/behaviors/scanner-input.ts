import { acceptPalmSignBarcode } from '../../features/zto-palm-sign';
import { scanState, securityState, uiState } from '../../core/state';
import { sessionUserActionAllowed } from '../../core/session-verification';
import { latinDigits } from '../../core/text';
import { scannerFieldKeepsFocus } from '../../core/timezone';
import { queueScannedCode } from '../../features/batch-scan';
import { closeConfigQrScanner } from '../../features/config-qr';
import { showCameraClosedBox, stopCurrentStream, submitManualBarcode } from '../../features/daily-stats';
import { restoreDateFilter } from '../../ui/more-menu';
import { closeSideDrawer } from '../../ui/page-nav';
import { showToast } from '../../ui/toast';
import { activeElementPicksValue, activeElementTakesText, elementOf, fieldValue, focusElementWithoutScroll, focusFieldAsIs, insertFieldText, isFieldFocused, pageTextIsSelected, pickedValue, restorePickedValue, setFieldValue, typeIntoElement, untypeFromElement, type PickedValue, type RefName } from '../refs';
import { isAndroidDevice } from '../../platform/native';
import { glideEntryPanelCollapsed } from './entry-search';
import { softKeyboardShown } from './modal-keyboard';

export const SCANNER_KEY_GAP_MS = 60;
export const SCANNER_SUFFIX_GAP_MS = 150;
export const SCANNER_MIN_CHARS = 4;
export const SCANNER_SURE_CHARS = 8;
export const SCANNER_LEFTOVER_MS = 2000;
export const SCANNER_UNSENT_NOTICE_MS = 1000;
export const PICKER_TYPED_MAX_CHARS = 10;

const US_SHIFTED_DIGITS = ')!@#$%^&*(';
const US_PUNCTUATION: Record<string, string> = {
    Minus: '-_', Equal: '=+', BracketLeft: '[{', BracketRight: ']}', Backslash: '\\|', Semicolon: ';:', Quote: '\'"',
    Backquote: '`~', Comma: ',<', Period: '.>', Slash: '/?', NumpadDecimal: '..', NumpadDivide: '//', NumpadMultiply: '**',
    NumpadSubtract: '--', NumpadAdd: '++'
};
const BURST_KEEP_KEYS = new Set(['Shift', 'CapsLock', 'NumLock']);
const SCANNER_FIELDS: readonly RefName[] = ['hwScannerInput', 'batchBarcodeInput'];
const MODAL_HOLD_FIELDS: readonly RefName[] = ['hwScannerInput', 'modalPhoneInput', 'modalLockerInput', 'modalCodInput', 'modalDodInput'];

interface HeldPiece {
    el: Element | null;
    text: string;
    owner: string;
}

interface HeldBreak {
    lastKeyAt: number;
    pieces: HeldPiece[];
    typed: { el: Element | null; value: string; before: string } | null;
    interrupted: boolean;
}

interface HeldKeys {
    scan: string;
    text: string;
    el: Element | null;
    broken: RefName | null | false;
    timer: ReturnType<typeof setTimeout> | null;
    owner: string;
    tailOf: HeldBreak | null;
}

interface ScanBurst {
    count: number;
    at: number;
    field: RefName | null;
    text: string;
    leftover: boolean;
    paused: boolean;
}

interface PickedBefore extends PickedValue {
    filterMode: string;
    filterDate: string;
    scanned: boolean;
}

const NO_BURST: ScanBurst = { count: 0, at: -Infinity, field: null, text: '', leftover: false, paused: false };

let scanBurst: ScanBurst = NO_BURST;
let pickedBefore: PickedBefore | null = null;
let lastKeyDownAt = -Infinity;
let scanEndedAt = -Infinity;
let unsentTimer: ReturnType<typeof setTimeout> | null = null;
let heldKeys: HeldKeys | null = null;
let heldBreak: HeldBreak | null = null;

function heldOwner(): string {
    const stack = Array.isArray(uiState.modalStack) ? uiState.modalStack : [];
    return String(stack[stack.length - 1] || '') + '\n' + String(scanState.pendingBarcode || '');
}

function tellInterruptedScan(): void {
    showToast('⚠️ ការស្កេនត្រូវបានកាត់ដោយការផ្អាករបស់ម៉ាស៊ីនស្កេន — មិនបានបញ្ចូល Barcode ទេ។ សូមស្កេនម្ដងទៀត។');
}

function interruptedScan(held: HeldKeys): void {
    const typed = held.tailOf && held.tailOf.typed;
    if (typed) untypeFromElement(typed.el, typed.value, typed.before);
    if (held.broken) setFieldValue(held.broken, '');
    tellInterruptedScan();
}

function typeHeldPieces(pieces: HeldPiece[], lastKeyAt: number): void {
    let typed: HeldBreak['typed'] = null;
    const owner = heldOwner();
    for (const piece of pieces) {
        if (piece.owner !== owner) continue;
        const el = piece.el as HTMLInputElement | null;
        const before = typed && typed.el === piece.el ? typed.before : (el && typeof el.value === 'string' ? el.value : '');
        if (typeIntoElement(piece.el, piece.text)) typed = { el: piece.el, value: el ? el.value : '', before };
    }
    heldBreak = { lastKeyAt, pieces: [], typed, interrupted: false };
}

export function usLayoutChar(code: string, shift: boolean, caps = false): string {
    const letter = /^Key([A-Z])$/.exec(code);
    if (letter) return shift !== caps ? letter[1] : letter[1].toLowerCase();
    const digit = /^Digit([0-9])$/.exec(code);
    if (digit) return shift ? US_SHIFTED_DIGITS.charAt(Number(digit[1])) : digit[1];
    const pad = /^Numpad([0-9])$/.exec(code);
    if (pad) return pad[1];
    const pair = Object.prototype.hasOwnProperty.call(US_PUNCTUATION, code) ? US_PUNCTUATION[code] : '';
    return pair ? pair.charAt(shift ? 1 : 0) : '';
}

export function scannerKeyChar(e: KeyboardEvent): string {
    if (!e || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return '';
    const key = typeof e.key === 'string' ? e.key : '';
    if (/^[!-~]$/.test(key)) return key;
    if (!key || /\s/.test(key) || Array.from(key).every((c) => c.charCodeAt(0) < 128)) return '';
    const caps = typeof e.getModifierState === 'function' && e.getModifierState('CapsLock');
    const us = usLayoutChar(typeof e.code === 'string' ? e.code : '', !!e.shiftKey, !!caps);
    if (us) return us;
    const digit = latinDigits(key);
    return /^[0-9]$/.test(digit) ? digit : '';
}

function drawerIsOpen(): boolean {
    return uiState.drawerOpen || uiState.notifyDrawerOpen;
}

function scannerCaptureField(): RefName | null {
    if (drawerIsOpen() || securityState.appIsLocked || activeElementTakesText()) return null;
    if (!uiState.isModalOpen) return uiState.currentAppPage === 'entry' ? 'hwScannerInput' : null;
    const stack = Array.isArray(uiState.modalStack) ? uiState.modalStack : [];
    return stack[stack.length - 1] === 'batchScanModal' ? 'batchBarcodeInput' : null;
}

function focusScannerField(name: RefName, field: HTMLInputElement): boolean {
    if (focusElementWithoutScroll(field)) return true;
    return name === 'hwScannerInput' && glideEntryPanelCollapsed(false) && focusElementWithoutScroll(field);
}

function scannerFieldOf(target: EventTarget | null): RefName | null {
    for (const name of SCANNER_FIELDS) {
        if (target && elementOf(name) === target) return name;
    }
    return null;
}

function forgetScanBurst(): void {
    scanBurst = NO_BURST;
    pickedBefore = null;
}

function notePickedValue(): void {
    const picked = pickedValue();
    pickedBefore = picked && { ...picked, filterMode: uiState.currentFilterMode, filterDate: uiState.customFilterDate, scanned: false };
}

function undoPickedValue(before: PickedBefore): void {
    restorePickedValue(before);
    if (before.el === elementOf('customDateInput')) restoreDateFilter(before.filterMode, before.filterDate);
}

function withinSuffixGap(gap: number): boolean {
    return gap >= 0 && gap <= SCANNER_SUFFIX_GAP_MS;
}

function repeatsScanSuffix(e: KeyboardEvent, at: number): boolean {
    return (e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey && withinSuffixGap(at - scanEndedAt);
}

export function scannerEndsBurst(e: KeyboardEvent): boolean {
    const at = Number(e.timeStamp);
    return repeatsScanSuffix(e, at) || (!e.shiftKey && !e.repeat && scanBurst.count >= SCANNER_MIN_CHARS && withinSuffixGap(at - scanBurst.at));
}

function dropUnsentNotice(): void {
    if (unsentTimer !== null) clearTimeout(unsentTimer);
    unsentTimer = null;
}

function watchUnsentScan(name: RefName): void {
    const code = scanBurst.text;
    if (scanBurst.count < SCANNER_SURE_CHARS) return;
    unsentTimer = setTimeout(() => {
        unsentTimer = null;
        if (!fieldValue(name).endsWith(code)) return;
        showToast(name === 'hwScannerInput'
            ? `⚠️ ការស្កេន (${code}) គ្មាន Enter/Tab ពីម៉ាស៊ីនស្កេន ➜ មិនទាន់បានបញ្ចូលទេ។ សូមចុច «បញ្ជូន» ឬកំណត់ម៉ាស៊ីនស្កេនឲ្យបញ្ចប់ដោយ Enter ឬ Tab។`
            : `⚠️ ការស្កេន (${code}) គ្មាន Enter/Tab ពីម៉ាស៊ីនស្កេន — សូមកំណត់ម៉ាស៊ីនស្កេនឲ្យបញ្ចប់ដោយ Enter ឬ Tab ដើម្បីឲ្យ Barcode នីមួយៗចុះបន្ទាត់ថ្មី។`);
    }, SCANNER_UNSENT_NOTICE_MS);
}

function watchUnsentRun(): void {
    const code = scanBurst.text;
    if (scanBurst.count < SCANNER_SURE_CHARS || scanBurst.paused) return;
    unsentTimer = setTimeout(() => {
        unsentTimer = null;
        if (securityState.appIsLocked) return;
        showToast(`⚠️ ការស្កេន (${code}) គ្មាន Enter/Tab ពីម៉ាស៊ីនស្កេន ➜ មិនបានបញ្ចូលទេ។ សូមកំណត់ម៉ាស៊ីនស្កេនឲ្យបញ្ចប់ដោយ Enter ឬ Tab រួចស្កេននៅទំព័រស្កេន។`);
    }, SCANNER_UNSENT_NOTICE_MS);
}

function splitFromLeftover(name: RefName, typed: string): void {
    const value = fieldValue(name);
    if (name !== 'hwScannerInput') {
        const head = value.endsWith(typed) ? value.slice(0, value.length - typed.length) : '';
        if (head && !/[\s,;]$/.test(head)) setFieldValue(name, head + '\n' + typed);
        return;
    }
    const leftover = (value.endsWith(typed) ? value.slice(0, value.length - typed.length) : value).trim();
    if (!leftover) return;
    setFieldValue(name, typed);
    showToast(`⚠️ អក្សរចាស់ (${leftover}) ក្នុងប្រអប់ Barcode មិនបានបញ្ចូលទេ — ប្រើតែ Barcode ដែលទើបស្កេន។`);
}

function scannerHoldScope(): boolean {
    if (!uiState.isModalOpen || securityState.appIsLocked || (softKeyboardShown() && !isAndroidDevice())) return false;
    const stack = Array.isArray(uiState.modalStack) ? uiState.modalStack : [];
    if (stack[stack.length - 1] === 'batchScanModal') return false;
    if (stack[stack.length - 1] === 'ztoPalmSignModal') return true;
    const active = document.activeElement;
    if (active && MODAL_HOLD_FIELDS.some((name) => elementOf(name) === active)) return true;
    return !activeElementTakesText() && !activeElementPicksValue();
}

function scannerWatchScope(): boolean {
    if (securityState.appIsLocked) return false;
    if (activeElementPicksValue()) return uiState.isModalOpen || drawerIsOpen() || uiState.currentAppPage !== 'entry';
    if (uiState.isModalOpen) return false;
    if (drawerIsOpen()) return !activeElementTakesText() || isFieldFocused('hwScannerInput');
    return uiState.currentAppPage !== 'entry' && !activeElementTakesText();
}

function watchScannerKey(e: KeyboardEvent, at: number): void {
    const gap = at - scanBurst.at;
    const near = withinSuffixGap(gap);
    if (e.key === 'Enter' || e.key === 'Tab') {
        const run = scanBurst;
        const before = pickedBefore;
        forgetScanBurst();
        if (!near || run.count < SCANNER_MIN_CHARS || (e.key === 'Tab' && e.shiftKey)) return;
        if (before && run.paused && !before.scanned && run.count <= PICKER_TYPED_MAX_CHARS) return;
        scanEndedAt = at;
        e.preventDefault();
        e.stopPropagation();
        if (before) undoPickedValue(before);
        if (drawerIsOpen()) setFieldValue('hwScannerInput', '');
        if (run.paused) {
            tellInterruptedScan();
            return;
        }
        if (uiState.isModalOpen || uiState.currentAppPage !== 'entry') {
            queueScannedCode(run.text);
            return;
        }
        closeSideDrawer();
        glideEntryPanelCollapsed(false);
        setFieldValue('hwScannerInput', run.text);
        submitManualBarcode();
        return;
    }
    const ch = scannerKeyChar(e);
    if (!ch) {
        if (!BURST_KEEP_KEYS.has(e.key)) forgetScanBurst();
        return;
    }
    const going = near && scanBurst.count > 0;
    if (!going) notePickedValue();
    scanBurst = going
        ? { count: scanBurst.count + 1, at, field: null, text: scanBurst.text + ch, leftover: false, paused: scanBurst.paused || gap > SCANNER_KEY_GAP_MS }
        : { count: 1, at, field: null, text: ch, leftover: false, paused: false };
    if (pickedBefore && !pickedBefore.scanned && !scanBurst.paused && scanBurst.count >= SCANNER_MIN_CHARS) {
        pickedBefore.scanned = true;
        undoPickedValue(pickedBefore);
    }
    if (pickedBefore && pickedBefore.scanned) e.preventDefault();
    watchUnsentRun();
}

function dropHeldKeys(): void {
    if (heldKeys && heldKeys.timer !== null) clearTimeout(heldKeys.timer);
    heldKeys = null;
}

function releaseHeldKeys(nextKeyAt?: number): void {
    const held = heldKeys;
    if (!held) return;
    if (!sessionUserActionAllowed('scan')) { dropHeldKeys(); forgetScanBurst(); heldBreak = null; return; }
    const scanned = scanBurst.count >= SCANNER_MIN_CHARS;
    const lastKeyAt = scanBurst.at;
    const paused = typeof nextKeyAt === 'number' && nextKeyAt - lastKeyAt >= 0 && nextKeyAt - lastKeyAt <= SCANNER_SUFFIX_GAP_MS;
    const head = held.tailOf;
    const interrupted = scanned || !!(head && head.interrupted);
    dropHeldKeys();
    forgetScanBurst();
    heldBreak = null;
    if (paused) {
        if (held.broken) setFieldValue(held.broken, '');
        heldBreak = { lastKeyAt, pieces: interrupted ? [] : (head ? head.pieces : []).concat([{ el: held.el, text: held.text, owner: held.owner }]),
            typed: head ? head.typed : null, interrupted };
        return;
    }
    if (interrupted && (head || !scanned)) {
        interruptedScan(held);
        return;
    }
    if (!scanned) {
        typeHeldPieces((head ? head.pieces : []).concat([{ el: held.el, text: held.text, owner: held.owner }]), lastKeyAt);
        return;
    }
    if (held.broken) setFieldValue(held.broken, '');
    showToast(`⚠️ ការស្កេន (${held.scan}) គ្មាន Enter/Tab ពីម៉ាស៊ីនស្កេន ➜ មិនបានបញ្ចូលក្នុងផ្ទាំងទេ។ សូមកំណត់ម៉ាស៊ីនស្កេនឲ្យបញ្ចប់ដោយ Enter ឬ Tab រួចស្កេនម្ដងទៀត។`);
}

function continuesHeldBurst(e: KeyboardEvent, at: number): boolean {
    const gap = at - scanBurst.at;
    if (e.repeat || !(gap >= 0)) return false;
    if (e.key === 'Enter' || e.key === 'Tab') return !(e.key === 'Tab' && e.shiftKey) && scanBurst.count >= SCANNER_MIN_CHARS && gap <= SCANNER_SUFFIX_GAP_MS;
    if (BURST_KEEP_KEYS.has(e.key)) return true;
    return gap <= SCANNER_KEY_GAP_MS && !!scannerKeyChar(e);
}

function holdScannerKey(e: KeyboardEvent, at: number): void {
    if (e.key === 'Enter' || e.key === 'Tab') {
        const held = heldKeys;
        forgetScanBurst();
        if (!held) return;
        dropHeldKeys();
        heldBreak = null;
        scanEndedAt = at;
        e.preventDefault();
        e.stopPropagation();
        if (held.tailOf) {
            interruptedScan(held);
            return;
        }
        if (held.broken === false) {
            if (!acceptPalmSignBarcode(held.scan)) queueScannedCode(held.scan);
            return;
        }
        if (held.broken) setFieldValue(held.broken, '');
        showToast('⚠️ ការស្កេនត្រូវបានកាត់ដោយផ្ទាំងដែលទើបបើក — សូមស្កេនម្ដងទៀត។');
        return;
    }
    const ch = scannerKeyChar(e);
    if (!ch) {
        if (!BURST_KEEP_KEYS.has(e.key)) forgetScanBurst();
        return;
    }
    const gap = at - scanBurst.at;
    const fast = gap >= 0 && gap <= SCANNER_KEY_GAP_MS;
    e.preventDefault();
    if (!heldKeys) {
        const head = heldBreak && at - heldBreak.lastKeyAt >= 0 && at - heldBreak.lastKeyAt <= SCANNER_SUFFIX_GAP_MS ? heldBreak : null;
        if (heldBreak && !head && heldBreak.pieces.length) typeHeldPieces(heldBreak.pieces, heldBreak.lastKeyAt);
        heldBreak = null;
        heldKeys = { scan: '', text: '', el: document.activeElement, broken: fast && scanBurst.count > 0 ? scanBurst.field : false, timer: null,
            owner: heldOwner(), tailOf: head };
    }
    const held = heldKeys;
    scanBurst = { count: fast ? scanBurst.count + 1 : 1, at, field: null, text: '', leftover: false, paused: false };
    held.scan += ch;
    held.text += e.key;
    if (held.timer !== null) clearTimeout(held.timer);
    held.timer = setTimeout(() => releaseHeldKeys(), scanBurst.count >= 2 || held.tailOf ? SCANNER_SUFFIX_GAP_MS : SCANNER_KEY_GAP_MS);
}

export function noteScannerKeyDown(e: KeyboardEvent): void {
    if (!e || e.defaultPrevented) return;
    dropUnsentNotice();
    if (!sessionUserActionAllowed('scan')) { dropHeldKeys(); forgetScanBurst(); heldBreak = null; return; }
    const at = Number(e.timeStamp);
    const idle = at - lastKeyDownAt;
    if (!BURST_KEEP_KEYS.has(e.key)) lastKeyDownAt = at;
    if (heldKeys && !continuesHeldBurst(e, at)) releaseHeldKeys(scannerKeyChar(e) ? at : undefined);
    if (e.repeat) return;
    if (repeatsScanSuffix(e, at)) {
        scanEndedAt = at;
        e.preventDefault();
        e.stopPropagation();
        return;
    }
    scanEndedAt = -Infinity;
    if (heldKeys || scannerHoldScope()) {
        holdScannerKey(e, at);
        return;
    }
    if (scannerWatchScope()) {
        watchScannerKey(e, at);
        return;
    }
    const inField = scannerFieldOf(e.target);
    if (e.key === 'Tab' || e.key === 'Enter') {
        const gap = at - scanBurst.at;
        const ended = scanBurst.count >= SCANNER_MIN_CHARS && withinSuffixGap(gap);
        forgetScanBurst();
        if (ended && !e.shiftKey) scanEndedAt = at;
        const field = inField ? elementOf<HTMLInputElement>(inField) : null;
        if (!field || e.key !== 'Tab' || !ended || e.shiftKey || !field.value.trim()) return;
        if (inField !== 'hwScannerInput') {
            if (insertFieldText(inField, '\n')) e.preventDefault();
            return;
        }
        e.preventDefault();
        submitManualBarcode();
        return;
    }
    const target = inField || scannerCaptureField();
    const field = target ? elementOf<HTMLInputElement>(target) : null;
    if (!target || !field) {
        forgetScanBurst();
        return;
    }
    const ch = scannerKeyChar(e);
    if (!ch) {
        if (!BURST_KEEP_KEYS.has(e.key)) forgetScanBurst();
        return;
    }
    const gap = at - scanBurst.at;
    const fast = gap >= 0 && gap <= SCANNER_KEY_GAP_MS;
    scanBurst = fast ? { ...scanBurst, count: scanBurst.count + 1, at, field: target, text: scanBurst.text + ch }
        : { count: 1, at, field: target, text: ch, leftover: idle > SCANNER_LEFTOVER_MS && !!field.value, paused: false };
    if (scanBurst.leftover && scanBurst.count === SCANNER_SURE_CHARS) splitFromLeftover(target, scanBurst.text.slice(0, -1));
    watchUnsentScan(target);
    if (inField) {
        if (ch !== e.key && insertFieldText(target, ch)) e.preventDefault();
        return;
    }
    if (focusScannerField(target, field) && insertFieldText(target, ch)) e.preventDefault();
}

export function setupHardwareScanner() {
    dropHeldKeys();
    dropUnsentNotice();
    forgetScanBurst();
    heldBreak = null;
    lastKeyDownAt = -Infinity;
    scanEndedAt = -Infinity;
    document.addEventListener('keydown', noteScannerKeyDown, true);
    document.addEventListener('click', (e) => {
        const clickTarget = e.target as any;
        if (scannerFieldKeepsFocus() && !pageTextIsSelected() && clickTarget.tagName !== 'INPUT' && clickTarget.tagName !== 'TEXTAREA' && clickTarget.tagName !== 'SELECT' && clickTarget.tagName !== 'BUTTON' && clickTarget.tagName !== 'A') {
            focusFieldAsIs('hwScannerInput');
        }
    });
}

export function hardwareScannerKeyPress(e: { key: string; preventDefault(): void }) {
    if (!sessionUserActionAllowed('scan')) return;
    if (e.key === 'Enter') {
        e.preventDefault();
        submitManualBarcode();
    }
}

export function setupVisibilityHandling() {
    document.addEventListener('visibilitychange', () => {
        if (document.hidden && securityState.configQrScanActive) closeConfigQrScanner();
        if (document.hidden && (scanState.isCameraScanning || scanState.isCameraStarting)) {
            stopCurrentStream();
            showCameraClosedBox();
        }
    });
}
