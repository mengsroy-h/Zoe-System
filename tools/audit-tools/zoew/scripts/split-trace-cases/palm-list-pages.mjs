/** `fetchZtoPalmListAllPages()` ៖ ទំព័រស្របគ្នា 8 · ការទាយចំនួនទំព័រ · ផ្ទៀង track ជាក្រុម · សាកឡើងវិញ · ប្តូរ session ឬដាច់បណ្ដាញកណ្តាលទី · ទំព័រខ្វះ · ត្រឡប់/ចុះហត្ថលេខា។ */
export default {
    entry: 'fetchZtoPalmListAllPages',
    quiet: ['ztoListPositiveCount', 'shopScope', 'elapsedSince'],
    world(w) {
        const calm = w.chance('calm', 0.5), size = w.pick('size', 0, 1, 4, 12, 40), per = 10;
        const tabs = { 3: Math.ceil(size * w.roll('tab3')), 5: Math.ceil(size * w.roll('tab5') / 2) };
        let session = 1;
        const offlineAt = !calm && w.chance('offline?', 0.1) ? w.now + w.roll('offline') * 4000 : Infinity;
        const trouble = (name) => { if (!calm && w.chance(name + ' switched', 0.01)) session++; };
        const failure = () => Object.assign(new Error('F'), w.pick('failure', { httpStatus: 500 }, { httpStatus: 500 }, { httpStatus: 429 }, { httpStatus: 429 }, {}, {}, { notConfigured: true, transient: true }, w.chance('hard', 0.2) ? { httpStatus: 404 } : {}, w.chance('hard', 0.2) ? { notConfigured: true } : {}));
        const viewState = { ztoListSyncNote: '' }, store = {};
        const site = w.pick('site', 'S1', 'S1', '', 5);
        const hint = { shop: w.pick('hint shop', 'shop', 'shop', 'other'), site: w.pick('hint site', 'S1', 'S1', 'S2'), pages: w.pick('hint pages', { 3: 3, 5: 1 }, { 3: 60, 5: 40 }, { 3: 2, 5: 9 }, null, { 3: 'x' }) };
        const saved = w.pick('saved', null, JSON.stringify(hint), JSON.stringify(hint), 'bad{');
        const codeOf = (tab, page, n) => (w.chance('odd ' + tab + page + n, 0.02) ? w.pick('odd', null, 'x', ' TESTODD0001 ', 5) : 'TEST' + (w.chance('twin ' + tab + page + n, 0.05) ? 'twin' : tab + '0' + page + '0' + n + 'aa'));
        const evidenceOf = (code) => ({ barcode: w.chance('foreign ' + code, 0.02) ? 'TESTFOREIGN' : code, from: w.pick('from ' + code, 'VN', '', undefined, 5), arrivals: w.pick('arrivals ' + code, ['2027-01-01 10:00:00'], ['a', '', 5, 'b'], [], undefined), ztoClosed: w.pick('closed ' + code, true, false, null, 'x'),
            signedAt: w.pick('signed ' + code, 'S', 'S', '', 5, undefined, undefined), returnedAt: w.pick('back ' + code, 'R', 'R', '', 5, undefined, undefined), sentOutAt: w.pick('out ' + code, 'R', 'Q', undefined), misplacedAt: w.pick('misplaced ' + code, 'R', undefined) });
        const share = calm ? 0 : w.pick('failing', 0.02, 0.1, 0.4, 0.4), pageShare = calm ? 0 : w.pick('pages failing', share, share, 0.75);
        return {
            ZTO_PALM_LIST_MAX_PAGES: w.pick('page ceiling', 1000, 1000, 1000, 3),
            navigator: { get onLine() { return w.now < offlineAt; } }, viewState, appLocalStore: store, elapsedSince: (at) => w.now - at,
            captureZtoSession: () => { const mine = session; return { current: () => mine === session }; }, shopScope: () => 'shop',
            safeStoreGet: () => saved, safeStoreSet() {}, buildZtoListApiUrl: () => (w.chance('no url', 0.02) ? '' : 'https://shop.test'), ztoIdentityTargetTrusted: () => w.chance('trusted', 0.98),
            buildLookupRequestHeaders: async () => { await w.wait(5); trouble('headers'); return { H: 1 }; }, ztoIdToken: async () => { await w.wait(9); return w.chance('token', 0.98) ? 'T' : ''; },
            ztoListPositiveCount: (value) => (Number(value) > 0 ? Number(value) : 0),
            async fetchZtoListPage(cfg, from, to, page, scan, palm) {
                const name = palm.tracks ? 'track ' + palm.tracks.length + palm.tracks[0] : 'page ' + page + (palm.tabs || '');
                await w.wait(20 + Math.floor(w.roll(name + ' ms') * 900));
                trouble(name);
                if (w.chance(name + ' fail', palm.tracks || page === 1 ? share : pageShare)) throw w.chance(name + ' empty', 0.02) ? null : failure();
                if (w.chance(name + ' no body', 0.005)) return null;
                if (palm.tracks) return { siteName: w.pick('track site', '', 'ហាង ក', 'ហាង ខ', 5), evidence: w.chance('no evidence', 0.02) ? null : palm.tracks.filter((code) => w.chance('answered ' + code, calm ? 1 : 0.9)).flatMap((code) => (w.chance('empty row', 0.02) ? [null, evidenceOf(code)] : [evidenceOf(code)])) };
                const asked = palm.tabs || ['3', '5'];
                const list = asked.flatMap((tab) => (page <= tabs[tab] ? Array.from({ length: per }, (_, n) => { const code = codeOf(tab, page, n); return code === null && n % 2 ? null : { barcode: code, phone: '011', cod: n, dod: 0, from: w.pick('row from', 'CN', '', undefined) }; }) : []));
                const grown = w.chance(name + ' grown', 0.03) ? 2 : 0;
                return { site: w.pick('site', '', 'S1', 'S2'), siteName: w.pick('site name', '', 'ហាង គ', 'ហាង ឃ'), otherScans: n0(page), pages: Math.max(tabs[3], tabs[5]) + grown, tabPages: w.chance('counts', 0.85) ? w.pick('count shape', { 3: tabs[3] + grown, 5: tabs[5] }, { 3: tabs[3] + grown, 5: tabs[5] }, { 3: tabs[3], 5: 'x' }, { 3: -1 }, { 3: Infinity, 5: tabs[5] }, 'x') : undefined, candidates: w.chance('no list', 0.01) ? null : list };
            },
            __site: site
        };
    },
    run: (entry, w, g) => entry({ url: 'u', palmAccount: { siteCode: g.__site } }, '2027-01-01', '2027-01-02'),
    final: (g) => g.viewState
};
const n0 = (page) => (page === 1 ? 2 : undefined);
