// ថ្នាក់ ៖ **Supabase project តែមួយសម្រាប់អតិថិជនទាំងអស់ ➜ កំហុស RLS/grant តែមួយ = ទិន្នន័យអតិថិជនទាំងអស់លេចធ្លាយ។**
//
//   npm ci --prefix supabase            (Postgres 17 · pg · supabase-js · typescript)
//   node tools/audit-tools/supabase-rls-test.js
//
// ⛔ វាស់លើ **Postgres ពិត** (កំណែ major ដូច `supabase/config.toml`) មិនមែន parser ទេ ៖
//   ១. ដំឡើង role · schema `auth` · default privileges ដូច Supabase ពិត (`tools/audit-tools/supabase-shim/*.sql`
//      ចម្លងបេះបិទពី supabase/postgres និង supabase/auth ➜ `postgres` ត្រូវ demote · anon/authenticated ទទួល
//      grant លំនាំដើមលើតារាងថ្មីក្នុង `public` ➜ **RLS/grant របស់យើងជាអ្វីតែមួយដែលរាំង**)
//   ២. អនុវត្ត `supabase/migrations/*.sql` ពិត ជា `postgres` (មិនមែន superuser) ដូច SQL editor
//   ៣. ធ្វើត្រាប់ PostgREST ៖ `set local role <anon|authenticated|service_role>` + `request.jwt.claims`
//   ៤. រត់ **២ របៀប** ៖ (ក) grant លំនាំដើមបើក (Supabase ចាស់ · ករណីអាក្រក់) · (ខ) បិទ («មិន expose តារាងថ្មី»)
//      ➜ grant ច្បាស់លាស់របស់ migration គ្រប់គ្រាន់ ហើយ RLS រាំងទាំង ២ របៀប
//   ៥. **mutation** លើ migration ពិត ➜ អ្នកយាមត្រូវក្រហម (ភស្តុតាងថាវាធ្លាក់បាន) · mutation ដែលធ្វើឲ្យ SQL
//      លែងអនុវត្តបាន មិនរាប់ជា «ចាប់បាន» ទេ
//      ⛔ ល្បឿន (ពិដាន `CHECKER_TIMEOUT` ដដែល ⛔ មិនដំឡើងពិដាន) ៖ migration ដែលនៅមុនឯកសារ mutation មិនប្តូរ ➜ database គំរូ
//      មួយក្នុងមួយទីតាំងកាត់ (`prefixTemplates()` ៖ អនុវត្តម្តង ជាផ្នែកៗតាមលំដាប់) · mutation នីមួយៗចម្លង database គំរូ (`cloneDb`)
//      ហើយអនុវត្តតែឯកសារដែលប្តូរ + ឯកសារបន្ទាប់ ក្នុង query តែមួយ · រត់ស្របគ្នា ≤ `MUTATION_JOBS` (លំនាំដើម ≤ ២ ដូច
//      `supabase-datastore-test` ៖ lane `any`) · សាលក្រមបោះពុម្ពតាមលំដាប់ MUTATIONS ដដែល · database ចម្លងលុបចោលក្រោយ suite
//      · control ៖ database គំរូចុងក្រោយ (migration ទាំងអស់ ឆ្លងគ្រប់ទីតាំងកាត់) ត្រូវបៃតងទាំងមូល ➜ ការកាត់មិនបង្កើតការចាប់ក្លែង។
//      🔴 លេខដែលវាស់ (ពេលមុន/ក្រោយ · ការបែងចែកពេល) ៖ docs/HISTORY.md A731។
//
// ⛔ បញ្ជីអ្នកមានសិទ្ធិ (តារាង · function) **ដេរីវេពី catalog ពិត** ➜ តារាង/function ថ្មីដែលមិនទាន់ចាត់ថ្នាក់ ➜ FAIL
//    (កុំបន្ថែមឈ្មោះក្នុង EXPECT ដោយគ្មានការសម្រេចថា role ណាគួរហៅវា)។
// ⛔ គ្មាន Postgres/pg ➜ SKIP (គ្មាន `SUPABASE_STRICT=1`) · `SUPABASE_STRICT=1` ➜ SKIP ក្លាយជា FAIL។
'use strict';

process.exitCode = 1;

const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = process.env.SUPABASE_APP_DIR ? path.resolve(process.env.SUPABASE_APP_DIR) : path.join(__dirname, '../..');
const REPO = process.env.ZOE_REPO_ROOT ? path.resolve(process.env.ZOE_REPO_ROOT) : path.join(__dirname, '../..');
const STRICT = process.env.SUPABASE_STRICT === '1';
const MIGRATIONS_DIR = path.join(ROOT, 'supabase', 'migrations');
const SHIM_DIR = path.join(__dirname, 'supabase-shim');
const DEPS_DIRS = [process.env.SUPABASE_DEPS_DIR, path.join(ROOT, 'supabase', 'node_modules'), path.join(REPO, 'supabase', 'node_modules')]
    .filter(Boolean);

let pass = 0, fail = 0;
function ok(label, cond, detail) {
    if (cond) { pass++; console.log('  ok    ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (detail !== undefined ? '\n        ' + JSON.stringify(detail) : '')); }
}
function skipOrFail(reason) {
    if (STRICT) {
        ok('SUPABASE_STRICT=1 ៖ ' + reason, false);
        finish();
        return;
    }
    console.log('SKIP — ' + reason + ' (រត់ ៖ npm ci --prefix supabase)');
    process.exitCode = 0;
}
function finish() {
    console.log('\n' + (fail === 0 ? '✅ ជោគជ័យទាំងអស់ ' + pass : '❌ ធ្លាក់ ' + fail + ' (ជោគជ័យ ' + pass + ')'));
    process.exitCode = fail === 0 ? 0 : 1;
}

const EXPECT_PUBLIC_EXEC = {
    my_account: ['authenticated'],
    admin_create_tenant: ['authenticated'],
    admin_create_tenant_v2: ['authenticated'],
    admin_set_restore_policy: ['authenticated'],
    admin_restore_policies: ['authenticated'],
    admin_update_tenant: ['authenticated'],
    admin_extend_tenant: ['authenticated'],
    admin_remove_member: ['authenticated'],
    admin_issue_invite: ['authenticated'],
    admin_revoke_invite: ['authenticated'],
    finish_registration: ['service_role'],
    registration_capability_v1: ['service_role'],
    registration_diagnose_v1: ['service_role'],
    invite_is_usable: ['service_role'],
    spent_invite_member: ['service_role'],
    revoke_user_sessions: ['service_role'],
    admin_issue_reset_code: ['authenticated'],
    claim_reset_code: ['service_role'],
    settle_reset_code: ['service_role'],
    zoe_write: ['authenticated'],
    zoe_write_v2: ['authenticated'],
    zoe_restore_context_v1: ['authenticated'],
    zoe_restore_attest_v1: ['authenticated'],
    zoe_purge_execute_v1: ['authenticated'],
    zoe_purge_status_v1: ['authenticated'],
    zoe_pickup_reset_execute_v1: ['authenticated'],
    zoe_pickup_reset_status_v1: ['authenticated'],
    zoe_scan_commit_v1: ['authenticated'],
    zoe_scan_commit_v2: ['authenticated'],
    zoe_scan_commit_v3: ['authenticated'],
    zoe_pickup_cleanup_v1: ['authenticated'],
    zoe_read: ['authenticated'],
    zoe_find_barcode_holders: ['authenticated'],
    zoe_evidence_candidates: ['authenticated'],
    zoe_evidence_candidates_page: ['authenticated'],
    zoe_pull: ['authenticated'],
    zoe_pull_delta: ['authenticated'],
    zoe_now: ['authenticated'],
    zoe_admin_write: ['service_role'],
    zoe_admin_tenants: ['service_role'],
    zoe_admin_export: ['service_role'],
    zoe_admin_audit_tenants: ['service_role'],
    zoe_admin_audit_export: ['service_role'],
    zoe_admin_audit_restore: ['service_role'],
    note_my_device: ['authenticated'],
    list_my_shop_devices: ['authenticated'],
    set_my_shop_device_label: ['authenticated'],
    zto_palm_blob_get_v1: ['service_role'],
    zto_palm_blob_keys_v1: ['service_role'],
    zto_palm_blob_set_v1: ['service_role'],
    zto_palm_probe_v1: ['service_role'],
    zto_palm_route_v1: ['service_role'],
    admin_set_zto_palm_route: ['authenticated'],
    admin_zto_palm_route: ['authenticated']
};
const EXPECT_PRIVATE_EXEC = {
    zto_palm_store_allowed: [],
    set_zto_palm_store_secret_hash: [],
    zto_palm_store_pin_ok: [],
    zto_palm_store_gate: [],
    zto_palm_route_readiness: [],
    admin_set_zto_palm_route: ['authenticated'],
    admin_zto_palm_route: ['authenticated'],
    enroll_registration_at_commit: [],
    zoe_restore_scope_base_ok_v1: [],
    zoe_admin_restore_policy_write_v1: [],
    zoe_restore_policy_event_v1: [],
    is_platform_admin: ['authenticated'],
    current_tenant_id: ['authenticated'],
    tenant_row_active: [],
    invite_row_usable: [],
    invite_code_normalize: [],
    invite_code_hash: [],
    reset_code_hash: [],
    new_invite_code: [],
    zoe_rules: [],
    zoe_restore_policy_ok_v1: [],
    zoe_restore_entries_v1: [],
    zoe_restore_code_maps_v1: [],
    zoe_restore_generation_v1: [],
    zoe_restore_terminal_business_v1: [],
    zoe_restore_signature_v1: [],
    zoe_restore_reply_v1: [],
    zoe_restore_rules_cache_v1: [],
    zoe_restore_first_commit_v1: [],
    zoe_now_ms: ['authenticated'],
    zoe_key_ok: [],
    zoe_canon: [],
    zoe_set_path: [],
    zoe_utf16_length: [],
    zoe_is_snap: [],
    zoe_snap_val: [],
    zoe_eval: [],
    zoe_eval_fast: [],
    zoe_flatten_expr_v1: [],
    zoe_rules_orig_hash_v1: [],
    zoe_rules_flat_v1: [],
    zoe_rules_flat_ok_v1: [],
    zoe_snap_exists: [],
    zoe_validate_tree: [],
    zoe_check_location: [],
    zoe_path_of: [],
    zoe_housekeeping: [],
    zoe_broadcast_seq: [],
    zoe_docs_restamp: [],
    zoe_docs_tombstone: [],
    zoe_daily_capture: [],
    zoe_daily_diff: [],
    zoe_audit_fields_v1: [],
    zoe_audit_entries_v1: [],
    zoe_audit_members_v1: [],
    zoe_audit_codes_v1: [],
    zoe_audit_summary_v1: [],
    zoe_audit_status_v1: [],
    zoe_business_audit_capture_v1: [],
    zoe_audit_export_row_v1: [],
    zoe_audit_archive_summary_v1: [],
    zoe_apply: [],
    zoe_apply_engine_v1: [],
    zoe_purge_registry_key_v1: [],
    zoe_purge_integer_v1: [],
    zoe_purge_text_v1: [],
    zoe_purge_compact_v1: [],
    zoe_purge_packet_v1: [],
    zoe_purge_binding_v1: [],
    zoe_purge_source_v1: [],
    zoe_purge_expand_v1: [],
    zoe_pickup_reset_text_v1: [],
    zoe_pickup_reset_receipt_v1: [],
    zoe_pickup_reset_intent_v1: [],
    zoe_scan_number_v1: [],
    zoe_scan_stored_money_v1: [],
    zoe_scan_bucket_valid_v1: [],
    zoe_scan_inc_safe_v1: [],
    zoe_scan_price_settled_v1: [],
    zoe_scan_barcodes_v1: [],
    zoe_scan_inspect_v1: [],
    zoe_scan_commit_item_v1: [],
    zoe_barcode_source_guard_v1: [],
    zoe_scan_sign_v1: [],
    zoe_scan_commit_signed_v1: [],
    zoe_pickup_cleanup_item_v1: [],
    zoe_root_value: [],
    zoe_merge: [],
    zoe_json_object: [],
    zoe_json_array: [],
    zoe_doc_bytes: [],
    zoe_doc_barcode_codes: ['authenticated'],
    zoe_op_bytes: [],
    my_account: ['authenticated'],
    admin_create_tenant: ['authenticated'],
    admin_update_tenant: ['authenticated'],
    admin_extend_tenant: ['authenticated'],
    admin_remove_member: ['authenticated'],
    admin_issue_invite: ['authenticated'],
    admin_revoke_invite: ['authenticated'],
    admin_issue_reset_code: ['authenticated'],
    admin_create_tenant_v2: ['authenticated'],
    admin_set_restore_policy: ['authenticated'],
    admin_restore_policies: ['authenticated'],
    zoe_write: ['authenticated'],
    zoe_write_v2: ['authenticated'],
    zoe_restore_context_v1: ['authenticated'],
    zoe_restore_attest_v1: ['authenticated'],
    zoe_purge_execute_v1: ['authenticated'],
    zoe_purge_status_v1: ['authenticated'],
    zoe_pickup_reset_execute_v1: ['authenticated'],
    zoe_pickup_reset_status_v1: ['authenticated'],
    zoe_scan_commit_v1: ['authenticated'],
    zoe_batch_commit_v1: ['authenticated'],
    note_my_device: ['authenticated'],
    list_my_shop_devices: ['authenticated'],
    set_my_shop_device_label: ['authenticated']
};
const SPLINTER_EXCLUDED_SCHEMAS = ['_timescaledb_cache', '_timescaledb_catalog', '_timescaledb_config', '_timescaledb_internal', 'auth', 'cron', 'extensions',
    'graphql', 'graphql_public', 'information_schema', 'net', 'pgmq', 'pgroonga', 'pgsodium', 'pgsodium_masks', 'pgtle', 'pgbouncer', 'pg_catalog', 'realtime',
    'repack', 'storage', 'supabase_functions', 'supabase_migrations', 'tiger', 'topology', 'vault'];
const EXPECT_AUTH_SELECT = ['member_devices', 'member_reset_codes', 'platform_admins', 'tenant_invites', 'tenant_members', 'tenants', 'zoe_business_audit', 'zoe_docs', 'zoe_tenant_state'];
const API_ROLES = ['anon', 'authenticated', 'service_role'];
const TABLE_PRIVS = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];
const INVITE_RE = /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){4}$/;

console.log('=== supabase-rls ៖ Postgres ពិត · RLS · grant · RPC · ការឆ្លង tenant · mutation ===');

const migrationFiles = fs.existsSync(MIGRATIONS_DIR)
    ? fs.readdirSync(MIGRATIONS_DIR).filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f)).sort()
    : [];
ok('រកឃើញ migration >= 1 ក្នុង supabase/migrations (ឃើញ ' + migrationFiles.length + ')', migrationFiles.length >= 1);
const migrationTexts = migrationFiles.map((f) => fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8'));
const migrationSql = migrationTexts.join('\n;\n');
const MUTATION_JOBS = Math.max(1, Math.min(8, parseInt(process.env.SUPABASE_RLS_JOBS || '', 10)
    || Math.min(2, (typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length) || 1)));
function liveMutation(from, to) {
    let at = -1;
    for (let i = migrationTexts.length - 1; i >= 0; i--) if (migrationTexts[i].includes(from)) { at = i; break; }
    if (at < 0) return { hits: 0, file: '', at, suffix: () => '' };
    const hits = migrationTexts[at].split(from).length - 1;
    return { hits, file: migrationFiles[at], at, suffix: () => [migrationTexts[at].replace(from, () => to)].concat(migrationTexts.slice(at + 1)).join('\n;\n') };
}

const configPath = path.join(ROOT, 'supabase', 'config.toml');
const configText = fs.existsSync(configPath) ? fs.readFileSync(configPath, 'utf8') : '';
const dbSection = (configText.split(/^\[/m).find((s) => /^db\]/.test(s)) || '');
const wantMajor = parseInt((dbSection.match(/^major_version\s*=\s*(\d+)\s*$/m) || [])[1] || '0', 10);
ok('supabase/config.toml ៖ [db] major_version ជាលេខ (' + wantMajor + ')', wantMajor >= 15, { wantMajor });

console.log('\n── ១. ស្តាទិច ៖ អត្តសញ្ញាណមិនមកពី metadata ដែលអ្នកប្រើកែបាន · ស្នាមភ្ជាប់នឹង ZTO ──');
ok('migration មិនអាន user_metadata/raw_user_meta_data (អ្នកប្រើកែវាបានដោយ auth.updateUser)',
    migrationSql.length > 0 && !/user_meta_data|user_metadata/i.test(migrationSql));
// ករណីលើកលែងតែមួយ ៖ `session_id` (GoTrue ចេញ · អ្នកប្រើកែមិនបាន) អានតែដើម្បីបដិសេធ session ដែល Server ដក ➜ មិនដែលផ្តល់សិទ្ធិ
// (ហាងនៅតែមកពី auth.uid() + tenant_members · ផ្ទៀងតាមឥរិយាបថក្នុងផ្នែក session)
const registrationMigration = '20261106143034_zoe_atomic_registration.sql';
const registrationRead = "select u.raw_app_meta_data -> 'zoe_registration', u.email\n      into intent, email from auth.users u where u.id = new.id;";
const migrationSources = migrationFiles.map(name => ({ name, sql: fs.readFileSync(path.join(MIGRATIONS_DIR, name), 'utf8') }));
function trustedRegistrationMetadataOnly(sources) {
    const target = sources.filter(f => f.name === registrationMigration);
    if (target.length !== 1) return false;
    const declaration = target[0].sql.match(/create function private\.enroll_registration_at_commit\(\) returns trigger\s+language plpgsql security definer set search_path = ''\s+as \$\$([\s\S]*?)\$\$;/g) || [];
    if (declaration.length !== 1 || declaration[0].split(registrationRead).length !== 2) return false;
    return sources.every(f => !/raw_app_meta_data|app_metadata|user_meta_data|user_metadata/i.test(
        f.name === registrationMigration ? f.sql.replace(registrationRead, '') : f.sql));
}
ok('metadata ៖ អានតែ intent ដែល Server កំណត់ ក្នុង trigger របស់ user ថ្មី', trustedRegistrationMetadataOnly(migrationSources));
for (const [label, mutate] of [
    ['key', sql => sql.replace("-> 'zoe_registration'", "-> 'role'")],
    ['user binding', sql => sql.replace('where u.id = new.id;', 'where u.id = old.id;')],
    ['extra read', sql => sql + '\nselect raw_app_meta_data from auth.users;'],
    ['user editable', sql => sql.replace('raw_app_meta_data', 'raw_user_meta_data')],
    ['outside trigger', sql => sql.replace(registrationRead, '') + '\n' + registrationRead]
]) {
    ok('probe metadata ៖ ' + label + ' ត្រូវបដិសេធ', !trustedRegistrationMetadataOnly(migrationSources.map(f => f.name === registrationMigration ? { ...f, sql: mutate(f.sql) } : f)));
}
ok('probe metadata ៖ migration ផ្សេងអាន metadata ត្រូវបដិសេធ', !trustedRegistrationMetadataOnly([...migrationSources, { name: 'other.sql', sql: 'select app_metadata from example;' }]));
const jwtReads = migrationSql.match(/auth\.jwt\s*\(\s*\)[^\n]*/gi) || [];
function sessionJwtReadsOnly(sql) {
    const reads = [...sql.matchAll(/\bauth\.jwt\s*\(\s*\)/gi)];
    return reads.length > 0 && reads.every((read) => {
        const tail = sql.slice(read.index + read[0].length);
        return /^\s*->>\s*'session_id'(?=\s|[,;)])/.test(tail);
    });
}
const restoreExpiryRead = "    if auth.jwt()->>'exp' ~ '^[0-9]+$' then expires_ms:=least(coalesce(expires_ms,(auth.jwt()->>'exp')::bigint*1000),(auth.jwt()->>'exp')::bigint*1000);end if;";
const restoreClaimRead = "    when 'auth_claim' then\n        if p_expr->>'n' not in ('session_id','auth_time') then return 'null'::jsonb;end if;\n        return coalesce(auth.jwt()->(p_expr->>'n'),'null'::jsonb);\n";
function trustedRestoreJwtReadsOnly(sources) {
    const name = '20261114145911_zoe_restore_attestation.sql';
    const target = sources.filter(source => source.name === name);
    if (target.length !== 1) return false;
    const definition = (sql, functionName) => {
        const header = new RegExp('create (?:or replace )?function private\\.' + functionName + '\\(').exec(sql);
        if (!header) return '';
        const body = sql.indexOf('as $$', header.index), end = sql.indexOf('$$;', body + 5);
        return body < 0 || end < 0 ? '' : sql.slice(header.index, end + 3);
    };
    const sql = target[0].sql;
    if (sql.split(restoreExpiryRead).length !== 2 || sql.split(restoreClaimRead).length !== 2
        || !definition(sql, 'zoe_restore_context_v1').includes(restoreExpiryRead)
        || !definition(sql, 'zoe_eval').includes(restoreClaimRead)) return false;
    const projected = sources.map(source => source.name === name
        ? source.sql.replace(restoreExpiryRead, '').replace(restoreClaimRead, '') : source.sql).join('\n');
    return sessionJwtReadsOnly(projected);
}
ok('JWT ៖ tenant/branch ពីតារាង · session_id ពិនិត្យម្ចាស់ · exp សម្រាប់កាត់ deadline · auth_time តែ Rules witness ដែលបានកំណត់',
    migrationSql.length > 0 && trustedRegistrationMetadataOnly(migrationSources) && trustedRestoreJwtReadsOnly(migrationSources), jwtReads);
