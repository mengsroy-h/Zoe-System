export function elementTarget(target: unknown): Element | null {
    return target instanceof Element ? target : null;
}

export function htmlTarget(target: unknown): HTMLElement | null {
    return target instanceof HTMLElement ? target : null;
}

export function nodeTarget(target: unknown): Node | null {
    return target instanceof Node ? target : null;
}
