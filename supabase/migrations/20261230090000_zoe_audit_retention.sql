create function private.zoe_audit_marks_only_v1(p_root text, p_old jsonb, p_new jsonb) returns boolean
language plpgsql immutable security invoker set search_path = ''
as $$
declare
    marks constant text[] := array['trashClaim', 'trashClaimAt'];
    old_codes jsonb := p_old -> 'barcodes';
    new_codes jsonb := p_new -> 'barcodes';
begin
    if jsonb_typeof(p_old) is distinct from 'object' or jsonb_typeof(p_new) is distinct from 'object' then return false; end if;
    if p_root = 'zoew_daily_pickup_cod_dod' then return p_old - 'pickupRevision' = p_new - 'pickupRevision'; end if;
    if p_root is distinct from 'zoew_scan_history_cod_dod' or p_old - array['barcodes', 'scanPending'] <> p_new - array['barcodes', 'scanPending'] then return false; end if;
    if old_codes is not distinct from new_codes then return true; end if;
    if jsonb_typeof(old_codes) = 'array' and jsonb_typeof(new_codes) = 'array' then
        return jsonb_array_length(old_codes) = jsonb_array_length(new_codes) and not exists (
            select 1 from jsonb_array_elements(old_codes) with ordinality o(value, at)
            join jsonb_array_elements(new_codes) with ordinality n(value, at) using (at)
            where case when jsonb_typeof(o.value) = 'object' then o.value - marks else o.value end
                <> case when jsonb_typeof(n.value) = 'object' then n.value - marks else n.value end);
    end if;
    if jsonb_typeof(old_codes) = 'object' and jsonb_typeof(new_codes) = 'object' then
        return not exists (
            select 1 from jsonb_each(old_codes) o full join jsonb_each(new_codes) n using (key)
            where case when jsonb_typeof(o.value) = 'object' then o.value - marks else o.value end
                is distinct from case when jsonb_typeof(n.value) = 'object' then n.value - marks else n.value end);
    end if;
    return false;
end
$$;

revoke all on function private.zoe_audit_marks_only_v1(text, jsonb, jsonb) from public, anon, authenticated, service_role;

create or replace function private.zoe_business_audit_capture_v1() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
    old_value jsonb;
    new_value jsonb;
    tenant uuid;
    row_root text;
    row_key text;
    row_seq bigint;
    operation text;
    origin_kind text := 'direct_sql';
    actor uuid := auth.uid();
    context jsonb;
    before_summary jsonb;
    after_summary jsonb;
    before_status jsonb;
    after_status jsonb;
    fields text[];
    event_action text;
    event_reason text;
    born jsonb;
    counters constant text[] := array['opsCount', 'pickupRevision'];
