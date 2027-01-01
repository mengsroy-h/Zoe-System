import { moneyCents, roundMoney } from '../core/money';

type MoneyShape = { text?: string; mark?: string; dot?: string; comma?: string; negative?: boolean };

export function sheetImportMoneyShape(value: unknown): MoneyShape | null {
    if (typeof value !== 'string') return null;
    let text = value.trim().replace(/[០-៩]/g, function (digit) { return String(digit.charCodeAt(0) - 0x17e0); });
    if (!text) return { text: '0', mark: '', negative: false };
    const excelText = /^="([^"]*)"$/.exec(text);
    if (excelText) text = (excelText[1] ?? '').trim();
    const currencyPrefix = /^(-?)(?:USD|\$)\s*/i.exec(text);
    text = currencyPrefix ? currencyPrefix[1] + text.slice(currencyPrefix[0].length) : text.replace(/\s*(?:USD|\$)$/i, '');
    text = text.trim();
    if (/[ \u00a0\u202f]/.test(text)) {
        if (!/^-?[0-9]{1,3}(?:[ \u00a0\u202f][0-9]{3})+(?:[.,][0-9]+)?$/.test(text)) return null;
        text = text.replace(/[ \u00a0\u202f]/g, '');
    }
    if (!/^-?(?:[0-9]+(?:[.,][0-9]*)*|[.,][0-9]+)$/.test(text)) return null;
    const negative = text.charAt(0) === '-';
    const body = negative ? text.slice(1) : text;
    if (!/[0-9]/.test(body)) return null;
    if (body.indexOf('-') !== -1) return null;
    const commas = body.split(',').length - 1;
    const dots = body.split('.').length - 1;
    let shape: MoneyShape | null = null;
    if (!commas && !dots) {
        shape = { text: body, mark: '' };
    } else if (!commas || !dots) {
        const sep = commas ? ',' : '.';
        const parts = body.split(sep);
        if (parts.length === 2) {
            const [whole = '', fraction = ''] = parts;
            if (/^[0-9]{1,3}$/.test(whole) && /^[0-9]{3}$/.test(fraction)) {
                shape = sep === '.'
                    ? { dot: whole + '.' + fraction, comma: whole + fraction }
                    : { dot: whole + fraction, comma: whole + '.' + fraction };
            } else {
                shape = { text: (whole || '0') + '.' + (fraction || '0'), mark: fraction ? sep : '' };
            }
        } else if (/^[0-9]{1,3}$/.test(parts[0] ?? '') && parts.slice(1).every(function (part) { return /^[0-9]{3}$/.test(part); })) {
            shape = { text: parts.join(''), mark: sep === '.' ? ',' : '.' };
        }
    } else {
        const decimal = body.lastIndexOf('.') > body.lastIndexOf(',') ? '.' : ',';
        const groups = body.slice(0, body.lastIndexOf(decimal)).split(decimal === '.' ? ',' : '.');
        const tail = body.slice(body.lastIndexOf(decimal) + 1);
        if (/^[0-9]{1,3}$/.test(groups[0] ?? '') && groups.slice(1).every(function (part) { return /^[0-9]{3}$/.test(part); }) && /^[0-9]*$/.test(tail)) {
            shape = { text: groups.join('') + '.' + (tail || '0'), mark: decimal };
        }
    }
    if (shape) shape.negative = negative;
    return shape;
}

function usableMoney(amount: number) {
    return Number.isSafeInteger(moneyCents(amount)) ? roundMoney(amount) : null;
}

export function sheetImportStrictMoney(value: unknown, decimalMark: string) {
    if (value === null || value === undefined || value === '') return 0;
    if (typeof value === 'number') return usableMoney(value);
    const shape = sheetImportMoneyShape(value);
    if (!shape) return null;
    let text = shape.text;
    if (text === undefined) text = decimalMark === '.' ? shape.dot : decimalMark === ',' ? shape.comma : undefined;
    if (text === undefined) return null;
    const amount = parseFloat(text);
    return usableMoney(shape.negative ? -amount : amount);
}
export function sheetImportMoneyDecimalMark(values: unknown[]) {
    let seen = '';
    for (let i = 0; i < values.length; i++) {
        if (typeof values[i] !== 'string' || values[i] === '') continue;
        const shape = sheetImportMoneyShape(values[i]);
        const mark = shape ? shape.mark as string : '';
        if (!mark) continue;
        if (seen && seen !== mark) return '';
        seen = mark;
    }
    return seen;
}
function detectDelimitedTextSeparator(text: string) {
    const sample = String(text).slice(0, 1024), candidates = [',', '\t', ';', '|'];
    const counts = [0, 0, 0, 0];
    let quoted = false;
    for (let i = 0; i < sample.length; i++) {
        const ch = sample.charAt(i);
        if (ch === '"') quoted = !quoted;
        else if (!quoted) {
            const at = candidates.indexOf(ch);
            if (at >= 0) counts[at] = (counts[at] ?? 0) + 1;
        }
    }
    let best = 0;
    for (let j = 1; j < candidates.length; j++) if ((counts[j] ?? 0) > (counts[best] ?? 0)) best = j;
    return candidates[best];
}

export function validateDelimitedTextQuotes(text: string, delimiterHint: string) {
    let body = String(text).replace(/^\uFEFF/, '');
    const hint = /^sep=([^\r\n])(\r\n|\r|\n)/i.exec(body);
    let delimiter = hint ? hint[1] : delimiterHint;
    if (hint) body = body.slice(hint[0].length);
    if (!delimiter) delimiter = detectDelimitedTextSeparator(body);
    let quoted = false, fieldStart = true;
    for (let i = 0; i < body.length; i++) {
        const ch = body.charAt(i);
        if (quoted) {
            if (ch === '"' && body.charAt(i + 1) === '"') i++;
            else if (ch === '"') quoted = false;
        } else if (ch === '"' && fieldStart) {
            quoted = true;
            fieldStart = false;
        } else if (ch === delimiter || ch === '\r' || ch === '\n') fieldStart = true;
        else fieldStart = false;
    }
    if (quoted) throw new Error('CSV មានសញ្ញាដកស្រង់បើកដែលមិនទាន់បិទ — មិនទាន់សរសេរអ្វីទេ');
    return delimiter;
}

export function validateSheetImportDelimitedBytes(bytes: Uint8Array, filename: string): string | undefined {
    const container = (bytes[0] === 0x50 && bytes[1] === 0x4b) || (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0);
    if (container) return;
    const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
    const text = new TextDecoder(encoding).decode(bytes);
    if (!/^\s*</.test(text)) return validateDelimitedTextQuotes(text, /\.tsv$/i.test(filename || '') ? '\t' : '');
}
