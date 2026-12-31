export const CODE128_PATTERNS = [
    '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312',
    '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222',
    '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131',
    '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321',
    '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
    '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121',
    '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321',
    '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224',
    '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114',
    '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
    '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112',
    '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113',
    '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412',
    '211214', '211232', '2331112'
];

export const CODE128_START_B = 104;
export const CODE128_START_C = 105;
export const CODE128_STOP = 106;
export const CODE128_QUIET = 10;

export function code128Values(text: unknown) {
    const raw = String(text == null ? '' : text);
    if (!raw) return null;
    if (/^[0-9]+$/.test(raw) && raw.length % 2 === 0) {
        const digits = [CODE128_START_C];
        for (let i = 0; i < raw.length; i += 2) digits.push(parseInt(raw.substr(i, 2), 10));
        return digits;
    }
    const chars = [CODE128_START_B];
    for (let i = 0; i < raw.length; i++) {
        const c = raw.charCodeAt(i);
        if (c < 32 || c > 126) return null;
        chars.push(c - 32);
    }
    return chars;
}

export function code128Bars(text: unknown) {
    const values = code128Values(text);
    if (!values) return null;
    const sum = values.reduce((total, value, i) => total + value * Math.max(1, i), 0);
    const seq = values.concat([sum % 103, CODE128_STOP]);
    let widths = '';
    for (const value of seq) widths += CODE128_PATTERNS[value] ?? '';
    const bars = [];
    let x = CODE128_QUIET;
    let isBar = true;
    for (let i = 0; i < widths.length; i++) {
        const w = parseInt(widths.charAt(i), 10);
        if (isBar) bars.push([x, w]);
        x += w;
        isBar = !isBar;
    }
    return { bars: bars, width: x + CODE128_QUIET };
}
