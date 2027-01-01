/** `toggleCloseStatus()` ៖ បិទ/បើកជួរទាំងមូល ៖ barcode ខ្លះបិទរួច · server ខុសពីអេក្រង់ · ចម្លើយយឺត · ប្តូរ session · ជួរបាត់ពេលសួរ។ */
import { CLOSE_QUIET, closeWorld } from '../split-trace-worlds/close.mjs';
export default {
    entry: 'toggleCloseStatus',
    quiet: CLOSE_QUIET,
    world: closeWorld,
    run: (entry, w, g) => entry(w.chance('other row', 0.02) ? 'id_9' : g.dataState.scanHistory[0].id),
    final: (g) => g.dataState.scanHistory
};