for (const [label, mutate] of [
    ['expiry claim', sql => sql.replace(restoreExpiryRead, restoreExpiryRead.replaceAll("'exp'", "'role'"))],
    ['claim whitelist', sql => sql.replace("('session_id','auth_time')", "('session_id','role')")],
    ['expiry outside context', sql => sql.replace(restoreExpiryRead, '') + '\n' + restoreExpiryRead],
    ['dynamic claim outside evaluator', sql => sql.replace(restoreClaimRead, '') + '\n' + restoreClaimRead]
]) ok('probe restore JWT ៖ ' + label + ' ត្រូវបដិសេធ', !trustedRestoreJwtReadsOnly(migrationSources.map(source => source.name === '20261114145911_zoe_restore_attestation.sql' ? { ...source, sql: mutate(source.sql) } : source)));
for (const read of ["auth.jwt() ->> 'session_id', '');", "auth.jwt() ->> 'session_id';"]) {
    ok('probe JWT ៖ ទម្រង់ session_id ដែលមានស្រាប់អានបាន (' + read + ')', sessionJwtReadsOnly(read));
    for (const claim of ['role', 'user_metadata', 'app_metadata', 'SESSION_ID']) {
        ok('probe JWT ៖ ទម្រង់ដដែលប្ដូរទៅ ' + claim + ' ត្រូវបដិសេធ', !sessionJwtReadsOnly(read.replace('session_id', claim)));
    }
}
ok('probe JWT ៖ session_id ត្រឹមត្រូវមិនលាក់ការអាន JWT ទាំងមូល ឬ claim ផ្សេង',
    !sessionJwtReadsOnly(migrationSql + '\nselect auth.jwt();')
    && !sessionJwtReadsOnly(migrationSql + "\nselect auth.jwt() ->> 'role';")
    && !sessionJwtReadsOnly(migrationSql + "\nselect auth.jwt() ->> 'session_id', auth.jwt() ->> 'role';")
    && !sessionJwtReadsOnly(migrationSql + "\nselect auth.jwt() ->> 'session_id', auth.jwt();"));
const ztoFile = path.join(ROOT, 'ZoeW', 'netlify', 'functions', '_shared', 'zto-order-detail-core.cjs');
const ztoSite = fs.existsSync(ztoFile)
    ? (fs.readFileSync(ztoFile, 'utf8').match(/^const LIST_SITE_CODE_RE = \/(.+)\/;$/m) || [])[1] : null;
