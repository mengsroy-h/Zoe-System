export const EXCHANGE_RATE_MIN = 4000;

export const EXCHANGE_RATE_MAX = 4200;

export const EXCHANGE_RATE_DEFAULT = 4100;

export function usableExchangeRate(value: unknown): number | null {
    const rate = typeof value === 'number' ? value : typeof value === 'string' && /^\s*[0-9]+\s*$/.test(value) ? Number(value) : NaN;
    return Number.isInteger(rate) && rate >= EXCHANGE_RATE_MIN && rate <= EXCHANGE_RATE_MAX ? rate : null;
}
