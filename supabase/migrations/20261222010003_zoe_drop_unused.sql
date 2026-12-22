begin;

drop function public.zoe_evidence_candidates(text, bigint, integer);
drop function public.zoe_scan_commit_v1(uuid, jsonb);
drop function private.zoe_scan_commit_v1(uuid, jsonb);
drop function public.zoe_scan_commit_v2(uuid, jsonb);
drop function private.zoe_audit_entries_v1(jsonb);
drop function private.zoe_is_snap(jsonb);
drop function private.zoe_set_path(jsonb, text[], jsonb);

commit;