const sqlSite = (migrationSql.match(/branch_code text not null unique check \(branch_code ~ '([^']+)'\)/) || [])[1] || null;
ok('branch_code ៖ check ក្នុង SQL ស្មើ LIST_SITE_CODE_RE របស់ Function ZTO (' + sqlSite + ')',
    !!ztoSite && !!sqlSite && ztoSite === sqlSite, { ztoSite, sqlSite });
for (const f of ['00-initial-schema.sql', '01-auth-schema.sql', '02-auth-functions.sql', '03-demote-postgres.sql', '04-auth-sessions.sql', '05-realtime.sql']) {
    ok('shim Supabase ៖ ' + f, fs.existsSync(path.join(SHIM_DIR, f)));
}

const { createPgHarness } = require('./supabase-pg.js');
const H = createPgHarness({ depsDirs: DEPS_DIRS, shimDir: SHIM_DIR, wantMajor, unixSockets: process.env.SUPABASE_PG_TCP_ONLY !== '1' });
const { connect, freshDb, cloneDb, dropDb, as, makeAuthUser, denied, raised } = H;

if (fail > 0) {
    finish();
} else if (H.unavailableReason()) {
    skipOrFail(H.unavailableReason());
} else {
    main().catch((e) => {
        ok('ការវាស់មិនគាំង', false, String(e && e.stack || e));
        finish();
    }).finally(() => H.stop());
}

const STOP = Symbol('stop');
const DEFAULT_GRANTS_SQL = 'alter default privileges for role postgres in schema public grant all on sequences to anon,authenticated,service_role;'
    + 'alter default privileges for role postgres in schema public grant execute on functions to public,anon,authenticated,service_role';

async function prefixTemplates(cutsWanted) {
    const cuts = [...new Set(cutsWanted.concat([migrationTexts.length]))].sort((a, b) => a - b);
    const templates = new Map();
    let db = await freshDb('default-grants');
    await db.c.query(DEFAULT_GRANTS_SQL);
    let done = 0;
    for (const cut of cuts) {
        if (cut > done) await db.c.query(migrationTexts.slice(done, cut).join('\n;\n'));
        done = cut;
        await db.c.end();
        templates.set(cut, db.name);
        if (cut < migrationTexts.length) db = await cloneDb(db.name);
    }
    return templates;
}

async function suite(mode, sql, stopOnFail, template) {
    const results = [];
    const rec = (label, cond, detail) => {
        results.push({ label, pass: !!cond, detail });
        if (!cond && stopOnFail) throw STOP;
    };
    const { c, name } = template ? await cloneDb(template) : await freshDb(mode);
    if (!template && mode === 'default-grants') await c.query(DEFAULT_GRANTS_SQL);
    const extra = [];
    let applied = false;
    try {
        try {
            await c.query(sql);
            applied = true;
        } catch (e) {
            rec('migration អនុវត្តបានជា postgres (មិនមែន superuser)', false, e.message);
            return { results, applied };
        }
        rec('migration អនុវត្តបានជា postgres (មិនមែន superuser)', true);
        await body(c, rec, extra, mode);
    } catch (e) {
        if (e !== STOP) results.push({ label: 'suite មិនគាំង', pass: false, detail: String(e && e.stack || e).slice(0, 800) });
    } finally {
        for (const x of extra) try { await x.end(); } catch (e) {}
        try { await c.end(); } catch (e) {}
        if (template) try { await dropDb(name); } catch (e) {}
    }
    return { results, applied };
}

let inviteTs = null;

async function body(c, rec, extra, mode) {
    const one = async (q, p) => (await c.query(q, p)).rows;

    // Protocol admission is private, so the public-table scan below cannot protect it.
    const protocolTable = await one(`select c.relrowsecurity, pg_get_userbyid(c.relowner) as owner,
        (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies
        from pg_class c where c.oid = 'private.registration_protocol'::regclass and c.relkind = 'r'`);
    rec('protocol ACL ៖ private table មាន RLS, owner postgres និងគ្មាន policy API',
        protocolTable.length === 1 && protocolTable[0].relrowsecurity && protocolTable[0].owner === 'postgres' && protocolTable[0].policies === 0, protocolTable);
    const protocolGrants = await one(`select r.rolname, p.priv,
        has_table_privilege(r.rolname, 'private.registration_protocol', p.priv) as table_grant,
        case when p.priv in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES')
            then has_any_column_privilege(r.rolname, 'private.registration_protocol', p.priv) else false end as column_grant
        from pg_roles r cross join unnest($2::text[]) p(priv) where r.rolname = any($1)`,
        [API_ROLES, TABLE_PRIVS.concat(['MAINTAIN'])]);
    rec('protocol ACL ៖ API roles គ្មានសិទ្ធិតារាងឬជួរឈរ ទោះ grant តាម PUBLIC',
        protocolGrants.length === API_ROLES.length * (TABLE_PRIVS.length + 1) && protocolGrants.every(r => !r.table_grant && !r.column_grant),
        protocolGrants.filter(r => r.table_grant || r.column_grant));
    const protocolRows = await one('select singleton, protocol, accepting from private.registration_protocol');
    rec('protocol ACL ៖ migration ចាប់ផ្ដើមដោយ singleton protocol 1 បិទ admission',
        protocolRows.length === 1 && protocolRows[0].singleton === true && protocolRows[0].protocol === 1 && protocolRows[0].accepting === false, protocolRows);
    const protocolDefault = await one(`select pg_get_expr(d.adbin, d.adrelid) as value from pg_attribute a
        join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
        where a.attrelid = 'private.registration_protocol'::regclass and a.attname = 'accepting' and a.attnotnull`);
    rec('protocol ACL ៖ accepting DEFAULT false NOT NULL', protocolDefault.length === 1 && protocolDefault[0].value === 'false', protocolDefault);
    for (const role of API_ROLES) {
        for (const [operation, query] of [
            ['SELECT', 'select accepting from private.registration_protocol'],
            ['UPDATE', 'update private.registration_protocol set accepting=true where singleton'],
            ['INSERT', 'insert into private.registration_protocol(singleton,protocol,accepting) values(true,1,true)'],
            ['DELETE', 'delete from private.registration_protocol where singleton'],
            ['TRUNCATE', 'truncate private.registration_protocol']
        ]) {
            const attempt = await as(c, { role }, query);
            rec('protocol ACL ៖ ' + role + ' ' + operation + ' ត្រូវបដិសេធ 42501', denied(attempt), attempt);
        }
    }
    const pausedCapability = await as(c, { role: 'service_role' }, 'select public.registration_capability_v1() as capability');
    rec('protocol ACL ៖ service RPC ឃើញ protocol ប៉ុន្តែ admission បិទ',
        !pausedCapability.error && pausedCapability.rows[0].capability.protocol === 'zoe-registration-v1' && pausedCapability.rows[0].capability.ready === false, pausedCapability);
    for (const role of ['anon', 'authenticated']) {
        const attempt = await as(c, { role }, 'select public.registration_capability_v1()');
        rec('protocol ACL ៖ ' + role + ' មិនអាចហៅ capability', denied(attempt), attempt);
    }

    const tables = await one(`select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('r', 'p') order by 1`);
    rec('តារាងក្នុង public >= ៤ (ឃើញ ' + tables.length + ')', tables.length >= 4);
    rec('រាល់តារាងក្នុង public បើក RLS', tables.length > 0 && tables.every((t) => t.relrowsecurity),
        tables.filter((t) => !t.relrowsecurity).map((t) => t.relname));
    const privRows = await one(`select c.relname, r.rolname, p.priv,
            has_table_privilege(r.rolname, c.oid, p.priv) as t,
            (case when p.priv in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES') then has_any_column_privilege(r.rolname, c.oid, p.priv) else false end) as col
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        cross join (select rolname from pg_roles where rolname = any($1)) r
        cross join unnest($2::text[]) as p(priv)
        where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm')`, [API_ROLES, TABLE_PRIVS]);
    const held = privRows.filter((x) => x.t || x.col).map((x) => x.rolname + ':' + x.priv + ':' + x.relname);
    const heldAnon = held.filter((x) => x.startsWith('anon:'));
    const heldService = held.filter((x) => x.startsWith('service_role:'));
    const heldAuthWrite = held.filter((x) => x.startsWith('authenticated:') && !x.startsWith('authenticated:SELECT:'));
    const heldAuthRead = held.filter((x) => x.startsWith('authenticated:SELECT:')).map((x) => x.split(':')[2]).sort();
    rec('anon គ្មានសិទ្ធិលើតារាងណាមួយ (ទាំងកម្រិតជួរឈរ)', privRows.length > 0 && heldAnon.length === 0, heldAnon);
    rec('service_role គ្មានសិទ្ធិលើតារាងដោយផ្ទាល់ (ប្រើតែ RPC)', privRows.length > 0 && heldService.length === 0, heldService);
    rec('authenticated គ្មានសិទ្ធិសរសេរតារាងដោយផ្ទាល់ (សរសេរតែតាម RPC)', privRows.length > 0 && heldAuthWrite.length === 0, heldAuthWrite);
    rec('authenticated អានបានតែតារាងដែលមាន policy ៖ ' + EXPECT_AUTH_SELECT.join(', '),
        JSON.stringify(heldAuthRead) === JSON.stringify(EXPECT_AUTH_SELECT), heldAuthRead);
    const pols = await one(`select c.relname, p.polname, p.polroles::regrole[]::text[] as roles, p.polcmd
        from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public'`);
    const badPols = pols.filter((p) => p.polcmd !== 'r' || p.roles.length !== 1 || p.roles[0] !== 'authenticated');
    rec('policy ទាំង ' + pols.length + ' ជា SELECT សម្រាប់ authenticated តែប៉ុណ្ណោះ (គ្មាន PUBLIC · គ្មាន policy សរសេរ)',
        pols.length >= 4 && badPols.length === 0, badPols);
    const views = await one(`select c.relname, coalesce(c.reloptions, '{}') as opts from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'v'`);
    const badViews = views.filter((v) => !v.opts.some((o) => /^security_invoker=(true|on|1)$/.test(o)));
    rec('រាល់ view ក្នុង public មាន security_invoker (view រំលង RLS តាមលំនាំដើម) ៖ ' + views.length, badViews.length === 0, badViews);

    const unindexedFks = async () => {
        const fks = await one(`select n.nspname || '.' || cl.relname || '.' || c.conname as name, c.conrelid::int as relid, c.conkey::int[] as cols
            from pg_constraint c join pg_class cl on cl.oid = c.conrelid join pg_namespace n on n.oid = cl.relnamespace
            where c.contype = 'f' and n.nspname in ('public', 'private')`);
        const idx = await one(`select i.indrelid::int as relid, string_to_array(i.indkey::text, ' ')::int[] as cols from pg_index i`);
        const covered = (fk) => idx.some((x) => x.relid === fk.relid && fk.cols.every((col) => x.cols.slice(0, fk.cols.length).indexOf(col) !== -1));
        return { count: fks.length, missing: fks.filter((fk) => !covered(fk)).map((fk) => fk.name) };
    };
    const fkScan = await unindexedFks();
    rec('FK ទាំង ' + fkScan.count + ' ក្នុង public/private មាន index ដែលជួរឈរនាំមុខស្មើ FK (Advisor «unindexed foreign keys») · ជាន់អប្បបរមា ៨',
        fkScan.count >= 8 && fkScan.missing.length === 0, fkScan.missing);
    await c.query('create table public.zz_fk_probe (id integer primary key, tenant uuid references public.tenants (id))');
    const fkProbe = await unindexedFks();
    await c.query('drop table public.zz_fk_probe');
    rec('probe ៖ FK ថ្មីគ្មាន index ➜ ការស្កេនចាប់បាន (ទិសផ្ទុយ)', fkProbe.missing.some((n) => /zz_fk_probe/.test(n)), fkProbe.missing);

    const fns = await one(`select n.nspname, p.proname, p.prosecdef, coalesce(p.proconfig, '{}') as cfg,
            array(select r.rolname from pg_roles r where r.rolname = any($1) and has_function_privilege(r.rolname, p.oid, 'EXECUTE') order by 1)::text[] as exec
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private') order by 1, 2`, [API_ROLES]);
    rec('function ក្នុង public/private >= ១០ (ឃើញ ' + fns.length + ')', fns.length >= 10);
    const unclassified = fns.filter((f) => !((f.nspname === 'public' ? EXPECT_PUBLIC_EXEC : EXPECT_PRIVATE_EXEC)[f.proname]));
    rec('រាល់ function ត្រូវចាត់ថ្នាក់ក្នុង EXPECT (function ថ្មី ➜ សម្រេចសិទ្ធិជាមុន)', unclassified.length === 0,
        unclassified.map((f) => f.nspname + '.' + f.proname));
    const wrongExec = fns.filter((f) => {
        const want = (f.nspname === 'public' ? EXPECT_PUBLIC_EXEC : EXPECT_PRIVATE_EXEC)[f.proname];
        return want && JSON.stringify(f.exec) !== JSON.stringify(want.slice().sort());
    }).map((f) => f.nspname + '.' + f.proname + ' ➜ ' + f.exec.join(','));
    rec('EXECUTE ស្មើការចាត់ថ្នាក់គ្រប់ function (anon ហៅអ្វីមិនបាន)', wrongExec.length === 0, wrongExec);
    const lostPath = fns.filter((f) => f.prosecdef && !f.cfg.some((x) => /^search_path=("")?$/.test(x)));
    rec('រាល់ SECURITY DEFINER មាន search_path = \'\' (ការពារការចាប់យក schema)', lostPath.length === 0,
        lostPath.map((f) => f.nspname + '.' + f.proname));
    const exposedSchemas = (await one(`select array(select trim(unnest(string_to_array(coalesce(current_setting('pgrst.db_schemas', 't'), 'public'), ','))))::text[] as s`))[0].s;
    rec('schema ដែល API បើក (pgrst.db_schemas ដូច Supabase linter) រួម public · មិនរួម private', exposedSchemas.includes('public') && !exposedSchemas.includes('private'),
        exposedSchemas);
    const definerExposed = await one(`select n.nspname, p.proname, pg_catalog.pg_get_function_identity_arguments(p.oid) as args, r.rolname
        from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        cross join (select rolname from pg_roles where rolname in ('anon', 'authenticated')) r
        where p.prosecdef and pg_catalog.has_function_privilege(r.rolname, p.oid, 'EXECUTE')
            and n.nspname = any(array(select trim(unnest(string_to_array(coalesce(current_setting('pgrst.db_schemas', 't'), 'public'), ',')))))
            and n.nspname not in (${SPLINTER_EXCLUDED_SCHEMAS.map((x) => "'" + x + "'").join(', ')})
        order by 1, 2, 4`);
    rec('Supabase linter 0028/0029 ៖ គ្មាន SECURITY DEFINER ក្នុង schema ដែល API បើក ដែល anon/authenticated ហៅបាន (definer ➜ private · public ➜ invoker)',
        definerExposed.length === 0, definerExposed.map((f) => f.rolname + ' ➜ ' + f.nspname + '.' + f.proname + '(' + f.args + ')'));
    const schemaUse = await one(`select r.rolname, has_schema_privilege(r.rolname, 'private', 'USAGE') as u
        from pg_roles r where r.rolname = any($1) order by 1`, [API_ROLES]);
    rec('schema private ៖ USAGE តែ authenticated',
        JSON.stringify(schemaUse.filter((x) => x.u).map((x) => x.rolname)) === '["authenticated"]', schemaUse);

    const adminId = await makeAuthUser(c, 'boss@u.zoe.test');
    await c.query('insert into public.platform_admins (user_id) values ($1)', [adminId]);
    const plainId = await makeAuthUser(c, 'plain@u.zoe.test');
    const adminSession = (await one('insert into auth.sessions (id, user_id, created_at) values (gen_random_uuid(), $1, now()) returning id', [adminId]))[0].id;
    const ADMIN = { role: 'authenticated', sub: adminId, extra: { session_id: adminSession } };
    const PLAIN = await H.sessionClaims(c, { role: 'authenticated', sub: plainId });
    const ANON = { role: 'anon' };
    const SERVICE = { role: 'service_role' };
    const future = new Date(Date.now() + 30 * 86400000).toISOString();

    const adminSessionDenied = async (extra) => {
        const result = await as(c, { role: 'authenticated', sub: adminId, extra }, 'select * from public.admin_create_tenant($1, $2, $3)', ['បដិសេធ', 'session-denied', future]);
        return raised(result, 'session-revoked') && result.error.code === 'PT401';
    };
    rec('Platform Admin គ្មាន session_id (legacy) ➜ PT401 មិនបង្កើតហាង', await adminSessionDenied({}));
    rec('Platform Admin session_id ខុសទម្រង់ ➜ PT401 មិនបង្កើតហាង', await adminSessionDenied({ session_id: 'not-a-session' }));
    const borrowedSession = (await one('insert into auth.sessions (id, user_id, created_at) values (gen_random_uuid(), $1, now()) returning id', [plainId]))[0].id;
    rec('Platform Admin ខ្ចី session របស់ UID ផ្សេង ➜ PT401', await adminSessionDenied({ session_id: borrowedSession }));
    const revokedSession = (await one('insert into auth.sessions (id, user_id, created_at) values (gen_random_uuid(), $1, now()) returning id', [adminId]))[0].id;
    await one('delete from auth.sessions where id = $1', [revokedSession]);
    rec('Platform Admin session ដែលដក ➜ PT401 មិនបង្កើតហាង', await adminSessionDenied({ session_id: revokedSession }));
    rec('ការបដិសេធ session ទាំងអស់មិនសរសេរ tenant', (await one('select count(*)::int as n from public.tenants'))[0].n === 0);

    rec('anon ៖ admin_create_tenant ➜ permission denied',
        denied(await as(c, ANON, 'select * from public.admin_create_tenant($1, $2, $3)', ['X', 'x1', future])));
    rec('authenticated មិនមែន admin ៖ admin_create_tenant ➜ forbidden',
        raised(await as(c, PLAIN, 'select * from public.admin_create_tenant($1, $2, $3)', ['X', 'x1', future]), 'forbidden'));
    const tA = await as(c, ADMIN, 'select * from public.admin_create_tenant($1, $2, $3)', ['ហាង A', '881859', future]);
    const tB = await as(c, ADMIN, 'select * from public.admin_create_tenant($1, $2, $3)', ['ហាង B', '770001', future]);
    rec('admin បង្កើត tenant ២', !!(tA.rows && tB.rows), [tA.error, tB.error]);
    const A = tA.rows[0].id, B = tB.rows[0].id;
    rec('branch_code ស្ទួន ➜ branch-taken',
        raised(await as(c, ADMIN, 'select * from public.admin_create_tenant($1, $2, $3)', ['ស្ទួន', '881859', future]), 'branch-taken'));
    rec('ថ្ងៃផុតកំណត់អតីតកាល ➜ expires-invalid',
        raised(await as(c, ADMIN, 'select * from public.admin_create_tenant($1, $2, $3)', ['ចាស់', 'old1', '2020-01-01T00:00:00Z']), 'expires-invalid'));
    rec('branch_code មានតួអក្សរហាម ➜ tenant-invalid',
        raised(await as(c, ADMIN, 'select * from public.admin_create_tenant($1, $2, $3)', ['ខុស', 'bad code!', future]), 'tenant-invalid'));

    const issue = async (who, tenant, role, uses, hours) =>
        as(c, who, 'select * from public.admin_issue_invite($1, $2, $3, $4)', [tenant, role, uses, hours]);
    rec('authenticated មិនមែន admin ៖ admin_issue_invite ➜ forbidden', raised(await issue(PLAIN, A, 'member', 1, 24), 'forbidden'));
    rec('anon ៖ admin_issue_invite ➜ permission denied', denied(await issue(ANON, A, 'member', 1, 24)));
    rec('max_uses លើស ៥០ ➜ invite-invalid', raised(await issue(ADMIN, A, 'member', 51, 24), 'invite-invalid'));
    const inv1 = await issue(ADMIN, A, 'owner', 1, 72);
    rec('admin ចេញកូដអញ្ជើញ ៖ ទម្រង់ XXXX-XXXX-XXXX-XXXX-XXXX', !!inv1.rows && INVITE_RE.test(inv1.rows[0].code), inv1);
    const code1 = inv1.rows[0].code;
    const stored = await one('select code_hash from public.tenant_invites');
    rec('កូដអញ្ជើញមិនរក្សាជាអក្សរធម្មតា (តែ hash ៦៤ ខ្ទង់)', stored.length === 1 && /^[0-9a-f]{64}$/.test(stored[0].code_hash)
        && !JSON.stringify(stored).includes(code1.replace(/-/g, '')));

    const batch = await as(c, ADMIN, `select i.code from generate_series(1, 300) g
        cross join lateral public.admin_issue_invite($1, 'member', 1, 1 + 0 * g) i`, [B]);
    const codes = (batch.rows || []).map((r) => r.code.replace(/-/g, ''));
    rec('ចេញកូដ ៣០០ ៖ មិនស្ទួនទាំងអស់', codes.length === 300 && new Set(codes).size === 300, codes.length);
    let minDistinct = 99;
    for (let i = 0; i < 20; i++) minDistinct = Math.min(minDistinct, new Set(codes.map((x) => x[i])).size);
    const counts = {};
    for (const x of codes) for (const ch of x) counts[ch] = (counts[ch] || 0) + 1;
    const freq = Object.values(counts);
    rec('កូដ ៣០០ ៖ រាល់ទីតាំងប្រើតួអក្សរ >= ២៦/៣២ (គ្មាន bit ថេរ · ឃើញ ' + minDistinct + ')', minDistinct >= 26, minDistinct);
    rec('កូដ ៣០០ ៖ ប្រេកង់តួអក្សរស្មើៗ (៩០–២៩០ ក្នុងមួយតួ)', freq.length === 32 && Math.min(...freq) >= 90 && Math.max(...freq) <= 290,
        { distinct: freq.length, min: Math.min(...freq), max: Math.max(...freq) });

    const norm = inviteTs.normalizeInviteCode(code1);
    const tsHash = norm ? await inviteTs.inviteCodeHash(norm) : null;
    rec('ស្នាមភ្ជាប់ TS ↔ SQL ៖ inviteCodeHash(normalizeInviteCode(កូដ)) ស្មើ hash ដែល DB រក្សា',
        !!tsHash && stored[0].code_hash === tsHash, { tsHash, db: stored[0].code_hash });
    const variants = [code1.toLowerCase(), code1.replace(/-/g, ' '), code1.replace(/0/g, 'O').replace(/1/g, 'l'), ' ' + code1.replace(/-/g, '') + ' '];
    let variantOk = true;
    for (const v of variants) {
        const n = inviteTs.normalizeInviteCode(v);
        const h = n ? await inviteTs.inviteCodeHash(n) : null;
        const s = (await one('select private.invite_code_hash($1) as h', [v]))[0].h;
        if (h !== tsHash || s !== tsHash) variantOk = false;
    }
    rec('ស្នាមភ្ជាប់ TS ↔ SQL ៖ អក្សរតូច · ចន្លោះ · O/l ជំនួស 0/1 ➜ hash ដដែលទាំង ២ ខាង', variantOk);

    const hashOf = async (code) => inviteTs.inviteCodeHash(inviteTs.normalizeInviteCode(code));
    const usable = async (who, hash) => {
        const r = await as(c, who, 'select public.invite_is_usable($1) as u', [hash]);
        return r.rows ? r.rows[0].u : r;
    };
    const finishReg = (who, uid, hash, username) =>
        as(c, who, 'select * from public.finish_registration($1, $2, $3)', [uid, hash, username]);
    const h1 = await hashOf(code1);
    const uA1 = await makeAuthUser(c, 'sokha@u.zoe.test');
    rec('anon ៖ finish_registration ➜ permission denied', denied(await finishReg(ANON, uA1, h1, 'sokha')));
    rec('authenticated ៖ finish_registration ➜ permission denied (ចុះឈ្មោះខ្លួនឯងចូល tenant ណាក៏បាន)',
        denied(await finishReg({ role: 'authenticated', sub: uA1 }, uA1, h1, 'sokha')));
    rec('គណនីដែល email មិនស្មើ username ➜ user-mismatch',
        raised(await finishReg(SERVICE, uA1, h1, 'other'), 'user-mismatch'));
    rec('invite_is_usable ៖ កូដថ្មី ➜ true', (await usable(SERVICE, h1)) === true);
    rec('invite_is_usable ៖ hash មិនស្គាល់ ➜ false', (await usable(SERVICE, '0'.repeat(64))) === false);
    rec('invite_is_usable ៖ anon ➜ permission denied', denied(await as(c, ANON, 'select public.invite_is_usable($1)', [h1])));
    rec('invite_is_usable ៖ authenticated ➜ permission denied (ការទាយកូដដោយផ្ទាល់)',
        denied(await as(c, PLAIN, 'select public.invite_is_usable($1)', [h1])));
    const reg1 = await finishReg(SERVICE, uA1, h1, 'sokha');
    rec('service_role ៖ ចុះឈ្មោះ ➜ tenant A · role តាមកូដ (owner)',
        !!reg1.rows && reg1.rows[0].tenant_id === A && reg1.rows[0].role === 'owner', reg1);
    const again = await finishReg(SERVICE, uA1, h1, 'sokha');
    const usedAgain = (await one('select used_count from public.tenant_invites where code_hash = $1', [h1]))[0].used_count;
    rec('finish_registration idempotent ៖ ហៅម្តងទៀត (ការឆ្លើយបាត់) ➜ លទ្ធផលដដែល · used_count នៅ 1',
        !!again.rows && again.rows[0].tenant_id === A && again.rows[0].role === 'owner' && usedAgain === 1, { again, usedAgain });
    const uA2 = await makeAuthUser(c, 'vanna@u.zoe.test');
    rec('កូដប្រើម្តងរួច ➜ invite-invalid', raised(await finishReg(SERVICE, uA2, h1, 'vanna'), 'invite-invalid'));
    rec('invite_is_usable ៖ កូដប្រើអស់ ➜ false', (await usable(SERVICE, h1)) === false);

    const inv2 = await issue(ADMIN, A, 'member', 2, 24);
    const h2 = await hashOf(inv2.rows[0].code);
    const uSokha2 = await makeAuthUser(c, 'sokha@x.zoe.test');
    rec('username ស្ទួន ➜ username-taken', raised(await finishReg(SERVICE, uSokha2, h2, 'sokha'), 'username-taken'));
    const usedAfterFail = (await one('select used_count from public.tenant_invites where code_hash = $1', [h2]))[0].used_count;
    rec('ការចុះឈ្មោះធ្លាក់ ➜ used_count មិនកើន (atomic)', usedAfterFail === 0, usedAfterFail);
    const uShort = await makeAuthUser(c, 'ab@u.zoe.test');
    rec('username ខ្លីពេក ➜ account-invalid', raised(await finishReg(SERVICE, uShort, h2, 'ab'), 'account-invalid'));
    const uBadName = await makeAuthUser(c, 'bad-name@u.zoe.test');
    rec('username មានតួហាម (-) ➜ account-invalid', raised(await finishReg(SERVICE, uBadName, h2, 'bad-name'), 'account-invalid'));
    rec('max_uses=2 ៖ លើកទី ១ ជោគជ័យ', !!(await finishReg(SERVICE, uA2, h2, 'vanna')).rows);
    const uA3 = await makeAuthUser(c, 'chan@u.zoe.test');
    rec('max_uses=2 ៖ លើកទី ២ ជោគជ័យ', !!(await finishReg(SERVICE, uA3, h2, 'chan')).rows);
    const uA4 = await makeAuthUser(c, 'dara4@u.zoe.test');
    rec('max_uses=2 ៖ លើកទី ៣ ➜ invite-invalid', raised(await finishReg(SERVICE, uA4, h2, 'dara4'), 'invite-invalid'));

    const inv3 = await issue(ADMIN, A, 'member', 1, 1);
    const h3 = await hashOf(inv3.rows[0].code);
    await c.query("update public.tenant_invites set expires_at = now() - interval '1 second' where code_hash = $1", [h3]);
    rec('កូដផុតកំណត់ ➜ invite-invalid', raised(await finishReg(SERVICE, uA4, h3, 'dara4'), 'invite-invalid'));
    rec('invite_is_usable ៖ កូដផុតកំណត់ ➜ false', (await usable(SERVICE, h3)) === false);
    const inv4 = await issue(ADMIN, A, 'member', 1, 24);
    const h4 = await hashOf(inv4.rows[0].code);
    rec('admin_revoke_invite ៖ អ្នកមិនមែន admin ➜ forbidden', raised(await as(c, PLAIN, 'select public.admin_revoke_invite($1)', [h4]), 'forbidden'));
    await as(c, ADMIN, 'select public.admin_revoke_invite($1)', [h4]);
    rec('កូដដែល revoke ➜ invite-invalid', raised(await finishReg(SERVICE, uA4, h4, 'dara4'), 'invite-invalid'));
    rec('invite_is_usable ៖ កូដដែល revoke ➜ false', (await usable(SERVICE, h4)) === false);

    const invB = await issue(ADMIN, B, 'member', 1, 24);
    const uB1 = await makeAuthUser(c, 'dara@u.zoe.test');
    const regB = await finishReg(SERVICE, uB1, await hashOf(invB.rows[0].code), 'dara');
    rec('ចុះឈ្មោះ tenant B', !!regB.rows && regB.rows[0].tenant_id === B, regB);

    const hB = await hashOf(invB.rows[0].code);
    const rowsOr = async (q, p) => { try { return (await c.query(q, p)).rows; } catch (e) { return { error: e.message }; } };
    const usedOf = async (hash) => { const r = await rowsOr('select used_count from public.tenant_invites where code_hash = $1', [hash]); return Array.isArray(r) && r[0] ? r[0].used_count : r; };
    const spentMember = async (hash, username) => {
        const r = await as(c, SERVICE, 'select * from public.spent_invite_member($1, $2)', [hash, username]);
        return r.rows ? r.rows : r;
    };
    const isRow = (rows, uid, tenant, role) => Array.isArray(rows) && rows.length === 1 && rows[0].user_id === uid && rows[0].tenant_id === tenant
        && rows[0].role === role && Object.keys(rows[0]).sort().join() === 'role,tenant_id,user_id';
    const noRow = (rows) => Array.isArray(rows) && rows.length === 0;
    const recorded = await rowsOr('select username, invite_code_hash from public.tenant_members where user_id = any($1) order by username', [[uA1, uA2, uA3, uB1]]);
    rec('finish_registration កត់ hash កូដដែលចុះឈ្មោះសមាជិកម្នាក់ៗ (invite_code_hash ៖ chan/vanna ➜ កូដ max_uses=2 · dara ➜ កូដ B · sokha ➜ កូដ owner)',
        Array.isArray(recorded) && JSON.stringify(recorded.map((x) => [x.username, x.invite_code_hash])) === JSON.stringify([['chan', h2], ['dara', hB], ['sokha', h1], ['vanna', h2]]), recorded);
    rec('anon ៖ spent_invite_member ➜ permission denied', denied(await as(c, ANON, 'select * from public.spent_invite_member($1, $2)', [h1, 'sokha'])));
    rec('authenticated (សូម្បីសមាជិកដែលប្រើកូដនោះ) ៖ spent_invite_member ➜ permission denied (ការទាយកូដដោយផ្ទាល់)',
        denied(await as(c, { role: 'authenticated', sub: uA1 }, 'select * from public.spent_invite_member($1, $2)', [h1, 'sokha'])));
    const usedSpentBefore = [await usedOf(h1), await usedOf(h2), await usedOf(hB)];
    rec('spent_invite_member ៖ កូដប្រើអស់ (max_uses=1) + username ដែលចុះឈ្មោះដោយកូដនោះ ➜ user id · tenant · role របស់សមាជិក (App អស់ពេលរង់ចាំ ➜ សាកម្តងទៀតបាន)',
        isRow(await spentMember(h1, 'sokha'), uA1, A, 'owner'));
    rec('spent_invite_member ៖ កូដប្រើអស់ (max_uses=2) ➜ អ្នកប្រើម្នាក់ៗ ➜ ជួររបស់ខ្លួន', isRow(await spentMember(h2, 'vanna'), uA2, A, 'member')
        && isRow(await spentMember(h2, 'chan'), uA3, A, 'member') && isRow(await spentMember(hB, 'dara'), uB1, B, 'member'));
    rec('spent_invite_member ៖ សមាជិកហាងដដែល តែចុះឈ្មោះដោយកូដផ្សេង ➜ គ្មាន (ត្រូវតែកូដនេះ)', noRow(await spentMember(h1, 'vanna')) && noRow(await spentMember(h2, 'sokha')));
    rec('spent_invite_member ៖ សមាជិកហាងផ្សេង + កូដរបស់ A · សមាជិក A + កូដរបស់ B ➜ គ្មាន', noRow(await spentMember(h1, 'dara')) && noRow(await spentMember(h2, 'dara'))
        && noRow(await spentMember(hB, 'sokha')));
    rec('spent_invite_member ៖ username គ្មានសមាជិកភាព/មិនមាន · hash មិនស្គាល់ ➜ គ្មាន', noRow(await spentMember(h1, 'dara4')) && noRow(await spentMember(h1, 'nobody'))
        && noRow(await spentMember('0'.repeat(64), 'sokha')));
    rec('spent_invite_member ៖ កូដផុតកំណត់ដែលមិនធ្លាប់ប្រើ · កូដ revoke ដែលមិនធ្លាប់ប្រើ ➜ គ្មាន', noRow(await spentMember(h3, 'sokha')) && noRow(await spentMember(h4, 'sokha')));
    await c.query('update public.tenant_members set tenant_id = $2 where user_id = $1', [uA3, B]);
    const movedShop = await spentMember(h2, 'chan');
    await c.query('update public.tenant_members set tenant_id = $2 where user_id = $1', [uA3, A]);
    await c.query("update public.tenant_members set role = 'owner' where user_id = $1", [uA2]);
    const changedRole = await spentMember(h2, 'vanna');
    await c.query("update public.tenant_members set role = 'member' where user_id = $1", [uA2]);
    rec('spent_invite_member ៖ សមាជិកដែលហាង ឬ role លែងស្មើកូដ (កែដោយផ្ទាល់ក្នុង DB) ➜ គ្មាន (⛔ មិនឆ្លើយហាងផ្សេង · មិនប្តូរ role)',
        noRow(movedShop) && noRow(changedRole) && isRow(await spentMember(h2, 'chan'), uA3, A, 'member'), { movedShop, changedRole });
    const invPart = await issue(ADMIN, A, 'member', 2, 24);
    const hPart = await hashOf(invPart.rows[0].code);
    const uPart = await makeAuthUser(c, 'part1@u.zoe.test');
    const regPart = await finishReg(SERVICE, uPart, hPart, 'part1');
    rec('spent_invite_member ៖ កូដនៅប្រើបាន (ប្រើ ១/២) ➜ គ្មាន (ផ្លូវកូដប្រើបានធម្មតាដោះស្រាយ)', !!regPart.rows && noRow(await spentMember(hPart, 'part1')), regPart);
    rec('spent_invite_member ៖ សមាជិកហាងដដែល role ដដែល តែចុះឈ្មោះដោយកូដផ្សេង + កូដប្រើអស់ ➜ គ្មាន (ត្រូវតែកូដនេះ)', noRow(await spentMember(h2, 'part1')));
    await c.query("update public.tenant_invites set expires_at = now() - interval '1 second' where code_hash = $1", [hPart]);
    rec('spent_invite_member ៖ កូដផុតកំណត់ក្រោយប្រើ ➜ អ្នកប្រើ ➜ ជួររបស់ខ្លួន', isRow(await spentMember(hPart, 'part1'), uPart, A, 'member'));
    await as(c, ADMIN, 'select public.admin_revoke_invite($1)', [hPart]);
    rec('spent_invite_member ៖ កូដប្រើរួច តែ admin revoke ➜ គ្មាន', noRow(await spentMember(hPart, 'part1')));
    await c.query('update public.tenants set revoked = true where id = $1', [A]);
    const whileRevoked = await spentMember(h1, 'sokha');
    await c.query("update public.tenants set revoked = false, expires_at = now() - interval '1 second' where id = $1", [A]);
    const whileExpired = await spentMember(h1, 'sokha');
    await c.query('update public.tenants set expires_at = $2 where id = $1', [A, future]);
    rec('spent_invite_member ៖ ហាងបិទ ឬផុតកំណត់ ➜ គ្មាន · សកម្មវិញ ➜ មានវិញ', noRow(whileRevoked) && noRow(whileExpired) && isRow(await spentMember(h1, 'sokha'), uA1, A, 'owner'),
        { whileRevoked, whileExpired });
    rec('spent_invite_member អានតែប៉ុណ្ណោះ ៖ used_count មិនប្រែ', JSON.stringify([await usedOf(h1), await usedOf(h2), await usedOf(hB)]) === JSON.stringify(usedSpentBefore)
        && JSON.stringify(usedSpentBefore) === JSON.stringify([1, 2, 1]), usedSpentBefore);

    const diag = async (hash, username) => {
        const r = await as(c, SERVICE, 'select public.registration_diagnose_v1($1, $2) as d', [hash, username]);
        return r.rows ? r.rows[0].d : r;
    };
    const invDiag = await issue(ADMIN, A, 'member', 4, 24);
    const hDiag = await hashOf(invDiag.rows[0].code);
    const diagReads = [await usedOf(hDiag), await usedOf(h1)];
    rec('registration_diagnose_v1 ៖ username មានរួច ➜ username-taken (មិនថាកូដប្រើបានឬអត់)',
        (await diag(hDiag, 'sokha')) === 'username-taken' && (await diag('0'.repeat(64), 'sokha')) === 'username-taken');
    rec('registration_diagnose_v1 ៖ username + កូដដែលចុះឈ្មោះគណនីនោះ ➜ unknown (មិនប្រកាសថា username ត្រូវគេយក)',
        (await diag(h1, 'sokha')) === 'unknown');
    rec('registration_diagnose_v1 ៖ កូដប្រើបាន + username ទំនេរ ➜ unknown', (await diag(hDiag, 'diag_free')) === 'unknown');
    rec('registration_diagnose_v1 ៖ កូដប្រើអស់ · ផុតកំណត់ · revoke · មិនស្គាល់ ➜ invite-invalid',
        (await diag(h1, 'diag_free')) === 'invite-invalid' && (await diag(h3, 'diag_free')) === 'invite-invalid'
        && (await diag(h4, 'diag_free')) === 'invite-invalid' && (await diag('0'.repeat(64), 'diag_free')) === 'invite-invalid');
    rec('registration_diagnose_v1 ៖ input ខុសទម្រង់ ➜ unknown (មិនទាយមូលហេតុ)',
        (await diag(null, 'diag_free')) === 'unknown' && (await diag(hDiag, null)) === 'unknown'
        && (await diag(hDiag, 'Bad Name')) === 'unknown' && (await diag('bad', 'diag_free')) === 'unknown');
    rec('registration_diagnose_v1 ៖ anon/authenticated ➜ permission denied',
        denied(await as(c, ANON, 'select public.registration_diagnose_v1($1, $2)', [hDiag, 'sokha']))
        && denied(await as(c, { role: 'authenticated', sub: uA1 }, 'select public.registration_diagnose_v1($1, $2)', [hDiag, 'sokha'])));
    rec('registration_diagnose_v1 អានតែប៉ុណ្ណោះ ៖ used_count មិនប្រែ', JSON.stringify([await usedOf(hDiag), await usedOf(h1)]) === JSON.stringify(diagReads));

    const invA2 = await issue(ADMIN, A, 'owner', 1, 24);
    const hA2 = await hashOf(invA2.rows[0].code);
    const sameShop = await finishReg(SERVICE, uA1, hA2, 'sokha');
    rec('finish_registration ៖ សមាជិកមានរួច + កូដផ្សេងរបស់ហាងដដែល role ដដែល ➜ ជួរដដែល · កូដនោះមិនស៊ី',
        !!sameShop.rows && sameShop.rows[0].tenant_id === A && sameShop.rows[0].role === 'owner' && (await usedOf(hA2)) === 0, sameShop);
    const invBOpen = await issue(ADMIN, B, 'owner', 1, 24);
    const hBOpen = await hashOf(invBOpen.rows[0].code);
    const crossShop = await finishReg(SERVICE, uA1, hBOpen, 'sokha');
    const sokhaAfter = await rowsOr('select tenant_id, role, invite_code_hash from public.tenant_members where user_id = $1', [uA1]);
    rec('finish_registration ៖ owner ហាង A + កូដ owner ប្រើបានរបស់ហាង B ➜ username-taken (⛔ មិនឆ្លើយ «ចុះឈ្មោះរួច» · មិនផ្លាស់ហាង) · កូដ B មិនស៊ី',
        raised(crossShop, 'username-taken') && (await usedOf(hBOpen)) === 0 && Array.isArray(sokhaAfter) && sokhaAfter[0].tenant_id === A
        && sokhaAfter[0].role === 'owner' && sokhaAfter[0].invite_code_hash === h1, { crossShop, sokhaAfter });
    const invAMember = await issue(ADMIN, A, 'member', 1, 24);
    const hAMember = await hashOf(invAMember.rows[0].code);
    const crossRole = await finishReg(SERVICE, uA1, hAMember, 'sokha');
    rec('finish_registration ៖ owner + កូដ member របស់ហាងដដែល ➜ username-taken (⛔ មិនប្តូរ role) · កូដមិនស៊ី',
        raised(crossRole, 'username-taken') && (await usedOf(hAMember)) === 0, crossRole);

    const accountAs = async (who, query) => {
        const sid = (await one('insert into auth.sessions (id, user_id, created_at) values (gen_random_uuid(), $1, now()) returning id', [who.sub]))[0].id;
        try {
            return await as(c, { ...who, extra: { ...who.extra, session_id: sid } }, query);
        } finally {
            await one('delete from auth.sessions where id = $1', [sid]);
        }
    };
    const WA = await H.sessionClaims(c, { role: 'authenticated', sub: uA1 });
    const WB = await H.sessionClaims(c, { role: 'authenticated', sub: uB1 });
    const seeTenants = async (who) => ((await as(c, who, 'select id from public.tenants order by id')).rows || []).map((r) => r.id);
    rec('សមាជិក A ឃើញតែ tenant A', JSON.stringify(await seeTenants(WA)) === JSON.stringify([A]));
    rec('សមាជិក B ឃើញតែ tenant B', JSON.stringify(await seeTenants(WB)) === JSON.stringify([B]));
    const membersA = (await as(c, WA, 'select user_id from public.tenant_members')).rows || [];
    rec('សមាជិក A ឃើញតែជួរសមាជិករបស់ខ្លួន (មិនឃើញ username អ្នកដទៃ)', membersA.length === 1 && membersA[0].user_id === uA1, membersA);
    rec('សមាជិក A មិនឃើញកូដអញ្ជើញ', ((await as(c, WA, 'select 1 from public.tenant_invites')).rows || [1]).length === 0);
    rec('សមាជិក A មិនឃើញកូដកំណត់ពាក្យសម្ងាត់', ((await as(c, WA, 'select 1 from public.member_reset_codes')).rows || [1]).length === 0);
    rec('សមាជិក A មិនឃើញបញ្ជី admin', ((await as(c, WA, 'select 1 from public.platform_admins')).rows || [1]).length === 0);
    const accountWithoutSession = await as(c, { ...WA, extra: {} }, 'select * from public.my_account()');
    rec('my_account គ្មាន session_id ➜ PT401 មិនឆ្លើយគណនី', raised(accountWithoutSession, 'session-revoked') && accountWithoutSession.error.code === 'PT401');
    const accA = (await accountAs(WA, 'select * from public.my_account()')).rows || [];
    rec('my_account() ៖ A · សាខា 881859 · active', accA.length === 1 && accA[0].tenant_id === A && accA[0].branch_code === '881859'
        && accA[0].status === 'active' && accA[0].username === 'sokha', accA);
    const scanItem = (code) => ({ opId: 'scan_' + '0'.repeat(31) + code.length.toString(16).slice(-1), scope: 'rls-scope', code, birth: 1790000000000,
        cod: 1, dod: 0, closed: false, closedAt: 0, scanDate: '2026-11-23', phone: '012000777', newTargetId: 'rls_' + code.toLowerCase() });
    const scanCommit = (who, tenant, items) => as(c, who, 'select public.zoe_scan_commit_v1($1, $2::jsonb) as r', [tenant, JSON.stringify(items)]);
    rec('zoe_scan_commit_v1 ៖ anon ➜ permission denied', denied(await scanCommit(ANON, A, [scanItem('RLS_ANON')])));
    rec('zoe_scan_commit_v1 ៖ service_role ➜ permission denied', denied(await scanCommit(SERVICE, A, [scanItem('RLS_SERVICE')])));
    const crossScan = await scanCommit(WA, B, [scanItem('RLS_CROSS')]);
    rec('zoe_scan_commit_v1 ៖ សមាជិក A ដាក់ tenant B ➜ PT409 tenant-mismatch · មិនសរសេរ', raised(crossScan, 'tenant-mismatch') && crossScan.error.code === 'PT409', crossScan);
    const sessionlessScan = await scanCommit({ ...WA, extra: {} }, A, [scanItem('RLS_NO_SESSION')]);
    rec('zoe_scan_commit_v1 ៖ គ្មាន session_id ➜ PT401 មិនសរសេរ', raised(sessionlessScan, 'session-revoked') && sessionlessScan.error.code === 'PT401', sessionlessScan);
    const pickupItem = { opId: 'pc_' + '0'.repeat(32), itemId: 'rls_pickup', mode: 'cookie', codes: ['RLS_PICKUP'], trashId: 'rls_pickup' };
    for (const fn of ['zoe_scan_commit_v2', 'zoe_scan_commit_v3', 'zoe_pickup_cleanup_v1']) {
        const batch = (who, tenant) => as(c, who, 'select public.' + fn + '($1, $2::jsonb) as r', [tenant, JSON.stringify([fn === 'zoe_pickup_cleanup_v1' ? pickupItem : scanItem(fn === 'zoe_scan_commit_v3' ? 'RLS_V3' : 'RLS_V2')])]);
        rec(fn + ' ៖ anon ➜ permission denied', denied(await batch(ANON, A)));
        rec(fn + ' ៖ service_role ➜ permission denied', denied(await batch(SERVICE, A)));
        const cross = await batch(WA, B);
        rec(fn + ' ៖ សមាជិក A ដាក់ tenant B ➜ PT409 tenant-mismatch · មិនសរសេរ', raised(cross, 'tenant-mismatch') && cross.error.code === 'PT409', cross);
        const sessionless = await batch({ ...WA, extra: {} }, A);
        rec(fn + ' ៖ គ្មាន session_id ➜ PT401 មិនសរសេរ', raised(sessionless, 'session-revoked') && sessionless.error.code === 'PT401', sessionless);
    }
    rec('anon ៖ អានតារាង ➜ permission denied', denied(await as(c, ANON, 'select * from public.tenants')));
    rec('anon ៖ my_account() ➜ permission denied', denied(await as(c, ANON, 'select * from public.my_account()')));
    rec('អ្នកគ្មានសមាជិកភាព ៖ ឃើញ tenant ០ · my_account ទទេ', (await seeTenants(PLAIN)).length === 0
        && ((await accountAs(PLAIN, 'select * from public.my_account()')).rows || [1]).length === 0);

    const FORGED = { ...WA, extra: { ...WA.extra,
        app_metadata: { tenant_id: B, branch_code: '770001', role: 'owner' },
        user_metadata: { tenant_id: B, branch_code: '770001' }, tenant_id: B, branch_code: '770001', is_admin: true } };
    rec('claim ក្លែង (app/user_metadata · tenant_id · branch_code របស់ B) ➜ នៅឃើញតែ A',
        JSON.stringify(await seeTenants(FORGED)) === JSON.stringify([A]));
    const accForged = (await accountAs(FORGED, 'select branch_code from public.my_account()')).rows || [];
    rec('claim ក្លែង ➜ my_account() នៅរាយសាខា A', accForged.length === 1 && accForged[0].branch_code === '881859', accForged);
    rec('claim role=service_role ក្នុង JWT តែ DB role authenticated ➜ finish_registration នៅបដិសេធ',
        denied(await finishReg({ role: 'authenticated', sub: uA1, extra: { role: 'service_role' } }, uA1, h1, 'sokha')));

    const dml = [
        ['insert tenants', "insert into public.tenants (name, branch_code, expires_at) values ('x', 'zz9', now() + interval '1 day')"],
        ['update tenants ពន្យារខ្លួនឯង', "update public.tenants set expires_at = now() + interval '10 years'"],
        ['update tenant_members ប្តូរ tenant', 'update public.tenant_members set tenant_id = $1', [B]],
        ['insert tenant_members ចូល B', "insert into public.tenant_members (user_id, tenant_id, username) values ($1, $2, 'zzz')", [uA4, B]],
        ['insert member_reset_codes ដោយខ្លួនឯង', "insert into public.member_reset_codes (code_hash, user_id, expires_at) values (repeat('a', 64), $1, now() + interval '1 day')", [uA1]],
        ['insert platform_admins ឡើងសិទ្ធិខ្លួនឯង', 'insert into public.platform_admins (user_id) values ($1)', [uA1]],
        ['delete tenant_members', 'delete from public.tenant_members'],
        ['update tenant_invites', 'update public.tenant_invites set used_count = 0']
    ];
    for (const [label, q, p] of dml) {
        rec('សមាជិក A ៖ ' + label + ' ➜ permission denied', denied(await as(c, WA, q, p || [])));
    }
    rec('សមាជិក A ៖ admin_update_tenant (ពន្យារខ្លួនឯង) ➜ forbidden',
        raised(await as(c, WA, 'select * from public.admin_update_tenant($1, null, null, $2, null)', [A, '2099-01-01T00:00:00Z']), 'forbidden'));
    rec('សមាជិក A ៖ admin_issue_reset_code (យកគណនីអ្នកដទៃ) ➜ forbidden',
        raised(await as(c, WA, 'select * from public.admin_issue_reset_code($1, 24)', ['dara']), 'forbidden'));
    const note = (who, serial, model, platform) => as(c, who, 'select public.note_my_device($1, $2, $3) as ok', [serial, model, platform]);
    const devRows = async () => rowsOr('select tenant_id, serial, user_id, model, platform, first_seen::text as first_seen, last_seen::text as last_seen from public.member_devices order by tenant_id, serial');
    const SER_A = 'a1b2c3d4e5f60718';
    const noteA = await note(WA, SER_A, 'Samsung SM-A546E', 'Android 14');
    const noteB = await note(WB, 'ffee000011112222', 'iPhone', 'iOS 26.1');
    const dev1 = await devRows();
    rec('note_my_device ៖ សមាជិក A · B កត់ឧបករណ៍ ➜ ជួរក្នុងហាងរបស់ខ្លួន (ហាង · គណនី មកពី auth.uid() មិនមែនពី client)',
        !!noteA.rows && !!noteB.rows && Array.isArray(dev1) && dev1.length === 2
        && dev1.some((d) => d.tenant_id === A && d.serial === SER_A && d.user_id === uA1 && d.model === 'Samsung SM-A546E' && d.platform === 'Android 14')
        && dev1.some((d) => d.tenant_id === B && d.user_id === uB1 && d.model === 'iPhone'), { noteA: noteA.error, noteB: noteB.error, dev1 });
    rec('note_my_device ៖ anon ➜ permission denied', denied(await note(ANON, SER_A, 'x', 'y')));
    rec('note_my_device ៖ គណនីគ្មានហាង ➜ shop-inactive', raised(await note(PLAIN, SER_A, 'x', 'y'), 'shop-inactive'));
    rec('note_my_device ៖ serial មិនមែន hex · ខ្លីពេក ➜ device-invalid',
        raised(await note(WA, 'not-hex-serial!', 'x', 'y'), 'device-invalid') && raised(await note(WA, 'abc', 'x', 'y'), 'device-invalid'));
    rec('note_my_device ៖ model > ៨០ · platform > ៤០ · តួបញ្ជា ➜ device-invalid',
        raised(await note(WA, SER_A, 'M'.repeat(81), 'y'), 'device-invalid') && raised(await note(WA, SER_A, 'x', 'P'.repeat(41)), 'device-invalid')
        && raised(await note(WA, SER_A, 'bad\nmodel', 'y'), 'device-invalid'));
    const seenBefore = (await devRows()).find((d) => d.serial === SER_A);
    await note(WA, SER_A, 'Samsung SM-A546E', 'Android 14');
    const seenSame = (await devRows()).find((d) => d.serial === SER_A);
    rec('note_my_device ៖ ព័ត៌មានដដែលក្នុង ៤ នាទី ➜ មិនសរសេរ (last_seen ដដែល)', !!seenBefore && !!seenSame
        && seenSame.last_seen === seenBefore.last_seen && /\.\d+/.test(seenBefore.last_seen), { seenBefore, seenSame });
    const seenAge = async () => {
        const r = await rowsOr('select extract(epoch from now() - last_seen)::float8 as age from public.member_devices where serial = $1', [SER_A]);
        return Array.isArray(r) && r[0] ? Number(r[0].age) : NaN;
    };
    await c.query("update public.member_devices set last_seen = now() - interval '3 minutes' where serial = $1", [SER_A]);
    await note(WA, SER_A, 'Samsung SM-A546E', 'Android 14');
    const age3 = await seenAge();
    rec('note_my_device ៖ ប្រើចុងក្រោយ ៣ នាទីមុន ➜ មិនសរសេរ (last_seen នៅ ៣ នាទីមុន)', age3 >= 175 && age3 < 240, { age3 });
    await c.query("update public.member_devices set last_seen = now() - interval '5 minutes' where serial = $1", [SER_A]);
    await note(WA, SER_A, 'Samsung SM-A546E', 'Android 14');
    const age5 = await seenAge();
    rec('note_my_device ៖ ប្រើចុងក្រោយ ៥ នាទីមុន ➜ សញ្ញា «នៅប្រើ» សរសេរ last_seen = ឥឡូវ', age5 >= 0 && age5 < 60, { age5 });
    await note(await H.sessionClaims(c, { role: 'authenticated', sub: uA2 }), SER_A.toUpperCase(), 'Samsung SM-A546E', 'Android 15');
    const seenNew = (await devRows()).filter((d) => d.tenant_id === A);
    rec('note_my_device ៖ serial អក្សរធំ = ឧបករណ៍ដដែល · គណនី/ប្រព័ន្ធថ្មី ➜ កែជួរដដែល (គ្មានជួរស្ទួន)',
        seenNew.length === 1 && seenNew[0].user_id === uA2 && seenNew[0].platform === 'Android 15', seenNew);
    const memberSees = ((await as(c, WA, 'select serial from public.member_devices')).rows || [1]).length;
    const adminDevs = ((await as(c, ADMIN, 'select serial from public.member_devices')).rows || []).length;
    rec('member_devices ៖ សមាជិកមិនឃើញ (សូម្បីហាងខ្លួន) · admin ឃើញគ្រប់ហាង', memberSees === 0 && adminDevs === 2, { memberSees, adminDevs });
    const closerOf = (serial) => require('crypto').createHash('sha256').update('zoew-closer:' + serial, 'utf8').digest('hex').slice(0, 8);
    const listDevs = (who) => as(c, who, 'select closer, model, platform from public.list_my_shop_devices()');
    const listA = await listDevs(WA);
    const listB = await listDevs(WB);
    rec('list_my_shop_devices ៖ សមាជិក A ឃើញតែទូរស័ព្ទហាង A (លេខកូដ ៨ hex ពី serial · គ្មាន serial ពេញ)',
        Array.isArray(listA.rows) && listA.rows.length === 1 && listA.rows[0].closer === closerOf(SER_A) && listA.rows[0].model === 'Samsung SM-A546E'
        && !Object.keys(listA.rows[0]).includes('serial')
        && Array.isArray(listB.rows) && listB.rows.length === 1 && listB.rows[0].closer === closerOf('ffee000011112222'), { listA: listA.rows || listA.error, listB: listB.rows || listB.error });
    rec('list_my_shop_devices ៖ anon ➜ permission denied', denied(await listDevs(ANON)));
    rec('list_my_shop_devices ៖ គណនីគ្មានហាង ➜ shop-inactive', raised(await listDevs(PLAIN), 'shop-inactive'));
    const setLabel = (who, closer, label) => as(c, who, 'select public.set_my_shop_device_label($1, $2) as ok', [closer, label]);
    const labelOf = async (who) => {
        const r = await as(c, who, 'select closer, label from public.list_my_shop_devices()');
        return Array.isArray(r.rows) ? r.rows.map((x) => x.closer + '=' + x.label).join(',') : 'error:' + (r.error && r.error.message);
    };
    const setA = await setLabel(WA, closerOf(SER_A).toUpperCase(), '  តុលក់ ១  ');
    rec('set_my_shop_device_label ៖ សមាជិក A ដាក់ឈ្មោះទូរស័ព្ទហាងខ្លួនតាមលេខកូដ ៨ hex ➜ true · បញ្ជីបង្ហាញឈ្មោះ (កាត់ចន្លោះ)',
        !!setA.rows && setA.rows[0].ok === true && (await labelOf(WA)) === closerOf(SER_A) + '=តុលក់ ១', { setA: setA.rows || setA.error, list: await labelOf(WA) });
    const setCross = await setLabel(WB, closerOf(SER_A), 'ចូលហាងគេ');
    rec('set_my_shop_device_label ៖ សមាជិក B ដាក់ឈ្មោះលេខកូដទូរស័ព្ទហាង A ➜ false · ឈ្មោះហាង A ដដែល · B មិនប្រែ',
        !!setCross.rows && setCross.rows[0].ok === false && (await labelOf(WA)) === closerOf(SER_A) + '=តុលក់ ១'
        && (await labelOf(WB)) === closerOf('ffee000011112222') + '=', { setCross: setCross.rows || setCross.error });
    const setGone = await setLabel(WA, '00000000', 'គ្មាន');
    rec('set_my_shop_device_label ៖ លេខកូដមិនមានក្នុងហាង ➜ false', !!setGone.rows && setGone.rows[0].ok === false, setGone.rows || setGone.error);
    await c.query("update public.member_devices set last_seen = now() - interval '5 minutes' where serial = $1", [SER_A]);
    await note(WA, SER_A, 'Samsung SM-A546E', 'Android 16');
    const keptRow = (await rowsOr('select platform, label from public.member_devices where serial = $1', [SER_A])) || [];
    rec('note_my_device ក្រោយដាក់ឈ្មោះ ➜ ឈ្មោះនៅដដែល (upsert មិនប៉ះ label)',
        keptRow.length === 1 && keptRow[0].platform === 'Android 16' && keptRow[0].label === 'តុលក់ ១', keptRow);
    rec('set_my_shop_device_label ៖ ឈ្មោះ > ៤០ តួ · តួបញ្ជា · លេខកូដខុសទម្រង់ ➜ label-invalid',
        raised(await setLabel(WA, closerOf(SER_A), 'ក'.repeat(41)), 'label-invalid') && raised(await setLabel(WA, closerOf(SER_A), 'a\nb'), 'label-invalid')
        && raised(await setLabel(WA, 'xyz', 'a'), 'label-invalid') && raised(await setLabel(WA, closerOf(SER_A) + '0', 'a'), 'label-invalid')
        && (await labelOf(WA)) === closerOf(SER_A) + '=តុលក់ ១');
    const setMax = await setLabel(WA, closerOf(SER_A), 'ក'.repeat(40));
    const setClear = await setLabel(WA, closerOf(SER_A), '   ');
    rec('set_my_shop_device_label ៖ ៤០ តួ ➜ ទទួល · ចន្លោះទទេ ➜ លុបឈ្មោះ (បង្ហាញម៉ូដែលវិញ)',
        !!setMax.rows && setMax.rows[0].ok === true && !!setClear.rows && setClear.rows[0].ok === true && (await labelOf(WA)) === closerOf(SER_A) + '=',
        { setMax: setMax.rows || setMax.error, setClear: setClear.rows || setClear.error });
    rec('set_my_shop_device_label ៖ anon ➜ permission denied', denied(await setLabel(ANON, closerOf(SER_A), 'x')));
    rec('set_my_shop_device_label ៖ គណនីគ្មានហាង ➜ shop-inactive', raised(await setLabel(PLAIN, closerOf(SER_A), 'x'), 'shop-inactive'));
    rec('សមាជិក A ៖ update member_devices.label ដោយផ្ទាល់ ➜ permission denied', denied(await as(c, WA, "update public.member_devices set label = 'x'")));
    rec('សមាជិក A ៖ insert/update/delete member_devices ដោយផ្ទាល់ ➜ permission denied',
        denied(await as(c, WA, "insert into public.member_devices (tenant_id, serial) values ($1, 'abcdef0123456789')", [B]))
        && denied(await as(c, WA, "update public.member_devices set model = 'x'"))
        && denied(await as(c, WA, 'delete from public.member_devices')));
    for (let i = 0; i < 32; i++) await note(WB, 'b0' + String(i).padStart(14, '0'), 'Phone ' + i, 'Android 13');
    const capRows = (await devRows()).filter((d) => d.tenant_id === B);
    rec('ពិដាន ៣០ ឧបករណ៍ក្នុងមួយហាង ➜ ឧបករណ៍ឃើញចាស់ជាងគេចេញ · ឧបករណ៍ចុងក្រោយនៅ',
        capRows.length === 30 && capRows.some((d) => d.serial === 'b0' + String(31).padStart(14, '0')), capRows.length);
    rec('ពិដាន ហាង B ➜ ហាង A មិនប៉ះ', (await devRows()).filter((d) => d.tenant_id === A).length === 1);
    const shopB = async () => {
        const r = await rowsOr('select serial, extract(epoch from now() - last_seen)::float8 as age from public.member_devices where tenant_id = $1', [B]);
        return Array.isArray(r) ? r : [];
    };
    const seqB = async () => String(((await rowsOr('select seq::text as seq from public.zoe_tenant_state where tenant_id = $1', [B]))[0] || {}).seq);
    const seqB0 = await seqB();
    const pool = [];
    for (let i = 0; i < 10; i++) pool.push(await connect('postgres', c.database));
    extra.push(...pool);
    const burst = async (serials) => {
        const lanes = pool.map(() => []);
        serials.forEach((s, i) => lanes[i % pool.length].push(s));
        const errs = [];
        await Promise.all(lanes.map(async (list, k) => {
            for (const s of list) {
                const r = await as(pool[k], WB, 'select public.note_my_device($1, $2, $3) as ok', [s, 'Phone', 'Android 13']);
                if (r.error) errs.push(r.error.code + ' ' + r.error.message);
            }
        }));
        return errs;
    };
    const liveSer = (await shopB()).map((d) => d.serial).sort();
    const hb = [];
    for (let round = 0; round < 3; round++) {
        await c.query("update public.member_devices set last_seen = now() - interval '5 minutes' where tenant_id = $1", [B]);
        const errs = await burst(liveSer);
        const rows = await shopB();
        hb.push({ round, errs: errs.slice(0, 3), n: rows.length, stale: rows.filter((d) => !(d.age >= 0 && d.age < 60)).length });
    }
    rec('note_my_device ដំណាលគ្នា ៖ ឧបករណ៍ ៣០ ផ្ញើសញ្ញាព្រមគ្នាពី ១០ connection × ៣ ជុំ ➜ គ្មានកំហុស · នៅ ៣០ ជួរ · គ្រប់ជួរថ្មី · seq ហាងមិនឡើង',
        liveSer.length === 30 && hb.every((h) => h.errs.length === 0 && h.n === 30 && h.stale === 0) && (await seqB()) === seqB0, { hb, seqB0 });
    await c.query("update public.member_devices set last_seen = now() - interval '5 minutes' where tenant_id = $1", [B]);
    const sameErrs = await burst(Array(10).fill(liveSer[0]));
    const sameRows = (await shopB()).filter((d) => d.serial === liveSer[0]);
    rec('note_my_device ដំណាលគ្នា ៖ serial ដដែលពី ១០ connection ព្រមគ្នា ➜ គ្មានកំហុស · ១ ជួរ · ថ្មី',
        sameErrs.length === 0 && sameRows.length === 1 && sameRows[0].age < 60 && (await shopB()).length === 30, { sameErrs: sameErrs.slice(0, 3), sameRows });
    const extraSer = [0, 1, 2, 3].map((i) => 'c0' + String(i).padStart(14, '0'));
    const seed = "insert into public.member_devices (tenant_id, serial, user_id, model, platform, last_seen) select $1, s, $2, 'Phone', 'Android 13', now() - $3::interval from unnest($4::text[]) s";
    const over = [];
    for (let round = 0; round < 8; round++) {
        await c.query('delete from public.member_devices where tenant_id = $1', [B]);
        await c.query(seed, [B, uB1, '9 minutes', liveSer]);
        await c.query(seed, [B, uB1, '6 minutes', extraSer]);
        const errs = await burst(liveSer);
        const rows = await shopB();
        const have = new Set(rows.map((d) => d.serial));
        over.push({ round, errs: errs.slice(0, 2), nErr: errs.length, n: rows.length, lost: liveSer.filter((x) => !have.has(x)).length,
            stale: rows.filter((d) => !(d.age >= 0 && d.age < 60)).length });
    }
    rec('note_my_device ដំណាលគ្នាលើសពិដាន ៖ ៣៤ ជួរ (ឧបករណ៍ ៣០ ប្រើ ៩ នាទីមុន + ៤ ប្រើ ៦ នាទីមុន) · ឧបករណ៍ ៣០ ផ្ញើសញ្ញាព្រមគ្នា × ៨ ជុំ ➜ គ្មាន deadlock · គ្មានឧបករណ៍កំពុងប្រើបាត់ · នៅ ៣០ ជួរថ្មីពិតប្រាកដ',
        over.every((o) => o.nErr === 0 && o.lost === 0 && o.n === 30 && o.stale === 0), over);
    await note(WB, 'c1' + '0'.repeat(14), 'Phone', 'Android 13');
    rec('note_my_device ដំណាលគ្នា ៖ ការហៅធម្មតាបន្ទាប់ ➜ ហាងនៅ ៣០ ជួរ', (await shopB()).length === 30);
    await c.query('update public.tenants set revoked = true where id = $1', [A]);
    const devRevoked = await note(WA, SER_A, 'x', 'y');
    await c.query('update public.tenants set revoked = false where id = $1', [A]);
    rec('note_my_device ៖ ហាងបិទ ➜ shop-inactive', raised(devRevoked, 'shop-inactive'), devRevoked);

    for(const who of [ANON,PLAIN,WA,SERVICE])rec('audit sequence ៖ API role មិនអាច nextval/setval/read',
        denied(await as(c,who,"select nextval('public.zoe_business_audit_archive_seq_seq')"))
        &&denied(await as(c,who,"select setval('public.zoe_business_audit_archive_seq_seq',1,false)"))
        &&denied(await as(c,who,'select last_value from public.zoe_business_audit_archive_seq_seq')));
    const adminSees = (await as(c, ADMIN, 'select count(*)::int as n from public.tenants')).rows;
    rec('admin ឃើញ tenant ទាំងអស់', !!adminSees && adminSees[0].n >= 2, adminSees);
    for (const who of [ANON, PLAIN, WA, ADMIN]) {
        const tag = who === ANON ? 'anon' : who === ADMIN ? 'admin (authenticated)' : who === WA ? 'authenticated (សមាជិក A)' : 'authenticated (គ្មានហាង)';
        rec(tag + ' ៖ zoe_admin_tenants (បញ្ជីហាងទាំងអស់) ➜ permission denied', denied(await as(c, who, 'select public.zoe_admin_tenants(null, 10)')));
        rec(tag + ' ៖ zoe_admin_export (ទិន្នន័យហាងផ្សេង) ➜ permission denied',
            denied(await as(c, who, 'select public.zoe_admin_export($1, 0, \'\', \'\', null, 10, 65536)', [B])));
    }
    const svcTenants = await as(c, SERVICE, 'select public.zoe_admin_tenants(null, 10) as r');
    const svcExport = await as(c, SERVICE, 'select public.zoe_admin_export($1, 0, \'\', \'\', null, 10, 65536) as r', [A]);
    rec('service_role ៖ zoe_admin_tenants · zoe_admin_export ហៅបាន (ផ្លូវ backup/ផ្ទេរទិន្នន័យ)',
        !!svcTenants.rows && Array.isArray(svcTenants.rows[0].r.tenants) && !!svcExport.rows && Array.isArray(svcExport.rows[0].r.rows),
        [svcTenants.error, svcExport.error]);
    for (const who of [ANON, PLAIN, WA, ADMIN]) {
        rec('audit archive ៖ app/anon មិនអាចរាយ ទាញ ឬ restore ទោះ platform admin',
            denied(await as(c, who, 'select public.zoe_admin_audit_tenants(null, 10)'))
            && denied(await as(c, who, 'select public.zoe_admin_audit_export($1)', [A]))
            && denied(await as(c, who, 'select public.zoe_admin_audit_restore($1,$1,\'[]\'::jsonb)', [A])));
    }
    await c.query(`insert into public.zoe_business_audit(tenant_id,origin_tenant_id,operation_id,seq,actor_kind,origin,root,record_key,action,reason,previous_status,new_status,before_value,after_value,changed_fields,changed_fields_truncated,summary_unchanged)
        select id,id,'rls_audit_fixture',1,'system','direct_sql','zoew_scan_history_cod_dod','rls_audit','create','record_created','{"exists":false,"location":"absent"}'::jsonb,'{"exists":true,"location":"history"}'::jsonb,'{"exists":false,"location":"absent"}'::jsonb,'{"exists":true,"location":"history"}'::jsonb,array['exists','location'],false,false from public.tenants where id in($1,$2)`, [A,B]);
    const auditA=await as(c,WA,'select distinct tenant_id from public.zoe_business_audit'),auditB=await as(c,WB,'select distinct tenant_id from public.zoe_business_audit');
    rec('audit archive ៖ RLS សាខា A/B ដាច់ដោយឡែក',auditA.rows?.length===1&&auditA.rows[0].tenant_id===A&&auditB.rows?.length===1&&auditB.rows[0].tenant_id===B,[auditA.error,auditB.error]);
    const auditExport=await as(c,SERVICE,'select public.zoe_admin_audit_export($1) as r',[A]),auditTenants=await as(c,SERVICE,'select public.zoe_admin_audit_tenants(null, 10) as r'),auditRestore=await as(c,SERVICE,'select public.zoe_admin_audit_restore($1,$1,\'[]\'::jsonb) as r',[A]);
    rec('audit archive ៖ service_role export/list/restore មានច្រកពិត',auditExport.rows?.[0]?.r.rows.length>=1&&auditTenants.rows?.[0]?.r.tenants.includes(A)&&auditRestore.rows?.[0]?.r.total===0,[auditExport.error,auditTenants.error,auditRestore.error]);
    rec('audit archive ៖ app direct insert/update/delete/truncate ត្រូវបដិសេធ',
        denied(await as(c,WA,'insert into public.zoe_business_audit(event_id) select event_id from public.zoe_business_audit limit 1'))
        &&denied(await as(c,WA,"update public.zoe_business_audit set action='forged'"))
        &&denied(await as(c,WA,'delete from public.zoe_business_audit'))&&denied(await as(c,WA,'truncate public.zoe_business_audit')));
    rec('zoe_admin_tenants មិនបញ្ចេញវាលសម្ងាត់ (hash កូដ · username · ពាក្យសម្ងាត់)', !!svcTenants.rows
        && svcTenants.rows[0].r.tenants.every((t) => JSON.stringify(Object.keys(t).sort()) === JSON.stringify(['branch_code', 'docs', 'expires_at', 'id', 'name', 'revoked', 'seq'])),
        svcTenants.rows && svcTenants.rows[0].r.tenants[0]);

    await as(c, ADMIN, 'select * from public.admin_update_tenant($1, null, null, null, true)', [A]);
    rec('Revoke A ➜ សមាជិក A ឃើញ tenant ០ ភ្លាម (មិនរង់ចាំ JWT ផុត)', (await seeTenants(WA)).length === 0);
    rec('Revoke A ➜ my_account().status = revoked', ((await accountAs(WA, 'select status from public.my_account()')).rows || [{}])[0].status === 'revoked');
    rec('Revoke A ➜ ចេញកូដអញ្ជើញមិនបាន (tenant-inactive)', raised(await issue(ADMIN, A, 'member', 1, 24), 'tenant-inactive'));
    rec('Revoke A ➜ B មិនប៉ះ', JSON.stringify(await seeTenants(WB)) === JSON.stringify([B]));
    await as(c, ADMIN, 'select * from public.admin_update_tenant($1, null, null, null, false)', [A]);
    rec('បើកវិញ ➜ សមាជិក A ឃើញ A វិញ', JSON.stringify(await seeTenants(WA)) === JSON.stringify([A]));
    await c.query("update public.tenants set expires_at = now() - interval '1 second' where id = $1", [A]);
    rec('ផុតកំណត់ ➜ សមាជិក A ឃើញ tenant ០', (await seeTenants(WA)).length === 0);
    rec('ផុតកំណត់ ➜ my_account().status = expired', ((await accountAs(WA, 'select status from public.my_account()')).rows || [{}])[0].status === 'expired');
    const invExp = await as(c, ADMIN, "select * from public.admin_issue_invite($1, 'member', 1, 24)", [A]);
    rec('ផុតកំណត់ ➜ ចេញកូដអញ្ជើញមិនបាន', raised(invExp, 'tenant-inactive'));
    const extend = await as(c, ADMIN, 'select * from public.admin_update_tenant($1, null, null, $2, null)', [A, future]);
    rec('admin ពន្យារ ➜ សមាជិក A ឃើញ A វិញ', !!extend.rows && JSON.stringify(await seeTenants(WA)) === JSON.stringify([A]));
    rec('admin_update_tenant ប្តូរ branch ទៅស្ទួន ➜ branch-taken',
        raised(await as(c, ADMIN, 'select * from public.admin_update_tenant($1, null, $2, null, null)', [A, '770001']), 'branch-taken'));

    const expText = async (id) => (await one('select expires_at::text as e from public.tenants where id = $1', [id]))[0].e;
    const extendRpc = (who, id, days, expected, conn) => as(conn || c, who, 'select * from public.admin_extend_tenant($1, $2, $3)', [id, days, expected]);
    const sameExp = async (id, sql, params) => (await one('select (t.expires_at = ' + sql + ') as ok from public.tenants t where t.id = $1', [id].concat(params || [])))[0].ok;
    const eStart = await expText(A);
    rec('anon ៖ admin_extend_tenant ➜ permission denied', denied(await extendRpc(ANON, A, 1, eStart)));
    rec('សមាជិក A ៖ admin_extend_tenant (ពន្យារខ្លួនឯង) ➜ forbidden', raised(await extendRpc(WA, A, 30, eStart), 'forbidden'));
    rec('admin_extend_tenant ៖ ថ្ងៃ 0 · 3651 · null · expected null ➜ extend-invalid (ថ្ងៃផុតមិនប្រែ)',
        raised(await extendRpc(ADMIN, A, 0, eStart), 'extend-invalid') && raised(await extendRpc(ADMIN, A, 3651, eStart), 'extend-invalid')
        && raised(await extendRpc(ADMIN, A, null, eStart), 'extend-invalid') && raised(await extendRpc(ADMIN, A, 5, null), 'extend-invalid')
        && (await expText(A)) === eStart);
    rec('admin_extend_tenant ៖ tenant មិនមាន ➜ tenant-not-found', raised(await extendRpc(ADMIN, '00000000-0000-4000-8000-000000000000', 1, eStart), 'tenant-not-found'));
    const ext10 = await extendRpc(ADMIN, A, 10, eStart);
    rec('admin_extend_tenant លើហាងសកម្ម ➜ ចាស់ + ១០ ថ្ងៃពិតប្រាកដ (នាឡិកា DB)', !!ext10.rows && await sameExp(A, "$2::timestamptz + interval '10 days'", [eStart]), ext10);
    const eAfter10 = await expText(A);
    const staleExt = await extendRpc(ADMIN, A, 7, eStart);
    rec('ឧបករណ៍ ២ ពន្យារដោយជួរចាស់ (expected ខុស) ➜ tenant-changed · ថ្ងៃផុតមិនខ្លីវិញ', raised(staleExt, 'tenant-changed') && (await expText(A)) === eAfter10, staleExt);
    const cx1 = await connect('postgres', c.database);
    const cx2 = await connect('postgres', c.database);
    extra.push(cx1, cx2);
    await cx1.query('begin');
    await cx1.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: 'authenticated', sub: adminId, aud: 'authenticated', ...ADMIN.extra })]);
    await cx1.query('set local role authenticated');
    const ext365 = await cx1.query('select * from public.admin_extend_tenant($1, 365, $2)', [A, eAfter10]).then((r) => r.rows.length === 1, () => false);
    let ext7Done = false;
    const ext7P = extendRpc(ADMIN, A, 7, eAfter10, cx2).then((r) => { ext7Done = true; return r; });
    await new Promise((r) => setTimeout(r, 300));
    const ext7Blocked = !ext7Done;
    await cx1.query('commit');
    const ext7 = await ext7P;
    rec('ពន្យារដំណាលគ្នា +365 / +7 ពីជួរដដែល ➜ ទី ២ ចូលជាជួរ ហើយ tenant-changed · ចុងក្រោយ = ចាស់ + 365 ថ្ងៃ (មិនបាត់)',
        ext365 && ext7Blocked && raised(ext7, 'tenant-changed') && await sameExp(A, "$2::timestamptz + interval '365 days'", [eAfter10]), { ext365, ext7Blocked, ext7 });
    await c.query("update public.tenants set expires_at = now() - interval '3 days' where id = $1", [A]);
    const ext5 = await extendRpc(ADMIN, A, 5, await expText(A));
    rec('admin_extend_tenant លើហាងផុតកំណត់ ➜ ឥឡូវ + ៥ ថ្ងៃ (មិនមែនថ្ងៃផុតចាស់ + ៥)', !!ext5.rows
        && (await one("select abs(extract(epoch from (t.expires_at - (now() + interval '5 days')))) < 60 as ok from public.tenants t where t.id = $1", [A]))[0].ok, ext5);
    await c.query('update public.tenants set expires_at = $2 where id = $1', [A, future]);

    const invPending = await issue(ADMIN, A, 'member', 1, 24);
    const hPending = await hashOf(invPending.rows[0].code);
    await c.query("update public.tenants set expires_at = now() - interval '1 second' where id = $1", [A]);
    const uA5 = await makeAuthUser(c, 'late@u.zoe.test');
    rec('កូដនៅរស់ តែ tenant ផុតកំណត់ ➜ invite-invalid', raised(await finishReg(SERVICE, uA5, hPending, 'late'), 'invite-invalid'));
    rec('invite_is_usable ៖ tenant ផុតកំណត់ ➜ false', (await usable(SERVICE, hPending)) === false);
    await c.query('update public.tenants set expires_at = $2, revoked = true where id = $1', [A, future]);
    rec('invite_is_usable ៖ tenant revoke ➜ false', (await usable(SERVICE, hPending)) === false);
    rec('កូដនៅរស់ តែ tenant revoke ➜ invite-invalid', raised(await finishReg(SERVICE, uA5, hPending, 'late'), 'invite-invalid'));
    await c.query('update public.tenants set revoked = false where id = $1', [A]);
    rec('tenant សកម្មវិញ ➜ invite_is_usable ➜ true', (await usable(SERVICE, hPending)) === true);
    await c.query('update public.tenants set expires_at = $2 where id = $1', [A, future]);

    const issueReset = (who, username, hours) => as(c, who, 'select * from public.admin_issue_reset_code($1, $2)', [username, hours]);
    const claim = async (username, hash, token, client = c) => {
        const r = await as(client, SERVICE, 'select public.claim_reset_code($1, $2, $3) as id', [username, hash, token]);
        return r.rows ? r.rows[0].id : r;
    };
    const settle = async (username, hash, token, consumed) => {
        const r = await as(c, SERVICE, 'select public.settle_reset_code($1, $2, $3, $4) as ok', [username, hash, token, consumed]);
        return r.rows ? r.rows[0].ok : r;
    };
    const PROBE_CLAIM = '33333333-3333-4333-8333-333333333333';
    const resetUser = async (username, hash) => {
        const id = await claim(username, hash, PROBE_CLAIM);
        if (typeof id === 'string') await settle(username, hash, PROBE_CLAIM, false);
        return id;
    };
    const oldResetFns = await one("select to_regprocedure('public.reset_code_user(text, text)')::text as lookup, to_regprocedure('public.consume_reset_code(text, text)')::text as consume");
    rec('function reset ចាស់ (reset_code_user · consume_reset_code) ត្រូវ drop ➜ មានតែផ្លូវ claim/settle',
        oldResetFns.length === 1 && oldResetFns[0].lookup === null && oldResetFns[0].consume === null, oldResetFns);
    const resetHashOf = async (code) => inviteTs.resetCodeHash(inviteTs.normalizeInviteCode(code));
    rec('anon ៖ admin_issue_reset_code ➜ permission denied', denied(await issueReset(ANON, 'sokha', 24)));
    rec('admin_issue_reset_code ៖ username មិនមាន ➜ member-not-found', raised(await issueReset(ADMIN, 'nobody', 24), 'member-not-found'));
    rec('admin_issue_reset_code ៖ ម៉ោងលើស ១៦៨ ➜ reset-invalid', raised(await issueReset(ADMIN, 'sokha', 169), 'reset-invalid'));
    const rs1 = await issueReset(ADMIN, ' SoKha ', 24);
    rec('admin_issue_reset_code ៖ ទម្រង់ XXXX-XXXX-XXXX-XXXX-XXXX · username តូច/ចន្លោះ ➜ ដដែល', !!rs1.rows && INVITE_RE.test(rs1.rows[0].code), rs1);
    const rsCode1 = rs1.rows[0].code;
    const rsHash1 = await resetHashOf(rsCode1);
    const rsStored = await one('select code_hash from public.member_reset_codes');
    rec('កូដកំណត់ថ្មីមិនរក្សាជាអក្សរធម្មតា · ស្នាមភ្ជាប់ TS ↔ SQL (resetCodeHash)',
        rsStored.length === 1 && rsStored[0].code_hash === rsHash1 && !JSON.stringify(rsStored).includes(rsCode1.replace(/-/g, '')), { rsStored, rsHash1 });
    const sameAsInvite = await hashOf(rsCode1);
    rec('កូដកំណត់ថ្មី ≠ កូដអញ្ជើញ (prefix hash ផ្សេង) ➜ ប្រើជាកូដអញ្ជើញមិនបាន',
        sameAsInvite !== rsHash1 && (await usable(SERVICE, sameAsInvite)) === false);
    rec('សមាជិក A (ម្ចាស់គណនី) មិនឃើញកូដកំណត់ថ្មីដែលមានក្នុង DB · admin ឃើញ',
        ((await as(c, WA, 'select 1 from public.member_reset_codes')).rows || [1]).length === 0
        && ((await as(c, ADMIN, 'select 1 from public.member_reset_codes')).rows || []).length === 1);
    rec('claim ៖ username + កូដត្រូវ ➜ user id', (await resetUser('sokha', rsHash1)) === uA1);
    rec('claim ៖ កូដត្រូវ តែ username អ្នកដទៃ ➜ null', (await resetUser('dara', rsHash1)) === null);
    rec('claim ៖ hash មិនស្គាល់ ➜ null', (await resetUser('sokha', '0'.repeat(64))) === null);
    const rs2 = await issueReset(ADMIN, 'sokha', 24);
    const rsHash2 = await resetHashOf(rs2.rows[0].code);
    rec('ចេញកូដថ្មី ➜ កូដចាស់របស់សមាជិកនោះលែងប្រើបាន', (await resetUser('sokha', rsHash1)) === null && (await resetUser('sokha', rsHash2)) === uA1);
    const spendClaim = '44444444-4444-4444-8444-444444444444';
    rec('ស៊ីកូដ ៖ username ខុស ➜ មិនបានកក់ · កូដនៅប្រើបាន', (await claim('dara', rsHash2, spendClaim)) === null && (await resetUser('sokha', rsHash2)) === uA1);
    rec('ស៊ីកូដ ៖ កក់ ➜ settle true ➜ true', (await claim('sokha', rsHash2, spendClaim)) === uA1 && (await settle('sokha', rsHash2, spendClaim, true)) === true);
    rec('ស៊ីកូដ idempotent ៖ settle ម្តងទៀត (ការឆ្លើយបាត់) ➜ true', (await settle('sokha', rsHash2, spendClaim, true)) === true);
    rec('កូដដែលប្រើរួច ➜ claim ➜ null', (await resetUser('sokha', rsHash2)) === null);
    const rs3 = await issueReset(ADMIN, 'sokha', 1);
    const rsHash3 = await resetHashOf(rs3.rows[0].code);
    await c.query("update public.member_reset_codes set expires_at = now() - interval '1 second' where code_hash = $1", [rsHash3]);
    rec('កូដកំណត់ថ្មីផុតកំណត់ ➜ null', (await resetUser('sokha', rsHash3)) === null);

    const claimId = '11111111-1111-4111-8111-111111111111';
    const otherClaimId = '22222222-2222-4222-8222-222222222222';
    const newResetHash = async () => resetHashOf((await issueReset(ADMIN, 'sokha', 24)).rows[0].code);
    for (const who of [ANON, WA, ADMIN]) {
        rec(who.role + ' claim_reset_code ➜ permission denied', denied(await as(c, who,
            'select public.claim_reset_code($1, $2, $3)', ['sokha', rsHash3, claimId])));
        rec(who.role + ' settle_reset_code ➜ permission denied', denied(await as(c, who,
            'select public.settle_reset_code($1, $2, $3, true)', ['sokha', rsHash3, claimId])));
    }
    rec('claim ៖ កូដប្រើរួច/ផុតកំណត់ត្រូវបដិសេធ', (await claim('sokha', rsHash2, claimId)) === null
        && (await claim('sokha', rsHash3, claimId)) === null);
    const claimHash = await newResetHash();
    rec('claim ៖ username/hash ខុស ឬ claim ទទេត្រូវបដិសេធ', (await claim('dara', claimHash, claimId)) === null
        && (await claim('sokha', '0'.repeat(64), claimId)) === null && (await claim('sokha', claimHash, null)) === null);
    rec('claim ៖ កូដត្រូវបាន user id', (await claim('sokha', claimHash, claimId)) === uA1);
    rec('claim ៖ retry សំណើដដែលបាន user ដដែល; សំណើផ្សេងចាញ់', (await claim('sokha', claimHash, claimId)) === uA1
        && (await claim('sokha', claimHash, otherClaimId)) === null);
    rec('សំណើផ្សេងមិនរំលងការកក់ដែលកំពុងរង់ចាំ (កក់ · ស៊ី)', (await resetUser('sokha', claimHash)) === null
        && (await settle('sokha', claimHash, spendClaim, true)) === false);
    rec('settle ៖ username/hash/claim ខុស ឬទទេមិនអាចដោះការកក់',
        (await settle('dara', claimHash, claimId, false)) === false
        && (await settle('sokha', '0'.repeat(64), claimId, false)) === false
        && (await settle('sokha', claimHash, otherClaimId, false)) === false
        && (await settle('sokha', claimHash, null, false)) === false
        && (await settle('sokha', claimHash, claimId, null)) === false);
    rec('settle ៖ username/hash/claim ខុសមិនអាចស៊ីកូដ',
        (await settle('dara', claimHash, claimId, true)) === false
        && (await settle('sokha', '0'.repeat(64), claimId, true)) === false
        && (await settle('sokha', claimHash, otherClaimId, true)) === false);
    rec('release ៖ ដោះការកក់ខ្លួន; retry ក្រោយចម្លើយបាត់មិនស្ទួន',
        (await settle('sokha', claimHash, claimId, false)) === true
        && (await settle('sokha', claimHash, claimId, false)) === true
        && (await resetUser('sokha', claimHash)) === uA1);
    rec('កូដដែលដោះរួចទទួលសំណើថ្មី; release ចាស់មិនដោះការកក់ថ្មី',
        (await claim('sokha', claimHash, otherClaimId)) === uA1
        && (await settle('sokha', claimHash, claimId, false)) === false
        && (await claim('sokha', claimHash, claimId)) === null);
    rec('ការស៊ីកូដដោយម្ចាស់ claim មិនស្ទួន', (await settle('sokha', claimHash, otherClaimId, true)) === true
        && (await settle('sokha', claimHash, otherClaimId, true)) === true);
    rec('កូដស៊ីរួចមិនអាចដោះឬកក់វិញ (សូម្បី claim ដដែល)',
        (await settle('sokha', claimHash, otherClaimId, false)) === false
        && (await settle('sokha', claimHash, claimId, true)) === false
        && (await claim('sokha', claimHash, otherClaimId)) === null
        && (await resetUser('sokha', claimHash)) === null);
    const invalidatedHash = await newResetHash();
    await claim('sokha', invalidatedHash, claimId);
    const newerHash = await newResetHash();
    rec('admin ចេញកូដថ្មីបិទ claim ចាស់; release មិនធ្វើឱ្យកូដចាស់រស់វិញ',
        (await settle('sokha', invalidatedHash, claimId, false)) === false
        && (await claim('sokha', invalidatedHash, claimId)) === null
        && (await resetUser('sokha', invalidatedHash)) === null
        && (await claim('sokha', newerHash, otherClaimId)) === uA1);
    await c.query("update public.member_reset_codes set expires_at = now() - interval '1 second' where code_hash = $1", [newerHash]);
    rec('ផុតកំណត់បិទ retry claim; ម្ចាស់អាចបញ្ចប់ Auth ដែលឆ្លើយយឺត',
        (await claim('sokha', newerHash, otherClaimId)) === null
        && (await settle('sokha', newerHash, otherClaimId, true)) === true);

    const addSession = async (uid, n) => {
        for (let i = 0; i < n; i++) {
            const sid = (await one('insert into auth.sessions (id, user_id, created_at) values (gen_random_uuid(), $1, now()) returning id', [uid]))[0].id;
            await one("insert into auth.refresh_tokens (token, user_id, session_id, revoked, created_at) values (md5(random()::text), $1, $2, false, now())", [String(uid), sid]);
        }
    };
    await c.query('delete from auth.sessions where id = any($1::uuid[])', [[WA.extra.session_id, WB.extra.session_id]]);
    await addSession(uA1, 2);
    await addSession(uB1, 1);
    rec('revoke_user_sessions ៖ anon ➜ permission denied', denied(await as(c, ANON, 'select public.revoke_user_sessions($1)', [uA1])));
    rec('revoke_user_sessions ៖ authenticated (សូម្បីម្ចាស់ខ្លួន) ➜ permission denied', denied(await as(c, WA, 'select public.revoke_user_sessions($1)', [uB1])));
    const revoked = await as(c, SERVICE, 'select public.revoke_user_sessions($1) as n', [uA1]);
    const left = await one(`select (select count(*)::int from auth.sessions where user_id = $1) as a,
        (select count(*)::int from auth.refresh_tokens where user_id = $3) as ar,
        (select count(*)::int from auth.sessions where user_id = $2) as b,
        (select count(*)::int from auth.refresh_tokens where user_id = $4) as br`, [uA1, uB1, String(uA1), String(uB1)]);
    rec('revoke_user_sessions ៖ ផ្តាច់ session ២ របស់ A · refresh token ធ្លាក់តាម (cascade) · B មិនប៉ះ',
        !!revoked.rows && revoked.rows[0].n === 2 && left[0].a === 0 && left[0].ar === 0 && left[0].b === 1 && left[0].br === 1, { revoked, left });
    const liveSession = async (uid) => (await one('insert into auth.sessions (id, user_id, created_at) values (gen_random_uuid(), $1, now()) returning id', [uid]))[0].id;
    const SA = { role: 'authenticated', sub: uA1, extra: { session_id: await liveSession(uA1) } };
    const SB = { role: 'authenticated', sub: uB1, extra: { session_id: await liveSession(uB1) } };
    const codeOf = (r) => (r && r.error ? r.error.code : 'ok');
    const seqOf = async (t) => Number(((await one('select seq::text as seq from public.zoe_tenant_state where tenant_id = $1', [t]))[0] || { seq: '0' }).seq);
    const readAs = (who) => as(c, who, "select public.zoe_read('zoew_barcode_registry', null)");
    const sessionWrite = await as(c, SA, 'select public.zoe_write($1, $2::jsonb) as r', ['session_live_op_0001', JSON.stringify([{ k: 'set', p: ['zoew_barcode_registry', 'SESS1'], v: true }])]);
    rec('session ដែលនៅរស់ ៖ zoe_read · zoe_pull · zoe_write ឆ្លង', codeOf(await readAs(SA)) === 'ok' && codeOf(await as(c, SA, 'select public.zoe_pull(0, 10)')) === 'ok'
        && !!sessionWrite.rows && sessionWrite.rows[0].r.ok === true, sessionWrite);
    await c.query('alter table auth.sessions add column if not exists not_after timestamptz');
    await c.query("update auth.sessions set not_after=statement_timestamp()-interval '1 second' where id=$1", [SA.extra.session_id]);
    const expiredSession = [codeOf(await readAs(SA)), codeOf(await as(c, SA, 'select public.zoe_pull(0, 10)')),
        codeOf(await as(c, SA, 'select public.zoe_write($1, $2::jsonb)', ['session_expired_op_001', '[]'])), codeOf(await as(c, SA, 'select 1 from public.zoe_docs limit 1'))];
    rec('session not_after ផុតកំណត់ ៖ read · pull · write · RLS ត្រូវបដិសេធភ្លាម', expiredSession.every(code => code === 'PT401'), expiredSession);
    await c.query("update auth.sessions set not_after=statement_timestamp()+interval '1 day' where id=$1", [SA.extra.session_id]);
    rec('session not_after នៅអនាគត ៖ read បាន', codeOf(await readAs(SA)) === 'ok');
    const seqBeforeRevoke = await seqOf(A);
    const revokedLive = await as(c, SERVICE, 'select public.revoke_user_sessions($1) as n', [uA1]);
    rec('revoke_user_sessions ៖ ដក session ➜ seq ហាងឡើង ១ (realtime ប្រាប់ឧបករណ៍ឲ្យទាញភ្លាម)',
        !!revokedLive.rows && revokedLive.rows[0].n === 1 && (await seqOf(A)) === seqBeforeRevoke + 1, { revokedLive, seqBeforeRevoke });
    const afterRevoke = [codeOf(await readAs(SA)), codeOf(await as(c, SA, 'select public.zoe_pull(0, 10)')),
        codeOf(await as(c, SA, 'select public.zoe_write($1, $2::jsonb)', ['session_dead_op_0001', '[]'])), codeOf(await as(c, SA, 'select 1 from public.zoe_docs limit 1'))];
    rec('token ដែល session ត្រូវដក ៖ zoe_read · zoe_pull · zoe_write · SELECT zoe_docs ➜ PT401 (HTTP 401) ភ្លាម មិនរង់ចាំ token ផុតកំណត់',
        afterRevoke.every((x) => x === 'PT401'), afterRevoke);
    rec('session_id ខុសទម្រង់ ➜ PT401', codeOf(await readAs({ role: 'authenticated', sub: uA1, extra: { session_id: 'not-a-session' } })) === 'PT401');
    rec('ការដក session របស់ A មិនប៉ះ B · authenticated គ្មាន session_id ត្រូវបដិសេធ', codeOf(await readAs(SB)) === 'ok'
        && codeOf(await readAs({ ...WA, extra: {} })) === 'PT401');
    const borrowed = await as(c, { role: 'authenticated', sub: uA1, extra: { session_id: SB.extra.session_id } }, 'select public.zoe_pull(0, 10) as r');
    rec('token A ដែលមាន session រស់របស់ B ត្រូវបដិសេធ', codeOf(borrowed) === 'PT401', borrowed);
    const seqIdle = await seqOf(A);
    const revokedNone = await as(c, SERVICE, 'select public.revoke_user_sessions($1) as n', [uA1]);
    rec('revoke_user_sessions គ្មាន session ➜ seq មិនឡើង', !!revokedNone.rows && revokedNone.rows[0].n === 0 && (await seqOf(A)) === seqIdle, revokedNone);
    await c.query('delete from auth.users where id = $1', [uA3]);
    const gone = await one('select 1 from public.tenant_members where user_id = $1', [uA3]);
    rec('លុបគណនី auth ➜ សមាជិកភាពបាត់ (on delete cascade · ផ្លូវ rollback របស់ Edge Function)', gone.length === 0);

    const invRace = await issue(ADMIN, B, 'member', 1, 24);
    const hRace = await hashOf(invRace.rows[0].code);
    const r1 = await makeAuthUser(c, 'race1@u.zoe.test');
    const r2 = await makeAuthUser(c, 'race2@u.zoe.test');
    const c1 = await connect('postgres', c.database);
    const c2 = await connect('postgres', c.database);
    extra.push(c1, c2);
    await c1.query('begin');
    await c1.query("select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true)");
    await c1.query('set local role service_role');
    const first = await c1.query('select * from public.finish_registration($1, $2, $3)', [r1, hRace, 'race1'])
        .then((r) => r.rows.length === 1, () => false);
    const secondP = as(c2, SERVICE, 'select * from public.finish_registration($1, $2, $3)', [r2, hRace, 'race2']);
    await new Promise((r) => setTimeout(r, 300));
    await c1.query('commit');
    const second = await secondP;
    rec('ការប្រណាំង ២ ការតភ្ជាប់លើកូដ max_uses=1 ➜ ជោគជ័យតែ ១', first === true && raised(second, 'invite-invalid'), { first, second });
    const usedRace = (await one('select used_count from public.tenant_invites where code_hash = $1', [hRace]))[0].used_count;
    rec('ការប្រណាំង ➜ used_count = 1', usedRace === 1, usedRace);

    const invSame = await issue(ADMIN, B, 'member', 1, 24);
    const hSame = await hashOf(invSame.rows[0].code);
    const rSame = await makeAuthUser(c, 'samerace@u.zoe.test');
    await c1.query('begin');
    await c1.query("select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true)");
    await c1.query('set local role service_role');
    const sameFirst = await c1.query('select * from public.finish_registration($1, $2, $3)', [rSame, hSame, 'samerace']).then((r) => r.rows[0], () => null);
    let sameSecondDone = false;
    const sameSecondP = as(c2, SERVICE, 'select * from public.finish_registration($1, $2, $3)', [rSame, hSame, 'samerace']).then((r) => { sameSecondDone = true; return r; });
    await new Promise((r) => setTimeout(r, 300));
    const sameSecondBlocked = !sameSecondDone;
    await c1.query('commit');
    const sameSecond = await sameSecondP;
    rec('ការប្រណាំងអ្នកដដែល (retry ក្រោយពិដាន ខណៈការហៅទី ១ នៅរត់) លើកូដ max_uses=1 ➜ ទី ២ ចូលជាជួរ ហើយបានហាង/role ដដែល (មិនមែន invite-invalid ដែលនាំឲ្យលុបគណនី)',
        !!sameFirst && sameSecondBlocked && !!sameSecond.rows && sameSecond.rows[0].tenant_id === sameFirst.tenant_id && sameSecond.rows[0].role === sameFirst.role,
        { sameFirst, sameSecondBlocked, sameSecond });

    const resetRaceHash = await newResetHash();
    await c1.query('begin');
    await c1.query('set local role service_role');
    const resetFirst = await c1.query('select public.claim_reset_code($1, $2, $3) as id', ['sokha', resetRaceHash, claimId]);
    let resetSecondFinished = false;
    const resetSecondP = claim('sokha', resetRaceHash, otherClaimId, c2).then((value) => {
        resetSecondFinished = true;
        return value;
    });
    await new Promise((r) => setTimeout(r, 100));
    const resetSecondBlocked = !resetSecondFinished;
    await c1.query('commit');
    const resetSecond = await resetSecondP;
    rec('ការកក់ reset ដំណាលគ្នាចូលជាជួរ; សំណើតែមួយបាន user id',
        resetSecondBlocked && resetFirst.rows[0].id === uA1 && resetSecond === null, { resetSecondBlocked, resetSecond });
    rec('ចម្លើយ claim បាត់៖ retry ដោយ id ឈ្នះបាន user ដដែល', (await claim('sokha', resetRaceHash, claimId, c2)) === uA1);

    await c1.query('begin');
    await c1.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: 'authenticated', sub: ADMIN.sub, aud: 'authenticated', ...ADMIN.extra })]);
    await c1.query('set local role authenticated');
    const issueFirst = await c1.query('select * from public.admin_issue_reset_code($1, 24)', ['sokha']).then((r) => r.rows.length === 1, () => false);
    let issueSecondDone = false;
    const issueSecondP = as(c2, ADMIN, 'select * from public.admin_issue_reset_code($1, 24)', ['sokha']).then((r) => { issueSecondDone = true; return r; });
    await new Promise((r) => setTimeout(r, 300));
    const issueSecondBlocked = !issueSecondDone;
    await c1.query('commit');
    const issueSecond = await issueSecondP;
    const unusedReset = (await one('select count(*)::int as n from public.member_reset_codes where user_id = $1 and not used', [uA1]))[0].n;
    rec('admin_issue_reset_code ដំណាលគ្នា ២ ការតភ្ជាប់ ➜ ចូលជាជួរ · កូដនៅប្រើបានតែ ១ (កូដថ្មីបិទកូដចាស់)',
        issueFirst && !!issueSecond.rows && issueSecondBlocked && unusedReset === 1, { issueFirst, issueSecondBlocked, unusedReset, issueSecond });
}

