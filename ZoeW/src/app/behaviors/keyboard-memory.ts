import { fieldsOf } from '../../core/check';
import { appLocalStore, safeStoreGet, safeStoreSet } from '../../core/storage';
import { KEYBOARD_INSET_KEY } from '../../core/storage-keys';
import { KEYBOARD_MIN_INSET_PX } from './chrome-autohide';

export const KEYBOARD_MEMORY_MAX = 24;
let keyboardMemory: Record<string, number> | null = null;

export function keyboardKind(el: Element | null): string {
    const field = el as HTMLInputElement | null;
    if (!field || (field.tagName !== 'INPUT' && field.tagName !== 'TEXTAREA')) return '';
    const mode = String(field.getAttribute('inputmode') || '').toLowerCase();
    if (mode) return mode;
    const type = String(field.type || '').toLowerCase();
    return type === 'tel' || type === 'number' || type === 'email' || type === 'url' ? type : 'text';
}

export function keyboardScreenKey(): string {
    return Math.round(window.innerWidth) + 'x' + Math.round(window.innerHeight) + '|';
}

export function loadKeyboardMemory(): Record<string, number> {
    if (keyboardMemory) return keyboardMemory;
    let parsed: unknown;
    try { parsed = JSON.parse(safeStoreGet(appLocalStore, KEYBOARD_INSET_KEY) || 'null'); } catch { parsed = null; }
    const memory: Record<string, number> = {};
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const key of Object.keys(parsed as Record<string, unknown>).slice(-KEYBOARD_MEMORY_MAX)) {
            const inset = Number(fieldsOf(parsed)[key]);
            if (key.length <= 48 && Number.isFinite(inset) && inset >= KEYBOARD_MIN_INSET_PX && inset <= 4000) memory[key] = Math.round(inset);
        }
    }
    keyboardMemory = memory;
    return memory;
}

export function rememberKeyboardInset(screen: string, inset: number): void {
    const kind = keyboardKind(document.activeElement);
    if (!kind) return;
    const memory = loadKeyboardMemory();
    const key = screen + kind;
    if (memory[key] === inset) return;
    delete memory[key];
    memory[key] = inset;
    const keys = Object.keys(memory);
    for (const old of keys.slice(0, Math.max(0, keys.length - KEYBOARD_MEMORY_MAX))) delete memory[old];
    safeStoreSet(appLocalStore, KEYBOARD_INSET_KEY, JSON.stringify(memory));
}

export function rememberedKeyboardInset(el: Element): number {
    const memory = loadKeyboardMemory();
    const screen = keyboardScreenKey();
    const exact = memory[screen + keyboardKind(el)];
    if (exact) return exact;
    let widest = 0;
    for (const [key, size] of Object.entries(memory)) {
        if (key.startsWith(screen) && size > widest) widest = size;
    }
    return widest;
}

export function forgetKeyboardMemory(): void {
    keyboardMemory = null;
}
