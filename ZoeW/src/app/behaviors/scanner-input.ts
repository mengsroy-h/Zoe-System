import { acceptPalmSignBarcode } from '../../features/zto-palm-sign';
import { scanState, securityState, uiState } from '../../core/state';
import { sessionUserActionAllowed, sessionVerificationRequired } from '../../core/session-verification';
import { latinDigits } from '../../core/text';
import { scannerFieldKeepsFocus } from '../../core/timezone';
import { setAppLockMsg } from '../../features/app-lock-screen';
import { queueScannedCode } from '../../features/batch-scan';
import { closeConfigQrScanner } from '../../features/config-qr';
import { submitManualBarcode } from '../../features/daily-stats';
import { restoreDateFilter } from '../../features/more-menu';
import { closeSideDrawer } from '../../ui/drawer-state';
import { reannounceOrShowToast, showToast } from '../../ui/toast';
import { activeElementPicksValue, activeElementTakesText, elementOf, fieldValue, focusElementWithoutScroll, focusFieldAsIs, insertFieldText, isFieldFocused, pageTextIsSelected, pickedValue, replaceFieldText, restorePickedValue, setFieldValue, targetTakesText, typeIntoElement, untypeFromElement, type PickedValue, type RefName } from '../refs';
import { isAndroidDevice } from '../../platform/native';
import { glideEntryPanelCollapsed } from './entry-search';
import { softKeyboardShown } from './keyboard-view';
import { showCameraClosedBox, stopCurrentStream } from '../../services/camera-stream';
import { must } from '../../core/check';

export const SCANNER_KEY_GAP_MS = 60;
export const SCANNER_SUFFIX_GAP_MS = 150;
export const SCANNER_MIN_CHARS = 4;
export const SCANNER_SURE_CHARS = 8;
export const SCANNER_LEFTOVER_MS = 2000;
export const SCANNER_UNSENT_NOTICE_MS = 1000;
export const PICKER_TYPED_MAX_CHARS = 10;
export const SCANNER_CODE_CHARS = 11;

const US_SHIFTED_DIGITS = ')!@#$%^&*(';
const US_PUNCTUATION: Record<string, string> = {
    Minus: '-_', Equal: '=+', BracketLeft: '[{', BracketRight: ']}', Backslash: '\\|', Semicolon: ';:', Quote: '\'"',
    Backquote: '`~', Comma: ',<', Period: '.>', Slash: '/?', NumpadDecimal: '..', NumpadDivide: '//', NumpadMultiply: '**',
    NumpadSubtract: '--', NumpadAdd: '++'
};
const BURST_KEEP_KEYS = new Set(['Shift', 'CapsLock', 'NumLock']);
const SCANNER_FIELDS: readonly RefName[] = ['hwScannerInput', 'batchBarcodeInput'];
const SEARCH_FIELDS: readonly RefName[] = ['entryListSearchInput', 'deletedSearchInput', 'customerDataTableSearchInput'];
const FIELD_WINDOWS: Partial<Record<RefName, string>> = { batchBarcodeInput: 'batchScanModal', deletedSearchInput: 'recentlyDeletedModal', customerDataTableSearchInput: 'customerDataTableModal' };
const MODAL_HOLD_FIELDS: readonly RefName[] = ['hwScannerInput', 'modalPhoneInput', 'modalLockerInput', 'modalCodInput', 'modalDodInput'];
export const GUARDED_FIELDS: Record<'pin' | 'account' | 'name' | 'value', readonly RefName[]> = {
    pin: ['appLockPinInput', 'securityPinInput', 'newSecurityPinInput', 'confirmSecurityPinInput', 'changePinNewInput', 'changePinConfirmInput'],
    account: ['loginEmailInput', 'loginPasswordInput', 'registerUsernameInput', 'registerPasswordInput', 'registerPasswordConfirmInput', 'resetUsernameInput', 'resetPasswordInput', 'resetPasswordConfirmInput',
        'ztoPalmUsernameInput', 'ztoPalmPasswordInput', 'siApiPasswordInput'],
    name: ['customLockerInput'],
    value: ['editPhoneInput', 'editBcCodInput', 'editBcDodInput', 'exchangeRateInput', 'manualDateInput', 'manualCodChangeInput', 'manualDodChangeInput', 'manualCountChangeInput',
        'lockerPrefixInput', 'lockerCountInput', 'siHeaderRowInput']
};

