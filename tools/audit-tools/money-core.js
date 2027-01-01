// ⛔ ផលិតដោយ `node tools/audit-tools/money-reality-check.js --emit-core ZoeW/dist-audit/ZoeW/app.js tools/audit-tools/money-core.js`
//    (`npm --prefix ZoeW run money:core`) ពីកូដលុយពិតរបស់ ZoeW React — កុំកែដោយដៃ។ `money-reality-test` ធ្លាក់ពេលវាចាស់ជាងកូដ។
const CENTS_PER_DOLLAR = 100;

const HALF_CENT_NEARNESS = 1e-4;

const FAST_CENTS_LIMIT = 1e10;

const APP_TIME_ZONE = 'Asia/Phnom_Penh';

const APP_TIME_ZONE_OFFSET_MINUTES = 420;

const SCAN_PROTOCOL_MAX_INTEGER = 9007199254740990;

const DAY_MS = 24 * 60 * 60 * 1000;

const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const DAY_NOTE_MANUAL = 'man_';

const DAY_NOTE_GONE = 'gone_';

const DAY_NOTE_PAID = 'paid_';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const isOpen = (b) => b.isClosed !== true;

const keepsMoney = (b) => b.isClosed !== true && b.isDeducted !== true;

function decimalCents(amount) {
        const [digits, exponent = '0'] = String(amount).split('e');
        return Math.round(Number(digits + 'e' + (Number(exponent) + 2)));
    }

function moneyCents(value) {
        if (!Number.isFinite(value)) return value;
        const amount = Math.abs(value), scaled = amount * CENTS_PER_DOLLAR;
        const nearHalf = Math.abs(scaled - Math.floor(scaled) - 0.5) < HALF_CENT_NEARNESS;
        const cents = nearHalf || scaled > FAST_CENTS_LIMIT ? decimalCents(amount) : Math.round(scaled);
        return value < 0 && cents ? -cents : cents;
    }

function roundMoney(value) {
        return moneyCents(value) / CENTS_PER_DOLLAR;
    }

function ledgerNumber(value) {
        const n = parseFloat(value);
        return isFinite(n) ? n : 0;
    }

function statsMonthOf(dateKey) {
        const key = String(dateKey === undefined || dateKey === null ? '' : dateKey);
        return PICKUP_DATE_KEY_PATTERN.test(key) ? key.substring(0, 7) : '';
    }

function statsPositive(value) {
        const n = ledgerNumber(value);
        return n > 0 ? n : 0;
    }

function statsMoney(value) {
        return roundMoney(statsPositive(value));
    }

function statsCount(value) {
        return Math.round(statsPositive(value));
    }

function countPickedUpCustomers(record) {
        return record && record.pickedUpPhones ? Object.keys(record.pickedUpPhones).length : 0;
    }

function uncollectedBarcodeValue(entry) {
        if (!entry || typeof entry !== 'object') return null;
        return { cod: statsMoney(entry.cod), dod: statsMoney(entry.dod) };
    }

function uncollectedItemValue(item, skipKeys) {
        const out = { cod: 0, dod: 0 };
        if (!item || typeof item !== 'object') return out;
        const add = (source) => {
            const value = uncollectedBarcodeValue(source);
            if (!value) return;
            out.cod += value.cod;
            out.dod += value.dod;
        };
        const entries = (item.barcodes && Array.isArray(item.barcodes)) ? scanConfirmedBarcodes(item) : null;
        if (scanPendingSlot(item) === null) return out;
        if (entries) {
            entries.forEach((b) => { if (b && !b.isClosed && !b.isDeducted && !(skipKeys && skipKeys.has(barcodeRegistryKey(b.code)))) add(b); });
            return out;
        }
        if (!item.isClosed && !item.isDeducted) add(item);
        return out;
    }

function ledgerDedOf(record, trashId) {
        const ded = record && typeof record === 'object' && record.ded && typeof record.ded === 'object' ? record.ded : null;
        const entry = ded && typeof trashId === 'string' ? ded[trashId] : null;
        if (!entry || typeof entry !== 'object' || typeof entry.at !== 'number' || !isFinite(entry.at) || entry.at <= 0) return null;
        return {
            at: entry.at,
            cod: Math.max(0, ledgerNumber(entry.cod)),
            dod: Math.max(0, ledgerNumber(entry.dod)),
            count: Math.max(0, ledgerNumber(entry.count)),
            back: entry.back === true
        };
    }

