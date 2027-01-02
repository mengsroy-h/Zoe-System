import { getServerNow } from '../core/clock';
import { elapsedSince } from '../core/elapsed';
import { shopScope } from '../core/shop-scope';
import { appLocalStore, safeStoreGet, safeStoreSet } from '../core/storage';
import { ZTO_PALM_PAGES_KEY } from '../core/storage-keys';
import { getZoneDateKey } from '../core/timezone';
import { viewState } from '../core/view-state';
import { ztoIdentityTargetTrusted } from '../platform/native';
import { buildLookupRequestHeaders, ztoIdToken } from '../services/lookup-request';
import { captureZtoSession } from '../services/zto-verdicts';
import { buildZtoListApiUrl, fetchZtoListPage } from './zto-list-fetch';
import { ztoListPositiveCount } from './zto-list-model';
import { ZTO_SIGNED_SWEEP_MAX_DAYS } from './zto-status-queue';
import type { ZtoListBody, ZtoReturnedScan, ZtoWireRow } from '../core/zto-types';
import type { LookupConfig, MaybeLookupConfig } from '../services/lookup-types';
import type { ZtoListFailure, ZtoListPull, ZtoPalmQuery } from './zto-list-fetch';

type ZtoSession = ReturnType<typeof captureZtoSession>;
type ZtoPalmPageTask = { page: number; tabs: string[]; first?: boolean };
type ZtoPalmCandidate = ZtoWireRow & { barcode: string };
export type ZtoPalmEvidence = { from?: unknown; arrivals?: unknown; ztoClosed?: unknown; signedAt?: unknown; returnedAt?: unknown; sentOutAt?: unknown; misplacedAt?: unknown; leftAt?: unknown };
type ZtoPalmPull = ZtoListPull & { unverified: string[]; failedPages: number[]; candidates: number };
export const ZTO_PALM_LIST_MAX_PAGES = 1000;
export const ZTO_PALM_LIST_TABS = ['3', '5'];
const ZTO_PALM_NO_TRACK_REASONS = ['palm:track-empty', 'palm:track-result'];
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

export function ztoPalmCode(value: unknown) {
    const code = typeof value === 'string' ? value.trim() : '';
    return /^[A-Za-z0-9_-]{6,64}$/.test(code) ? code : '';
}

