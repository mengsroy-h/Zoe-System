/** `applyBarcodeCloseChange()` ៖ បិទ/បើក barcode មួយ ៖ គ្រប់ជម្រើស (ស្ងាត់ · ពេល Sign · អត្តសញ្ញាណ · អ្នកបិទ · របាយការណ៍) · ចម្លើយយឺត · ប្តូរ session · server ខុស។ */
import { CLOSE_QUIET, closeWorld } from '../split-trace-worlds/close.mjs';
export default {
    entry: 'applyBarcodeCloseChange',
    quiet: CLOSE_QUIET,
    tools: '{ identity: barcodeSignIdentity }',
    world: closeWorld,
    run(entry, w, g) {
        const row = g.dataState.scanHistory[0], one = row.barcodes?.[0];
        w.report = w.chance('report', 0.4) ? {} : undefined;
        const options = w.pick('options', undefined, null, {}, { closedBy: 'aaaaaaa1' }, { silent: true, showModal: false, closedAt: w.now - w.pick('at', 1000, 1000, 9e9, -5000), claimCloser: true, closedBy: 'bbbbbbb1', settlementReport: w.report,
            ...(one && w.chance('identity', 0.7) ? { expectedSignIdentity: w.chance('same identity', 0.85) ? w.tools.identity(row, one) : 'x' } : {}) }, { claimCloser: true, closedBy: 'aaaaaaa1', settlementReport: w.report });
        return entry(row.id, w.chance('other code', 0.03) ? 'TEST999' : 'TEST100', w.chance('close', 0.65), options);
    },
    final: (g, w) => [g.dataState.scanHistory, w.report]
};
