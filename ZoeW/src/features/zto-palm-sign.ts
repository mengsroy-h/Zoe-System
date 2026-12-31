import { rowOperationActive } from '../services/row-operation-lock';
import { PALM_KEY_REFUSED_TEXT, endpoint, failureMessage, headersFor, palmKeyRefused, palmSignConfigKey, recordPalmSignResult, requestPalmSignWithConfirmation } from '../services/palm-sign-transport';
import { canQueuePalmSign } from './palm-sign-context';
import { palmSignOutboxState } from './palm-sign-queue-view';
import { persistPalmSignJob } from './palm-sign-runner';
import { capturePalmSignPhoto } from '../services/palm-sign-camera';
import { dataState, firebaseState, securityState } from '../core/state';
import { palmSignState, type PalmSignResult, type PalmSignConfirmation } from '../core/palm-sign-state';
import { modalIsOpen } from '../core/modals';
import { shopScope } from '../core/shop-scope';
import { appLocalStore, safeStoreGet } from '../core/storage';
import { barcodeSignIdentity, itemHasRestoreMarkers } from '../domain/barcode';
import { itemHasLiveTrashClaim } from '../domain/trash-claim';
import { getServerNow } from '../core/clock';
import { isPinFlowPending, resumeInSameSession } from './pin-flow';
import { requestPinBeforeConfig } from './pin';
import { noteZtoPalmSessionRejected, refreshZtoPalmSession } from './zto-palm-session';
import { barcodeSignedInZto } from './zto-final-marks';
import { fetchWithTimeout } from '../services/network';
import { playBeep, primeBeep } from '../services/history-write';
import { hapticScan } from '../platform/haptics';
import { closeModal, openModalHelper } from '../ui/modal';
import { showToast } from '../ui/toast';
import { reportPalmSignRefusal } from '../services/palm-sign-report';
import { lookupApiIsPalm, getLookupApiConfig } from '../services/lookup-mode';
import type { ParcelBarcode, ParcelRow } from '../domain/parcel';
import type { LookupConfig, MaybeLookupConfig } from '../services/lookup-types';
import { must, fieldsOf, failureOf } from '../core/check';
import { roundMoney } from '../core/money';

const pendingPalmSignPhotos = new Map<string, { current: () => boolean }>();

export function palmSignMode() {
    const cfg = getLookupApiConfig();
    return !!(cfg?.enabled && lookupApiIsPalm(cfg));
}

export function refreshPalmSignMode() {
    palmSignState.mode = palmSignMode();
    palmSignState.generation++;
    pendingPalmSignPhotos.clear();
    if (modalIsOpen('ztoPalmSignModal')) closeModal('ztoPalmSignModal');
}

export const PALM_SIGN_STATUS_CONCURRENCY = 4;

export const PALM_SIGN_SEND_CONCURRENCY = 3;

async function runPool<T>(items: T[], limit: number, work: (item: T) => Promise<boolean | void>) {
    let next = 0;
    let stopped = false;
    const lane = async () => {
        while (!stopped && next < items.length) {
            const item = items[next++];
            if (item !== undefined && await work(item) === false) stopped = true;
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
}

function sameCustomerOpenRows(item: ParcelRow | null | undefined) {
    const phone = item?.phone;
    if (typeof phone !== 'string' || !phone || phone === 'គ្មានលេខ') return [];
    return dataState.scanHistory.filter((row) => row && row.id !== item.id && row.phone === phone && Array.isArray(row.barcodes)
        && !rowOperationActive(row) && !itemHasRestoreMarkers(row) && !row.clearClaim && !itemHasLiveTrashClaim(row, getServerNow()))
        .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0) || String(b.scanDate || '').localeCompare(String(a.scanDate || '')));
}

function palmSignJobCodes() {
    return new Set([...palmSignOutboxState.rows, ...palmSignOutboxState.recoveryRows].map((row) => row?.code).filter((code) => typeof code === 'string'));
}

export function palmSignScannedMoney() {
    let cod = 0;
    let dod = 0;
    let count = 0;
    for (const code of palmSignState.selectedCodes) {
        if (!palmSignState.codes.includes(code) || palmSignGone(code)) continue;
        const { barcode } = palmSignParcel(code);
        count++;
        cod += Number(barcode?.cod) || 0;
        dod += Number(barcode?.dod) || 0;
    }
    const rate = Number(dataState.exchangeRateRiel) || 0;
    const usd = roundMoney(cod + dod);
    const riel = Math.round(usd * rate);
    return { count, usd, riel };
}

function primeScanFeedback() {
    primeBeep();
}

function scanSuccessFeedback() {
    playBeep();
    hapticScan();
}

