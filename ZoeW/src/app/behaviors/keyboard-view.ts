import { must } from '../../core/check';
import { uiState } from '../../core/state';
import { isNativeAndroid } from '../../platform/native';
import { elementTarget, htmlTarget } from '../../ui/dom-target';
import { elementOf, setElementScrollTop, visualViewportKeyboardInset } from '../refs';
import { KEYBOARD_MIN_INSET_PX } from './chrome-autohide';
import { usesIOSPanelHandoff } from './panels';
import type { ModalKeyboardFit } from '../../core/state';
import type { RefName } from '../refs';

export const MODAL_FIELD_MARGIN_PX = 12;
export const MODAL_KEYBOARD_GAP_PX = 8;
export const PAGE_TAP_FIELDS: readonly RefName[] = ['hwScannerInput'];
export const MODAL_TAP_TYPES = new Set(['text', 'tel', 'number', 'password', 'email', 'search', 'url', 'textarea']);
const PICKER_INPUT_TYPES = new Set(['date', 'time', 'datetime-local', 'month', 'week']);

export interface ModalNaturalBox {
    top: number;
    height: number;
    pad: number;
    cap: number;
    safe?: number;
}

export function keyboardVisibleViewport(): { top: number; height: number } | null {
    const vv = window.visualViewport;
    if (!vv || uiState.keyboardOpen) return null;
    const layout = window.innerHeight;
    const height = Math.round(vv.height);
    if (!Number.isFinite(layout) || !Number.isFinite(height) || height <= 0) return null;
    if (visualViewportKeyboardInset() < KEYBOARD_MIN_INSET_PX) return null;
    const offset = Math.round(vv.offsetTop);
    const top = Number.isFinite(offset) ? Math.min(Math.max(0, offset), layout - height) : 0;
    return { top, height };
}

export function softKeyboardShown(): boolean {
    return uiState.keyboardOpen || keyboardVisibleViewport() !== null;
}

export function modalKeyboardViewport(): { top: number; height: number } | null {
    if (!uiState.isModalOpen) return null;
    const view = keyboardVisibleViewport();
    if (view || !isNativeAndroid() || !uiState.keyboardOpen) return view;
    const top = Math.round(window.visualViewport?.offsetTop ?? 0);
    const height = Math.round(window.innerHeight);
    return Number.isFinite(top) && top > 0 && Number.isFinite(height) && height > 0 ? { top, height } : null;
}

export function visibleViewportHeight(): number {
    const vv = window.visualViewport;
    const layout = Math.round(window.innerHeight);
    if (!vv) return layout;
    const height = Math.round(vv.height * (vv.scale > 1 ? vv.scale : 1));
    return Number.isFinite(height) && height > 0 ? Math.min(height, layout) : layout;
}

export function modalKeyboardFitFor(box: ModalNaturalBox, view: { top: number; height: number }): Omit<ModalKeyboardFit, 'id'> | null {
    const pan = view.top;
    const line = pan + view.height - MODAL_KEYBOARD_GAP_PX;
    let top = box.top + pan;
    if (pan === 0 && top + box.height <= line) return null;
    const ceil = pan + Math.max(box.pad, (box.safe || 0) + MODAL_KEYBOARD_GAP_PX);
    if (top + box.height > line) top = Math.max(ceil, line - box.height);
    top = Math.round(top);
    const max = Math.max(0, Math.floor(Math.min(box.cap, line - top)));
    return { top, max, shift: Math.round(top - box.pad) };
}

export function modalKeyboardHoldFitFor(box: ModalNaturalBox, view: { top: number; height: number }, layout: number): Omit<ModalKeyboardFit, 'id'> {
    const pad = Number.isFinite(box.pad) ? Math.max(0, box.pad) : 0;
    const scale = layout > 0 && Number.isFinite(layout) ? Math.min(1, view.height / layout) : 1;
    const room = Math.max(0, view.height - 2 * pad);
    const cap = Math.min(Number.isFinite(box.cap) && box.cap > 0 ? box.cap * scale : Infinity, room);
    const height = Number.isFinite(box.height) ? Math.min(Math.max(0, box.height), cap) : cap;
    const top = Math.round(view.top + pad + (room - height) / 2);
    return { top, max: Math.max(0, Math.floor(cap)), shift: Math.round(top - pad), hold: true };
}

function scrollsY(node: Element): boolean {
    if (!(node.scrollHeight - node.clientHeight > 1)) return false;
    const overflowY = window.getComputedStyle(node).overflowY;
    return overflowY === 'auto' || overflowY === 'scroll';
}

function focusedModalField(): HTMLElement | null {
    const el = htmlTarget(document.activeElement);
    if (!el || el === document.body || typeof el.closest !== 'function') return null;
    return el.closest('.modal') ? el : null;
}

function stickyFootTop(node: Element, field: Element, box: DOMRect): number {
    let edge = box.bottom;
    for (const child of Array.from(node.children)) {
        if (child.contains(field) || window.getComputedStyle(child).position !== 'sticky') continue;
        const r = child.getBoundingClientRect();
        if (r.height > 0 && r.top > box.top && r.bottom >= box.bottom - 1) edge = Math.min(edge, r.top);
    }
    return edge;
}

