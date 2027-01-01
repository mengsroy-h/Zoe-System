import { quietFailure } from '../core/quiet';
import { fieldsOf } from '../core/check';

type RawSetupLookup = { url?: unknown; enabled?: unknown; fastMode?: unknown; headerName?: unknown; phoneField?: unknown; codField?: unknown; dodField?: unknown; secretParam?: unknown; shop?: unknown; keyEnc?: unknown };
export type SetupLookupMetadata = { url: string; enabled: boolean; fastMode: boolean; headerName: string; phoneField: string; codField: string; dodField: string; secretParam?: 'key'; shop?: string };
export type SetupLookupSeal = { v: number; salt: string; iv: string; ct: string; iter: number };
type RawSetupSeal = { [Field in keyof SetupLookupSeal]?: unknown } | null | undefined;
type SetupLookupFields = Record<'phoneField' | 'codField' | 'dodField', string>;

export function lookupSetupSecretName(name: unknown) {
    const text = String(name);
    if (/token|secret|password|passwd|passphrase|passcode|credential|signature|apikey|accesskey|privatekey|bearer|authorization/.test(text.toLowerCase())) return true;
    const words = text.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9]+/);
    return words.some((word) => /^(?:key|pin|pass|pwd|otp|sig|auth|jwt|hmac|session|cookie)$/.test(word));
}

function lookupSetupMetadata(value: RawSetupLookup | null | undefined): SetupLookupMetadata {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('bad lookup');
    if ('headerValue' in value || 'code' in value || 'setupCode' in value) throw new Error('plaintext lookup');
    if (typeof value.url !== 'string' || value.url.length > 4096 || !value.url.includes('{barcode}')) throw new Error('bad lookup URL');
    const url = value.url.trim();
    const destination = new URL(url);
    if (destination.protocol !== 'https:' || destination.username || destination.password) throw new Error('bad lookup URL');
    if (Array.from(destination.searchParams.keys()).some((name) => lookupSetupSecretName(name))) throw new Error('secret in lookup URL');
    if (typeof value.enabled !== 'boolean' || typeof value.fastMode !== 'boolean') throw new Error('bad lookup flags');
    const headerName = typeof value.headerName === 'string' ? value.headerName.trim() : '';
    if (headerName.length > 128 || (headerName && !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(headerName))) throw new Error('bad lookup header');
    const fields = {} as SetupLookupFields;
    for (const name of ['phoneField', 'codField', 'dodField'] as const) {
        const field = value[name];
        if (typeof field !== 'string' || !field.trim() || field.length > 128) throw new Error('bad lookup field');
        fields[name] = field.trim();
    }
    const metadata: SetupLookupMetadata = { url, enabled: value.enabled, fastMode: value.fastMode, headerName, phoneField: fields['phoneField'], codField: fields['codField'], dodField: fields['dodField'] };
    if ('secretParam' in value) {
        if (value.secretParam !== 'key' || headerName || !/(^|\.)script\.google(usercontent)?\.com$/i.test(destination.hostname)) throw new Error('bad lookup secret');
        metadata.secretParam = 'key';
    }
    if ('shop' in value) {
        if (typeof value.shop !== 'string' || value.shop.length > 512) throw new Error('bad lookup shop');
        const target = new URL(value.shop);
        if (target.protocol !== 'https:' || target.username || target.password || target.search || target.pathname !== '/' ||
            !/^#[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(target.hash)) throw new Error('bad lookup shop');
        metadata.shop = target.origin + target.hash;
    }
    return metadata;
}

function lookupSetupAad(value: RawSetupLookup) {
    return new TextEncoder().encode('zoe-setup-lookup-v2\n' + JSON.stringify(lookupSetupMetadata(value)));
}

export function lookupSetupCodeText(code: unknown) {
    const text = String(code === null || code === undefined ? '' : code)
        .replace(/[\u17E0-\u17E9]/g, (digit) => String(digit.charCodeAt(0) - 0x17E0))
        .toUpperCase().replace(/[\s\u00AD\u200B-\u200D\u2060\u2010-\u2015\u2212-]+/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    return /^[0-9A-HJKMNP-TV-Z]{16}$/.test(text) ? text : '';
}

export function normalizeSetupLookup(value: unknown): SetupLookupMetadata & { keyEnc: SetupLookupSeal } {
    const metadata = lookupSetupMetadata(value as RawSetupLookup | null | undefined);
    const sealed = fieldsOf(value).keyEnc as RawSetupSeal;
    if (!sealed || sealed.v !== 2 || sealed.iter !== 300000) throw new Error('bad lookup encryption');
    for (const [name, length] of [['salt', 16], ['iv', 12], ['ct', 0]] as const) {
        const encoded = sealed[name];
        if (typeof encoded !== 'string' || encoded.length > 5500 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error('bad lookup encryption');
        const decoded = atob(encoded);
        if (length ? decoded.length !== length : decoded.length < 16 || decoded.length > 4112) throw new Error('bad lookup encryption');
    }
    return Object.assign(metadata, { keyEnc: { v: sealed.v, salt: sealed.salt, iv: sealed.iv, ct: sealed.ct, iter: sealed.iter } as SetupLookupSeal });
}

export async function decryptSetupLookup(value: unknown, code: unknown) {
    code = lookupSetupCodeText(code);
    if (!code) throw new Error('bad lookup code');
    const normalized = normalizeSetupLookup(value);
    const bytes = (encoded: string) => Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const sealed = normalized.keyEnc;
    const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(code)), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(sealed.salt), iterations: sealed.iter }, material, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(sealed.iv), additionalData: lookupSetupAad(normalized) }, key, bytes(sealed.ct));
    return new TextDecoder().decode(plaintext);
}

export function lookupUrlWithKey(url: string, key: string) {
    const hashAt = url.indexOf('#');
    const head = hashAt === -1 ? url : url.slice(0, hashAt);
    const encoded = encodeURIComponent(key).replace(/[!'()*~]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
    return head + (head.includes('?') ? '&' : '?') + 'key=' + encoded + (hashAt === -1 ? '' : url.slice(hashAt));
}

export function lookupUrlSecretParams(url: unknown) {
    const raw = String(url || '');
    const queryAt = raw.indexOf('?');
    if (queryAt === -1) return [];
    const hashAt = raw.indexOf('#', queryAt);
    return raw.slice(queryAt + 1, hashAt === -1 ? raw.length : hashAt).split('&').map((pair) => {
        const [name = ''] = pair.split('=');
        try { return decodeURIComponent(name.replace(/\+/g, ' ')); } catch (e) { return name; }
    }).filter((name) => name && lookupSetupSecretName(name));
}

export function lookupUrlSplitKey(url: unknown) {
    const raw = String(url || '');
    const found = /([?&])key=([^&#]*)/.exec(raw);
    if (!found) return { url: raw, secret: '' };
    let secret = found[2] ?? '';
    try { secret = decodeURIComponent(secret.replace(/\+/g, ' ')); } catch (e) { quietFailure('setup-lookup', e); }
    const after = raw.slice(found.index + found[0].length);
    const rest = found[1] === '?' && after.startsWith('&') ? '?' + after.slice(1) : after;
    return { url: raw.slice(0, found.index) + rest, secret };
}
