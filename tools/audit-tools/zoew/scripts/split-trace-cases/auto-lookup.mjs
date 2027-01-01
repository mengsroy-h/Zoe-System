/** `attemptAutoLookup()` ៖ cache · តារាងអតិថិជន · សោ PIN · ក្រៅបណ្ដាញ · cooldown · ជួរពេញ · ចម្លើយគ្រប់កូដកំហុស ZTO · ប្តូរ session ពេលកំពុងសួរ (ផ្លូវផ្ទាំង និងផ្លូវជួរស្កេន)។ */
const CODES = ['ZTO_AUTH_EXPIRED', 'ZTO_AUTH_EXPIRED', 'ZTO_AUTH_EXPIRED', 'ZTO_IDENTITY_REQUIRED', 'ZTO_IDENTITY_REQUIRED', 'ZTO_IDENTITY_UNAVAILABLE', 'ZTO_AUTH_NOT_CONFIGURED', 'ZTO_CONFIG_INVALID', 'ZTO_PROXY_NOT_CONFIGURED', 'ZTO_PALM_NOT_CONFIGURED', 'ZTO_RATE_LIMITED',
    'ZTO_TIMEOUT', 'ZTO_BARCODE_INVALID', 'ZTO_UPSTREAM_REJECTED', 'ZTO_UPSTREAM_UNAVAILABLE', '', 'ZTO_ODD'];
