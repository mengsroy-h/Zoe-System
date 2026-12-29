import { commitNow } from './flush';
import { quietFailure } from '../core/quiet';

export const REF_NAMES = [
    'activationKeyInput',
    'appLockPinInput',
    'appLockForgetBackBtn',
    'askCancelBtn',
    'appPages',
    'batchBarcodeInput',
    'changePinConfirmInput',
    'changePinNewInput',
    'configQrImageInput',
    'configQrVideo',
    'confirmSecurityPinInput',
    'customDateInput',
    'customerDataTableSearchInput',
    'customLockerInput',
    'dataMainSection',
    'dataSearchCard',
    'dataSideSection',
    'deletedSearchInput',
    'editBcCodInput',
    'editBcDodInput',
    'editPhoneInput',
    'entryListSearchInput',
    'entryMainSection',
    'entrySideSection',
    'entryTableResponsive',
    'exchangeRateInput',
    'fileInput',
    'palmSignPhotoInput',
    'palmSignGalleryInput',
    'palmSignVideo',
    'firebaseConfigInput',
    'globalMoreMenu',
    'hwScannerInput',
    'lockerCountInput',
    'lockerListFilter',
    'lockerListSearchInput',
    'lockerPrefixInput',
    'lockerTableResponsive',
    'loginEmailInput',
    'loginPasswordInput',
    'lookupApiCodFieldInput',
    'lookupApiDodFieldInput',
    'lookupApiEnabledCheckbox',
    'lookupApiFastModeCheckbox',
    'lookupApiHeaderNameInput',
    'lookupApiHeaderValueInput',
    'lookupApiPhoneFieldInput',
    'lookupApiUrlInput',
    'ztoPalmUsernameInput',
    'ztoPalmPasswordInput',
    'ztoPalmProxyKeyInput',
    'manualCodChangeInput',
    'manualCountChangeInput',
    'manualDateInput',
    'manualDodChangeInput',
    'modalCodInput',
    'modalDodInput',
    'modalLockerInput',
    'modalPhoneInput',
    'navbar',
    'newSecurityPinInput',
    'notifyDrawer',
    'pageData',
    'pageEntry',
    'pageTabBar',
    'phoneSuggestBox',
    'ptrIndicator',
    'registerInviteInput',
    'registerPasswordConfirmInput',
    'registerPasswordInput',
    'registerUsernameInput',
    'rememberMeCheckbox',
    'rememberPasswordCheckbox',
    'resetCodeInput',
    'resetPasswordConfirmInput',
    'resetPasswordInput',
    'resetUsernameInput',
    'safeAreaProbe',
    'sbDomainInput',
    'sbKeyInput',
    'sbUrlInput',
    'searchPhoneInput',
    'securityPinInput',
    'setupLinkInput',
    'setupLookupCodeInput',
    'sheetApiKeyInput',
    'siApiPasswordInput',
    'siApiUrlInput',
    'siFileInput',
    'siHeaderRowInput',
    'siModeSel',
    'sideDrawer',
    'tableResponsive',
    'video',
    'videoContainer',
    'zoomSlider',
    'ztoListSyncFrom',
    'ztoListSyncTo',
] as const;

export type RefName = (typeof REF_NAMES)[number];

const elements = new Map<string, HTMLElement>();
const binders = new Map<string, (el: HTMLElement | null) => void>();

export function refTo(name: RefName): (el: HTMLElement | null) => void {
    let bind = binders.get(name);
    if (!bind) {
        bind = (el: HTMLElement | null) => {
            if (el) elements.set(name, el);
            else elements.delete(name);
        };
        binders.set(name, bind);
    }
    return bind;
}

const nativeBinders = new Map<string, (el: HTMLElement | null) => void>();

export function refWithNative(name: RefName, type: string, handler: (event: Event) => void): (el: HTMLElement | null) => void {
    const key = name + '|' + type;
    let bind = nativeBinders.get(key);
    if (!bind) {
        const base = refTo(name);
        let attached: HTMLElement | null = null;
        const listener = (event: Event) => handler(event);
        bind = (el: HTMLElement | null) => {
            if (attached && attached !== el) attached.removeEventListener(type, listener);
            if (el && attached !== el) el.addEventListener(type, listener);
            attached = el;
            base(el);
        };
        nativeBinders.set(key, bind);
    }
    return bind;
}

export function elementOf<T extends HTMLElement = HTMLElement>(name: RefName): T | null {
    return (elements.get(name) as T | undefined) ?? null;
}

type FieldEl = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

function field(name: RefName): FieldEl | null {
    return elementOf<FieldEl>(name);
}

export function fieldValue(name: RefName): string {
    const el = field(name);
    return el ? el.value : '';
}

export function fieldHasBadInput(name: RefName): boolean {
    const el = field(name);
    return !!(el && el.validity && el.validity.badInput);
}

