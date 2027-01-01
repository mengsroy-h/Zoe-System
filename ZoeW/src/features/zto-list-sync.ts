import { viewState } from '../core/view-state';
import { fieldValue, setFieldValue } from '../app/refs';
import { dataState, ztoState } from '../core/state';
import { getServerClockBounds, getServerNow } from '../core/clock';
import { appLocalStore, safeStoreSet } from '../core/storage';
import { ZTO_LISTSYNC_KEY } from '../core/storage-keys';
import { ztoExpectedTexts, ztoMismatchTexts } from '../core/text';
import { getZoneDateKey } from '../core/timezone';
import { pickupBarcodeKey } from '../domain/pickup-marks';
import { lookupApiIsPalm } from '../services/lookup-mode';
import { requestPinBeforeConfig } from './pin';
import { checkZtoStatusForBarcode, ztoOldestOpenStamp, ztoOpenSinceDay } from './zto-signed-sweep';
import { removeReturnedZtoBarcodes } from './zto-returned';
import { requestDailyArchive } from '../services/db-listeners';
import { dailyScopeLoaded, watchDailyArchive } from '../services/daily-window';
import { debouncedRenderAfterHistorySync } from '../services/network';
import { closeModal, openModalHelper } from '../ui/modal';
import { showToast } from '../ui/toast';
import type { ZtoListBody, ZtoWireRow } from '../core/zto-types';
import type { LookupConfig } from '../services/lookup-types';
import { captureZtoSession } from '../services/zto-verdicts';
import { drawerAction } from '../ui/drawer-state';
import { isPinFlowPending } from './pin-flow';
import { ZTO_LIST_CLIENT_MAX_PAGES, absorbZtoListSigned, fetchZtoListPage, fetchZtoReturnedPages, ztoListPageLimit } from './zto-list-fetch';
import { renderZtoListSyncPreview } from './zto-list-import';
import { ZTO_LIST_SERVER_CONFIG_REASONS, noteZtoListSignedCodes, ztoListPositiveCount, ztoListRowNeedsSignedProbe, ztoListSignedEvidence, ztoListSignedProbe, ztoListSiteText } from './zto-list-model';
import { fetchZtoPalmListAllPages, setZtoListSyncNote } from './zto-palm-pull';
import { ZTO_BRANCH_UNSET_REASONS, ZTO_BRANCH_UNSET_TEXT, notePalmSiteName, palmRefreshAvailable, palmRefreshHeld, palmSessionLostText, refreshZtoPalmSession } from './zto-palm-session';
import { ZTO_FAST_MODE_HINT, refreshZtoListSyncUi, ztoFastModeIsOn, ztoListSyncEnabled, ztoStatusFeatureConfig, ztoStatusSecretIsLocked } from './zto-switches';
import type { ZtoListFailure, ZtoListPull } from './zto-list-fetch';

export { ZTO_FAST_MODE_HINT, refreshZtoListSyncUi, ztoListSyncEnabled } from './zto-switches';
export { ZTO_LIST_PREVIEW_ROWS, ZTO_LIST_SERVER_CONFIG_REASONS, ZTO_LIST_SKIP_TEXT, classifyZtoListRows, noteZtoListSignedCodes, ztoListCloseTargets, ztoListPositiveCount, ztoListReasonIsDefinitive, ztoListRowAgeState, ztoListRowNeedsSignedProbe, ztoListRowOf, ztoListSignedEvidence, ztoListSignedProbe, ztoListSignedRowIndex, ztoListSignedVerdict, ztoListSiteText, ztoListSkipText, ztoListTrashLabel, ztoPickupVerdictOf } from './zto-list-model';
export type { ZtoListRow } from './zto-list-model';
export { ZTO_LIST_CLIENT_MAX_PAGES, ZTO_LIST_IDENTITY_CODES, ZTO_LIST_IDENTITY_SERVER_REASONS, ZTO_LIST_RANGE_MAX_DAYS, ZTO_SIGNED_DAY_CONCURRENCY, ZTO_SIGNED_SPLIT_MEMO_MS, absorbZtoListSigned, buildZtoListApiUrl, fetchZtoListPage, fetchZtoReturnedPages, fetchZtoScanPages, fetchZtoSignedCodes, fetchZtoSignedPages, ztoListDayKeys, ztoListPageLimit, ztoListRangeStart } from './zto-list-fetch';
export { ZTO_PALM_LIST_CONCURRENCY, ZTO_PALM_LIST_MAX_PAGES, ZTO_PALM_LIST_PAGE_TRIES_MAX, ZTO_PALM_LIST_RETRY_MS, ZTO_PALM_LIST_TABS, ZTO_PALM_TRACK_BATCH, ZTO_PALM_TRACK_PASSES_MAX, fetchZtoPalmListAllPages, fetchZtoPalmPage, setZtoListSyncNote, ztoPalmPageHint, ztoPalmPageRetryable, ztoPalmTrackBatchSize } from './zto-palm-pull';
export { ZTO_LIST_IMPORT_CONCURRENCY, ZTO_LIST_IMPORT_MAX, ZTO_PALM_UNVERIFIED_SHOWN, importZtoListRows, markZtoListRowPickedUp, renderZtoListSyncPreview, ztoListImportProof, ztoListSignedNote } from './zto-list-import';