const PURGE_EXEC_GRANT = 'grant execute on function private.zoe_purge_execute_v1(uuid, text, jsonb), private.zoe_purge_status_v1(uuid, text, jsonb),\n'
    + '    public.zoe_purge_execute_v1(uuid, text, jsonb), public.zoe_purge_status_v1(uuid, text, jsonb)\n    to authenticated;';
const PICKUP_RESET_EXEC_GRANT = 'grant execute on function private.zoe_pickup_reset_execute_v1(uuid, text, jsonb, text), private.zoe_pickup_reset_status_v1(uuid, text, jsonb, text),\n'
    + '    public.zoe_pickup_reset_execute_v1(uuid, text, jsonb, text), public.zoe_pickup_reset_status_v1(uuid, text, jsonb, text)\n    to authenticated;';
const DATA_SESSION_LOOKUP = `    if not exists (
        select 1 from auth.sessions s
        where s.id = v_sid::uuid and s.user_id = v_uid
            and ((to_jsonb(s) ->> 'not_after') is null
                or (to_jsonb(s) ->> 'not_after')::timestamptz > statement_timestamp())
    ) then
        raise exception 'session-revoked' using errcode = 'PT401';
    end if;
    return (
        select m.tenant_id`;

const SCAN_COMMIT_GRANT = 'grant execute on function private.zoe_scan_commit_v1(uuid, jsonb), public.zoe_scan_commit_v1(uuid, jsonb)\n    to authenticated;';
const SCAN_ITEM_REVOKE = 'revoke all on function private.zoe_scan_commit_item_v1(uuid, uuid, jsonb), private.zoe_barcode_source_guard_v1()\n    from public, anon, authenticated, service_role;';
const SCAN_COMMIT_TENANT = "    tenant := private.current_tenant_id();\n    if tenant is null then\n        raise exception 'forbidden' using errcode = '42501';\n"
    + "    elsif p_expected_tenant is null or tenant <> p_expected_tenant or member_tenant is distinct from tenant then\n        raise exception 'tenant-mismatch' using errcode = 'PT409';\n    end if;\n"
    + "    if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 100";