export function openZtoPalmSign(itemId: string, barcode?: string) {
    if (!palmSignMode()) return;
    if (palmSignState.busy || palmSignState.checking || palmSignState.confirmation || Object.keys(palmSignState.dispatching).length) {
        showToast('⏳ ការ Sign មុនកំពុងរង់ចាំចម្លើយ ZTO — សូមរង់ចាំបន្តិច រួចចុចម្តងទៀត។');
        return;
    }
    const cfg = getLookupApiConfig();
    if (!cfg?.palmTokenEnc && !cfg?.palmShared) {
        showToast('⚠️ ទូរស័ព្ទនេះមិនទាន់ Login ZTO — បើក ☰ ➜ API ស្វែងរកអតិថិជន ➜ 🔐 ZTO។');
        return;
    }
    const item = dataState.scanHistory.find((row) => row.id === itemId);
    if (rowOperationActive(item)) { showToast('⏳ កញ្ចប់នេះកំពុងរង់ចាំផ្ទៀងប្រតិបត្តិការ។ សូមរង់ចាំសិន។'); return; }
    const codes = Array.isArray(item?.barcodes) ? item.barcodes.filter((b) => !b.isClosed && (!barcode || b.code === barcode)).map((b) => b.code) : [];
    if (!codes.length) { showToast('⚠️ រកមិនឃើញកញ្ចប់បើកដែលមាន Barcode សម្រាប់ Sign។'); return; }
    if (!securityState.lookupSecretKey) {
        if (!isPinFlowPending()) requestPinBeforeConfig(resumeInSameSession(() => openZtoPalmSign(itemId, barcode)), 'palmSignUnlock');
        return;
    }
    const order: string[] = [];
    const itemOf: Record<string, string> = {};
    const dayOf: Record<string, string> = {};
    const take = (row: ParcelRow, code: string) => {
        if (Object.prototype.hasOwnProperty.call(itemOf, code)) return;
        order.push(code);
        itemOf[code] = must(row.id, 'row id');
        dayOf[code] = typeof row.scanDate === 'string' ? row.scanDate : '';
    };
    codes.forEach((code) => take(item as ParcelRow, code as string));
    if (!barcode) {
        const pending = palmSignJobCodes();
        for (const row of sameCustomerOpenRows(item)) {
            for (const b of row.barcodes as ParcelBarcode[]) if (b && !b.isClosed && typeof b.code === 'string' && b.code && !pending.has(b.code)) take(row, b.code);
        }
    }
    primeScanFeedback();
    palmSignState.generation++;
    pendingPalmSignPhotos.clear();
    palmSignState.itemId = itemId;
    palmSignState.itemOf = itemOf;
    palmSignState.dayOf = dayOf;
    palmSignState.codes = order;
    palmSignState.selectedCodes = [];
    palmSignState.photos = {};
    palmSignState.checked = {};
    palmSignState.dispatching = {};
    palmSignState.signWaiting = [];
    palmSignState.confirmation = null;
    palmSignState.warnings = {};
    palmSignState.problemScans = {};
    palmSignState.signMan = '';
    palmSignState.requestId = crypto.randomUUID();
    palmSignState.dispatchResults = [];
    palmSignState.message = '';
    palmSignState.results = [];
    openModalHelper('ztoPalmSignModal');
    void checkZtoPalmSignStages();
}

export function cancelZtoPalmSign() {
    palmSignState.generation++;
    pendingPalmSignPhotos.clear();
    palmSignState.codes = [];
    palmSignState.selectedCodes = [];
    palmSignState.itemId = '';
    palmSignState.itemOf = {};
    palmSignState.dayOf = {};
    palmSignState.signWaiting = [];
    palmSignState.checked = {};
    palmSignState.dispatching = {};
    palmSignState.confirmation = null;
    palmSignState.warnings = {};
    palmSignState.problemScans = {};
    palmSignState.signMan = '';
    palmSignState.checking = false;
    palmSignState.photos = {};
    palmSignState.dispatchResults = [];
    palmSignState.requestId = '';
    palmSignState.message = '';
    palmSignState.results = [];
}

export function palmSignCodeOf(raw: string) {
    const wanted = String(raw || '').trim().toUpperCase();
    return wanted ? palmSignState.codes.find((value) => value.toUpperCase() === wanted) || '' : '';
}

export function palmSignSigned(code: string) {
    return palmSignState.results.some((row) => row.code === code && row.state === 'signed');
}

export function palmSignProof(code: string) {
    return palmSignState.dispatchResults.find((row) => row.code === code && row.state === 'dispatched' && row.proof)?.proof || '';
}

function palmSignParcel(code: string) {
    const item = dataState.scanHistory.find((row) => row.id === palmSignState.itemOf[code]);
    return { item, barcode: Array.isArray(item?.barcodes) ? item.barcodes.find((b) => b && b.code === code) : undefined };
}

export function palmSignProvenInZto(code: string) {
    const { item, barcode } = palmSignParcel(code);
    return barcodeSignedInZto(barcode, item);
}

function palmSignHandled(code: string) {
    return palmSignState.results.some((row) => row.code === code && row.state !== 'failed');
}

function palmSignGone(code: string) {
    if (palmSignHandled(code)) return '';
    const { barcode } = palmSignParcel(code);
    if (barcode?.isClosed) return '⚠️ កញ្ចប់នេះបានបិទពីកន្លែងផ្សេងរួចហើយ — មិនអាច Sign ទេ។';
    return barcode || !firebaseState.isDatabaseInitialized ? '' : '⚠️ កញ្ចប់នេះលែងមានក្នុងបញ្ជីហើយ — មិនអាច Sign ទេ។';
}