export const ZTO_LIST_DEFAULT_DAYS = 4;

export const ZTO_LIST_SIGNED_PROBE_MAX = 20;

export const ZTO_LIST_PROBE_CONCURRENCY = 4;

export function drawerZtoListSyncFlow() {
    drawerAction(function () {
        if (!ztoFastModeIsOn()) {
            showToast(ZTO_FAST_MODE_HINT);
            return;
        }
        if (!ztoListSyncEnabled()) {
            safeStoreSet(appLocalStore, ZTO_LISTSYNC_KEY, '1');
            refreshZtoListSyncUi();
            showToast('✅ បើកការទាញបញ្ជីពី ZTO — សាខាមកពីគណនីដែលចូលប្រព័ន្ធ');
            return;
        }
        safeStoreSet(appLocalStore, ZTO_LISTSYNC_KEY, '0');
        refreshZtoListSyncUi();
        showToast('ℹ️ បិទរួច ៖ ប៊ូតុងបញ្ជី ZTO ត្រូវលាក់វិញ');
    });
}

export async function resolveZtoListSignedVerdicts(cfg: LookupConfig | null | undefined, rows: ZtoWireRow[]) {
    const session = captureZtoSession();
    if (!cfg || !Array.isArray(rows)) return 0;
    const bounds = getServerClockBounds();
    if (!bounds) return 0;
    const now = bounds.lowerMs;
    const seen = new Set<string>();
    const pending: { key: string; code: string }[] = [];
    for (const row of rows) {
        if (!ztoListRowNeedsSignedProbe(row, now)) continue;
        const key = pickupBarcodeKey(row.barcode);
        if (seen.has(key)) continue;
        seen.add(key);
        pending.push({ key: key, code: String(row.barcode) });
        if (pending.length >= ZTO_LIST_SIGNED_PROBE_MAX) break;
    }
    let measured = 0;
    let next = 0;
    let done = 0;
    let lost = false;
    const worker = async () => {
        while (next < pending.length) {
            if (!session.current() || navigator.onLine === false) return;
            const job = pending[next];
            if (!job) return;
            next++;
            let verdict: boolean | null = null;
            try {
                const out = await checkZtoStatusForBarcode(cfg, job.code);
                verdict = out && typeof out.closed === 'boolean' ? out.closed : null;
            } catch (e) {
                verdict = null;
            }
            if (!session.current()) { lost = true; return; }
            done++;
            setZtoListSyncNote('⏳ កំពុងពិនិត្យស្ថានភាព ZTO ' + done + '/' + pending.length + '...');
            if (typeof verdict === 'boolean') {
                ztoListSignedProbe.set(job.key, verdict);
                measured++;
            }
        }
    };
    const workers = [];
    for (let w = 0; w < ZTO_LIST_PROBE_CONCURRENCY && w < pending.length; w++) workers.push(worker());
    await Promise.all(workers);
    return lost ? 0 : measured;
}

