create index if not exists zoe_daily_deltas_tenant_doc_seq_idx
    on private.zoe_daily_deltas (tenant_id, root, key, seq);

create or replace function private.zoe_daily_diff(p_old jsonb, p_new jsonb, p_path text[] default '{}')
returns table (path text[], value jsonb)
language plpgsql immutable security invoker set search_path = ''
as $$
declare
    field text;
    old_v jsonb;
    new_v jsonb;
begin
    if p_old is not distinct from p_new then return; end if;
    if jsonb_typeof(p_old) = 'object' and jsonb_typeof(p_new) = 'object' then
        for field, old_v, new_v in
            select coalesce(o.key, n.key), o.value, n.value
            from jsonb_each(p_old) o
            full outer join jsonb_each(p_new) n on n.key = o.key
            where o.value is distinct from n.value
        loop
            if new_v is null then
                path := p_path || field; value := null; return next;
            elsif old_v is null then
                path := p_path || field; value := new_v; return next;
            else
                return query select d.path, d.value from private.zoe_daily_diff(old_v, new_v, p_path || field) d;
            end if;
        end loop;
    else
        path := p_path; value := p_new; return next;
    end if;
end
$$;

create or replace function public.zoe_pull_delta(p_since bigint, p_limit integer default 2000, p_full_head bigint default null)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
    result jsonb := public.zoe_pull(p_since, p_limit, p_full_head);
    tenant uuid := private.current_tenant_id();
    rows_out jsonb;
begin
    if p_since <= 0 or p_full_head is not null or (result ->> 'reset')::boolean then return result; end if;
    select coalesce(jsonb_agg(
        case when jsonb_typeof(r.row_value -> 'v') = 'object' and exists (
            select 1 from private.zoe_daily_delta_heads h where h.tenant_id = tenant
                and h.root = r.row_value ->> 'r' and h.key = r.row_value ->> 'k' and h.base_seq <= p_since
        ) then
            (r.row_value - 'v') || jsonb_build_object('d', coalesce((
                select jsonb_agg(jsonb_build_object('p', d.path, 'v', d.value) order by d.seq, d.path)
                from private.zoe_daily_deltas d where d.tenant_id = tenant
                    and d.root = r.row_value ->> 'r' and d.key = r.row_value ->> 'k'
                    and d.seq > p_since and d.seq <= (r.row_value ->> 's')::bigint
            ), '[]'::jsonb))
        else r.row_value end
        order by r.ord
    ), '[]'::jsonb)
    into rows_out
    from jsonb_array_elements(result -> 'rows') with ordinality as r(row_value, ord);
    return jsonb_set(result, '{rows}', rows_out);
end
$$;

revoke all on function private.zoe_daily_diff(jsonb, jsonb, text[]) from public, anon, authenticated, service_role;
revoke all on function public.zoe_pull_delta(bigint, integer, bigint) from public, anon, authenticated, service_role;
grant execute on function public.zoe_pull_delta(bigint, integer, bigint) to authenticated;

notify pgrst, 'reload schema';