export function palmSignBlocked(code: string) {
    const gone = palmSignGone(code);
    if (gone || palmSignHandled(code)) return gone;
    return rowOperationActive(palmSignParcel(code).item) ? '⏳ កញ្ចប់នេះកំពុងរង់ចាំផ្ទៀងប្រតិបត្តិការ។ សូមរង់ចាំសិន រួចសាកម្តងទៀត។' : '';
}

export function palmSignReady(code: string) {
    return !!palmSignState.checked[code] && !!palmSignState.photos[code] && !!palmSignProof(code) && !palmSignSigned(code)
        && !palmSignState.results.some((row) => row.code === code && ['unknown', 'queued'].includes(row.state)) && !palmSignBlocked(code);
}

export function palmSignReadyCodes() {
    return palmSignState.selectedCodes.filter((code) => palmSignReady(code));
}

export function removePalmSignScan(code: string) {
    if (palmSignState.busy || palmSignState.confirmation || !palmSignState.photos[code] || palmSignSigned(code)
        || palmSignState.results.some((row) => row.code === code && ['queued', 'unknown'].includes(row.state))) return;
    const photos = { ...palmSignState.photos };
    delete photos[code];
    palmSignState.photos = photos;
    palmSignState.selectedCodes = palmSignState.selectedCodes.filter((value) => value !== code);
    palmSignState.results = palmSignState.results.filter((row) => row.code !== code || row.state === 'unknown');
    dropSignWaiting(code);
    if (!palmSignState.signWaiting.length && palmSignState.message.startsWith('⏳ កំពុងចែកចាយ')) palmSignState.message = '';
}

export function palmSignWantsFrame(code: string) {
    const known = palmSignCodeOf(code);
    return !known || (!palmSignSigned(known) && !palmSignState.photos[known] && !palmSignBlocked(known));
}

function tellMissedPalmSignScan(code: string, reason: string) {
    showToast('⚠️ Barcode (' + code + ') មិនបានបញ្ចូល — ' + reason + ' រួចស្កេនម្តងទៀត។');
    return true;
}

function answerPalmSignScan(text: string, aloud: boolean) {
    palmSignState.message = text;
    if (aloud) showToast(text);
    return true;
}

function palmSignPhotoPending() {
    return [...pendingPalmSignPhotos.values()].some((op) => op.current());
}

export function acceptPalmSignBarcode(raw: string, capturedPhoto?: string, replacePhoto = false, aloud = capturedPhoto === undefined || replacePhoto) {
    if (!modalIsOpen('ztoPalmSignModal')) return false;
    if (palmSignState.confirmation) return tellMissedPalmSignScan(String(raw).trim(), 'សូមឆ្លើយការបញ្ជាក់កញ្ចប់ ' + palmSignState.confirmation.code + ' សិន');
    const code = palmSignCodeOf(raw);
    if (!code) return answerPalmSignScan('⚠️ Barcode (' + String(raw).trim() + ') មិនមែនរបស់កញ្ចប់ក្នុងផ្ទាំងនេះទេ។', aloud);
    if (palmSignState.busy) return tellMissedPalmSignScan(code, 'សូមរង់ចាំការងារ Sign មុនឲ្យរួចសិន');
    const unknown = palmSignState.results.find((row) => row.code === code && row.state === 'unknown');
    if (unknown) return answerPalmSignScan(code + ' ៖ ' + unknown.message, aloud);
    if (palmSignSigned(code)) return answerPalmSignScan('✅ ' + code + ' Sign រួចហើយ', aloud);
    if (palmSignState.results.some((row) => row.code === code && row.state === 'queued')) return answerPalmSignScan('⏳ ' + code + ' កំពុងរង់ចាំ ZTO', aloud);
    const blocked = palmSignBlocked(code);
    if (blocked) return answerPalmSignScan(code + ' ៖ ' + blocked, aloud);
    if (palmSignState.photos[code] && !replacePhoto) {
        if (!palmSignState.selectedCodes.includes(code)) palmSignState.selectedCodes = palmSignState.selectedCodes.concat(code);
        void dispatchPalmSignCode(code);
        return true;
    }
    if (capturedPhoto === undefined) {
        if (pendingPalmSignPhotos.get(code)?.current()) return true;
        const op = operation();
        pendingPalmSignPhotos.set(code, op);
        void capturePalmSignPhoto().then((photo) => {
            if (op.current()) acceptPalmSignBarcode(code, photo, false, true);
        }).catch(() => {
            if (op.current()) answerPalmSignScan('⚠️ ' + code + ' ៖ ចាប់រូបភាពមិនបាន។ សូមថតរូបកញ្ចប់នេះ ឬជ្រើសពី Gallery។', true);
        }).finally(() => {
            if (pendingPalmSignPhotos.get(code) === op) pendingPalmSignPhotos.delete(code);
        });
        return true;
    }
    const photo = capturedPhoto;
    if (!photo) return answerPalmSignScan('⚠️ ' + code + ' ៖ សូមបើកកាមេរ៉ាដើម្បីចាប់រូបពេលស្កេន ឬថតរូបកញ្ចប់នេះ។', aloud);
    palmSignState.photos = { ...palmSignState.photos, [code]: photo };
    if (!palmSignState.selectedCodes.includes(code)) palmSignState.selectedCodes = palmSignState.selectedCodes.concat(code);
    palmSignState.message = '✅ បានស្កេន ' + code;
    scanSuccessFeedback();
    void dispatchPalmSignCode(code);
    return true;
}

