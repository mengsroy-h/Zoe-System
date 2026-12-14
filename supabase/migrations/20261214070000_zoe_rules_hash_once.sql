create or replace function private.zoe_rules_flat_ok_v1() returns boolean
language plpgsql volatile set search_path = ''
as $$
declare
    stamp text;
    cached text := pg_catalog.current_setting('zoe.rules_flat_ok_v1', true);
    ok boolean;
begin
    select pg_catalog.string_agg(p.oid::text || '@' || p.ctid::text || '@' || p.xmin::text, ',' order by p.oid)
        into stamp
        from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'private' and p.proname in ('zoe_rules', 'zoe_rules_orig_hash_v1') and p.pronargs = 0;
    if stamp is not null and cached is not null and cached <> '' then
        if cached = stamp || '=t' then
            return true;
        elsif cached = stamp || '=f' then
            return false;
        end if;
    end if;
    ok := coalesce(pg_catalog.sha256(pg_catalog.convert_to(private.zoe_rules()::text, 'UTF8')) = private.zoe_rules_orig_hash_v1(), false);
    if stamp is not null then
        perform pg_catalog.set_config('zoe.rules_flat_ok_v1', stamp || case when ok then '=t' else '=f' end, true);
    end if;
    return ok;
end
$$;

create or replace function private.zoe_check_location(p_rules jsonb, p_path text[], p_ctx jsonb) returns boolean
language plpgsql stable set search_path = ''
as $$
declare
    node jsonb := p_rules;
    vars jsonb := '{}'::jsonb;
    granted boolean := false;
    depth integer := cardinality(p_path);
    use_fast boolean := depth >= 1 and starts_with(p_path[1], 'zoew_');
    use_flat boolean := use_fast and private.zoe_rules_flat_ok_v1();
    i integer;
    seg text;
    flat_node jsonb;
    scope jsonb;
    post jsonb;
    w_expr jsonb;
begin
    for i in 0 .. depth loop
        if i > 0 then
            seg := p_path[i];
            if node -> 'c' ? seg then
                node := node -> 'c' -> seg;
                if i = 1 and use_flat then
                    flat_node := private.zoe_rules_flat_v1() -> seg;
                    if flat_node is not null then
                        node := flat_node;
                    end if;
                end if;
            elsif node ? 'x' then
                vars := vars || jsonb_build_object(node -> 'x' ->> 'n', seg);
                node := node -> 'x' -> 'r';
            else
                node := null;
            end if;
        end if;
        exit when node is null;
        scope := jsonb_build_object('vars', vars, 'loc', to_jsonb(p_path[1:i]));
        if not granted and node ? 'w' then
            w_expr := node -> 'w';
            if w_expr = '{"t":"l","v":false}'::jsonb then
                granted := false;
            elsif w_expr = '{"t":"l","v":true}'::jsonb
                    or w_expr = '{"t":"b","o":"!=","l":{"t":"auth"},"r":{"t":"l","v":null}}'::jsonb then
                granted := true;
            elsif use_fast then
                granted := coalesce(private.zoe_eval_fast(w_expr, p_ctx, scope) = 'true'::jsonb, false);
            else
                granted := coalesce(private.zoe_eval(w_expr, p_ctx, scope) = 'true'::jsonb, false);
            end if;
        end if;
        if node ? 'v' then
            if private.zoe_snap_exists(jsonb_build_object('$s', 1, 'p', to_jsonb(p_path[1:i])), p_ctx)
                    and coalesce((case when use_fast then private.zoe_eval_fast(node -> 'v', p_ctx, scope)
                        else private.zoe_eval(node -> 'v', p_ctx, scope) end) <> 'true'::jsonb, true) then
                return false;
            end if;
        end if;
        if i = depth and (node ? 'c' or node ? 'x') then
            post := private.zoe_snap_val(jsonb_build_object('$s', 1, 'p', to_jsonb(p_path)), p_ctx);
            if jsonb_typeof(post) = 'object' and not private.zoe_validate_tree(node, p_path, post, vars, p_ctx) then
                return false;
            end if;
        end if;
    end loop;
    return granted;
end
$$;

do $rules_hash_once$
declare
    direct boolean := sha256(convert_to(private.zoe_rules()::text, 'UTF8')) = private.zoe_rules_orig_hash_v1();
    first_ok boolean;
    again_ok boolean;
    cached text;
begin
    perform pg_catalog.set_config('zoe.rules_flat_ok_v1', '', true);
    first_ok := private.zoe_rules_flat_ok_v1();
    cached := pg_catalog.current_setting('zoe.rules_flat_ok_v1', true);
    again_ok := private.zoe_rules_flat_ok_v1();
    if first_ok is distinct from direct or again_ok is distinct from direct then
        raise exception 'rules-hash-once-mismatch: direct=% first=% again=%', direct, first_ok, again_ok;
    end if;
    if cached is null or cached !~ '^[0-9]+@\([0-9]+,[0-9]+\)@[0-9]+,[0-9]+@\([0-9]+,[0-9]+\)@[0-9]+=[tf]$' then
        raise exception 'rules-hash-once-stamp: %', cached;
    end if;
    perform pg_catalog.set_config('zoe.rules_flat_ok_v1', split_part(cached, '=', 1) || case when direct then '=f' else '=t' end, true);
    if private.zoe_rules_flat_ok_v1() is not distinct from direct then
        raise exception 'rules-hash-once-cache-unused';
    end if;
    perform pg_catalog.set_config('zoe.rules_flat_ok_v1', 'stale@(0,0)@0=t', true);
    if private.zoe_rules_flat_ok_v1() is distinct from direct then
        raise exception 'rules-hash-once-stale-stamp';
    end if;
    perform pg_catalog.set_config('zoe.rules_flat_ok_v1', '', true);
end
$rules_hash_once$;

revoke all on function private.zoe_rules_flat_ok_v1(),
    private.zoe_check_location(jsonb, text[], jsonb)
    from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
