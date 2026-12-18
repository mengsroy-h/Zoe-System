'use strict';
// A747 ៖ ការកែតែមួយដែលបានត្រួតលើ private.zoe_apply_engine_v1 ៖ reply ប្រាប់ startSeq (head ក្រោម tenant lock)។
const START_SEQ_REPLY = "'seq', next_seq, 'startSeq', head, 'now', now_ms, ";
const ORIGINAL_REPLY = "'seq', next_seq, 'now', now_ms, ";
function projectStartSeqEngine(definition) {
    if (definition.split(START_SEQ_REPLY).length !== 2 || definition.split("'startSeq'").length !== 2)
        throw new Error('Reviewed start-seq engine reply changed');
    return definition.replace(START_SEQ_REPLY, ORIGINAL_REPLY);
}
function projectReviewedStartSeq(catalog) {
    return { ...catalog, engine: { ...catalog.engine, core: projectStartSeqEngine(catalog.engine.core) } };
}
module.exports = { projectStartSeqEngine, projectReviewedStartSeq };