function signPin() {
    return securityState.lookupSecretKey || securityState.appIsLocked ? safeStoreGet(appLocalStore, 'zoew_security_pin_hash') || '' : null;
}

function operation() {
    const cfg = getLookupApiConfig();
    const shop = shopScope();
    const auth = firebaseState.authGeneration;
    const signDatabase = firebaseState.db;
    const pin = signPin();
    const generation = palmSignState.generation;
    const itemOf = { ...palmSignState.itemOf };
    const itemFor = (code: string) => (Object.prototype.hasOwnProperty.call(itemOf, code) ? itemOf[code] : undefined) ?? '';
    const signature = palmSignConfigKey(cfg);
    const current = () => generation === palmSignState.generation && shopScope() === shop && auth === firebaseState.authGeneration
        && firebaseState.db === signDatabase && signPin() === pin && modalIsOpen('ztoPalmSignModal')
        && palmSignConfigKey(getLookupApiConfig()) === signature && palmSignMode();
    const ready = () => (!!op.cfg?.palmTokenEnc || !!op.cfg?.palmShared) && !!securityState.lookupSecretKey && !!shopScope();
    const op = { cfg, itemFor, current, ready, generation };
    return op;
}

function finishPalmSign(current: () => boolean) {
    const scanned = palmSignState.selectedCodes.filter((code) => palmSignState.codes.includes(code));
    const required = scanned.length ? scanned : palmSignState.codes;
    if (!current() || !required.length || palmSignPhotoPending() || !required.every((code) =>
        palmSignState.results.some((row) => row.code === code && (row.state === 'queued' || row.state === 'signed' && row.saved === true)))) return false;
    const count = required.length;
    const queued = palmSignState.results.some((row) => row.state === 'queued');
    if (!queued) scanSuccessFeedback();
    closeModal('ztoPalmSignModal');
    showToast(queued ? '⏳ បានរក្សាការងារ Sign · អាចធ្វើកញ្ចប់បន្ទាប់បាន · មើលលទ្ធផលក្នុងបញ្ជី Sign' : '✅ ZTO Sign ជោគជ័យ ' + count + ' កញ្ចប់');
    return true;
}

export async function submitZtoPalmSign(codes: string[] = palmSignReadyCodes()) {
    if (palmSignState.confirmation) return;
    return sendPalmSign(codes);
}

export function cancelPalmSignConfirmation() {
    if (palmSignState.busy || !palmSignState.confirmation) return;
    const dispatching = palmSignState.confirmation.stage === 'dispatch';
    if (dispatching) dropSignWaiting(palmSignState.confirmation.code);
    palmSignState.confirmation = null;
    palmSignState.message = dispatching ? 'បានបោះបង់ការបញ្ជាក់។ កញ្ចប់នេះមិនទាន់បានចែកចាយទេ (ស្កេនម្តងទៀតដើម្បីសាក)។'
        : 'បានបោះបង់ការបញ្ជាក់។ កញ្ចប់នេះមិនទាន់បាន Sign ទេ។';
    if (palmSignState.signWaiting.length) queueMicrotask(() => { void flushSignWaiting(); });
}

export async function confirmPalmSignWarning() {
    const pending = palmSignState.confirmation;
    if (!pending || palmSignState.busy) return;
    palmSignState.confirmation = null;
    if (!pending.current()) {
        dropSignWaiting(pending.code);
        palmSignState.message = pending.code + ' ៖ ' + (palmSignBlocked(pending.code) || '⚠️ ព័ត៌មានកញ្ចប់ ឬការភ្ជាប់ ZTO បានប្តូរ — សូមស្កេនម្តងទៀត។');
        return;
    }
    if (pending.stage === 'dispatch') {
        palmSignState.message = '';
        return dispatchPalmSignCode(pending.code, pending);
    }
    return sendPalmSign(pending.codes, pending);
}

function storeDispatchResult(result: PalmSignResult) {
    palmSignState.dispatchResults = palmSignState.dispatchResults.filter((row) => row.code !== result.code).concat(result);
    settleSignWaiting(result.code);
}

function palmSignInFlight(code: string) {
    if (!palmSignState.selectedCodes.includes(code) || !palmSignState.photos[code] || palmSignSigned(code) || palmSignReady(code)
        || palmSignState.results.some((row) => row.code === code && ['unknown', 'queued'].includes(row.state))) return false;
    if (palmSignState.dispatching[code] || palmSignState.confirmation?.code === code && palmSignState.confirmation.stage === 'dispatch') return true;
    if (palmSignState.dispatchResults.some((row) => row.code === code)) return false;
    return palmSignState.checked[code] ? signHeldByLock() : palmSignState.checking;
}

function dropSignWaiting(code: string, reason = '') {
    if (!palmSignState.signWaiting.includes(code)) return;
    palmSignState.signWaiting = palmSignState.signWaiting.filter((value) => value !== code);
    if (reason) palmSignState.message = '⚠️ ' + code + ' មិនទាន់ Sign ៖ ' + reason;
}

