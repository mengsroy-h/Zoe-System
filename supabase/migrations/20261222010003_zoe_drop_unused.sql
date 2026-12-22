begin;

drop function public.zoe_evidence_candidates(text, bigint, integer);
drop function public.zoe_scan_commit_v1(uuid, jsonb);
drop function private.zoe_scan_commit_v1(uuid, jsonb);
drop function public.zoe_scan_commit_v2(uuid, jsonb);

commit;