const BATCH_COMMIT_GRANT = 'grant execute on function private.zoe_batch_commit_v1(uuid, jsonb, text), public.zoe_scan_commit_v2(uuid, jsonb), public.zoe_pickup_cleanup_v1(uuid, jsonb)\n    to authenticated;';
const BATCH_COMMIT_TENANT = "    tenant := private.current_tenant_id();\n    if tenant is null then\n        raise exception 'forbidden' using errcode = '42501';\n"
    + "    elsif p_expected_tenant is null or tenant <> p_expected_tenant or member_tenant is distinct from tenant then\n        raise exception 'tenant-mismatch' using errcode = 'PT409';\n    end if;\n"
    + "    if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and (case";

const MUTATIONS = [
    ['pickup cleanup / scan v2 RPC អាចហៅដោយ anon', BATCH_COMMIT_GRANT, BATCH_COMMIT_GRANT.replace('to authenticated;', 'to authenticated, anon;')],
    ['pickup cleanup / scan v2 RPC អាចហៅដោយ service_role', BATCH_COMMIT_GRANT, BATCH_COMMIT_GRANT.replace('to authenticated;', 'to authenticated, service_role;')],
    ['pickup cleanup item helper អាចហៅដោយ authenticated', BATCH_COMMIT_GRANT,
        BATCH_COMMIT_GRANT + '\ngrant execute on function private.zoe_pickup_cleanup_item_v1(uuid, uuid, jsonb) to authenticated;'],
    ['sign helper អាចហៅដោយ authenticated', BATCH_COMMIT_GRANT,
        BATCH_COMMIT_GRANT + '\ngrant execute on function private.zoe_scan_sign_v1(uuid, jsonb, bigint, boolean) to authenticated;'],
    ['public.zoe_pickup_cleanup_v1 ជា SECURITY DEFINER', "language sql volatile security invoker set search_path = ''\nas $$\n    select private.zoe_batch_commit_v1(p_expected_tenant, p_items, 'pickup')",
        "language sql volatile security definer set search_path = ''\nas $$\n    select private.zoe_batch_commit_v1(p_expected_tenant, p_items, 'pickup')"],
    ['batch commit មិនពិនិត្យ tenant ដែលរំពឹង', BATCH_COMMIT_TENANT, BATCH_COMMIT_TENANT.replace('p_expected_tenant is null or tenant <> p_expected_tenant or ', '')],
    ['batch commit យក tenant ពីសមាជិកភាព (រំលង session សកម្ម)', BATCH_COMMIT_TENANT, BATCH_COMMIT_TENANT.replace('tenant := private.current_tenant_id();', 'tenant := member_tenant;')],
    ['scan commit RPC អាចហៅដោយ anon', SCAN_COMMIT_GRANT, SCAN_COMMIT_GRANT.replace('to authenticated;', 'to authenticated, anon;')],
    ['scan commit RPC អាចហៅដោយ service_role', SCAN_COMMIT_GRANT, SCAN_COMMIT_GRANT.replace('to authenticated;', 'to authenticated, service_role;')],
    ['scan commit item helper អាចហៅដោយ authenticated', SCAN_ITEM_REVOKE,
        SCAN_ITEM_REVOKE + '\ngrant execute on function private.zoe_scan_commit_item_v1(uuid, uuid, jsonb) to authenticated;'],
    ['broadcast trigger អាចហៅដោយ authenticated', SCAN_COMMIT_GRANT,
        SCAN_COMMIT_GRANT + '\ngrant execute on function private.zoe_broadcast_seq() to authenticated;'],
    ['public.zoe_scan_commit_v1 ជា SECURITY DEFINER', "language sql volatile security invoker set search_path = ''\nas $$\n    select private.zoe_scan_commit_v1(",
        "language sql volatile security definer set search_path = ''\nas $$\n    select private.zoe_scan_commit_v1("],
    ['scan commit មិនពិនិត្យ tenant ដែលរំពឹង', SCAN_COMMIT_TENANT, SCAN_COMMIT_TENANT.replace('p_expected_tenant is null or tenant <> p_expected_tenant or ', '')],
    ['scan commit យក tenant ពីសមាជិកភាព (រំលង session សកម្ម)', SCAN_COMMIT_TENANT, SCAN_COMMIT_TENANT.replace('tenant := private.current_tenant_id();', 'tenant := member_tenant;')],
    ['restore terminal predicate ឲ្យ authenticated ហៅបាន',
        'revoke all on function private.zoe_restore_terminal_business_v1(jsonb,jsonb,text) from public,anon,authenticated,service_role;',
        'revoke all on function private.zoe_restore_terminal_business_v1(jsonb,jsonb,text) from public,anon,authenticated,service_role; grant execute on function private.zoe_restore_terminal_business_v1(jsonb,jsonb,text) to authenticated;'],
    ['protocol ACL column-only grant', 'revoke all on private.registration_protocol from public, anon, authenticated, service_role;',
        'revoke all on private.registration_protocol from public, anon, authenticated, service_role; grant update (accepting) on private.registration_protocol to authenticated;'],
    ['protocol ACL service-role grant', 'revoke all on private.registration_protocol from public, anon, authenticated, service_role;',
        'revoke all on private.registration_protocol from public, anon, authenticated, service_role; grant update on private.registration_protocol to service_role;'],
    ['protocol ACL column default enabled', 'accepting boolean not null default false', 'accepting boolean not null default true'],

    ['protocol ACL combined regression', 'revoke all on private.registration_protocol from public, anon, authenticated, service_role;',
        'revoke all on private.registration_protocol from public, anon, authenticated, service_role; grant select, update (accepting) on private.registration_protocol to authenticated; create policy protocol_read on private.registration_protocol for select to authenticated using(true); create policy protocol_write on private.registration_protocol for update to authenticated using(true) with check(true);'],
    ['protocol ACL public grant', 'revoke all on private.registration_protocol from public, anon, authenticated, service_role;',
        'revoke all on private.registration_protocol from public, anon, authenticated, service_role; grant select on private.registration_protocol to public;'],
    ['protocol ACL permissive policy', 'alter table private.registration_protocol enable row level security;',
        'alter table private.registration_protocol enable row level security; create policy protocol_read on private.registration_protocol for select to authenticated using(true);'],
    ['protocol ACL disabled RLS', 'alter table private.registration_protocol enable row level security;',
        'alter table private.registration_protocol disable row level security;'],
    ['protocol ACL enabled by default', 'values(true, 1, false);', 'values(true, 1, true);'],

    ['F09 Reset RPC អាចហៅដោយ anon', PICKUP_RESET_EXEC_GRANT, PICKUP_RESET_EXEC_GRANT.replace('to authenticated;', 'to authenticated, anon;')],
    ['F09 Reset RPC អាចហៅដោយ service_role', PICKUP_RESET_EXEC_GRANT, PICKUP_RESET_EXEC_GRANT.replace('to authenticated;', 'to authenticated, service_role;')],
    ['F09 text helper អាចហៅដោយ authenticated', PICKUP_RESET_EXEC_GRANT,
        PICKUP_RESET_EXEC_GRANT + '\ngrant execute on function private.zoe_pickup_reset_text_v1(jsonb) to authenticated;'],
    ['F09 receipt helper អាចហៅដោយ authenticated', PICKUP_RESET_EXEC_GRANT,
        PICKUP_RESET_EXEC_GRANT + '\ngrant execute on function private.zoe_pickup_reset_receipt_v1(jsonb) to authenticated;'],
    ['F09 intent helper អាចហៅដោយ authenticated', PICKUP_RESET_EXEC_GRANT,
        PICKUP_RESET_EXEC_GRANT + '\ngrant execute on function private.zoe_pickup_reset_intent_v1(uuid, uuid, text, jsonb, text) to authenticated;'],
    ['F03 purge RPC អាចហៅដោយ anon', PURGE_EXEC_GRANT, PURGE_EXEC_GRANT.replace('to authenticated;', 'to authenticated, anon;')],
    ['F03 implementation helper អាចហៅដោយ authenticated', PURGE_EXEC_GRANT,
        PURGE_EXEC_GRANT + '\ngrant execute on function private.zoe_purge_source_v1(uuid, jsonb) to authenticated;'],
    ['Platform Admin ទទួល session របស់ UID ផ្សេង', `where s.id = v_sid::uuid and s.user_id = v_uid
            and ((to_jsonb(s) ->> 'not_after') is null
                or (to_jsonb(s) ->> 'not_after')::timestamptz > statement_timestamp())
    ) then
        raise exception 'session-revoked' using errcode = 'PT401';
    end if;
    return true;`, `where s.id = v_sid::uuid
            and ((to_jsonb(s) ->> 'not_after') is null
                or (to_jsonb(s) ->> 'not_after')::timestamptz > statement_timestamp())
    ) then
        raise exception 'session-revoked' using errcode = 'PT401';
    end if;
    return true;`],
    ['zoe_write_v2 អាចហៅដោយ anon', 'grant execute on function private.zoe_write_v2(uuid, text, jsonb), public.zoe_write_v2(uuid, text, jsonb)\n    to authenticated;',
        'grant execute on function private.zoe_write_v2(uuid, text, jsonb), public.zoe_write_v2(uuid, text, jsonb)\n    to authenticated, anon;'],
    ['public.zoe_write_v2 ជា SECURITY DEFINER', "language sql volatile security invoker set search_path = ''\nas $$\n    select private.zoe_write_v2(",
        "language sql volatile security definer set search_path = ''\nas $$\n    select private.zoe_write_v2("],
    ['session ដែលដករួចនៅប្រើបាន', DATA_SESSION_LOOKUP, DATA_SESSION_LOOKUP.replace('if not exists (', 'if false and not exists (')],
    ['session របស់គណនីផ្សេងនៅប្រើបាន', DATA_SESSION_LOOKUP, DATA_SESSION_LOOKUP.replace(' and s.user_id = v_uid', '')],
    ['session not_after ផុតកំណត់នៅប្រើបាន', DATA_SESSION_LOOKUP, DATA_SESSION_LOOKUP.replace("            and ((to_jsonb(s) ->> 'not_after') is null\n                or (to_jsonb(s) ->> 'not_after')::timestamptz > statement_timestamp())\n", '')],
    ['revoke_user_sessions មិនប្រាប់ឧបករណ៍ (seq មិនឡើង)', 'update public.zoe_tenant_state s set seq = s.seq + 1\n        where s.tenant_id in (select m.tenant_id from public.tenant_members m where m.user_id = p_user_id);', 'perform 1;'],
    ['បិទ RLS លើ tenant_members', 'alter table public.tenant_members enable row level security;', ''],
    ['policy tenants ➜ using (true)', "using (id = (select private.current_tenant_id()) or (select private.is_platform_admin()));", 'using (true);'],
    ['policy tenant_members ➜ using (true)', 'using (user_id = (select auth.uid()) or (select private.is_platform_admin()));', 'using (true);'],
    ['revoke តារាងពី public តែប៉ុណ្ណោះ (anon រក្សា grant លំនាំដើម)',
        'revoke all on table public.tenants, public.tenant_members, public.tenant_invites, public.member_reset_codes, public.platform_admins\n    from public, anon, authenticated, service_role;',
        'revoke all on table public.tenants, public.tenant_members, public.tenant_invites, public.member_reset_codes, public.platform_admins\n    from public;'],
    ['grant insert tenants ឲ្យ authenticated', 'create function private.is_platform_admin()',
        'grant insert on public.tenants to authenticated;\ncreate function private.is_platform_admin()'],
    ['tenant_row_active មិនពិនិត្យ revoked', 'select not t.revoked and t.expires_at > now()', 'select t.expires_at > now()'],
    ['tenant_row_active មិនពិនិត្យថ្ងៃផុតកំណត់', 'select not t.revoked and t.expires_at > now()', 'select not t.revoked'],
    ['current_tenant_id មិនពិនិត្យ tenant សកម្ម', '        where m.user_id = v_uid and private.tenant_row_active(t)\n    );', '        where m.user_id = v_uid\n    );'],
    ['invite_row_usable មិនពិនិត្យ revoked', 'select not i.revoked and i.used_count', 'select i.used_count'],
    ['invite_row_usable មិនពិនិត្យ max_uses', 'and i.used_count < i.max_uses and', 'and'],
    ['invite_row_usable មិនពិនិត្យថ្ងៃផុតរបស់កូដ', 'and i.expires_at > now() and private.tenant_row_active(t)', 'and private.tenant_row_active(t)'],
    ['invite_row_usable មិនពិនិត្យ tenant', 'i.expires_at > now() and private.tenant_row_active(t)', 'i.expires_at > now()'],
    ['finish_registration មិនហៅ invite_row_usable',
        "        and private.invite_row_usable(i, t)\n    returning i.tenant_id, i.role into invite_tenant, invite_role;\n    if invite_tenant is null then\n        raise exception 'invite-invalid' using errcode = 'P0001';\n    end if;\n    insert into public.tenant_members (user_id, tenant_id, username, role, invite_code_hash)",
        "    returning i.tenant_id, i.role into invite_tenant, invite_role;\n    if invite_tenant is null then\n        raise exception 'invite-invalid' using errcode = 'P0001';\n    end if;\n    insert into public.tenant_members (user_id, tenant_id, username, role, invite_code_hash)"],
    ['finish_registration លែង idempotent', '    if found then\n        if not exists (\n            select 1 from public.tenant_invites i', '    if false then\n        if not exists (\n            select 1 from public.tenant_invites i'],
    ['finish_registration (សមាជិកមានរួច) មិនពិនិត្យហាងរបស់កូដ', 'where i.code_hash = p_code_hash and i.tenant_id = invite_tenant and i.role = invite_role',
        'where i.code_hash = p_code_hash and i.role = invite_role'],
    ['finish_registration (សមាជិកមានរួច) មិនពិនិត្យ role របស់កូដ', 'where i.code_hash = p_code_hash and i.tenant_id = invite_tenant and i.role = invite_role',
        'where i.code_hash = p_code_hash and i.tenant_id = invite_tenant'],
    ['finish_registration មិនកត់ invite_code_hash', 'values (p_user_id, invite_tenant, p_username, invite_role, p_code_hash);',
        'values (p_user_id, invite_tenant, p_username, invite_role, null);'],
    ['spent_invite_member មិនពិនិត្យ hash កូដលើសមាជិក', '    join public.tenant_members m on m.invite_code_hash = i.code_hash\n',
        '    join public.tenant_members m on m.tenant_id = i.tenant_id\n'],
    ['spent_invite_member មិនពិនិត្យ username', '        and m.username = p_username\n        and m.tenant_id = i.tenant_id\n', '        and m.tenant_id = i.tenant_id\n'],
    ['spent_invite_member មិនពិនិត្យហាងរបស់សមាជិក', '        and m.tenant_id = i.tenant_id\n        and m.role = i.role\n', '        and m.role = i.role\n'],
    ['spent_invite_member មិនពិនិត្យ role', '        and m.role = i.role\n        and not i.revoked\n', '        and not i.revoked\n'],
    ['spent_invite_member ទទួលកូដ revoke', '        and not i.revoked\n        and (i.used_count >= i.max_uses', '        and (i.used_count >= i.max_uses'],
    ['spent_invite_member ទទួលកូដនៅប្រើបាន', '        and (i.used_count >= i.max_uses or i.expires_at <= now())\n', ''],
    ['spent_invite_member មិនពិនិត្យហាងសកម្ម', '        and (i.used_count >= i.max_uses or i.expires_at <= now())\n        and private.tenant_row_active(t)\n$$;',
        '        and (i.used_count >= i.max_uses or i.expires_at <= now())\n$$;'],
    ['spent_invite_member ឲ្យ authenticated ហៅបាន', 'grant execute on function public.spent_invite_member(text, text) to service_role;',
        'grant execute on function public.spent_invite_member(text, text) to service_role, authenticated;'],
    ['registration_diagnose_v1 មិនពិនិត្យ username', "        when exists (select 1 from public.tenant_members m where m.username = p_username) then 'username-taken'\n", ''],
    ['registration_diagnose_v1 ចាត់ទុកគណនីដែលបង្កើតដោយកូដដដែលជា username-taken',
        "        when exists (\n            select 1 from public.tenant_members m\n            where m.username = p_username and m.invite_code_hash is not distinct from p_code_hash\n        ) then 'unknown'\n", ''],
    ['registration_diagnose_v1 មិនពិនិត្យកូដ', "        when not exists (\n            select 1 from public.tenant_invites i\n            join public.tenants t on t.id = i.tenant_id\n            where i.code_hash = p_code_hash and private.invite_row_usable(i, t)\n        ) then 'invite-invalid'\n", ''],
    ['registration_diagnose_v1 ទទួល input ខុសទម្រង់', "        when p_code_hash is null or p_code_hash !~ '^[0-9a-f]{64}$'\n            or p_username is null or p_username !~ '^[a-z0-9_.]{3,32}$' then 'unknown'\n", ''],
    ['registration_diagnose_v1 ឲ្យ authenticated ហៅបាន', 'grant execute on function public.registration_diagnose_v1(text, text) to service_role;',
        'grant execute on function public.registration_diagnose_v1(text, text) to service_role, authenticated;'],
    ['registration_diagnose_v1 មិនមែន security definer', "language sql stable security definer set search_path = ''\nas $$\n    select case",
        "language sql stable set search_path = ''\nas $$\n    select case"],
    ['revoke_user_sessions លុប session ទាំងអស់', 'delete from auth.sessions s where s.user_id = p_user_id;\n    get diagnostics removed = row_count;\n    if removed > 0 then', 'delete from auth.sessions s;\n    get diagnostics removed = row_count;\n    if removed > 0 then'],
    ['invite_is_usable មិនហៅ invite_row_usable', 'where i.code_hash = p_code_hash and private.invite_row_usable(i, t)\n    )',
        'where i.code_hash = p_code_hash\n    )'],
    ['finish_registration ឲ្យ authenticated ហៅបាន', 'grant execute on function public.finish_registration(uuid, text, text) to service_role;',
        'grant execute on function public.finish_registration(uuid, text, text) to service_role, authenticated;'],
    ['finish_registration មិនពិនិត្យ email ↔ username',
        "        where u.id = p_user_id\n            and lower(split_part(u.email, '@', 1)) = p_username", '        where u.id = p_user_id'],
    ['admin_issue_invite គ្មានច្រកទ្វារ admin',
        "    if not private.is_platform_admin() then\n        raise exception 'forbidden' using errcode = '42501';\n    end if;\n    if p_role is null",
        '    if p_role is null'],
    ['admin_issue_invite ចេញកូដលើ tenant អសកម្ម', 'where t.id = p_tenant_id and private.tenant_row_active(t)', 'where t.id = p_tenant_id'],
    ['my_account បាត់ search_path', "    status text\n)\nlanguage plpgsql stable security definer set search_path = ''", '    status text\n)\nlanguage plpgsql stable security definer'],
    ['new_invite_code ប្រើ byte ថេរ (version របស់ uuid)', 'array[0, 1, 2, 3, 4, 5, 7, 8,', 'array[0, 1, 2, 3, 4, 5, 6, 8,'],
    ['new_invite_code ប្រើតែ ៤ bit', '(get_byte(raw, positions[i]) & 31)', '(get_byte(raw, positions[i]) & 15)'],
    ['username លែង unique', "    username text not null unique check (username ~", "    username text not null check (username ~"],
    ['function reset ចាស់ (reset_code_user) មិន drop', 'drop function if exists public.reset_code_user(text, text);\n', ''],
    ['function reset ចាស់ (consume_reset_code) មិន drop', 'drop function if exists public.consume_reset_code(text, text);\n', ''],
    ['claim ទទួល request id ទទេ', '    if p_claim_id is null then return null; end if;\n', ''],
    ['claim រំលងម្ចាស់ការកក់', '        and (r.claim_id is null or r.claim_id = p_claim_id)\n', ''],
    ['claim ទទួលកូដប្រើរួច', '        and not r.used and r.expires_at > now()\n        and (r.claim_id is null',
        '        and r.expires_at > now()\n        and (r.claim_id is null'],
    ['claim ទទួលកូដផុតកំណត់', '        and not r.used and r.expires_at > now()\n        and (r.claim_id is null',
        '        and not r.used\n        and (r.claim_id is null'],
    ['settle ស៊ីកូដនៃ claim ផ្សេង', 'and m.username = p_username and r.claim_id = p_claim_id;', 'and m.username = p_username;'],
    ['release ដោះ claim ផ្សេង', '            and (r.claim_id = p_claim_id or r.claim_id is null);', ';'],
    ['release ទទួលកូដប្រើរួច/បិទដោយ admin', '            and m.username = p_username and not r.used\n', '            and m.username = p_username\n'],
    ['claim/settle ផ្តល់សិទ្ធិដល់ authenticated', 'public.reset_code_user(text, text), public.consume_reset_code(text, text)\n    to service_role;',
        'public.reset_code_user(text, text), public.consume_reset_code(text, text)\n    to service_role, authenticated;'],
    ['admin_issue_reset_code មិនបិទកូដចាស់', '    update public.member_reset_codes r set used = true where r.user_id = member_id and r.used = false;\n', ''],
    ['admin_issue_reset_code គ្មានច្រកទ្វារ admin',
        "    if not (select private.is_platform_admin()) then\n        raise exception 'forbidden' using errcode = '42501';\n    end if;\n    if p_valid_hours is null",
        '    if p_valid_hours is null'],
    ['admin_issue_reset_code មិនចាក់សោជួរសមាជិក (ចេញកូដដំណាលគ្នា ➜ កូដ ២)', '    where m.username = lower(btrim(p_username))\n    for update;\n',
        '    where m.username = lower(btrim(p_username));\n'],
    ['finish_registration មិនចាក់សោកូដមុនពិនិត្យសមាជិកភាព (retry ដំណាលគ្នា ➜ invite-invalid ➜ លុបគណនី)',
        '    perform 1 from public.tenant_invites i where i.code_hash = p_code_hash for update;\n', ''],
    ['index FK created_by របស់ tenant_invites បាត់', 'create index if not exists tenant_invites_created_by_idx on public.tenant_invites (created_by);\n', ''],
    ['index FK invite_code_hash របស់ tenant_members បាត់', 'create index if not exists tenant_members_invite_code_hash_idx on public.tenant_members (invite_code_hash);\n', ''],
    ['admin_extend_tenant គ្មាន CAS (ជួរចាស់សរសេរជាន់)', ' and t.expires_at = p_expected_expires_at\n', '\n'],
    ['admin_extend_tenant គ្មានច្រកទ្វារ admin',
        "    if not (select private.is_platform_admin()) then\n        raise exception 'forbidden' using errcode = '42501';\n    end if;\n    if p_days is null",
        '    if p_days is null'],
    ['admin_extend_tenant ពន្យារពីឥឡូវជានិច្ច', 'greatest(t.expires_at, now()) + make_interval(days => p_days)', 'now() + make_interval(days => p_days)'],
    ['admin_extend_tenant ពន្យារពីថ្ងៃផុតចាស់ជានិច្ច', 'greatest(t.expires_at, now()) + make_interval(days => p_days)', 't.expires_at + make_interval(days => p_days)'],
    ['admin_extend_tenant ទទួលថ្ងៃលើស ៣៦៥០', 'p_days not between 1 and 3650', 'p_days not between 1 and 100000'],
    ['admin_extend_tenant ជួរចាស់ ➜ tenant-not-found (លាក់ការប្រណាំង)',
        "        if exists (select 1 from public.tenants t where t.id = p_tenant_id) then\n            raise exception 'tenant-changed' using errcode = 'P0001';\n        end if;\n", ''],
    ['admin_extend_tenant ឲ្យ anon ហៅបាន', 'public.admin_extend_tenant(uuid, integer, timestamptz)\n    to authenticated;',
        'public.admin_extend_tenant(uuid, integer, timestamptz)\n    to authenticated, anon;'],
    ['reset hash ប្រើ prefix ដូចកូដអញ្ជើញ', "convert_to('zoe-reset:' ||", "convert_to('zoe-invite:' ||"],
    ['policy member_reset_codes ➜ using (true)', 'create policy member_reset_codes_select on public.member_reset_codes for select to authenticated\n    using ((select private.is_platform_admin()));',
        'create policy member_reset_codes_select on public.member_reset_codes for select to authenticated\n    using (true);'],
    ['private.new_invite_code អាចហៅដោយ PUBLIC', 'private.invite_code_hash(text), private.reset_code_hash(text), private.new_invite_code()\n    from public;',
        'private.invite_code_hash(text), private.reset_code_hash(text)\n    from public;'],
    ['anon ទទួល USAGE លើ private', 'grant usage on schema private to authenticated;', 'grant usage on schema private to authenticated, anon;'],
    ['policy platform_admins ឃើញទាំងអស់', 'using (user_id = (select auth.uid()));', 'using (true);'],
    ['public.my_account ជា SECURITY DEFINER (Supabase linter 0029)', "language sql stable security invoker set search_path = ''\nas $$\n    select a.username",
        "language sql stable security definer set search_path = ''\nas $$\n    select a.username"],
    ['public.zoe_write ជា SECURITY DEFINER (Supabase linter 0029)', "language sql volatile security invoker set search_path = ''\nas $$\n    select private.zoe_write(",
        "language sql volatile security definer set search_path = ''\nas $$\n    select private.zoe_write("],
    ['private.zoe_write អាចហៅដោយ anon', '    private.zoe_write(text, jsonb)\n    to authenticated;', '    private.zoe_write(text, jsonb)\n    to authenticated, anon;'],
    ['public.zoe_write អាចហៅដោយ anon (linter 0028)', '    public.zoe_write(text, jsonb)\n    to authenticated;', '    public.zoe_write(text, jsonb)\n    to authenticated, anon;'],
    ['audit identity sequence រក្សា default grant ALL ដល់ API',
        'revoke all on sequence public.zoe_business_audit_archive_seq_seq from public,anon,authenticated,service_role;', ''],
    ['audit archive RPCs ឲ្យ authenticated ហៅបាន',
        'grant execute on function public.zoe_admin_audit_tenants(uuid,integer),public.zoe_admin_audit_export(uuid,bigint,bigint,integer,integer),public.zoe_admin_audit_restore(uuid,uuid,jsonb) to service_role;',
        'grant execute on function public.zoe_admin_audit_tenants(uuid,integer),public.zoe_admin_audit_export(uuid,bigint,bigint,integer,integer),public.zoe_admin_audit_restore(uuid,uuid,jsonb) to service_role,authenticated;'],
    ['audit archive RLS ឆ្លងសាខា using true',
        'create policy zoe_business_audit_read on public.zoe_business_audit for select to authenticated\n    using (tenant_id = (select private.current_tenant_id()));',
        'create policy zoe_business_audit_read on public.zoe_business_audit for select to authenticated using (true);'],
    ['audit archive helper ទទួល default PUBLIC execute',
        'revoke all on function private.zoe_audit_archive_summary_v1(jsonb) from public,anon,authenticated,service_role;', ''],
    ['zoe_admin_export ឲ្យ authenticated ហៅបាន', 'grant execute on function public.zoe_admin_export(uuid, bigint, text, text, bigint, integer, integer) to service_role;',
        'grant execute on function public.zoe_admin_export(uuid, bigint, text, text, bigint, integer, integer) to service_role, authenticated;'],
    ['zoe_admin_tenants ឲ្យ anon ហៅបាន', 'grant execute on function public.zoe_admin_tenants(uuid, integer) to service_role;',
        'grant execute on function public.zoe_admin_tenants(uuid, integer) to service_role, anon;'],
    ['policy member_devices ➜ using (true) (សមាជិកឃើញឧបករណ៍គ្រប់ហាង)', 'create policy member_devices_select on public.member_devices for select to authenticated\n    using ((select private.is_platform_admin()));',
        'create policy member_devices_select on public.member_devices for select to authenticated\n    using (true);'],
    ['note_my_device យកហាងពី client មិនមែនពី auth.uid()', '    v_tenant := private.current_tenant_id();\n',
        "    v_tenant := (select t.id from public.tenants t order by t.created_at limit 1);\n"],
    ['note_my_device ទទួលហាងបិទ', "    if v_tenant is null then\n        raise exception 'shop-inactive' using errcode = '42501';\n    end if;\n    if v_serial", '    if v_serial'],
    ['member_devices គ្មានពិដានក្នុងមួយហាង', '        order by x.last_seen desc, x.serial offset 30', '        order by x.last_seen desc, x.serial offset 300'],
    ['note_my_device គ្មានសោក្នុងមួយហាង (សញ្ញាព្រមគ្នា ➜ deadlock · លុបឧបករណ៍រស់)', "    perform pg_advisory_xact_lock(hashtextextended('zoe_member_devices:' || v_tenant::text, 0));\n", ''],
    ['note_my_device សរសេររាល់ការហៅ (គ្មានគម្លាត ៤ នាទី)', "            or d.last_seen < now() - interval '4 minutes';", "            or true;"],
    ['note_my_device សញ្ញា «នៅប្រើ» ធ្វើបច្ចុប្បន្នភាពតែ ១ ម៉ោងម្តង', "            or d.last_seen < now() - interval '4 minutes';", "            or d.last_seen < now() - interval '1 hour';"],
    ['note_my_device ឲ្យ anon ហៅបាន', 'private.note_my_device(text, text, text), public.note_my_device(text, text, text)\n    to authenticated;',
        'private.note_my_device(text, text, text), public.note_my_device(text, text, text)\n    to authenticated, anon;'],
    ['set_my_shop_device_label មិនកំណត់ហាង (ដាក់ឈ្មោះទូរស័ព្ទហាងគេបាន)', '    where d.tenant_id = v_tenant\n        and substr(', '    where substr('],
    ['set_my_shop_device_label ឲ្យ anon ហៅបាន', 'private.set_my_shop_device_label(text, text), public.set_my_shop_device_label(text, text)\n    to authenticated;',
        'private.set_my_shop_device_label(text, text), public.set_my_shop_device_label(text, text)\n    to authenticated, anon;'],
    ['set_my_shop_device_label ទទួលឈ្មោះគ្មានដែនកំណត់', "or char_length(v_label) > 40 or", 'or'],
    ['zoe_admin_export · zoe_admin_tenants គ្មាន revoke (grant លំនាំដើម ➜ PUBLIC)',
        'revoke all on function public.zoe_admin_tenants(uuid, integer), public.zoe_admin_export(uuid, bigint, text, text, bigint, integer, integer)\n    from public, anon, authenticated, service_role;\n',
        '']
];