export async function fetchZtoListAllPages(cfg: LookupConfig, from: string, to: string): Promise<ZtoListPull> {
    if (lookupApiIsPalm(cfg)) return fetchZtoPalmListAllPages(cfg, from, to);
    const out: ZtoListPull = { rows: [], signed: [], signedRows: [], pages: 0, total: 0, pageLimit: ZTO_LIST_CLIENT_MAX_PAGES, site: '', siteName: '', otherScans: 0, signedMismatch: 0,
        signedMismatchTexts: [], signedDescExpected: [], signedState: 'none', returned: [], returnedState: 'failed', sentState: 'failed' };
    const returnedRun = fetchZtoReturnedPages(cfg, from, to, ztoOpenSinceDay(ztoOldestOpenStamp(dataState.scanHistory), from));
    let arrivalTotals = 0;
    const absorb = (body: ZtoListBody | null, arrival: boolean) => {
        if (!body) return;
        out.signedMismatch += ztoListPositiveCount(body.signedMismatch) + ztoListPositiveCount(body.signedListMismatch);
        ztoMismatchTexts(body.signedMismatchTexts, out.signedMismatchTexts);
        ztoMismatchTexts(body.signedListMismatchTexts, out.signedMismatchTexts);
        if (!out.signedDescExpected.length) out.signedDescExpected = ztoExpectedTexts(body.signedDescExpected);
        if (arrival) {
            for (const row of body.rows) out.rows.push(row);
            const reportedTotal = Number(body.total);
            if (isFinite(reportedTotal) && reportedTotal > out.total) out.total = reportedTotal;
            if (isFinite(reportedTotal) && reportedTotal > 0) arrivalTotals += reportedTotal;
            const other = Number(body.otherScans);
            if (isFinite(other) && other > 0) out.otherScans += other;
        }
        absorbZtoListSigned(out, body);
    };
    const first = await fetchZtoListPage(cfg, from, to, 1, 'withSigned');
    if (!first) return out;
    out.pageLimit = ztoListPageLimit(first);
    absorb(first, true);
    const settleReturned = async () => {
        const back = await returnedRun;
        out.returned = back.returned;
        out.returnedState = back.state;
        out.sentState = back.sentState;
    };
    const reported = Number(first.pages);
    out.pages = isFinite(reported) && reported > 0 ? reported : 1;
    const metaless = first.pagesUnknown === true;
    let arrivalOpen = metaless;
    let signedPages = Number(first.signedPages);
    if (first.signedOk !== true || !isFinite(signedPages)) signedPages = 0;
    let signedOpen = first.signedOk === true && first.signedPagesUnknown === true;
    let readArrival = 1;
    let readSigned = first.signedOk === true ? 1 : 0;
    let signedFailed = false;
    for (;;) {
        const last = Math.min(out.pages, out.pageLimit);
        const signedLast = signedFailed ? readSigned : Math.min(signedPages, out.pageLimit);
        if (last <= readArrival && signedLast <= readSigned) break;
        const arrivalWork: Promise<ZtoListBody | null>[] = [];
        for (let page = readArrival + 1; page <= last; page++) {
            arrivalWork.push(fetchZtoListPage(cfg, from, to, page, page > readSigned && page <= signedLast ? 'withSigned' : undefined));
        }
        const signedOnlyPages: number[] = [];
        const signedWork: Promise<ZtoListBody | null>[] = [];
        for (let page = readSigned + 1; page <= signedLast; page++) {
            if (page > readArrival && page <= last) continue;
            signedOnlyPages.push(page);
            signedWork.push(fetchZtoListPage(cfg, from, to, page, 'signed').catch(() => null));
        }
        const signedSettled = Promise.all(signedWork);
        const more = await Promise.all(arrivalWork);
        const extraSigned = await signedSettled;
        let signedTail: { pages: unknown; unknown: boolean } | null = null;
        for (const body of more) absorb(body, true);
        for (let i = 0; i < more.length; i++) {
            const page = readArrival + 1 + i;
            const body = more[i];
            if (!body || page <= readSigned || page > signedLast) continue;
            if (body.signedOk !== true) signedFailed = true;
            else if (page === signedLast) signedTail = { pages: body.signedPages, unknown: body.signedPagesUnknown === true };
        }
        for (const [i, body] of extraSigned.entries()) {
            if (!body || body.signedOk !== true) signedFailed = true;
            else if (signedOnlyPages[i] === signedLast) signedTail = { pages: body.pages, unknown: body.pagesUnknown === true };
            absorb(body, false);
        }
        if (arrivalOpen) {
            const tail = more.length ? more[more.length - 1] : null;
            const tailPages = tail ? Number(tail.pages) : NaN;
            if (tail && isFinite(tailPages) && tailPages > 0) out.pages = tailPages;
            arrivalOpen = !!tail && tail.pagesUnknown === true;
        }
        if (signedOpen) {
            const tailPages = signedTail ? Number(signedTail.pages) : NaN;
            if (!signedFailed && isFinite(tailPages)) signedPages = tailPages;
            signedOpen = !signedFailed && !!signedTail && signedTail.unknown;
        }
        readArrival = Math.max(readArrival, last);
        readSigned = Math.max(readSigned, signedLast);
        if (!arrivalOpen && !signedOpen) break;
    }
    if (metaless) out.total = Math.max(out.total, arrivalTotals);
    if (first.signedOk === true) {
        out.signedState = signedFailed ? 'partial'
            : (signedPages > out.pageLimit ? 'partial' : 'ok');
    } else if (first.signed === null) {
        out.signedState = 'off';
    } else if (first.signedOk === false) {
        out.signedState = 'failed';
    }
    await settleReturned();
    return out;
}

