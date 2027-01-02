import { getServerNow } from '../core/clock';
import { getZoneDateKey, ztoScanStampMillis } from '../core/timezone';
import { barcodeReturnCounts } from '../domain/barcode';
import { pickupBarcodeKey } from '../domain/pickup-marks';
import { fetchZtoListPage, fetchZtoScanPages, ztoListPageLimit } from './zto-list-fetch';
import { ztoSignedSweepRange } from './zto-signed-sweep';
import { ZTO_SIGNED_SWEEP_MAX_DAYS } from './zto-status-queue';
import { ztoReturnedOwed } from './zto-status-reset';
import type { ZtoDayRange, ZtoReturnedRead } from '../core/zto-types';
import type { LookupConfig } from '../services/lookup-types';
import type { ZtoRows } from './zto-status-queue';

const ZTO_RETURNED_PARTIAL_TRIES_MAX = 3;

export function ztoReturnedOwedRange(oldestOpen: number): ZtoDayRange {
    const range = ztoSignedSweepRange(oldestOpen);
    if (!ztoReturnedOwed.from) return range;
    const floor = getZoneDateKey(getServerNow(), -ZTO_SIGNED_SWEEP_MAX_DAYS);
    return { from: ztoReturnedOwed.from > floor ? ztoReturnedOwed.from : floor, to: range.to };
}

export function settleZtoReturnedOwed(back: ZtoReturnedRead, stillOpenSince: string) {
    const states = [back.state, back.sentState];
    if (states.includes('failed') || states.includes('partial') && ++ztoReturnedOwed.partials < ZTO_RETURNED_PARTIAL_TRIES_MAX) return;
    Object.assign(ztoReturnedOwed, { from: stillOpenSince, partials: 0 });
}

async function ztoSentAfterArrival(cfg: LookupConfig, arrived: Map<string, number>, from: string) {
    const to = getZoneDateKey(getServerNow(), 0);
    const [sent, problem] = await Promise.all([fetchZtoScanPages(cfg, from, to, 'sent'), fetchZtoScanPages(cfg, from, to, 'problem')]);
    const problemAt = new Map(problem.returned.map((row) => [pickupBarcodeKey(row.barcode), row.at]));
    const unsure = problem.state === 'ok' ? null : { sentUnverified: true };
    const rows = sent.returned.filter((row) => ztoScanStampMillis(row.at) >= (arrived.get(pickupBarcodeKey(row.barcode)) as number)).map((row) => {
        const wrongPlace = problemAt.get(pickupBarcodeKey(row.barcode));
        return typeof wrongPlace === 'string' && wrongPlace <= row.at && ztoScanStampMillis(wrongPlace) >= (arrived.get(pickupBarcodeKey(row.barcode)) as number)
            ? { ...row, misplaced: true, problemAt: wrongPlace, ...unsure } : { ...row, sentOut: true, ...unsure };
    });
    return { rows, checked: sent.state !== 'failed' };
}

export async function ztoReturnedStanding(cfg: LookupConfig, { returned, state }: ZtoReturnedRead, dataToScan: ZtoRows) {
    const recent = getZoneDateKey(getServerNow(), -1);
    const open = new Map((Array.isArray(dataToScan) ? dataToScan : []).flatMap((item) => (Array.isArray(item?.barcodes) ? item.barcodes : [])
        .filter((barcode) => barcode && !barcode.isClosed).map((barcode) => [pickupBarcodeKey(barcode.code), (at: number) => barcodeReturnCounts(barcode, item.createdAt, at)] as const)));
    const sentLater = new Set(returned.filter((row) => {
        const counts = open.get(pickupBarcodeKey(row.barcode));
        return !!counts && !counts(ztoScanStampMillis(row.at)) && counts(ztoScanStampMillis(row.sentLaterAt));
    }));
    const old = new Set(returned.filter((row) => sentLater.has(row) || row.at.slice(0, 10) < recent && open.has(pickupBarcodeKey(row.barcode))));
    if (!old.size) return { returned, checked: true };
    const arrived = new Map<string, number>();
    const from = returned.reduce((day, row) => old.has(row) && row.at.slice(0, 10) < day ? row.at.slice(0, 10) : day, recent);
    try {
        for (let page = 1, last = 1; page <= last; page++) {
            const body = await fetchZtoListPage(cfg, from, getZoneDateKey(getServerNow(), 0), page);
            if (!body) return { returned: returned.filter((row) => !old.has(row)), checked: false };
            body.rows.forEach((row) => {
                const key = pickupBarcodeKey(row?.barcode), at = ztoScanStampMillis(row?.at);
                if (key && at > (arrived.get(key) || 0)) arrived.set(key, at);
            });
            last = Math.min(ztoListPageLimit(body), body.pagesUnknown === true ? page + 1 : Number(body.pages) || 1);
        }
    } catch (_) {
        return { returned: returned.filter((row) => !old.has(row)), checked: false };
    }
    const back = returned.filter((row) => sentLater.has(row) || old.has(row) && (arrived.get(pickupBarcodeKey(row.barcode)) as number) > ztoScanStampMillis(row.at));
    const standing = returned.filter((row) => !back.includes(row));
    const again = new Map(back.filter((row) => !row.sentOut && !row.misplaced)
        .map((row) => [pickupBarcodeKey(row.barcode), Math.max(arrived.get(pickupBarcodeKey(row.barcode)) || 0, ztoScanStampMillis(row.at))]));
    if (!again.size || state !== 'ok') return { returned: standing, checked: true };
    const gone = await ztoSentAfterArrival(cfg, again, from);
    return { returned: standing.concat(gone.rows), checked: gone.checked };
}
