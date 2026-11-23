create or replace function private.zoe_scan_commit_v1(p_expected_tenant uuid, p_items jsonb) returns jsonb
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
    reg_key text;
    seen_ops text[] := '{}'::text[];
    seen_keys text[] := '{}'::text[];
    item_result jsonb;
    results jsonb := '[]'::jsonb;
    out_docs jsonb := '[]'::jsonb;
    err_state text;
    err_message text;
begin
    if uid is null then
        raise exception 'forbidden' using errcode = '42501';
    end if;
    select m.tenant_id into member_tenant from public.tenant_members m where m.user_id = uid for share;
    tenant := private.current_tenant_id();
    if tenant is null then
        raise exception 'forbidden' using errcode = '42501';
    elsif p_expected_tenant is null or tenant <> p_expected_tenant or member_tenant is distinct from tenant then
        raise exception 'tenant-mismatch' using errcode = 'PT409';
    end if;
    if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 100 or octet_length(p_items::text) > 1048576 then
        raise exception 'invalid_data' using errcode = '22023';
    end if;
    insert into public.zoe_tenant_state (tenant_id) values (tenant) on conflict (tenant_id) do nothing;
    select s.seq into start_seq from public.zoe_tenant_state s where s.tenant_id = tenant for update;
    perform set_config('zoe.defer_broadcast', 'on', true);
    for item in select e.value from jsonb_array_elements(p_items) e loop
        op_id := case when jsonb_typeof(item -> 'opId') = 'string' then item ->> 'opId' end;
        reg_key := case when jsonb_typeof(item -> 'code') = 'string' then private.zoe_purge_registry_key_v1(item ->> 'code') end;
        if op_id = any(seen_ops) or reg_key = any(seen_keys) then
            results := results || jsonb_build_array(jsonb_build_object('opId', op_id, 'status', 'duplicate_in_batch'));
            continue;
        end if;
        if op_id is not null then
            seen_ops := seen_ops || op_id;
        end if;
        if reg_key is not null then
            seen_keys := seen_keys || reg_key;
        end if;
        begin
            item_result := private.zoe_scan_commit_item_v1(tenant, uid, item);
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
        select coalesce(('[' || string_agg(jsonb_build_object('r', d.root, 'k', d.key, 'v', d.value, 's', d.seq)::text, ',' order by d.seq, d.root, d.key) || ']')::jsonb, '[]'::jsonb)
            into out_docs
        from public.zoe_docs d where d.tenant_id = tenant and d.seq > start_seq;
    end if;
    return jsonb_build_object('ok', true, 'startSeq', start_seq, 'seq', end_seq, 'now', private.zoe_now_ms(), 'docs', out_docs, 'results', results);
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
    elsif p_expected_tenant is null or tenant <> p_expected_tenant or member_tenant is distinct from tenant then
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
        select coalesce(('[' || string_agg(jsonb_build_object('r', d.root, 'k', d.key, 'v', d.value, 's', d.seq)::text, ',' order by d.seq, d.root, d.key) || ']')::jsonb, '[]'::jsonb)
            into out_docs
        from public.zoe_docs d where d.tenant_id = tenant and d.seq > start_seq;
    end if;
    return jsonb_build_object('ok', true, 'startSeq', start_seq, 'seq', end_seq, 'now', private.zoe_now_ms(), 'docs', out_docs, 'results', results);
end
$$;

create or replace function public.zoe_find_barcode_holders(p_code text) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
    tenant uuid := private.current_tenant_id();
    out_docs jsonb;
begin
    if tenant is null then
        raise exception 'forbidden' using errcode = '42501';
    end if;
    if p_code is null or octet_length(p_code) not between 1 and 768 then
        raise exception 'invalid_data' using errcode = '22023';
    end if;
    select coalesce(('[' || string_agg(jsonb_build_object('r', d.root, 'k', d.key, 'v', d.value, 's', d.seq)::text, ',' order by d.root, d.key) || ']')::jsonb, '[]'::jsonb)
        into out_docs
    from public.zoe_docs d
    where d.tenant_id = tenant
        and d.root in ('zoew_scan_history_cod_dod', 'zoew_recently_deleted_cod_dod')
        and d.value is not null
        and private.zoe_doc_barcode_codes(d.value) @> array[p_code];
    return jsonb_build_object('now', private.zoe_now_ms(), 'docs', out_docs);
end
$$;

create or replace function public.zoe_evidence_candidates_page(p_root text, p_before bigint, p_limit integer, p_after text) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
    tenant uuid := private.current_tenant_id();
    docs jsonb;
    field text;
begin
    if tenant is null then
        raise exception 'forbidden' using errcode = '42501';
    end if;
    field := case p_root when 'zoew_scan_operations' then 'birth' when 'zoew_registry_releases' then 'deletedAt'
        when 'zoew_trash_consumptions' then 'deletedAt' end;
    if field is null or p_before is null or p_limit is null or p_limit < 1 or p_limit > 200
        or (p_after is not null and (octet_length(p_after) not between 1 and 768 or p_after ~ '[\]\[.#$/\x01-\x1f\x7f]')) then
        raise exception 'invalid_data' using errcode = '22023';
    end if;
    select coalesce(('[' || string_agg(jsonb_build_object('r', c.root, 'k', c.key, 'v', c.value, 's', c.seq)::text, ',' order by c.key collate "C") || ']')::jsonb, '[]'::jsonb)
        into docs
    from (
        select d.root, d.key, d.value, d.seq
        from public.zoe_docs d
        where d.tenant_id = tenant and d.root = p_root and d.value is not null
            and jsonb_typeof(d.value -> field) = 'number' and (d.value ->> field)::numeric < p_before
            and (p_after is null or d.key collate "C" > p_after collate "C")
        order by d.key collate "C"
        limit p_limit
    ) c;
    return jsonb_build_object('now', private.zoe_now_ms(), 'docs', docs);
end
$$;

notify pgrst, 'reload schema';