function trashDeductionLanded(item, date) {
        if (!item || typeof item.id !== 'string' || typeof item.deletedAt !== 'number' || !isFinite(item.deletedAt)) return false;
        const record = dailyRevenueData && dailyRevenueData[date];
        const entry = ledgerDedOf(record, item.id);
        return !!entry && entry.at === item.deletedAt && !entry.back;
    }

function uncollectedValueByDate() {
        const out = {};
        const restoring = new Map();
        (Array.isArray(deletedItems) ? deletedItems : []).forEach((source) => {
            if (!source || typeof source !== 'object' || !source.restoreClaim || typeof source.id !== 'string') return;
            restoring.set(source.id, new Set((Array.isArray(source.barcodes) ? source.barcodes : []).filter(Boolean).map((b) => barcodeRegistryKey(b.code))));
        });
        [scanHistory, deletedItems].forEach((list) => {
            if (!Array.isArray(list)) return;
            const history = list === scanHistory;
            list.forEach((item) => {
                if (!item || typeof item !== 'object') return;
                const date = String(item.scanDate === undefined || item.scanDate === null ? '' : item.scanDate);
                if (!PICKUP_DATE_KEY_PATTERN.test(date)) return;
                if (!history && trashDeductionLanded(item, date)) return;
                const value = uncollectedItemValue(item, history && item.restoreClaimId ? restoring.get(item.restoreClaimId) : null);
                if (!value.cod && !value.dod) return;
                const bucket = out[date] || (out[date] = { cod: 0, dod: 0 });
                bucket.cod += value.cod;
                bucket.dod += value.dod;
            });
        });
        return out;
    }

function collectedValueOf(ledgerCod, ledgerDod, uncollected) {
        const open = (uncollected && typeof uncollected === 'object') ? uncollected : {};
        const cod = roundMoney(Math.max(0, statsMoney(ledgerCod) - statsMoney(open.cod)));
        const dod = roundMoney(Math.max(0, statsMoney(ledgerDod) - statsMoney(open.dod)));
        return { cod: cod, dod: dod, total: roundMoney(cod + dod) };
    }

function collectedSetFromRecord(record) {
        const out = {};
        if (!record || typeof record !== 'object') return out;
        Object.keys(record).forEach((key) => {
            const entry = record[key];
            if (!entry || typeof entry !== 'object') return;
            out[key] = { c: statsMoney(entry.c), d: statsMoney(entry.d) };
        });
        return out;
    }

function collectedTotalsOfDay(record) {
        const set = collectedSetFromRecord(record);
        const keys = Object.keys(set);
        let cod = 0;
        let dod = 0;
        Object.values(set).forEach((entry) => { cod += entry.c; dod += entry.d; });
        cod = roundMoney(cod);
        dod = roundMoney(dod);
        return { cod: cod, dod: dod, total: roundMoney(cod + dod), count: keys.length };
    }

function recalcItemMoneyFromBarcodes(target) {
        if (!target.barcodes) throw new TypeError('ROW_BARCODES_MISSING');
        target.cod = roundMoney(target.barcodes.reduce((sum, b) => sum + (parseFloat(b.cod) || 0), 0));
        target.dod = roundMoney(target.barcodes.reduce((sum, b) => sum + (parseFloat(b.dod) || 0), 0));
        target.price = roundMoney(target.cod + target.dod);
    }

function barcodeRegistryKey(code) {
        return canonicalBarcodeRegistryKey(code);
    }

function barcodeEntriesOf(value) {
        if (Array.isArray(value)) {
            const out = [];
            value.forEach((b, i) => { if (b !== null && b !== undefined) out.push({ barcode: b, index: i }); });
            return out;
        }
        if (value && typeof value === 'object') {
            return Object.entries(value)
                .filter(([k]) => /^\d+$/.test(k))
                .sort(([a], [b]) => Number(a) - Number(b))
                .flatMap(([k, barcode]) => (barcode === null || barcode === undefined ? [] : [{ barcode, index: Number(k) }]));
        }
        return [];
    }

