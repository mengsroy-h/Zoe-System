import { roundMoney } from '../core/money';

export function parseParcelNumber(value: unknown): number {
    return parseFloat(`${value}`);
}

export const SCAN_MONEY_MAX = 100000;

export function lookupMoneyOf(value: unknown): number {
    const text = typeof value === 'string' ? value.trim() : value;
    if (text === null || text === undefined || text === '') return 0;
    const plain = typeof text === 'string' ? /^(?:\$\s*)?([0-9]+(?:\.[0-9]+)?)(?:\s*(?:\$|USD))?$/i.exec(text) : null;
    if (typeof text === 'string' ? !plain : typeof text !== 'number') return NaN;
    const n = roundMoney(Number(plain ? plain[1] : text));
    return Number.isFinite(n) && n >= 0 ? n + 0 : NaN;
}
