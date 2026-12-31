import { elapsedSince } from '../core/elapsed';
import { shopScope } from '../core/shop-scope';
import { appLocalStore, safeStoreGet, safeStoreSet } from '../core/storage';
import { ZTO_PALM_PAGES_KEY } from '../core/storage-keys';
import { viewState } from '../core/view-state';
import { ztoIdentityTargetTrusted } from '../platform/native';
import { buildLookupRequestHeaders, ztoIdToken } from '../services/lookup-request';
import { captureZtoSession } from '../services/zto-verdicts';
import { buildZtoListApiUrl, fetchZtoListPage } from './zto-list-fetch';
import { ztoListPositiveCount } from './zto-list-model';
import type { ZtoListBody, ZtoWireRow } from '../core/zto-types';
import type { LookupConfig, MaybeLookupConfig } from '../services/lookup-types';
import type { ZtoListFailure, ZtoListPull, ZtoPalmQuery } from './zto-list-fetch';

type ZtoSession = ReturnType<typeof captureZtoSession>;
type ZtoPalmPageTask = { page: number; tabs: string[]; first?: boolean };
type ZtoPalmCandidate = ZtoWireRow & { barcode: string };
type ZtoPalmEvidence = { from?: unknown; arrivals?: unknown; ztoClosed?: unknown; signedAt?: unknown; returnedAt?: unknown; sentOutAt?: unknown; misplacedAt?: unknown };
type ZtoPalmPull = ZtoListPull & { unverified: string[]; failedPages: number[]; candidates: number };
export const ZTO_PALM_LIST_MAX_PAGES = 1000;
export const ZTO_PALM_LIST_TABS = ['3', '5'];
export const ZTO_PALM_LIST_CONCURRENCY = 8;
export const ZTO_PALM_LIST_PAGE_TRIES_MAX = 3;
export const ZTO_PALM_TRACK_BATCH = 30;
export const ZTO_PALM_TRACK_PASSES_MAX = 3;
export const ZTO_PALM_LIST_RETRY_MS = 300;

export function ztoPalmPageRetryable(e: Partial<ZtoListFailure> | null | undefined) {
    if (!e || (e.notConfigured && !e.transient)) return false;
    const status = Number(e.httpStatus);
    if (!status) return true;
    return status === 429 || status >= 500;
}