function rawSnapshotToItemList(data, label) {
        if (!data || typeof data !== 'object') return [];
        const isRecord = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
        const records = Array.isArray(data)
            ? data.filter(isRecord)
            : Object.entries(data).flatMap(([key, v]) => { if (!isRecord(v)) return []; if (!v.id) v.id = key; return [v]; });
        const total = Array.isArray(data) ? data.filter((item) => item !== null && item !== undefined).length : Object.keys(data).length;
        if (records.length !== total && window.ZoeErrors) {
            ZoeErrors.capture(new Error('Skipped non-object records in snapshot'), { zone: 'data', context: 'rawSnapshotToItemList ' + (label || ''), skipped: total - records.length });
        }
        const list = records.filter((item) => barcodeEntriesOf(item.barcodes).some((entry) => entry.barcode && typeof entry.barcode === 'object'));
        if (list.length !== records.length && window.ZoeErrors) {
            ZoeErrors.capture(new Error('Skipped records without barcodes in snapshot'), { zone: 'data', context: 'rawSnapshotToItemList ' + (label || ''), skipped: records.length - list.length });
        }
        return list;
    }

function pickupBarcodeKey(code) {
        const raw = String(code === undefined || code === null ? '' : code).trim();
        return raw ? barcodeRegistryKey(raw) : '';
    }

function collectedMarkValueOf(barcode) {
        return { c: statsMoney(barcode && barcode.cod), d: statsMoney(barcode && barcode.dod) };
    }

function appZoneParts(ms) {
        const at = typeof ms === 'number' ? ms : Number(ms);
        try {
            const parts = {};
            const memo = appZoneParts;
            if (!memo.zoneFormat || memo.zoneFormat.ctor !== Intl.DateTimeFormat) {
                memo.zoneFormat = {
                    ctor: Intl.DateTimeFormat,
                    fmt: new Intl.DateTimeFormat('en-GB', {
                        timeZone: APP_TIME_ZONE, hour12: false,
                        year: 'numeric', month: '2-digit', day: '2-digit',
                        hour: '2-digit', minute: '2-digit', second: '2-digit'
                    })
                };
            }
            memo.zoneFormat.fmt.formatToParts(at).forEach((p) => { if (p.type !== 'literal') parts[p.type] = p.value; });
            if (parts.year && parts.month && parts.day) {
                if (parts.hour === '24') parts.hour = '00';
                return parts;
            }
        } catch (e) { quietFailure('timezone', e); }
        const shifted = new Date(at + APP_TIME_ZONE_OFFSET_MINUTES * 60000);
        return {
            year: String(shifted.getUTCFullYear()),
            month: String(shifted.getUTCMonth() + 1).padStart(2, '0'),
            day: String(shifted.getUTCDate()).padStart(2, '0'),
            hour: String(shifted.getUTCHours()).padStart(2, '0'),
            minute: String(shifted.getUTCMinutes()).padStart(2, '0'),
            second: String(shifted.getUTCSeconds()).padStart(2, '0')
        };
    }

function getZoneDateKey(ms, dayOffset) {
        const parts = appZoneParts(ms);
        const base = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
        const shifted = new Date(base + (dayOffset || 0) * 86400000);
        return shifted.getUTCFullYear() + '-'
            + String(shifted.getUTCMonth() + 1).padStart(2, '0') + '-'
            + String(shifted.getUTCDate()).padStart(2, '0');
    }

