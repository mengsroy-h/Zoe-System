import { appLocalStore, safeStoreGet, safeStoreSet } from '../core/storage';

export const ZTO_PALM_NETLIFY_ORIGIN = 'https://zoew.netlify.app';
export const ZTO_PALM_EDGE_ORIGIN = 'https://hxcvrugautxohvubwufk.supabase.co';
export const ZTO_PALM_EDGE_PATH = '/functions/v1/zto-order-detail';
export const ZTO_PALM_ROUTE_STORE_KEY = 'zoew_zto_palm_route_v1';
export const ZTO_PALM_ROUTE_TTL_MS = 120000;
export const ZTO_PALM_ROUTE_TIMEOUT_MS = 5000;
export const ZTO_PALM_ROUTE_RETRY_MS = 15000;

const PALM_FUNCTION_PATH = '/.netlify/functions/zto-order-detail';
const PALM_VALUES = ['1', 'status', 'login', 'refresh', 'sign'];
const ROUTES = ['netlify', 'edge'];

const ROUTE_SOURCES = [ZTO_PALM_EDGE_ORIGIN + ZTO_PALM_EDGE_PATH + '?zoe-route=1', ZTO_PALM_NETLIFY_ORIGIN + PALM_FUNCTION_PATH + '?zoe-route=1'];

let inFlight: Promise<string> | null = null;
let failedAt = -Infinity;
let memoryRoute: { route: string; at: number } | null = null;

function parseCached(raw: unknown): { route: string; at: number } | null {
    if (!raw) return null;
    try {
        const parsed = JSON.parse(String(raw));
        if (!parsed || ROUTES.indexOf(parsed.route) === -1 || !Number.isFinite(parsed.at)) return null;
        return { route: parsed.route, at: parsed.at };
    } catch {
        return null;
    }
}

function readCached(): { route: string; at: number } | null {
    const parsed = parseCached(safeStoreGet(appLocalStore, ZTO_PALM_ROUTE_STORE_KEY));
    const stored = parsed && parsed.at <= Date.now() ? parsed : null;
    if (stored && (!memoryRoute || stored.at > memoryRoute.at)) return stored;
    return memoryRoute;
}

function remember(route: string): void {
    const entry = { route, at: Date.now() };
    memoryRoute = entry;
    safeStoreSet(appLocalStore, ZTO_PALM_ROUTE_STORE_KEY, JSON.stringify(entry));
}

function routeOfReply(body: any): string {
    return body && typeof body === 'object' && body.v === 1 && ROUTES.indexOf(body.route) !== -1 ? body.route : '';
}

async function readRouteFrom(source: string): Promise<string> {
    let controller: AbortController | null = null;
    try { controller = new AbortController(); } catch { controller = null; }
    let timer: any = null;
    try {
        const pending = fetch(source, {
            method: 'GET',
            cache: 'no-store',
            credentials: 'omit',
            signal: controller ? controller.signal : undefined
        });
        const timeout = new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
                if (controller) { try { controller.abort(); } catch {} }
                reject(new Error('timeout'));
            }, ZTO_PALM_ROUTE_TIMEOUT_MS);
        });
        timeout.catch(() => {});
        const res: Response = await Promise.race([pending, timeout]);
        const body = res && res.ok ? await Promise.race([res.json(), timeout]) : null;
        return routeOfReply(body);
    } catch {
        return '';
    } finally {
        if (timer) clearTimeout(timer);
    }
}

export function refreshZtoPalmRoute(): Promise<string> {
    if (inFlight) return inFlight;
    const now = Date.now();
    if (now >= failedAt && now - failedAt < ZTO_PALM_ROUTE_RETRY_MS) return Promise.resolve(currentRouteValue());
    const run = (async () => {
        try {
            for (const source of ROUTE_SOURCES) {
                const route = await readRouteFrom(source);
                if (route) {
                    remember(route);
                    failedAt = -Infinity;
                    return route;
                }
            }
            failedAt = Date.now();
            return currentRouteValue();
        } catch {
            failedAt = Date.now();
            return currentRouteValue();
        }
    })();
    inFlight = run;
    run.finally(() => { if (inFlight === run) inFlight = null; });
    return run;
}

function currentRouteValue(): string {
    const cached = readCached();
    return cached ? cached.route : 'netlify';
}

export function currentZtoPalmRoute(): string {
    const cached = readCached();
    const now = Date.now();
    if (!cached || cached.at > now || now - cached.at >= ZTO_PALM_ROUTE_TTL_MS) refreshZtoPalmRoute().catch(() => {});
    return cached ? cached.route : 'netlify';
}

export function ztoPalmEdgeTarget(target: string): string {
    let url: URL;
    try { url = new URL(String(target), window.location.href); } catch { return ''; }
    if (url.origin !== ZTO_PALM_NETLIFY_ORIGIN || url.username || url.password) return '';
    if (url.pathname !== PALM_FUNCTION_PATH && url.pathname !== PALM_FUNCTION_PATH + '/') return '';
    const palm = url.searchParams.getAll('palm');
    if (palm.length !== 1 || PALM_VALUES.indexOf(palm[0]) === -1) return '';
    if (currentZtoPalmRoute() !== 'edge') return '';
    return ZTO_PALM_EDGE_ORIGIN + ZTO_PALM_EDGE_PATH + url.search;
}

export function resetZtoPalmRouteForTests(): void {
    inFlight = null;
    failedAt = -Infinity;
    memoryRoute = null;
}
