import { getServerNow } from '../core/clock';
import { elapsedSince } from '../core/elapsed';
import { ztoState } from '../core/state';
import { getZoneDateKey } from '../core/timezone';
import { pickupBarcodeKey } from '../domain/pickup-marks';
import { ztoIdentityTargetTrusted } from '../platform/native';
import { lookupApiIsPalm, safeLookupReason } from '../services/lookup-mode';
import { ZTO_AUTO_LOOKUP_TIMEOUT_MS, buildLookupRequestHeaders, ztoIdToken } from '../services/lookup-request';
import { fetchWithTimeout } from '../services/network';
import { captureZtoSession } from '../services/zto-verdicts';
import { ztoListPositiveCount } from './zto-list-model';
import { noteZtoPalmSessionRejected } from './zto-palm-session';
import type { ZtoListBody, ZtoReturnedRead, ZtoReturnedScan, ZtoScanState, ZtoSignedRead, ZtoWireRow } from '../core/zto-types';
import type { LookupConfig, MaybeLookupConfig } from '../services/lookup-types';

type ZtoListMode = 'withSigned' | 'signed' | 'signedExact' | 'returned' | 'sent' | 'problem';
export type ZtoPalmQuery = { candidates?: boolean; tabs?: string[]; tracks?: string[] };

export type ZtoListFailure = Error & {
    notConfigured?: boolean; transient?: boolean; listReason?: string; httpStatus?: number; upstreamReason?: string; barcode?: string; scanReleaseHandled?: unknown; code?: unknown; reason?: unknown;
};

export type ZtoListPull = {
    rows: ZtoWireRow[]; signed: unknown[]; signedRows: ZtoWireRow[]; pages: number; total: number; pageLimit: number; site: string; siteName: string; otherScans: number;
    signedMismatch: number; signedMismatchTexts: string[]; signedDescExpected: string[]; signedState: string; returned: ZtoReturnedScan[];
    returnedState: string; sentState?: string; palm?: boolean; unverified?: string[]; failedPages?: number[]; candidates?: number; elapsedMs?: number;
};

export const ZTO_LIST_CLIENT_MAX_PAGES = 20;

export function ztoListPageLimit(body: { maxPages?: unknown } | null | undefined) {
    const pages = Number(body && body.maxPages);
    return Number.isInteger(pages) && pages > 0 ? Math.min(pages, ZTO_LIST_CLIENT_MAX_PAGES) : 3;
}

export const ZTO_LIST_IDENTITY_CODES = ['ZTO_IDENTITY_REQUIRED', 'ZTO_IDENTITY_UNAVAILABLE'];
export const ZTO_LIST_IDENTITY_SERVER_REASONS = ['idtoken:project-unset', 'idtoken:supabase-unset'];
export const ZTO_LIST_RANGE_MAX_DAYS = 31;
export const ZTO_SIGNED_DAY_CONCURRENCY = 3;
export const ZTO_SIGNED_SPLIT_MEMO_MS = 30 * 60 * 1000;

export function buildZtoListApiUrl(cfg: MaybeLookupConfig, from: string, to: string, page: number, mode?: ZtoListMode, palm?: ZtoPalmQuery) {
    if (!cfg || !cfg.url) return '';
    const raw = String(cfg.url).trim();
    const marker = '/.netlify/functions/zto-order-detail';
    const markerAt = raw.toLowerCase().indexOf(marker);
    const base = markerAt === -1 ? raw.split('?')[0] : raw.slice(0, markerAt) + marker;
    const extra = mode === 'signed' ? '&signed=1' : (mode === 'signedExact' ? '&signed=1&exact=1'
        : (mode === 'withSigned' ? '&withSigned=1' : (mode === 'returned' ? '&returned=1' : (mode === 'sent' ? '&sent=1'
            : (mode === 'problem' ? '&problem=1' : '')))));
    const isPalm = lookupApiIsPalm(cfg);
    let palmExtra = '';
    if (isPalm && palm && palm.candidates === true) palmExtra += '&candidates=1';
    if (isPalm && palm && Array.isArray(palm.tabs) && palm.tabs.length) palmExtra += '&tabs=' + encodeURIComponent(palm.tabs.join(','));
    if (isPalm && palm && Array.isArray(palm.tracks) && palm.tracks.length) palmExtra += '&tracks=' + encodeURIComponent(palm.tracks.join(','));
    return base + (isPalm ? '?palm=1&list=1' : '?list=1')
        + '&from=' + encodeURIComponent(from)
        + '&to=' + encodeURIComponent(to) + '&page=' + encodeURIComponent(String(page)) + extra + palmExtra;
}

