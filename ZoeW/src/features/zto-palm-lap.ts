import { captureClockOperation, getServerClockBounds, getServerNow, serverClockIsTrustworthy } from '../core/clock';
import { elapsedSince } from '../core/elapsed';
import { dataState } from '../core/state';
import { barcodeAbandonBasis, barcodeAbandonIsRipe, barcodeSignBasis, parseTimestampFromId } from '../domain/barcode';
import { memoBarcodeHold } from '../domain/cleanup';
import { pickupBarcodeKey } from '../domain/pickup-marks';
import { documentIsHidden } from '../platform/document-io';
import { linkIsFrugal } from '../services/network';
import { captureZtoSession, saveZtoPickupStatus, setZtoPickupVerdict, ztoSignedTimeMillis } from '../services/zto-verdicts';
import { barcodeOrigin } from './known-origin';
import { ZTO_PALM_TRACK_BATCH, readZtoPalmTracks, ztoPalmCode, ztoPalmEach, ztoPalmReturnedScan } from './zto-palm-pull';
import { noteZtoPalmWait, settleZtoPalmWaits, tickZtoPalmWaits, ztoPalmWaitOf } from './zto-palm-waits';
import { removeReturnedZtoBarcodes } from './zto-returned';
import { ZTO_SIGNED_FRESH_MS, ZTO_STATUS_SWEEP_BATCH, closeZtoSignedEntries, settleZtoSignedRead, ztoSignedCloseRetryIsHeld, ztoUserIsActive } from './zto-signed-sweep';
import { ztoPalmLap, ztoPalmLapLeft, ztoPalmProofs, ztoPalmRipe } from './zto-status-reset';
import { autoLookupInFlight } from './auto-lookup-state';
import type { LookupConfig } from '../services/lookup-types';
import type { ZtoReturnedScan } from '../core/zto-types';
import type { ZtoPalmEvidence } from './zto-palm-pull';
import type { captureZtoSignedAnswerOwners } from './zto-signed-sweep';
import type { ZtoRows, ZtoStatusEntry } from './zto-status-queue';

export const ZTO_RETURN_LAP_ACTIVE_MS = 10 * 60 * 1000;
export const ZTO_RETURN_LAP_IDLE_MS = 30 * 60 * 1000;
export const ZTO_PALM_LAP_BATCHES_MAX = 4;
export const ZTO_PALM_LAP_CONCURRENCY = 2;
export const ZTO_PALM_LAP_RETRY_MS = 60 * 1000;

type ZtoPalmLapSweep = {
    readonly cfg: LookupConfig; readonly history: ZtoRows; readonly force: boolean;
    readonly signedCodes: string[]; readonly closed: number; readonly completeServerAt: number;
    readonly owners: ReturnType<typeof captureZtoSignedAnswerOwners>;
};
type ZtoPalmRipeEntry = { entry: ZtoStatusEntry; ripeAt: number; traced: boolean };
type ZtoPalmLapRound = { readonly mine: Set<string>; readonly aged: Map<string, ZtoPalmRipeEntry>; keys: Set<string>; signed: Map<string, { entry: ZtoStatusEntry; at: string }>; returned: ZtoReturnedScan[]; flipped: number; failed: number; missed: boolean };

export function ztoReturnLapIsDue(at: number) {
    return elapsedSince(at) >= (ztoUserIsActive() ? ZTO_RETURN_LAP_ACTIVE_MS : ZTO_RETURN_LAP_IDLE_MS);
}

function ztoPalmRetryWaitMs(fails: number) {
    return fails ? Math.min(ZTO_RETURN_LAP_ACTIVE_MS, ZTO_PALM_LAP_RETRY_MS * 2 ** (fails - 1)) : 0;
}

function ripeZtoPalmEntries(open: ZtoStatusEntry[]) {
    const now = getServerNow();
    const known = new Map(open.map((entry) => [entry.key, entry]));
    const ripe = new Map<string, ZtoPalmRipeEntry>();
    for (const item of Array.isArray(dataState.scanHistory) ? dataState.scanHistory : []) {
        if (!item || !item.id || !Array.isArray(item.barcodes)) continue;
        const parentAt = item.createdAt || parseTimestampFromId(item.id) || now;
        const holdOf = memoBarcodeHold(item);
        for (const b of item.barcodes) {
            const code = ztoPalmCode(b && b.code), key = pickupBarcodeKey(code);
            if (!key || !barcodeAbandonIsRipe(b, parentAt, now, holdOf(b))) continue;
            ripe.set(key, { entry: known.get(key) || { key, code, since: barcodeSignBasis(b, item) }, ripeAt: barcodeAbandonBasis(b, parentAt) + holdOf(b), traced: !!barcodeOrigin(item, code) });
        }
    }
    return ripe;
}