export function revealFocusedModalField(): void {
    const field = focusedModalField();
    if (field) revealUpTo(field, field.closest('.modal'));
}

export function revealUpTo(field: HTMLElement, end: Element | null): void {
    for (let node = field.parentElement; node && node !== end; node = node.parentElement) {
        if (!scrollsY(node)) continue;
        const box = node.getBoundingClientRect();
        const rect = field.getBoundingClientRect();
        const end = stickyFootTop(node, field, box);
        const margin = Math.min(MODAL_FIELD_MARGIN_PX, Math.max(0, (end - box.top - rect.height) / 2));
        const top = box.top + margin;
        const bottom = end - margin;
        let delta = rect.bottom > bottom ? rect.bottom - bottom : 0;
        if (rect.top - delta < top) delta = rect.top - top;
        if (delta) setElementScrollTop(node, node.scrollTop + delta);
    }
}

export function modalContentOf(modal: HTMLElement): HTMLElement | null {
    for (const child of Array.from(modal.children)) {
        if (child.matches('.modal-content')) return child as HTMLElement;
    }
    return null;
}

export function naturalBoxOf(modal: HTMLElement, content: HTMLElement): ModalNaturalBox {
    const box = modal.getBoundingClientRect();
    const cap = parseFloat(window.getComputedStyle(content).maxHeight);
    const style = window.getComputedStyle(modal);
    const pad = parseFloat(style.paddingTop);
    const safe = parseFloat(style.getPropertyValue('--modal-safe-top'));
    const top = content.offsetParent === modal ? box.top + content.offsetTop : content.getBoundingClientRect().top;
    return {
        top,
        height: content.offsetHeight,
        pad: Number.isFinite(pad) ? pad : 0,
        cap: Number.isFinite(cap) && cap > 0 ? cap : Infinity,
        safe: Number.isFinite(safe) && safe > 0 ? safe : 0
    };
}

export function setModalKeyboardFit(next: ModalKeyboardFit | null): boolean {
    const now = uiState.modalKeyboardFit;
    if (!now && !next) return false;
    if (now && next && now.id === next.id && now.top === next.top && now.max === next.max && now.shift === next.shift && !!now.hold === !!next.hold) return false;
    uiState.modalKeyboardFit = next;
    return true;
}

export function viewForInset(inset: number, top: number): { top: number; height: number } {
    const layout = Math.round(window.innerHeight);
    const height = Math.max(0, layout - Math.round(inset));
    return { top: Math.min(Math.max(0, top), Math.max(0, layout - height)), height };
}

export function iosTapFieldOf(target: EventTarget | null): HTMLElement | null {
    const node = elementTarget(target);
    if (!node || typeof node.closest !== 'function' || !usesIOSPanelHandoff()) return null;
    const label = node.closest('label');
    for (const name of PAGE_TAP_FIELDS) {
        const field = elementOf(name);
        if (!field || node === field) continue;
        if (label && label.htmlFor && label.htmlFor === field.id) return field;
        const icon = node.closest('.icon');
        if (icon && field.parentElement && icon.parentElement === field.parentElement) return field;
    }
    const modal = label && label.htmlFor ? label.closest('.modal') : null;
    const control = modal ? must(label, 'label').control : null;
    return control && control !== node && must(modal, 'modal').contains(control) ? control : null;
}

export function fieldCardOf(field: HTMLInputElement): Element | null {
    const label = field.labels && field.labels.length ? field.labels[0] : null;
    let card: Element | null = label ? field.parentElement : null;
    while (card && label && !card.contains(label)) card = card.parentElement;
    return card;
}

export function translateYOf(transform: string): number {
    const m = /^matrix(3d)?\(([^)]*)\)$/.exec(transform);
    if (!m) return 0;
    const parts = (m[2] ?? '').split(',').map((v) => parseFloat(v));
    const shift = m[1] ? parts[13] : parts[5];
    return shift !== undefined && Number.isFinite(shift) ? shift : 0;
}

export function sameNode(a: EventTarget | null, b: Node): boolean {
    return a === b || (!!a && typeof (a as Node).isSameNode === 'function' && (a as Node).isSameNode(b));
}

export function textEntryField(target: EventTarget | null): HTMLElement | null {
    const el = target as HTMLInputElement | null;
    if (!el || typeof el.closest !== 'function' || (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA')) return null;
    return MODAL_TAP_TYPES.has(String(el.type || '').toLowerCase()) && !el.disabled && !el.readOnly ? el : null;
}

export function inputViewField(target: EventTarget | null): HTMLElement | null {
    const text = textEntryField(target);
    if (text) return text;
    const el = target as HTMLInputElement | HTMLSelectElement | null;
    if (!el || typeof el.closest !== 'function') return null;
    if (el.tagName === 'SELECT') return el;
    return el.tagName === 'INPUT' && PICKER_INPUT_TYPES.has(String(el.type || '').toLowerCase()) && !(el as HTMLInputElement).readOnly ? el : null;
}
