'use strict';
const { isDeepStrictEqual } = require('node:util');
// Exact reviewed persistence introduced by the restore-attestation migration and the
// restore-policy change log (admin restore policy migration: actor · previous ➜ new · time), plus the
// seller/shop-account change log (A1084 admin events migration: actor · before ➜ after · time), plus the
// list of scans whose money came from a Sheet (A1093 barcode evidence lock migration: shop · scan id).
// These rows contain schema metadata only; no private keys, grants or user data.
const REVIEWED_ATTESTATION_RELATIONS = [
    {"schema":"private","name":"zoe_admin_events","kind":"r","rls":true,"forced_rls":false,"acl":"{postgres=arwdDxtm/postgres}","columns":[["id","bigint",true],["tenant_id","uuid",false],["actor_uid","uuid",false],["actor_role","text",true],["subject","text",true],["action","text",true],["before_value","jsonb",false],["after_value","jsonb",false],["committed_at","timestamp with time zone",true]],"index_definition":null},
    {"schema":"private","name":"zoe_admin_events_id_seq","kind":"S","rls":false,"forced_rls":false,"acl":null,"columns":[["last_value","bigint",true],["log_cnt","bigint",true],["is_called","boolean",true]],"index_definition":null},
    {"schema":"private","name":"zoe_admin_events_pkey","kind":"i","rls":false,"forced_rls":false,"acl":null,"columns":[["id","bigint",false]],"index_definition":"CREATE UNIQUE INDEX zoe_admin_events_pkey ON private.zoe_admin_events USING btree (id)"},
    {"schema":"private","name":"zoe_admin_events_tenant_idx","kind":"i","rls":false,"forced_rls":false,"acl":null,"columns":[["tenant_id","uuid",false],["id","bigint",false]],"index_definition":"CREATE INDEX zoe_admin_events_tenant_idx ON private.zoe_admin_events USING btree (tenant_id, id DESC)"},
    {"schema":"private","name":"zoe_restore_attestation_events","kind":"r","rls":true,"forced_rls":false,"acl":"{postgres=arwdDxtm/postgres}","columns":[["tenant_id","uuid",true],["source_id","text",true],["revision","bigint",true],["attestation_id","text",true],["actor_uid","uuid",true],["session_id","uuid",true],["action","text",true],["verdict","text",true],["status","text",true],["source_hash","text",true],["code_set_hash","text",true],["correlation_hash","text",true],["recorded_at","timestamp with time zone",true]],"index_definition":null},
    {"schema":"private","name":"zoe_restore_attestation_events_pkey","kind":"i","rls":false,"forced_rls":false,"acl":null,"columns":[["tenant_id","uuid",false],["source_id","text",false],["revision","bigint",false]],"index_definition":"CREATE UNIQUE INDEX zoe_restore_attestation_events_pkey ON private.zoe_restore_attestation_events USING btree (tenant_id, source_id, revision)"},
    {"schema":"private","name":"zoe_restore_attestations","kind":"r","rls":true,"forced_rls":false,"acl":"{postgres=arwdDxtm/postgres}","columns":[["tenant_id","uuid",true],["source_id","text",true],["revision","bigint",true],["body","jsonb",true],["snapshot","jsonb",true],["payload_hash","text",true],["updated_at","timestamp with time zone",true]],"index_definition":null},
    {"schema":"private","name":"zoe_restore_attestations_pkey","kind":"i","rls":false,"forced_rls":false,"acl":null,"columns":[["tenant_id","uuid",false],["source_id","text",false]],"index_definition":"CREATE UNIQUE INDEX zoe_restore_attestations_pkey ON private.zoe_restore_attestations USING btree (tenant_id, source_id)"},
    {"schema":"private","name":"zoe_restore_attestor_keys","kind":"r","rls":true,"forced_rls":false,"acl":"{postgres=arwdDxtm/postgres}","columns":[["kid","text",true],["secret","bytea",true],["active","boolean",true],["created_at","timestamp with time zone",true]],"index_definition":null},
    {"schema":"private","name":"zoe_restore_attestor_keys_pkey","kind":"i","rls":false,"forced_rls":false,"acl":null,"columns":[["kid","text",false]],"index_definition":"CREATE UNIQUE INDEX zoe_restore_attestor_keys_pkey ON private.zoe_restore_attestor_keys USING btree (kid)"},
    {"schema":"private","name":"zoe_restore_policy_events","kind":"r","rls":true,"forced_rls":false,"acl":"{postgres=arwdDxtm/postgres}","columns":[["id","bigint",true],["tenant_id","uuid",true],["actor_uid","uuid",false],["actor_role","text",true],["previous_policy","jsonb",false],["policy","jsonb",false],["committed_at","timestamp with time zone",true]],"index_definition":null},
    {"schema":"private","name":"zoe_restore_policy_events_id_seq","kind":"S","rls":false,"forced_rls":false,"acl":null,"columns":[["last_value","bigint",true],["log_cnt","bigint",true],["is_called","boolean",true]],"index_definition":null},
    {"schema":"private","name":"zoe_restore_policy_events_pkey","kind":"i","rls":false,"forced_rls":false,"acl":null,"columns":[["id","bigint",false]],"index_definition":"CREATE UNIQUE INDEX zoe_restore_policy_events_pkey ON private.zoe_restore_policy_events USING btree (id)"},
    {"schema":"private","name":"zoe_restore_policy_events_tenant_idx","kind":"i","rls":false,"forced_rls":false,"acl":null,"columns":[["tenant_id","uuid",false],["id","bigint",false]],"index_definition":"CREATE INDEX zoe_restore_policy_events_tenant_idx ON private.zoe_restore_policy_events USING btree (tenant_id, id DESC)"},
    {"schema":"private","name":"zoe_sheet_scans","kind":"r","rls":true,"forced_rls":false,"acl":"{postgres=arwdDxtm/postgres}","columns":[["tenant_id","uuid",true],["op_id","text",true]],"index_definition":null},
    {"schema":"private","name":"zoe_sheet_scans_pkey","kind":"i","rls":false,"forced_rls":false,"acl":null,"columns":[["tenant_id","uuid",false],["op_id","text",false]],"index_definition":"CREATE UNIQUE INDEX zoe_sheet_scans_pkey ON private.zoe_sheet_scans USING btree (tenant_id, op_id)"}
];

