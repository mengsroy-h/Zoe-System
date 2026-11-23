create or replace function private.zoe_broadcast_seq() returns trigger
language plpgsql volatile security definer set search_path = ''
as $$
begin
    if current_setting('zoe.defer_broadcast', true) = 'on' then
        return null;
    end if;
    begin
        perform realtime.send(jsonb_build_object('seq', new.seq), 'seq', 'zoe:' || new.tenant_id::text, true);
    exception when others then
        null;
    end;
    return null;
end
$$;

create or replace function private.zoe_scan_number_v1(p_value jsonb) returns numeric
language plpgsql immutable set search_path = ''
as $$
declare
    head text;
begin
    if jsonb_typeof(p_value) = 'number' then
        return (p_value #>> '{}')::numeric;
    end if;
    if jsonb_typeof(p_value) = 'string' then
        head := substring(p_value #>> '{}' from '^[[:space:]]*([+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]{1,3})?)');
        if head is not null then
            return head::numeric;
        end if;
    end if;
    return 0;
end
$$;

create or replace function private.zoe_scan_stored_money_v1(p_value jsonb) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
    v numeric;
begin
    if jsonb_typeof(p_value) is distinct from 'number' then
        return false;
    end if;
    v := (p_value #>> '{}')::numeric;
    return v >= 0 and round(v * 100) <= 9007199254740990 and abs(v - round(v * 100) / 100) <= 0.0000001;
end
$$;

create or replace function private.zoe_scan_bucket_valid_v1(p_value jsonb) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
    total numeric;
begin
    if jsonb_typeof(p_value) is distinct from 'object' then
        return false;
    end if;
    if not private.zoe_scan_stored_money_v1(p_value -> 'codDollar') or not private.zoe_scan_stored_money_v1(p_value -> 'dodDollar') then
        return false;
    end if;
    if (p_value ->> 'codDollar')::numeric > 268435456 or (p_value ->> 'dodDollar')::numeric > 268435456 then
        return false;
    end if;
    if jsonb_typeof(p_value -> 'totalCount') is distinct from 'number' then
        return false;
    end if;
    total := (p_value ->> 'totalCount')::numeric;
    return total = trunc(total) and total >= 0 and total < 9007199254740990;
end
$$;

create or replace function private.zoe_scan_inc_safe_v1(p_value jsonb, p_delta numeric) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
    v numeric := 0;
    nxt numeric;
begin
    if p_value is not null and p_value <> 'null'::jsonb then
        if not private.zoe_scan_stored_money_v1(p_value) then
            return false;
        end if;
        v := (p_value #>> '{}')::numeric;
    end if;
    if v > 268435456 then
        return false;
    end if;
    nxt := (v::float8 + p_delta::float8)::numeric;
    return nxt <= 268435456 and private.zoe_scan_stored_money_v1(to_jsonb(nxt))
        and round(nxt * 100) = round(v * 100) + round(p_delta * 100);
end
$$;

create or replace function private.zoe_scan_price_settled_v1(p_marker jsonb) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
    k text;
    v numeric;
begin
    if jsonb_typeof(p_marker) is distinct from 'object' or p_marker ->> 'phase' is distinct from 'settled'
        or coalesce(p_marker ->> 'outcome', '') not in ('committed', 'compensated') then
        return false;
    end if;
    if exists (select 1 from jsonb_object_keys(p_marker) x where x not in ('token', 'actorUid', 'code', 'slot', 'birth', 'rowBirth', 'scanDate',
        'priorCod', 'priorDod', 'wantCod', 'wantDod', 'phase', 'outcome')) then
        return false;
    end if;
    if not coalesce(jsonb_typeof(p_marker -> 'token') = 'string' and (p_marker ->> 'token') ~ '^price_[a-f0-9]{32}$'
        and jsonb_typeof(p_marker -> 'slot') = 'string' and (p_marker ->> 'slot') ~ '^(0|[1-9][0-9]{0,8})$'
        and jsonb_typeof(p_marker -> 'scanDate') = 'string' and (p_marker ->> 'scanDate') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        and jsonb_typeof(p_marker -> 'actorUid') = 'string' and private.zoe_utf16_length(p_marker ->> 'actorUid') between 1 and 2048
        and jsonb_typeof(p_marker -> 'code') = 'string' and private.zoe_utf16_length(p_marker ->> 'code') between 1 and 2048, false) then
        return false;
    end if;
    foreach k in array array['birth', 'rowBirth'] loop
        if jsonb_typeof(p_marker -> k) is distinct from 'number' then
            return false;
        end if;
        v := (p_marker ->> k)::numeric;
        if v <> trunc(v) or v < 0 or v > 9007199254740990 then
            return false;
        end if;
    end loop;
    foreach k in array array['priorCod', 'priorDod', 'wantCod', 'wantDod'] loop
        if jsonb_typeof(p_marker -> k) is distinct from 'number' then
            return false;
        end if;
        v := (p_marker ->> k)::numeric;
        if v < 0 or v > 90071992547409 or v <> round(v, 2) then
            return false;
        end if;
    end loop;
    return true;
end
$$;

create or replace function private.zoe_scan_barcodes_v1(p_value jsonb) returns jsonb
language sql immutable set search_path = ''
as $$
    select case
        when jsonb_typeof(p_value) = 'array' then (select coalesce(jsonb_agg(e.value order by e.n), '[]'::jsonb)
            from jsonb_array_elements(p_value) with ordinality e(value, n) where jsonb_typeof(e.value) = 'object')
        when jsonb_typeof(p_value) = 'object' then (select jsonb_agg(e.value order by e.key::numeric)
            from jsonb_each(p_value) e where e.key ~ '^[0-9]+$' and jsonb_typeof(e.value) = 'object')
        else null end
$$;

create or replace function private.zoe_scan_inspect_v1(p_tenant uuid, p_op jsonb, p_epoch bigint) returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
    code text := p_op ->> 'code';
    reg_key text := p_op ->> 'registryKey';
    closed_at bigint := (p_op ->> 'closedAt')::bigint;
    holders integer;
    holder_root text;
    holder_key text;
    holder_value jsonb;
    holder_ok boolean := false;
    collected_ok boolean := true;
    pickup_ok boolean := true;
    cancelled boolean := false;
    day text;
    cutoff text;
    leaf jsonb;
    pickup jsonb;
    epoch numeric := 0;
begin
    select count(*)::integer, min(d.root), min(d.key), (array_agg(d.value))[1] into holders, holder_root, holder_key, holder_value
    from public.zoe_docs d
    where d.tenant_id = p_tenant and d.root in ('zoew_scan_history_cod_dod', 'zoew_recently_deleted_cod_dod') and d.value is not null
        and private.zoe_doc_barcode_codes(d.value) @> array[code];
    if holders = 1 and holder_root = 'zoew_scan_history_cod_dod' and holder_key = p_op ->> 'targetId' then
        select count(*) = 1 and bool_and(coalesce(b.value -> 'createdAt' = p_op -> 'birth' and b.value ->> 'scanIntent' = p_op ->> 'id'
                and case when closed_at > 0 then b.value -> 'isClosed' = 'true'::jsonb and b.value -> 'closedAt' = p_op -> 'closedAt'
                    else b.value -> 'isClosed' = 'false'::jsonb and coalesce(b.value -> 'closedAt', 'null'::jsonb) in ('null'::jsonb, '0'::jsonb, 'false'::jsonb, '""'::jsonb) end, false))
            into holder_ok
        from jsonb_array_elements(coalesce(private.zoe_scan_barcodes_v1(holder_value -> 'barcodes'), '[]'::jsonb)) b
        where b.value ->> 'code' = code;
    end if;
    if closed_at > 0 then
        day := to_char(to_timestamp(closed_at / 1000.0) at time zone 'Asia/Phnom_Penh', 'YYYY-MM-DD');
        cutoff := to_char((to_timestamp(private.zoe_now_ms() / 1000.0) at time zone 'Asia/Phnom_Penh')::date - 6, 'YYYY-MM-DD');
        if day >= cutoff then
            select d.value -> reg_key into leaf from public.zoe_docs d
            where d.tenant_id = p_tenant and d.root = 'zoew_daily_collected_cod_dod' and d.key = day and d.value is not null;
            collected_ok := case when jsonb_typeof(leaf) = 'object' then coalesce((select count(*) from jsonb_object_keys(leaf)) = 2
                and leaf -> 'c' = p_op -> 'cod' and leaf -> 'd' = p_op -> 'dod', false) else false end;
        end if;
        select d.value into pickup from public.zoe_docs d
        where d.tenant_id = p_tenant and d.root = 'zoew_daily_pickup_cod_dod' and d.key = p_op ->> 'scanDate' and d.value is not null;
        if jsonb_typeof(pickup -> 'pickupResetEpoch') = 'number' then
            epoch := (pickup ->> 'pickupResetEpoch')::numeric;
        end if;
        if p_epoch is not null and epoch <> p_epoch then
            cancelled := true;
        else
            pickup_ok := coalesce(jsonb_typeof(pickup -> 'pickedUpBarcodes') = 'object' and (pickup -> 'pickedUpBarcodes') ? reg_key, false);
        end if;
    end if;
    return jsonb_build_object('holderVerified', coalesce(holder_ok, false), 'collectedSaved', collected_ok,
        'pickupSaved', pickup_ok, 'pickupResetCancelled', cancelled);
end
$$;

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
        'registryKey', 'birth', 'cod', 'dod', 'closed', 'closedAt', 'scanDate', 'phone', 'locker', 'newTargetId', 'pickupEpoch', 'payloadHash')) then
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
    end if;
    if p_expected_tenant is null or tenant <> p_expected_tenant or member_tenant is distinct from tenant then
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
        select coalesce(jsonb_agg(jsonb_build_object('r', d.root, 'k', d.key, 'v', d.value, 's', d.seq) order by d.seq, d.root, d.key), '[]'::jsonb)
            into out_docs
        from public.zoe_docs d where d.tenant_id = tenant and d.seq > start_seq;
    end if;
    return jsonb_build_object('ok', true, 'startSeq', start_seq, 'seq', end_seq, 'now', private.zoe_now_ms(), 'docs', out_docs, 'results', results);
end
$$;

create or replace function public.zoe_scan_commit_v1(p_expected_tenant uuid, p_items jsonb) returns jsonb
language sql volatile security invoker set search_path = ''
as $$
    select private.zoe_scan_commit_v1(p_expected_tenant, p_items)
$$;

revoke all on function private.zoe_broadcast_seq(), private.zoe_scan_number_v1(jsonb), private.zoe_scan_stored_money_v1(jsonb),
    private.zoe_scan_bucket_valid_v1(jsonb), private.zoe_scan_inc_safe_v1(jsonb, numeric), private.zoe_scan_price_settled_v1(jsonb),
    private.zoe_scan_barcodes_v1(jsonb), private.zoe_scan_inspect_v1(uuid, jsonb, bigint), private.zoe_scan_commit_item_v1(uuid, uuid, jsonb)
    from public, anon, authenticated, service_role;
revoke all on function private.zoe_scan_commit_v1(uuid, jsonb), public.zoe_scan_commit_v1(uuid, jsonb)
    from public, anon, authenticated, service_role;
grant execute on function private.zoe_scan_commit_v1(uuid, jsonb), public.zoe_scan_commit_v1(uuid, jsonb)
    to authenticated;

notify pgrst, 'reload schema';
