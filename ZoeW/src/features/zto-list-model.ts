import { getServerClockBounds } from '../core/clock';
import { roundMoney } from '../core/money';
import { dataState } from '../core/state';
import { normalizeStoredPhone } from '../core/text';
import { ztoScanStampMillis } from '../core/timezone';
import { barcodeAbandonIsRipe } from '../domain/barcode';
import { originHoldMs } from '../domain/origin-hold';
import { pickupBarcodeKey } from '../domain/pickup-marks';
import { trashRetentionMs } from '../domain/trash-reason';
import { ztoSignedTimeMillis } from '../services/zto-verdicts';
import { collectOpenBarcodesForZtoStatus } from './zto-status-queue';
import { ztoAutoCloseEnabled } from './zto-switches';
import type { ZtoWireRow, ZtoWireScan } from '../core/zto-types';
import type { DeletedParcelRow, ParcelRow } from '../domain/parcel';
import type { PickupDayView } from '../domain/statistics';

export type ZtoListRow = ReturnType<typeof ztoListRowOf> & { closeInZoew?: boolean };
type ZtoListGroups = Record<'fresh' | 'existing' | 'duplicate' | 'skipped' | 'returned', ZtoListRow[]>;
export const ZTO_LIST_PREVIEW_ROWS = 12;
export const ZTO_LIST_SERVER_CONFIG_REASONS = ['idtoken:aud', 'idtoken:iss', 'idtoken:project-unset'];

export const ZTO_LIST_SKIP_TEXT: Record<string, string> = {
    'scan-type': 'មិនមែនស្កេន «មកដល់»',
    'too-old-open': 'ចាស់ជាងច្បាប់សម្អាត ហើយ ZTO មិនទាន់បិទបញ្ជី ➜ មិនបញ្ចូល (បញ្ចូល ➜ ចូលធុងសំរាមភ្លាម ➜ ដកលុយ)',
    'too-old-unknown': 'ចាស់ជាងច្បាប់សម្អាត ហើយវាស់ស្ថានភាព ZTO មិនបាន ➜ មិនបញ្ចូល (សូមសាកទាញម្តងទៀត)',
    'too-old-purged': 'ចាស់ជាងអាយុធុងសំរាម ➜ ពិនិត្យស្ទួនមិនបាន ➜ មិនបញ្ចូល (ការបញ្ចូល = ហានិភ័យលុយបូកស្ទួន)'
};

export const ztoListSignedProbe = new Map<string, boolean>();
export const ztoListSignedEvidence = new Set<string>();

export function ztoListReasonIsDefinitive(reason: unknown) {
    const text = String(reason === undefined || reason === null ? '' : reason);
    if (!text) return false;
    if (text.indexOf('idtoken:') !== 0) return true;
    return text === 'idtoken:supabase-unset' || ZTO_LIST_SERVER_CONFIG_REASONS.indexOf(text) !== -1;
}

export function ztoListSkipText(reason: unknown) {
    const key = String(reason === undefined || reason === null ? '' : reason);
    return Object.prototype.hasOwnProperty.call(ZTO_LIST_SKIP_TEXT, key) ? ZTO_LIST_SKIP_TEXT[key] : '';
}

export function ztoPickupVerdictOf(signed: unknown, detail: unknown, row: unknown) {
    if (signed === true) return true;
    if (typeof detail === 'boolean') return detail;
    if (typeof row === 'boolean') return row;
    return null;
}

export function ztoListSignedVerdict(raw: ZtoWireRow | null | undefined, key: string) {
    return ztoPickupVerdictOf(!!key && ztoListSignedEvidence.has(key),
        key && ztoListSignedProbe.has(key) ? ztoListSignedProbe.get(key) : null,
        raw ? raw.ztoClosed : null);
}

export function noteZtoListSignedCodes(codes: unknown) {
    if (!Array.isArray(codes)) return 0;
    let added = 0;
    for (let i = 0; i < codes.length; i++) {
        const key = pickupBarcodeKey(codes[i]);
        if (!key || ztoListSignedEvidence.has(key)) continue;
        ztoListSignedEvidence.add(key);
        added++;
    }
    return added;
}

export function ztoListRowAgeState(stampMs: number, now: number, holdMs: number | undefined = undefined) {
    if (!stampMs) return 'fresh';
    if (now - stampMs > trashRetentionMs({ trashReason: 'pickup' })) return 'purged';
    return barcodeAbandonIsRipe({ isClosed: false }, stampMs, now, holdMs) ? 'old' : 'fresh';
}

