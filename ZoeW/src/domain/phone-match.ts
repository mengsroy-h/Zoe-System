import { dataState } from '../core/state';
import { latinDigits } from '../core/text';
import { parseTimestampFromId } from './barcode';

export interface PhoneSuggestion {
    phone: string;
    packages: number;
    digits?: string;
    stamp?: number;
}

type PhoneMatch = Required<PhoneSuggestion>;

export const PHONE_SUGGEST_MAX = 12;

export const RECENT_PHONES_MAX = 300;

export function normalizePhoneDigits(value: unknown) {
    return latinDigits(typeof value === 'string' || typeof value === 'number' ? String(value) : '').replace(/[^0-9]/g, '');
}

export function phoneQueryDigits(query: string | null | undefined) {
    const typed = normalizePhoneDigits(query);
    const local = typed.replace(/^8550?/, '0');
    if (/^\s*\+/.test(query || '')) return local ? [local] : [];
    if (!typed) return [];
    return local === typed || local === '0' ? [typed] : [typed, local];
}

export function phoneHasDigits(phone: unknown, wanted: string[]) {
    const digits = normalizePhoneDigits(phone);
    return wanted.some((part) => digits.indexOf(part) !== -1);
}

export function collectPhoneSuggestions(rawQuery: string, limit?: number) {
    const wanted = phoneQueryDigits(rawQuery);
    const byPhone = new Map<string, PhoneMatch>();
    dataState.scanHistory.forEach((item) => {
        if (!item || !item.phone || item.phone === "គ្មានលេខ") return;
        const digits = normalizePhoneDigits(item.phone);
        if (!digits) return;
        if (wanted.length && !phoneHasDigits(digits, wanted)) return;
        const stamp = item.createdAt || parseTimestampFromId(item.id) || 0;
        const packages = (item.barcodes && item.barcodes.length) ? item.barcodes.length : 1;
        const found = byPhone.get(item.phone);
        if (found) {
            found.packages += packages;
            if (stamp > found.stamp) found.stamp = stamp;
        } else {
            byPhone.set(item.phone, { phone: item.phone, digits: digits, packages: packages, stamp: stamp });
        }
    });
    const rankOf = (digits: string) => {
        if (!wanted.length) return 1;
        if (wanted.some((part) => digits.endsWith(part))) return 0;
        if (wanted.some((part) => digits.startsWith(part))) return 1;
        return 2;
    };
    return Array.from(byPhone.values()).sort((a, b) => {
        const rankA = rankOf(a.digits);
        const rankB = rankOf(b.digits);
        if (rankA !== rankB) return rankA - rankB;
        return b.stamp - a.stamp;
    }).slice(0, limit || PHONE_SUGGEST_MAX);
}

export const PHONE_QUERY_PATTERN = /^[0-9+().\s-]+$/;
