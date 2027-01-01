'use strict';
// ការកែដែលបានត្រួតលើ private.zoe_apply_engine_v1 ៖ A747 reply ប្រាប់ startSeq (head ក្រោម tenant lock) ·
// A772 rules អានតាម root ពី private.zoe_rule_nodes (មិនផ្ទុក rules ទាំងមូលរាល់ connection) ·
// A1072 cas ពីរកន្លែងក្នុងការសរសេរតែមួយ ហើយ conflict ប្រាប់កន្លែង (`at`) ·
// A1107 ការលុបអចិន្ត្រៃយ៍ (p_purge) ពិនិត្យច្បាប់តាម zoe_check_purge_v1 (ការសរសេរធម្មតានៅ loop ដដែល)។
const START_SEQ_REPLY = "'seq', next_seq, 'startSeq', head, 'now', now_ms, ";
const ORIGINAL_REPLY = "'seq', next_seq, 'now', now_ms, ";
const RULE_NODE_CHANGES = [
    ["    rules jsonb;\n    rules_root text;\n    root_rules jsonb;\n", "    rules jsonb;\n"],
    ["        rules := private.zoe_rule_node_v1('');\n", "        rules := private.zoe_rules();\n"],
    ["        for loc in select l.v from unnest(locs) with ordinality as l(v, n) order by l.v ->> 0, l.n loop\n", "        foreach loc in array locs loop\n"],
    ["            if rules_root is distinct from loc_path[1] then\n                rules_root := loc_path[1];\n                root_rules := private.zoe_rule_node_v1(rules_root);\n            end if;\n"
        + "            if not private.zoe_check_location(rules, root_rules, loc_path, ctx) then\n", "            if not private.zoe_check_location(rules, loc_path, ctx) then\n"]
];
const PAIRED_AT = " || case when paired then jsonb_build_object('at', op_at) else '{}'::jsonb end;\n";
const PAIRED_WRITE_CHANGES = [
    ["    paired boolean;\n    op_at bigint;\n", ''],
    ["    paired := ops_count = 2 and p_ops -> 0 ->> 'k' = 'cas' and p_ops -> 1 ->> 'k' = 'cas';\n", ''],
    ["if kind = 'cas' and ops_count <> 1 and paired is not true then", "if kind = 'cas' and ops_count <> 1 then"],
    ["    for op, op_at in select e.value, e.ordinality - 1 from jsonb_array_elements(p_ops) with ordinality e loop\n", "    for op in select e.value from jsonb_array_elements(p_ops) e loop\n"],
    ["'value', current_value)\n                       " + PAIRED_AT + '                end if;\n            end if;\n', "'value', current_value);\n                end if;\n            end if;\n"],
    ["'value', current_value)\n                   " + PAIRED_AT + '            end if;\n', "'value', current_value);\n            end if;\n"]
];
const PURGE_CHECK_CHANGES = [["        if p_purge is not null then\n            perform private.zoe_check_purge_v1(rules, locs, ctx);\n"
    + "            locs := '{}'::jsonb[];\n        end if;\n", '']];
function projectChanges(definition, changes, message) {
    return changes.reduce((text, [current, original]) => {
        if (text.split(current).length !== 2) throw new Error(message);
        return text.replace(current, () => original);
    }, definition);
}
const projectRuleNodesEngine = (definition) => projectChanges(definition, RULE_NODE_CHANGES, 'Reviewed rule-node engine lookup changed');
function projectStartSeqEngine(definition) {
    if (definition.split(START_SEQ_REPLY).length !== 2 || definition.split("'startSeq'").length !== 2)
        throw new Error('Reviewed start-seq engine reply changed');
    const unpurged = projectChanges(definition.replace(START_SEQ_REPLY, ORIGINAL_REPLY), PURGE_CHECK_CHANGES, 'Reviewed purge rule check changed');
    return projectRuleNodesEngine(projectChanges(unpurged, PAIRED_WRITE_CHANGES, 'Reviewed paired-write engine changed'));
}
function projectReviewedStartSeq(catalog) {
    return { ...catalog, engine: { ...catalog.engine, core: projectStartSeqEngine(catalog.engine.core) } };
}
module.exports = { projectStartSeqEngine, projectReviewedStartSeq };
