create index if not exists zto_palm_blobs_journal_age_idx
    on private.zto_palm_blobs (updated_at)
    where key like 'palm-sign-v1/%';

create or replace function public.zto_palm_blob_set_v1(p_secret text, p_key text, p_value text, p_metadata jsonb, p_mode text, p_etag text, p_side text, p_fingerprint text)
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
    delete from private.zto_palm_blobs as old
    where old.key in (
        select o.key from private.zto_palm_blobs as o
        where o.key like 'palm-sign-v1/%'
            and o.updated_at < now() - interval '90 days'
            and o.key <> p_key
        order by o.updated_at
        limit 50
        for update skip locked);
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