function canonicalBarcodeRegistryKey(code) {
        const normalized = String(code || '').trim().toUpperCase();
        return normalized.replace(/[%.#$[\]/\x00-\x1F\x7F]/g, (character) => '%' + character.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
    }

function scanProtocolText(value, maximum) {
        return typeof value === 'string' && value.length > 0 && value.length <= maximum;
    }

function scanProtocolInteger(value, minimum = 0) {
        return Number.isSafeInteger(value) && Number(value) >= minimum && Number(value) <= SCAN_PROTOCOL_MAX_INTEGER;
    }

function scanProtocolMoney(value) {
        return typeof value === 'number' && Number.isFinite(value) && value >= 0
            && roundMoney(value) === value && scanProtocolInteger(moneyCents(value));
    }

function isRecord(value) {
        return typeof value === 'object' && value !== null && !Array.isArray(value);
    }

function scanOperationValid(value) {
        if (!isRecord(value) || value.v !== 2
            || typeof value.id !== 'string' || !/^scan_[a-f0-9]{32}$/.test(value.id) || !scanProtocolText(value.actorUid, 2048)
            || !scanProtocolText(value.scope, 2048) || !scanProtocolText(value.code, 256)
            || !scanProtocolText(value.registryKey, 768) || value.registryKey !== canonicalBarcodeRegistryKey(value.code) || !scanProtocolInteger(value.birth, 1)
            || typeof value.scanDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.scanDate) || value.month !== value.scanDate.slice(0, 7)
            || !scanProtocolMoney(value.cod) || !scanProtocolMoney(value.dod) || value.count !== 1
            || value.monthToken !== 'op_m' + value.id.slice(5)
            || typeof value.phase !== 'string' || !['admitted', 'prepared', 'committed', 'cancelled'].includes(value.phase)) return false;
        const fields = ['v', 'id', 'actorUid', 'scope', 'code', 'registryKey', 'birth', 'scanDate', 'month', 'cod', 'dod', 'count', 'monthToken', 'phase'];
        if (['targetId', 'payloadHash', 'phone', 'locker', 'closedAt'].some(key => value[key] !== undefined) || value.phase === 'prepared' || value.phase === 'committed') {
            if (!scanProtocolText(value.targetId, 128) || !/^[a-zA-Z0-9_-]+$/.test(value.targetId)
                || typeof value.payloadHash !== 'string' || !/^[a-f0-9]{64}$/.test(value.payloadHash)
                || !scanProtocolText(value.phone, 2048) || !scanProtocolText(value.locker, 2048) || !scanProtocolInteger(value.closedAt)
                || value.phase === 'admitted') return false;
            fields.push('targetId', 'payloadHash', 'phone', 'locker', 'closedAt');
        }
        return Object.keys(value).every(key => fields.includes(key));
    }

function scanRegistryOwner(operation) {
        return { v: 2, intent: operation.id, actorUid: operation.actorUid, birth: operation.birth };
    }

function scanRegistryOwned(value, operation) {
        const expected = scanRegistryOwner(operation);
        return isRecord(value) && Object.keys(value).length === Object.keys(expected).length
            && Object.keys(expected).every(key => value[key] === expected[key]);
    }

function scanPendingSlot(row) {
        const marker = row?.scanPending;
        if (marker === undefined || marker === null) return undefined;
        if (!marker || typeof marker !== 'object' || Array.isArray(marker) || Object.keys(marker).length !== 6
            || typeof marker.intent !== 'string' || !/^scan_[a-f0-9]{32}$/.test(marker.intent) || !scanProtocolText(marker.actorUid, 2048)
            || !scanProtocolText(marker.code, 256) || !scanProtocolInteger(marker.birth, 1)
            || typeof marker.payloadHash !== 'string' || !/^[a-f0-9]{64}$/.test(marker.payloadHash)
            || typeof marker.slot !== 'string' || !/^(0|[1-9][0-9]{0,8})$/.test(marker.slot)) return null;
        const barcode = (row?.barcodes)?.[marker.slot];
        return barcode?.code === marker.code && barcode?.createdAt === marker.birth && barcode?.scanIntent === marker.intent ? marker.slot : null;
    }

function scanConfirmedBarcodes(row) {
        const slot = scanPendingSlot(row);
        if (slot === null) return null;
        return Object.entries(row?.barcodes || {}).filter(([key]) => key !== slot).map(([, barcode]) => barcode);
    }

function scanPendingMatches(row, operation) {
        const marker = row?.scanPending;
        if (!scanOperationValid(operation) || !operation.targetId || scanPendingSlot(row) === undefined || scanPendingSlot(row) === null
            || marker?.intent !== operation.id || marker.actorUid !== operation.actorUid
            || marker.code !== operation.code || marker.birth !== operation.birth || marker.payloadHash !== operation.payloadHash
            || typeof marker.slot !== 'string' || !/^(0|[1-9][0-9]{0,8})$/.test(marker.slot)) return false;
        const barcode = (row?.barcodes)?.[marker.slot];
        return !!barcode && barcode.code === operation.code && barcode.createdAt === operation.birth
            && barcode.cod === operation.cod && barcode.dod === operation.dod && row?.scanDate === operation.scanDate
            && row.phone === operation.phone && barcode.locker === operation.locker
            && (operation.closedAt === 0 ? barcode.isClosed === false && !barcode.closedAt
                : barcode.isClosed === true && barcode.closedAt === operation.closedAt);
    }

function parseParcelNumber(value) {
        return parseFloat(`${value}`);
    }

function units(item, predicate) {
        const entries = barcodeEntriesOf(item && item.barcodes);
        if (entries.length) return entries.filter(({ barcode }) => barcode && predicate(barcode)).length;
        const count = Math.max(0, Math.round(parseParcelNumber(item && item.count) || 0));
        return item && predicate(item) ? count : 0;
    }

function notedCount(record, inTrash) {
        return Object.keys(record?.ded || {}).reduce((sum, id) => {
            const manual = id.startsWith(DAY_NOTE_MANUAL), trashId = id.slice(DAY_NOTE_GONE.length), gone = id.startsWith(DAY_NOTE_GONE) && !inTrash.has(trashId);
            const note = manual || gone ? ledgerDedOf(record, id) : null;
            if (!note) return sum;
            if (manual) return sum + (note.back ? note.count : -note.count);
            const deducted = ledgerDedOf(record, trashId);
            return sum + Math.max(0, note.count - (deducted && !deducted.back ? deducted.count : 0));
        }, 0);
    }

function replacedPickupCount(day, record, pickup, rows, inTrash) {
        let purged = 0, purgedOnScanDay = 0;
        Object.keys(record?.ded || {}).forEach((id) => {
            const note = id.startsWith(DAY_NOTE_PAID) && !inTrash.has(id.slice(DAY_NOTE_PAID.length)) ? ledgerDedOf(record, id) : null;
            if (!note) return;
            purged += note.count;
            if (getZoneDateKey(note.at, 0) === day) purgedOnScanDay += note.count;
        });
        if (!purgedOnScanDay) return 0;
        const held = new Set(rows.flatMap((item) => item && item.scanDate === day ? barcodeEntriesOf(item.barcodes).map(({ barcode }) => barcodeRegistryKey(barcode?.code)) : []));
        const missing = purged - Object.keys(pickup?.pickedUpBarcodes || {}).filter((key) => !held.has(key)).length;
        return Math.max(0, Math.min(purgedOnScanDay, missing));
    }

function findPackageCountGaps(input) {
        const dailyRevenue = input.dailyRevenue || {};
        const open = new Map();
        const kept = new Map();
        const add = (map, day, n) => { if (n && typeof day === 'string') map.set(day, (map.get(day) || 0) + n); };
        (input.history || []).forEach((item) => add(open, item && item.scanDate, units(item, isOpen)));
        (input.trash || []).forEach((item) => {
            const deducted = item ? ledgerDedOf(dailyRevenue[String(item.scanDate)], String(item.id)) : null;
            if (!deducted || deducted.back) add(kept, item && item.scanDate, units(item, keepsMoney));
        });
        const inTrash = new Set((input.trash || []).map((item) => item && item.id));
        const gaps = [];
        Object.keys(dailyRevenue).sort().forEach((day) => {
            if (!DAY_RE.test(day) || day < input.sinceDay || (input.untilDay && day > input.untilDay)) return;
            const total = parseParcelNumber(dailyRevenue[day] && dailyRevenue[day].totalCount);
            if (!Number.isFinite(total)) return;
            const scanned = total - notedCount(dailyRevenue[day], inTrash);
            const pickup = input.dailyPickup && input.dailyPickup[day];
            if (pickup && Number.isSafeInteger(pickup.pickupResetEpoch) && pickup.pickupResetEpoch > 0) return;
            const pickedRaw = pickup ? parseParcelNumber(pickup.packagesPickedUp) : 0;
            const picked = Number.isFinite(pickedRaw) ? pickedRaw : 0;
            const raw = scanned - picked - (open.get(day) || 0) - (kept.get(day) || 0);
            const gap = raw > 0 ? Math.max(0, raw - replacedPickupCount(day, dailyRevenue[day], pickup || undefined, [...(input.history || []), ...(input.trash || [])], inTrash)) : raw;
            if (gap !== 0) gaps.push({ day, scanned, picked, open: open.get(day) || 0, kept: kept.get(day) || 0, gap });
        });
        return gaps;
    }