function ztoPalmWait(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchZtoPalmPage(cfg: LookupConfig, from: string, to: string, page: number, palm: ZtoPalmQuery, session: Pick<ZtoSession, 'current'>, preparedHeaders?: Record<string, string> | null) {
    let failure: unknown = null;
    for (let attempt = 1; attempt <= ZTO_PALM_LIST_PAGE_TRIES_MAX; attempt++) {
        if (attempt > 1) {
            await ztoPalmWait(ZTO_PALM_LIST_RETRY_MS * (attempt - 1));
            if (!session.current()) return null;
        }
        try {
            return await fetchZtoListPage(cfg, from, to, page, undefined, palm, preparedHeaders);
        } catch (caught) {
            const e = caught as ZtoListFailure | null;
            if (!ztoPalmPageRetryable(e) || navigator.onLine === false) throw e;
            failure = e;
        }
    }
    throw failure || new Error('ZTO_LIST_FAILED');
}

function ztoPalmCode(value: unknown) {
    const code = typeof value === 'string' ? value.trim() : '';
    return /^[A-Za-z0-9_-]{6,64}$/.test(code) ? code : '';
}

async function ztoPalmEach<Item>(items: Item[], limit: number, run: (item: Item) => Promise<void>) {
    let next = 0;
    let stop: unknown = null;
    const worker = async () => {
        while (!stop && next < items.length) {
            const item = items[next];
            next++;
            if (item === undefined) continue;
            try {
                await run(item);
            } catch (e) {
                stop = stop || e;
            }
        }
    };
    const workers = [];
    for (let w = 0; w < limit && w < items.length; w++) workers.push(worker());
    await Promise.all(workers);
    if (stop) throw stop;
}

function ztoPalmPagesSite(cfg: MaybeLookupConfig) {
    const site = cfg && cfg.palmAccount && typeof cfg.palmAccount.siteCode === 'string' ? cfg.palmAccount.siteCode : '';
    return site;
}

export function ztoPalmPageHint(cfg: MaybeLookupConfig) {
    const out: Record<string, number> = {};
    try {
        const site = ztoPalmPagesSite(cfg);
        const raw = JSON.parse(safeStoreGet(appLocalStore, ZTO_PALM_PAGES_KEY) || 'null');
        if (!site || !raw || raw.shop !== shopScope() || raw.site !== site || !raw.pages || typeof raw.pages !== 'object') return out;
        for (const tab of ZTO_PALM_LIST_TABS) {
            const pages = Math.floor(Number(raw.pages[tab]));
            if (pages >= 2) out[tab] = Math.min(pages, ZTO_PALM_LIST_MAX_PAGES);
        }
    } catch (e) {}
    return out;
}

function rememberZtoPalmPages(cfg: MaybeLookupConfig, tabPages: Record<string, number>) {
    const site = ztoPalmPagesSite(cfg);
    if (!site) return;
    const pages: Record<string, number> = {};
    for (const tab of ZTO_PALM_LIST_TABS) {
        const count = Math.floor(Number(tabPages[tab]));
        pages[tab] = count > 0 ? Math.min(count, ZTO_PALM_LIST_MAX_PAGES) : 0;
    }
    safeStoreSet(appLocalStore, ZTO_PALM_PAGES_KEY, JSON.stringify({ shop: shopScope(), site: site, pages: pages }));
}

export function ztoPalmTrackBatchSize(count: number, idle: number) {
    return Math.min(ZTO_PALM_TRACK_BATCH, Math.max(1, Math.ceil(count / Math.max(1, idle))));
}

export async function fetchZtoPalmListAllPages(cfg: LookupConfig, from: string, to: string): Promise<ZtoPalmPull> {
    const session = captureZtoSession();
    const startedAt = Date.now();
    const out: ZtoPalmPull = { rows: [], signed: [], signedRows: [], pages: 0, total: 0, pageLimit: ZTO_PALM_LIST_MAX_PAGES, site: '', siteName: '', otherScans: 0,
        signedMismatch: 0, signedMismatchTexts: [], signedDescExpected: [], signedState: 'ok', unverified: [], failedPages: [], palm: true,
        candidates: 0, elapsedMs: 0, returned: [], returnedState: 'ok' };
    const tabPages: Record<string, number> = {};
    const candidates = new Map<string, ZtoPalmCandidate>();
    const evidence = new Map<string, ZtoPalmEvidence>();
    const queue: string[] = [];
    const progress = (text: string) => {
        if (session.current()) setZtoListSyncNote('⏳ កំពុងទាញបញ្ជីពី ZTO ៖ ' + text + '...');
    };
    const absorbCandidates = (body: ZtoListBody, tabs: string[]) => {
        if (!out.site && body.site) out.site = String(body.site);
        if (!out.siteName && body.siteName) out.siteName = String(body.siteName);
        out.otherScans += ztoListPositiveCount(body.otherScans);
        const reported = body.tabPages && typeof body.tabPages === 'object' ? body.tabPages : null;
        for (const tab of tabs) {
            const pages = Number(reported ? reported[tab] : body.pages);
            if (isFinite(pages) && pages >= 0) tabPages[tab] = Math.max(Number(tabPages[tab]) || 0, Math.floor(pages));
        }
        const list = Array.isArray(body.candidates) ? body.candidates : [];
        for (let i = 0; i < list.length; i++) {
            const raw = list[i];
            const code = ztoPalmCode(raw && raw.barcode);
            if (!code || candidates.has(code.toUpperCase())) continue;
            candidates.set(code.toUpperCase(), Object.assign({}, raw, { barcode: code }));
            queue.push(code);
        }
    };
    const lastPage = () => {
        let pages = 0;
        for (const tab of ZTO_PALM_LIST_TABS) pages = Math.max(pages, Number(tabPages[tab]) || 0);
        return Math.min(pages, ZTO_PALM_LIST_MAX_PAGES);
    };
    let preparedHeaders: Record<string, string> | null = null;
    const trackBatch = async (batch: string[]) => {
        let body: ZtoListBody | null = null;
        try {
            body = await fetchZtoPalmPage(cfg, from, to, 1, { tracks: batch }, session, preparedHeaders);
        } catch (caught) {
            const e = caught as ZtoListFailure | null;
            if (!ztoPalmPageRetryable(e)) throw e;
        }
        if (!out.siteName && body && typeof body.siteName === 'string' && body.siteName) out.siteName = body.siteName;
        const list = body && Array.isArray(body.evidence) ? body.evidence : [];
        for (let i = 0; i < list.length; i++) {
            const code = ztoPalmCode(list[i] && list[i].barcode);
            if (code && batch.indexOf(code) !== -1) evidence.set(code.toUpperCase(), list[i]);
        }
    };
    const requested = new Map<number, string[]>();
    const pageQueue: ZtoPalmPageTask[] = [];
    const pageFailures: ZtoPalmPageTask[] = [];
    const plan = (counts: Record<string, number>) => {
        let last = 0;
        for (const tab of ZTO_PALM_LIST_TABS) last = Math.max(last, Number(counts[tab]) || 0);
        last = Math.min(last, ZTO_PALM_LIST_MAX_PAGES);
        for (let page = 2; page <= last; page++) {
            const have = requested.get(page) || [];
            const tabs = ZTO_PALM_LIST_TABS.filter((tab) => (Number(counts[tab]) || 0) >= page && have.indexOf(tab) === -1);
            if (!tabs.length) continue;
            requested.set(page, have.concat(tabs));
            pageQueue.push({ page: page, tabs: tabs });
        }
    };
    const trimPageHints = () => {
        for (let i = pageQueue.length - 1; i >= 0; i--) {
            const pageTask = pageQueue[i];
            if (!pageTask) continue;
            const keep = pageTask.tabs.filter((tab) => (!known && !Object.prototype.hasOwnProperty.call(tabPages, tab)) || (Number(tabPages[tab]) || 0) >= pageTask.page);
            if (keep.length === pageTask.tabs.length) continue;
            const dropped = pageTask.tabs.filter((tab) => !keep.includes(tab));
            const have = (requested.get(pageTask.page) || []).filter((tab) => !dropped.includes(tab));
            if (have.length) requested.set(pageTask.page, have);
            else requested.delete(pageTask.page);
            if (keep.length) pageTask.tabs = keep;
            else pageQueue.splice(i, 1);
        }
    };
    let known = false;
    let pagesInFlight = 0;
    let busy = 0;
    let tracked = 0;
    let stop: unknown = null;
    let ended = false;
    let waiters: ((value?: unknown) => void)[] = [];
    const wake = () => {
        const list = waiters;
        waiters = [];
        for (const resume of list) resume();
    };
    const morePages = () => !known || pagesInFlight > 0 || pageQueue.length > 0;
    const pipelineNote = () => {
        progress((morePages() ? 'អានបញ្ជីកញ្ចប់ ' + candidates.size + ' · ' : '') + 'ផ្ទៀង track ' + tracked + '/' + candidates.size + ' កញ្ចប់');
    };
    const loadPage = async (entry: ZtoPalmPageTask) => {
        let body: ZtoListBody | null = null;
        try {
            body = await fetchZtoPalmPage(cfg, from, to, entry.page, entry.first ? { candidates: true } : { candidates: true, tabs: entry.tabs }, session, preparedHeaders);
        } catch (caught) {
            const e = caught as ZtoListFailure | null;
            if (entry.first || !ztoPalmPageRetryable(e)) throw e;
            pageFailures.push(entry);
            return;
        }
        if (!body) {
            if (entry.first) ended = true;
            return;
        }
        absorbCandidates(body, entry.tabs);
        if (entry.first) known = true;
        trimPageHints();
        if (known) plan(tabPages);
    };
    const pipelineWorker = async () => {
        while (!stop && !ended && session.current()) {
            if (pageQueue.length) {
                const entry = pageQueue.shift() as ZtoPalmPageTask;
                pagesInFlight++;
                busy++;
                try {
                    await loadPage(entry);
                } catch (e) {
                    stop = stop || e;
                } finally {
                    pagesInFlight--;
                    busy--;
                    wake();
                }
                pipelineNote();
                continue;
            }
            const pending = morePages();
            if (queue.length >= ZTO_PALM_TRACK_BATCH || (queue.length && !pageQueue.length)) {
                const batch = queue.splice(0, pending ? ZTO_PALM_TRACK_BATCH : ztoPalmTrackBatchSize(queue.length, ZTO_PALM_LIST_CONCURRENCY - busy));
                busy++;
                try {
                    await trackBatch(batch);
                } catch (e) {
                    stop = stop || e;
                } finally {
                    busy--;
                    wake();
                }
                tracked += batch.length;
                pipelineNote();
                continue;
            }
            if (!pending) return;
            await new Promise((resolve) => waiters.push(resolve));
        }
    };
    progress('អានបញ្ជីកញ្ចប់');
    const probeUrl = buildZtoListApiUrl(cfg, from, to, 1, undefined, { candidates: true });
    if (!probeUrl) return out;
    if (!ztoIdentityTargetTrusted(probeUrl)) {
        const untrusted: ZtoListFailure = new Error('ZTO_LIST_NOT_CONFIGURED');
        untrusted.listReason = 'host:untrusted';
        untrusted.notConfigured = true;
        throw untrusted;
    }
    const [baseHeaders, idToken] = await Promise.all([buildLookupRequestHeaders(cfg), ztoIdToken()]);
    if (!session.current()) return out;
    if (!idToken) {
        const missing: ZtoListFailure = new Error('ZTO_LIST_NOT_CONFIGURED');
        missing.listReason = 'idtoken:missing';
        missing.notConfigured = true;
        throw missing;
    }
    preparedHeaders = Object.assign({}, baseHeaders, { 'X-Zoe-Id-Token': idToken });
    pageQueue.push({ page: 1, tabs: ZTO_PALM_LIST_TABS, first: true });
    plan(ztoPalmPageHint(cfg));
    const workers = [];
    for (let w = 0; w < ZTO_PALM_LIST_CONCURRENCY; w++) workers.push(pipelineWorker());
    await Promise.all(workers);
    if (stop) throw stop;
    if (ended || !session.current()) return out;
    out.pages = lastPage();
    out.candidates = candidates.size;
    for (const entry of pageFailures) {
        const missing = entry.tabs.some((tab) => (Number(tabPages[tab]) || 0) >= entry.page);
        if (missing && out.failedPages.indexOf(entry.page) === -1) out.failedPages.push(entry.page);
    }
    let pending = Array.from(candidates.values()).map((c) => c.barcode).filter((code) => !evidence.has(code.toUpperCase()));
    for (let pass = 1; pending.length && pass < ZTO_PALM_TRACK_PASSES_MAX; pass++) {
        await ztoPalmWait(ZTO_PALM_LIST_RETRY_MS);
        if (!session.current()) return out;
        const size = ztoPalmTrackBatchSize(pending.length, ZTO_PALM_LIST_CONCURRENCY);
        const batches = [];
        for (let i = 0; i < pending.length; i += size) batches.push(pending.slice(i, i + size));
        const total = pending.length;
        let done = 0;
        progress('ផ្ទៀង track ម្តងទៀត 0/' + total + ' កញ្ចប់');
        await ztoPalmEach(batches, ZTO_PALM_LIST_CONCURRENCY, async (batch) => {
            if (!session.current()) return;
            await trackBatch(batch);
            done += batch.length;
            progress('ផ្ទៀង track ម្តងទៀត ' + done + '/' + total + ' កញ្ចប់');
        });
        if (!session.current()) return out;
        pending = pending.filter((code) => !evidence.has(code.toUpperCase()));
    }
    candidates.forEach((candidate, key) => {
        const found = evidence.get(key);
        if (!found) return;
        const from = typeof candidate.from === 'string' && candidate.from ? candidate.from : (typeof found.from === 'string' ? found.from : '');
        const base = { barcode: candidate.barcode, phone: candidate.phone, cod: candidate.cod, dod: candidate.dod };
        const arrivals = Array.isArray(found.arrivals) ? found.arrivals.filter((at) => typeof at === 'string' && at) : [];
        const closed = found.ztoClosed === true ? true : (found.ztoClosed === false ? false : null);
        for (let i = 0; i < arrivals.length; i++) out.rows.push(Object.assign({}, base, { at: arrivals[i], ztoClosed: closed, skip: '', from: from }));
        if (!arrivals.length) out.otherScans++;
        if (typeof found.signedAt === 'string' && found.signedAt) {
            out.signed.push(candidate.barcode);
            out.signedRows.push(Object.assign({}, base, { at: found.signedAt, from: from }));
        }
        if (typeof found.returnedAt === 'string' && found.returnedAt) {
            const sentOut = found.sentOutAt === found.returnedAt;
            out.returned.push({ barcode: candidate.barcode, at: found.returnedAt, misplaced: !sentOut && found.misplacedAt === found.returnedAt, sentOut });
        }
    });
    out.total = out.rows.length;
    out.unverified = pending;
    out.failedPages.sort((a, b) => a - b);
    if (!out.failedPages.length) rememberZtoPalmPages(cfg, tabPages);
    out.elapsedMs = elapsedSince(startedAt);
    return out;
}

export function setZtoListSyncNote(text: string) {
    viewState.ztoListSyncNote = text;
}
