create function private.zoe_restore_scope_base_ok_v1(p_base text) returns boolean
language sql immutable set search_path = ''
as $$
    select coalesce(length(p_base) between 8 and 2000
        and (p_base ~ '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:[0-9]{1,5})?$'
            or p_base ~ '^http://(127\.0\.0\.1|localhost)(:[0-9]{1,5})?$'), false)
$$;

create function private.zoe_admin_restore_policy_write_v1(p_tenant_id uuid, p_branch_code text, p_mode text, p_scope_base text, p_epoch bigint)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
    policy jsonb;
    reply jsonb;
begin
    policy := jsonb_build_object('v', 1, 'mode', p_mode, 'scope', p_scope_base || '#' || p_tenant_id::text,
        'branch', case when p_mode = 'local' then '' else p_branch_code end, 'epoch', p_epoch);
    if not private.zoe_restore_policy_ok_v1(policy) then
        raise exception 'restore-mode-invalid' using errcode = '22023';
    end if;
    reply := public.zoe_admin_write(p_tenant_id, 'restore_policy_' || replace(gen_random_uuid()::text, '-', ''),
        jsonb_build_array(jsonb_build_object('k', 'set', 'p', jsonb_build_array('zoew_restore_policy', 'shop'), 'v', policy)), false);
    if reply ->> 'ok' is distinct from 'true' then
        raise exception 'policy-changed' using errcode = 'P0001';
    end if;
    return policy;
end
$$;

create function private.admin_create_tenant_v2(p_name text, p_branch_code text, p_expires_at timestamptz, p_restore_mode text, p_restore_scope text)
returns public.tenants
language plpgsql volatile security definer set search_path = ''
as $$
declare
    created public.tenants;
begin
    if not (select private.is_platform_admin()) then
        raise exception 'forbidden' using errcode = '42501';
    end if;
    if p_restore_mode is null or p_restore_mode not in ('palm', 'cookie', 'local') then
        raise exception 'restore-mode-invalid' using errcode = '22023';
    end if;
    if not private.zoe_restore_scope_base_ok_v1(p_restore_scope) then
        raise exception 'restore-scope-invalid' using errcode = '22023';
    end if;
    select * into created from private.admin_create_tenant(p_name, p_branch_code, p_expires_at);
    perform private.zoe_admin_restore_policy_write_v1(created.id, created.branch_code, p_restore_mode, p_restore_scope, 1);
    return created;
end
$$;

create function private.admin_set_restore_policy(p_tenant_id uuid, p_restore_mode text, p_restore_scope text, p_expected_epoch bigint)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
    tenant public.tenants;
    current_policy jsonb;
    current_epoch bigint := 0;
begin
    if not (select private.is_platform_admin()) then
        raise exception 'forbidden' using errcode = '42501';
    end if;
    if p_restore_mode is null or p_restore_mode not in ('palm', 'cookie', 'local') then
        raise exception 'restore-mode-invalid' using errcode = '22023';
    end if;
    if not private.zoe_restore_scope_base_ok_v1(p_restore_scope) then
        raise exception 'restore-scope-invalid' using errcode = '22023';
    end if;
    if p_tenant_id is null then
        raise exception 'tenant-not-found' using errcode = 'P0002';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('zoew_restore_policy:' || p_tenant_id::text, 0));
    select * into tenant from public.tenants t where t.id = p_tenant_id;
    if tenant.id is null then
        raise exception 'tenant-not-found' using errcode = 'P0002';
    end if;
    select d.value into current_policy from public.zoe_docs d
    where d.tenant_id = p_tenant_id and d.root = 'zoew_restore_policy' and d.key = 'shop' and d.value is not null;
    if jsonb_typeof(current_policy -> 'epoch') = 'number'
        and (current_policy ->> 'epoch')::numeric between 1 and 9007199254740989
        and (current_policy ->> 'epoch')::numeric = trunc((current_policy ->> 'epoch')::numeric) then
        current_epoch := (current_policy ->> 'epoch')::bigint;
    end if;
    if p_expected_epoch is distinct from current_epoch then
        raise exception 'policy-changed' using errcode = 'P0001';
    end if;
    return private.zoe_admin_restore_policy_write_v1(tenant.id, tenant.branch_code, p_restore_mode, p_restore_scope, current_epoch + 1);
end
$$;

create table private.zoe_restore_policy_events (
    id bigint generated always as identity primary key,
    tenant_id uuid not null,
    actor_uid uuid,
    actor_role text not null,
    previous_policy jsonb,
    policy jsonb,
    committed_at timestamptz not null default transaction_timestamp()
);
create index zoe_restore_policy_events_tenant_idx on private.zoe_restore_policy_events (tenant_id, id desc);
alter table private.zoe_restore_policy_events enable row level security;