type BurstPath = 'page' | 'watch' | 'window';
type GuardKind = keyof typeof GUARDED_FIELDS | 'cover';

interface TypedKeys {
    el: Element | null;
    text: string;
    value: string;
    before: string;
}

interface HeldKeys {
    text: string;
    el: Element | null;
    owner: string;
    timer: ReturnType<typeof setTimeout> | null;
}

interface ScanBurst {
    path: BurstPath;
    at: number;
    until: number;
    count: number;
    total: number;
    trust: number;
    text: string;
    untold: string;
    sure: boolean;
    paused: boolean;
    broken: boolean;
    leftover: boolean;
    field: RefName | null;
    before: string;
    typed: TypedKeys | null;
}

interface GuardedRun {
    kind: GuardKind;
    el: HTMLInputElement | null;
    before: string;
    text: string;
    at: number;
    quick: number;
    paused: boolean;
    cut: ScanBurst | null;
}

interface PickedBefore extends PickedValue {
    filterMode: string;
    filterDate: string;
    scanned: boolean;
}

const NO_BURST: ScanBurst = {
    path: 'page', at: -Infinity, until: -Infinity, count: 0, total: 0, trust: 0, text: '', untold: '',
    sure: false, paused: false, broken: false, leftover: false, field: null, before: '', typed: null
};

let scanBurst: ScanBurst = NO_BURST;
let pickedBefore: PickedBefore | null = null;
let lastKeyDownAt = -Infinity;
let scanEndedAt = -Infinity;
let unsentTimer: ReturnType<typeof setTimeout> | null = null;
let heldKeys: HeldKeys | null = null;
let guardedRun: GuardedRun | null = null;

function topModal(): string {
    const stack = Array.isArray(uiState.modalStack) ? uiState.modalStack : [];
    return String(stack[stack.length - 1] || '');
}

function heldOwner(): string {
    return topModal() + '\n' + String(scanState.pendingBarcode || '');
}

function tellInterruptedScan(takenBack = ''): void {
    showToast(`⚠️ ការស្កេនត្រូវបានកាត់ដោយការផ្អាករបស់ម៉ាស៊ីនស្កេន — មិនបានបញ្ចូល Barcode ទេ${takenBack && ` ហើយ (${takenBack}) ត្រូវបានដកចេញពីប្រអប់វិញ`}។ សូមស្កេនម្ដងទៀត។`);
}

function tellUnsentScan(code: string): void {
    showToast(`⚠️ ការស្កេន (${code}) គ្មាន Enter/Tab ពីម៉ាស៊ីនស្កេន ➜ មិនបានបញ្ចូលក្នុងផ្ទាំងទេ។ សូមកំណត់ម៉ាស៊ីនស្កេនឲ្យបញ្ចប់ដោយ Enter ឬ Tab រួចស្កេនម្ដងទៀត។`);
}

function takeBackTyped({ typed }: ScanBurst): string {
    return typed && untypeFromElement(typed.el, typed.value, typed.before) ? typed.text : '';
}

function typeBack(el: HTMLInputElement | null, text: string): void {
    const before = el && typeof el.value === 'string' ? el.value : '';
    if (!typeIntoElement(el, text)) return;
    const last = scanBurst.typed && scanBurst.typed.el === el && scanBurst.typed.value === before ? scanBurst.typed : { text: '', before };
    scanBurst = { ...scanBurst, typed: { el, text: last.text + text, value: must(el, 'el').value, before: last.before } };
}

function tellCutScan(run: ScanBurst): void {
    const takenBack = takeBackTyped(run);
    if (run.field && fieldValue(run.field)) replaceFieldText(run.field, run.field === 'hwScannerInput' ? '' : run.before);
    if (run.broken && !takenBack) showToast('⚠️ ការស្កេនត្រូវបានកាត់ដោយផ្ទាំងដែលទើបបើក — សូមស្កេនម្ដងទៀត។');
    else tellInterruptedScan(takenBack);
}