export function setFieldValue(name: RefName, value: string): void {
    const el = field(name);
    if (el) el.value = value;
}

export function typeIntoElement(target: Element | null, text: string): boolean {
    const el = target as HTMLInputElement | null;
    if (!el || !text || !el.isConnected || !fieldTakesText(el)) return false;
    if (document.activeElement === el) {
        let typed: boolean;
        try { typed = document.execCommand('insertText', false, text); } catch { typed = false; }
        if (typed) return true;
    }
    let ranged = false;
    try {
        const end = el.value.length;
        const from = typeof el.selectionStart === 'number' ? el.selectionStart : end;
        const to = typeof el.selectionEnd === 'number' ? el.selectionEnd : from;
        el.setRangeText(text, from, to, 'end');
        ranged = true;
    } catch (e) { quietFailure('refs', e); }
    if (!ranged) {
        try { el.value += text; } catch { return false; }
    }
    try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { quietFailure('refs', e); }
    return true;
}

function putNativeValue(el: HTMLElement, value: string): void {
    const owner = el.tagName === 'SELECT' ? HTMLSelectElement : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement;
    (Object.getOwnPropertyDescriptor(owner.prototype, 'value') as { set(this: HTMLElement, value: string): void }).set.call(el, value);
}

export function untypeFromElement(target: Element | null, typedValue: string, previous: string): boolean {
    const el = target as HTMLInputElement | null;
    if (!el || !el.isConnected || !fieldTakesText(el) || el.value !== typedValue) return false;
    try { putNativeValue(el, previous); } catch { return false; }
    try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { quietFailure('refs', e); }
    return true;
}

export function insertFieldText(name: RefName, text: string): boolean {
    return typeIntoElement(elementOf(name), text);
}

function caretToEnd(el: HTMLInputElement): void {
    if (typeof el.setSelectionRange !== 'function' || typeof el.value !== 'string') return;
    try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) { quietFailure('refs', e); }
}

export function replaceFieldText(name: RefName, text: string): void {
    const el = elementOf<HTMLInputElement>(name);
    if (!el) return;
    const changed = el.value !== text;
    if (changed) setFieldValue(name, text);
    if (document.activeElement === el && el.selectionStart !== text.length) caretToEnd(el);
    if (!changed) return;
    try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { quietFailure('refs', e); }
}

export function fieldChecked(name: RefName): boolean {
    const el = field(name) as HTMLInputElement | null;
    return !!(el && el.checked);
}

export function setFieldChecked(name: RefName, checked: boolean): void {
    const el = field(name) as HTMLInputElement | null;
    if (el) el.checked = checked;
}

export function focusField(name: RefName, options?: FocusOptions): void {
    commitNow();
    const el = elementOf(name);
    if (!el) return;
    const opts = typeof el.closest === 'function' && el.closest('.modal') ? Object.assign({}, options, { preventScroll: true }) : options;
    el.focus(opts);
    if (document.activeElement !== el && el.offsetParent === null) {
        setTimeout(() => { if (el.isConnected) el.focus(opts); }, 0);
    }
}

export function focusFieldSoon(name: RefName, delayMs: number, wanted: () => boolean): void {
    const before = document.activeElement;
    setTimeout(() => {
        const chosenByPerson = document.activeElement !== before && activeElementIsTextField() && activeElementIsInModal();
        if (!chosenByPerson && wanted()) focusField(name);
    }, delayMs);
}

export function focusElementWithoutScroll(el: HTMLElement): boolean {
    if (document.activeElement !== el) caretToEnd(el as HTMLInputElement);
    el.focus({ preventScroll: true });
    return document.activeElement === el;
}

export function refreshFieldCaret(el: HTMLElement): void {
    const field = el as HTMLInputElement;
    if (typeof field.setSelectionRange !== 'function' || field.selectionStart === null || field.selectionEnd === null) return;
    try { field.setSelectionRange(field.selectionStart, field.selectionEnd, field.selectionDirection || undefined); } catch (e) { quietFailure('refs', e); }
}

export function visualViewportKeyboardInset(): number {
    const vv = window.visualViewport;
    if (!vv) return 0;
    const scale = vv.scale > 1 ? vv.scale : 1;
    const height = Math.round(vv.height * scale);
    const layout = window.innerHeight;
    if (!Number.isFinite(layout) || !Number.isFinite(height) || height <= 0) return 0;
    return layout - height;
}

