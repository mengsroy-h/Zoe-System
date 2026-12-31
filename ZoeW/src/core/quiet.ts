const QUIET_KINDS_MAX = 200;
const QUIET_DETAIL_MAX_CHARS = 120;
const quietFailuresSeen = new Map<string, number>();

function quietFailureKind(error: unknown): string {
    if (error === null || typeof error !== 'object') return typeof error;
    const { name, code } = error as { name?: unknown; code?: unknown };
    const parts = [name, code].filter((part) => typeof part === 'string' || typeof part === 'number');
    if (error instanceof TypeError || error instanceof ReferenceError || error instanceof RangeError) parts.push(error.message);
    return parts.join(' ').slice(0, QUIET_DETAIL_MAX_CHARS) || 'object';
}

export function quietFailure(zone: string, error: unknown): void {
    const what = zone + ': ' + quietFailureKind(error);
    const count = (quietFailuresSeen.get(what) || 0) + 1;
    if (count === 1 && quietFailuresSeen.size >= QUIET_KINDS_MAX) quietFailuresSeen.clear();
    quietFailuresSeen.set(what, count);
    if ((count & (count - 1)) === 0) console.debug('[quiet] ' + what + ' ×' + count);
}

export function quietly(zone: string): (error: unknown) => void {
    return (error) => quietFailure(zone, error);
}

export function quietlyAs<T>(zone: string, value: T): (error: unknown) => T {
    return (error) => {
        quietFailure(zone, error);
        return value;
    };
}