export async function fetchZtoListPage(cfg: LookupConfig, from: string, to: string, page: number, mode?: ZtoListMode, palm?: ZtoPalmQuery, preparedHeaders?: Record<string, string> | null): Promise<ZtoListBody | null> {
    const session = captureZtoSession();
    const url = buildZtoListApiUrl(cfg, from, to, page, mode, palm);
    if (!url) return null;
    if (!ztoIdentityTargetTrusted(url)) {
        const untrusted: ZtoListFailure = new Error('ZTO_LIST_NOT_CONFIGURED');
        untrusted.listReason = 'host:untrusted';
        untrusted.notConfigured = true;
        throw untrusted;
    }
    let headers;
    if (preparedHeaders) {
        if (!session.current()) return null;
        headers = Object.assign({}, preparedHeaders);
    } else {
        const [built, idToken] = await Promise.all([buildLookupRequestHeaders(cfg), ztoIdToken()]);
        if (!session.current()) return null;
        if (!idToken) {
            const missing: ZtoListFailure = new Error('ZTO_LIST_NOT_CONFIGURED');
            missing.listReason = 'idtoken:missing';
            missing.notConfigured = true;
            throw missing;
        }
        built['X-Zoe-Id-Token'] = idToken;
        headers = built;
    }
    const out = await fetchWithTimeout(url, { headers: headers },
        ZTO_AUTO_LOOKUP_TIMEOUT_MS, 'ZTO list timed out', (r) => r.json().catch(() => null));
    const body = out.body;
    if (!body || typeof body !== 'object') {
        throw new Error('ZTO_LIST_INVALID');
    }
    if (body.enabled === false) {
        const err: ZtoListFailure = new Error('ZTO_LIST_NOT_CONFIGURED');
        err.listReason = safeLookupReason(body.reason);
        err.notConfigured = true;
        throw err;
    }
    const identityRefusal = ZTO_LIST_IDENTITY_CODES.indexOf(body.code) !== -1
        || (body.code === 'ZTO_CONFIG_INVALID' && ZTO_LIST_IDENTITY_SERVER_REASONS.indexOf(body.reason) !== -1);
    if (!out.res.ok && identityRefusal) {
        const refused: ZtoListFailure = new Error('ZTO_LIST_NOT_CONFIGURED');
        refused.listReason = safeLookupReason(body.reason) || 'idtoken:invalid';
        refused.notConfigured = true;
        refused.transient = body.code === 'ZTO_IDENTITY_UNAVAILABLE';
        refused.httpStatus = out.res.status;
        throw refused;
    }
    if (!out.res.ok || !Array.isArray(body.rows)) {
        if (out.res.status === 401 && lookupApiIsPalm(cfg) && session.current()) noteZtoPalmSessionRejected(cfg);
        const err: ZtoListFailure = new Error('ZTO_LIST_FAILED');
        err.httpStatus = out.res.status;
        err.upstreamReason = safeLookupReason(body.reason) || safeLookupReason(body.code);
        err.barcode = typeof body.barcode === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(body.barcode) ? body.barcode : '';
        throw err;
    }
    return body;
}

export function absorbZtoListSigned(out: Pick<ZtoListPull, 'site' | 'siteName' | 'signed' | 'signedRows'>, body: ZtoListBody) {
    if (!out.site && body.site) out.site = String(body.site);
    if (!out.siteName && body.siteName) out.siteName = String(body.siteName);
    if (Array.isArray(body.signed)) {
        for (let i = 0; i < body.signed.length; i++) out.signed.push(body.signed[i]);
    }
    if (Array.isArray(body.signedRows)) {
        for (let i = 0; i < body.signedRows.length; i++) {
            const row = body.signedRows[i];
            if (row && typeof row === 'object' && !Array.isArray(row)) out.signedRows.push(row);
        }
    }
}

export function ztoListRangeStart(start: string, to: string) {
    const end = Date.parse(String(to) + 'T00:00:00Z');
    if (!isFinite(end)) return start;
    const floor = new Date(end - (ZTO_LIST_RANGE_MAX_DAYS - 1) * 86400000).toISOString().slice(0, 10);
    return start < floor ? floor : start;
}

