import { getServerNow } from '../core/clock';
import { elapsedSince } from '../core/elapsed';
import { dataState, ztoState } from '../core/state';
import { barcodeSignIdentity, itemHasRestoreMarkers } from '../domain/barcode';
import { pickupBarcodeKey } from '../domain/pickup-marks';
import { lookupApiIsPalm } from '../services/lookup-mode';
import { rowOperationActive } from '../services/row-operation-lock';
import { getZtoPickupVerdict, storedZtoVerdict, ZTO_STATUS_TTL_MS, ztoPickupVerdictSeenAt } from '../services/zto-verdicts';
import { trashZtoTerminalDecision } from './zto-final-marks';
import { collectTerminalTrashBarcodesForZtoStatus, ZTO_STATUS_SWEEP_BATCH, ztoOpenRecheckIsDue } from './zto-signed-sweep';
import { collectClosedBarcodesForZtoStatus, collectOpenBarcodesForZtoStatus, ztoReturnedTrashCandidates, ztoStatusPendingList } from './zto-status-queue';
import { ztoReturnedTrashAskedAt, ztoSignedTimeProbeAt, ztoStatusAskedAt } from './zto-status-reset';
import { ZTO_OPEN_RECHECK_MS, ztoAutoCloseEnabled } from './zto-switches';
import type { MaybeLookupConfig } from '../services/lookup-types';
import type { ZtoRows, ZtoStatusEntry } from './zto-status-queue';

export type ZtoSweepRows = { closed: ZtoStatusEntry[]; open: ZtoStatusEntry[]; terminal: ZtoStatusEntry[] };
export type ZtoDetailWork = { list: ZtoStatusEntry[]; barCount: number };

export function rotateZtoSweepQueue<Entry>(list: Entry[] | null | undefined, cursor: number): Entry[] {
    if (!Array.isArray(list) || list.length <= 1) return list || [];
    const at = ((cursor % list.length) + list.length) % list.length;
    if (!at) return list;
    return list.slice(at).concat(list.slice(0, at));
}

function pruneZtoPickupVerdictSeen(closedAll: ZtoStatusEntry[], openAll: ZtoStatusEntry[]) {
    if (!ztoPickupVerdictSeenAt.size && !ztoSignedTimeProbeAt.size && !ztoStatusAskedAt.size) return;
    const keep = new Set();
    for (const entry of closedAll) keep.add(entry.key);
    for (const entry of openAll) keep.add(entry.key);
    ztoPickupVerdictSeenAt.forEach((_at, key) => { if (!keep.has(key)) ztoPickupVerdictSeenAt.delete(key); });
    ztoSignedTimeProbeAt.forEach((_at, key) => { if (!keep.has(key)) ztoSignedTimeProbeAt.delete(key); });
    ztoStatusAskedAt.forEach((_at, key) => { if (!keep.has(key)) ztoStatusAskedAt.delete(key); });
}

function ztoStatusLastAskedAt(entry: ZtoStatusEntry) {
    return Math.max(getZtoPickupVerdict(entry.code, entry.candidate)?.at || 0, ztoStatusAskedAt.get(entry.key) || 0);
}

export function captureZtoStatusAnswerOwner(key: string, history: ZtoRows, trash: ZtoRows, terminalDecision = false) {
    const liveHistory = history === dataState.scanHistory;
    const liveTrash = trash === dataState.deletedItems;
    const identity = () => {
        const identities = new Set<string>();
        const sources: ZtoRows[] = [liveHistory ? dataState.scanHistory : history, liveTrash ? dataState.deletedItems : trash];
        sources.forEach((list, side) => {
            for (const item of Array.isArray(list) ? list : []) {
                for (const barcode of Array.isArray(item?.barcodes) ? item.barcodes : []) {
                    if (pickupBarcodeKey(barcode?.code) !== key) continue;
                    const released = !terminalDecision || side === 1 && !!trashZtoTerminalDecision(item)
                        && !item.restoreClaim && !item.clearClaim && !itemHasRestoreMarkers(item) && !rowOperationActive(item);
                    identities.add(JSON.stringify([side, item.id ?? null, barcodeSignIdentity(item, barcode), barcode.scanIntent ?? null, released]));
                }
            }
        });
        return identities.size === 1 ? identities.values().next().value : null;
    };
    const captured = identity();
    const measured = storedZtoVerdict(key);
    return () => captured !== null && identity() === captured && storedZtoVerdict(key) === measured;
}