function ztoPalmRipeUnproven(ripe: Map<string, ZtoPalmRipeEntry>) {
    const needed = Math.max(0, ...[...ripe.values()].map((one) => one.ripeAt));
    return [...ripe.values()].filter(({ entry }) => {
        const proof = ztoPalmProofs.get(entry.key);
        return !proof || proof.serverAt < needed || elapsedSince(proof.at) > ZTO_SIGNED_FRESH_MS;
    }).map((one) => one.entry);
}

function planZtoPalmLap(entries: ZtoStatusEntry[], ripe: ZtoStatusEntry[], force: boolean) {
    const wanted = force || !(documentIsHidden() || linkIsFrugal());
    const present = new Map<string, ZtoStatusEntry>();
    for (const entry of entries) if (!present.has(entry.key) && ztoPalmCode(entry.code) === entry.code) present.set(entry.key, entry);
    for (const key of [...ztoPalmLapLeft.keys()]) if (!present.has(key)) ztoPalmLapLeft.delete(key);
    const underway = [...ztoPalmLapLeft].some(([key, retry]) => !retry && !ztoSignedCloseRetryIsHeld(key));
    if (wanted && (ztoReturnLapIsDue(ztoPalmLap.at) || force && !underway)) {
        ztoPalmLap.at = Date.now();
        present.forEach((_entry, key) => ztoPalmLapLeft.set(key, false));
    }
    const rested = elapsedSince(ztoPalmLap.failedAt) >= ztoPalmRetryWaitMs(ztoPalmLap.fails);
    const left = [...ztoPalmLapLeft].filter(([, retry]) => wanted && (rested || !retry));
    const named = new Map<string, ZtoStatusEntry>();
    for (const entry of ripe.concat(left.flatMap(([key]) => present.get(key) || []))) {
        const name = ztoPalmCode(entry.code) === entry.code ? entry.code.toUpperCase() : '';
        if (name && !named.has(name) && !ztoSignedCloseRetryIsHeld(entry.key)) named.set(name, entry);
    }
    const due = [...named.values()];
    return Array.from({ length: Math.min(ZTO_PALM_LAP_BATCHES_MAX, Math.ceil(due.length / ZTO_PALM_TRACK_BATCH)) },
        (_, i) => due.slice(i * ZTO_PALM_TRACK_BATCH, (i + 1) * ZTO_PALM_TRACK_BATCH));
}

function ztoPalmSignStanding(entry: ZtoStatusEntry, found: ZtoPalmEvidence) {
    if (found.ztoClosed === false) return 'unsigned';
    if (found.ztoClosed !== true) return 'undecided';
    const at = ztoSignedTimeMillis(found.signedAt, serverClockIsTrustworthy() ? getServerNow() : Infinity);
    return entry.open || at >= (Number(entry.since) || 0) ? 'signed' : 'undecided';
}

function noteZtoPalmRipe(key: string, standing: string, at: number, serverAt: number) {
    if (standing !== 'unsigned') ztoPalmProofs.delete(key);
    if (!serverAt) return;
    if (standing === 'unsigned') ztoPalmProofs.set(key, { at, serverAt });
    noteZtoPalmWait(key, standing === 'unsigned' ? null : { at, serverAt, signed: standing === 'signed' });
}

function noteZtoPalmAnswer(sweep: ZtoPalmLapSweep, round: ZtoPalmLapRound, entry: ZtoStatusEntry, found: ZtoPalmEvidence, standing: string) {
    if (!round.mine.has(entry.key) || !sweep.owners.current(entry.key)) return;
    if (standing === 'signed' && entry.open) {
        round.signed.set(entry.key, { entry, at: String(found.signedAt || '') });
        return;
    }
    if (standing === 'signed') {
        setZtoPickupVerdict(entry.code, true, String(found.signedAt || '') || undefined, true);
        round.flipped++;
    } else if (found.ztoClosed === true) return;
    else {
        const back = entry.open ? ztoPalmReturnedScan(entry.code, found) : null;
        if (back) round.returned.push(back);
        setZtoPickupVerdict(entry.code, entry.open && found.ztoClosed !== false ? null : false, undefined, true);
    }
    round.keys.add(entry.key);
}