begin
    if tg_op = 'DELETE' then tenant := old.tenant_id; row_root := old.root; row_key := old.key; row_seq := old.seq; old_value := old.value;
    else tenant := new.tenant_id; row_root := new.root; row_key := new.key; row_seq := new.seq; new_value := new.value; if tg_op = 'UPDATE' then old_value := old.value; end if; end if;
    if old_value is not distinct from new_value or row_root not in ('zoew_scan_history_cod_dod','zoew_recently_deleted_cod_dod','zoew_daily_revenue_cod_dod','zoew_monthly_revenue_cod_dod','zoew_daily_pickup_cod_dod','zoew_daily_collected_cod_dod','zoew_scan_operations','zoew_trash_consumptions','zoew_restore_finalizations','zoew_registry_releases') then return null; end if;
    begin context := nullif(current_setting('zoe.audit_context', true), '')::jsonb; exception when invalid_text_representation then context := null; end;
    if context ->> 'tenant' = tenant::text and context ->> 'operation' ~ '^[A-Za-z0-9_-]{16,64}$' and context ->> 'origin' in ('app_engine', 'admin_engine') then
        operation := context ->> 'operation'; origin_kind := context ->> 'origin';
    else operation := 'sql_' || txid_current()::text || '_' || floor(extract(epoch from statement_timestamp()) * 1000000)::bigint::text; end if;
    if old_value is null or old_value = 'null'::jsonb then
        before_summary := '{"exists":false,"location":"absent"}'::jsonb;
        before_status := '{"exists":false,"location":"absent"}'::jsonb;
    else
        before_summary := private.zoe_audit_summary_v1(row_root, old_value);
        before_status := private.zoe_audit_status_v1(before_summary);
    end if;
    if new_value is null or new_value = 'null'::jsonb then
        after_summary := '{"exists":false,"location":"absent"}'::jsonb;
        after_status := '{"exists":false,"location":"absent"}'::jsonb;
    else
        after_summary := private.zoe_audit_summary_v1(row_root, new_value);
        after_status := private.zoe_audit_status_v1(after_summary);
    end if;
    if before_summary - counters = after_summary - counters and (row_root in ('zoew_daily_revenue_cod_dod','zoew_monthly_revenue_cod_dod')
        or private.zoe_audit_marks_only_v1(row_root, old_value, new_value)) then return null; end if;
    if new_value is null and row_root in ('zoew_scan_operations','zoew_registry_releases','zoew_trash_consumptions') then
        born := old_value -> case row_root when 'zoew_scan_operations' then 'birth' else 'deletedAt' end;
        if jsonb_typeof(born) = 'number' and (born #>> '{}')::numeric < private.zoe_now_ms() - 5184000000 then return null; end if;
    end if;
    select coalesce(array_agg(k order by k), '{}'::text[]) into fields from (select jsonb_object_keys(before_summary) k union select jsonb_object_keys(after_summary)) f where before_summary -> k is distinct from after_summary -> k;
    event_action := case when old_value is null then 'create' when new_value is null then 'delete' else 'update' end;
    event_reason := case when new_value is null then 'record_removed' when old_value is null then 'record_created' else 'stored_fields_changed' end;
    if row_root = 'zoew_recently_deleted_cod_dod' then
        event_reason := coalesce(after_summary ->> 'trashReason', before_summary ->> 'trashReason', event_reason);
        if old_value is null then event_action := case event_reason when 'delete' then 'delete' when 'remove' then 'remove' when 'pickup' then 'cleanup' when 'returned' then 'cleanup' else event_action end; end if;
    elsif row_root = 'zoew_trash_consumptions' and after_summary ->> 'kind' in ('restore', 'purge') then event_action := after_summary ->> 'kind'; event_reason := 'stored_consumption';
    elsif after_summary #>> '{barcodes,signed}' is distinct from before_summary #>> '{barcodes,signed}' and coalesce((after_summary #>> '{barcodes,signed}')::bigint, 0) > coalesce((before_summary #>> '{barcodes,signed}')::bigint, 0) then event_action := 'observed_zto_sign'; event_reason := 'stored_positive_sign_mark';
    elsif after_summary #>> '{barcodes,returned}' is distinct from before_summary #>> '{barcodes,returned}' and coalesce((after_summary #>> '{barcodes,returned}')::bigint, 0) > coalesce((before_summary #>> '{barcodes,returned}')::bigint, 0) then event_action := 'observed_zto_return'; event_reason := 'stored_positive_return_mark';
    end if;
    insert into public.zoe_business_audit(tenant_id, origin_tenant_id, operation_id, seq, actor_uid, actor_kind, origin, root, record_key, action, reason, previous_status, new_status, before_value, after_value, changed_fields, changed_fields_truncated, summary_unchanged)
    values(tenant, tenant, operation, row_seq, actor, case when origin_kind = 'admin_engine' then 'admin' when actor is not null then 'user' else 'system' end, origin_kind, row_root, row_key, event_action, event_reason,
        before_status, after_status, before_summary, after_summary, fields[1:32], cardinality(fields) > 32, before_summary = after_summary);
    return null;
end
$$;

create or replace function private.zoe_housekeeping(p_tenant uuid) returns void
language plpgsql volatile set search_path = ''
as $$
declare
    purged bigint;
    freed_docs bigint;
    freed_ops bigint;
    prior_raw text := current_setting('zoe.raw_docs', true);
begin
    perform set_config('zoe.raw_docs', 'on', true);
    with gone as (
        delete from public.zoe_docs z
        where z.tenant_id = p_tenant and z.value is null and z.updated_at < now() - interval '7 days'
        returning z.seq, private.zoe_doc_bytes(z.root, z.key, null) as b
    )
    select max(gone.seq), coalesce(sum(gone.b), 0) into purged, freed_docs from gone;
    perform set_config('zoe.raw_docs', coalesce(prior_raw, ''), true);
    if purged is not null then
        update public.zoe_tenant_state s set purged_seq = greatest(s.purged_seq, purged) where s.tenant_id = p_tenant;
    end if;
    with gone as (
        delete from public.zoe_ops o where o.tenant_id = p_tenant and o.created_at < now() - interval '2 days'
        returning private.zoe_op_bytes(o.op_id, o.result) as b
    )
    select coalesce(sum(gone.b), 0) into freed_ops from gone;
    if freed_docs + freed_ops > 0 then
        update public.zoe_tenant_state s set bytes = greatest(s.bytes - freed_docs - freed_ops, 0) where s.tenant_id = p_tenant;
    end if;
    with old as materialized (
        select a.event_id, a.archive_imported_at from public.zoe_business_audit a
        where a.tenant_id = p_tenant and a.committed_at < now() - interval '60 days'
        order by a.committed_at limit 1000
    )
    delete from public.zoe_business_audit a using old
    where a.tenant_id = p_tenant and a.event_id = old.event_id and coalesce(old.archive_imported_at, '-infinity') < now() - interval '60 days';
end
$$;

revoke all on function private.zoe_housekeeping(uuid), private.zoe_business_audit_capture_v1() from public, anon, authenticated, service_role;