export async function fetchZtoReturnedPages(cfg: LookupConfig, from: string, to: string, problemFrom = from): Promise<ZtoReturnedRead> {
    const [back, sent] = await Promise.all([fetchZtoScanPages(cfg, from, to, 'returned'), fetchZtoScanPages(cfg, from, to, 'sent')]);
    const backKeys = new Set(back.returned.map((row) => pickupBarcodeKey(row.barcode)));
    const backShort = back.state === 'failed' || back.state === 'partial';
    const sends = backShort ? [] : sent.returned.filter((row) => !backKeys.has(pickupBarcodeKey(row.barcode)));
    const sentAt = new Map(backShort ? [] : sent.returned.map((row): [string, string] => [pickupBarcodeKey(row.barcode), row.at]));
    const today = getZoneDateKey(getServerNow(), 0);
    const problemTo = to > today && from <= today ? today : to;
    const problem: Awaited<ReturnType<typeof fetchZtoScanPages>> = sends.length ? await fetchZtoScanPages(cfg, ztoListRangeStart(problemFrom < from ? problemFrom : from, problemTo), problemTo, 'problem') : { returned: [], state: 'ok' };
    const problemAt = new Map(problem.returned.map((row) => [pickupBarcodeKey(row.barcode), row.at]));
    const unsure = problem.state === 'ok' ? null : { sentUnverified: true };
    const left = sends.map((row) => {
        const wrongPlace = problemAt.get(pickupBarcodeKey(row.barcode));
        return typeof wrongPlace === 'string' && wrongPlace <= row.at ? { ...row, misplaced: true, problemAt: wrongPlace, ...unsure } : { ...row, sentOut: true, ...unsure };
    });
    const problemShort = problem.state === 'failed' || problem.state === 'partial';
    const home = back.returned.map((row) => {
        const sentLaterAt = sentAt.get(pickupBarcodeKey(row.barcode)) || '';
        return sentLaterAt > row.at ? { ...row, sentLaterAt } : row;
    });
    return { returned: home.concat(left), state: back.state, sentState: sent.state === 'ok' && (problemShort || backShort) ? 'partial' : sent.state };
}

export async function fetchZtoScanPages(cfg: LookupConfig, from: string, to: string, kind: 'returned' | 'sent' | 'problem') {
    const out: { returned: ZtoReturnedScan[]; state: ZtoScanState } = { returned: [], state: 'failed' };
    const absorb = (body: ZtoListBody) => {
        const list = Array.isArray(body[kind]) ? body[kind] : [];
        for (let i = 0; i < list.length; i++) {
            const row = list[i];
            if (row && typeof row.barcode === 'string' && typeof row.at === 'string') out.returned.push({ barcode: row.barcode, at: row.at });
        }
    };
    const okField = kind + 'Ok';
    let first: ZtoListBody | null = null;
    try {
        first = await fetchZtoListPage(cfg, from, to, 1, kind);
    } catch (_) {
        return out;
    }
    if (!first) return out;
    if (first[kind] === null) {
        out.state = 'off';
        return out;
    }
    if (first[okField] !== true) return out;
    const pageLimit = ztoListPageLimit(first);
    absorb(first);
    let pages = Number(first.pages);
    if (!isFinite(pages) || pages < 1) pages = 1;
    let open = first.pagesUnknown === true;
    let read = 1;
    for (;;) {
        const last = Math.min(pages, pageLimit);
        if (last <= read) break;
        const work = [];
        for (let page = read + 1; page <= last; page++) work.push(fetchZtoListPage(cfg, from, to, page, kind).catch(() => null));
        const more = await Promise.all(work);
        for (let i = 0; i < more.length; i++) {
            const body = more[i];
            if (!body || body[okField] !== true) {
                out.state = 'partial';
                return out;
            }
            absorb(body);
        }
        read = last;
        if (!open) break;
        const tail = more[more.length - 1] as ZtoListBody;
        const tailPages = Number(tail.pages);
        if (isFinite(tailPages) && tailPages > 0) pages = tailPages;
        open = tail.pagesUnknown === true;
        if (!open && pages <= read) break;
    }
    out.state = pages > pageLimit ? 'partial' : 'ok';
    return out;
}

export function ztoListDayKeys(from: unknown, to: unknown) {
    const out: string[] = [];
    const shape = /^\d{4}-\d{2}-\d{2}$/;
    const a = String(from === undefined || from === null ? '' : from);
    const b = String(to === undefined || to === null ? '' : to);
    if (!shape.test(a) || !shape.test(b) || b < a) return out;
    const start = Date.parse(a + 'T00:00:00Z');
    if (!isFinite(start)) return out;
    for (let i = 0; i < ZTO_LIST_RANGE_MAX_DAYS; i++) {
        const day = new Date(start + i * 86400000).toISOString().slice(0, 10);
        if (day > b) break;
        out.push(day);
    }
    return out;
}

