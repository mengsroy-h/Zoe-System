import { getServerNow } from '../core/clock';
import { quietFailure } from '../core/quiet';
import { dataState, firebaseState } from '../core/state';
import { getFormattedDate } from '../core/timezone';
import { DAY_NOTE_GONE, DAY_NOTE_PAID, ledgerDedValue } from '../domain/ledger';
import { keptMoneyOf } from '../domain/money-check';
import { keptUnpickedOf } from '../domain/package-count-guard';
import type { DeletedParcelRow } from '../domain/parcel';
import type { LedgerDelta } from '../domain/statistics';
import { DAY_MS, TRASH_RETENTION_MS } from '../domain/time-limits';
import { dbOp } from './network';
import { captureTrashGenerationOwner, readTrashConsumption } from './trash-generation';

async function writeNote(day: string, id: string, size: (LedgerDelta & { back?: boolean }) | null) {
    const sdk = firebaseState.fb, noteDb = firebaseState.db;
    if (!sdk || !noteDb || !/^[a-zA-Z0-9_-]{1,64}$/.test(id)) return;
    try {
        const notedAt = getServerNow(), note = size && ledgerDedValue({ at: notedAt, back: false, ...size });
        await dbOp(sdk.runTransaction(sdk.ref(noteDb, `zoew_daily_revenue_cod_dod/${day}/ded/${id}`), Object.assign(() => note, { txOutcomeWitness: () => 'not-applied' as const, txAdvisory: true })));
    } catch (error) { quietFailure('day-count-note', error); }
}

export function noteTrashGone(item: DeletedParcelRow) {
    const count = keptUnpickedOf(item), kept = keptMoneyOf(item), day = item.scanDate;
    if (!count && !kept.count || typeof day !== 'string' || !dataState.dailyRevenueData[day] || day < getFormattedDate(new Date(getServerNow() - TRASH_RETENTION_MS + DAY_MS))) return Promise.resolve();
    return Promise.all([count ? writeNote(day, DAY_NOTE_GONE + item.id, { cod: 0, dod: 0, count }) : null, writeNote(day, DAY_NOTE_PAID + item.id, { ...kept, count: Math.max(0, kept.count - count) })]).then(() => {});
}

export function forgetTrashGone(id: string, day: string | null | undefined) {
    if (typeof day !== 'string') return Promise.resolve();
    const noted = [DAY_NOTE_GONE + id, DAY_NOTE_PAID + id].filter((note) => dataState.dailyRevenueData[day]?.ded?.[note]);
    return Promise.all(noted.map((note) => writeNote(day, note, null))).then(() => {});
}

export function goneNotesOf(day: string) {
    const notes = Object.keys(dataState.dailyRevenueData[day]?.ded || {}).flatMap((id) => [DAY_NOTE_GONE, DAY_NOTE_PAID].filter((note) => id.startsWith(note)).map((note) => id.slice(note.length)));
    return [...new Set(notes)];
}

export async function forgetRestoredNotes(day: string) {
    const owner = captureTrashGenerationOwner();
    if (!owner) return false;
    const read = await Promise.all(goneNotesOf(day).map(async (id) => {
        const consumed = await readTrashConsumption(id, owner);
        if (consumed.ok && consumed.value?.kind === 'restore') await forgetTrashGone(id, day);
        return consumed.ok;
    }));
    return !read.includes(false);
}
