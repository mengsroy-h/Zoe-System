create or replace function private.zoe_utf16_length(p_text text) returns integer
language sql immutable parallel safe set search_path = ''
as $$
    select case
        when octet_length(p_text) = char_length(p_text) then char_length(p_text)
        else char_length(p_text) + (select count(*)::integer from regexp_matches(p_text, '[\U00010000-\U0010FFFF]', 'g'))
    end
$$;

create or replace function private.zoe_doc_barcode_codes(p_value jsonb) returns text[]
language sql immutable parallel safe set search_path = ''
as $$
    select coalesce(array_agg(distinct x.b ->> 'code'), '{}'::text[])
    from (
        select e.value as b
        from jsonb_each(case when jsonb_typeof(p_value -> 'barcodes') = 'object' then p_value -> 'barcodes' else '{}'::jsonb end) e
        union all
        select e.value as b
        from jsonb_array_elements(case when jsonb_typeof(p_value -> 'barcodes') = 'array' then p_value -> 'barcodes' else '[]'::jsonb end) e
    ) x
    where jsonb_typeof(x.b) = 'object' and jsonb_typeof(x.b -> 'code') = 'string'
$$;

create or replace function public.zoe_find_barcode_holders(p_code text) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
    tenant uuid := private.current_tenant_id();
    out_docs jsonb;
begin
    if tenant is null then
        raise exception 'forbidden' using errcode = '42501';
    end if;
    if p_code is null or octet_length(p_code) not between 1 and 768 then
        raise exception 'invalid_data' using errcode = '22023';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('r', d.root, 'k', d.key, 'v', d.value, 's', d.seq) order by d.root, d.key), '[]'::jsonb)
        into out_docs
    from public.zoe_docs d
    where d.tenant_id = tenant
        and d.root in ('zoew_scan_history_cod_dod', 'zoew_recently_deleted_cod_dod')
        and d.value is not null
        and private.zoe_doc_barcode_codes(d.value) @> array[p_code];
    return jsonb_build_object('now', private.zoe_now_ms(), 'docs', out_docs);
end
$$;

create index if not exists zoe_docs_tenant_tombstone_updated_idx
    on public.zoe_docs (tenant_id, updated_at)
    where value is null;

create index if not exists zoe_ops_tenant_created_idx
    on public.zoe_ops (tenant_id, created_at);

create index if not exists zoe_docs_tenant_barcode_codes_idx
    on public.zoe_docs using gin (private.zoe_doc_barcode_codes(value))
    where root in ('zoew_scan_history_cod_dod', 'zoew_recently_deleted_cod_dod') and value is not null;

create or replace function private.zoe_restore_rules_cache_v1(p_ctx jsonb) returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
    tenant uuid := (p_ctx ->> 't')::uuid;
    ids text[];
    proofs jsonb := '{}'::jsonb;
    policy jsonb := null;
    uid_val jsonb := coalesce(to_jsonb(auth.uid()::text), 'null'::jsonb);
begin
    if exists (
        select 1 from jsonb_object_keys(coalesce(p_ctx -> 'touched', '{}'::jsonb)) k
        where split_part(k, '/', 1) in ('zoew_recently_deleted_cod_dod', 'zoew_scan_history_cod_dod', 'zoew_trash_consumptions', 'zoew_restore_finalizations')
    ) then
        with docs as (select * from jsonb_each(p_ctx -> 'pre') union all select * from jsonb_each(p_ctx -> 'post')),
        wanted as (
            select case when split_part(d.key, '/', 1) = 'zoew_scan_history_cod_dod' then d.value ->> 'restoreClaimId' else split_part(d.key, '/', 2) end id
            from docs d where split_part(d.key, '/', 1) in ('zoew_recently_deleted_cod_dod', 'zoew_scan_history_cod_dod', 'zoew_trash_consumptions', 'zoew_restore_finalizations')
        ) select array_agg(distinct id) filter (where id is not null and id <> '') into ids from wanted;
        if ids is not null and cardinality(ids) > 0 then
            select coalesce(jsonb_object_agg(a.source_id, a.body), '{}'::jsonb) into proofs
            from private.zoe_restore_attestations a where a.tenant_id = tenant and a.source_id = any(ids);
            select d.value into policy from public.zoe_docs d where d.tenant_id = tenant and d.root = 'zoew_restore_policy' and d.key = 'shop';
        end if;
    end if;
    return p_ctx || jsonb_build_object('restoreAuthorities', proofs, 'restorePolicy', policy, 'uid', uid_val);
end
$$;