async function readZtoPalmLap(sweep: ZtoPalmLapSweep, batches: ZtoStatusEntry[][], round: ZtoPalmLapRound) {
    const session = captureZtoSession();
    const clock = captureClockOperation();
    await ztoPalmEach(batches, ZTO_PALM_LAP_CONCURRENCY, async (batch) => {
        if (round.failed >= ZTO_PALM_LAP_CONCURRENCY || !session.current() || navigator.onLine === false || autoLookupInFlight.size > 0) return;
        batch.forEach((entry) => ztoPalmLapLeft.delete(entry.key));
        const at = Date.now(), serverAt = getServerClockBounds()?.lowerMs || 0;
        const answer = await readZtoPalmTracks(sweep.cfg, batch.map((entry) => entry.code)).catch(() => null);
        if (!session.current()) return;
        if (!answer) {
            round.failed++;
            batch.forEach((entry) => ztoPalmLapLeft.set(entry.key, true));
            return;
        }
        sweep.owners.refresh();
        for (const entry of batch) {
            const name = entry.code.toUpperCase(), found = answer.found.get(name), trackless = answer.trackless.has(name), one = round.aged.get(entry.key);
            const standing = found ? ztoPalmSignStanding(entry, found) : trackless && !one?.traced ? 'unsigned' : 'undecided';
            if (one) noteZtoPalmRipe(entry.key, standing, at, clock.current() ? serverAt : 0);
            if (found) noteZtoPalmAnswer(sweep, round, entry, found, standing);
            else if (!trackless) {
                round.missed = true;
                ztoPalmLapLeft.set(entry.key, true);
            }
        }
    });
    return session.current();
}

function settleZtoPalmRipe(completeServerAt: number, asked: ZtoStatusEntry[], failed: boolean) {
    const ripe = ripeZtoPalmEntries([]);
    const waits = settleZtoPalmWaits(ripe);
    for (const key of [...ztoPalmProofs.keys()]) if (!ripe.has(key)) ztoPalmProofs.delete(key);
    const unproven = new Set(ztoPalmRipeUnproven(ripe).map((entry) => entry.key));
    const left = asked.filter((entry) => unproven.has(entry.key)).length;
    if (!unproven.size) ztoPalmRipe.tries = 0;
    else if (asked.length) ztoPalmRipe.tries = failed || left === asked.length ? ztoPalmRipe.tries + 1 : Math.min(1, left);
    const unheard = [...unproven].some((key) => elapsedSince(ztoPalmWaitOf(key)?.at) > ZTO_SIGNED_FRESH_MS);
    if (!completeServerAt || unheard) return settleZtoSignedRead(0);
    const reads = [...ztoPalmProofs.values(), ...waits];
    settleZtoSignedRead(Math.min(completeServerAt, ...reads.map((read) => read.serverAt)), Math.min(Date.now(), ...reads.map((read) => read.at)));
}

export async function sweepZtoPalmLap(sweep: ZtoPalmLapSweep, open: ZtoStatusEntry[], bar: ZtoStatusEntry[]) {
    const { cfg, history, force, owners } = sweep;
    const out = { keys: new Set<string>(), closed: 0, flipped: 0, more: false };
    tickZtoPalmWaits(ZTO_SIGNED_FRESH_MS);
    const aged = ripeZtoPalmEntries(open);
    const round: ZtoPalmLapRound = { mine: new Set(open.concat(bar).map((entry) => entry.key)), aged, keys: out.keys, signed: new Map(), returned: [], flipped: 0, failed: 0, missed: false };
    const listed = new Set(sweep.signedCodes.map((code) => pickupBarcodeKey(code)));
    const ripe = elapsedSince(ztoPalmRipe.askedAt) >= ztoPalmRetryWaitMs(ztoPalmRipe.tries) ? ztoPalmRipeUnproven(aged) : [];
    const batches = planZtoPalmLap(open.concat(bar).filter((entry) => !listed.has(entry.key)), ripe, force);
    const ripeKeys = new Set(ripe.map((entry) => entry.key));
    const asked = batches.flat().filter((entry) => ripeKeys.has(entry.key));
    if (asked.length) ztoPalmRipe.askedAt = Date.now();
    if (!await readZtoPalmLap(sweep, batches, round)) return null;
    if (round.failed || round.missed) Object.assign(ztoPalmLap, { fails: ztoPalmLap.fails + 1, failedAt: Date.now() });
    else if (batches.length) ztoPalmLap.fails = 0;
    if (round.keys.size) saveZtoPickupStatus();
    if (round.returned.length) removeReturnedZtoBarcodes(round.returned, history, sweep.signedCodes);
    const signed = [...round.signed.values()].map((one) => one.entry);
    const closes = await closeZtoSignedEntries({ cfg, history, force, owners, limit: Math.max(0, ZTO_STATUS_SWEEP_BATCH - sweep.closed) }, signed, (key) => round.signed.get(key)?.at || undefined);
    if (!closes) return null;
    closes.keys.forEach((key) => out.keys.add(key));
    if (!closes.finished) signed.filter((entry) => !closes.keys.has(entry.key)).forEach((entry) => ztoPalmLapLeft.set(entry.key, false));
    settleZtoPalmRipe(sweep.completeServerAt, asked, round.failed > 0);
    return { ...out, closed: closes.closed, flipped: round.flipped, more: closes.more };
}
