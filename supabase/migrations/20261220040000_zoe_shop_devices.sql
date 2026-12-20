create function private.list_my_shop_devices()
returns table (closer text, model text, platform text)
language plpgsql stable security definer set search_path = ''
as $$
declare
    v_tenant uuid;
begin
    if auth.uid() is null then
        raise exception 'no-account' using errcode = '42501';
    end if;
    v_tenant := private.current_tenant_id();
    if v_tenant is null then
        raise exception 'shop-inactive' using errcode = '42501';
    end if;
    return query
        select substr(encode(pg_catalog.sha256(convert_to('zoew-closer:' || d.serial, 'UTF8')), 'hex'), 1, 8), d.model, d.platform
        from public.member_devices d
        where d.tenant_id = v_tenant
        order by d.last_seen desc, d.serial
        limit 30;
end
$$;

create function public.list_my_shop_devices()
returns table (closer text, model text, platform text)
language sql stable security invoker set search_path = ''
as $$
    select * from private.list_my_shop_devices()
$$;

revoke all on function private.list_my_shop_devices(), public.list_my_shop_devices()
    from public, anon, authenticated, service_role;
grant execute on function private.list_my_shop_devices(), public.list_my_shop_devices()
    to authenticated;

notify pgrst, 'reload schema';
