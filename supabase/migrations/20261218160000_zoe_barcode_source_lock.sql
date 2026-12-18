create or replace function private.zoe_scan_commit_item_v1(p_tenant uuid, p_uid uuid, p_item jsonb) returns jsonb
language plpgsql volatile set search_path = ''
as $$
declare
    actor text := p_uid::text;
    op_id text;
    scope text;
    code text;
    reg_key text;
    birth bigint;
    scan_date text;
    month text;
    cod numeric;
    dod numeric;
    closed boolean;
    closed_at bigint := 0;
    phone text;
    locker text := 'N/A';
    payload_hash text;
    new_target text;
    pickup_epoch bigint;
    barcode_src text;
    num numeric;
    existing jsonb;
    registry jsonb;
    base jsonb;
    prepared jsonb;
    resume boolean := false;
    claim_needed boolean := true;
    kept text[];
    bucket jsonb;
    daily jsonb;
    month_ops jsonb := '[]'::jsonb;
    row_key text;
    row_value jsonb;
    target_id text;
    merged boolean := false;
    list jsonb;
    time_text text;
    new_barcode jsonb;
    staged jsonb;
    all_closed boolean;
    steps jsonb := '[]'::jsonb;
    step jsonb;
    res jsonb;
    report jsonb;
    day text;
    pickup jsonb;
    has_meta boolean := false;
    rev numeric := 0;
    epoch numeric := 0;
    pick_set jsonb;
    phone_key text;
    pick_record jsonb;
    refuse jsonb;
