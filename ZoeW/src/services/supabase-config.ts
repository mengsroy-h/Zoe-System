import type { BackendConfig } from './backend-types';
import { quietFailure } from '../core/quiet';

type SupabaseConfigFields = { supabaseUrl?: string; supabaseKey?: string; loginDomain?: string };export const SB_LOGIN_DOMAIN_DEFAULT = 'users.zoew.invalid';

export const SB_CONFIG_KEYS = ['supabaseUrl', 'supabaseKey', 'loginDomain'];

export function isSupabaseConfig(cfg: unknown): cfg is BackendConfig & { supabaseUrl: string } {
    return !!cfg && typeof cfg === 'object' && typeof (cfg as SupabaseConfigFields).supabaseUrl === 'string' && (cfg as { supabaseUrl: string }).supabaseUrl.length > 0;
}

export function looksLikeSupabaseConfig(parsed: unknown): parsed is Record<string, unknown> {
    return !!parsed && typeof parsed === 'object' && !Array.isArray(parsed) && ('supabaseUrl' in parsed || 'supabaseKey' in parsed);
}

function jwtRole(key: unknown): string {
    const parts = String(key).split('.');
    if (parts.length !== 3) return '';
    try {
        const [, payload = ''] = parts;
        const b64 = payload.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((payload.length + 3) % 4);
        const claims = JSON.parse(atob(b64));
        return claims && typeof claims.role === 'string' ? claims.role : '';
    } catch (e) {
        return '';
    }
}

export function supabaseKeyIsSecret(key: unknown) {
    const text = String(key || '').trim();
    return /^sb_secret_/i.test(text) || jwtRole(text) === 'service_role';
}

export function supabaseUrlIsAllowed(url: unknown) {
    let parsed;
    try { parsed = new URL(String(url || '')); } catch (e) { return false; }
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return false;
    if (parsed.pathname !== '/' && parsed.pathname !== '') return false;
    if (parsed.protocol === 'https:') return true;
    return parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
}

export function canonicalServerUrl(raw: unknown) {
    const text = String(raw === null || raw === undefined ? '' : raw).trim();
    try {
        const url = new URL(text);
        if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password && !url.search && !url.hash
            && (url.pathname === '/' || url.pathname === '')) return url.origin;
    } catch (e) { quietFailure('supabase-config', e); }
    return text.replace(/\/+$/, '');
}

export function normalizeSupabaseConfig(parsed: Record<string, unknown>) {
    const config: Record<string, string> = {};
    const extras: string[] = [];
    Object.keys(parsed).forEach((key) => {
        const value = parsed[key];
        if (SB_CONFIG_KEYS.indexOf(key) === -1) {
            extras.push(key);
            return;
        }
        if (value === null || value === undefined || value === '') return;
        config[key] = String(value).trim();
    });
    const missing: string[] = [];
    if (!config.supabaseUrl) missing.push('supabaseUrl');
    if (!config.supabaseKey) missing.push('supabaseKey');
    if (missing.length) {
        const err = new Error('MISSING') as Error & { missing?: string[] };
        err.missing = missing;
        throw err;
    }
    if (supabaseKeyIsSecret(config.supabaseKey)) throw new Error('SB_SECRET_KEY');
    if (!supabaseUrlIsAllowed(config.supabaseUrl)) throw new Error('SB_BAD_URL');
    config.supabaseUrl = canonicalServerUrl(config.supabaseUrl);
    if (config.loginDomain !== undefined) {
        config.loginDomain = config.loginDomain.toLowerCase();
        if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(config.loginDomain) || !config.loginDomain.endsWith('.invalid')) throw new Error('SB_BAD_DOMAIN');
    }
    return { config, extras };
}

export function supabaseConfigErrorMessage(code: unknown) {
    if (code === 'SB_SECRET_KEY') return 'ហាមដាក់ Secret key (sb_secret_… ឬ service_role) ក្នុង App ដាច់ខាត! សូមប្រើ Publishable key (sb_publishable_…) ពី Supabase ➜ Project Settings ➜ API Keys ហើយ Rotate Secret key ដែលលេចនោះភ្លាម។';
    if (code === 'SB_BAD_URL') return 'supabaseUrl ត្រូវជា https://<project>.supabase.co (គ្មាន path ឬ ?query)!';
    if (code === 'SB_BAD_DOMAIN') return 'loginDomain មិនត្រឹមត្រូវទេ — ត្រូវបញ្ចប់ដោយ .invalid ហើយដូច ZOE_LOGIN_DOMAIN របស់ Edge Function (ឧ. users.zoew.invalid)!';
    return '';
}
