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

const PHONE_NUMBER_SEPARATORS = /[/,;|\n]+/;

const SPACED_PHONE_MIN_DIGITS = 8;

function phoneNumbersOf(value: unknown): string[] {
    const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
    return text.split(PHONE_NUMBER_SEPARATORS).flatMap((part) => {
        const words = part.trim().split(/\s+/).map(normalizePhoneDigits);
        return words.length > 1 && words.every((digits) => digits.length >= SPACED_PHONE_MIN_DIGITS) ? words : [words.join('')];
    }).filter(Boolean);
}

export function phoneQueryDigits(query: string | null | undefined) {
    const numbers = (query || '').split(PHONE_NUMBER_SEPARATORS).flatMap((part) => {
        const international = /^\s*\+/.test(part);
        return phoneNumbersOf(part).map((typed) => {
            const local = typed.replace(/^8550?/, '0');
            return { typed: international ? local : typed, local: international || local !== '0' ? local : typed };
        });
    }).filter((number) => number.typed);
    if (!numbers.length) return [];
    const typed = numbers.map((number) => number.typed).join('/');
    const local = numbers.map((number) => number.local).join('/');
    return typed === local ? [typed] : [typed, local];
}

function everyPartIn(query: string, held: (part: string) => boolean) {
    return query.includes('/') ? query.split('/').every(held) : held(query);
}

export function phoneHasDigits(phone: unknown, wanted: string[]) {
    if (!wanted.length) return false;
    const joined = normalizePhoneDigits(phone);
    const possible = wanted.filter((query) => everyPartIn(query, (part) => joined.includes(part)));
    if (!possible.length) return false;
    const numbers = phoneNumbersOf(phone);
    return possible.some((query) => everyPartIn(query, (part) => numbers.some((digits) => digits.includes(part))));
}

function phoneMatchRank(phone: unknown, wanted: string[]) {
    if (!wanted.length) return 1;
    const numbers = phoneNumbersOf(phone), parts = wanted.flatMap((query) => query.split('/'));
    if (parts.some((part) => numbers.some((digits) => digits.endsWith(part)))) return 0;
    return parts.some((part) => numbers.some((digits) => digits.startsWith(part))) ? 1 : 2;
}

export function collectPhoneSuggestions(rawQuery: string, limit?: number) {
    const wanted = phoneQueryDigits(rawQuery);
    const byPhone = new Map<string, PhoneMatch>();
    dataState.scanHistory.forEach((item) => {
        if (!item || !item.phone || item.phone === "គ្មានលេខ") return;
        const digits = normalizePhoneDigits(item.phone);
        if (!digits) return;
        if (wanted.length && !phoneHasDigits(item.phone, wanted)) return;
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
    return Array.from(byPhone.values(), (match) => ({ match, rank: phoneMatchRank(match.phone, wanted) }))
        .sort((a, b) => a.rank - b.rank || b.match.stamp - a.match.stamp)
        .slice(0, limit || PHONE_SUGGEST_MAX).map(({ match }) => match);
}

export const PHONE_QUERY_PATTERN = /^[0-9+().\s-]+$/;