export function ztoListSyncRangeFromInputs() {
    const fromValue = fieldValue('ztoListSyncFrom');
    const toValue = fieldValue('ztoListSyncTo');
    const from = fromValue ? String(fromValue).trim() : '';
    const to = toValue ? String(toValue).trim() : '';
    const shape = /^\d{4}-\d{2}-\d{2}$/;
    if (!shape.test(from) || !shape.test(to) || to < from) return null;
    return { from: from, to: to };
}

export async function runZtoListSyncPreview() {
    const session = captureZtoSession();
    const cfg = ztoStatusFeatureConfig();
    if (!cfg) {
        showToast('⚠️ ត្រូវកំណត់ API ស្វែងរក ZTO ជាមុនសិន');
        return;
    }
    if (ztoStatusSecretIsLocked(cfg)) {
        showToast('🔒 សូមវាយ PIN ម្តងជាមុន ដើម្បីទាញបញ្ជីពី ZTO');
        if (!isPinFlowPending()) requestPinBeforeConfig(openZtoListSyncModal, 'ztoListSync');
        return;
    }
    if (navigator.onLine === false) {
        showToast('⚠️ ក្រៅបណ្ដាញ — មិនអាចទាញបញ្ជីពី ZTO បានទេ');
        return;
    }
    if (ztoState.ztoListSyncInFlight) {
        showToast('⏳ កំពុងទាញបញ្ជីពី ZTO រួចហើយ...');
        return;
    }
    const range = ztoListSyncRangeFromInputs();
    if (!range) {
        showToast('⚠️ ជួរកាលបរិច្ឆេទមិនត្រឹមត្រូវ — ថ្ងៃបញ្ចប់ត្រូវនៅក្រោយថ្ងៃចាប់ផ្តើម');
        return;
    }
    ztoState.ztoListSyncInFlight = true;
    setZtoListSyncNote('⏳ កំពុងទាញបញ្ជីពី ZTO...');
    ztoListSignedProbe.clear();
    ztoListSignedEvidence.clear();
    try {
        const pulled = await fetchZtoListAllPages(cfg, range.from, range.to);
        if (!session.current()) return;
        const rows = pulled.rows;
        noteZtoListSignedCodes(pulled.signed);
        if (pulled.palm !== true) await resolveZtoListSignedVerdicts(cfg, rows);
        if (!session.current()) return;
        if (pulled.siteName || pulled.site) viewState.ztoListSyncSite = ztoListSiteText(pulled.siteName, pulled.site);
        if (pulled.palm === true) notePalmSiteName(pulled.site, pulled.siteName);
        ztoState.ztoListSyncResult = {
            verifiedAt: Date.now(),
            verifiedServerAt: getServerNow(),
            rows: rows,
            signedRows: pulled.signedRows,
            from: range.from,
            to: range.to,
            total: pulled.total || rows.length,
            truncated: pulled.pages > pulled.pageLimit,
            site: pulled.site,
            siteName: pulled.siteName,
            otherScans: pulled.otherScans,
            signedMismatch: pulled.signedMismatch,
            signedMismatchTexts: pulled.signedMismatchTexts,
            signedDescExpected: pulled.signedDescExpected,
            signedCount: ztoListSignedEvidence.size,
            signedState: pulled.signedState,
            pageLimit: pulled.pageLimit,
            palm: pulled.palm === true,
            unverified: Array.isArray(pulled.unverified) ? pulled.unverified : [],
            failedPages: Array.isArray(pulled.failedPages) ? pulled.failedPages : [],
            candidates: ztoListPositiveCount(pulled.candidates),
            elapsedMs: ztoListPositiveCount(pulled.elapsedMs),
            returned: Array.isArray(pulled.returned) ? pulled.returned : [],
            signed: Array.isArray(pulled.signed) ? pulled.signed : [],
            returnedState: pulled.returnedState,
            sentState: pulled.sentState
        };
        renderZtoListSyncPreview();
        if (ztoState.ztoListSyncResult.signedState === 'ok') removeReturnedZtoBarcodes(ztoState.ztoListSyncResult.returned, dataState.scanHistory, ztoState.ztoListSyncResult.signed);
        showToast('✅ ទាញបញ្ជីពី ZTO បាន ' + rows.length + ' ជួរដេក');
    } catch (caught) {
        const e = caught as ZtoListFailure | null;
        if (!session.current()) return;
        ztoState.ztoListSyncResult = null;
        ztoListSignedProbe.clear();
        ztoListSignedEvidence.clear();
        renderZtoListSyncPreview();
        if (e && e.notConfigured) {
            const reason = e.listReason || 'site:no-account';
            if (reason === 'idtoken:supabase-unset') {
                setZtoListSyncNote('⚠️ Server មិនទាន់កំណត់ SUPABASE_URL និង SUPABASE_PUBLISHABLE_KEY នៅ Netlify — សូមមើល ZTO-SETUP-KH.md ផ្នែក ៤គ');
                showToast('⚠️ មុខងារបញ្ជី ZTO មិនទាន់កំណត់នៅ server');
            } else if (reason === 'idtoken:supabase-unreachable') {
                setZtoListSyncNote('⚠️ ផ្ទៀងផ្ទាត់ហាងជាមួយ Server មិនបាន — សូមសាកម្ដងទៀត');
                showToast('⚠️ ទាញបញ្ជីពី ZTO មិនបាន — សូមសាកម្ដងទៀត');
            } else if (reason === 'site:palm-other-branch') {
                setZtoListSyncNote('🏢 គណនី ZoeW នេះជាសាខាផ្សេងពីគណនី ZTO — សូម Login ZTO របស់សាខានេះក្នុង «API ស្វែងរកអតិថិជន»');
                showToast('ℹ️ គណនី ZTO ជាសាខាផ្សេងពីគណនី ZoeW នេះ');
            } else if (reason === 'site:palm-missing') {
                setZtoListSyncNote('🔑 គណនី ZTO នេះគ្មានលេខសាខា — សូម Login ZTO ម្តងទៀតក្នុង «API ស្វែងរកអតិថិជន»');
                showToast('ℹ️ គណនី ZTO នេះគ្មានលេខសាខា');
            } else if (reason === 'site:tenant-expired' || reason === 'site:tenant-revoked') {
                setZtoListSyncNote(reason === 'site:tenant-expired' ? '🏢 ហាងនេះផុតកំណត់ — សូមទាក់ទងអ្នកលក់ដើម្បីពន្យារ' : '🏢 ហាងនេះត្រូវបានបិទ — សូមទាក់ទងអ្នកលក់');
                showToast('ℹ️ ហាងនេះមិនអាចទាញបញ្ជី ZTO បានទេ');
            } else if (ZTO_BRANCH_UNSET_REASONS.indexOf(reason) !== -1) {
                setZtoListSyncNote('🏢 ' + ZTO_BRANCH_UNSET_TEXT + ' (' + reason + ')');
                showToast('ℹ️ គណនីនេះមិនទាន់ភ្ជាប់នឹងសាខា ZTO ទេ');
            } else if (reason.indexOf('site:') === 0) {
                setZtoListSyncNote('🏢 គណនីនេះគ្មានលេខសាខា ZTO — សូមទាក់ទងអ្នកគ្រប់គ្រងប្រព័ន្ធ');
                showToast('ℹ️ គណនីនេះមិនទាន់ភ្ជាប់នឹងសាខា ZTO ទេ');
            } else if (reason.indexOf('idtoken:') === 0 && ZTO_LIST_SERVER_CONFIG_REASONS.indexOf(reason) === -1) {
                setZtoListSyncNote('⚠️ ផ្ទៀងផ្ទាត់គណនីជាមួយ Server មិនបាន (' + reason + ') — សូមសាកម្ដងទៀត · នៅតែមិនបាន ➜ ចាកចេញ ហើយចូលប្រព័ន្ធវិញ');
                showToast('⚠️ ទាញបញ្ជីពី ZTO មិនបាន — សូមសាកម្ដងទៀត');
            } else {
                setZtoListSyncNote('⚠️ មុខងារបញ្ជីមិនទាន់កំណត់នៅ Netlify ('
                    + reason + ') — សូមមើល ZTO-SETUP-KH.md ផ្នែក ៤គ');
                showToast('⚠️ មុខងារបញ្ជី ZTO មិនទាន់កំណត់នៅ server');
            }
        } else if (e && e.httpStatus === 401 && lookupApiIsPalm(cfg) && palmRefreshHeld(cfg)) {
            setZtoListSyncNote('⚙️ ' + ZTO_BRANCH_UNSET_TEXT + ' — Login ZTO នៅរក្សាទុក ហើយដំណើរការវិញដោយខ្លួនឯង');
            showToast('⚠️ ' + ZTO_BRANCH_UNSET_TEXT);
        } else if (e && e.httpStatus === 401 && lookupApiIsPalm(cfg) && palmRefreshAvailable(cfg)) {
            setZtoListSyncNote('🔄 Session ZTO ផុតកំណត់ — កំពុង Login ឡើងវិញដោយស្វ័យប្រវត្តិ ➜ សូមទាញម្តងទៀតបន្តិចទៀត');
            showToast('ℹ️ កំពុង Login ZTO ឡើងវិញ');
        } else if (e && e.httpStatus === 401 && lookupApiIsPalm(cfg)) {
            const lost = palmSessionLostText(cfg, e.upstreamReason as string);
            setZtoListSyncNote('🔑 ' + lost + ' — សូម Login ZTO ម្តងទៀតក្នុង «API ស្វែងរកអតិថិជន» រួចទាញម្តងទៀត');
            showToast('⚠️ ' + lost + ' — សូម Login ZTO ម្តងទៀត');
        } else {
            const detail = e && e.httpStatus ? ' (HTTP ' + e.httpStatus + (e.upstreamReason ? ' · ' + e.upstreamReason : '') + (e.barcode ? ' · Barcode ' + e.barcode : '') + ')' : '';
            setZtoListSyncNote('⚠️ ទាញបញ្ជីពី ZTO មិនបាន' + detail + ' — សូមសាកម្ដងទៀត');
            showToast('⚠️ ទាញបញ្ជីពី ZTO មិនបាន — សូមសាកម្ដងទៀត');
        }
    } finally {
        if (session.ownsLock()) {
            ztoState.ztoListSyncInFlight = false;
            if (session.current() && typeof debouncedRenderAfterHistorySync === 'function') debouncedRenderAfterHistorySync();
        }
        if (session.current() && lookupApiIsPalm(cfg)) refreshZtoPalmSession();
    }
}