export function usLayoutChar(code: string, shift: boolean, caps = false): string {
    const letter = /^Key([A-Z])$/.exec(code)?.[1];
    if (letter) return shift !== caps ? letter : letter.toLowerCase();
    const digit = /^Digit([0-9])$/.exec(code)?.[1];
    if (digit) return shift ? US_SHIFTED_DIGITS.charAt(Number(digit)) : digit;
    const pad = /^Numpad([0-9])$/.exec(code)?.[1];
    if (pad) return pad;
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
    return topModal() === 'batchScanModal' ? 'batchBarcodeInput' : null;
}

function focusScannerField(name: RefName, field: HTMLInputElement): boolean {
    if (focusElementWithoutScroll(field)) return true;
    return name === 'hwScannerInput' && glideEntryPanelCollapsed(false) && focusElementWithoutScroll(field);
}

function fieldAmong(names: readonly RefName[], target: EventTarget | null): RefName | null {
    return names.find((name) => !!target && elementOf(name) === target) || null;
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

function burstGoesOn(at: number): boolean {
    return scanBurst.count > 0 && at >= scanBurst.at && at <= scanBurst.until;
}

function personMayType(path: BurstPath): boolean {
    return path === 'watch' ? activeElementPicksValue() : path === 'page' || activeElementTakesText();
}

function nextBurst(path: BurstPath, ch: string, at: number, alone: boolean): ScanBurst {
    const run = burstGoesOn(at) ? scanBurst : NO_BURST;
    const gap = at - run.at;
    const person = personMayType(path);
    const quick = gap <= SCANNER_KEY_GAP_MS;
    const near = quick || (withinSuffixGap(gap) && (!person || run.count >= SCANNER_MIN_CHARS));
    const count = quick ? run.count + 1 : 1;
    const certain = count >= SCANNER_MIN_CHARS;
    const sure = certain || run.sure;
    const trust = certain || (sure && !person) ? 0 : run.count ? run.trust + (near ? 1 : -1) : person && !alone ? -2 : 0;
    const rest = sure || !person ? SCANNER_LEFTOVER_MS : trust < 0 ? SCANNER_SUFFIX_GAP_MS : SCANNER_UNSENT_NOTICE_MS;
    const text = run.text + ch;
    return {
        ...run, path, at, until: sure && trust < 0 ? run.until : at + rest, count, total: run.total + 1, trust, text, untold: certain ? text : run.untold,
        sure, paused: run.paused || (run.count > 0 && !quick), broken: run.broken || (path === 'window' && run.count > 0 && run.path !== path)
    };
}

function runIsCode({ sure, total }: ScanBurst): boolean {
    return sure && total >= SCANNER_SURE_CHARS;
}

function suffixEndsScan(at: number): boolean {
    const { path, count, total, trust, sure } = scanBurst;
    const gap = at - scanBurst.at;
    if (!count || !(gap >= 0 && gap <= SCANNER_UNSENT_NOTICE_MS)) return false;
    const near = withinSuffixGap(gap);
    if (path === 'page') return sure && (near || total >= SCANNER_SURE_CHARS);
    const person = personMayType(path);
    if (sure && (path === 'watch' || !person || count >= SCANNER_MIN_CHARS)) return true;
    const close = gap <= SCANNER_KEY_GAP_MS || (!person && near);
    if (path === 'watch' && person && near && total > PICKER_TYPED_MAX_CHARS) return true;
    return trust + (close ? 1 : -1) >= 0 && (sure || (close && total >= SCANNER_MIN_CHARS));
}

function scannerKeyIsStuck(e: KeyboardEvent, at: number): boolean {
    if (!e.repeat) return false;
    if (e.key === 'Enter' || e.key === 'Tab') return Number.isFinite(scanEndedAt) && lastKeyDownAt === scanEndedAt;
    const ch = scannerKeyChar(e);
    if (!ch || !burstGoesOn(at) || scanBurst.trust < 0 || !scanBurst.text.endsWith(ch)) return false;
    return scanBurst.sure || !scanBurst.field || !SEARCH_FIELDS.includes(scanBurst.field);
}

export function scannerEndsBurst(e: KeyboardEvent): boolean {
    const at = Number(e.timeStamp);
    return repeatsScanSuffix(e, at) || scannerKeyIsStuck(e, at) || (!e.shiftKey && !e.repeat && (suffixEndsScan(at) || guardedRunIsScan()));
}

function scannerIsCovered(): boolean {
    return securityState.appIsLocked || !sessionUserActionAllowed('scan');
}

function guardKind(): GuardKind | null {
    const active = document.activeElement;
    for (const kind of Object.keys(GUARDED_FIELDS) as (keyof typeof GUARDED_FIELDS)[]) if (fieldAmong(GUARDED_FIELDS[kind], active)) return kind;
    if (!scannerIsCovered()) return null;
    return !activeElementTakesText() || fieldAmong([...SCANNER_FIELDS, ...SEARCH_FIELDS], active) ? 'cover' : null;
}

function focusedTextBox(): HTMLInputElement | null {
    return activeElementTakesText() ? document.activeElement as HTMLInputElement : null;
}

function scanUnderWay(at: number): ScanBurst | null {
    if (!burstGoesOn(at) || at - scanBurst.at >= SCANNER_UNSENT_NOTICE_MS) return null;
    return scanBurst.sure || scanBurst.trust > 0 || !personMayType(scanBurst.path) ? scanBurst : null;
}

function guardedRunGoesOn(at: number): boolean {
    if (!guardedRun) return false;
    const { quick, paused, cut } = guardedRun;
    const gap = at - guardedRun.at;
    const pause = cut || quick >= SCANNER_MIN_CHARS - 1 ? SCANNER_UNSENT_NOTICE_MS : SCANNER_SUFFIX_GAP_MS;
    return gap >= 0 && gap <= (cut || !paused ? pause : SCANNER_KEY_GAP_MS);
}

function guardedRunIsScan(): boolean {
    if (!guardedRun) return false;
    const { kind, text, quick, cut } = guardedRun;
    if (cut) return true;
    if (kind === 'account' || kind === 'name') return text.length >= SCANNER_CODE_CHARS && /^[0-9A-Z-]+$/.test(text) && text.replace(/[^0-9]/g, '').length >= SCANNER_SURE_CHARS;
    return quick >= (kind === 'cover' || (kind === 'pin' && /[^0-9]/.test(text)) ? SCANNER_MIN_CHARS : SCANNER_SURE_CHARS) - 1;
}

function refuseGuardedScan(unsent: boolean): void {
    const run = guardedRun;
    guardedRun = null;
    if (!run) return;
    if (run.el) untypeFromElement(run.el, run.el.value, run.before);
    if (run.cut && !scannerIsCovered()) {
        tellCutScan({ ...run.cut, broken: true });
        return;
    }
    if (run.cut) {
        takeBackTyped(run.cut);
        if (run.cut.field && fieldValue(run.cut.field)) replaceFieldText(run.cut.field, run.cut.field === 'hwScannerInput' ? '' : run.cut.before);
    }
    if (securityState.appIsLocked && !sessionVerificationRequired()) setAppLockMsg('⚠️ ម៉ាស៊ីនស្កេនបានវាយចូលទីនេះ — មិនរាប់ជា PIN ខុសទេ។ សូមដោះសោសិន រួចស្កេនម្ដងទៀត។');
    else if (run.kind === 'pin') reannounceOrShowToast('⚠️ ម៉ាស៊ីនស្កេនបានវាយចូលប្រអប់ PIN — លេខនោះត្រូវបានដកចេញវិញ។ សូមវាយ PIN ឬបិទផ្ទាំងនេះ រួចស្កេនម្ដងទៀត។');
    else if (run.kind === 'account') reannounceOrShowToast('⚠️ ម៉ាស៊ីនស្កេនបានវាយចូលប្រអប់នេះ — លេខនោះត្រូវបានដកចេញវិញ។ សូមបញ្ចប់ផ្ទាំងនេះសិន រួចស្កេនម្ដងទៀត។');
    else if (run.kind === 'cover') reannounceOrShowToast('⚠️ ការស្កេនមិនបានបញ្ចូលទេ — សូមរង់ចាំការផ្ទៀងផ្ទាត់វគ្គ ឬចូលប្រព័ន្ធសិន រួចស្កេនម្ដងទៀត។');
    else if (unsent) tellUnsentScan(run.text);
    else queueScannedCode(run.text);
}

function guardScannerKey(e: KeyboardEvent, at: number, kind: GuardKind): void {
    const keep = BURST_KEEP_KEYS.has(e.key);
    const suffix = e.key === 'Enter' || e.key === 'Tab';
    const again = repeatsScanSuffix(e, at) || (e.repeat && suffix && scannerKeyIsStuck(e, at));
    const ch = scannerKeyChar(e);
    const el = focusedTextBox();
    const cut = again || !(ch || suffix) || guardedRunGoesOn(at) ? null : scanUnderWay(at);
    if (cut) guardedRun = { kind, el: null, before: '', text: '', at, quick: 0, paused: false, cut };
    const ended = !again && suffix && !(e.key === 'Tab' && e.shiftKey) && !e.repeat && guardedRunIsScan();
    const stuck = e.repeat && !!ch && guardedRunIsScan();
    if (!keep) {
        dropUnsentNotice();
        lastKeyDownAt = at;
        scanEndedAt = again || ended ? at : -Infinity;
    }
    if (again || ended) {
        e.preventDefault();
        e.stopPropagation();
        if (ended) refuseGuardedScan(false);
        return;
    }
    if (keep) return;
    if (stuck) {
        e.preventDefault();
    } else if (!ch) {
        if (!guardedRunIsScan()) guardedRun = null;
    } else if (!e.repeat && guardedRunGoesOn(at)) {
        const run = guardedRun as GuardedRun;
        const quick = at - run.at <= SCANNER_KEY_GAP_MS;
        if (run.cut || run.el !== el) e.preventDefault();
        guardedRun = { ...run, text: run.text + ch, at, quick: run.quick + (quick ? 1 : 0), paused: run.paused || !quick };
    } else if (!e.repeat) {
        guardedRun = { kind, el, before: el ? el.value : '', text: ch, at, quick: 0, paused: false, cut: null };
    }
    dropHeldKeys();
    forgetScanBurst();
    if (guardedRun) unsentTimer = setTimeout(() => {
        unsentTimer = null;
        if (guardedRunIsScan()) refuseGuardedScan(true);
        guardedRun = null;
    }, SCANNER_UNSENT_NOTICE_MS);
}

function dropUnsentNotice(): void {
    if (unsentTimer !== null) clearTimeout(unsentTimer);
    unsentTimer = null;
}

function tellHeldScan(): void {
    const run = scanBurst;
    const cut = (run.broken || run.paused) && (run.trust > 0 || run.count >= SCANNER_MIN_CHARS);
    scanBurst = { ...run, untold: '', typed: cut ? null : run.typed };
    if (cut) tellCutScan(run);
    else tellUnsentScan(run.untold);
}

function watchUnsentBurst(): void {
    const { path, field, text, total, sure, trust, paused } = scanBurst;
    if (!sure || trust < 0 || (path !== 'window' && total < SCANNER_SURE_CHARS)) return;
    unsentTimer = setTimeout(() => {
        unsentTimer = null;
        if (securityState.appIsLocked || !sessionUserActionAllowed('scan')) return;
        if (path === 'window') {
            if (scanBurst.untold) tellHeldScan();
        } else if (path === 'watch') {
            if (paused) tellInterruptedScan();
            else showToast(`⚠️ ការស្កេន (${text}) គ្មាន Enter/Tab ពីម៉ាស៊ីនស្កេន ➜ មិនបានបញ្ចូលទេ។ សូមកំណត់ម៉ាស៊ីនស្កេនឲ្យបញ្ចប់ដោយ Enter ឬ Tab រួចស្កេននៅទំព័រស្កេន។`);
        } else if (field && SCANNER_FIELDS.includes(field) && fieldValue(field).endsWith(text)) {
            showToast(field === 'hwScannerInput'
                ? `⚠️ ការស្កេន (${text}) គ្មាន Enter/Tab ពីម៉ាស៊ីនស្កេន ➜ មិនទាន់បានបញ្ចូលទេ។ សូមចុច «បញ្ជូន» ឬកំណត់ម៉ាស៊ីនស្កេនឲ្យបញ្ចប់ដោយ Enter ឬ Tab។`
                : `⚠️ ការស្កេន (${text}) គ្មាន Enter/Tab ពីម៉ាស៊ីនស្កេន — សូមកំណត់ម៉ាស៊ីនស្កេនឲ្យបញ្ចប់ដោយ Enter ឬ Tab ដើម្បីឲ្យ Barcode នីមួយៗចុះបន្ទាត់ថ្មី។`);
        }
    }, SCANNER_UNSENT_NOTICE_MS);
}

function placeScan({ field, before }: ScanBurst, scan: string): void {
    if (!field) return;
    const old = field === 'hwScannerInput' && fieldValue(field) !== scan ? before.trim() : '';
    const list = field === 'batchBarcodeInput' ? before : '';
    replaceFieldText(field, list + (!list || /[\s,;]$/.test(list) ? '' : '\n') + scan);
    if (old) showToast(`⚠️ អក្សរចាស់ (${old}) ក្នុងប្រអប់ Barcode មិនបានបញ្ចូលទេ — ប្រើតែ Barcode ដែលទើបស្កេន។`);
}

function scannerHoldScope(): boolean {
    if (!uiState.isModalOpen || securityState.appIsLocked || (softKeyboardShown() && !isAndroidDevice())) return false;
    if (topModal() === 'batchScanModal') return drawerIsOpen();
    if (topModal() === 'ztoPalmSignModal') return true;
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

function watchScannerKey(e: KeyboardEvent, at: number, alone: boolean): void {
    if (e.key === 'Enter' || e.key === 'Tab') {
        const run = scanBurst;
        const before = pickedBefore;
        const ended = !(e.key === 'Tab' && e.shiftKey) && suffixEndsScan(at);
        forgetScanBurst();
        if (!ended) return;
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
    if (!burstGoesOn(at)) notePickedValue();
    scanBurst = nextBurst('watch', ch, at, alone);
    if (pickedBefore && !pickedBefore.scanned && scanBurst.sure) {
        pickedBefore.scanned = true;
        undoPickedValue(pickedBefore);
    }
    if (pickedBefore && pickedBefore.scanned) e.preventDefault();
    watchUnsentBurst();
}

function dropHeldKeys(): void {
    if (heldKeys && heldKeys.timer !== null) clearTimeout(heldKeys.timer);
    heldKeys = null;
}

function settleHeldKeys(): void {
    const held = heldKeys;
    if (!held) return;
    dropHeldKeys();
    if (!sessionUserActionAllowed('scan')) { forgetScanBurst(); return; }
    const { sure, trust, untold } = scanBurst;
    if (sure && trust > 0) return;
    if (untold && trust < 0) tellUnsentScan(untold);
    if (trust < 0) scanBurst = { ...scanBurst, untold: '' };
    if (held.owner === heldOwner()) typeBack(held.el as HTMLInputElement | null, held.text);
}

function endBurstByPerson(): void {
    settleHeldKeys();
    if (scanBurst.path === 'window' && scanBurst.untold) tellHeldScan();
    forgetScanBurst();
}

function holdScannerKey(e: KeyboardEvent, at: number, alone: boolean): void {
    if (e.key === 'Enter' || e.key === 'Tab') {
        if ((e.key === 'Tab' && e.shiftKey) || !suffixEndsScan(at)) { endBurstByPerson(); return; }
        const run = scanBurst;
        dropHeldKeys();
        forgetScanBurst();
        scanEndedAt = at;
        e.preventDefault();
        e.stopPropagation();
        if (run.path !== 'window') tellCutScan({ ...run, broken: true });
        else if (run.broken || run.paused) tellCutScan(run);
        else if (drawerIsOpen() || !acceptPalmSignBarcode(run.text)) queueScannedCode(run.text);
        return;
    }
    const ch = scannerKeyChar(e);
    if (!ch) {
        if (!BURST_KEEP_KEYS.has(e.key)) endBurstByPerson();
        return;
    }
    e.preventDefault();
    const el = document.activeElement;
    const owner = heldOwner();
    const next = nextBurst('window', ch, at, alone);
    if (heldKeys && ((next.count === 1 && (next.total === 1 || next.trust < 0)) || heldKeys.el !== el || heldKeys.owner !== owner)) settleHeldKeys();
    scanBurst = nextBurst('window', ch, at, alone);
    watchUnsentBurst();
    if (scanBurst.count >= SCANNER_MIN_CHARS) {
        dropHeldKeys();
        if (!scanBurst.paused) {
            takeBackTyped(scanBurst);
            scanBurst = { ...scanBurst, typed: null };
        }
        return;
    }
    if (!heldKeys) heldKeys = { text: '', el, owner, timer: null };
    heldKeys.text += e.key;
    if (heldKeys.timer !== null) clearTimeout(heldKeys.timer);
    heldKeys.timer = setTimeout(settleHeldKeys, scanBurst.count >= 2 ? SCANNER_SUFFIX_GAP_MS : SCANNER_KEY_GAP_MS);
}

function burstStaysIn(path: BurstPath, at: number): boolean {
    if (scanBurst.path !== path || !burstGoesOn(at)) return false;
    if (scanBurst.count > 1 && withinSuffixGap(at - scanBurst.at)) return true;
    if (activeElementTakesText() && !isFieldFocused('hwScannerInput')) return false;
    return scanBurst.sure || at - scanBurst.at < SCANNER_UNSENT_NOTICE_MS;
}

function leftWindowOf(field: RefName): boolean {
    return (uiState.isModalOpen ? topModal() : '') !== (FIELD_WINDOWS[field] || '');
}

function burstField(at: number): RefName | null {
    const { path, field, count, sure, at: last } = scanBurst;
    if (path !== 'page' || !field || securityState.appIsLocked || !burstGoesOn(at)) return null;
    if (SEARCH_FIELDS.includes(field) && !withinSuffixGap(at - last) && leftWindowOf(field)) return null;
    return count > 1 || sure || at - last <= SCANNER_KEY_GAP_MS || isFieldFocused(field) || !activeElementTakesText() ? field : null;
}

function burstLostItsField(at: number): boolean {
    const field = burstField(at);
    return !!field && leftWindowOf(field);
}

export function noteScannerKeyDown(e: KeyboardEvent): void {
    if (!e || e.defaultPrevented) return;
    const at = Number(e.timeStamp);
    const guard = guardKind();
    if ((e.key === 'Enter' || e.key === 'Tab' ? guardedRunIsScan() : guardedRunGoesOn(at)) || (guard && (scannerIsCovered() || !(burstStaysIn('window', at) || burstStaysIn('watch', at) || burstLostItsField(at))))) {
        guardScannerKey(e, at, guard || 'cover');
        return;
    }
    guardedRun = null;
    if (!sessionUserActionAllowed('scan')) { dropUnsentNotice(); dropHeldKeys(); forgetScanBurst(); return; }
    if (scannerKeyIsStuck(e, at)) {
        lastKeyDownAt = at;
        if (e.key === 'Enter' || e.key === 'Tab') scanEndedAt = at;
        else {
            settleHeldKeys();
            if (scanBurst.path === 'window' && !scanBurst.sure) typeBack(document.activeElement as HTMLInputElement | null, e.key);
            scanBurst = { ...scanBurst, at, until: at + SCANNER_LEFTOVER_MS };
            dropUnsentNotice();
            watchUnsentBurst();
        }
        e.preventDefault();
        e.stopPropagation();
        return;
    }
    if (!BURST_KEEP_KEYS.has(e.key)) dropUnsentNotice();
    const idle = lastKeyDownAt === scanEndedAt ? Infinity : at - lastKeyDownAt;
    const alone = idle > SCANNER_UNSENT_NOTICE_MS;
    if (!BURST_KEEP_KEYS.has(e.key)) lastKeyDownAt = at;
    if (e.repeat) { settleHeldKeys(); return; }
    if (repeatsScanSuffix(e, at)) {
        scanEndedAt = at;
        e.preventDefault();
        e.stopPropagation();
        return;
    }
    if (!BURST_KEEP_KEYS.has(e.key)) scanEndedAt = -Infinity;
    if (scannerHoldScope() || burstStaysIn('window', at) || burstLostItsField(at)) {
        holdScannerKey(e, at, alone);
        return;
    }
    settleHeldKeys();
    const watched = scannerWatchScope();
    if (watched || burstStaysIn('watch', at)) {
        watchScannerKey(e, at, alone);
        if (!watched && scannerKeyChar(e)) e.preventDefault();
        return;
    }
    const own = burstField(at);
    const focused = fieldAmong([...SCANNER_FIELDS, ...SEARCH_FIELDS], e.target);
    if (e.key === 'Tab' || e.key === 'Enter') {
        const run = scanBurst;
        const ended = !e.shiftKey && suffixEndsScan(at);
        forgetScanBurst();
        if (!ended) return;
        scanEndedAt = at;
        if (!own) return;
        if (run.leftover && run.total >= SCANNER_SURE_CHARS) placeScan(run, run.text);
        if (!fieldValue(own).trim() || (e.key === 'Enter' && focused === own)) return;
        e.preventDefault();
        if (own === 'hwScannerInput') submitManualBarcode();
        else if (own === 'batchBarcodeInput') insertFieldText(own, '\n');
        return;
    }
    if (!own) forgetScanBurst();
    const target = own || focused || scannerCaptureField();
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
    const ownLetter = ch !== e.key && SEARCH_FIELDS.includes(target);
    const before = own ? scanBurst.before : field.value;
    const leftover = own ? scanBurst.leftover || (ownLetter && !runIsCode(scanBurst)) : ownLetter || (idle > SCANNER_LEFTOVER_MS && !!before);
    scanBurst = { ...nextBurst('page', ch, at, alone), until: at + SCANNER_LEFTOVER_MS, field: target, before, leftover };
    if (leftover && runIsCode(scanBurst)) {
        placeScan(scanBurst, scanBurst.text.slice(0, -1));
        scanBurst = { ...scanBurst, leftover: false };
    }
    watchUnsentBurst();
    if (focused === target) {
        if (ch !== e.key && (!ownLetter || runIsCode(scanBurst)) && insertFieldText(target, ch)) e.preventDefault();
        return;
    }
    if ((own || focusScannerField(target, field)) && insertFieldText(target, ch)) e.preventDefault();
}

export function noteScannerClick(e: Event): void {
    if (guardedRunIsScan()) refuseGuardedScan(true);
    guardedRun = null;
    const { path, count, total, sure, at, field } = scanBurst;
    const gap = Math.abs(Number(e.timeStamp) - at);
    const sending = count > 0 && gap <= SCANNER_SUFFIX_GAP_MS;
    if (!sending && (!sure || (path === 'page' && total >= SCANNER_SURE_CHARS))) forgetScanBurst();
    else if (field && path === 'page') {
        scanBurst = { ...scanBurst, leftover: true };
        if (sending && (count > 1 || gap <= SCANNER_KEY_GAP_MS) && !targetTakesText(e.target)) {
            e.preventDefault();
            e.stopPropagation();
        }
    }
    if (lastKeyDownAt !== scanEndedAt) lastKeyDownAt = -Infinity;
}

export function setupHardwareScanner() {
    dropHeldKeys();
    dropUnsentNotice();
    forgetScanBurst();
    guardedRun = null;
    lastKeyDownAt = -Infinity;
    scanEndedAt = -Infinity;
    document.addEventListener('keydown', noteScannerKeyDown, true);
    document.addEventListener('click', noteScannerClick, true);
    document.addEventListener('click', (e) => {
        const clickTarget = e.target as Element;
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
