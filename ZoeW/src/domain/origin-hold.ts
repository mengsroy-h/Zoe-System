import { ABANDON_AGE_MS } from '../features/session';
import { canonicalBarcodeRegistryKey } from './barcode-key';

export const ORIGIN_TEXT_MAX = 64;

const ORIGIN_CONTROL_RE = /[\u0000-\u001F\u007F]/g;
const ORIGIN_INVISIBLE_RE = /[\u00AD\u200B-\u200F\u2060\uFEFF]/g;

export function originText(raw) {
    if (typeof raw !== 'string') return '';
    return raw.normalize('NFC').replace(ORIGIN_INVISIBLE_RE, '').replace(ORIGIN_CONTROL_RE, ' ').replace(/\s+/g, ' ').trim().slice(0, ORIGIN_TEXT_MAX).trim();
}

export const CHINA_HOLD_MS = 10 * 24 * 60 * 60 * 1000;
export const VIETNAM_HOLD_MS = 7 * 24 * 60 * 60 * 1000;

export const ORIGIN_COUNTRIES = [
    { site: 'ZTO ឃ្លាំងក្វាងចូវអន្តរជាតិ', flag: '🇨🇳', name: 'ចិន', holdMs: CHINA_HOLD_MS, keywords: ['taobao', 'guangzhou', 'ក្វាងចូវ', '广州'] as string[] },
    { site: 'Shopee SHPE', flag: '🇻🇳', name: 'វៀតណាម', holdMs: VIETNAM_HOLD_MS, keywords: [] as string[] }
];

export function originCountry(raw) {
    const key = originText(raw).toLowerCase();
    if (!key) return null;
    const exact = ORIGIN_COUNTRIES.find((c) => c.site.toLowerCase() === key);
    if (exact) return exact;
    const compact = key.replace(/\s+/g, '');
    return ORIGIN_COUNTRIES.find((c) => c.keywords.some((word) => compact.includes(word))) || null;
}

export function originHoldMs(raw) {
    if (!originText(raw)) return ABANDON_AGE_MS;
    const country = originCountry(raw);
    return country ? country.holdMs : Infinity;
}

export function itemStoredOrigin(item, code) {
    if (!item || !item.origins || typeof item.origins !== 'object' || Array.isArray(item.origins)) return '';
    const key = canonicalBarcodeRegistryKey(code);
    return key ? originText(item.origins[key]) : '';
}
