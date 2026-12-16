create table private.zto_palm_blobs (
    key text primary key,
    value text not null,
    etag text not null,
    metadata jsonb not null default '{}'::jsonb,
    updated_at timestamptz not null default now(),
    constraint zto_palm_blobs_key_ok check (
        key ~ '^palm-session/[a-z0-9][a-z0-9-]{0,31}/[A-Z0-9_-]{1,32}$'
        or key ~ '^palm-sites/[a-z0-9][a-z0-9-]{0,31}$'
        or key ~ '^palm-sign-v1/[0-9a-f]{64}$'),
    constraint zto_palm_blobs_value_size check (octet_length(value) <= 65536),
    constraint zto_palm_blobs_etag_ok check (etag ~ '^[0-9a-f-]{36}$'),
    constraint zto_palm_blobs_metadata_ok check (jsonb_typeof(metadata) = 'object' and octet_length(metadata::text) <= 2048)
);

create table private.zto_palm_store_secret (
    id boolean primary key default true check (id),
    secret_hash text not null check (secret_hash ~ '^[0-9a-f]{64}$'),
    changed_at timestamptz not null default now()
);

create table private.zto_palm_route (
    id boolean primary key default true check (id),
    route text not null check (route in ('netlify', 'edge')),
    changed_at timestamptz not null default now(),
    changed_by uuid
);
insert into private.zto_palm_route (id, route, changed_at, changed_by) values (true, 'netlify', now(), null);

create table private.zto_palm_probe (
    side text primary key check (side in ('netlify', 'edge')),
    fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
    seen_at timestamptz not null default now()
);

alter table private.zto_palm_blobs enable row level security;
alter table private.zto_palm_store_secret enable row level security;
alter table private.zto_palm_route enable row level security;
alter table private.zto_palm_probe enable row level security;
revoke all on table private.zto_palm_blobs, private.zto_palm_store_secret, private.zto_palm_route, private.zto_palm_probe
    from public, anon, authenticated, service_role;

create function private.zto_palm_store_allowed(p_secret text) returns boolean
language sql stable security definer set search_path = ''
as $$
    select coalesce(length(p_secret) between 32 and 256, false)
        and exists (
            select 1 from private.zto_palm_store_secret s
            where s.secret_hash = encode(sha256(convert_to('zoe-zto-palm-store:' || p_secret, 'UTF8')), 'hex'))
$$;

create function private.set_zto_palm_store_secret(p_secret text) returns text
language plpgsql volatile security definer set search_path = ''
as $$
begin
    if p_secret is null or length(p_secret) < 32 or length(p_secret) > 256 or p_secret !~ '^[A-Za-z0-9_-]+$' then
        raise exception 'secret must be 32-256 characters of A-Z a-z 0-9 _ -' using errcode = '22023';
    end if;
    insert into private.zto_palm_store_secret (id, secret_hash, changed_at)
    values (true, encode(sha256(convert_to('zoe-zto-palm-store:' || p_secret, 'UTF8')), 'hex'), now())
    on conflict (id) do update set secret_hash = excluded.secret_hash, changed_at = excluded.changed_at;
    return 'ok';
end
$$;

