create table private.zoe_admin_events (
    id bigint generated always as identity primary key,
    tenant_id uuid,
    actor_uid uuid,
    actor_role text not null,
    subject text not null,
    action text not null,
    before_value jsonb,
    after_value jsonb,
    committed_at timestamptz not null default transaction_timestamp()
);
create index zoe_admin_events_tenant_idx on private.zoe_admin_events (tenant_id, id desc);
alter table private.zoe_admin_events enable row level security;

create function private.zoe_admin_event_v1() returns trigger
language plpgsql volatile security definer set search_path = ''
as $$
declare
    previous_row jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
    next_row jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
    this_row jsonb := coalesce(next_row, previous_row);
    kept text[] := case tg_table_name
        when 'tenants' then array['name', 'branch_code', 'expires_at', 'revoked']
        when 'tenant_members' then array['user_id', 'username', 'role']
        when 'tenant_invites' then array['role', 'max_uses', 'used_count', 'expires_at', 'revoked']
        when 'member_reset_codes' then array['user_id', 'expires_at', 'used']
        else array['user_id'] end;
    previous_value jsonb;
    next_value jsonb;
    shop uuid;
begin
    if previous_row is not null then
        select jsonb_object_agg(k, previous_row -> k) into previous_value from unnest(kept) k;
    end if;
    if next_row is not null then
        select jsonb_object_agg(k, next_row -> k) into next_value from unnest(kept) k;
    end if;
    if previous_value is not distinct from next_value then
        return null;
    end if;
    shop := case tg_table_name
        when 'tenants' then (this_row ->> 'id')::uuid
        when 'member_reset_codes' then (select m.tenant_id from public.tenant_members m where m.user_id = (this_row ->> 'user_id')::uuid)
        else (this_row ->> 'tenant_id')::uuid end;
    insert into private.zoe_admin_events (tenant_id, actor_uid, actor_role, subject, action, before_value, after_value)
    values (shop, auth.uid(), coalesce(nullif(auth.role(), ''), current_user::text), tg_table_name, lower(tg_op), previous_value, next_value);
    return null;
end
$$;

create trigger zoe_admin_event after insert or update or delete on public.tenants
    for each row execute function private.zoe_admin_event_v1();
create trigger zoe_admin_event after insert or update or delete on public.tenant_members
    for each row execute function private.zoe_admin_event_v1();
create trigger zoe_admin_event after insert or update or delete on public.tenant_invites
    for each row execute function private.zoe_admin_event_v1();
create trigger zoe_admin_event after insert or update or delete on public.member_reset_codes
    for each row execute function private.zoe_admin_event_v1();
create trigger zoe_admin_event after insert or update or delete on public.platform_admins
    for each row execute function private.zoe_admin_event_v1();

revoke all on function private.zoe_admin_event_v1() from public, anon, authenticated, service_role;
revoke all on private.zoe_admin_events from public, anon, authenticated, service_role;
