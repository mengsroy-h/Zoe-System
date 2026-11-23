create or replace function private.zoe_scan_sign_v1(p_tenant uuid, p_result jsonb, p_signed_at bigint, p_exact boolean) returns boolean
language plpgsql volatile set search_path = ''
as $$
declare
    target text := p_result ->> 'targetId';
    op_id text := p_result ->> 'opId';
    code text := p_result ->> 'code';
    row_value jsonb;
    list jsonb;
    slot integer;
    hits integer;
    barcode jsonb;
    basis numeric := 0;
    res jsonb;
begin
    if p_signed_at is null or p_signed_at < 1 or p_signed_at > private.zoe_now_ms() or target is null or op_id is null or code is null then
        return false;
    end if;
    select d.value into row_value from public.zoe_docs d
    where d.tenant_id = p_tenant and d.root = 'zoew_scan_history_cod_dod' and d.key = target and d.value is not null;
    if jsonb_typeof(row_value) is distinct from 'object'
        or coalesce(row_value -> 'scanPending', 'null'::jsonb) <> 'null'::jsonb
        or (coalesce(row_value -> 'pricePending', 'null'::jsonb) <> 'null'::jsonb and not private.zoe_scan_price_settled_v1(row_value -> 'pricePending'))
        or exists (select 1 from unnest(array['clearClaim', 'restoreClaimId', 'restoreClaimToken']) m
            where coalesce(row_value -> m, 'null'::jsonb) <> 'null'::jsonb) then
        return false;
    end if;
    list := private.zoe_scan_barcodes_v1(row_value -> 'barcodes');
    if list is null then
        return false;
    end if;
    select count(*)::integer, min(e.n - 1)::integer into hits, slot
    from jsonb_array_elements(list) with ordinality e(value, n)
    where e.value ->> 'code' = code and e.value ->> 'scanIntent' = op_id;
    if hits <> 1 then
        return false;
    end if;
    barcode := list -> slot;
    if barcode -> 'isClosed' is distinct from 'true'::jsonb
        or (jsonb_typeof(barcode -> 'ztoSignedAt') = 'number' and (barcode ->> 'ztoSignedAt')::numeric > 0) then
        return false;
    end if;
    if jsonb_typeof(barcode -> 'restoredAt') = 'number' then
        basis := greatest(basis, (barcode ->> 'restoredAt')::numeric);
    end if;
    if jsonb_typeof(row_value -> 'restoredAt') = 'number' then
        basis := greatest(basis, (row_value ->> 'restoredAt')::numeric);
    end if;
    if p_signed_at < basis then
        return false;
    end if;
    barcode := barcode || jsonb_build_object('ztoSignedAt', p_signed_at);
    if p_exact then
        barcode := barcode || jsonb_build_object('ztoSignedExact', true);
    end if;
    res := private.zoe_apply(p_tenant, op_id || '_9', jsonb_build_array(jsonb_build_object('k', 'set',
        'p', jsonb_build_array('zoew_scan_history_cod_dod', target),
        'v', row_value || jsonb_build_object('barcodes', jsonb_set(list, array[slot::text], barcode)))), true, false);
    return res -> 'ok' = 'true'::jsonb and res -> 'replayed' is distinct from 'true'::jsonb;
end
$$;

create or replace function private.zoe_scan_commit_signed_v1(p_tenant uuid, p_uid uuid, p_item jsonb) returns jsonb
language plpgsql volatile set search_path = ''
as $$
declare
    signed jsonb := case when jsonb_typeof(p_item) = 'object' then nullif(p_item -> 'signedAt', 'null'::jsonb) end;
    exact jsonb := case when jsonb_typeof(p_item) = 'object' then nullif(p_item -> 'signedExact', 'null'::jsonb) end;
    refuse jsonb;
    num numeric;
    res jsonb;