function settleSignWaiting(code: string) {
    if (!palmSignState.signWaiting.includes(code)) return;
    if (palmSignReady(code)) { queueMicrotask(() => { void flushSignWaiting(); }); return; }
    if (palmSignInFlight(code)) return;
    const dispatch = palmSignState.dispatchResults.find((row) => row.code === code);
    dropSignWaiting(code, palmSignHandled(code) ? '' : palmSignBlocked(code) || dispatch?.message || 'ការចែកចាយមិនទាន់រួច។ សូមស្កេនម្តងទៀត។');
    if (!palmSignState.signWaiting.length && palmSignState.message.startsWith('⏳ កំពុងចែកចាយ')) palmSignState.message = '';
}

function signHeldByLock() {
    return securityState.appIsLocked && !canQueuePalmSign();
}

export function resumeSignAfterLock() {
    palmSignState.selectedCodes.filter((code) => !palmSignState.dispatchResults.some((row) => row.code === code)).forEach((code) => { void dispatchPalmSignCode(code); });
    void flushSignWaiting();
}

async function flushSignWaiting() {
    if (palmSignState.busy || palmSignState.confirmation || !palmSignState.signWaiting.length || signHeldByLock()) return;
    palmSignState.signWaiting.filter(palmSignBlocked).forEach((code) => dropSignWaiting(code, palmSignBlocked(code)));
    const due = palmSignState.signWaiting.filter((code) => palmSignReady(code));
    if (!due.length) return;
    palmSignState.signWaiting = palmSignState.signWaiting.filter((code) => !due.includes(code));
    const before = palmSignState.message;
    await sendPalmSign(due, undefined, true);
    const left = due.filter((code) => !palmSignState.results.some((row) => row.code === code));
    if (left.length && modalIsOpen('ztoPalmSignModal') && palmSignState.message === before) palmSignState.message = '⚠️ ' + left.join(', ') + ' មិនទាន់ Sign ៖ សូមចុច «✍️ Sign» ម្តងទៀត។';
}

function storeResult(result: PalmSignResult) {
    palmSignState.results = palmSignState.results.filter((row) => row.code !== result.code).concat(result);
}

function itemHoldsOpen(itemId: string, code: string) {
    const item = dataState.scanHistory.find((row) => row.id === itemId);
    return !rowOperationActive(item) && !!item?.barcodes?.some((b) => b.code === code && !b.isClosed);
}

function currentSignParcel(op: ReturnType<typeof operation>, code: string, expectedIdentity?: string) {
    const itemId = op.itemFor(code);
    const item = dataState.scanHistory.find((row) => row.id === itemId);
    const barcode = item?.barcodes?.find((entry) => entry.code === code);
    const identity = expectedIdentity ?? (barcode ? barcodeSignIdentity(item, barcode) : '');
    return Object.assign(() => {
        if (!op.current() || !identity) return false;
        const currentItem = dataState.scanHistory.find((row) => row.id === itemId);
        const currentBarcode = currentItem?.barcodes?.find((entry) => entry.code === code);
        return !!currentBarcode && barcodeSignIdentity(currentItem, currentBarcode) === identity;
    }, { identity });
}

