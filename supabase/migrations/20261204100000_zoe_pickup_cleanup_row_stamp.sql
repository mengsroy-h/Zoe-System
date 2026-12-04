create or replace function private.zoe_pickup_cleanup_item_v1(p_tenant uuid, p_uid uuid, p_item jsonb) returns jsonb
language plpgsql volatile set search_path = ''
as $$
declare
    refuse jsonb;
    v_op text;
    item_id text;
    trash_id text;
    mode text;
    wanted text[];
    row_value jsonb;
    list jsonb;
    now_ms bigint := private.zoe_now_ms();
    cutoff text;
    selected jsonb := '[]'::jsonb;
    kept jsonb := '[]'::jsonb;
    picked text[] := '{}'::text[];
    b jsonb;
    ripe boolean;
    claim_at numeric;
    day text;
    leaf jsonb;
    closed_at numeric;
    signed_at numeric;
    whole boolean;
    trash jsonb;
    updated jsonb;
    res jsonb;
    signed_any boolean;
    kept_closed_at numeric;
begin
    refuse := jsonb_build_object('opId', case when jsonb_typeof(p_item -> 'opId') = 'string' then p_item ->> 'opId' end, 'status', 'bad_request');
    if jsonb_typeof(p_item) is distinct from 'object'
        or exists (select 1 from jsonb_object_keys(p_item) k where k not in ('opId', 'itemId', 'mode', 'codes', 'trashId')) then
        return refuse || jsonb_build_object('reason', 'shape');
    end if;
    if not coalesce(jsonb_typeof(p_item -> 'opId') = 'string' and (p_item ->> 'opId') ~ '^pc_[a-f0-9]{32}$', false) then
        return refuse || jsonb_build_object('reason', 'opId');
    end if;
    v_op := p_item ->> 'opId';
    if not coalesce(jsonb_typeof(p_item -> 'itemId') = 'string' and (p_item ->> 'itemId') ~ '^[a-zA-Z0-9_-]{1,128}$'
        and jsonb_typeof(p_item -> 'trashId') = 'string' and (p_item ->> 'trashId') ~ '^[a-zA-Z0-9_-]{1,64}$'
        and jsonb_typeof(p_item -> 'mode') = 'string' and (p_item ->> 'mode') in ('palm', 'cookie', 'local')
        and jsonb_typeof(p_item -> 'codes') = 'array' and jsonb_array_length(p_item -> 'codes') between 1 and 500, false) then
        return refuse || jsonb_build_object('reason', 'text');
    end if;
    if exists (select 1 from jsonb_array_elements(p_item -> 'codes') e
        where jsonb_typeof(e.value) is distinct from 'string' or private.zoe_utf16_length(e.value #>> '{}') not between 1 and 256) then
        return refuse || jsonb_build_object('reason', 'codes');
    end if;
    item_id := p_item ->> 'itemId';
    trash_id := p_item ->> 'trashId';
    mode := p_item ->> 'mode';
    select array_agg(e.value #>> '{}' order by e.value #>> '{}' collate "C") into wanted from jsonb_array_elements(p_item -> 'codes') e;
    if exists (select 1 from public.zoe_ops o where o.tenant_id = p_tenant and o.op_id = v_op || '_1') then
        return jsonb_build_object('opId', v_op, 'itemId', item_id, 'status', 'replayed', 'trashId', trash_id);
    end if;
    select d.value into row_value from public.zoe_docs d
    where d.tenant_id = p_tenant and d.root = 'zoew_scan_history_cod_dod' and d.key = item_id and d.value is not null
    for update;
    if jsonb_typeof(row_value) is distinct from 'object' then
        return jsonb_build_object('opId', v_op, 'itemId', item_id, 'status', 'gone');
    end if;
    if coalesce(row_value -> 'scanPending', 'null'::jsonb) <> 'null'::jsonb
        or (coalesce(row_value -> 'pricePending', 'null'::jsonb) <> 'null'::jsonb and not private.zoe_scan_price_settled_v1(row_value -> 'pricePending'))
        or exists (select 1 from unnest(array['clearClaim', 'restoreClaimId', 'restoreClaimToken']) m
            where coalesce(row_value -> m, 'null'::jsonb) <> 'null'::jsonb) then
        return jsonb_build_object('opId', v_op, 'itemId', item_id, 'status', 'busy');
    end if;
    list := private.zoe_scan_barcodes_v1(row_value -> 'barcodes');
    if list is null or jsonb_array_length(list) = 0 then
        return jsonb_build_object('opId', v_op, 'itemId', item_id, 'status', 'idle');
    end if;
    cutoff := to_char((to_timestamp(now_ms / 1000.0) at time zone 'Asia/Phnom_Penh')::date - 6, 'YYYY-MM-DD');
    for b in select e.value from jsonb_array_elements(list) with ordinality e(value, n) order by e.n loop
        ripe := false;
        closed_at := case when jsonb_typeof(b -> 'closedAt') = 'number' then (b ->> 'closedAt')::numeric end;
        if b -> 'isClosed' = 'true'::jsonb then
            if mode = 'palm' then
                signed_at := case when jsonb_typeof(b -> 'ztoSignedAt') = 'number' then (b ->> 'ztoSignedAt')::numeric end;
                ripe := signed_at is not null and signed_at > 0 and signed_at <= now_ms and now_ms - signed_at >= 7200000;
            elsif mode = 'cookie' then
                ripe := closed_at is not null and closed_at > 0 and now_ms - closed_at >= 7200000;
            else
                ripe := closed_at is not null and closed_at > 0 and now_ms - closed_at > 7200000;
            end if;
        end if;
        if ripe and jsonb_typeof(b -> 'trashClaim') = 'string' then
            claim_at := case when jsonb_typeof(b -> 'trashClaimAt') = 'number' then (b ->> 'trashClaimAt')::numeric end;
            if claim_at is not null and claim_at > 0 and claim_at - now_ms <= 600000 and now_ms - claim_at <= 86400000 then
                ripe := false;
            end if;
        end if;
        if ripe and mode = 'palm' then
            if closed_at is null or closed_at <= 0 then
                ripe := false;
            else
                day := to_char(to_timestamp(closed_at / 1000.0) at time zone 'Asia/Phnom_Penh', 'YYYY-MM-DD');
                if day >= cutoff then
                    select d.value -> private.zoe_purge_registry_key_v1(btrim(b ->> 'code')) into leaf from public.zoe_docs d
                    where d.tenant_id = p_tenant and d.root = 'zoew_daily_collected_cod_dod' and d.key = day and d.value is not null;
                    ripe := coalesce(jsonb_typeof(leaf) = 'object' and (select count(*) from jsonb_object_keys(leaf)) = 2
                        and jsonb_typeof(leaf -> 'c') = 'number' and jsonb_typeof(leaf -> 'd') = 'number'
                        and (leaf ->> 'c')::numeric = round(greatest(private.zoe_scan_number_v1(b -> 'cod'), 0), 2)
                        and (leaf ->> 'd')::numeric = round(greatest(private.zoe_scan_number_v1(b -> 'dod'), 0), 2), false);
                end if;
            end if;
        end if;
        if ripe then
            selected := selected || jsonb_build_array((b - 'trashClaim' - 'trashClaimAt') || jsonb_build_object('isFromDeletion', true));
            picked := picked || (b ->> 'code');
        else
            kept := kept || jsonb_build_array(b);
        end if;
    end loop;
    if jsonb_array_length(selected) = 0 then
        return jsonb_build_object('opId', v_op, 'itemId', item_id, 'status', 'idle');
    end if;
    if (select array_agg(x order by x collate "C") from unnest(picked) x) is distinct from wanted then
        return jsonb_build_object('opId', v_op, 'itemId', item_id, 'status', 'changed');
    end if;
    whole := jsonb_array_length(kept) = 0;
    if whole and trash_id <> item_id or not whole and (trash_id = item_id or trash_id !~ '^id_[0-9]+_[0-9a-z]+$') then
        return refuse || jsonb_build_object('reason', 'trashId');
    end if;
    if exists (select 1 from public.zoe_docs d where d.tenant_id = p_tenant and d.root = 'zoew_recently_deleted_cod_dod'
        and d.key = trash_id and d.value is not null) then
        return jsonb_build_object('opId', v_op, 'itemId', item_id, 'status', 'slot_taken');
    end if;
    if exists (select 1 from public.zoe_docs d where d.tenant_id = p_tenant and d.root = 'zoew_trash_consumptions'
        and d.key = trash_id and d.value is not null) then
        return jsonb_build_object('opId', v_op, 'itemId', item_id, 'status', 'held');
    end if;
    trash := (row_value - 'clearClaim' - 'restoreClaim' - 'restoreClaimId' - 'restoreClaimToken' - 'restoreAddedCodes' - 'pricePending' - 'scanPending')
        || jsonb_build_object('id', trash_id, 'barcodes', selected, 'deletedAt', now_ms, 'isFromDeletion', true, 'trashReason', 'pickup',
            'trashGeneration', 1, 'trashMode', mode);
    if not whole then
        trash := trash || jsonb_build_object('count', jsonb_array_length(selected), 'barcode', selected -> 0 -> 'code', 'isClosed', true,
            'cod', (select trim_scale(round(sum(private.zoe_scan_number_v1(e.value -> 'cod')), 2)) from jsonb_array_elements(selected) e),
            'dod', (select trim_scale(round(sum(private.zoe_scan_number_v1(e.value -> 'dod')), 2)) from jsonb_array_elements(selected) e),
            'closedAt', coalesce(nullif((select max(case when jsonb_typeof(e.value -> 'closedAt') = 'number' then (e.value ->> 'closedAt')::numeric
                else private.zoe_scan_number_v1(e.value -> 'closedAt') end) from jsonb_array_elements(selected) e), 0), now_ms));
        trash := trash || jsonb_build_object('price', trim_scale(round((trash ->> 'cod')::numeric + (trash ->> 'dod')::numeric, 2)));
    end if;
    select bool_or(jsonb_typeof(e.value -> 'ztoSignedAt') = 'number' and (e.value ->> 'ztoSignedAt')::numeric > 0) into signed_any
    from jsonb_array_elements(selected) e;
    if mode = 'palm' or coalesce(signed_any, false) then
        trash := trash || jsonb_build_object('restoreBlocked', true);
    end if;
    if whole then
        updated := null;
    else
        updated := row_value || jsonb_build_object('barcodes', kept, 'count', jsonb_array_length(kept), 'barcode', kept -> 0 -> 'code',
            'cod', (select trim_scale(round(sum(private.zoe_scan_number_v1(e.value -> 'cod')), 2)) from jsonb_array_elements(kept) e),
            'dod', (select trim_scale(round(sum(private.zoe_scan_number_v1(e.value -> 'dod')), 2)) from jsonb_array_elements(kept) e),
            'isClosed', (select bool_and(coalesce(e.value -> 'isClosed' = 'true'::jsonb, false)) from jsonb_array_elements(kept) e));
        updated := updated || jsonb_build_object('price', trim_scale(round((updated ->> 'cod')::numeric + (updated ->> 'dod')::numeric, 2)));
        if updated -> 'isClosed' = 'true'::jsonb then
            select max((e.value ->> 'closedAt')::numeric) into kept_closed_at from jsonb_array_elements(kept) e
            where e.value -> 'isClosed' = 'true'::jsonb and jsonb_typeof(e.value -> 'closedAt') = 'number'
                and (e.value ->> 'closedAt')::numeric = trunc((e.value ->> 'closedAt')::numeric)
                and (e.value ->> 'closedAt')::numeric between 1 and 9007199254740991;
            if kept_closed_at is not null then
                updated := updated || jsonb_build_object('closedAt', kept_closed_at);
            elsif coalesce(row_value -> 'closedAt', 'null'::jsonb) in ('null'::jsonb, '0'::jsonb, 'false'::jsonb, '""'::jsonb) then
                updated := updated || jsonb_build_object('closedAt', now_ms);
            end if;
        else
            updated := updated - 'closedAt';
        end if;
    end if;
    res := private.zoe_apply(p_tenant, v_op || '_1', jsonb_build_array(jsonb_build_object('k', 'set',
        'p', jsonb_build_array('zoew_scan_history_cod_dod', item_id), 'v', updated)), true, false);
    if res -> 'ok' is distinct from 'true'::jsonb or res -> 'replayed' = 'true'::jsonb then
        raise exception 'pickup-cleanup-step-failed' using errcode = 'PT409', detail = '1';
    end if;
    res := private.zoe_apply(p_tenant, v_op || '_2', jsonb_build_array(jsonb_build_object('k', 'set',
        'p', jsonb_build_array('zoew_recently_deleted_cod_dod', trash_id), 'v', trash)), true, false);
    if res -> 'ok' is distinct from 'true'::jsonb or res -> 'replayed' = 'true'::jsonb then
        raise exception 'pickup-cleanup-step-failed' using errcode = 'PT409', detail = '2';
    end if;
    return jsonb_build_object('opId', v_op, 'itemId', item_id, 'status', 'applied', 'trashId', trash_id, 'whole', whole,
        'codes', to_jsonb(picked), 'deletedAt', now_ms, 'trashGeneration', 1);
end
$$;

revoke all on function private.zoe_pickup_cleanup_item_v1(uuid, uuid, jsonb) from public, anon, authenticated, service_role;
