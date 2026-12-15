create or replace function private.note_my_device(p_serial text, p_model text, p_platform text)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
    v_uid uuid := auth.uid();
    v_tenant uuid;
    v_serial text := lower(btrim(coalesce(p_serial, '')));
    v_model text := btrim(coalesce(p_model, ''));
    v_platform text := btrim(coalesce(p_platform, ''));
begin
    if v_uid is null then
        raise exception 'no-account' using errcode = '42501';
    end if;
    v_tenant := private.current_tenant_id();
    if v_tenant is null then
        raise exception 'shop-inactive' using errcode = '42501';
    end if;
    if v_serial !~ '^[0-9a-f]{8,64}$' or char_length(v_model) > 80 or char_length(v_platform) > 40
        or v_model ~ '[[:cntrl:]]' or v_platform ~ '[[:cntrl:]]' then
        raise exception 'device-invalid' using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('zoe_member_devices:' || v_tenant::text, 0));
    insert into public.member_devices as d (tenant_id, serial, user_id, model, platform)
    values (v_tenant, v_serial, v_uid, v_model, v_platform)
    on conflict (tenant_id, serial) do update
        set user_id = excluded.user_id, model = excluded.model, platform = excluded.platform, last_seen = now()
        where d.user_id is distinct from excluded.user_id or d.model <> excluded.model or d.platform <> excluded.platform
            or d.last_seen < now() - interval '4 minutes';
    delete from public.member_devices d
    where d.tenant_id = v_tenant and d.serial in (
        select x.serial from public.member_devices x where x.tenant_id = v_tenant
        order by x.last_seen desc, x.serial offset 30
    );
    return true;
end
$$;

notify pgrst, 'reload schema';
