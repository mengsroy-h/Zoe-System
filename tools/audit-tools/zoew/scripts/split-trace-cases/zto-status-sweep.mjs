/** `runZtoStatusSweep()` ៖ ជ្រើសកញ្ចប់ត្រូវសួរ · ជួរសួរក្នុងហាង · បញ្ជីចុះហត្ថលេខា · បញ្ជីត្រឡប់ · ចម្លើយនីមួយៗ · ប្តូរ session ឬបណ្ដាញកណ្តាលទី។ */
const DAY = 86400000;
export default {
    entry: 'runZtoStatusSweep',
    quiet: ['elapsedSince', 'getServerNow', 'getZoneDateKey', 'pickupBarcodeKey', 'lookupApiIsPalm', 'getZtoPickupVerdict', 'ztoOpenRecheckIsDue', 'ztoStatusLastAskedAt', 'ztoAutoCloseEnabled', 'collectClosedBarcodesForZtoStatus',
        'collectOpenBarcodesForZtoStatus', 'collectTerminalTrashBarcodesForZtoStatus', 'ztoStatusPendingList', 'ztoReturnedTrashCandidates', 'ztoStatusSweepGapMs', 'ztoSignedSweepCadenceMs', 'ztoStatusNetworkAllowed', 'ztoSignedNetworkAllowed', 'ztoAbandonHoldIsActive'],
    world(w) {
        const calm = w.chance('calm', 0.5), palm = w.chance('palm', 0.5);
        let session = 1, blocked = false;
        const trouble = (name) => { if (!calm && w.chance(name + ' trouble', 0.06)) w.pick(name + ' which', () => { session++; }, () => { blocked = true; }, () => { blocked = true; })(); };
        const answer = async (name, value) => { await w.wait(5 + Math.floor(w.roll(name + ' ms') * 900)); trouble(name); return value; };
        const verdicts = new Map(), maps = () => new Map();
        const ztoPickupVerdictSeenAt = maps(), ztoSignedTimeProbeAt = maps(), ztoStatusAskedAt = maps(), ztoReturnedTrashAskedAt = maps();
        const entriesOf = (kind, share) => Array.from({ length: Math.floor(w.roll(kind + ' many') * w.pick(kind + ' size', 0, 3, 9, 16, 30) * share) }, (_, n) => {
            const code = 'TEST' + (w.chance(kind + n + ' shared', 0.05) ? 'S0' : kind + n), key = code, item = 'i' + kind + n;
            if (w.chance(code + ' known', 0.6)) verdicts.set(key, { closed: w.pick(code + ' closed', true, true, false, false, null), at: w.now - w.pick(code + ' age', 1000, 700000, DAY), signedAtExact: w.pick(code + ' exact', true, false, undefined) });
            for (const [name, one] of Object.entries({ seen: ztoPickupVerdictSeenAt, probe: ztoSignedTimeProbeAt, asked: ztoStatusAskedAt, trash: ztoReturnedTrashAskedAt })) if (w.chance(code + name, 0.25)) one.set(key, w.now - w.pick(code + name + ' at', 1000, 700000));
            return { code, key, itemId: item, candidate: { c: n }, since: w.now - DAY * (1 + (n % 4)), closedAt: w.pick(code + ' closedAt', w.now - DAY, w.now - 40 * DAY, 0), deletedAt: 5, signed: w.chance(code + ' signed', 0.2), ...(kind === 'O' ? { open: true } : {}), ...(kind === 'T' ? { terminalDecision: true } : {}) };
        });
        const closed = entriesOf('C', 1), open = entriesOf('O', 1), terminal = entriesOf('T', 0.5), back = entriesOf('R', 0.6);
        for (const one of [closed[0], open[0]]) if (one && w.chance('left behind', 0.2)) for (const map of [ztoPickupVerdictSeenAt, ztoReturnedTrashAskedAt, ztoStatusAskedAt, ztoSignedTimeProbeAt]) map.set('GONE', 5);
        const pending = closed.concat(terminal).filter((one) => !one.signed && w.chance(one.key + ' pending', 0.5));
        const dataState = { scanHistory: [{ id: 'h' }], deletedItems: back.concat(terminal).map((one) => ({ id: one.itemId, barcodes: [{ code: one.code }, null] })).concat(w.chance('odd trash', 0.2) ? [null, { id: 'x' }] : []) };
        const ztoState = { ztoStatusInFlight: w.chance('busy', 0.02), ztoStatusLastSweepAt: w.pick('last', 0, w.now - 1000, w.now - 60000, w.now - 60000), ztoStatusSweepCursor: w.pick('cursor', 0, 0, 3, 17), ztoReturnedSweepAt: w.pick('returned at', 0, 0, w.now - 1000), ztoStatusFailStreak: w.pick('streak', 0, 2), ztoSignedSweepAt: 0 };
        const cfg = { url: 'u' }, codes = closed.concat(open, terminal, back).map((one) => one.code);
        const moveBack = () => {
            back.forEach((one, n) => { if (w.chance('moved ' + n, 0.2)) back[n] = { ...one, ...w.pick('moved how ' + n, { itemId: 'moved' }, { since: one.since + 1 }, { deletedAt: 9 }, { since: w.now - 9 * DAY }) }; });
            if (w.chance('trash unread', 0.05)) dataState.deletedItems = null;
        };
        const range = { from: 'D' + Math.floor((w.now - 3 * DAY) / DAY), to: 'D9' };
        const pickSome = (name, share) => codes.filter((code) => w.chance(name + code, share)).map((barcode) => ({ barcode, at: 'A' }));
        return {
            dataState, ztoState, ztoPickupVerdictSeenAt, ztoSignedTimeProbeAt, ztoStatusAskedAt, ztoReturnedTrashAskedAt, ztoReturnedOwed: { from: w.pick('owed', '', range.from, 'A', 'Z'), partials: 0 },
            elapsedSince: (at) => (at ? w.now - at : Infinity), getServerNow: () => w.now, getZoneDateKey: (at, add) => 'D' + (Math.floor(at / DAY) + (add || 0)), pickupBarcodeKey: (code) => String(code || ''),
            captureZtoSession: () => { const mine = session; return { current: () => mine === session, ownsLock: () => mine === session || w.chance('lock', 0.5) }; },
            ztoStatusFeatureConfig: () => (w.chance('no config', 0.02) ? null : cfg), ztoStatusSecretIsLocked: () => w.chance('locked', 0.02), lookupApiIsPalm: () => palm,
            ztoStatusNetworkAllowed: () => !blocked && w.seed % 7 !== 0, ztoSignedNetworkAllowed: () => !blocked && w.seed % 5 !== 0, ztoStatusBlockIsTransient: () => w.chance('transient', 0.7),
            ztoStatusSweepGapMs: () => (ztoState.ztoStatusFailStreak ? 60000 : 20000), ztoSignedSweepCadenceMs: () => w.seed % 2 ? 20000 : 8000, scheduleZtoStatusSweep() {}, ztoSignedLivePollWanted: () => w.chance('live', 0.6), ztoAutoCloseEnabled: () => w.seed % 6 !== 0, ztoSignedSweepIsDue: () => w.chance('signed due', 0.7),
            loadZtoPickupStatusOnce() {}, collectClosedBarcodesForZtoStatus: (_data, trash) => (trash.length ? closed : closed.filter((_one, n) => n % 3)), collectOpenBarcodesForZtoStatus: () => open, collectTerminalTrashBarcodesForZtoStatus: () => terminal, ztoStatusPendingList: () => pending,
            getZtoPickupVerdict: (code) => verdicts.get(code) || null, ztoOpenRecheckIsDue: (entry) => !entry || w.now - entry.at > 600000, ztoReturnedTrashCandidates: (_trash, all) => (all ? back : back.filter((_one, n) => n % 4)),
            captureZtoStatusAnswerOwner: (key) => () => w.chance('owner ' + key, calm ? 1 : 0.93), captureZtoSignedAnswerOwners: () => ({ owners: 1 }), ztoAbandonHoldIsActive: () => w.chance('hold', 0.2),
            ztoSweepLaneOf: () => 'lane', ztoSweepLaneTurn: () => ({ mode: w.pick('turn', 'free', 'claim', 'claim', 'wait'), waitMs: w.pick('wait', 0, 5000, 300000) }), claimZtoSweepLane: () => answer('claim', w.pick('claimed', 'won', 'won', 'lost')),
            closeZtoSignedBarcodes: () => answer('signed', { closed: w.pick('signed closed', 0, 2), flipped: w.pick('flipped', 0, 1), more: w.chance('more', 0.2), keys: new Set(codes.filter((code) => w.chance('signed key ' + code, 0.15))), signedCodes: w.pick('codes', null, ['X'], ['X']), signedRange: w.pick('signed range', null, range, range), readRange: w.pick('read range', null, range) }),
            sweepZtoPalmLap: () => answer('palm lap', w.pick('lap', null, { closed: w.pick('lap closed', 0, 2), flipped: w.pick('lap flipped', 0, 1), more: w.chance('lap more', 0.2), keys: new Set(codes.filter((code) => w.chance('lap key ' + code, 0.15))) })), ztoReturnLapIsDue: () => w.chance('lap due', 0.5),
            renderZtoSyncViews() {}, scheduleZtoFinalMarks() {}, ztoOldestOpenStamp: () => 5, ztoReturnedOwedRange: () => range, ztoOpenSinceDay: () => 'S',
            fetchZtoReturnedPages: () => answer('returned', moveBack() || { returned: pickSome('back ', 0.4), state: 'ok', sentState: 'ok' }), ztoReturnedStanding: async (_cfg, read) => answer('standing', { returned: read.returned.slice(1), checked: w.chance('checked', 0.7) }), settleZtoReturnedOwed() {}, removeReturnedZtoBarcodes() {},
            checkZtoStatusForBarcode: async (_cfg, code) => { await answer('ask ' + code); if (w.chance('ask fails ' + code, 0.1)) throw new Error('x'); return w.chance('no answer ' + code, 0.1) ? null : { closed: w.pick('is ' + code, true, true, false, null), signedAt: 'S', returnedAt: w.pick('went back ' + code, '', '', 'R'), misplaced: w.pick('wrong ' + code, true, false), sentOut: w.pick('sent ' + code, true, undefined) }; },
            setZtoPickupVerdict: (code, value) => { verdicts.set(code, { closed: value, at: w.now }); }, autoCloseBarcodeFromZto: () => answer('auto close', w.chance('auto closed', 0.8)), showToast() {},
            ZTO_STATUS_SWEEP_BATCH: 10, ZTO_OPEN_RECHECK_MS: 600000, ZTO_STATUS_TTL_MS: 30 * DAY
        };
    },
    run: (entry, w) => entry(w.chance('force', 0.4)),
    final: (g) => [g.ztoState, g.ztoReturnedOwed, g.ztoPickupVerdictSeenAt, g.ztoSignedTimeProbeAt, g.ztoStatusAskedAt, g.ztoReturnedTrashAskedAt]
};