const BRANCH_UNSET = ['site:missing', 'site:project-branch', 'branch:no-account-site', 'branch:project-mismatch'];
export default {
    entry: 'attemptAutoLookup',
    quiet: ['must', 'findCustomerDataTableRow', 'lookupApiIsZto', 'lookupApiIsPalm', 'lookupApiSendsHeader', 'palmSessionLostText'],
    tools: '{ failed: autoLookupFailureAt, busy: autoLookupInFlight, queue: autoLookupQueueRetries, held: lookupAnswersHeldWhileSaving, fast: lookupFastCache }',
    world(w) {
        const calm = w.chance('calm', 0.6), palm = w.chance('palm', 0.5), zto = palm || w.chance('zto', 0.6);
        const cfg = { enabled: !w.chance('off', 0.02), fastMode: w.chance('fast', 0.5), url: w.chance('no url', 0.02) ? '' : zto ? 'https://shop.test/.netlify/functions/zto-order-detail?barcode={barcode}' : 'https://sheet.test/exec' + (w.chance('mark', 0.5) ? '?code={barcode}' : '/{barcode}'),
            headerName: 'X-Key', headerValueEnc: w.chance('header', 0.5) ? { h: 1 } : null, phoneField: 'data.phone', codField: 'data.cod', dodField: 'data.dod', autoSubmit: w.chance('auto', 0.4) };
        const lookupState = { customerDataTableSessionGeneration: 1, pendingLookupUnlockBarcode: '', pendingLookupUnlockResolve: w.chance('waiting unlock', 0.3) ? () => w.log('ដោះអ្នករង់ចាំមុន') : null, lookupLockedNoticeShown: w.chance('told', 0.4) };
        const scanState = { pendingBarcode: '', phoneModalTyped: w.chance('typed', 0.3) };
        const uiState = { isModalOpen: true }, viewState = { lookupStatus: { kind: '', text: '' }, phoneModalBusy: w.chance('saving', 0.1) };
        let session = 1;
        const offlineAt = w.chance('offline?', 0.12) ? w.now + w.roll('offline') * 6000 - 500 : Infinity;
        const trouble = (name) => {
            if (calm || !w.chance(name + ' trouble', 0.12)) return;
            w.pick(name + ' which', () => { session++; }, () => { lookupState.customerDataTableSessionGeneration++; }, () => { lookupState.customerDataTableSessionGeneration++; w.tools.busy.clear(); }, () => { scanState.pendingBarcode = 'OTHER'; },
                () => { uiState.isModalOpen = false; }, () => { viewState.lookupStatus = { kind: 'lookup-status-loading', text: 'ផ្សេង' }; }, () => { for (const key of w.tools.busy.keys()) w.tools.busy.set(key, {}); })();
        };
        const answer = async (name, value, ms = 300) => { await w.wait(5 + w.roll(name + ' ms') * ms); trouble(name); return value; };
        const captureLookupOperation = () => { const mine = session; return { current: () => mine === session, assertCurrent() { if (mine !== session) throw Object.assign(new Error('Lookup session changed'), { noRetry: true }); } }; };
        const failure = (code) => ({ code, reason: w.pick('reason', undefined, '', 'idtoken:missing', 'idtoken:missing', 'idtoken:expired', 'idtoken:kid-unknown', 'config:cookie', 'timeout') });
        const reply = () => {
            const kind = w.pick('reply', 'hit', 'hit', 'hit', 'miss', 'branch', 'fail', 'fail', 'fail', 'fail', 'bad', 'error', 'null');
            const status = w.pick('status', 400, 401, 403, 404, 409, 422, 429, 500, 502, 503);
            if (kind === 'fail') return [status, failure(w.pick('code', ...CODES))];
            if (kind === 'bad') return [w.chance('bad ok', 0.8) ? 200 : status, Error];
            if (kind === 'error') return [200, { error: 'x' }];
            if (kind === 'null') return [200, null];
            if (kind === 'branch') return [200, { found: false, code: 'ZTO_OTHER_BRANCH', reason: w.pick('branch', undefined, 'branch:other', 'branch:palm-other-branch', 'branch:odd', ...BRANCH_UNSET) }];
            if (kind === 'miss') return [200, w.pick('miss', {}, { found: false }, { success: false, data: { phone: '', cod: '', dod: 'x' } }, { code: 'ZTO_NOT_FOUND' })];
            return [200, { ...w.pick('found', { found: true }, { success: true }, {}), from: w.pick('from', 'VN', undefined, 5), data: { phone: w.pick('phone', '011000000', '', null), cod: w.pick('cod', 5, '1.005', '', null, 'x'), dod: w.pick('dod', 0, 2.5, undefined) } }];
        };
        const table = new Map(['TEST00000002'].filter(() => w.chance('in table', 0.3)).map((code) => [code, { phone: '012000000', cod: 3, dod: 1 }]));
        const cooldown = { definitive: 30000, transient: 6000 };
        const errors = { capture: (error, about) => w.log('capture ' + error?.message + JSON.stringify(about)) };
        return {
            navigator: { get onLine() { return w.now < offlineAt; } }, window: { ZoeErrors: w.chance('sentry', 0.95) ? errors : null }, ZoeErrors: errors, location: { origin: 'https://shop.test' },
            lookupState, scanState, uiState, viewState, securityState: {},
            getLookupApiConfig: () => (w.chance('no config', 0.01) ? null : cfg), captureLookupOperation, captureConnectionOperation: () => { const mine = session; return { current: () => mine === session }; },
            lookupApiIsZto: () => zto, lookupApiIsPalm: () => palm, lookupApiSendsHeader: () => !zto, lookupSecretLocked: () => w.chance('locked', 0.08), scheduleCustomerTableSoonRefresh() {},
            findCustomerDataTableRow: (code) => table.get(code) || null, rememberCustomerTableRow() {}, elapsedSince: (at) => (at ? w.now - at : Infinity),
            showToast() {}, confirmPhone() {}, fillEmptyLookupFields: () => ({ filledAny: w.chance('filled', 0.8), phoneWasAutoFilled: w.chance('auto filled', 0.7) }),
            isPinFlowPending: () => w.chance('pin open', 0.3), requestPinBeforeConfig: (run) => { w.timer(() => { w.log('PIN ត្រឹមត្រូវ'); run(); }, 700); },
            lookupKeyedUrl: async (_cfg, url) => { await answer('url'); if (w.chance('url refuse', 0.03)) throw new Error('url'); return url; }, decryptLookupSecret: () => answer('secret', w.pick('secret', 'S', '')),
            addPalmSessionHeader: async (_cfg, headers) => { await answer('palm'); headers.P = 1; }, addZtoIdentityHeader: async (_cfg, headers) => { headers.I = 1; return answer('identity', w.pick('identity', 'sent', 'unread', 'none')); },
            fetchWithTimeout: async (url, options, ms, text, read) => {
                await answer('fetch', 0, w.pick('speed', 400, 400, 4000));
                if (w.chance('fetch lost', 0.1)) throw w.pick('lost', null, new Error('Failed to fetch'), new Error(''), new Error(text), Object.assign(new Error('Failed to fetch'), { noRetry: true }));
                const [status, body] = reply();
                return { res: { ok: status === 200, status }, body: await read({ json: async () => { if (body === Error) throw new Error('json'); return body; } }) };
            },
            lookupFailureCooldownMs: (kind) => cooldown[kind], noteZtoPalmSessionRejected: () => w.chance('renewing', 0.4), palmRefreshHeld: () => w.chance('held', 0.4), palmSessionLostText: (_cfg, reason) => 'L' + reason
        };
    },
    async run(entry, w, g) {
        const sink = Object.fromEntries(['status', 'miss', 'fill', 'busy', 'locked'].map((name) => [name, (...args) => w.log('sink.' + name + ' ' + JSON.stringify(args))]));
        const all = [], many = w.chance('many', 0.5) ? 6 : 1, { failed, queue } = w.tools;
        if (w.chance('many failed', 0.1)) for (let n = 0; n < 100; n++) failed.set('OLD' + n, { at: w.now, ms: 6000 });
        for (let n = 0; n < many; n++) {
            const code = w.pick('code ' + n, 'TEST00000001', 'TEST00000001', 'TEST00000002', 'test00000003', 'TEST00000004', 'TEST00000005', 'bad!', ''), key = code.toUpperCase();
            if (w.chance('failed before ' + n, 0.08)) failed.set(key, w.pick('record ' + n, w.now - 9000, w.now - 40000, { at: w.now - 9000, ms: 30000 }, { at: w.now - 5000 }, { ms: 5 }));
            if (key && w.chance('queued ' + n, 0.4)) queue.set(key, { timer: w.chance('armed ' + n, 0.4) ? w.timer(() => w.log('ម៉ោងជួរចាស់'), 90000) : null, pending: true, armedAt: w.now - w.pick('since ' + n, 500, 30000) });
            const viaSink = w.chance('sink ' + n, 0.4);
            if (!viaSink) g.scanState.pendingBarcode = code;
            const one = entry(code, viaSink ? sink : undefined);
            all.push(one.then((value) => w.log('រួច ' + n + ' ' + value), (error) => w.log('បោះ ' + n + ' ' + error.message)));
            await w.wait(w.roll('gap ' + n) * w.pick('gap size ' + n, 20, 50, 600, 9000, 40000));
        }
        await Promise.all(all);
    },
    final: (g, w) => [g.lookupState, g.viewState, [...w.tools.failed], [...w.tools.busy.keys()], [...w.tools.queue.keys()], [...w.tools.held], [...w.tools.fast]]
};
