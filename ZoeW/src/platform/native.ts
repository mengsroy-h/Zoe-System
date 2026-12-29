import { setZtoPalmRouteFetcher, ztoPalmEdgeTarget } from './zto-palm-route';
import { must } from '../core/check';

type NativeBridge = { isNativePlatform?: () => unknown; getPlatform?: () => unknown };
type NativeRequestOptions = RequestInit | null | undefined;
type NativeRequest<Options> = { url: string; options: Options };

function bridge(): NativeBridge | null {
    try {
        return (window as { Capacitor?: NativeBridge }).Capacitor || null;
    } catch {
        return null;
    }
}

export function isNativeApp(): boolean {
    try {
        const cap = bridge();
        return !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
    } catch {
        return false;
    }
}

export function isNativeAndroid(): boolean {
    try {
        const cap = bridge();
        return isNativeApp() && typeof must(cap, 'cap').getPlatform === 'function' && (cap as { getPlatform(): unknown }).getPlatform() === 'android';
    } catch {
        return false;
    }
}

export function isAndroidDevice(): boolean {
    if (isNativeAndroid()) return true;
    try {
        const nav: Navigator & { userAgentData?: { platform?: unknown } } = window.navigator;
        const platform = nav.userAgentData && typeof nav.userAgentData.platform === 'string' ? nav.userAgentData.platform : '';
        if (platform) return platform === 'Android';
        return /Android/i.test(String(nav.userAgent || ''));
    } catch {
        return false;
    }
}

export function pullToRefreshSupported(): boolean {
    return window.navigator.standalone === true || isNativeAndroid();
}

export function drawsOwnScrollThumb(): boolean {
    return isNativeAndroid();
}

export function resolveNativeApiUrl(url: string): string {
    if (!isNativeApp() || typeof url !== 'string') return url;
    const origin = nativeWebOrigin();
    if (!origin) return url;
    if (url.startsWith('/.netlify/')) return origin + url;
    return url;
}

export const NATIVE_QUERY_HEADER = 'X-Zoe-Query';

const NATIVE_QUERY_MAX = 2048;

export function nativeFunctionRequest<Options extends NativeRequestOptions>(url: string, options: Options, routeFetcher?: Parameters<typeof setZtoPalmRouteFetcher>[0]): NativeRequest<Options> {
    const target = resolveNativeApiUrl(url);
    const unchanged = { url: target, options };
    try {
        if (routeFetcher) setZtoPalmRouteFetcher(routeFetcher);
        const edge = ztoPalmEdgeTarget(target);
        if (edge) return queryToHeader(edge, options) || { url: edge, options };
        return moveQueryToHeader(target, options) || unchanged;
    } catch {
        return unchanged;
    }
}

function moveQueryToHeader<Options extends NativeRequestOptions>(target: string, options: Options): NativeRequest<Options> | null {
    if (!isNativeApp() || typeof target !== 'string') return null;
    const origin = nativeWebOrigin();
    if (!origin || !target.startsWith(origin + '/.netlify/functions/')) return null;
    return queryToHeader(target, options);
}

function queryToHeader<Options extends NativeRequestOptions>(target: string, options: Options): NativeRequest<Options> | null {
    const method = String((options && options.method) || 'GET').toUpperCase();
    if (method !== 'GET') return null;
    const headers = options && options.headers;
    if (!headers || typeof headers !== 'object' || Array.isArray(headers) || !Object.keys(headers).length) return null;
    const hashAt = target.indexOf('#');
    const bare = hashAt === -1 ? target : target.slice(0, hashAt);
    const queryAt = bare.indexOf('?');
    if (queryAt === -1) return null;
    const query = bare.slice(queryAt + 1);
    if (!query || query.length > NATIVE_QUERY_MAX) return null;
    return { url: bare.slice(0, queryAt), options: { ...options, headers: { ...headers, [NATIVE_QUERY_HEADER]: query } } };
}

export function nativeWebOrigin(): string {
    const raw = String(import.meta.env.VITE_NATIVE_WEB_ORIGIN || '').trim();
    if (!/^https:\/\/[^/\s?#]+$/i.test(raw.replace(/\/+$/, ''))) return '';
    return raw.replace(/\/+$/, '');
}

export function ztoIdentityTargetTrusted(rawUrl: unknown): boolean {
    let target: URL;
    try { target = new URL(String(rawUrl || ''), window.location.href); } catch { return false; }
    if (!rawUrl || !/^https?:$/.test(target.protocol)) return false;
    if (target.origin === window.location.origin) return true;
    const web = nativeWebOrigin();
    return !!web && isNativeApp() && target.origin === web;
}
