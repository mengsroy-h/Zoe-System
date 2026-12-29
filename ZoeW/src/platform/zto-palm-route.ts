import { elapsedSince } from '../core/elapsed';
import { appLocalStore, safeStoreGet, safeStoreSet } from '../core/storage';
import { ztoPalmEdgeOriginFromEnv } from './zto-palm-edge-origin';
import { documentIsHidden, onDocumentVisibilityChange } from './document-io';
import { quietly } from '../core/quiet';

export const ZTO_PALM_NETLIFY_ORIGIN = 'https://zoew.netlify.app';
export const ZTO_PALM_EDGE_ORIGIN = ztoPalmEdgeOriginFromEnv(typeof __ZTO_PALM_EDGE_ORIGIN__ === 'string' ? __ZTO_PALM_EDGE_ORIGIN__ : '');
export const ZTO_PALM_EDGE_PATH = '/functions/v1/zto-order-detail';
export const ZTO_PALM_ROUTE_STORE_KEY = 'zoew_zto_palm_route_v1';
export const ZTO_PALM_ROUTE_TTL_MS = 120000;
export const ZTO_PALM_ROUTE_TIMEOUT_MS = 5000;
export const ZTO_PALM_ROUTE_RETRY_MS = 15000;

const PALM_FUNCTION_PATH = '/.netlify/functions/zto-order-detail';
const PALM_VALUES = ['1', 'status', 'login', 'refresh', 'sign'];
const ROUTES = ['netlify', 'edge'];

const NETLIFY_ROUTE_SOURCE = ZTO_PALM_NETLIFY_ORIGIN + PALM_FUNCTION_PATH + '?zoe-route=1';

export function ztoPalmRouteSourcesFor(edgeOrigin: string): string[] {
    return edgeOrigin ? [edgeOrigin + ZTO_PALM_EDGE_PATH + '?zoe-route=1', NETLIFY_ROUTE_SOURCE] : [NETLIFY_ROUTE_SOURCE];
}

const ROUTE_SOURCES = ztoPalmRouteSourcesFor(ZTO_PALM_EDGE_ORIGIN);

type RouteEntry = { route: string; at: number };
type RouteRequest = Omit<RequestInit, 'headers'> & { headers?: Record<string, string>; scope?: 'page' };
type RouteFetcher = (url: string, options: RouteRequest, ms: number, timeoutMsg: string, readBody: (res: Response) => unknown) => Promise<{ body?: unknown } | null | undefined>;
type RouteReply = { v?: unknown; route: string; origin?: unknown };

let inFlight: Promise<string> | null = null;
let failedAt = 0;
let memoryRoute: RouteEntry | null = null;
let routeFetcher: RouteFetcher | null = null;
let wakeWatched = false;

export function setZtoPalmRouteFetcher(fetcher: RouteFetcher): void {
    routeFetcher = fetcher;
    watchWake();
}

function watchWake(): void {
    if (wakeWatched || typeof window === 'undefined' || typeof document === 'undefined') return;
    wakeWatched = true;
    const wake = () => {
        if (documentIsHidden()) return;
        const cached = readCached();
        if (cached && elapsedSince(cached.at) >= ZTO_PALM_ROUTE_TTL_MS) refreshZtoPalmRoute().catch(quietly('zto-palm-route'));
    };
    onDocumentVisibilityChange(wake);
    window.addEventListener('online', wake);
}

function parseCached(raw: unknown): RouteEntry | null {
    if (!raw) return null;
    try {
        const parsed = JSON.parse(String(raw));
        if (!parsed || ROUTES.indexOf(parsed.route) === -1 || !Number.isFinite(parsed.at)) return null;
        return { route: parsed.route, at: parsed.at };
    } catch {
        return null;
    }
}

function readCached(): RouteEntry | null {
    const parsed = parseCached(safeStoreGet(appLocalStore, ZTO_PALM_ROUTE_STORE_KEY));
    const stored = parsed && Number.isFinite(elapsedSince(parsed.at)) ? parsed : null;
    if (stored && (!memoryRoute || stored.at > memoryRoute.at)) return stored;
    return memoryRoute;
}

function ztoPalmRouteStamp(): number {
    return Date.now();
}

function rememberZtoPalmRoute(route: string): void {
    const entry = { route, at: ztoPalmRouteStamp() };
    memoryRoute = entry;
    safeStoreSet(appLocalStore, ZTO_PALM_ROUTE_STORE_KEY, JSON.stringify(entry));
}

function routeOfReply(body: unknown, fromEdge: boolean): string {
    if (!body || typeof body !== 'object' || (body as RouteReply).v !== 1 || ROUTES.indexOf((body as RouteReply).route) === -1) return '';
    if ((body as RouteReply).route !== 'edge' || fromEdge) return (body as RouteReply).route;
    const origin = ztoPalmEdgeOriginFromEnv((body as RouteReply).origin);
    return origin && origin === ZTO_PALM_EDGE_ORIGIN ? 'edge' : 'netlify';
}

async function readRouteFrom(source: string, fromEdge: boolean): Promise<string> {
    try {
        if (!routeFetcher) return '';
        const out = await routeFetcher(source, { method: 'GET', cache: 'no-store', credentials: 'omit', redirect: 'error', scope: 'page' },
            ZTO_PALM_ROUTE_TIMEOUT_MS, 'ZTO Palm route timed out', (res: Response) => (res && res.ok ? res.json() : null));
        return routeOfReply(out && out.body, fromEdge);
    } catch {
        return '';
    }
}

export function refreshZtoPalmRoute(): Promise<string> {
    if (inFlight) return inFlight;
    if (elapsedSince(failedAt) < ZTO_PALM_ROUTE_RETRY_MS) return Promise.resolve(currentRouteValue());
    const run = (async () => {
        try {
            for (const source of ROUTE_SOURCES) {
                const route = await readRouteFrom(source, source !== NETLIFY_ROUTE_SOURCE);
                if (route) {
                    rememberZtoPalmRoute(route);
                    failedAt = 0;
                    return route;
                }
            }
            failedAt = ztoPalmRouteStamp();
            return currentRouteValue();
        } catch {
            failedAt = ztoPalmRouteStamp();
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
    if (!cached || elapsedSince(cached.at) >= ZTO_PALM_ROUTE_TTL_MS) refreshZtoPalmRoute().catch(quietly('zto-palm-route'));
    return cached ? cached.route : 'netlify';
}

export function ztoPalmEdgeTarget(target: string): string {
    return ztoPalmEdgeTargetFor(ZTO_PALM_EDGE_ORIGIN, target);
}

export function ztoPalmEdgeTargetFor(edgeOrigin: string, target: string): string {
    if (!edgeOrigin) return '';
    let url: URL;
    try { url = new URL(String(target), window.location.href); } catch { return ''; }
    if (url.origin !== ZTO_PALM_NETLIFY_ORIGIN || url.username || url.password) return '';
    if (url.pathname !== PALM_FUNCTION_PATH && url.pathname !== PALM_FUNCTION_PATH + '/') return '';
    const palm = url.searchParams.getAll('palm');
    if (palm.length !== 1 || PALM_VALUES.indexOf(palm[0]) === -1) return '';
    if (currentZtoPalmRoute() !== 'edge') return '';
    return edgeOrigin + ZTO_PALM_EDGE_PATH + url.search;
}