export async function ztoPalmEach<Item>(items: Item[], limit: number, run: (item: Item) => Promise<void>) {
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

type ZtoPalmRun = {
    readonly cfg: LookupConfig;
    readonly from: string;
    readonly to: string;
    readonly session: ZtoSession;
    readonly out: ZtoPalmPull;
    readonly tabPages: Record<string, number>;
    readonly candidates: Map<string, ZtoPalmCandidate>;
    readonly evidence: Map<string, ZtoPalmEvidence>;
    readonly untracked: string[];
    readonly requested: Map<number, string[]>;
    readonly pageQueue: ZtoPalmPageTask[];
    readonly pageFailures: ZtoPalmPageTask[];
    headers: Record<string, string> | null;
    known: boolean;
    ended: boolean;
    stop: unknown;
    pagesInFlight: number;
    busy: number;
    tracked: number;
    waiters: ((value?: unknown) => void)[];
};

function newZtoPalmRun(cfg: LookupConfig, from: string, to: string): ZtoPalmRun {
    return {
        cfg, from, to, session: captureZtoSession(),
        out: { rows: [], signed: [], signedRows: [], pages: 0, total: 0, pageLimit: ZTO_PALM_LIST_MAX_PAGES, site: '', siteName: '', otherScans: 0,
            signedMismatch: 0, signedMismatchTexts: [], signedDescExpected: [], signedState: 'ok', unverified: [], failedPages: [], palm: true,
            candidates: 0, elapsedMs: 0, returned: [], returnedState: 'ok' },
        tabPages: {}, candidates: new Map(), evidence: new Map(), untracked: [], requested: new Map(), pageQueue: [], pageFailures: [],
        headers: null, known: false, ended: false, stop: null, pagesInFlight: 0, busy: 0, tracked: 0, waiters: []
    };
}

function noteZtoPalmProgress(run: ZtoPalmRun, text: string) {
    if (run.session.current()) setZtoListSyncNote('⏳ កំពុងទាញបញ្ជីពី ZTO ៖ ' + text + '...');
}

function absorbZtoPalmCandidates(run: ZtoPalmRun, body: ZtoListBody, tabs: string[]) {
    const { out, tabPages, candidates } = run;
    if (!out.site && body.site) out.site = String(body.site);
    if (!out.siteName && body.siteName) out.siteName = String(body.siteName);
    out.otherScans += ztoListPositiveCount(body.otherScans);
    const reported = body.tabPages && typeof body.tabPages === 'object' ? body.tabPages : null;
    for (const tab of tabs) {
        const pages = Number(reported ? reported[tab] : body.pages);
        if (isFinite(pages) && pages >= 0) tabPages[tab] = Math.max(Number(tabPages[tab]) || 0, Math.floor(pages));
    }
    for (const raw of Array.isArray(body.candidates) ? body.candidates : []) {
        const code = ztoPalmCode(raw && raw.barcode);
        if (!code || candidates.has(code.toUpperCase())) continue;
        candidates.set(code.toUpperCase(), Object.assign({}, raw, { barcode: code }));
        run.untracked.push(code);
    }
}

function absorbZtoPalmEvidence(evidence: Map<string, ZtoPalmEvidence>, body: ZtoListBody | null, batch: string[]) {
    for (const found of body && Array.isArray(body.evidence) ? body.evidence : []) {
        const code = ztoPalmCode(found && found.barcode);
        if (code && batch.indexOf(code) !== -1) evidence.set(code.toUpperCase(), found);
    }
}

export async function readZtoPalmTracks(cfg: LookupConfig, batch: string[]) {
    const now = getServerNow();
    const found = new Map<string, ZtoPalmEvidence>();
    const body = await fetchZtoListPage(cfg, getZoneDateKey(now, -ZTO_SIGNED_SWEEP_MAX_DAYS), getZoneDateKey(now, 0), 1, undefined, { tracks: batch });
    absorbZtoPalmEvidence(found, body, batch);
    const reasons = body && Array.isArray(body.unverifiedReasons) ? body.unverifiedReasons.map(String) : [];
    const answered = reasons.length > 0 && reasons.every((reason) => ZTO_PALM_NO_TRACK_REASONS.includes(reason));
    const trackless = new Set((answered && Array.isArray(body?.unverified) ? body.unverified : []).map((code) => String(code).toUpperCase()));
    return { found, trackless };
}

async function trackZtoPalmBatch(run: ZtoPalmRun, batch: string[]) {
    let body: ZtoListBody | null = null;
    try {
        body = await fetchZtoPalmPage(run.cfg, run.from, run.to, 1, { tracks: batch }, run.session, run.headers);
    } catch (caught) {
        const e = caught as ZtoListFailure | null;
        if (!ztoPalmPageRetryable(e)) throw e;
    }
    if (!run.out.siteName && body && typeof body.siteName === 'string' && body.siteName) run.out.siteName = body.siteName;
    absorbZtoPalmEvidence(run.evidence, body, batch);
}

function lastZtoPalmPage(counts: Record<string, number>) {
    let last = 0;
    for (const tab of ZTO_PALM_LIST_TABS) last = Math.max(last, Number(counts[tab]) || 0);
    return Math.min(last, ZTO_PALM_LIST_MAX_PAGES);
}

function planZtoPalmPages(run: ZtoPalmRun, counts: Record<string, number>) {
    const last = lastZtoPalmPage(counts);
    for (let page = 2; page <= last; page++) {
        const have = run.requested.get(page) || [];
        const tabs = ZTO_PALM_LIST_TABS.filter((tab) => (Number(counts[tab]) || 0) >= page && have.indexOf(tab) === -1);
        if (!tabs.length) continue;
        run.requested.set(page, have.concat(tabs));
        run.pageQueue.push({ page: page, tabs: tabs });
    }
}

function trimZtoPalmPageHints(run: ZtoPalmRun) {
    const { known, pageQueue, requested, tabPages } = run;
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
}

async function loadZtoPalmPage(run: ZtoPalmRun, entry: ZtoPalmPageTask) {
    let body: ZtoListBody | null = null;
    try {
        body = await fetchZtoPalmPage(run.cfg, run.from, run.to, entry.page, entry.first ? { candidates: true } : { candidates: true, tabs: entry.tabs }, run.session, run.headers);
    } catch (caught) {
        const e = caught as ZtoListFailure | null;
        if (entry.first || !ztoPalmPageRetryable(e)) throw e;
        run.pageFailures.push(entry);
        return;
    }
    if (!body) {
        if (entry.first) run.ended = true;
        return;
    }
    absorbZtoPalmCandidates(run, body, entry.tabs);
    if (entry.first) run.known = true;
    trimZtoPalmPageHints(run);
    if (run.known) planZtoPalmPages(run, run.tabPages);
}

function moreZtoPalmPages(run: ZtoPalmRun) {
    return !run.known || run.pagesInFlight > 0 || run.pageQueue.length > 0;
}

function nextZtoPalmBatch(run: ZtoPalmRun) {
    const { untracked } = run;
    if (untracked.length < ZTO_PALM_TRACK_BATCH && (!untracked.length || run.pageQueue.length)) return null;
    return untracked.splice(0, moreZtoPalmPages(run) ? ZTO_PALM_TRACK_BATCH : ztoPalmTrackBatchSize(untracked.length, ZTO_PALM_LIST_CONCURRENCY - run.busy));
}

async function runZtoPalmTask(run: ZtoPalmRun, task: ZtoPalmPageTask | string[]) {
    const tracks = Array.isArray(task) ? task.length : 0;
    const pages = Array.isArray(task) ? 0 : 1;
    run.pagesInFlight += pages;
    run.busy++;
    try {
        await (Array.isArray(task) ? trackZtoPalmBatch(run, task) : loadZtoPalmPage(run, task));
    } catch (e) {
        run.stop = run.stop || e;
    } finally {
        run.pagesInFlight -= pages;
        run.busy--;
        const waiting = run.waiters;
        run.waiters = [];
        for (const resume of waiting) resume();
    }
    run.tracked += tracks;
    noteZtoPalmProgress(run, (moreZtoPalmPages(run) ? 'អានបញ្ជីកញ្ចប់ ' + run.candidates.size + ' · ' : '') + 'ផ្ទៀង track ' + run.tracked + '/' + run.candidates.size + ' កញ្ចប់');
}

async function ztoPalmWorker(run: ZtoPalmRun) {
    while (run.untracked.length || moreZtoPalmPages(run)) {
        if (run.stop || run.ended || !run.session.current()) return;
        const task = run.pageQueue.shift() || nextZtoPalmBatch(run);
        await (task ? runZtoPalmTask(run, task) : new Promise((resolve) => run.waiters.push(resolve)));
    }
}

function ztoPalmNotConfigured(reason: string) {
    const failure: ZtoListFailure = new Error('ZTO_LIST_NOT_CONFIGURED');
    failure.listReason = reason;
    failure.notConfigured = true;
    return failure;
}

async function ztoPalmHeaders(run: ZtoPalmRun) {
    const probeUrl = buildZtoListApiUrl(run.cfg, run.from, run.to, 1, undefined, { candidates: true });
    if (!probeUrl) return null;
    if (!ztoIdentityTargetTrusted(probeUrl)) throw ztoPalmNotConfigured('host:untrusted');
    const [baseHeaders, idToken] = await Promise.all([buildLookupRequestHeaders(run.cfg), ztoIdToken()]);
    if (!run.session.current()) return null;
    if (!idToken) throw ztoPalmNotConfigured('idtoken:missing');
    return Object.assign({}, baseHeaders, { 'X-Zoe-Id-Token': idToken });
}

function missingZtoPalmPages(run: ZtoPalmRun) {
    const missing = new Set<number>();
    for (const entry of run.pageFailures) {
        if (entry.tabs.some((tab) => (Number(run.tabPages[tab]) || 0) >= entry.page)) missing.add(entry.page);
    }
    return [...missing];
}

async function retryZtoPalmEvidence(run: ZtoPalmRun) {
    const unproven = (codes: string[]) => codes.filter((code) => !run.evidence.has(code.toUpperCase()));
    let pending = unproven(Array.from(run.candidates.values()).map((c) => c.barcode));
    for (let pass = 1; pending.length && pass < ZTO_PALM_TRACK_PASSES_MAX; pass++) {
        await ztoPalmWait(ZTO_PALM_LIST_RETRY_MS);
        if (!run.session.current()) return null;
        const size = ztoPalmTrackBatchSize(pending.length, ZTO_PALM_LIST_CONCURRENCY);
        const batches: string[][] = [];
        for (let i = 0; i < pending.length; i += size) batches.push(pending.slice(i, i + size));
        const total = pending.length;
        let done = 0;
        noteZtoPalmProgress(run, 'ផ្ទៀង track ម្តងទៀត 0/' + total + ' កញ្ចប់');
        await ztoPalmEach(batches, ZTO_PALM_LIST_CONCURRENCY, async (batch) => {
            if (!run.session.current()) return;
            await trackZtoPalmBatch(run, batch);
            done += batch.length;
            noteZtoPalmProgress(run, 'ផ្ទៀង track ម្តងទៀត ' + done + '/' + total + ' កញ្ចប់');
        });
        if (!run.session.current()) return null;
        pending = unproven(pending);
    }
    return pending;
}

export function ztoPalmReturnedScan(barcode: string, found: ZtoPalmEvidence): ZtoReturnedScan | null {
    if (typeof found.returnedAt !== 'string' || !found.returnedAt) return null;
    const sentOut = found.sentOutAt === found.returnedAt;
    return { barcode, at: found.returnedAt, misplaced: !sentOut && found.misplacedAt === found.returnedAt, sentOut,
        ...(typeof found.leftAt === 'string' && found.leftAt ? { leftAt: found.leftAt } : {}) };
}

function collectZtoPalmRows(out: ZtoPalmPull, candidate: ZtoPalmCandidate, found: ZtoPalmEvidence) {
    const from = typeof candidate.from === 'string' && candidate.from ? candidate.from : (typeof found.from === 'string' ? found.from : '');
    const base = { barcode: candidate.barcode, phone: candidate.phone, cod: candidate.cod, dod: candidate.dod };
    const arrivals = Array.isArray(found.arrivals) ? found.arrivals.filter((at) => typeof at === 'string' && at) : [];
    const closed = typeof found.ztoClosed === 'boolean' ? found.ztoClosed : null;
    for (const at of arrivals) out.rows.push(Object.assign({}, base, { at, ztoClosed: closed, skip: '', from: from }));
    if (!arrivals.length) out.otherScans++;
    if (typeof found.signedAt === 'string' && found.signedAt) {
        out.signed.push(candidate.barcode);
        out.signedRows.push(Object.assign({}, base, { at: found.signedAt, from: from }));
    }
    const back = ztoPalmReturnedScan(candidate.barcode, found);
    if (back) out.returned.push(back);
}

export async function fetchZtoPalmListAllPages(cfg: LookupConfig, from: string, to: string): Promise<ZtoPalmPull> {
    const run = newZtoPalmRun(cfg, from, to);
    const startedAt = Date.now();
    const { out, session } = run;
    noteZtoPalmProgress(run, 'អានបញ្ជីកញ្ចប់');
    run.headers = await ztoPalmHeaders(run);
    if (!run.headers) return out;
    run.pageQueue.push({ page: 1, tabs: ZTO_PALM_LIST_TABS, first: true });
    planZtoPalmPages(run, ztoPalmPageHint(cfg));
    await Promise.all(Array.from({ length: ZTO_PALM_LIST_CONCURRENCY }, () => ztoPalmWorker(run)));
    if (run.stop) throw run.stop;
    if (run.ended || !session.current()) return out;
    out.pages = lastZtoPalmPage(run.tabPages);
    out.candidates = run.candidates.size;
    out.failedPages = missingZtoPalmPages(run);
    const unverified = await retryZtoPalmEvidence(run);
    if (!unverified) return out;
    run.candidates.forEach((candidate, key) => {
        const found = run.evidence.get(key);
        if (found) collectZtoPalmRows(out, candidate, found);
    });
    out.total = out.rows.length;
    out.unverified = unverified;
    out.failedPages.sort((a, b) => a - b);
    if (!out.failedPages.length) rememberZtoPalmPages(cfg, run.tabPages);
    out.elapsedMs = elapsedSince(startedAt);
    return out;
}

export function setZtoListSyncNote(text: string) {
    viewState.ztoListSyncNote = text;
}
