alter table public.member_devices
    add column label text not null default '' check (char_length(label) <= 40 and label !~ '[[:cntrl:]]');

drop function public.list_my_shop_devices();
drop function private.list_my_shop_devices();

create function private.list_my_shop_devices()
returns table (closer text, model text, platform text, label text)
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
        select substr(encode(pg_catalog.sha256(convert_to('zoew-closer:' || d.serial, 'UTF8')), 'hex'), 1, 8), d.model, d.platform, d.label
        from public.member_devices d
        where d.tenant_id = v_tenant
        order by d.last_seen desc, d.serial
        limit 30;
end
$$;

create function public.list_my_shop_devices()
returns table (closer text, model text, platform text, label text)
language sql stable security invoker set search_path = ''
as $$
    select * from private.list_my_shop_devices()
$$;

revoke all on function private.list_my_shop_devices(), public.list_my_shop_devices()
    from public, anon, authenticated, service_role;
grant execute on function private.list_my_shop_devices(), public.list_my_shop_devices()
    to authenticated;

create function private.set_my_shop_device_label(p_closer text, p_label text)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
    v_tenant uuid;
    v_closer text := lower(btrim(coalesce(p_closer, '')));
    v_label text := btrim(coalesce(p_label, ''));
    v_count integer;
begin
    if auth.uid() is null then
        raise exception 'no-account' using errcode = '42501';
    end if;
    v_tenant := (select private.current_tenant_id());
    if v_tenant is null then
        raise exception 'shop-inactive' using errcode = '42501';
    end if;
    if v_closer !~ '^[0-9a-f]{8}$' or char_length(v_label) > 40 or v_label ~ '[[:cntrl:]]' then
        raise exception 'label-invalid' using errcode = '22023';
    end if;
    update public.member_devices d
    set label = v_label
    where d.tenant_id = v_tenant
        and substr(encode(pg_catalog.sha256(convert_to('zoew-closer:' || d.serial, 'UTF8')), 'hex'), 1, 8) = v_closer;
    get diagnostics v_count = row_count;
    return v_count > 0;
end
$$;

create function public.set_my_shop_device_label(p_closer text, p_label text default '')
returns boolean
language sql volatile security invoker set search_path = ''
as $$
    select private.set_my_shop_device_label(p_closer, p_label)
$$;

revoke all on function private.set_my_shop_device_label(text, text), public.set_my_shop_device_label(text, text)
    from public, anon, authenticated, service_role;
grant execute on function private.set_my_shop_device_label(text, text), public.set_my_shop_device_label(text, text)
    to authenticated;

notify pgrst, 'reload schema';