begin
    if signed is null and exact is null then
        return private.zoe_scan_commit_item_v1(p_tenant, p_uid, p_item);
    end if;
    refuse := jsonb_build_object('opId', case when jsonb_typeof(p_item -> 'opId') = 'string' then p_item ->> 'opId' end,
        'status', 'bad_request', 'reason', 'signedAt');
    if signed is null or jsonb_typeof(signed) is distinct from 'number'
        or (exact is not null and jsonb_typeof(exact) is distinct from 'boolean')
        or p_item -> 'closed' is distinct from 'true'::jsonb then
        return refuse;
    end if;
    num := (signed #>> '{}')::numeric;
    if num <> trunc(num) or num < 1 or num > 9007199254740990 then
        return refuse;
    end if;
    res := private.zoe_scan_commit_item_v1(p_tenant, p_uid, p_item - 'signedAt' - 'signedExact');
    if res ->> 'status' = 'applied' and res -> 'holderVerified' = 'true'::jsonb then
        begin
            res := res || jsonb_build_object('signSaved',
                private.zoe_scan_sign_v1(p_tenant, res, num::bigint, coalesce(exact = 'true'::jsonb, false)));
        exception when others then
            res := res || jsonb_build_object('signSaved', false);
        end;
    else
        res := res || jsonb_build_object('signSaved', false);
    end if;
    return res;
end
$$;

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
            if coalesce(row_value -> 'closedAt', 'null'::jsonb) in ('null'::jsonb, '0'::jsonb, 'false'::jsonb, '""'::jsonb) then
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

create or replace function private.zoe_batch_commit_v1(p_expected_tenant uuid, p_items jsonb, p_kind text) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
    uid uuid := auth.uid();
    member_tenant uuid;
    tenant uuid;
    start_seq bigint;
    end_seq bigint;
    prior_defer text := current_setting('zoe.defer_broadcast', true);
    item jsonb;
    op_id text;
    keys text[];
    seen text[] := '{}'::text[];
    item_result jsonb;
    results jsonb := '[]'::jsonb;
    out_docs jsonb := '[]'::jsonb;
    err_state text;
    err_message text;
begin
    if uid is null or p_kind is null or p_kind not in ('scan', 'pickup') then
        raise exception 'forbidden' using errcode = '42501';
    end if;
    select m.tenant_id into member_tenant from public.tenant_members m where m.user_id = uid for share;
    tenant := private.current_tenant_id();
    if tenant is null then
        raise exception 'forbidden' using errcode = '42501';
    end if;
    if p_expected_tenant is null or tenant <> p_expected_tenant or member_tenant is distinct from tenant then
        raise exception 'tenant-mismatch' using errcode = 'PT409';
    end if;
    if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and (case when p_kind = 'scan' then 100 else 50 end)
        or octet_length(p_items::text) > 1048576 then
        raise exception 'invalid_data' using errcode = '22023';
    end if;
    insert into public.zoe_tenant_state (tenant_id) values (tenant) on conflict (tenant_id) do nothing;
    select s.seq into start_seq from public.zoe_tenant_state s where s.tenant_id = tenant for update;
    perform set_config('zoe.defer_broadcast', 'on', true);
    for item in select e.value from jsonb_array_elements(p_items) e loop
        op_id := case when jsonb_typeof(item -> 'opId') = 'string' then item ->> 'opId' end;
        if p_kind = 'scan' then
            keys := array['o:' || coalesce(op_id, ''), 'r:' || coalesce(case when jsonb_typeof(item -> 'code') = 'string'
                then private.zoe_purge_registry_key_v1(item ->> 'code') end, '')];
        else
            keys := array['o:' || coalesce(op_id, ''), 'i:' || coalesce(case when jsonb_typeof(item -> 'itemId') = 'string' then item ->> 'itemId' end, ''),
                't:' || coalesce(case when jsonb_typeof(item -> 'trashId') = 'string' then item ->> 'trashId' end, '')];
        end if;
        if exists (select 1 from unnest(keys) k where k !~ ':$' and k = any(seen)) then
            results := results || jsonb_build_array(jsonb_build_object('opId', op_id, 'status', 'duplicate_in_batch'));
            continue;
        end if;
        seen := seen || array(select k from unnest(keys) k where k !~ ':$');
        begin
            if p_kind = 'scan' then
                item_result := private.zoe_scan_commit_signed_v1(tenant, uid, item);
            else
                item_result := private.zoe_pickup_cleanup_item_v1(tenant, uid, item);
            end if;
        exception when others then
            get stacked diagnostics err_state = returned_sqlstate, err_message = message_text;
            item_result := jsonb_build_object('opId', op_id, 'status', 'failed', 'code', err_state, 'message', left(err_message, 200));
        end;
        results := results || jsonb_build_array(item_result);
    end loop;
    perform set_config('zoe.defer_broadcast', coalesce(prior_defer, ''), true);
    select s.seq into end_seq from public.zoe_tenant_state s where s.tenant_id = tenant;
    if end_seq > start_seq then
        begin
            perform realtime.send(jsonb_build_object('seq', end_seq), 'seq', 'zoe:' || tenant::text, true);
        exception when others then
            null;
        end;
        select coalesce(jsonb_agg(jsonb_build_object('r', d.root, 'k', d.key, 'v', d.value, 's', d.seq) order by d.seq, d.root, d.key), '[]'::jsonb)
            into out_docs
        from public.zoe_docs d where d.tenant_id = tenant and d.seq > start_seq;
    end if;
    return jsonb_build_object('ok', true, 'startSeq', start_seq, 'seq', end_seq, 'now', private.zoe_now_ms(), 'docs', out_docs, 'results', results);
end
$$;

create or replace function public.zoe_scan_commit_v2(p_expected_tenant uuid, p_items jsonb) returns jsonb
language sql volatile security invoker set search_path = ''
as $$
    select private.zoe_batch_commit_v1(p_expected_tenant, p_items, 'scan')
$$;

create or replace function public.zoe_pickup_cleanup_v1(p_expected_tenant uuid, p_items jsonb) returns jsonb
language sql volatile security invoker set search_path = ''
as $$
    select private.zoe_batch_commit_v1(p_expected_tenant, p_items, 'pickup')
$$;

revoke all on function private.zoe_scan_sign_v1(uuid, jsonb, bigint, boolean), private.zoe_scan_commit_signed_v1(uuid, uuid, jsonb),
    private.zoe_pickup_cleanup_item_v1(uuid, uuid, jsonb)
    from public, anon, authenticated, service_role;
revoke all on function private.zoe_batch_commit_v1(uuid, jsonb, text), public.zoe_scan_commit_v2(uuid, jsonb), public.zoe_pickup_cleanup_v1(uuid, jsonb)
    from public, anon, authenticated, service_role;
grant execute on function private.zoe_batch_commit_v1(uuid, jsonb, text), public.zoe_scan_commit_v2(uuid, jsonb), public.zoe_pickup_cleanup_v1(uuid, jsonb)
    to authenticated;

notify pgrst, 'reload schema';