export function collectZtoSweepRows(history: ZtoRows, trash: ZtoRows): ZtoSweepRows {
    const closed = collectClosedBarcodesForZtoStatus(history, trash);
    const open = ztoAutoCloseEnabled() ? collectOpenBarcodesForZtoStatus(history) : [];
    const terminal = ztoAutoCloseEnabled() ? collectTerminalTrashBarcodesForZtoStatus(trash) : [];
    pruneZtoPickupVerdictSeen(closed.concat(terminal), open);
    return { closed, open, terminal };
}

function askedStamp(times: Map<string, number>, key: string) {
    return times.has(key) ? { at: times.get(key) } : null;
}

function closedNeedsAsking(entry: ZtoStatusEntry, force: boolean, signTimeKeys: Set<string> | null) {
    const verdict = getZtoPickupVerdict(entry.code, entry.candidate);
    if (!verdict) return force || !ztoPickupVerdictSeenAt.has(entry.key);
    if (verdict.closed === true) return !!signTimeKeys && signTimeKeys.has(entry.key) && verdict.signedAtExact !== true
        && (force || !ztoSignedTimeProbeAt.has(entry.key) || elapsedSince(ztoSignedTimeProbeAt.get(entry.key)) >= ZTO_OPEN_RECHECK_MS);
    return force || (verdict.closed === false || verdict.closed === null && !entry.signed && (entry.closedAt as number) > 0
        && getServerNow() - (entry.closedAt as number) <= ZTO_STATUS_TTL_MS) && ztoOpenRecheckIsDue(verdict);
}

function openNeedsAsking(entry: ZtoStatusEntry, force: boolean) {
    return force || ztoOpenRecheckIsDue(getZtoPickupVerdict(entry.code, entry.candidate) || askedStamp(ztoPickupVerdictSeenAt, entry.key));
}

function terminalNeedsAsking(entry: ZtoStatusEntry, force: boolean) {
    const verdict = getZtoPickupVerdict(entry.code, entry.candidate);
    if (entry.signed && verdict?.signedAtExact === true) return false;
    return force || ztoOpenRecheckIsDue(verdict || askedStamp(ztoPickupVerdictSeenAt, entry.key));
}

function returnedTrashWork(rows: ZtoSweepRows, trash: ZtoRows, force: boolean) {
    const all = ztoReturnedTrashCandidates(trash, true);
    const keep = new Set(all.map((entry) => entry.key));
    ztoReturnedTrashAskedAt.forEach((_at, key) => { if (!keep.has(key)) ztoReturnedTrashAskedAt.delete(key); });
    const statusKeys = new Set(rows.closed.concat(rows.open, rows.terminal).map((entry) => entry.key));
    return all.filter((entry) => !statusKeys.has(entry.key) && (force || ztoOpenRecheckIsDue(askedStamp(ztoReturnedTrashAskedAt, entry.key))))
        .map((entry) => ({ ...entry, returnedTrash: true }));
}

export function chooseZtoDetailWork(cfg: MaybeLookupConfig, rows: ZtoSweepRows, history: ZtoRows, trash: ZtoRows, force: boolean, due: boolean): ZtoDetailWork {
    const palm = lookupApiIsPalm(cfg);
    const signTimeKeys = palm ? new Set(collectClosedBarcodesForZtoStatus(history, []).map((entry) => entry.key)) : null;
    const closed = rows.closed.filter((entry) => closedNeedsAsking(entry, force, signTimeKeys));
    const open = rows.open.filter((entry) => openNeedsAsking(entry, force));
    const terminal = rows.terminal.filter((entry) => terminalNeedsAsking(entry, force));
    if (!due) return { list: [], barCount: 0 };
    const returned = palm ? returnedTrashWork(rows, trash, force) : [];
    const barKeys = new Set(force ? ztoStatusPendingList(history, trash).map((entry) => entry.key) : []);
    const queue = closed.filter((entry) => !barKeys.has(entry.key)).concat(open, terminal, returned);
    const bar = closed.filter((entry) => barKeys.has(entry.key))
        .sort((a, b) => ztoStatusLastAskedAt(a) - ztoStatusLastAskedAt(b))
        .slice(0, queue.length ? ZTO_STATUS_SWEEP_BATCH - 1 : ZTO_STATUS_SWEEP_BATCH);
    return { list: bar.concat(rotateZtoSweepQueue(queue, ztoState.ztoStatusSweepCursor)).slice(0, ZTO_STATUS_SWEEP_BATCH), barCount: bar.length };
}
