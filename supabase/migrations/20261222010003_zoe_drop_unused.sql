begin;

lock table public.zoe_tenant_state in share row exclusive mode;

drop function private.zoe_check_location(jsonb, text[], jsonb);
drop function private.zoe_rules_flat_ok_v1();
drop function private.zoe_rules_flat_v1();
drop function private.zoe_rules_orig_hash_v1();
drop function private.zoe_flatten_expr_v1(jsonb, boolean);
drop function public.zoe_evidence_candidates(text, bigint, integer);
drop function public.zoe_scan_commit_v1(uuid, jsonb);
drop function private.zoe_scan_commit_v1(uuid, jsonb);
drop function public.zoe_scan_commit_v2(uuid, jsonb);
drop function private.zoe_audit_entries_v1(jsonb);
drop function private.zoe_is_snap(jsonb);
drop function private.zoe_set_path(jsonb, text[], jsonb);

commit;