export function openZtoListSyncModal() {
    const cfg = ztoStatusFeatureConfig();
    if (!cfg) {
        showToast('⚠️ ត្រូវកំណត់ API ស្វែងរក ZTO ជាមុនសិន');
        return;
    }
    if (!ztoFastModeIsOn()) {
        showToast(ZTO_FAST_MODE_HINT);
        return;
    }
    if (!ztoListSyncEnabled()) {
        showToast(ZTO_FAST_MODE_HINT);
        return;
    }
    if (ztoStatusSecretIsLocked(cfg)) {
        showToast('🔒 សូមវាយ PIN ម្តងជាមុន ដើម្បីទាញបញ្ជីពី ZTO');
        if (!isPinFlowPending()) requestPinBeforeConfig(openZtoListSyncModal, 'ztoListSync');
        return;
    }
    const now = getServerNow();
    if (!fieldValue('ztoListSyncFrom')) setFieldValue('ztoListSyncFrom', getZoneDateKey(now, -(ZTO_LIST_DEFAULT_DAYS - 1)));
    if (!fieldValue('ztoListSyncTo')) setFieldValue('ztoListSyncTo', getZoneDateKey(now, 0));
    ztoState.ztoListSyncResult = null;
    if (!ztoState.ztoListSyncInFlight) {
        ztoListSignedProbe.clear();
        ztoListSignedEvidence.clear();
    }
    requestDailyArchive();
    renderZtoListSyncPreview();
    setZtoListSyncNote('🏢 សាខាមកពីគណនីដែលចូលប្រព័ន្ធ — ជ្រើសជួរកាលបរិច្ឆេទ រួចចុច «📥 ទាញបញ្ជី»');
    openModalHelper('ztoListSyncModal');
}

watchDailyArchive(() => {
    if (dailyScopeLoaded('') && ztoState.ztoListSyncResult && !ztoState.ztoListSyncInFlight) renderZtoListSyncPreview();
});

export function closeZtoListSyncModal() {
    ztoState.ztoListSyncResult = null;
    if (!ztoState.ztoListSyncInFlight) {
        ztoListSignedProbe.clear();
        ztoListSignedEvidence.clear();
    }
    closeModal('ztoListSyncModal');
}