const attestationName = row => row.schema === 'private' && ['zoe_admin_events', 'zoe_restore_attest', 'zoe_restore_policy_events', 'zoe_sheet_scans'].some(name => row.name.startsWith(name));
function reviewedAttestationRelations(forceRlsKey = 'forced_rls') {
    return REVIEWED_ATTESTATION_RELATIONS.map(row => {
        const copy = structuredClone(row);
        if (forceRlsKey !== 'forced_rls') { copy[forceRlsKey] = copy.forced_rls; delete copy.forced_rls; }
        return copy;
    });
}
const ENGINE_CACHE = "        ctx := private.zoe_restore_rules_cache_v1(ctx) || jsonb_build_object('now',private.zoe_now_ms());\n";
function projectAttestationEngine(definition) {
    if (definition.split(ENGINE_CACHE).length !== 2) throw new Error('Reviewed attestation engine cache changed');
    return definition.replace(ENGINE_CACHE, '');
}
function projectReviewedAttestation(catalog, forceRlsKey = 'forced_rls', engine = false) {
    if (!isDeepStrictEqual(catalog.relations.filter(attestationName), reviewedAttestationRelations(forceRlsKey)))
        throw new Error('Reviewed attestation table/index shape or ACL changed');
    return { ...catalog, relations: catalog.relations.filter(row => !attestationName(row)),
        ...(engine ? { engine: { ...catalog.engine, core: projectAttestationEngine(catalog.engine.core) } } : {}) };
}
module.exports = { reviewedAttestationRelations, projectAttestationEngine, projectReviewedAttestation };
