create table private.zoe_sheet_scans (
    tenant_id uuid not null references public.tenants(id) on delete cascade,
    op_id text not null,
    primary key (tenant_id, op_id)
);
alter table private.zoe_sheet_scans enable row level security;
revoke all on private.zoe_sheet_scans from public, anon, authenticated, service_role;

insert into private.zoe_sheet_scans (tenant_id, op_id)
select distinct d.tenant_id, b.value ->> 'scanIntent'
from public.zoe_docs d, jsonb_array_elements(coalesce(private.zoe_scan_barcodes_v1(d.value -> 'barcodes'), '[]'::jsonb)) b
where d.root in ('zoew_scan_history_cod_dod', 'zoew_recently_deleted_cod_dod') and d.value is not null
    and b.value -> 'src' = '"sheet"'::jsonb and jsonb_typeof(b.value -> 'scanIntent') = 'string'
on conflict do nothing;

create or replace function private.zoe_utf16_length(p_text text) returns integer
language plpgsql immutable parallel safe set search_path = ''
as $$
begin
    if octet_length(p_text) = char_length(p_text) then return char_length(p_text); end if;
    return char_length(p_text) + (select count(*)::integer from regexp_matches(p_text, '[\U00010000-\U0010FFFF]', 'g'));
end
$$;

create or replace function private.zoe_now_ms() returns bigint
language plpgsql volatile set search_path = ''
as $$
begin
    return floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
end
$$;

create or replace function private.zoe_json_array(p_items jsonb[]) returns jsonb
language plpgsql immutable set search_path = ''
as $$
begin
    if coalesce(cardinality(p_items), 0) = 0 then return '[]'::jsonb; end if;
    if array_ndims(p_items) = 1 then
        if array_position(p_items, null) is null then return to_jsonb(p_items); end if;
    end if;
    return (select coalesce(('[' || string_agg(u.x::text, ',' order by u.n) || ']')::jsonb, '[]'::jsonb) from unnest(p_items) with ordinality as u(x, n));
end
$$;

create or replace function private.zoe_key_ok(p_key text) returns boolean
language plpgsql immutable set search_path = ''
as $$
begin
    return p_key is not null and octet_length(p_key) between 1 and 768 and p_key !~ '[\]\[.#$/\x01-\x1f\x7f]';
end
$$;

create or replace function private.zoe_doc_barcode_codes(p_value jsonb) returns text[]
language plpgsql immutable parallel safe set search_path = ''
as $$
declare
    list jsonb := p_value -> 'barcodes';