async function main() {
    const invitePath = path.join(ROOT, 'supabase', 'functions', '_shared', 'invite-code.ts');
    inviteTs = fs.existsSync(invitePath) ? await import(pathToFileURL(invitePath).href) : null;
    ok('ផ្ទុក supabase/functions/_shared/invite-code.ts (Node type stripping)',
        !!inviteTs && typeof inviteTs.normalizeInviteCode === 'function' && typeof inviteTs.inviteCodeHash === 'function'
        && typeof inviteTs.resetCodeHash === 'function');
    if (!inviteTs) { finish(); return; }

    const t0 = Date.now();
    await H.start();
    console.log('  (Postgres ' + H.pgBin.version.replace(/^postgres \(PostgreSQL\) /, '') + ' · ' + (Date.now() - t0) + 'ms)');

    for (const mode of ['default-grants', 'no-default-grants']) {
        console.log('\n── ២. របៀប ' + (mode === 'default-grants'
            ? '(ក) grant លំនាំដើមបើក — anon/authenticated ទទួល ALL លើតារាងថ្មី (ករណីអាក្រក់)'
            : '(ខ) grant លំនាំដើមបិទ — grant ច្បាស់លាស់របស់ migration ត្រូវគ្រប់គ្រាន់') + ' ──');
        const { results } = await suite(mode, migrationSql, false);
        for (const r of results) ok(r.label, r.pass, r.pass ? undefined : r.detail);
        ok('របៀប ' + mode + ' ៖ ការអះអាង >= ៨០ (ឃើញ ' + results.length + ')', results.length >= 80, results.length);
    }

    console.log('\n── ៣. mutation លើ migration ពិត ➜ អ្នកយាមត្រូវក្រហម (database គំរូ · ស្របគ្នា ' + MUTATION_JOBS + ') ──');
    ok('mutation >= ១៥ (មាន ' + MUTATIONS.length + ')', MUTATIONS.length >= 15);
    const plans = MUTATIONS.map(([label, from, to]) => ({ label, live: liveMutation(from, to) }));
    const t1 = Date.now();
    const templates = await prefixTemplates(plans.filter((p) => p.live.hits === 1).map((p) => p.live.at));
    const control = await suite('default-grants', 'select 1', false, templates.get(migrationTexts.length));
    const controlFailed = control.results.filter((r) => !r.pass).map((r) => r.label);
    ok('control ៖ database គំរូចុងក្រោយ (migration ' + migrationTexts.length + ' ជាផ្នែកៗ · ទីតាំងកាត់ ' + templates.size + ') ➜ suite ទាំងមូលបៃតង (' + control.results.length + ')',
        control.applied && controlFailed.length === 0 && control.results.length >= 80, controlFailed.slice(0, 5));
    const mutationVerdict = async ({ label, live }) => {
        if (live.hits !== 1) {
            return ['mutation «' + label + '» ៖ anchor ត្រូវលេចម្តងគត់ក្នុង migration ចុងក្រោយដែលកំណត់វា' + (live.file ? ' (' + live.file + ')' : '') + ' (ឃើញ ' + live.hits + ')', false];
        }
        const { results, applied } = await suite('default-grants', live.suffix(), true, templates.get(live.at));
        const caught = results.filter((r) => !r.pass);
        return ['mutation «' + label + '» ➜ ' + (applied ? 'ចាប់ដោយ «' + (caught[0] ? caught[0].label : '—') + '»' : 'SQL អនុវត្តមិនបាន (មិនរាប់)'),
            applied && caught.length > 0];
    };
    const verdicts = new Array(plans.length);
    let nextMutation = 0;
    await Promise.all(Array.from({ length: Math.min(MUTATION_JOBS, plans.length) }, async () => {
        for (let i = nextMutation++; i < plans.length; i = nextMutation++) verdicts[i] = await mutationVerdict(plans[i]);
    }));
    for (const v of verdicts) ok(...v);
    console.log('  (mutation ' + plans.length + ' · ' + (Date.now() - t1) + 'ms)');
    finish();
}
