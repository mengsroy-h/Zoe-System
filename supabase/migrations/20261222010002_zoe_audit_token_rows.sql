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
    if before_summary = after_summary and row_root in ('zoew_daily_revenue_cod_dod','zoew_monthly_revenue_cod_dod') then return null; end if;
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
