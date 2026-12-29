export function elapsedSince(mark: number | null | undefined) {
    if (!mark) return Infinity;
    const delta = Date.now() - mark;
    return delta >= 0 ? delta : Infinity;
}
