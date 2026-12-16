import { appLocalStore, safeStoreGet, safeStoreSet } from '../core/storage';

export const ZTO_PALM_NETLIFY_ORIGIN = 'https://zoew.netlify.app';
export const ZTO_PALM_EDGE_ORIGIN = 'https://hxcvrugautxohvubwufk.supabase.co';
export const ZTO_PALM_EDGE_PATH = '/functions/v1/zto-order-detail';
export const ZTO_PALM_ROUTE_PUBLISHABLE = 'sb_publishable_ffmAqfS_xBJMtp1wUJZxgA_Ho2-uKvP';
export const ZTO_PALM_ROUTE_STORE_KEY = 'zoew_zto_palm_route_v1';
export const ZTO_PALM_ROUTE_TTL_MS = 120000;
export const ZTO_PALM_ROUTE_TIMEOUT_MS = 5000;
export const ZTO_PALM_ROUTE_RETRY_MS = 15000;

const PALM_FUNCTION_PATH = '/.netlify/functions/zto-order-detail';
const PALM_VALUES = ['1', 'status', 'login', 'refresh', 'sign'];
const ROUTES = ['netlify', 'edge'];

let inFlight: Promise<string> | null = null;
let failedAt = -Infinity;

function readCached(): { route: string; at: number } | null {
    const raw = safeStoreGet(appLocalStore, ZTO_PALM_ROUTE_STORE_KEY);
    if (!raw) return null;
    try {
        const parsed = JSON.parse(String(raw));
        if (!parsed || ROUTES.indexOf(parsed.route) === -1 || !Number.isFinite(parsed.at)) return null;
        return { route: parsed.route, at: parsed.at };
    } catch {
        return null;
    }
}

function routeOfReply(body: any): string {
    return body && typeof body === 'object' && body.v === 1 && ROUTES.indexOf(body.route) !== -1 ? body.route : '';
}

export function refreshZtoPalmRoute(): Promise<string> {
    if (inFlight) return inFlight;
    const now = Date.now();
    if (now >= failedAt && now - failedAt < ZTO_PALM_ROUTE_RETRY_MS) return Promise.resolve(currentRouteValue());
    let controller: AbortController | null = null;
    try { controller = new AbortController(); } catch { controller = null; }
    let timer: any = null;
    const run = (async () => {
        try {
            const pending = fetch(ZTO_PALM_EDGE_ORIGIN + '/rest/v1/rpc/zto_palm_route_v1', {
                method: 'POST',
                cache: 'no-store',
                credentials: 'omit',
                headers: { apikey: ZTO_PALM_ROUTE_PUBLISHABLE, 'Content-Type': 'application/json' },
                body: '{}',
                signal: controller ? controller.signal : undefined
            });
            const timeout = new Promise<never>((_, reject) => {
                timer = setTimeout(() => {
                    if (controller) { try { controller.abort(); } catch {} }
                    reject(new Error('timeout'));
                }, ZTO_PALM_ROUTE_TIMEOUT_MS);
            });
            const res: Response = await Promise.race([pending, timeout]);
            const body = res && res.ok ? await Promise.race([res.json(), timeout]) : null;
            const route = routeOfReply(body);
            if (!route) throw new Error('shape');
            safeStoreSet(appLocalStore, ZTO_PALM_ROUTE_STORE_KEY, JSON.stringify({ route, at: Date.now() }));
            failedAt = -Infinity;
            return route;
        } catch {
            failedAt = Date.now();
            return currentRouteValue();
        } finally {
            if (timer) clearTimeout(timer);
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
    if (PALM_VALUES.indexOf(url.searchParams.get('palm') || '') === -1) return '';
    if (currentZtoPalmRoute() !== 'edge') return '';
    return ZTO_PALM_EDGE_ORIGIN + ZTO_PALM_EDGE_PATH + url.search;
}

export function resetZtoPalmRouteForTests(): void {
    inFlight = null;
    failedAt = -Infinity;
}