export async function dispatchPalmSignCode(code: string, approval?: PalmSignConfirmation) {
    if (!palmSignMode() || palmSignState.confirmation || !palmSignState.checked[code] || palmSignProof(code) || palmSignSigned(code)
        || palmSignState.results.some((row) => row.code === code && ['unknown', 'queued'].includes(row.state))
        || palmSignState.dispatching[code] || !palmSignState.photos[code]) return;
    const op = operation();
    if (!op.ready() || !itemHoldsOpen(op.itemFor(code), code)) { settleSignWaiting(code); return; }
    const current = currentSignParcel(op, code);
    palmSignState.dispatching = { ...palmSignState.dispatching, [code]: true };
    let result: PalmSignResult | null = null;
    try {
        const headers = { ...await headersFor(op.cfg as LookupConfig), 'Content-Type': 'application/json' };
        if (!current() || !itemHoldsOpen(op.itemFor(code), code)) return;
        const out = await requestPalmSignWithConfirmation((body) => {
            if (!itemHoldsOpen(op.itemFor(code), code)) throw new Error('palm:pending');
            return fetchWithTimeout(endpoint(op.cfg as LookupConfig, 'sign'), { method: 'POST', headers,
                body: JSON.stringify(body) }, 45000, 'Palm dispatch timed out', (r) => r.json().catch(() => null));
        },
        { barcode: code, stage: 'dispatch', signMan: '', requestId: palmSignState.requestId,
            confirmationToken: approval?.code === code ? approval.token : undefined }, current,
        ({ message }) => { if (current()) palmSignState.warnings = { ...palmSignState.warnings, [code]: message }; });
        if (!op.current()) return;
        const body = out.body;
        if (out.res.ok && body?.success === true && body.barcode === code && body.stage === 'dispatch' && body.ztoClosed === false
            && typeof body.dispatchProof === 'string' && body.dispatchProof) {
            result = { code, state: 'dispatched', proof: body.dispatchProof, message: '✅ ចែកចាយរួច' };
        } else if (out.res.status === 409 && body?.code === 'ZTO_PALM_SIGN_CONFIRM_REQUIRED' && body.barcode === code && body.stage === 'dispatch'
            && typeof body.message === 'string' && body.message.trim() && body.message.length <= 4000
            && typeof body.confirmationToken === 'string' && body.confirmationToken.length > 0 && body.confirmationToken.length <= 8192) {
            palmSignState.warnings = { ...palmSignState.warnings, [code]: body.message };
            const free = !palmSignState.confirmation && !palmSignState.busy;
            if (free) {
                palmSignState.confirmation = { code, message: body.message, token: body.confirmationToken, codes: [code], current, stage: 'dispatch' };
                palmSignState.message = 'សូមអានសារ ZTO ហើយបញ្ជាក់ ឬបោះបង់។';
            }
            result = { code, state: 'failed', message: free ? '⚠️ ZTO ស្នើឲ្យបញ្ជាក់កញ្ចប់នេះ មុនចែកចាយ។'
                : '⚠️ ZTO ស្នើឲ្យបញ្ជាក់កញ្ចប់នេះ — ស្កេនម្តងទៀតក្រោយបញ្ជាក់កញ្ចប់មុន។' };
        } else if (body?.uncertain || !body?.code || out.res.status >= 500) {
            result = { code, state: 'unknown', message: '⏳ ការចែកចាយមិនទាន់បញ្ជាក់ — ចុច «🔄 ពិនិត្យ ZTO»។' };
        } else {
            const warning = body.code === 'ZTO_PALM_SIGN_CHECK_REJECTED' && typeof body.message === 'string' && body.message.length <= 4000 ? body.message : '';
            if (warning) palmSignState.warnings = { ...palmSignState.warnings, [code]: warning };
            result = { code, state: 'failed', message: warning ? '⛔ ZTO មិនអនុញ្ញាតឲ្យចែកចាយ' : failureMessage(body.code, body.reason, op.cfg) };
            reportPalmSignRefusal({ stage: 'dispatch', code: body.code, reason: body.reason, status: out.res.status });
            if (body.code === 'ZTO_AUTH_EXPIRED' || body.code === 'ZTO_PALM_RELOGIN_REQUIRED') noteZtoPalmSessionRejected(op.cfg);
        }
    } catch (_) {
        if (current()) result = { code, state: 'unknown', message: '⏳ ចម្លើយចែកចាយពី ZTO មិនទាន់មក — ចុច «🔄 ពិនិត្យ ZTO»។' };
    } finally {
        if (op.generation === palmSignState.generation) {
            const rest = { ...palmSignState.dispatching };
            delete rest[code];
            palmSignState.dispatching = rest;
        }
    }
    if (!result || !op.current()) { settleSignWaiting(code); return; }
    storeDispatchResult(result);
    if (result.state === 'unknown') palmSignState.checked = { ...palmSignState.checked, [code]: false };
}

async function sendPalmSign(codes: string[], approval?: PalmSignConfirmation, waited = false) {
    if (palmSignState.busy || palmSignState.confirmation || !palmSignMode()) return;
    const op = operation();
    if (!op.ready()) return;
    if (!canQueuePalmSign()) { palmSignState.message = '⚠️ រក្សារូបដើមក្នុងឧបករណ៍មិនបាន។ សូមពិនិត្យទំហំផ្ទុក មុន Sign។'; return; }
    const signMan = palmSignState.signMan.trim();
    if (!signMan) { palmSignState.message = 'សូមវាយឈ្មោះអ្នកទទួលជាមុនសិន។'; return; }
    const chosen = [...new Set(codes)].filter((code) => palmSignReady(code) && !palmSignState.results.some((row) => row.code === code && row.state !== 'failed'));
    const waiting = waited ? [] : palmSignState.selectedCodes.filter((code) => !chosen.includes(code) && palmSignInFlight(code));
    if (waiting.length) palmSignState.signWaiting = [...new Set(palmSignState.signWaiting.concat(waiting))];
    if (!chosen.length) {
        palmSignState.message = palmSignState.signWaiting.length ? signWaitingMessage()
            : palmSignState.selectedCodes.map(palmSignBlocked).find(Boolean) || 'សូមស្កេន Barcode ដើម្បីចាប់រូបសិន។';
        return;
    }
    const key = securityState.lookupSecretKey;
    palmSignState.busy = true;
    palmSignState.message = 'កំពុងរក្សារូប និងការងារ Sign…';
    try {
        const jobs = chosen.map((code) => ({ current: currentSignParcel(op, code), input: { code, itemId: op.itemFor(code), photo: palmSignState.photos[code] ?? '', signMan,
            requestId: palmSignState.requestId, dispatchProof: palmSignProof(code),
            confirmationToken: approval?.code === code ? approval.token : undefined, autoConfirm: true } }));
        await runPool(jobs, PALM_SIGN_SEND_CONCURRENCY, async ({ input: job, current }) => {
            if (!op.current()) return false;
            if (!current() || !itemHoldsOpen(op.itemFor(job.code), job.code)) return;
            let result: PalmSignResult;
            try {
                await persistPalmSignJob(job, () => current() && itemHoldsOpen(op.itemFor(job.code), job.code));
                result = { code: job.code, state: 'queued', message: '⏳ បានរក្សាទុក · កំពុងផ្ញើរូប និង Sign ទៅ ZTO' };
            } catch (error) {
                if (signHeldByLock() || securityState.lookupSecretKey !== key) {
                    palmSignState.signWaiting = [...new Set(palmSignState.signWaiting.concat(job.code))];
                    return;
                }
                result = { code: job.code, state: 'failed', message: failureOf(error).message === 'outbox:duplicate'
                    ? '⚠️ កញ្ចប់នេះមានការងារ Sign រង់ចាំ ឬត្រូវសង្គ្រោះរួច។ សូមពិនិត្យបញ្ជី Sign និងការងារត្រូវសង្គ្រោះក្នុងឧបករណ៍នេះ។'
                    : '⚠️ រក្សារូប និងការងារ Sign មិនបាន។ សូមពិនិត្យទំហំផ្ទុក និងបញ្ជី Sign រង់ចាំ។' };
            }
            if (!op.current()) return false;
            storeResult(result);
        });
        if (op.current()) palmSignState.message = chosen.some((code) => palmSignState.results.some((row) => row.code === code && row.state === 'failed'))
            ? 'មានការងារ Sign រក្សាទុកមិនបាន — សូមមើលលទ្ធផលខាងក្រោម។' : palmSignState.signWaiting.length ? signWaitingMessage() : '';
    } catch (_) {
        if (op.current()) palmSignState.message = 'ភ្ជាប់ ZTO មិនបាន។ សូមពិនិត្យ Config និងបណ្ដាញ។';
    } finally {
        palmSignState.busy = false;
        if (!finishPalmSign(op.current) && op.current()) void flushSignWaiting();
    }
}

