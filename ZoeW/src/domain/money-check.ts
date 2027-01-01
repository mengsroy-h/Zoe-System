import { fieldsOf } from '../core/check';
import { rowOperationActive, priceValueUnproven } from '../services/row-operation-lock';
import { barcodeEntriesOf, itemHasRestoreMarkers } from './barcode';
import { barcodeRegistryKey } from './barcode-key';
import { DAY_NOTE_GONE, DAY_NOTE_MANUAL, DAY_NOTE_PAID, ledgerDedOf, ledgerNumber } from './ledger';
import type { DeletedParcelRow, ParcelRow } from './parcel';
import type { LedgerBucketView, LedgerDelta } from './statistics';
import { trashReasonDeducted } from './trash-reason';
import { roundMoney } from '../core/money';

export type MoneyDays = Partial<Record<string, LedgerBucketView>>;
export type MoneyViews = { days: MoneyDays; history: readonly ParcelRow[]; trash: readonly DeletedParcelRow[] };
export type MoneyParcel = { code: string; cod: number; dod: number; src?: unknown; trashId?: string | undefined; flagged: boolean; landed: boolean };
export type MoneyScan = { parcel: MoneyParcel; scan: { cod?: unknown; dod?: unknown } | null };
export type MoneyCause = 'added-twice' | 'never-added' | 'not-deducted' | 'deducted-twice' | 'price' | 'unknown';
export type MoneyBook = { sum: LedgerDelta; held: boolean; parcels: MoneyParcel[] };

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const FIELDS = ['cod', 'dod', 'count'] as const;
const cents = (value: unknown) => roundMoney(ledgerNumber(value));

export const moneyOf = (record: LedgerBucketView | null | undefined): LedgerDelta => ({ cod: cents(record?.codDollar), dod: cents(record?.dodDollar), count: ledgerNumber(record?.totalCount) });
export const moneyLess = (left: LedgerDelta, right: LedgerDelta): LedgerDelta => ({ cod: cents(left.cod - right.cod), dod: cents(left.dod - right.dod), count: cents(left.count - right.count) });
export const moneyIsZero = (size: LedgerDelta) => FIELDS.every((field) => !size[field]);

function moneyPlus(into: LedgerDelta, size: LedgerDelta, sign = 1) {
    for (const field of FIELDS) into[field] = cents(into[field] + sign * size[field]);
}

export function keptMoneyOf(item: DeletedParcelRow): LedgerDelta {
    const kept: LedgerDelta = { cod: 0, dod: 0, count: 0 };
    for (const { barcode } of barcodeEntriesOf(item.barcodes)) if (barcode && barcode.isDeducted !== true) moneyPlus(kept, { cod: cents(barcode.cod), dod: cents(barcode.dod), count: 1 });
    return kept;
}

export function moneyBooks({ days, history, trash }: MoneyViews): Map<string, MoneyBook> {
    const books = new Map<string, MoneyBook>();
    const bookOf = (day: unknown) => {
        const key = typeof day === 'string' && DAY_RE.test(day) ? day : '*';
        const known = books.get(key);
        if (known) return known;
        const fresh: MoneyBook = { sum: { cod: 0, dod: 0, count: 0 }, held: key === '*', parcels: [] };
        books.set(key, fresh);
        return fresh;
    };
    const place = (item: ParcelRow | null | undefined, buried: DeletedParcelRow | null, trashId?: string) => {
        if (!item) return;
        const book = bookOf(item.scanDate), entries = barcodeEntriesOf(item.barcodes);
        if (!entries.length || item.clearClaim || itemHasRestoreMarkers(item) || rowOperationActive(item) || priceValueUnproven(item)) book.held = true;
        const entry = buried ? ledgerDedOf(days[String(item.scanDate)], trashId) : null;
        const landed = !!entry && entry.at === buried?.deletedAt && !entry.back;
        if (buried?.restoreClaim) book.held = true;
        for (const { barcode } of entries) {
            if (!barcode || !barcode.code) { book.held = true; continue; }
            const parcel: MoneyParcel = { code: String(barcode.code), cod: cents(barcode.cod), dod: cents(barcode.dod), src: barcode.src, flagged: barcode.isDeducted === true, landed, ...(buried ? { trashId } : {}) };
            book.parcels.push(parcel);
            if (parcel.flagged || landed) continue;
            if (buried && trashReasonDeducted(buried)) book.held = true;
            moneyPlus(book.sum, { cod: parcel.cod, dod: parcel.dod, count: 1 });
        }
    };
    const buriedIds = new Set<string>();
    history.forEach((item) => place(item, null));
    trash.forEach((item) => { if (item) { buriedIds.add(String(item.id)); place(item, item, String(item.id)); } });
    for (const day of Object.keys(days)) {
        const record = days[day], book = bookOf(day);
        for (const id of Object.keys(record?.ded || {})) {
            const manual = id.startsWith(DAY_NOTE_MANUAL), prefix = [DAY_NOTE_GONE, DAY_NOTE_PAID].find((name) => id.startsWith(name)), goneId = prefix ? id.slice(prefix.length) : '';
            const note = manual || goneId && !buriedIds.has(goneId) ? ledgerDedOf(record, id) : null;
            if (!note) continue;
            if (manual) { moneyPlus(book.sum, note, note.back ? 1 : -1); continue; }
            if (!ledgerDedOf(record, DAY_NOTE_PAID + goneId)) book.held = true;
            const deducted = ledgerDedOf(record, goneId);
            if (!deducted || deducted.back) moneyPlus(book.sum, note);
        }
    }
    return books;
}