export function resetVisualViewportPan(): boolean {
    const vv = window.visualViewport;
    const root = document.documentElement;
    if (!vv || !(vv.offsetTop > 0) || !root || typeof root.scrollIntoView !== 'function') return false;
    try { root.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' }); } catch { return false; }
    return true;
}

export function focusFieldAsIs(name: RefName): void {
    const el = elementOf(name);
    if (el) el.focus();
}

export function openFilePicker(name: RefName): void {
    const el = elementOf(name);
    if (el) pressElement(el);
}

export function pressElement(el: HTMLElement): void {
    el.click();
}

export function isFieldFocused(name: RefName): boolean {
    const el = elementOf(name);
    return !!el && document.activeElement === el;
}

export function activeElementIsTextField(): boolean {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

const TEXT_ENTRY_TYPES = new Set(['', 'text', 'search', 'tel', 'number', 'email', 'url', 'password']);
const VALUE_PICKER_TYPES = new Set(['date', 'time', 'datetime-local', 'month', 'week']);

function fieldTakesText(el: HTMLInputElement): boolean {
    if (el.disabled || el.readOnly) return false;
    if (el.tagName === 'TEXTAREA') return true;
    return el.tagName === 'INPUT' && TEXT_ENTRY_TYPES.has(String(el.type || '').toLowerCase());
}

export function targetTakesText(target: EventTarget | null): boolean {
    return !!target && fieldTakesText(target as HTMLInputElement);
}

export function activeElementTakesText(): boolean {
    const el = document.activeElement as HTMLInputElement | null;
    if (!el || el.disabled || el.readOnly) return false;
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') return fieldTakesText(el);
    return !!el.isContentEditable;
}

export function activeElementPicksValue(): boolean {
    const el = document.activeElement as HTMLInputElement | null;
    if (!el || el.disabled) return false;
    return el.tagName === 'SELECT' || (el.tagName === 'INPUT' && VALUE_PICKER_TYPES.has(String(el.type || '').toLowerCase()));
}

export interface PickedValue {
    el: HTMLInputElement | HTMLSelectElement;
    value: string;
}

export function pickedValue(): PickedValue | null {
    if (!activeElementPicksValue()) return null;
    const el = document.activeElement as HTMLInputElement | HTMLSelectElement;
    return { el, value: el.value };
}

export function restorePickedValue({ el, value }: PickedValue): void {
    if (!el.isConnected) return;
    const changed = el.value !== value;
    putNativeValue(el, value);
    if (!changed) return;
    for (const type of ['input', 'change']) el.dispatchEvent(new Event(type, { bubbles: true }));
}

export function pageTextIsSelected(): boolean {
    const selection = typeof window.getSelection === 'function' ? window.getSelection() : null;
    return !!selection && !selection.isCollapsed && String(selection).trim() !== '';
}

export function activeElementIsInModal(): boolean {
    const el = document.activeElement as HTMLElement | null;
    return !!el && typeof el.closest === 'function' && !!el.closest('.modal');
}

export function focusReturn(textToo: boolean): () => void {
    const el = document.activeElement as HTMLElement | null;
    const takesText = activeElementTakesText();
    return () => {
        if (!el || el === document.body || !el.isConnected || (takesText && !textToo) || activeElementTakesText()) return;
        focusElementWithoutScroll(el);
    };
}

export function blurActiveElement(): void {
    const el = document.activeElement as HTMLElement | null;
    if (el && typeof el.blur === 'function') el.blur();
}

export function rectOfElement(el: unknown): DOMRect | null {
    return el && typeof (el as HTMLElement).getBoundingClientRect === 'function'
        ? (el as HTMLElement).getBoundingClientRect() : null;
}

export function elementSize(name: RefName): { width: number; height: number } {
    commitNow();
    const el = elementOf(name);
    return el ? { width: el.offsetWidth, height: el.offsetHeight } : { width: 0, height: 0 };
}

const scriptScrollTops = new WeakMap<Element, number>();

export function takeScriptScrollTop(el: Element): number | undefined {
    const top = scriptScrollTops.get(el);
    if (top !== undefined) scriptScrollTops.delete(el);
    return top;
}

export function setScrollTop(name: RefName, top: number): void {
    commitNow();
    setElementScrollTop(elementOf(name), top);
}

export function setElementScrollTop(el: Element | null | undefined, top: number): void {
    if (!el) return;
    (el as HTMLElement).scrollTop = top;
    if (Number.isFinite(top)) scriptScrollTops.set(el, top);
}

export function scrollChildIntoView(name: RefName, index: number): void {
    commitNow();
    const el = elementOf(name);
    const child = el ? el.children[index] : null;
    if (child) child.scrollIntoView({ block: 'nearest' });
}

export function animateElement(el: Element | null | undefined, keyframes: Keyframe[], options: KeyframeAnimationOptions): Animation | null {
    if (!el || typeof (el as HTMLElement).animate !== 'function') return null;
    return (el as HTMLElement).animate(keyframes, options);
}

export function videoElement(name: 'video' | 'configQrVideo' | 'palmSignVideo'): HTMLVideoElement | null {
    return elementOf<HTMLVideoElement>(name);
}

export async function attachPalmSignStream(stream: MediaStream | null): Promise<void> {
    const video = videoElement('palmSignVideo');
    if (!video) return;
    video.srcObject = stream;
    if (stream) await video.play();
}