function signWaitingMessage() {
    return '⏳ កំពុងចែកចាយ ' + palmSignState.signWaiting.length + ' កញ្ចប់ · នឹងរក្សាទុក Sign ដោយស្វ័យប្រវត្តិពេលចែកចាយរួច';
}

export function setPalmSignName(value: string) {
    if (palmSignState.busy || palmSignState.confirmation || palmSignState.signWaiting.length || palmSignState.results.some((row) => row.state === 'unknown')) return;
    palmSignState.signMan = value;
    palmSignState.flush();
}

function palmSessionLapsed(cfg: MaybeLookupConfig) {
    return Number(cfg?.palmExpiresAt) > 0 && Number(fieldsOf(cfg).palmExpiresAt) <= getServerNow();
}

async function renewPalmSignSession(op: ReturnType<typeof operation>) {
    const before = JSON.stringify(op.cfg?.palmTokenEnc);
    palmSignState.message = '⏳ កំពុងបន្ត Login ZTO…';
    await refreshZtoPalmSession();
    if (!op.current()) return false;
    op.cfg = getLookupApiConfig();
    palmSignState.message = '';
    return JSON.stringify(op.cfg?.palmTokenEnc) !== before;
}

export async function checkZtoPalmSignStages() {
    if (palmSignState.busy || palmSignState.confirmation || palmSignState.checking || !palmSignMode()) return;
    const op = operation();
    const due = palmSignState.codes.filter((code) => !palmSignState.checked[code] && !palmSignSigned(code));
    if (!due.length) return;
    palmSignState.checking = true;
    palmSignState.message = '';
    let statusFailure = '';
    let rejected: string[] = [];
    const askStages = async (codes: string[]) => {
        const headers = { ...await headersFor(op.cfg as LookupConfig), 'Content-Type': 'application/json' };
        const url = endpoint(op.cfg as LookupConfig, 'sign');
        await runPool(codes, PALM_SIGN_STATUS_CONCURRENCY, async (code) => {
            if (!op.current()) return false;
            const statusItem = dataState.scanHistory.find((row) => row.id === op.itemFor(code));
            const statusBarcode = statusItem?.barcodes?.find((row) => row.code === code);
            const statusIdentity = barcodeSignIdentity(statusItem, statusBarcode);
            const parcelCurrent = currentSignParcel(op, code);
            const current = () => parcelCurrent() && !palmSignState.results.some((row) => row.code === code && ['unknown', 'queued'].includes(row.state));
            if (!current()) return;
            let out;
            try {
                out = await fetchWithTimeout(url, { method: 'POST', headers, body: JSON.stringify({ stage: 'status', barcode: code, requestId: palmSignState.requestId }) },
                    20000, 'Palm stage status timed out', (r) => r.json().catch(() => null));
            } catch (_) {
                statusFailure = 'ពិនិត្យស្ថានភាព ZTO មិនបាន។ សូមចុចពិនិត្យម្ដងទៀត។';
                return;
            }
            if (!op.current()) return false;
            if (!current()) return;
            const body = out.body;
            if (!out.res.ok || body?.success !== true || body.barcode !== code || body.stage !== 'status'
                || typeof body.dispatched !== 'boolean' || typeof body.ztoClosed !== 'boolean'
                || body.dispatched && !body.ztoClosed && !body.dispatchProof) {
                statusFailure = palmKeyRefused(out) ? '⚠️ ' + PALM_KEY_REFUSED_TEXT : failureMessage(body?.code, body?.reason, op.cfg);
                if (body?.code === 'ZTO_AUTH_EXPIRED') rejected.push(code);
                return;
            }
            const problem = body.problemScan;
            if (problem && typeof problem.action === 'string' && typeof problem.time === 'string' && problem.time.length <= 32
                && typeof problem.message === 'string' && problem.message.length > 0 && problem.message.length <= 4000) {
                palmSignState.problemScans = { ...palmSignState.problemScans, [code]: { action: problem.action, time: problem.time, message: problem.message } };
            }
            if (body.ztoClosed) {
                if (palmSignState.results.some((row) => row.code === code && row.state === 'failed')) return;
                const signedAt = typeof body.ztoSignedAt === 'string' && body.ztoSignedAt.length <= 32 ? body.ztoSignedAt : undefined;
                const saved = await recordPalmSignResult(op.itemFor(code), code, current, statusIdentity, signedAt);
                if (!current()) return;
                const originalRetained = !!palmSignState.photos[code];
                storeResult({ code, state: originalRetained ? 'unknown' : 'signed', saved, parcelIdentity: statusIdentity, ...(signedAt ? { signedAt } : {}),
                    message: originalRetained ? '✅ Sign រួច · ⏳ រង់ចាំផ្ទៀងរូបដើមពី ZTO; រូបនៅរក្សាទុក' : '✅ ZTO បានទទួលរួចហើយ' });
            } else if (body.dispatched) {
                storeDispatchResult({ code, state: 'dispatched', proof: body.dispatchProof, message: '✅ ចែកចាយរួច' });
            }
            palmSignState.checked = { ...palmSignState.checked, [code]: true };
            if (palmSignState.selectedCodes.includes(code)) void dispatchPalmSignCode(code);
        });
    };
    try {
        if (palmSessionLapsed(op.cfg)) await renewPalmSignSession(op);
        await askStages(due);
        if (rejected.length && op.current() && noteZtoPalmSessionRejected(op.cfg) && await renewPalmSignSession(op)) {
            const again = rejected;
            rejected = [];
            statusFailure = '';
            await askStages(again);
        }
        if (op.current() && !palmSignState.busy && !palmSignState.confirmation) palmSignState.message = palmSignState.codes.every((code) => palmSignState.checked[code] || palmSignSigned(code)) ? '' : statusFailure
            || 'មិនទាន់បញ្ជាក់ស្ថានភាពគ្រប់កញ្ចប់។ សូមចុចពិនិត្យម្ដងទៀត។';
    } catch (_) {
        if (op.current() && !palmSignState.busy && !palmSignState.confirmation) palmSignState.message = 'ពិនិត្យស្ថានភាព ZTO មិនបាន។ សូមចុចពិនិត្យម្ដងទៀត។';
    } finally {
        if (op.generation === palmSignState.generation) {
            palmSignState.checking = false;
            if (op.current() && !palmSignState.busy && !palmSignState.confirmation && !finishPalmSign(op.current)) palmSignState.selectedCodes.forEach((code) => { void dispatchPalmSignCode(code); });
            palmSignState.signWaiting.forEach(settleSignWaiting);
        }
    }
}

