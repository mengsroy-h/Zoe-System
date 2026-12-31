import type { ParcelRow } from '../../../domain/parcel';
import { rowOperationActive } from '../../../services/row-operation-lock';
import { dataState } from '../../../core/state';
import { formatScanStamp } from '../../../core/timezone';
import { itemOriginSummary } from '../../../features/barcode-origin';
import { itemReopenLockedByZto } from '../../../features/zto-final-marks';
import { fieldsOf } from '../../../core/check';
import { roundMoney } from '../../../core/money';

export interface HistoryRowModel {
    operationBusy: boolean;
    isClosedRow: boolean;
    rowNum: number;
    rowNumClass: string;
    rowNumLabel: string;
    hasPhone: boolean;
    phone: string;
    calledBadge: boolean;
    statusBadge: 'closed' | 'old' | 'new';
    scanTime: string | null;
    originIcon: string;
    origin: string;
    originFull: string;
    originMore: number;
    lockerLoc: string;
    activeCount: number;
    money: { hasCod: boolean; hasDod: boolean; cod: number; dod: number; codRiel: number; dodRiel: number; sum: number; sumRiel: number };
    callKind: 'none' | 'fix-phone' | 'called' | 'call';
    needsRecall: boolean;
    closeIsReopen: boolean;
    reopenLocked: boolean;
    id: string;
}

export function buildHistoryRowModel(item: ParcelRow, rowNum: number, isOld: boolean, needsRecall: boolean): HistoryRowModel {
    let rowNumClass = '';
    let rowNumLabel = '';
    if (item.callMark === 'no-answer') { rowNumClass = 'row-num-no-answer'; rowNumLabel = 'ខល អត់លើក'; }
    else if (item.callMark === 'no-connect') { rowNumClass = 'row-num-no-connect'; rowNumLabel = 'ខល អត់ចូល'; }
    else if (item.callMark === 'wrong-number') { rowNumClass = 'row-num-wrong-number'; rowNumLabel = 'ខុសលេខ'; }

    const barcodes = Array.isArray(item.barcodes) ? item.barcodes : [];
    const uniqueLockers = [...new Set(barcodes.map((b) => b.locker || 'N/A').filter((l) => l && l !== 'N/A'))];
    const [onlyLocker] = uniqueLockers;
    let lockerLoc: string;
    if (uniqueLockers.length > 1) lockerLoc = `${uniqueLockers.join(', ')} (${uniqueLockers.length} កន្លែង)`;
    else if (onlyLocker !== undefined) lockerLoc = onlyLocker;
    else lockerLoc = item.locker || 'N/A';

    const hasPhone = item.phone !== 'គ្មានលេខ';
    let callKind: HistoryRowModel['callKind'] = 'none';
    if (hasPhone) {
        if (item.callMark === 'wrong-number') callKind = 'fix-phone';
        else if (item.isCalled && !needsRecall) callKind = 'called';
        else callKind = 'call';
    }


    const openBarcodes = barcodes.filter((b) => !b.isClosed);
    const activeCod = roundMoney(openBarcodes.reduce((sum: number, b) => sum + (parseFloat(b.cod) || 0), 0));
    const activeDod = roundMoney(openBarcodes.reduce((sum: number, b) => sum + (parseFloat(b.dod) || 0), 0));
    const activeCount = openBarcodes.length;

    const origin = itemOriginSummary(item);
    const codRiel = Math.round(activeCod * dataState.exchangeRateRiel);
    const dodRiel = Math.round(activeDod * dataState.exchangeRateRiel);
    const sum = roundMoney(activeCod + activeDod);

    return {
        id: item.id as string,
        operationBusy: rowOperationActive(item),
        isClosedRow: !!item.isClosed,
        rowNum,
        rowNumClass,
        rowNumLabel,
        hasPhone,
        phone: item.phone as string,
        calledBadge: !!item.isCalled,
        statusBadge: item.isClosed ? 'closed' : (isOld ? 'old' : 'new'),
        scanTime: item.time ? formatScanStamp(item.time) : null,
        originIcon: origin.icon,
        origin: origin.text,
        originFull: origin.full,
        originMore: origin.more,
        lockerLoc: String(lockerLoc),
        activeCount,
        money: { hasCod: activeCod > 0, hasDod: activeDod > 0, cod: activeCod, dod: activeDod, codRiel, dodRiel, sum, sumRiel: Math.round(sum * dataState.exchangeRateRiel) },
        callKind,
        needsRecall,
        closeIsReopen: !!item.isClosed,
        reopenLocked: itemReopenLockedByZto(item)
    };
}

function sameFlatValue(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    const keys = Object.keys(a), left = fieldsOf(a), right = fieldsOf(b);
    if (keys.length !== Object.keys(b).length) return false;
    for (const k of keys) {
        if (!Object.is(left[k], right[k])) return false;
    }
    return true;
}

export function sameHistoryRowModel(a: HistoryRowModel, b: HistoryRowModel): boolean {
    if (a === b) return true;
    const keys = Object.keys(a) as (keyof HistoryRowModel)[];
    if (keys.length !== Object.keys(b).length) return false;
    for (const k of keys) {
        if (!sameFlatValue(a[k], b[k])) return false;
    }
    return true;
}