export function moneyGapOf(day: string, days: MoneyDays, books: ReadonlyMap<string, MoneyBook>): LedgerDelta {
    return moneyLess(moneyOf(days[day]), books.get(day)?.sum || { cod: 0, dod: 0, count: 0 });
}

export function monthGapOf(month: string, months: MoneyDays, days: MoneyDays): LedgerDelta {
    const sum: LedgerDelta = { cod: 0, dod: 0, count: 0 };
    for (const day of Object.keys(days)) if (day.startsWith(month + '-') && DAY_RE.test(day)) moneyPlus(sum, moneyOf(days[day]));
    return moneyLess(moneyOf(months[month]), sum);
}

export function moneyCauseOf(gap: LedgerDelta, book: MoneyBook | undefined): { cause: MoneyCause; code?: string } {
    if (!gap.count) return { cause: 'price' };
    const over = gap.count > 0, one = Math.abs(gap.count) === 1;
    const same = (parcel: MoneyParcel) => one && parcel.cod === Math.abs(gap.cod) && parcel.dod === Math.abs(gap.dod);
    const pick = (cause: MoneyCause, test: (parcel: MoneyParcel) => boolean) => {
        const found = book?.parcels.find((parcel) => same(parcel) && test(parcel));
        return found ? { cause, code: found.code } : null;
    };
    return (over
        ? pick('not-deducted', (parcel) => parcel.flagged && !parcel.landed) || pick('added-twice', (parcel) => !parcel.flagged && !parcel.landed)
        : pick('deducted-twice', (parcel) => parcel.flagged || parcel.landed) || pick('never-added', (parcel) => !parcel.flagged && !parcel.landed))
        || { cause: 'unknown' };
}

export function misplacedParcels(keys: Record<string, unknown> | null | undefined, views: Pick<MoneyViews, 'history' | 'trash'>, dayOfBirth: (birth: number) => string, day: string) {
    const held = new Map<string, number>(), codes = new Map<string, string>(), moved = new Set<string>();
    for (const rows of [views.history, views.trash]) for (const item of rows) for (const { barcode } of barcodeEntriesOf(item?.barcodes)) {
        const key = barcode?.code ? barcodeRegistryKey(barcode.code) : null;
        if (!key) continue;
        held.set(key, (held.get(key) || 0) + 1);
        if (item.scanDate === day) codes.set(key, String(barcode?.code));
        const { birth } = fieldsOf(keys?.[key]);
        if (typeof birth === 'number' && (dayOfBirth(birth) === day) !== (item.scanDate === day)) moved.add(String(barcode?.code));
    }
    const lost: string[] = [], undated: string[] = [];
    for (const [key, value] of Object.entries(keys || {})) {
        if (value === null || held.has(key)) continue;
        const { birth } = fieldsOf(value);
        if (typeof birth !== 'number') undated.push(key);
        else if (dayOfBirth(birth) === day) lost.push(key);
    }
    return { lost, undated, moved: [...moved], twice: [...codes].filter(([key]) => (held.get(key) || 0) > 1).map(([, code]) => code) };
}

export function alteredParcels(book: MoneyBook | undefined, scans: readonly MoneyScan[], gap: LedgerDelta): string[] {
    const changed = scans.flatMap(({ parcel, scan }) => {
        const cod = cents(cents(scan?.cod) - parcel.cod), dod = cents(cents(scan?.dod) - parcel.dod);
        return scan && (cod || dod) ? [{ parcel, cod, dod }] : [];
    });
    const locked = changed.filter(({ parcel }) => parcel.src === 'zto');
    const whole = { cod: 0, dod: 0, count: 0 };
    for (const { cod, dod } of changed) moneyPlus(whole, { cod, dod, count: 0 });
    const named = locked.length ? locked : changed.length && moneyIsZero(moneyLess(gap, whole)) ? changed : [];
    const hidden = (book?.parcels || []).filter((parcel) => parcel.flagged && parcel.trashId === undefined);
    return [...new Set([...named.map(({ parcel }) => parcel), ...hidden].map((parcel) => parcel.code))];
}