export async function recheckZtoPalmSign() {
    if (palmSignState.busy || palmSignState.confirmation || !palmSignMode()) return;
    const op = operation();
    palmSignState.busy = true;
    const due = palmSignState.results.filter((row) => row.state === 'unknown' || row.state === 'signed' && !row.saved);
    try {
        for (const row of due) {
            if (!op.current()) break;
            const photo = palmSignState.photos[row.code];
            const parcelCurrent = currentSignParcel(op, row.code, row.parcelIdentity);
            const current = Object.assign(() => parcelCurrent() && palmSignState.photos[row.code] === photo, { identity: parcelCurrent.identity });
            if (!current()) continue;
            if (photo) {
                storeResult({ ...row, state: 'unknown', message: '⏳ រង់ចាំផ្ទៀងរូបដើមពី ZTO; រូបនៅរក្សាទុក' });
                continue;
            }
            if (row.state !== 'signed') continue;
            const saved = await recordPalmSignResult(op.itemFor(row.code), row.code, current, current.identity, row.signedAt);
            if (current()) storeResult({ code: row.code, state: 'signed', saved, parcelIdentity: current.identity, ...(row.signedAt ? { signedAt: row.signedAt } : {}),
                message: saved ? '✅ ZTO Sign ជោគជ័យ' : '✅ ZTO Sign រួច · ZoeW កំពុងរង់ចាំបញ្ជាក់' });
        }
        if (op.current()) palmSignState.message = 'បានពិនិត្យ ZTO។ រូបដែលមិនទាន់ផ្ទៀងនៅរក្សាទុក។';
    } catch (_) {
        if (op.current()) palmSignState.message = 'ពិនិត្យ ZTO មិនបាន។ សូមសាកម្ដងទៀត។';
    } finally {
        palmSignState.busy = false;
        if (!finishPalmSign(op.current) && op.current()) void checkZtoPalmSignStages();
    }
}
