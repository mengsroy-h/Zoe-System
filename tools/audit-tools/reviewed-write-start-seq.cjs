'use strict';
// ការកែដែលបានត្រួតលើ private.zoe_apply_engine_v1 ៖ A747 reply ប្រាប់ startSeq (head ក្រោម tenant lock) ·
// A772 rules អានតាម root ពី private.zoe_rule_nodes (មិនផ្ទុក rules ទាំងមូលរាល់ connection)។
const START_SEQ_REPLY = "'seq', next_seq, 'startSeq', head, 'now', now_ms, ";
const ORIGINAL_REPLY = "'seq', next_seq, 'now', now_ms, ";
const RULE_NODE_CHANGES = [
    ["    rules jsonb;\n    rules_root text;\n    root_rules jsonb;\n", "    rules jsonb;\n"],
    ["        rules := private.zoe_rule_node_v1('');\n", "        rules := private.zoe_rules();\n"],
    ["        for loc in select l.v from unnest(locs) with ordinality as l(v, n) order by l.v ->> 0, l.n loop\n", "        foreach loc in array locs loop\n"],
    ["            if rules_root is distinct from loc_path[1] then\n                rules_root := loc_path[1];\n                root_rules := private.zoe_rule_node_v1(rules_root);\n            end if;\n"
        + "            if not private.zoe_check_location(rules, root_rules, loc_path, ctx) then\n", "            if not private.zoe_check_location(rules, loc_path, ctx) then\n"]
];
function projectRuleNodesEngine(definition) {
    return RULE_NODE_CHANGES.reduce((text, [current, original]) => {
        if (text.split(current).length !== 2) throw new Error('Reviewed rule-node engine lookup changed');
        return text.replace(current, () => original);
    }, definition);
}
function projectStartSeqEngine(definition) {
    if (definition.split(START_SEQ_REPLY).length !== 2 || definition.split("'startSeq'").length !== 2)
        throw new Error('Reviewed start-seq engine reply changed');
    return projectRuleNodesEngine(definition.replace(START_SEQ_REPLY, ORIGINAL_REPLY));
}
function projectReviewedStartSeq(catalog) {
    return { ...catalog, engine: { ...catalog.engine, core: projectStartSeqEngine(catalog.engine.core) } };
}
module.exports = { projectStartSeqEngine, projectReviewedStartSeq };
