export const CENTS_PER_DOLLAR = 100;

const HALF_CENT_NEARNESS = 1e-4;

const FAST_CENTS_LIMIT = 1e10;

function decimalCents(amount: number): number {
    const [digits, exponent = '0'] = String(amount).split('e');
    return Math.round(Number(digits + 'e' + (Number(exponent) + 2)));
}

export function moneyCents(value: number): number {
    if (!Number.isFinite(value)) return value;
    const amount = Math.abs(value), scaled = amount * CENTS_PER_DOLLAR;
    const nearHalf = Math.abs(scaled - Math.floor(scaled) - 0.5) < HALF_CENT_NEARNESS;
    const cents = nearHalf || scaled > FAST_CENTS_LIMIT ? decimalCents(amount) : Math.round(scaled);
    return value < 0 && cents ? -cents : cents;
}

export function roundMoney(value: number): number {
    return moneyCents(value) / CENTS_PER_DOLLAR;
}