create function private.zoe_restore_policy_event_v1() returns trigger
language plpgsql volatile security definer set search_path = ''
as $$
declare
    previous_value jsonb := case when tg_op in ('UPDATE', 'DELETE') then old.value end;
    next_value jsonb := case when tg_op in ('INSERT', 'UPDATE') then new.value end;
begin
    if previous_value is not distinct from next_value then
        return null;
    end if;
    insert into private.zoe_restore_policy_events (tenant_id, actor_uid, actor_role, previous_policy, policy)
    values (case when tg_op = 'DELETE' then old.tenant_id else new.tenant_id end, auth.uid(),
        coalesce(nullif(auth.role(), ''), current_user::text), previous_value, next_value);
    return null;
end
$$;

create trigger zoe_restore_policy_event_write after insert or update on public.zoe_docs
    for each row when (new.root = 'zoew_restore_policy') execute function private.zoe_restore_policy_event_v1();
create trigger zoe_restore_policy_event_delete after delete on public.zoe_docs
    for each row when (old.root = 'zoew_restore_policy') execute function private.zoe_restore_policy_event_v1();

create function private.admin_restore_policies()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
    if not (select private.is_platform_admin()) then
        raise exception 'forbidden' using errcode = '42501';
    end if;
    return coalesce((
        select jsonb_object_agg(t.id::text, jsonb_build_object(
            'mode', d.value -> 'mode', 'scope', d.value -> 'scope', 'branch', d.value -> 'branch', 'epoch', d.value -> 'epoch',
            'valid', private.zoe_restore_policy_ok_v1(d.value)
                and right(d.value ->> 'scope', 37) = '#' || t.id::text
                and (d.value ->> 'mode' = 'local' or d.value ->> 'branch' = t.branch_code),
            'changedAt', floor(extract(epoch from e.committed_at) * 1000)::bigint,
            'changedBy', case when e.actor_role is null then null when u.email is not null then u.email::text
                when e.actor_role = 'service_role' then 'service_role' else 'SQL' end))
        from public.tenants t
        join public.zoe_docs d on d.tenant_id = t.id and d.root = 'zoew_restore_policy' and d.key = 'shop' and d.value is not null
        left join lateral (
            select ev.committed_at, ev.actor_uid, ev.actor_role from private.zoe_restore_policy_events ev
            where ev.tenant_id = t.id order by ev.id desc limit 1
        ) e on true
        left join auth.users u on u.id = e.actor_uid
    ), '{}'::jsonb);
end
$$;

create function public.admin_create_tenant_v2(p_name text, p_branch_code text, p_expires_at timestamptz, p_restore_mode text, p_restore_scope text)
returns public.tenants
language sql volatile security invoker set search_path = ''
as $$
    select * from private.admin_create_tenant_v2(p_name, p_branch_code, p_expires_at, p_restore_mode, p_restore_scope)
$$;

create function public.admin_set_restore_policy(p_tenant_id uuid, p_restore_mode text, p_restore_scope text, p_expected_epoch bigint)
returns jsonb
language sql volatile security invoker set search_path = ''
as $$
    select private.admin_set_restore_policy(p_tenant_id, p_restore_mode, p_restore_scope, p_expected_epoch)
$$;

create function public.admin_restore_policies()
returns jsonb
language sql stable security invoker set search_path = ''
as $$
    select private.admin_restore_policies()
$$;

revoke all on function private.zoe_restore_scope_base_ok_v1(text),
    private.zoe_admin_restore_policy_write_v1(uuid, text, text, text, bigint),
    private.zoe_restore_policy_event_v1()
    from public, anon, authenticated, service_role;
revoke all on private.zoe_restore_policy_events from public, anon, authenticated, service_role;

revoke all on function private.admin_create_tenant_v2(text, text, timestamptz, text, text),
    private.admin_set_restore_policy(uuid, text, text, bigint),
    private.admin_restore_policies(),
    public.admin_create_tenant_v2(text, text, timestamptz, text, text),
    public.admin_set_restore_policy(uuid, text, text, bigint),
    public.admin_restore_policies()
    from public, anon, authenticated, service_role;
grant execute on function private.admin_create_tenant_v2(text, text, timestamptz, text, text),
    private.admin_set_restore_policy(uuid, text, text, bigint),
    private.admin_restore_policies(),
    public.admin_create_tenant_v2(text, text, timestamptz, text, text),
    public.admin_set_restore_policy(uuid, text, text, bigint),
    public.admin_restore_policies()
    to authenticated;

notify pgrst, 'reload schema';
