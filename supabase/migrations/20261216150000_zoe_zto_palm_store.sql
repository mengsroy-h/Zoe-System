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
    pinned_fingerprint text check (pinned_fingerprint is null or pinned_fingerprint ~ '^[0-9a-f]{64}$'),
    changed_at timestamptz not null default now(),
    changed_by uuid
);
insert into private.zto_palm_route (id, route, pinned_fingerprint, changed_at, changed_by) values (true, 'netlify', null, now(), null);

create table private.zto_palm_probe (
    side text primary key check (side in ('netlify', 'edge')),
    fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
    copied boolean not null default false,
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

create function private.set_zto_palm_store_secret_hash(p_secret_hash text) returns text
language plpgsql volatile security definer set search_path = ''
as $$
begin
    if p_secret_hash is null or p_secret_hash !~ '^[0-9a-f]{64}$' then
        raise exception 'secret hash must be 64 lowercase hex characters' using errcode = '22023';
    end if;
    insert into private.zto_palm_store_secret (id, secret_hash, changed_at)
    values (true, p_secret_hash, now())
    on conflict (id) do update set secret_hash = excluded.secret_hash, changed_at = excluded.changed_at;
    return 'ok';
end
$$;

create function private.zto_palm_store_pin_ok(p_side text, p_fingerprint text) returns boolean
language sql stable security definer set search_path = ''
as $$
    select coalesce((
        select case
            when p_side = 'netlify' and r.route = 'netlify' then true
            when r.route = 'netlify' and (r.changed_at is null or r.changed_at <= now() - interval '5 minutes') then false
            else r.pinned_fingerprint is not null and r.pinned_fingerprint = p_fingerprint
        end
        from private.zto_palm_route r where r.id), false)
        and coalesce(p_side in ('netlify', 'edge'), false)
        and coalesce(p_fingerprint ~ '^[0-9a-f]{64}$', false)
$$;

create function private.zto_palm_store_gate(p_secret text, p_side text, p_fingerprint text) returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
    if not private.zto_palm_store_allowed(p_secret) then
        raise exception 'forbidden' using errcode = '42501';
    end if;
    if not private.zto_palm_store_pin_ok(p_side, p_fingerprint) then
        raise exception 'zto-palm-store:config-differs' using errcode = '42501';
    end if;
end
$$;

create function public.zto_palm_blob_get_v1(p_secret text, p_key text, p_side text, p_fingerprint text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
    hit private.zto_palm_blobs;
begin
    perform private.zto_palm_store_gate(p_secret, p_side, p_fingerprint);
    select * into hit from private.zto_palm_blobs b where b.key = p_key;
    if hit.key is null then
        return jsonb_build_object('v', 1, 'found', false);
    end if;
    return jsonb_build_object('v', 1, 'found', true, 'value', hit.value, 'etag', hit.etag, 'metadata', hit.metadata);
end
$$;

create function public.zto_palm_blob_keys_v1(p_secret text, p_keys text[], p_side text, p_fingerprint text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
    found text[];
begin
    perform private.zto_palm_store_gate(p_secret, p_side, p_fingerprint);
    if p_keys is null or coalesce(cardinality(p_keys), 0) > 200 then
        raise exception 'bad request' using errcode = '22023';
    end if;
    select coalesce(array_agg(b.key order by b.key), '{}'::text[]) into found
    from private.zto_palm_blobs b where b.key = any(p_keys);
    return jsonb_build_object('v', 1, 'keys', to_jsonb(found));
end
$$;

create function public.zto_palm_blob_set_v1(p_secret text, p_key text, p_value text, p_metadata jsonb, p_mode text, p_etag text, p_side text, p_fingerprint text)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
    next_etag text := gen_random_uuid()::text;
    written text;
begin
    perform private.zto_palm_store_gate(p_secret, p_side, p_fingerprint);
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

create function public.zto_palm_probe_v1(p_secret text, p_side text, p_fingerprint text, p_copied boolean) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
begin
    if not private.zto_palm_store_allowed(p_secret) then
        raise exception 'forbidden' using errcode = '42501';
    end if;
    if p_side is null or p_side not in ('netlify', 'edge') or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$' or p_copied is null then
        raise exception 'bad request' using errcode = '22023';
    end if;
    insert into private.zto_palm_probe (side, fingerprint, copied, seen_at) values (p_side, p_fingerprint, p_copied, now())
    on conflict (side) do update set fingerprint = excluded.fingerprint, copied = excluded.copied, seen_at = excluded.seen_at;
    return jsonb_build_object('v', 1, 'ok', true);
end
$$;

create function private.zto_palm_route_readiness() returns jsonb
language sql stable security definer set search_path = ''
as $$
    with secret as (select s.changed_at from private.zto_palm_store_secret s where s.id),
    n as (select p.fingerprint, p.copied, p.seen_at from private.zto_palm_probe p where p.side = 'netlify'),
    e as (select p.fingerprint, p.seen_at from private.zto_palm_probe p where p.side = 'edge')
    select jsonb_build_object(
        'storeReady', exists (select 1 from secret),
        'netlifySeenAt', (select floor(extract(epoch from n.seen_at) * 1000)::bigint from n),
        'edgeSeenAt', (select floor(extract(epoch from e.seen_at) * 1000)::bigint from e),
        'netlifyCurrent', coalesce((select n.seen_at >= secret.changed_at and n.seen_at > now() - interval '2 minutes' from n, secret), false),
        'edgeCurrent', coalesce((select e.seen_at >= secret.changed_at and e.seen_at > now() - interval '2 minutes' from e, secret), false),
        'netlifyCopied', coalesce((select n.copied from n), false),
        'probesMatch', coalesce((select n.fingerprint = e.fingerprint from n, e), false))
$$;

create function public.zto_palm_route_v1() returns jsonb
language sql stable security definer set search_path = ''
as $$
    select jsonb_build_object('v', 1, 'route', coalesce((select r.route from private.zto_palm_route r where r.id), 'netlify'))
$$;

create function private.admin_set_zto_palm_route(p_route text, p_expected text) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
    ready jsonb;
    cur private.zto_palm_route;
    pin text;
begin
    if not (select private.is_platform_admin()) then
        raise exception 'forbidden' using errcode = '42501';
    end if;
    if p_route is null or p_route not in ('netlify', 'edge') or p_expected is null or p_expected not in ('netlify', 'edge') then
        raise exception 'bad route' using errcode = '22023';
    end if;
    select * into cur from private.zto_palm_route r where r.id for update;
    if cur.route is distinct from p_expected then
        raise exception 'zto-palm-route:changed' using errcode = 'P0001';
    end if;
    pin := cur.pinned_fingerprint;
    if p_route = 'edge' then
        perform 1 from private.zto_palm_probe p for share;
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
        if not (ready->>'netlifyCopied')::boolean then
            raise exception 'zto-palm-route:netlify-not-copied' using errcode = 'P0001';
        end if;
        select p.fingerprint into pin from private.zto_palm_probe p where p.side = 'netlify';
    else
        perform 1 from private.zto_palm_probe p where p.side = 'netlify' for share;
        ready := private.zto_palm_route_readiness();
        if not (ready->>'storeReady')::boolean then
            raise exception 'zto-palm-route:store-missing' using errcode = 'P0001';
        end if;
        if not (ready->>'netlifyCurrent')::boolean then
            raise exception 'zto-palm-route:netlify-not-ready' using errcode = 'P0001';
        end if;
        if pin is not null and pin is distinct from (select p.fingerprint from private.zto_palm_probe p where p.side = 'netlify') then
            raise exception 'zto-palm-route:secrets-differ' using errcode = 'P0001';
        end if;
    end if;
    update private.zto_palm_route
    set route = p_route, pinned_fingerprint = pin, changed_at = now(), changed_by = auth.uid()
    where id;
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
    return jsonb_build_object('v', 1, 'route', coalesce(cur.route, 'netlify'), 'pinned', cur.pinned_fingerprint is not null,
        'changedAt', case when cur.changed_at is null then null else floor(extract(epoch from cur.changed_at) * 1000)::bigint end,
        'changedBy', (select u.email::text from auth.users u where u.id = cur.changed_by))
        || private.zto_palm_route_readiness();
end
$$;

create function public.admin_set_zto_palm_route(p_route text, p_expected text) returns jsonb
language sql volatile security invoker set search_path = ''
as $$
    select private.admin_set_zto_palm_route(p_route, p_expected)
$$;

create function public.admin_zto_palm_route() returns jsonb
language sql stable security invoker set search_path = ''
as $$
    select private.admin_zto_palm_route()
$$;

revoke all on function private.zto_palm_store_allowed(text),
    private.set_zto_palm_store_secret_hash(text),
    private.zto_palm_store_pin_ok(text, text),
    private.zto_palm_store_gate(text, text, text),
    private.zto_palm_route_readiness(),
    private.admin_set_zto_palm_route(text, text),
    private.admin_zto_palm_route(),
    public.zto_palm_blob_get_v1(text, text, text, text),
    public.zto_palm_blob_keys_v1(text, text[], text, text),
    public.zto_palm_blob_set_v1(text, text, text, jsonb, text, text, text, text),
    public.zto_palm_probe_v1(text, text, text, boolean),
    public.zto_palm_route_v1(),
    public.admin_set_zto_palm_route(text, text),
    public.admin_zto_palm_route()
    from public, anon, authenticated, service_role;
grant execute on function public.zto_palm_blob_get_v1(text, text, text, text),
    public.zto_palm_blob_keys_v1(text, text[], text, text),
    public.zto_palm_blob_set_v1(text, text, text, jsonb, text, text, text, text),
    public.zto_palm_probe_v1(text, text, text, boolean),
    public.zto_palm_route_v1()
    to service_role;
grant execute on function private.admin_set_zto_palm_route(text, text),
    private.admin_zto_palm_route(),
    public.admin_set_zto_palm_route(text, text),
    public.admin_zto_palm_route()
    to authenticated;

notify pgrst, 'reload schema';