create or replace function private.zoe_restore_first_commit_v1() returns trigger
language plpgsql volatile security definer set search_path = ''
as $$
<<restore_commit>>
declare source_id text;body jsonb;source jsonb;policy jsonb;current_value jsonb;required boolean;now_ms bigint;
begin
    if current_setting('zoe.restore_admin_tenant',true)=new.tenant_id::text
        and current_setting('role',true) in ('service_role','postgres','none') then return null;end if;
    if new.root not in ('zoew_recently_deleted_cod_dod','zoew_scan_history_cod_dod','zoew_trash_consumptions') or new.value is null then return null;end if;
    if tg_op='UPDATE' and new.value is not distinct from old.value then return null;end if;
    if new.root='zoew_recently_deleted_cod_dod' then
        if not(new.value ? 'restoreAttestationId') then return null;end if;
        if tg_op='UPDATE' and old.value is not null
            and (new.value -> 'restoreAttestationId') is not distinct from (old.value -> 'restoreAttestationId')
            and (new.value -> 'restoreClaim') is not distinct from (old.value -> 'restoreClaim') then return null;end if;
        source_id:=new.key;
    elsif new.root='zoew_scan_history_cod_dod' then
        if not(new.value ? 'restoreClaimId') then return null;end if;
        source_id:=new.value->>'restoreClaimId';
    else
        if new.value->>'kind'<>'restore' then return null;end if;
        source_id:=new.key;
    end if;
    select d.value into current_value from public.zoe_docs d where d.tenant_id=new.tenant_id and d.root=new.root and d.key=new.key;
    if current_value is distinct from new.value then return null;end if;
    select d.value into policy from public.zoe_docs d where d.tenant_id=new.tenant_id and d.root='zoew_restore_policy' and d.key='shop';
    select a.body into body from private.zoe_restore_attestations a where a.tenant_id=new.tenant_id and a.source_id=restore_commit.source_id;
    select d.value into source from public.zoe_docs d where d.tenant_id=new.tenant_id and d.root='zoew_recently_deleted_cod_dod' and d.key=source_id;
    required:=policy->>'mode' in ('palm','cookie') or source->>'trashMode' in ('palm','cookie')
        or body is not null and (body->'generation'=coalesce(source->'trashGeneration','0'::jsonb) and source is not null
            or new.root='zoew_trash_consumptions' and body->'generation'=new.value->'generation');
    if not coalesce(required,false) or body is null then return null;end if;
    if new.root='zoew_recently_deleted_cod_dod' and body->>'status' in ('hold','deny') then return null;end if;
    now_ms:=private.zoe_now_ms();
    if private.current_tenant_id() is distinct from new.tenant_id then raise exception 'restore-session-unowned' using errcode='42501';end if;
    if not private.zoe_restore_policy_ok_v1(policy) or body is null or body->>'status'<>'allow'
        or body->>'actorUid' is distinct from auth.uid()::text or body->>'sessionId' is distinct from auth.jwt()->>'session_id'
        or body->'policyEpoch' is distinct from policy->'epoch' or body->>'scope' is distinct from policy->>'scope'
        or (body->>'expiresAt')::bigint<=now_ms or (body->>'issuedAt')::bigint>now_ms+10000 then
        raise exception 'restore-attestation-expired-or-unowned' using errcode='42501';
    end if;
    if new.root='zoew_trash_consumptions' then
        if new.value->>'token' is distinct from body->>'token' or new.value->>'targetId' is distinct from body->>'targetId'
            or new.value->'generation' is distinct from body->'generation' or new.value->'deletedAt' is distinct from body->'deletedAt'
            or new.value->'rowBirth' is distinct from body->'rowBirth' then raise exception 'restore-attestation-source-conflict' using errcode='42501';end if;
    elsif source->>'restoreAttestationId' is distinct from body->>'id' or source#>>'{restoreClaim,token}' is distinct from body->>'token'
        or source#>>'{restoreClaim,targetId}' is distinct from body->>'targetId' then raise exception 'restore-attestation-source-conflict' using errcode='42501';end if;
    return null;
end
$$;

create or replace function private.zoe_eval(p_expr jsonb, p_ctx jsonb, p_scope jsonb) returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
    kind text := p_expr ->> 't';
    op text;
    left_value jsonb;
    right_value jsonb;
    target jsonb;
    arg jsonb;
    value jsonb;
    item jsonb;
    seg text;
    snap_path jsonb;
    left_type text;
    right_type text;
    same boolean;
    left_num numeric;
    right_num numeric;
    hint jsonb;
    depth integer;
    i integer;
    base jsonb;
    l_arr jsonb;
    l_len integer;
    fast_hit boolean := false;