create function public.zto_palm_blob_get_v1(p_secret text, p_key text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
    hit private.zto_palm_blobs;
begin
    if not private.zto_palm_store_allowed(p_secret) then
        raise exception 'forbidden' using errcode = '42501';
    end if;
    select * into hit from private.zto_palm_blobs b where b.key = p_key;
    if hit.key is null then
        return jsonb_build_object('v', 1, 'found', false);
    end if;
    return jsonb_build_object('v', 1, 'found', true, 'value', hit.value, 'etag', hit.etag, 'metadata', hit.metadata);
end
$$;

create function public.zto_palm_blob_set_v1(p_secret text, p_key text, p_value text, p_metadata jsonb, p_mode text, p_etag text)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
    next_etag text := gen_random_uuid()::text;
    written text;
begin
    if not private.zto_palm_store_allowed(p_secret) then
        raise exception 'forbidden' using errcode = '42501';
    end if;
    if p_mode is null or p_mode not in ('new', 'match', 'any') or p_value is null
        or (p_mode = 'match' and (p_etag is null or p_etag = '')) then
        raise exception 'bad request' using errcode = '22023';
    end if;
    if p_mode = 'new' then
        insert into private.zto_palm_blobs as b (key, value, etag, metadata, updated_at)
        values (p_key, p_value, next_etag, coalesce(p_metadata, '{}'::jsonb), now())
        on conflict (key) do nothing
        returning b.etag into written;
    elsif p_mode = 'match' then
        update private.zto_palm_blobs as b
        set value = p_value, etag = next_etag, metadata = coalesce(p_metadata, '{}'::jsonb), updated_at = now()
        where b.key = p_key and b.etag = p_etag
        returning b.etag into written;
    else
        insert into private.zto_palm_blobs as b (key, value, etag, metadata, updated_at)
        values (p_key, p_value, next_etag, coalesce(p_metadata, '{}'::jsonb), now())
        on conflict (key) do update set value = excluded.value, etag = excluded.etag, metadata = excluded.metadata, updated_at = excluded.updated_at
        returning b.etag into written;
    end if;
    if written is null then
        return jsonb_build_object('v', 1, 'modified', false);
    end if;
    return jsonb_build_object('v', 1, 'modified', true, 'etag', written);
end
$$;

create function public.zto_palm_probe_v1(p_secret text, p_side text, p_fingerprint text) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
begin
    if not private.zto_palm_store_allowed(p_secret) then
        raise exception 'forbidden' using errcode = '42501';
    end if;
    if p_side is null or p_side not in ('netlify', 'edge') or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$' then
        raise exception 'bad request' using errcode = '22023';
    end if;
    insert into private.zto_palm_probe (side, fingerprint, seen_at) values (p_side, p_fingerprint, now())
    on conflict (side) do update set fingerprint = excluded.fingerprint, seen_at = excluded.seen_at;
    return jsonb_build_object('v', 1, 'ok', true);
end
$$;

create function private.zto_palm_route_readiness() returns jsonb
language sql stable security definer set search_path = ''
as $$
    with secret as (select s.changed_at from private.zto_palm_store_secret s where s.id),
    n as (select p.fingerprint, p.seen_at from private.zto_palm_probe p where p.side = 'netlify'),
    e as (select p.fingerprint, p.seen_at from private.zto_palm_probe p where p.side = 'edge')
    select jsonb_build_object(
        'storeReady', exists (select 1 from secret),
        'netlifySeenAt', (select floor(extract(epoch from n.seen_at) * 1000)::bigint from n),
        'edgeSeenAt', (select floor(extract(epoch from e.seen_at) * 1000)::bigint from e),
        'netlifyCurrent', coalesce((select n.seen_at >= secret.changed_at from n, secret), false),
        'edgeCurrent', coalesce((select e.seen_at >= secret.changed_at from e, secret), false),
        'probesMatch', coalesce((select n.fingerprint = e.fingerprint from n, e), false))
$$;

create function public.zto_palm_route_v1() returns jsonb
language sql stable security definer set search_path = ''
as $$
    select jsonb_build_object('v', 1, 'route', coalesce((select r.route from private.zto_palm_route r where r.id), 'netlify'))
$$;

create function private.admin_set_zto_palm_route(p_route text) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
    ready jsonb;
begin
    if not (select private.is_platform_admin()) then
        raise exception 'forbidden' using errcode = '42501';
    end if;
    if p_route is null or p_route not in ('netlify', 'edge') then
        raise exception 'bad route' using errcode = '22023';
    end if;
    if p_route = 'edge' then
        ready := private.zto_palm_route_readiness();
        if not (ready->>'storeReady')::boolean then
            raise exception 'zto-palm-route:store-missing' using errcode = 'P0001';
        end if;
        if not (ready->>'netlifyCurrent')::boolean then
            raise exception 'zto-palm-route:netlify-not-ready' using errcode = 'P0001';
        end if;
        if not (ready->>'edgeCurrent')::boolean then
            raise exception 'zto-palm-route:edge-not-ready' using errcode = 'P0001';
        end if;
        if not (ready->>'probesMatch')::boolean then
            raise exception 'zto-palm-route:secrets-differ' using errcode = 'P0001';
        end if;
    end if;
    insert into private.zto_palm_route (id, route, changed_at, changed_by)
    values (true, p_route, now(), auth.uid())
    on conflict (id) do update set route = excluded.route, changed_at = excluded.changed_at, changed_by = excluded.changed_by;
    return private.admin_zto_palm_route();
end
$$;

create function private.admin_zto_palm_route() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
    cur private.zto_palm_route;
begin
    if not (select private.is_platform_admin()) then
        raise exception 'forbidden' using errcode = '42501';
    end if;
    select * into cur from private.zto_palm_route r where r.id;
    return jsonb_build_object('v', 1, 'route', coalesce(cur.route, 'netlify'),
        'changedAt', case when cur.changed_at is null then null else floor(extract(epoch from cur.changed_at) * 1000)::bigint end,
        'changedBy', (select u.email::text from auth.users u where u.id = cur.changed_by))
        || private.zto_palm_route_readiness();
end
$$;

create function public.admin_set_zto_palm_route(p_route text) returns jsonb
language sql volatile security invoker set search_path = ''
as $$
    select private.admin_set_zto_palm_route(p_route)
$$;

create function public.admin_zto_palm_route() returns jsonb
language sql stable security invoker set search_path = ''
as $$
    select private.admin_zto_palm_route()
$$;

revoke all on function private.zto_palm_store_allowed(text),
    private.set_zto_palm_store_secret(text),
    private.zto_palm_route_readiness(),
    public.zto_palm_probe_v1(text, text, text),
    private.admin_set_zto_palm_route(text),
    private.admin_zto_palm_route(),
    public.zto_palm_blob_get_v1(text, text),
    public.zto_palm_blob_set_v1(text, text, text, jsonb, text, text),
    public.zto_palm_route_v1(),
    public.admin_set_zto_palm_route(text),
    public.admin_zto_palm_route()
    from public, anon, authenticated, service_role;
grant execute on function public.zto_palm_blob_get_v1(text, text),
    public.zto_palm_blob_set_v1(text, text, text, jsonb, text, text),
    public.zto_palm_probe_v1(text, text, text)
    to anon, service_role;
grant execute on function public.zto_palm_route_v1() to anon, authenticated;
grant execute on function private.admin_set_zto_palm_route(text),
    private.admin_zto_palm_route(),
    public.admin_set_zto_palm_route(text),
    public.admin_zto_palm_route()
    to authenticated;

notify pgrst, 'reload schema';