begin
    refuse := jsonb_build_object('opId', case when jsonb_typeof(p_item -> 'opId') = 'string' then p_item ->> 'opId' end, 'status', 'bad_request');
    if jsonb_typeof(p_item) is distinct from 'object' then
        return refuse || jsonb_build_object('reason', 'shape');
    end if;
    if exists (select 1 from jsonb_object_keys(p_item) k where k not in ('opId', 'scope', 'code',
        'registryKey', 'birth', 'cod', 'dod', 'closed', 'closedAt', 'scanDate', 'phone', 'locker', 'newTargetId', 'pickupEpoch', 'payloadHash', 'src')) then
        return refuse || jsonb_build_object('reason', 'shape');
    end if;
    if not coalesce(jsonb_typeof(p_item -> 'opId') = 'string' and (p_item ->> 'opId') ~ '^scan_[a-f0-9]{32}$', false) then
        return refuse || jsonb_build_object('reason', 'opId');
    end if;
    op_id := p_item ->> 'opId';
    if not coalesce(jsonb_typeof(p_item -> 'scope') = 'string' and private.zoe_utf16_length(p_item ->> 'scope') between 1 and 2048
        and jsonb_typeof(p_item -> 'code') = 'string' and private.zoe_utf16_length(p_item ->> 'code') between 1 and 256
        and jsonb_typeof(p_item -> 'phone') = 'string' and private.zoe_utf16_length(p_item ->> 'phone') between 1 and 2048
        and jsonb_typeof(p_item -> 'newTargetId') = 'string' and (p_item ->> 'newTargetId') ~ '^[a-zA-Z0-9_-]{1,128}$'
        and jsonb_typeof(p_item -> 'closed') = 'boolean', false) then
        return refuse || jsonb_build_object('reason', 'text');
    end if;
    scope := p_item ->> 'scope';
    code := p_item ->> 'code';
    phone := p_item ->> 'phone';
    new_target := p_item ->> 'newTargetId';
    closed := (p_item ->> 'closed')::boolean;
    reg_key := private.zoe_purge_registry_key_v1(code);
    if not coalesce(private.zoe_key_ok(reg_key), false) or (nullif(p_item -> 'registryKey', 'null'::jsonb) is not null
        and p_item -> 'registryKey' is distinct from to_jsonb(reg_key)) then
        return refuse || jsonb_build_object('reason', 'registryKey');
    end if;
    if nullif(p_item -> 'locker', 'null'::jsonb) is not null then
        if not coalesce(jsonb_typeof(p_item -> 'locker') = 'string' and private.zoe_utf16_length(p_item ->> 'locker') between 1 and 2048, false) then
            return refuse || jsonb_build_object('reason', 'locker');
        end if;
        locker := p_item ->> 'locker';
    end if;
    if jsonb_typeof(p_item -> 'birth') is distinct from 'number' then
        return refuse || jsonb_build_object('reason', 'birth');
    end if;
    num := (p_item ->> 'birth')::numeric;
    if num <> trunc(num) or num < 1 or num > 9007199254740990 then
        return refuse || jsonb_build_object('reason', 'birth');
    end if;
    birth := num::bigint;
    if nullif(p_item -> 'closedAt', 'null'::jsonb) is not null then
        if jsonb_typeof(p_item -> 'closedAt') is distinct from 'number' then
            return refuse || jsonb_build_object('reason', 'closedAt');
        end if;
        num := (p_item ->> 'closedAt')::numeric;
        if num <> trunc(num) or num < 0 or num > 9007199254740990 then
            return refuse || jsonb_build_object('reason', 'closedAt');
        end if;
        closed_at := num::bigint;
    end if;
    if closed <> (closed_at > 0) then
        return refuse || jsonb_build_object('reason', 'closedAt');
    end if;
    if nullif(p_item -> 'pickupEpoch', 'null'::jsonb) is not null then
        if jsonb_typeof(p_item -> 'pickupEpoch') is distinct from 'number' then
            return refuse || jsonb_build_object('reason', 'pickupEpoch');
        end if;
        num := (p_item ->> 'pickupEpoch')::numeric;
        if num <> trunc(num) or num < 0 or num > 9007199254740990 then
            return refuse || jsonb_build_object('reason', 'pickupEpoch');
        end if;
        pickup_epoch := num::bigint;
    end if;
    if nullif(p_item -> 'src', 'null'::jsonb) is not null then
        if not coalesce(jsonb_typeof(p_item -> 'src') = 'string' and (p_item ->> 'src') in ('zto', 'sheet'), false) then
            return refuse || jsonb_build_object('reason', 'src');
        end if;
        barcode_src := p_item ->> 'src';
    end if;
    if not coalesce(jsonb_typeof(p_item -> 'scanDate') = 'string' and (p_item ->> 'scanDate') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$', false) then
        return refuse || jsonb_build_object('reason', 'scanDate');
    end if;
    scan_date := p_item ->> 'scanDate';
    begin
        if to_char(scan_date::date, 'YYYY-MM-DD') <> scan_date then
            return refuse || jsonb_build_object('reason', 'scanDate');
        end if;
    exception when others then
        return refuse || jsonb_build_object('reason', 'scanDate');
    end;
    month := left(scan_date, 7);
    if jsonb_typeof(p_item -> 'cod') is distinct from 'number' or jsonb_typeof(p_item -> 'dod') is distinct from 'number' then
        return refuse || jsonb_build_object('reason', 'money');
    end if;
    cod := (p_item ->> 'cod')::numeric;
    dod := (p_item ->> 'dod')::numeric;
    if cod < 0 or dod < 0 or cod > 268435456 or dod > 268435456 or cod <> round(cod, 2) or dod <> round(dod, 2) then
        return refuse || jsonb_build_object('reason', 'money');
    end if;
    cod := trim_scale(round(cod, 2));
    dod := trim_scale(round(dod, 2));
    payload_hash := encode(sha256(convert_to('{"phone":' || to_jsonb(phone)::text || ',"locker":' || to_jsonb(locker)::text
        || ',"closedAt":' || closed_at::text || '}', 'UTF8')), 'hex');
    if nullif(p_item -> 'payloadHash', 'null'::jsonb) is not null and p_item -> 'payloadHash' is distinct from to_jsonb(payload_hash) then
        return refuse || jsonb_build_object('reason', 'payloadHash');
    end if;

    base := jsonb_build_object('v', 2, 'id', op_id, 'actorUid', actor, 'scope', scope, 'code', code, 'registryKey', reg_key,
        'birth', birth, 'scanDate', scan_date, 'month', month, 'cod', cod, 'dod', dod, 'count', 1,
        'monthToken', 'op_m' || substr(op_id, 6), 'phase', 'admitted');
    select d.value into existing from public.zoe_docs d
    where d.tenant_id = p_tenant and d.root = 'zoew_scan_operations' and d.key = op_id and d.value is not null;
    select d.value into registry from public.zoe_docs d
    where d.tenant_id = p_tenant and d.root = 'zoew_barcode_registry' and d.key = reg_key and d.value is not null;
    if existing is not null then
        if exists (select 1 from jsonb_each(base - 'phase') b where existing -> b.key is distinct from b.value) then
            return jsonb_build_object('opId', op_id, 'status', 'conflict', 'reason', 'base');
        end if;
        if existing ->> 'phase' = 'committed' then
            if jsonb_typeof(existing -> 'targetId') is distinct from 'string' or existing -> 'payloadHash' is distinct from to_jsonb(payload_hash)
                or existing -> 'phone' is distinct from to_jsonb(phone) or existing -> 'locker' is distinct from to_jsonb(locker)
                or existing -> 'closedAt' is distinct from to_jsonb(closed_at) then
                return jsonb_build_object('opId', op_id, 'status', 'conflict', 'reason', 'payload');
            end if;
            report := private.zoe_scan_inspect_v1(p_tenant, existing, pickup_epoch);
            return jsonb_build_object('opId', op_id, 'status', 'replayed', 'replayed', true, 'code', code, 'registryKey', reg_key,
                'targetId', existing ->> 'targetId', 'itemId', existing ->> 'targetId', 'scanDate', scan_date) || report;
        end if;
        if existing ->> 'phase' = 'cancelled' then
            return jsonb_build_object('opId', op_id, 'status', 'cancelled');
        end if;
        if existing ->> 'phase' is distinct from 'admitted' or not exists (select 1 from public.zoe_docs d
                where d.tenant_id = p_tenant and d.root = 'zoew_scan_pending' and d.key = op_id and d.value = to_jsonb(actor))
            or registry is not null and registry is distinct from jsonb_build_object('v', 2, 'intent', op_id, 'actorUid', actor, 'birth', birth) then
            return jsonb_build_object('opId', op_id, 'status', 'in_progress');
        end if;
        resume := true;
        claim_needed := registry is null;
    elsif registry is not null then
        return jsonb_build_object('opId', op_id, 'status', 'taken', 'reason', 'registry');
    end if;
    if exists (select 1 from public.zoe_docs d where d.tenant_id = p_tenant
            and d.root in ('zoew_scan_history_cod_dod', 'zoew_recently_deleted_cod_dod') and d.value is not null
            and private.zoe_doc_barcode_codes(d.value) @> array[code]) then
        return jsonb_build_object('opId', op_id, 'status', 'taken', 'reason', 'holder');
    end if;

    select array_agg(x.k order by x.k collate "C" desc) into kept from (
        select d.key as k from public.zoe_docs d
        where d.tenant_id = p_tenant and d.root = 'zoew_monthly_revenue_cod_dod' and d.value is not null
        union select month
    ) x;
    if not month = any(kept[1:3]) then
        return jsonb_build_object('opId', op_id, 'status', 'held', 'reason', 'month_not_kept');
    end if;
    select d.value into bucket from public.zoe_docs d
    where d.tenant_id = p_tenant and d.root = 'zoew_monthly_revenue_cod_dod' and d.key = month and d.value is not null;
    if bucket is not null and not private.zoe_scan_bucket_valid_v1(bucket) then
        return jsonb_build_object('opId', op_id, 'status', 'held', 'reason', 'monthly_bucket_invalid');
    end if;
    bucket := coalesce(bucket, jsonb_build_object('codDollar', 0, 'dodDollar', 0, 'totalCount', 0));
    select d.value into daily from public.zoe_docs d
    where d.tenant_id = p_tenant and d.root = 'zoew_daily_revenue_cod_dod' and d.key = scan_date and d.value is not null;
    if daily is not null and not private.zoe_scan_bucket_valid_v1(daily) then
        return jsonb_build_object('opId', op_id, 'status', 'held', 'reason', 'daily_bucket_invalid');
    end if;
    if not (private.zoe_scan_inc_safe_v1(daily -> 'codDollar', cod) and private.zoe_scan_inc_safe_v1(daily -> 'dodDollar', dod)) then
        return jsonb_build_object('opId', op_id, 'status', 'held', 'reason', 'daily_bucket_cap');
    end if;
    if not (private.zoe_scan_inc_safe_v1(bucket -> 'codDollar', cod) and private.zoe_scan_inc_safe_v1(bucket -> 'dodDollar', dod)) then
        return jsonb_build_object('opId', op_id, 'status', 'held', 'reason', 'monthly_bucket_cap');
    end if;

    if phone <> 'គ្មានលេខ' then
        select d.key, d.value into row_key, row_value from public.zoe_docs d
        where d.tenant_id = p_tenant and d.root = 'zoew_scan_history_cod_dod' and d.value is not null
            and d.value -> 'phone' = to_jsonb(phone) and d.value -> 'scanDate' = to_jsonb(scan_date)
            and coalesce(d.value -> 'isClosed' = 'true'::jsonb, false) = closed
        order by d.key collate "C"
        limit 1;
    end if;
    if row_key is null then
        target_id := new_target;
        select d.key, d.value into row_key, row_value from public.zoe_docs d
        where d.tenant_id = p_tenant and d.root = 'zoew_scan_history_cod_dod' and d.key = target_id and d.value is not null;
        if row_key is not null then
            return jsonb_build_object('opId', op_id, 'status', 'busy', 'reason', 'target_exists');
        end if;
        list := '[]'::jsonb;
        staged := jsonb_build_object('id', target_id, 'createdAt', birth, 'phone', phone);
    else
        target_id := row_key;
        merged := true;
        list := private.zoe_scan_barcodes_v1(row_value -> 'barcodes');
        if list is null or coalesce(row_value -> 'scanPending', 'null'::jsonb) <> 'null'::jsonb
            or (coalesce(row_value -> 'pricePending', 'null'::jsonb) <> 'null'::jsonb and not private.zoe_scan_price_settled_v1(row_value -> 'pricePending'))
            or exists (select 1 from unnest(array['clearClaim', 'restoreClaim', 'restoreClaimId', 'restoreClaimToken', 'restoreAddedCodes', 'trashClaim', 'trashClaimAt']) m
                where coalesce(row_value -> m, 'null'::jsonb) <> 'null'::jsonb)
            or exists (select 1 from jsonb_array_elements(list) b
                where coalesce(b.value -> 'trashClaim', 'null'::jsonb) <> 'null'::jsonb or coalesce(b.value -> 'trashClaimAt', 'null'::jsonb) <> 'null'::jsonb) then
            return jsonb_build_object('opId', op_id, 'status', 'busy', 'reason', 'row_active');
        end if;
        staged := row_value;
    end if;

    time_text := to_char(to_timestamp((birth / 1000)::float8) at time zone 'Asia/Phnom_Penh', 'HH24:MI:SS') || ' (' || scan_date || ')';
    new_barcode := jsonb_build_object('code', code, 'scanIntent', op_id, 'time', time_text, 'cod', cod, 'dod', dod, 'locker', locker,
        'isClosed', closed, 'isDeducted', false, 'isFromDeletion', false, 'createdAt', birth);
    if barcode_src is not null then
        new_barcode := new_barcode || jsonb_build_object('src', barcode_src);
    end if;
    if closed then
        new_barcode := new_barcode || jsonb_build_object('closedAt', closed_at);
    end if;
    list := list || jsonb_build_array(new_barcode);
    select bool_and(coalesce(b.value -> 'isClosed' = 'true'::jsonb, false)) into all_closed from jsonb_array_elements(list) b;
    staged := staged || jsonb_build_object('barcodes', list, 'id', target_id, 'count', jsonb_array_length(list), 'barcode', code,
        'time', time_text, 'scanDate', scan_date, 'isCalled', false, 'isClosed', all_closed,
        'cod', (select trim_scale(round(sum(private.zoe_scan_number_v1(b.value -> 'cod')), 2)) from jsonb_array_elements(list) b),
        'dod', (select trim_scale(round(sum(private.zoe_scan_number_v1(b.value -> 'dod')), 2)) from jsonb_array_elements(list) b),
        'scanPending', jsonb_build_object('intent', op_id, 'actorUid', actor, 'code', code, 'birth', birth,
            'slot', (jsonb_array_length(list) - 1)::text, 'payloadHash', payload_hash));
    staged := staged || jsonb_build_object('price', trim_scale(round((staged ->> 'cod')::numeric + (staged ->> 'dod')::numeric, 2)));
    if all_closed then
        staged := staged || jsonb_build_object('closedAt', (select max(case when jsonb_typeof(b.value -> 'closedAt') = 'number'
            then (b.value ->> 'closedAt')::numeric else private.zoe_scan_number_v1(b.value -> 'closedAt') end) from jsonb_array_elements(list) b));
    else
        staged := staged - 'closedAt';
    end if;

    if not exists (select 1 from jsonb_each(coalesce(bucket -> 'ops', '{}'::jsonb)) r where r.key = base ->> 'monthToken') and bucket ->> 'op' is distinct from base ->> 'monthToken' then
        bucket := bucket || jsonb_build_object('op', base ->> 'monthToken', 'ops', (
            with prior as (
                select r.key, case when jsonb_typeof(r.value) = 'number' then (r.value #>> '{}')::numeric end as s, r.n
                from jsonb_each(case when jsonb_typeof(bucket -> 'ops') = 'object' then bucket -> 'ops' else '{}'::jsonb end) with ordinality r(key, value, n)
            ), ring as (
                select p.key, p.s, p.n from prior p where p.s >= 1 and p.key ~ '^op_[0-9a-z_]{5,37}$'
            ), joined as (
                select ring.key, ring.s, ring.n from ring
                union all
                select base ->> 'monthToken', coalesce((select max(ring.s) from ring), 1) + 1, 999999
            )
            select jsonb_object_agg(t.key, t.s) from (select joined.key, joined.s from joined order by joined.s desc, joined.n limit 12) t));
        month_ops := jsonb_build_array(jsonb_build_object('k', 'set', 'p', jsonb_build_array('zoew_monthly_revenue_cod_dod', month), 'v', bucket))
            || coalesce((select jsonb_agg(jsonb_build_object('k', 'set', 'p', jsonb_build_array('zoew_monthly_revenue_cod_dod', x), 'v', null))
                from unnest(kept[4:]) x), '[]'::jsonb);
    end if;

    prepared := base || jsonb_build_object('phase', 'prepared', 'targetId', target_id, 'payloadHash', payload_hash,
        'phone', phone, 'locker', locker, 'closedAt', closed_at);
    if not resume then
        steps := steps || jsonb_build_array(jsonb_build_object('n', 1, 'ops', jsonb_build_array(
            jsonb_build_object('k', 'set', 'p', jsonb_build_array('zoew_scan_operations', op_id), 'v', base),
            jsonb_build_object('k', 'set', 'p', jsonb_build_array('zoew_scan_pending', op_id), 'v', to_jsonb(actor)))));
    end if;
    if claim_needed then
        steps := steps || jsonb_build_array(jsonb_build_object('n', 2, 'ops', jsonb_build_array(jsonb_build_object('k', 'set',
            'p', jsonb_build_array('zoew_barcode_registry', reg_key), 'v', jsonb_build_object('v', 2, 'intent', op_id, 'actorUid', actor, 'birth', birth)))));
    end if;
    steps := steps || jsonb_build_array(jsonb_build_object('n', 3, 'ops', jsonb_build_array(
        jsonb_build_object('k', 'set', 'p', jsonb_build_array('zoew_scan_operations', op_id), 'v', prepared))));
    if jsonb_array_length(month_ops) > 0 then
        steps := steps || jsonb_build_array(jsonb_build_object('n', 4, 'ops', month_ops));
    end if;
    steps := steps || jsonb_build_array(jsonb_build_object('n', 5, 'ops', jsonb_build_array(
        jsonb_build_object('k', 'set', 'p', jsonb_build_array('zoew_scan_history_cod_dod', target_id), 'v', staged))));
    steps := steps || jsonb_build_array(jsonb_build_object('n', 6, 'ops', jsonb_build_array(
        jsonb_build_object('k', 'set', 'p', jsonb_build_array('zoew_scan_operations', op_id), 'v', prepared || jsonb_build_object('phase', 'committed')),
        jsonb_build_object('k', 'set', 'p', jsonb_build_array('zoew_scan_pending', op_id), 'v', null),
        jsonb_build_object('k', 'set', 'p', jsonb_build_array('zoew_scan_history_cod_dod', target_id, 'scanPending'), 'v', null),
        jsonb_build_object('k', 'set', 'p', jsonb_build_array('zoew_barcode_registry', reg_key), 'v', jsonb_build_object('v', 2, 'intent', op_id, 'actorUid', actor, 'birth', birth)),
        jsonb_build_object('k', 'inc', 'p', jsonb_build_array('zoew_daily_revenue_cod_dod', scan_date, 'codDollar'), 'd', cod),
        jsonb_build_object('k', 'inc', 'p', jsonb_build_array('zoew_daily_revenue_cod_dod', scan_date, 'dodDollar'), 'd', dod),
        jsonb_build_object('k', 'inc', 'p', jsonb_build_array('zoew_daily_revenue_cod_dod', scan_date, 'totalCount'), 'd', 1),
        jsonb_build_object('k', 'inc', 'p', jsonb_build_array('zoew_monthly_revenue_cod_dod', month, 'codDollar'), 'd', cod),
        jsonb_build_object('k', 'inc', 'p', jsonb_build_array('zoew_monthly_revenue_cod_dod', month, 'dodDollar'), 'd', dod),
        jsonb_build_object('k', 'inc', 'p', jsonb_build_array('zoew_monthly_revenue_cod_dod', month, 'totalCount'), 'd', 1))));
    for step in select e.value from jsonb_array_elements(steps) e loop
        res := private.zoe_apply(p_tenant, op_id || '_' || (step ->> 'n'), step -> 'ops', true, false);
        if res -> 'ok' is distinct from 'true'::jsonb or res -> 'replayed' = 'true'::jsonb then
            raise exception 'scan-step-failed' using errcode = 'PT409', detail = step ->> 'n';
        end if;
    end loop;
    report := private.zoe_scan_inspect_v1(p_tenant, prepared, pickup_epoch);
    if report -> 'holderVerified' is distinct from 'true'::jsonb then
        raise exception 'scan-holder-unverified' using errcode = 'PT409';
    end if;

    if closed then
        day := to_char(to_timestamp(closed_at / 1000.0) at time zone 'Asia/Phnom_Penh', 'YYYY-MM-DD');
        if report -> 'collectedSaved' = 'false'::jsonb then
            begin
                perform private.zoe_apply(p_tenant, op_id || '_7', jsonb_build_array(jsonb_build_object('k', 'set',
                    'p', jsonb_build_array('zoew_daily_collected_cod_dod', day, reg_key), 'v', jsonb_build_object('c', cod, 'd', dod))), true, false);
            exception when others then
                null;
            end;
        end if;
        select d.value into pickup from public.zoe_docs d
        where d.tenant_id = p_tenant and d.root = 'zoew_daily_pickup_cod_dod' and d.key = scan_date and d.value is not null;
        if pickup is not null and (pickup ? 'pickupRevision' or pickup ? 'pickupResetEpoch') then
            has_meta := true;
            if jsonb_typeof(pickup -> 'pickupRevision') = 'number' and jsonb_typeof(pickup -> 'pickupResetEpoch') = 'number' then
                rev := (pickup ->> 'pickupRevision')::numeric;
                epoch := (pickup ->> 'pickupResetEpoch')::numeric;
            else
                rev := -1;
            end if;
        end if;
        if report -> 'pickupSaved' = 'false'::jsonb and report -> 'pickupResetCancelled' = 'false'::jsonb
            and rev = trunc(rev) and epoch = trunc(epoch) and rev < 9007199254740990 and epoch >= 0 and epoch <= 9007199254740990
            and (has_meta and rev >= 1 or not has_meta and rev = 0 and epoch = 0)
            and (pickup_epoch is null or epoch = pickup_epoch) then
            phone_key := left(regexp_replace(regexp_replace(phone, '[\U00010000-\U0010FFFF]', '__', 'g'), '[^a-zA-Z0-9_-]', '_', 'g'), 64);
            if phone = 'គ្មានលេខ' or phone_key = '' then
                phone_key := '__item_' || target_id;
            end if;
            pick_set := case when jsonb_typeof(pickup -> 'pickedUpBarcodes') = 'object' then pickup -> 'pickedUpBarcodes' else '{}'::jsonb end
                || jsonb_build_object(reg_key, phone_key);
            pick_record := jsonb_build_object('pickupRevision', rev + 1, 'pickupResetEpoch', epoch,
                'packagesPickedUp', (select count(*) from jsonb_object_keys(pick_set)),
                'pickedUpPhones', (select jsonb_object_agg(t.v, t.n) from (select e.value #>> '{}' as v, count(*) as n from jsonb_each(pick_set) e
                    where jsonb_typeof(e.value) = 'string' and e.value #>> '{}' <> '' group by 1) t),
                'pickedUpBarcodes', pick_set);
            if pickup ? 'pickupResetApplied' then
                if pickup #> '{pickupResetApplied,afterEpoch}' = to_jsonb(epoch)
                    and jsonb_typeof(pickup #> '{pickupResetApplied,afterRevision}') = 'number'
                    and (pickup #>> '{pickupResetApplied,afterRevision}')::numeric <= rev + 1 then
                    pick_record := pick_record || jsonb_build_object('pickupResetApplied', pickup -> 'pickupResetApplied');
                else
                    pick_record := null;
                end if;
            end if;
            if pick_record is not null then
                begin
                    perform private.zoe_apply(p_tenant, op_id || '_8', jsonb_build_array(jsonb_build_object('k', 'set',
                        'p', jsonb_build_array('zoew_daily_pickup_cod_dod', scan_date), 'v', pick_record)), true, false);
                exception when others then
                    null;
                end;
            end if;
        end if;
        report := private.zoe_scan_inspect_v1(p_tenant, prepared, pickup_epoch);
    end if;
    return jsonb_build_object('opId', op_id, 'status', 'applied', 'replayed', false, 'code', code, 'registryKey', reg_key,
        'targetId', target_id, 'itemId', target_id, 'scanDate', scan_date, 'merged', merged, 'barcode', new_barcode) || report;
end
$$;

create or replace function public.zoe_scan_commit_v3(p_expected_tenant uuid, p_items jsonb) returns jsonb
language sql volatile security invoker set search_path = ''
as $$
    select private.zoe_batch_commit_v1(p_expected_tenant, p_items, 'scan')
$$;

create or replace function private.zoe_barcode_source_guard_v1() returns trigger
language plpgsql volatile set search_path = ''
as $$
begin
    -- ការសរសេររបស់ Admin (`zoe_admin_write` តាម service_role) រំលងដូច Admin SDK របស់ Firebase រំលង rules ៖ ជួសជុល/កត់ប្រភពទិន្នន័យចាស់បាន
    if current_setting('zoe.restore_admin_tenant', true) = new.tenant_id::text
        and current_setting('role', true) in ('service_role', 'postgres', 'none') then return new; end if;
    if exists (
        with o as (
            select x.b, row_number() over (partition by x.b -> 'code' order by x.n) as k
            from jsonb_array_elements(coalesce(private.zoe_scan_barcodes_v1(old.value -> 'barcodes'), '[]'::jsonb)) with ordinality x(b, n)
            where jsonb_typeof(x.b -> 'code') = 'string'
        ), n as (
            select x.b, row_number() over (partition by x.b -> 'code' order by x.n) as k
            from jsonb_array_elements(coalesce(private.zoe_scan_barcodes_v1(new.value -> 'barcodes'), '[]'::jsonb)) with ordinality x(b, n)
            where jsonb_typeof(x.b -> 'code') = 'string'
        )
        select 1
        from o join n on n.b -> 'code' = o.b -> 'code' and n.k = o.k
        where n.b -> 'src' is distinct from o.b -> 'src'
            or o.b -> 'src' is distinct from '"sheet"'::jsonb
                and (not (n.b -> 'cod' is not distinct from o.b -> 'cod' or o.b -> 'cod' is null and n.b -> 'cod' = '0'::jsonb)
                    or not (n.b -> 'dod' is not distinct from o.b -> 'dod' or o.b -> 'dod' is null and n.b -> 'dod' = '0'::jsonb))
    ) then
        raise exception 'permission_denied' using errcode = '42501';
    end if;
    return new;
end
$$;

drop trigger if exists zoe_docs_barcode_source_guard on public.zoe_docs;

create trigger zoe_docs_barcode_source_guard
before update on public.zoe_docs
for each row
when (new.root in ('zoew_scan_history_cod_dod', 'zoew_recently_deleted_cod_dod') and old.value is not null and new.value is not null
    and old.value -> 'barcodes' is distinct from new.value -> 'barcodes')
execute function private.zoe_barcode_source_guard_v1();

revoke all on function private.zoe_scan_commit_item_v1(uuid, uuid, jsonb), private.zoe_barcode_source_guard_v1()
    from public, anon, authenticated, service_role;
revoke all on function public.zoe_scan_commit_v3(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.zoe_scan_commit_v3(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';