begin
    case kind
    when 'f03_registry_key' then
        if p_expr <> '{"t":"f03_registry_key"}'::jsonb
            or jsonb_typeof(p_scope -> 'loc') is distinct from 'array' then
            return null;
        end if;
        if jsonb_array_length(p_scope -> 'loc') <> 2
            or p_scope -> 'loc' ->> 0 is distinct from 'zoew_registry_releases' then
            return null;
        end if;
        left_value := private.zoe_eval('{"t":"m","n":"val","o":{"t":"m","n":"child","o":{"t":"newData"},"a":[{"t":"l","v":"code"}]},"a":[]}'::jsonb, p_ctx, p_scope);
        right_value := private.zoe_eval('{"t":"m","n":"val","o":{"t":"m","n":"child","o":{"t":"newData"},"a":[{"t":"l","v":"registryKey"}]},"a":[]}'::jsonb, p_ctx, p_scope);
        if jsonb_typeof(left_value) is distinct from 'string' or jsonb_typeof(right_value) is distinct from 'string' then
            return 'false'::jsonb;
        end if;
        return to_jsonb(length(right_value #>> '{}') > 0
            and (right_value #>> '{}') collate "C" = private.zoe_purge_registry_key_v1(left_value #>> '{}') collate "C");
    when 'l' then
        return p_expr -> 'v';
    when 'v' then
        return p_scope -> 'vars' -> (p_expr ->> 'n');
    when 'now' then
        return to_jsonb((p_ctx ->> 'now')::numeric);
    when 'auth_uid' then
        return case when p_ctx ? 'uid' then p_ctx -> 'uid' else coalesce(to_jsonb(auth.uid()::text), 'null'::jsonb) end;
    when 'auth_claim' then
        if p_expr->>'n' not in ('session_id','auth_time') then return 'null'::jsonb;end if;
        return coalesce(auth.jwt()->(p_expr->>'n'),'null'::jsonb);
    when 'auth' then
        return '{}'::jsonb;
    when 'root' then
        return jsonb_build_object('$s', 0, 'p', '[]'::jsonb);
    when 'data' then
        return jsonb_build_object('$s', 0, 'p', p_scope -> 'loc');
    when 'newData' then
        return jsonb_build_object('$s', 1, 'p', p_scope -> 'loc');
    when 'arr' then
        value := '[]'::jsonb;
        for item in select e.value from jsonb_array_elements(p_expr -> 'items') e loop
            arg := private.zoe_eval(item, p_ctx, p_scope);
            if arg is null then
                return null;
            end if;
            value := value || jsonb_build_array(arg);
        end loop;
        return value;
    when '&&', '||' then
        left_value := private.zoe_eval(p_expr -> 'l', p_ctx, p_scope);
        if left_value is null or jsonb_typeof(left_value) <> 'boolean' then
            return null;
        end if;
        if (kind = '&&' and left_value = 'false'::jsonb) or (kind = '||' and left_value = 'true'::jsonb) then
            return left_value;
        end if;
        right_value := private.zoe_eval(p_expr -> 'r', p_ctx, p_scope);
        if right_value is null or jsonb_typeof(right_value) <> 'boolean' then
            return null;
        end if;
        return right_value;
    when 'u' then
        op := p_expr ->> 'o';
        value := private.zoe_eval(p_expr -> 'e', p_ctx, p_scope);
        if value is null or (jsonb_typeof(value) = 'object' and value ? '$s') then
            return null;
        end if;
        if op = '!' then
            if jsonb_typeof(value) <> 'boolean' then
                return null;
            end if;
            return to_jsonb(not (value = 'true'::jsonb));
        end if;
        if op = '-' and jsonb_typeof(value) = 'number' then
            return to_jsonb(-((value #>> '{}')::numeric));
        end if;
        return null;
    when 'b' then
        op := p_expr ->> 'o';
        case p_expr -> 'l' ->> 't'
        when 'l' then
            left_value := p_expr -> 'l' -> 'v';
        when 'v' then
            left_value := p_scope -> 'vars' -> (p_expr -> 'l' ->> 'n');
        when 'auth_uid' then
            left_value := case when p_ctx ? 'uid' then p_ctx -> 'uid' else coalesce(to_jsonb(auth.uid()::text), 'null'::jsonb) end;
        else
            left_value := private.zoe_eval(p_expr -> 'l', p_ctx, p_scope);
        end case;
        if left_value is null then
            return null;
        end if;
        case p_expr -> 'r' ->> 't'
        when 'l' then
            right_value := p_expr -> 'r' -> 'v';
        when 'v' then
            right_value := p_scope -> 'vars' -> (p_expr -> 'r' ->> 'n');
        when 'auth_uid' then
            right_value := case when p_ctx ? 'uid' then p_ctx -> 'uid' else coalesce(to_jsonb(auth.uid()::text), 'null'::jsonb) end;
        else
            right_value := private.zoe_eval(p_expr -> 'r', p_ctx, p_scope);
        end case;
        if right_value is null or (jsonb_typeof(left_value) = 'object' and left_value ? '$s')
                or (jsonb_typeof(right_value) = 'object' and right_value ? '$s') then
            return null;
        end if;
        left_type := jsonb_typeof(left_value);
        right_type := jsonb_typeof(right_value);
        if op in ('===', '==', '!==', '!=') then
            if left_type <> right_type then
                same := false;
            elsif left_type in ('object', 'array') then
                return null;
            elsif left_type = 'number' then
                same := (left_value #>> '{}')::numeric = (right_value #>> '{}')::numeric;
            else
                same := left_value = right_value;
            end if;
            return to_jsonb(case when op in ('===', '==') then same else not same end);
        end if;
        if op in ('<', '<=', '>', '>=') then
            if left_type = 'number' and right_type = 'number' then
                left_num := (left_value #>> '{}')::numeric;
                right_num := (right_value #>> '{}')::numeric;
                return to_jsonb(case op when '<' then left_num < right_num when '<=' then left_num <= right_num
                    when '>' then left_num > right_num else left_num >= right_num end);
            end if;
            if left_type = 'string' and right_type = 'string' then
                return to_jsonb(case op
                    when '<' then (left_value #>> '{}') collate "C" < (right_value #>> '{}') collate "C"
                    when '<=' then (left_value #>> '{}') collate "C" <= (right_value #>> '{}') collate "C"
                    when '>' then (left_value #>> '{}') collate "C" > (right_value #>> '{}') collate "C"
                    else (left_value #>> '{}') collate "C" >= (right_value #>> '{}') collate "C" end);
            end if;
            return 'false'::jsonb;
        end if;
        if op = '+' and left_type = 'string' and right_type = 'string' then
            return to_jsonb((left_value #>> '{}') || (right_value #>> '{}'));
        end if;
        if left_type <> 'number' or right_type <> 'number' then
            return null;
        end if;
        left_num := (left_value #>> '{}')::numeric;
        right_num := (right_value #>> '{}')::numeric;
        if op = '+' then
            return to_jsonb(left_num::float8 + right_num::float8);
        elsif op = '-' then
            return to_jsonb(left_num - right_num);
        elsif op = '*' then
            return to_jsonb(left_num * right_num);
        elsif op in ('/', '%') then
            if right_num = 0 then
                return null;
            end if;
            return to_jsonb(case when op = '/' then left_num / right_num else left_num % right_num end);
        end if;
        return null;
    when 'p' then
        if p_expr -> 'o' ->> 't' = 'v' then
            value := p_scope -> 'vars' -> (p_expr -> 'o' ->> 'n');
        else
            value := private.zoe_eval(p_expr -> 'o', p_ctx, p_scope);
        end if;
        if value is null or jsonb_typeof(value) <> 'string' or p_expr ->> 'n' <> 'length' then
            return null;
        end if;
        return to_jsonb(private.zoe_utf16_length(value #>> '{}'));
    when 'm' then
        hint := case when p_expr ? 'f' then p_expr -> 'f' when p_expr -> 'o' ? 'f' then p_expr -> 'o' -> 'f' end;
        if hint is not null and not (p_expr ? 'f') and jsonb_typeof(p_scope -> 'loc') = 'array'
                and jsonb_array_length(p_scope -> 'loc') >= 2 and coalesce((hint ->> 'u')::integer, 0) = 0
                and hint ? 'l' and p_expr ->> 'n' not in ('child', 'parent')
                and ((hint ->> 'b' = 'n' and p_scope ? 'nv') or (hint ->> 'b' = 'd' and p_scope ? 'ov')) then
            base := case when hint ->> 'b' = 'n' then p_scope -> 'nv' else p_scope -> 'ov' end;
            l_arr := hint -> 'l';
            l_len := jsonb_array_length(l_arr);
            if l_len = 0 then
                value := base;
            elsif l_len = 1 then
                value := coalesce(base -> (l_arr ->> 0), 'null'::jsonb);
            elsif l_len = 2 then
                value := coalesce(base -> (l_arr ->> 0) -> (l_arr ->> 1), 'null'::jsonb);
            else
                value := coalesce(base #> array(select jsonb_array_elements_text(l_arr)), 'null'::jsonb);
            end if;
            fast_hit := true;
        elsif hint is not null and jsonb_typeof(p_scope -> 'loc') = 'array' then
            snap_path := case when hint ->> 'b' = 'r' then '[]'::jsonb else p_scope -> 'loc' end;
            depth := coalesce((hint ->> 'u')::integer, 0);
            if depth > jsonb_array_length(snap_path) then
                return null;
            end if;
            for i in 1 .. depth loop
                snap_path := snap_path - (jsonb_array_length(snap_path) - 1);
            end loop;
            if hint ? 'l' then
                snap_path := snap_path || (hint -> 'l');
            elsif hint ? 's' then
                for i in 0 .. jsonb_array_length(hint -> 's') - 1 loop
                    item := hint -> 's' -> i;
                    if jsonb_typeof(item) = 'string' then
                        snap_path := snap_path || item;
                        continue;
                    end if;
                    arg := p_scope -> 'vars' -> (item ->> 'v');
                    if arg is null or jsonb_typeof(arg) <> 'string' then
                        return null;
                    end if;
                    seg := arg #>> '{}';
                    if strpos(seg, '/') = 0 then
                        if seg = '' or octet_length(seg) > 768 or seg ~ '[\]\[.#$/\x01-\x1f\x7f]' then
                            return null;
                        end if;
                        snap_path := snap_path || to_jsonb(seg);
                        continue;
                    end if;
                    value := snap_path;
                    for seg in select x from unnest(string_to_array(arg #>> '{}', '/')) x loop
                        if seg <> '' then
                            if not private.zoe_key_ok(seg) then
                                return null;
                            end if;
                            snap_path := snap_path || to_jsonb(seg);
                        end if;
                    end loop;
                    if snap_path = value then
                        return null;
                    end if;
                end loop;
            end if;
            target := jsonb_build_object('$s', case when hint ->> 'b' = 'n' then 1 else 0 end, 'p', snap_path);
            if p_expr ? 'f' then
                return target;
            end if;
        else
            case p_expr -> 'o' ->> 't'
            when 'newData' then
                if p_scope ? 'nv' and p_expr ->> 'n' not in ('child', 'parent') then
                    value := p_scope -> 'nv';
                    fast_hit := true;
                else
                    target := jsonb_build_object('$s', 1, 'p', p_scope -> 'loc');
                end if;
            when 'data' then
                if p_scope ? 'ov' and p_expr ->> 'n' not in ('child', 'parent') then
                    value := p_scope -> 'ov';
                    fast_hit := true;
                else
                    target := jsonb_build_object('$s', 0, 'p', p_scope -> 'loc');
                end if;
            when 'root' then
                target := '{"$s":0,"p":[]}'::jsonb;
            else
                target := private.zoe_eval(p_expr -> 'o', p_ctx, p_scope);
            end case;
        end if;
        if not fast_hit then
            if target is null or not (jsonb_typeof(target) = 'object' and target ? '$s') then
                return null;
            end if;
            if (((target ->> '$s') = '1' and p_scope ? 'nv') or ((target ->> '$s') = '0' and p_scope ? 'ov'))
                    and target -> 'p' = p_scope -> 'loc' and p_expr ->> 'n' not in ('child', 'parent') then
                value := case when (target ->> '$s') = '1' then p_scope -> 'nv' else p_scope -> 'ov' end;
                fast_hit := true;
            end if;
        end if;
        if fast_hit then
            case p_expr ->> 'n'
            when 'val' then
                return value;
            when 'exists' then
                return to_jsonb(value <> 'null'::jsonb);
            when 'isString' then
                return to_jsonb(jsonb_typeof(value) = 'string');
            when 'isNumber' then
                return to_jsonb(jsonb_typeof(value) = 'number');
            when 'isBoolean' then
                return to_jsonb(jsonb_typeof(value) = 'boolean');
            when 'hasChildren' then
                if jsonb_array_length(p_expr -> 'a') = 0 then
                    return to_jsonb(jsonb_typeof(value) = 'object');
                end if;
                arg := private.zoe_eval(p_expr -> 'a' -> 0, p_ctx, p_scope);
                if arg is null or jsonb_typeof(arg) <> 'array' then
                    return null;
                end if;
                for item in select e.value from jsonb_array_elements(arg) e loop
                    if jsonb_typeof(item) <> 'string' then
                        return null;
                    end if;
                end loop;
                if jsonb_typeof(value) <> 'object' then
                    return 'false'::jsonb;
                end if;
                for item in select e.value from jsonb_array_elements(arg) e loop
                    if not value ? (item #>> '{}') then
                        return 'false'::jsonb;
                    end if;
                end loop;
                return 'true'::jsonb;
            when 'hasChild' then
                if p_expr -> 'a' -> 0 ->> 't' = 'l' then
                    arg := p_expr -> 'a' -> 0 -> 'v';
                else
                    arg := private.zoe_eval(p_expr -> 'a' -> 0, p_ctx, p_scope);
                end if;
                if arg is null or jsonb_typeof(arg) <> 'string' then
                    return null;
                end if;
                return to_jsonb(jsonb_typeof(value) = 'object' and value ? (arg #>> '{}'));
            else
                return null;
            end case;
        end if;
        case p_expr ->> 'n'
        when 'child' then
            case p_expr -> 'a' -> 0 ->> 't'
            when 'l' then
                arg := p_expr -> 'a' -> 0 -> 'v';
            when 'v' then
                arg := p_scope -> 'vars' -> (p_expr -> 'a' -> 0 ->> 'n');
            else
                arg := private.zoe_eval(p_expr -> 'a' -> 0, p_ctx, p_scope);
            end case;
            if arg is null or jsonb_typeof(arg) <> 'string' then
                return null;
            end if;
            seg := arg #>> '{}';
            if strpos(seg, '/') = 0 then
                if seg = '' or octet_length(seg) > 768 or seg ~ '[\]\[.#$/\x01-\x1f\x7f]' then
                    return null;
                end if;
                return jsonb_build_object('$s', target -> '$s', 'p', (target -> 'p') || to_jsonb(seg));
            end if;
            snap_path := target -> 'p';
            for seg in select s from unnest(string_to_array(arg #>> '{}', '/')) s loop
                if seg <> '' then
                    if not private.zoe_key_ok(seg) then
                        return null;
                    end if;
                    snap_path := snap_path || to_jsonb(seg);
                end if;
            end loop;
            if snap_path = target -> 'p' then
                return null;
            end if;
            return jsonb_build_object('$s', target -> '$s', 'p', snap_path);
        when 'parent' then
            if jsonb_array_length(target -> 'p') = 0 then
                return null;
            end if;
            return jsonb_build_object('$s', target -> '$s', 'p', (target -> 'p') - (jsonb_array_length(target -> 'p') - 1));
        when 'val' then
            return private.zoe_snap_val(target, p_ctx);
        when 'exists' then
            return to_jsonb(private.zoe_snap_exists(target, p_ctx));
        when 'isString' then
            if jsonb_array_length(target -> 'p') <= 1 then
                return 'false'::jsonb;
            end if;
            return to_jsonb(jsonb_typeof(private.zoe_snap_val(target, p_ctx)) = 'string');
        when 'isNumber' then
            if jsonb_array_length(target -> 'p') <= 1 then
                return 'false'::jsonb;
            end if;
            return to_jsonb(jsonb_typeof(private.zoe_snap_val(target, p_ctx)) = 'number');
        when 'isBoolean' then
            if jsonb_array_length(target -> 'p') <= 1 then
                return 'false'::jsonb;
            end if;
            return to_jsonb(jsonb_typeof(private.zoe_snap_val(target, p_ctx)) = 'boolean');
        when 'hasChildren' then
            if jsonb_array_length(target -> 'p') <= 1 then
                if jsonb_array_length(p_expr -> 'a') = 0 then
                    return to_jsonb(private.zoe_snap_exists(target, p_ctx));
                end if;
                arg := private.zoe_eval(p_expr -> 'a' -> 0, p_ctx, p_scope);
                if arg is null or jsonb_typeof(arg) <> 'array' then
                    return null;
                end if;
                for item in select e.value from jsonb_array_elements(arg) e loop
                    if jsonb_typeof(item) <> 'string' then
                        return null;
                    end if;
                end loop;
                if not private.zoe_snap_exists(target, p_ctx) then
                    return 'false'::jsonb;
                end if;
                for item in select e.value from jsonb_array_elements(arg) e loop
                    if not private.zoe_key_ok(item #>> '{}')
                            or not private.zoe_snap_exists(jsonb_build_object('$s', target -> '$s', 'p', (target -> 'p') || item), p_ctx) then
                        return 'false'::jsonb;
                    end if;
                end loop;
                return 'true'::jsonb;
            end if;
            value := private.zoe_snap_val(target, p_ctx);
            if jsonb_array_length(p_expr -> 'a') = 0 then
                return to_jsonb(jsonb_typeof(value) = 'object');
            end if;
            arg := private.zoe_eval(p_expr -> 'a' -> 0, p_ctx, p_scope);
            if arg is null or jsonb_typeof(arg) <> 'array' then
                return null;
            end if;
            for item in select e.value from jsonb_array_elements(arg) e loop
                if jsonb_typeof(item) <> 'string' then
                    return null;
                end if;
            end loop;
            if jsonb_typeof(value) <> 'object' then
                return 'false'::jsonb;
            end if;
            for item in select e.value from jsonb_array_elements(arg) e loop
                if not value ? (item #>> '{}') then
                    return 'false'::jsonb;
                end if;
            end loop;
            return 'true'::jsonb;
        when 'hasChild' then
            if p_expr -> 'a' -> 0 ->> 't' = 'l' then
                arg := p_expr -> 'a' -> 0 -> 'v';
            else
                arg := private.zoe_eval(p_expr -> 'a' -> 0, p_ctx, p_scope);
            end if;
            if arg is null or jsonb_typeof(arg) <> 'string' then
                return null;
            end if;
            if jsonb_array_length(target -> 'p') <= 1 then
                return to_jsonb(private.zoe_key_ok(arg #>> '{}')
                    and private.zoe_snap_exists(jsonb_build_object('$s', target -> '$s', 'p', (target -> 'p') || arg), p_ctx));
            end if;
            value := private.zoe_snap_val(target, p_ctx);
            return to_jsonb(jsonb_typeof(value) = 'object' and value ? (arg #>> '{}'));
        else
            return null;
        end case;
    else
        return null;
    end case;
end
$$;

create or replace function private.zoe_validate_tree(p_node jsonb, p_path text[], p_value jsonb, p_vars jsonb, p_ctx jsonb) returns boolean
language plpgsql stable set search_path = ''
as $$
declare
    children jsonb := coalesce(p_node -> 'c', '{}'::jsonb);
    wild jsonb := p_node -> 'x' -> 'r';
    wild_name text := p_node -> 'x' ->> 'n';
    child_key text;
    child_value jsonb;
    child_node jsonb;
    child_vars jsonb;
    child_path text[];
    parent_doc jsonb;
    has_guard boolean;
    guard_key jsonb;
begin
    if children = '{}'::jsonb and wild is not null then
        if not (wild ? 'c') and not (wild ? 'x') and wild ? 'v' then
            if wild -> 'v' = $ast${"t":"&&","l":{"t":"m","n":"isNumber","o":{"t":"newData"},"a":[]},"r":{"t":"b","o":">","l":{"t":"m","n":"val","o":{"t":"newData"},"a":[]},"r":{"t":"l","v":0}}}$ast$::jsonb then
                return not exists (
                    select 1 from jsonb_each(p_value) e
                    where case when jsonb_typeof(e.value) <> 'number' then true
                        else (e.value #>> '{}')::numeric <= 0 end
                );
            end if;
            if wild_name = '$barcodeKey' and cardinality(p_path) >= 3
                    and wild -> 'v' = $ast${"t":"&&","l":{"t":"&&","l":{"t":"&&","l":{"t":"m","n":"isString","o":{"t":"newData"},"a":[]},"r":{"t":"b","o":">","l":{"t":"p","n":"length","o":{"t":"m","n":"val","o":{"t":"newData"},"a":[]}},"r":{"t":"l","v":0}}},"r":{"t":"b","o":"<=","l":{"t":"p","n":"length","o":{"t":"m","n":"val","o":{"t":"newData"},"a":[]}},"r":{"t":"l","v":64}}},"r":{"t":"||","l":{"t":"u","o":"!","e":{"t":"m","n":"hasChild","o":{"t":"m","n":"parent","o":{"t":"m","n":"parent","o":{"t":"newData"},"a":[]},"a":[],"f":{"b":"n","u":2}},"a":[{"t":"l","v":"restoreGuard"}]}},"r":{"t":"b","o":"===","l":{"t":"m","n":"val","o":{"t":"m","n":"child","o":{"t":"m","n":"parent","o":{"t":"m","n":"parent","o":{"t":"newData"},"a":[]},"a":[]},"a":[{"t":"l","v":"restoreGuard/target/key"}],"f":{"b":"n","u":2,"l":["restoreGuard","target","key"]}},"a":[]},"r":{"t":"v","n":"$barcodeKey"}}}}$ast$::jsonb then
                parent_doc := private.zoe_snap_val(jsonb_build_object('$s', 1, 'p', to_jsonb(p_path[1:cardinality(p_path) - 1])), p_ctx);
                has_guard := jsonb_typeof(parent_doc) = 'object' and parent_doc ? 'restoreGuard';
                guard_key := case when has_guard then parent_doc #> array['restoreGuard', 'target', 'key'] else null end;
                return not exists (
                    select 1 from jsonb_each(p_value) e
                    where case when jsonb_typeof(e.value) <> 'string' then true
                        else private.zoe_utf16_length(e.value #>> '{}') not between 1 and 64
                            or (has_guard and (guard_key is null or jsonb_typeof(guard_key) <> 'string' or guard_key is distinct from to_jsonb(e.key))) end
                );
            end if;
            if wild_name = '$op'
                    and wild -> 'v' = $ast${"t":"&&","l":{"t":"&&","l":{"t":"&&","l":{"t":"m","n":"isNumber","o":{"t":"newData"},"a":[]},"r":{"t":"b","o":">=","l":{"t":"m","n":"val","o":{"t":"newData"},"a":[]},"r":{"t":"l","v":1}}},"r":{"t":"b","o":">=","l":{"t":"p","n":"length","o":{"t":"v","n":"$op"}},"r":{"t":"l","v":8}}},"r":{"t":"b","o":"<=","l":{"t":"p","n":"length","o":{"t":"v","n":"$op"}},"r":{"t":"l","v":40}}}$ast$::jsonb then
                return not exists (
                    select 1 from jsonb_each(p_value) e
                    where case when jsonb_typeof(e.value) <> 'number' then true
                        else (e.value #>> '{}')::numeric < 1
                            or private.zoe_utf16_length(e.key) not between 8 and 40 end
                );
            end if;
        elsif wild = $ast${"v":{"t":"m","n":"hasChildren","o":{"t":"newData"},"a":[]},"c":{"c":{"v":{"t":"&&","l":{"t":"m","n":"isNumber","o":{"t":"newData"},"a":[]},"r":{"t":"b","o":">=","l":{"t":"m","n":"val","o":{"t":"newData"},"a":[]},"r":{"t":"l","v":0}}}},"d":{"v":{"t":"&&","l":{"t":"m","n":"isNumber","o":{"t":"newData"},"a":[]},"r":{"t":"b","o":">=","l":{"t":"m","n":"val","o":{"t":"newData"},"a":[]},"r":{"t":"l","v":0}}}}},"x":{"n":"$other","r":{"v":{"t":"l","v":false}}}}$ast$::jsonb then
            return not exists (
                select 1 from jsonb_each(p_value) e
                where case when jsonb_typeof(e.value) <> 'object' then true
                    else exists (
                        select 1 from jsonb_each(e.value) f
                        where case when f.key not in ('c', 'd') or jsonb_typeof(f.value) <> 'number' then true
                            else (f.value #>> '{}')::numeric < 0 end
                    ) end
            );
        end if;
    end if;
    for child_key, child_value in select e.key, e.value from jsonb_each(p_value) e loop
        if children ? child_key then
            child_node := children -> child_key;
            child_vars := p_vars;
        elsif wild is not null then
            child_node := wild;
            child_vars := p_vars || jsonb_build_object(wild_name, child_key);
        else
            continue;
        end if;
        child_path := p_path || child_key;
        if child_node ? 'v' and coalesce(private.zoe_eval(child_node -> 'v', p_ctx,
                jsonb_build_object('vars', child_vars, 'loc', to_jsonb(child_path), 'nv', child_value)) <> 'true'::jsonb, true) then
            return false;
        end if;
        if jsonb_typeof(child_value) = 'object' and (child_node ? 'c' or child_node ? 'x')
                and not private.zoe_validate_tree(child_node, child_path, child_value, child_vars, p_ctx) then
            return false;
        end if;
    end loop;
    return true;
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
    i integer;
    seg text;
    scope jsonb;
    post jsonb;
    doc_key text;
    pre_doc jsonb;
    post_doc jsonb;
    ov jsonb;
    nv jsonb;
begin
    if depth >= 2 then
        doc_key := p_path[1] || '/' || p_path[2];
        if p_path[1] <> 'zoew_restore_attestations' and (p_ctx #> array['touched', doc_key]) is not null then
            pre_doc := coalesce(p_ctx -> 'pre' -> doc_key, 'null'::jsonb);
            post_doc := coalesce(p_ctx -> 'post' -> doc_key, 'null'::jsonb);
        else
            pre_doc := private.zoe_snap_val(jsonb_build_object('$s', 0, 'p', to_jsonb(p_path[1:2])), p_ctx);
            post_doc := private.zoe_snap_val(jsonb_build_object('$s', 1, 'p', to_jsonb(p_path[1:2])), p_ctx);
        end if;
    end if;
    for i in 0 .. depth loop
        if i > 0 then
            seg := p_path[i];
            if node -> 'c' ? seg then
                node := node -> 'c' -> seg;
            elsif node ? 'x' then
                vars := vars || jsonb_build_object(node -> 'x' ->> 'n', seg);
                node := node -> 'x' -> 'r';
            else
                node := null;
            end if;
        end if;
        exit when node is null;
        if i >= 2 then
            if i = 2 then
                ov := pre_doc;
                nv := post_doc;
            else
                ov := coalesce(pre_doc #> p_path[3:i], 'null'::jsonb);
                nv := coalesce(post_doc #> p_path[3:i], 'null'::jsonb);
            end if;
            scope := jsonb_build_object('vars', vars, 'loc', to_jsonb(p_path[1:i]), 'nv', nv, 'ov', ov);
        else
            scope := jsonb_build_object('vars', vars, 'loc', to_jsonb(p_path[1:i]));
        end if;
        if not granted and node ? 'w' then
            if node -> 'w' = '{"t":"l","v":false}'::jsonb then
                granted := false;
            elsif node -> 'w' = '{"t":"l","v":true}'::jsonb then
                granted := true;
            else
                granted := coalesce(private.zoe_eval(node -> 'w', p_ctx, scope) = 'true'::jsonb, false);
            end if;
        end if;
        if node ? 'v' then
            if i >= 2 then
                if nv <> 'null'::jsonb and coalesce(private.zoe_eval(node -> 'v', p_ctx, scope) <> 'true'::jsonb, true) then
                    return false;
                end if;
            elsif private.zoe_snap_exists(jsonb_build_object('$s', 1, 'p', to_jsonb(p_path[1:i])), p_ctx)
                    and coalesce(private.zoe_eval(node -> 'v', p_ctx, scope) <> 'true'::jsonb, true) then
                return false;
            end if;
        end if;
        if i = depth and (node ? 'c' or node ? 'x') then
            post := case when i >= 2 then nv else private.zoe_snap_val(jsonb_build_object('$s', 1, 'p', to_jsonb(p_path)), p_ctx) end;
            if jsonb_typeof(post) = 'object' and not private.zoe_validate_tree(node, p_path, post, vars, p_ctx) then
                return false;
            end if;
        end if;
    end loop;
    return granted;
end
$$;

revoke all on function private.zoe_doc_barcode_codes(jsonb) from public, anon, authenticated, service_role;
grant execute on function private.zoe_doc_barcode_codes(jsonb) to authenticated;

revoke all on function private.zoe_utf16_length(text),
    private.zoe_restore_rules_cache_v1(jsonb), private.zoe_restore_first_commit_v1(),
    private.zoe_eval(jsonb, jsonb, jsonb), private.zoe_validate_tree(jsonb, text[], jsonb, jsonb, jsonb),
    private.zoe_check_location(jsonb, text[], jsonb)
    from public, anon, authenticated, service_role;

revoke all on function public.zoe_find_barcode_holders(text) from public, anon, authenticated, service_role;
grant execute on function public.zoe_find_barcode_holders(text) to authenticated;

notify pgrst, 'reload schema';