export async function fetchZtoSignedCodes(cfg: LookupConfig, from: string, to: string): Promise<ZtoSignedRead | null> {
    const session = captureZtoSession();
    const days = ztoListDayKeys(from, to);
    const split = days.length >= 2 && !!ztoState.ztoSignedSplitAt && elapsedSince(ztoState.ztoSignedSplitAt) < ZTO_SIGNED_SPLIT_MEMO_MS
        && String(from) <= ztoState.ztoSignedSplitFrom;
    let whole: ZtoSignedRead | null = null;
    if (!split) {
        whole = await fetchZtoSignedPages(cfg, from, to);
        if (!whole || !whole.measured || !whole.truncated) return whole;
        if (days.length < 2 || !session.current()) return whole;
        ztoState.ztoSignedSplitAt = Date.now();
        ztoState.ztoSignedSplitFrom = String(from);
    }
    const out: ZtoSignedRead & { signedRows: ZtoWireRow[] } = { measured: true, codes: whole ? whole.codes.slice() : [], signedRows: whole && Array.isArray(whole.signedRows) ? whole.signedRows.slice() : [], truncated: false, partial: false, signedMismatch: 0 };
    let daysMismatch = 0;
    let measuredDays = 0;
    let unmeasuredDays = 0;
    let firstErr: unknown = null;
    let next = 0;
    const worker = async () => {
        while (next < days.length) {
            if (!session.current()) { out.partial = true; return; }
            const day = days[next];
            if (day === undefined) return;
            next++;
            let got: ZtoSignedRead | null = null;
            try {
                got = await fetchZtoSignedPages(cfg, day, day);
            } catch (e) {
                got = null;
                if (!whole && !firstErr) { firstErr = e; next = days.length; }
            }
            if (!got || !got.measured || got.partial) out.partial = true;
            if (!got) continue;
            if (got.measured) measuredDays++;
            else unmeasuredDays++;
            if (got.truncated) out.truncated = true;
            daysMismatch += ztoListPositiveCount(got.signedMismatch);
            for (const code of got.codes) out.codes.push(code);
            if (Array.isArray(got.signedRows)) out.signedRows.push(...got.signedRows);
        }
    };
    const workers = [];
    for (let w = 0; w < ZTO_SIGNED_DAY_CONCURRENCY && w < days.length; w++) workers.push(worker());
    await Promise.all(workers);
    if (!whole && firstErr && !measuredDays) throw firstErr;
    if (!whole && unmeasuredDays && !measuredDays) return { measured: false, codes: [], truncated: false, partial: false };
    out.signedMismatch = Math.max(whole ? ztoListPositiveCount(whole.signedMismatch) : 0, daysMismatch);
    return out;
}

export async function fetchZtoSignedPages(cfg: LookupConfig, from: string, to: string): Promise<ZtoSignedRead | null> {
    const first = await fetchZtoListPage(cfg, from, to, 1, 'signedExact');
    if (!first) return null;
    if (first.signedOk !== true || !Array.isArray(first.signed)) return { measured: false, codes: [], truncated: false, partial: false };
    const pageLimit = ztoListPageLimit(first);
    const codes = first.signed.slice();
    const signedRows = Array.isArray(first.signedRows) ? first.signedRows.slice() : [];
    let signedMismatch = ztoListPositiveCount(first.signedMismatch);
    const reported = Number(first.pages);
    let pages = isFinite(reported) && reported > 0 ? reported : 1;
    let open = first.pagesUnknown === true;
    let read = 1;
    let partial = false;
    for (;;) {
        const last = Math.min(pages, pageLimit);
        if (last <= read) break;
        const work = [];
        for (let page = read + 1; page <= last; page++) work.push(fetchZtoListPage(cfg, from, to, page, 'signedExact').catch(() => null));
        const more = await Promise.all(work);
        for (let i = 0; i < more.length; i++) {
            const body = more[i];
            if (body && body.signedOk === true && Array.isArray(body.signed)) {
                for (let j = 0; j < body.signed.length; j++) codes.push(body.signed[j]);
                if (Array.isArray(body.signedRows)) signedRows.push(...body.signedRows);
                signedMismatch += ztoListPositiveCount(body.signedMismatch);
            } else {
                partial = true;
            }
        }
        read = last;
        const tail = more[more.length - 1];
        if (!open || partial || !tail) break;
        const tailPages = Number(tail.pages);
        if (isFinite(tailPages) && tailPages > 0) pages = tailPages;
        open = tail.pagesUnknown === true;
    }
    return { measured: true, codes: codes, signedRows: signedRows, truncated: pages > pageLimit, partial: partial, signedMismatch: signedMismatch };
}