export function ztoListRowNeedsSignedProbe(raw: ZtoWireRow | null | undefined, now: number) {
    if (!raw || raw.skip) return false;
    const key = pickupBarcodeKey(raw.barcode);
    if (!key || ztoListSignedVerdict(raw, key) !== null) return false;
    if (!normalizeStoredPhone(raw.phone)) return false;
    return ztoListRowAgeState(ztoScanStampMillis(raw.at), now, originHoldMs(raw.from)) === 'old';
}

function ztoListMoneyOf(value: unknown) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? roundMoney(n) : 0;
}

export function ztoListRowOf(raw: ZtoWireRow, key: string) {
    const at = String(raw.at === undefined || raw.at === null ? '' : raw.at);
    return {
        barcode: String(raw.barcode === undefined || raw.barcode === null ? '' : raw.barcode),
        phone: normalizeStoredPhone(raw.phone),
        cod: ztoListMoneyOf(raw.cod),
        dod: ztoListMoneyOf(raw.dod),
        at: at,
        stampMs: ztoScanStampMillis(at),
        ztoClosed: ztoListSignedVerdict(raw, key),
        closedAtZto: false,
        skip: String(raw.skip === undefined || raw.skip === null ? '' : raw.skip),
        from: typeof raw.from === 'string' ? raw.from.slice(0, 64) : '',
        key: key,
        signedAt: '',
        signedOnly: false,
        arrivedBefore: '',
        returnedAt: '',
        misplaced: false,
        sentOut: false,
        sentUnverified: false,
        inZoew: false,
        openInZoew: false,
        removeInZoew: false,
        removeHeld: ''
    };
}

export function ztoListSignedRowIndex(signedRows: unknown) {
    const index = new Map<string, ZtoWireScan>();
    if (!Array.isArray(signedRows)) return index;
    for (let i = 0; i < signedRows.length; i++) {
        const raw = signedRows[i];
        if (!raw || typeof raw !== 'object' || typeof raw.at !== 'string') continue;
        const key = pickupBarcodeKey(raw.barcode);
        if (!key) continue;
        const prior = index.get(key);
        if (!prior || raw.at > prior.at) index.set(key, raw);
    }
    return index;
}