begin
    if jsonb_typeof(list) = 'object' and list - '0' = '{}'::jsonb or jsonb_typeof(list) = 'array' and jsonb_array_length(list) = 1 then
        list := case jsonb_typeof(list) when 'object' then list -> '0' else list -> 0 end -> 'code';
        if jsonb_typeof(list) = 'string' then return array[list #>> '{}']; end if;
        return '{}'::text[];
    end if;
    return (select coalesce(array_agg(distinct x.b ->> 'code'), '{}'::text[])
        from (
            select e.value as b
            from jsonb_each(case when jsonb_typeof(list) = 'object' then list else '{}'::jsonb end) e
            union all
            select e.value as b
            from jsonb_array_elements(case when jsonb_typeof(list) = 'array' then list else '[]'::jsonb end) e
        ) x
        where jsonb_typeof(x.b) = 'object' and jsonb_typeof(x.b -> 'code') = 'string');
end
$$;

create or replace function private.zoe_barcode_source_guard_v1() returns trigger
language plpgsql volatile security definer set search_path = ''
as $$
declare
    fresh jsonb := new.value -> 'barcodes';
    prior jsonb := '[]'::jsonb;
    pending jsonb := new.value -> 'scanPending';
    rest jsonb;
    item jsonb;
    was jsonb;
    slot integer;
    unproven jsonb := '[]'::jsonb;
begin
    if jsonb_typeof(fresh -> '0') = 'object' and fresh - '0' = '{}'::jsonb then fresh := jsonb_build_array(fresh -> '0');
    elsif jsonb_typeof(fresh) is distinct from 'array' then fresh := coalesce(private.zoe_scan_barcodes_v1(fresh), '[]'::jsonb); end if;
    if current_setting('zoe.restore_admin_tenant', true) = new.tenant_id::text
        and current_setting('role', true) in ('service_role', 'postgres', 'none') then
        insert into private.zoe_sheet_scans (tenant_id, op_id)
        select distinct new.tenant_id, b.value ->> 'scanIntent' from jsonb_array_elements(fresh) b
        where b.value -> 'src' = '"sheet"'::jsonb and jsonb_typeof(b.value -> 'scanIntent') = 'string'
        on conflict do nothing;
        return null;
    end if;
    if tg_op = 'UPDATE' then
        prior := coalesce(old.value -> 'barcodes', prior);
        if jsonb_typeof(prior -> '0') = 'object' and prior - '0' = '{}'::jsonb then prior := jsonb_build_array(prior -> '0');
        elsif jsonb_typeof(prior) <> 'array' then prior := coalesce(private.zoe_scan_barcodes_v1(prior), '[]'::jsonb); end if;
    end if;
    rest := prior;
    if prior = '[]'::jsonb and pending is null then unproven := fresh; end if;
    for place in 0 .. case when unproven = '[]'::jsonb then jsonb_array_length(fresh) else 0 end - 1 loop
        item := fresh -> place;
        continue when jsonb_typeof(item -> 'code') is distinct from 'string';
        was := prior -> place;
        if was -> 'code' is distinct from item -> 'code' or rest is distinct from prior then
            select x.value, x.n - 1 into was, slot from jsonb_array_elements(rest) with ordinality x(value, n) where x.value -> 'code' = item -> 'code' order by x.n limit 1;
            if was is not null then rest := rest - slot; end if;
        end if;
        if was is null then
            continue when pending -> 'code' = item -> 'code' and pending -> 'intent' = item -> 'scanIntent' and item -> 'src' is distinct from '"sheet"'::jsonb
                and (select count(*) from jsonb_array_elements(fresh) x where x.value -> 'code' = item -> 'code') = 1;
            unproven := unproven || jsonb_build_array(item);
            continue;
        else
            continue when item -> 'src' is not distinct from was -> 'src'
                and (was -> 'src' is not distinct from '"sheet"'::jsonb
                    or (item -> 'cod' is not distinct from was -> 'cod' or was -> 'cod' is null and item -> 'cod' = '0'::jsonb)
                        and (item -> 'dod' is not distinct from was -> 'dod' or was -> 'dod' is null and item -> 'dod' = '0'::jsonb));
        end if;
        raise exception 'permission_denied' using errcode = '42501';
    end loop;
    if unproven = '[]'::jsonb then return null; end if;
    if pending is not null then
        insert into private.zoe_sheet_scans (tenant_id, op_id)
        select new.tenant_id, s.key from public.zoe_docs s
        where s.tenant_id = new.tenant_id and s.root = 'zoew_scan_operations' and s.key = pending ->> 'intent' and s.value -> 'phase' = '"prepared"'::jsonb
            and unproven @> jsonb_build_array(jsonb_build_object('code', s.value -> 'code', 'src', 'sheet'))
        on conflict do nothing;
    end if;
    if exists (
        select 1
        from (
            select x.value as b, case when x.value ->> 'code' ~ '^[A-Z0-9_-]+$' then x.value ->> 'code' else private.zoe_purge_registry_key_v1(x.value ->> 'code') end as key
            from jsonb_array_elements(unproven) x
            where jsonb_typeof(x.value -> 'code') = 'string'
        ) u
        join public.zoe_docs r on r.tenant_id = new.tenant_id and r.root = 'zoew_barcode_registry' and r.key = u.key
        join public.zoe_docs s on s.tenant_id = new.tenant_id and s.root = 'zoew_scan_operations' and s.key = r.value ->> 'intent' and s.value is not null
        where new.value -> 'scanDate' is distinct from s.value -> 'scanDate'
            or case when u.b -> 'src' = '"sheet"'::jsonb then not exists (select 1 from private.zoe_sheet_scans k where k.tenant_id = new.tenant_id and k.op_id = s.key)
                else (coalesce(u.b -> 'cod', '0'::jsonb) is distinct from s.value -> 'cod' or coalesce(u.b -> 'dod', '0'::jsonb) is distinct from s.value -> 'dod')
                    and (s.value ->> 'birth')::numeric >= 1797984000000 end
    ) then
        raise exception 'permission_denied' using errcode = '42501';
    end if;
    return null;
end
$$;

create or replace function private.zoe_row_day_guard_v1() returns trigger
language plpgsql volatile set search_path = ''
as $$
begin
    if current_setting('zoe.restore_admin_tenant', true) = new.tenant_id::text
        and current_setting('role', true) in ('service_role', 'postgres', 'none') then return null; end if;
    raise exception 'permission_denied' using errcode = '42501';
end
$$;

create or replace function private.zoe_ledger_key_guard_v1() returns trigger
language plpgsql volatile set search_path = ''
as $$
declare
    latest text := to_char(to_timestamp(private.zoe_now_ms() / 1000.0 + 86400) at time zone 'Asia/Phnom_Penh', 'YYYY-MM-DD');
begin
    if current_setting('zoe.restore_admin_tenant', true) = new.tenant_id::text
        and current_setting('role', true) in ('service_role', 'postgres', 'none') then return null; end if;
    if new.root = 'zoew_monthly_revenue_cod_dod' and new.key ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' and new.key <= left(latest, 7)
        or new.root = 'zoew_daily_revenue_cod_dod' and new.key ~ '^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' and new.key <= latest then return null; end if;
    raise exception 'permission_denied' using errcode = '42501';
end
$$;

drop trigger if exists zoe_docs_barcode_source_guard on public.zoe_docs;
drop trigger if exists zoe_docs_barcode_first_guard on public.zoe_docs;
drop trigger if exists zoe_docs_row_day_guard on public.zoe_docs;
drop trigger if exists zoe_docs_ledger_key_first on public.zoe_docs;
drop trigger if exists zoe_docs_ledger_key_again on public.zoe_docs;

create trigger zoe_docs_barcode_source_guard
after update on public.zoe_docs
for each row
when (new.root in ('zoew_scan_history_cod_dod', 'zoew_recently_deleted_cod_dod') and new.value is not null
    and old.value -> 'barcodes' is distinct from new.value -> 'barcodes')
execute function private.zoe_barcode_source_guard_v1();

create trigger zoe_docs_barcode_first_guard
after insert on public.zoe_docs
for each row
when (new.root in ('zoew_scan_history_cod_dod', 'zoew_recently_deleted_cod_dod') and new.value is not null)
execute function private.zoe_barcode_source_guard_v1();

create trigger zoe_docs_row_day_guard
after update on public.zoe_docs
for each row
when (new.root in ('zoew_scan_history_cod_dod', 'zoew_recently_deleted_cod_dod') and old.value is not null and new.value is not null
    and old.value -> 'scanDate' is not null and old.value -> 'scanDate' is distinct from new.value -> 'scanDate')
execute function private.zoe_row_day_guard_v1();

create trigger zoe_docs_ledger_key_first
after insert on public.zoe_docs
for each row
when (new.root in ('zoew_daily_revenue_cod_dod', 'zoew_monthly_revenue_cod_dod') and new.value is not null)
execute function private.zoe_ledger_key_guard_v1();

create trigger zoe_docs_ledger_key_again
after update on public.zoe_docs
for each row
when (new.root in ('zoew_daily_revenue_cod_dod', 'zoew_monthly_revenue_cod_dod') and old.value is null and new.value is not null)
execute function private.zoe_ledger_key_guard_v1();

revoke all on function private.zoe_barcode_source_guard_v1(), private.zoe_row_day_guard_v1(),
    private.zoe_ledger_key_guard_v1()
    from public, anon, authenticated, service_role;
