export const PHONE_VIEW_TAIL_DIGITS = 4;

export function phoneViewParts(phone: string): { head: string; tail: string } {
    const text = String(phone || '');
    const tail = text.slice(-PHONE_VIEW_TAIL_DIGITS);
    if (text.length <= PHONE_VIEW_TAIL_DIGITS || !/^[0-9]+$/.test(tail)) return { head: text, tail: '' };
    return { head: text.slice(0, -PHONE_VIEW_TAIL_DIGITS), tail };
}

export function phoneViewMoneyText(entry: { cod: number; dod: number }): string {
    const parts = [];
    if (entry.cod > 0) parts.push('COD $' + entry.cod.toFixed(2));
    if (entry.dod > 0) parts.push('DOD $' + entry.dod.toFixed(2));
    return parts.join(' · ');
}