export function classifyZtoListRows(rows: ZtoWireRow[], historyList: ParcelRow[] | null | undefined, trashList: DeletedParcelRow[] | null | undefined, signedRows?: unknown,
    range?: { from: string; to: string; returned?: unknown } | null, pickupData?: Partial<Record<string, PickupDayView>> | null) {
    const out: ZtoListGroups = { fresh: [], existing: [], duplicate: [], skipped: [], returned: [] };
    const bounds = getServerClockBounds();
    if (!bounds) return out;
    const list = Array.isArray(rows) ? rows : [];
    const known = new Set<string>();
    const addKnown = (items: ParcelRow[] | null | undefined) => {
        if (!Array.isArray(items)) return;
        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            if (!item) continue;
            const codes = Array.isArray(item.barcodes) ? item.barcodes : null;
            if (codes) {
                for (const barcode of codes) {
                    const key = pickupBarcodeKey(barcode && barcode.code);
                    if (key) known.add(key);
                }
            }
        }
    };
    addKnown(historyList);
    addKnown(trashList);
    const pickedUpBefore = new Set<string>();
    if (pickupData && typeof pickupData === 'object') {
        Object.keys(pickupData).forEach((day) => {
            const marks = pickupData[day] && pickupData[day].pickedUpBarcodes;
            if (marks && typeof marks === 'object') Object.keys(marks).forEach((mark) => pickedUpBefore.add(mark));
        });
    }

    const best = new Map<string, ZtoListRow>();
    const order: string[] = [];
    const signedIndex = ztoListSignedRowIndex(signedRows);
    const arrivalKeys = new Set<string>();
    const returnedIndex = ztoListSignedRowIndex(range && range.returned);
    for (let i = 0; i < list.length; i++) {
        const raw = list[i] || {};
        const key = pickupBarcodeKey(raw.barcode);
        if (key) arrivalKeys.add(key);
        const row = ztoListRowOf(raw, key);
        if (key && signedIndex.has(key)) row.signedAt = (signedIndex.get(key) as ZtoWireScan).at;
        if (!key || !row.phone || row.skip) {
            out.skipped.push(row);
            continue;
        }
        const ageState = ztoListRowAgeState(row.stampMs, bounds.lowerMs, originHoldMs(row.from));
        if (ageState === 'purged' || (ageState === 'old' && row.ztoClosed !== true && !known.has(key) && pickedUpBefore.has(key))) {
            row.skip = 'too-old-purged';
            out.skipped.push(row);
            continue;
        }
        if (ageState === 'old' && row.ztoClosed !== true) {
            row.skip = row.ztoClosed === false ? 'too-old-open' : 'too-old-unknown';
            out.skipped.push(row);
            continue;
        }
        row.closedAtZto = row.ztoClosed === true;
        const prior = best.get(key);
        if (!prior) {
            best.set(key, row);
            order.push(key);
            continue;
        }
        if (row.at >= prior.at) {
            out.duplicate.push(prior);
            best.set(key, row);
        } else {
            out.duplicate.push(row);
        }
    }
    for (const key of order) {
        const row = best.get(key) as ZtoListRow;
        const back = returnedIndex.get(row.key);
        if (back && row.ztoClosed !== true && back.at >= row.at) {
            row.returnedAt = back.at;
            const priorCycle = typeof back.problemAt === 'string' && back.problemAt < row.at;
            row.misplaced = back.misplaced === true && !priorCycle;
            row.sentOut = !row.misplaced && (back.sentOut === true || back.misplaced === true);
            row.sentUnverified = row.sentOut && back.sentUnverified === true;
            row.inZoew = known.has(row.key);
            out.returned.push(row);
        } else if (!known.has(row.key) && pickedUpBefore.has(row.key)) {
            row.closedAtZto = false;
            row.skip = 'too-old-purged';
            out.skipped.push(row);
        } else if (known.has(row.key)) out.existing.push(row);
        else out.fresh.push(row);
    }
    if (!range || typeof range.from !== 'string' || typeof range.to !== 'string') return out;
    signedIndex.forEach((raw, key) => {
        if (arrivalKeys.has(key)) return;
        const row = ztoListRowOf(raw, key);
        const day = row.at.slice(0, 10);
        if (!row.stampMs || day < range.from || day > range.to) return;
        row.ztoClosed = true;
        row.signedOnly = true;
        row.signedAt = row.at;
        row.arrivedBefore = range.from;
        if (!row.phone) {
            out.skipped.push(row);
            return;
        }
        if (ztoListRowAgeState(row.stampMs, bounds.lowerMs) === 'purged' || (!known.has(key) && pickedUpBefore.has(key))) {
            row.skip = 'too-old-purged';
            out.skipped.push(row);
            return;
        }
        row.closedAtZto = true;
        if (known.has(key)) out.existing.push(row);
        else out.fresh.push(row);
    });
    return out;
}

export function ztoListSiteText(siteName: unknown, site: unknown) {
    const name = String(siteName === undefined || siteName === null ? '' : siteName).trim();
    const code = String(site === undefined || site === null ? '' : site).trim();
    if (name && code) return name + ' · ' + code;
    return name || code;
}

export function ztoListPositiveCount(value: unknown) {
    const n = Number(value);
    return isFinite(n) && n > 0 ? n : 0;
}

export function ztoListTrashLabel(row: { misplaced?: unknown; sentOut?: unknown; sentUnverified?: unknown } | null | undefined) {
    if (row && row.misplaced === true) return 'ខុសទីតាំង';
    return row && row.sentOut === true && row.sentUnverified !== true ? 'បញ្ជូនចេញ' : 'ត្រឡប់';
}

export function ztoListCloseTargets(existingRows: Pick<ZtoListRow, 'key' | 'ztoClosed' | 'signedAt'>[], dataToScan = dataState.scanHistory) {
    if (!Array.isArray(existingRows) || !existingRows.length || !ztoAutoCloseEnabled()) return [];
    const wanted = new Map<string, number>();
    for (let i = 0; i < existingRows.length; i++) {
        const row = existingRows[i];
        if (row && row.key && row.ztoClosed === true) wanted.set(row.key, ztoSignedTimeMillis(row.signedAt));
    }
    if (!wanted.size) return [];
    return collectOpenBarcodesForZtoStatus(dataToScan).filter((entry) => wanted.has(entry.key)
        && (!wanted.get(entry.key) || (wanted.get(entry.key) as number) >= (Number(entry.since) || 0)));
}
