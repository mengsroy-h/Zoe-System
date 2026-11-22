create or replace function private.zoe_flatten_expr_v1(p_expr jsonb, p_slim boolean default false) returns jsonb
language plpgsql immutable parallel safe set search_path = ''
as $$
declare
    kind text;
    work jsonb[];
    wtop integer;
    item jsonb;
    parts jsonb[];
    out_arr jsonb;
begin
    if p_expr is null or jsonb_typeof(p_expr) <> 'object' then
        return p_expr;
    end if;
    kind := p_expr ->> 't';
    if kind in ('&&', '||') then
        work := array[p_expr];
        wtop := 1;
        parts := '{}'::jsonb[];
        while wtop > 0 loop
            item := work[wtop];
            wtop := wtop - 1;
            if item ->> 't' = kind then
                work[wtop + 1] := item -> 'r';
                work[wtop + 2] := item -> 'l';
                wtop := wtop + 2;
            else
                parts := array_append(parts, item);
            end if;
        end loop;
        if p_slim or cardinality(parts) >= 5 then
            select coalesce(jsonb_agg(private.zoe_flatten_expr_v1(u.e, true) order by u.ord), '[]'::jsonb)
            into out_arr
            from unnest(parts) with ordinality as u(e, ord);
            return jsonb_build_object(
                't', case when kind = '&&' then 'and' else 'or' end,
                'a', out_arr
            );
        end if;
        return jsonb_build_object(
            't', kind,
            'l', private.zoe_flatten_expr_v1(p_expr -> 'l', false),
            'r', private.zoe_flatten_expr_v1(p_expr -> 'r', false)
        );
    elsif kind = 'm' then
        if p_slim and p_expr ? 'f' then
            return jsonb_build_object('t', 'f', 'f', p_expr -> 'f');
        end if;
        if p_slim and (p_expr -> 'o' ->> 't') = 'm' and p_expr -> 'o' ? 'f' then
            if jsonb_array_length(p_expr -> 'a') > 0 then
                select coalesce(jsonb_agg(private.zoe_flatten_expr_v1(u.e, true) order by u.ord), '[]'::jsonb)
                into out_arr
                from jsonb_array_elements(p_expr -> 'a') with ordinality as u(e, ord);
                return jsonb_build_object('t', 'mf', 'n', p_expr -> 'n', 'h', p_expr -> 'o' -> 'f', 'a', out_arr);
            end if;
            return jsonb_build_object('t', 'mf', 'n', p_expr -> 'n', 'h', p_expr -> 'o' -> 'f');
        end if;
        select coalesce(jsonb_agg(private.zoe_flatten_expr_v1(u.e, p_slim) order by u.ord), '[]'::jsonb)
        into out_arr
        from jsonb_array_elements(p_expr -> 'a') with ordinality as u(e, ord);
        if p_expr ? 'f' then
            return jsonb_build_object('t', 'm', 'n', p_expr -> 'n', 'o', private.zoe_flatten_expr_v1(p_expr -> 'o', p_slim), 'a', out_arr, 'f', p_expr -> 'f');
        end if;
        return jsonb_build_object('t', 'm', 'n', p_expr -> 'n', 'o', private.zoe_flatten_expr_v1(p_expr -> 'o', p_slim), 'a', out_arr);
    elsif kind = 'b' then
        return jsonb_build_object('t', 'b', 'o', p_expr -> 'o', 'l', private.zoe_flatten_expr_v1(p_expr -> 'l', p_slim), 'r', private.zoe_flatten_expr_v1(p_expr -> 'r', p_slim));
    elsif kind = 'u' then
        return jsonb_build_object('t', 'u', 'o', p_expr -> 'o', 'e', private.zoe_flatten_expr_v1(p_expr -> 'e', p_slim));
    elsif kind = 'p' then
        return jsonb_build_object('t', 'p', 'n', p_expr -> 'n', 'o', private.zoe_flatten_expr_v1(p_expr -> 'o', p_slim));
    elsif kind = 'arr' then
        select coalesce(jsonb_agg(private.zoe_flatten_expr_v1(u.e, p_slim) order by u.ord), '[]'::jsonb)
        into out_arr
        from jsonb_array_elements(p_expr -> 'items') with ordinality as u(e, ord);
        return jsonb_build_object('t', 'arr', 'items', out_arr);
    end if;
    return p_expr;
end
$$;

create or replace function private.zoe_flatten_rules_v1(p_node jsonb) returns jsonb
language plpgsql immutable parallel safe set search_path = ''
as $$
declare
    out_node jsonb := '{}'::jsonb;
    child_obj jsonb;
begin
    if p_node is null or jsonb_typeof(p_node) <> 'object' then
        return p_node;
    end if;
    if p_node ? 'w' then
        out_node := out_node || jsonb_build_object('w', private.zoe_flatten_expr_v1(p_node -> 'w', true));
    end if;
    if p_node ? 'v' then
        out_node := out_node || jsonb_build_object('v', private.zoe_flatten_expr_v1(p_node -> 'v', octet_length((p_node -> 'v')::text) > 1500));
    end if;
    if p_node ? 'c' then
        select coalesce(jsonb_object_agg(e.key, private.zoe_flatten_rules_v1(e.value)), '{}'::jsonb)
        into child_obj
        from jsonb_each(p_node -> 'c') e;
        out_node := out_node || jsonb_build_object('c', child_obj);
    end if;
    if p_node ? 'x' then
        out_node := out_node || jsonb_build_object('x', jsonb_build_object('n', p_node -> 'x' -> 'n', 'r', private.zoe_flatten_rules_v1(p_node -> 'x' -> 'r')));
    end if;
    return out_node;
end
$$;

do $build_flat_rules$
declare
    rec record;
    flat_val jsonb;
    orig_txt text;
    flat_txt text;
    orig_cases text := '';
    flat_cases text := '';
    orig_body text;
    flat_body text;
begin
    for rec in
        select e.key, e.value
        from jsonb_each(coalesce(private.zoe_rules() -> 'c', '{}'::jsonb)) e
        order by e.key
    loop
        flat_val := private.zoe_flatten_rules_v1(rec.value);
        if flat_val <> rec.value then
            orig_txt := rec.value::text;
            flat_txt := flat_val::text;
            if strpos(orig_txt, '$zoe_o$') > 0 or strpos(orig_txt, '$zoe_ro$') > 0
                    or strpos(flat_txt, '$zoe_f$') > 0 or strpos(flat_txt, '$zoe_rf$') > 0 then
                raise exception 'flat-rules-quote-collision';
            end if;
            orig_cases := orig_cases || format(' when %L then $zoe_o$%s$zoe_o$::jsonb', rec.key, orig_txt);
            flat_cases := flat_cases || format(' when %L then $zoe_f$%s$zoe_f$::jsonb', rec.key, flat_txt);
        end if;
    end loop;
    if orig_cases = '' then
        orig_body := 'select null::jsonb';
        flat_body := 'select null::jsonb';
    else
        orig_body := 'select case p_root' || orig_cases || ' else null::jsonb end';
        flat_body := 'select case p_root' || flat_cases || ' else null::jsonb end';
    end if;
    execute 'create or replace function private.zoe_rules_orig_root_v1(p_root text) returns jsonb language sql immutable parallel safe set search_path = '''' as $zoe_ro$ ' || orig_body || ' $zoe_ro$';
    execute 'create or replace function private.zoe_rules_flat_root_v1(p_root text) returns jsonb language sql immutable parallel safe set search_path = '''' as $zoe_rf$ ' || flat_body || ' $zoe_rf$';
end
$build_flat_rules$;

create or replace function private.zoe_eval_fast(p_expr jsonb, p_ctx jsonb, p_scope jsonb) returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
    tenant uuid := (p_ctx ->> 't')::uuid;
    pre_map jsonb := coalesce(p_ctx -> 'pre', '{}'::jsonb);
    post_map jsonb := coalesce(p_ctx -> 'post', '{}'::jsonb);
    touched_map jsonb := coalesce(p_ctx -> 'touched', '{}'::jsonb);
    vars_map jsonb := coalesce(p_scope -> 'vars', '{}'::jsonb);
    loc_json jsonb := p_scope -> 'loc';
    loc_is_arr boolean := jsonb_typeof(loc_json) = 'array';
    loc_arr text[] := case when loc_is_arr then array(select jsonb_array_elements_text(loc_json)) else null end;
    loc_len integer := case when loc_is_arr then cardinality(loc_arr) else 0 end;
    loc_root text := case when loc_len >= 2 then loc_arr[1] else null end;
    loc_key text := case when loc_len >= 2 then loc_arr[2] else null end;
    loc_doc_key text := case when loc_len >= 2 then loc_arr[1] || '/' || loc_arr[2] else null end;
    loc_touched boolean := loc_doc_key is not null and touched_map ? loc_doc_key;
    loc_pre jsonb := case when loc_touched then coalesce(pre_map -> loc_doc_key, 'null'::jsonb) else null end;
    loc_post jsonb := case when loc_touched then coalesce(post_map -> loc_doc_key, 'null'::jsonb) else null end;
    has_nv boolean := p_scope ? 'nv';
    nv_val jsonb := case when has_nv then p_scope -> 'nv' else null end;
    now_json jsonb := null;
    uid_loaded boolean := false;
    uid_json jsonb := null;
    ext_cache jsonb := '{}'::jsonb;
    cur jsonb := p_expr;
    res jsonb := null;
    unwinding boolean := false;
    top integer := 0;
    st_op smallint[] := '{}'::smallint[];
    st_bop text[] := '{}'::text[];
    st_val jsonb[] := '{}'::jsonb[];
    arr_active boolean := false;
    cur_arr jsonb := null;
    cur_arr_idx integer := 0;
    cur_arr_len integer := 0;
    cur_arr_and boolean := true;
    arr_depth integer := 0;
    arr_s1 jsonb := null;
    arr_s2 jsonb := null;
    arr_s3 jsonb := null;
    arr_s4 jsonb := null;
    arr_s5 jsonb := null;
    arr_s6 jsonb := null;
    arr_s7 jsonb := null;
    arr_s8 jsonb := null;
    st_arr jsonb[] := '{}'::jsonb[];
    st_arr_idx integer[] := '{}'::integer[];
    st_arr_len integer[] := '{}'::integer[];
    st_arr_and boolean[] := '{}'::boolean[];
    fop smallint;
    kind text;
    sub_kind text;
    op text;
    mname text;
    m_args jsonb;
    l_expr jsonb;
    r_expr jsonb;
    left_value jsonb;
    right_value jsonb;
    left_type text;
    right_type text;
    same boolean;
    left_num numeric;
    right_num numeric;
    hint jsonb;
    hl jsonb;
    item jsonb;
    arg_expr jsonb;
    arg jsonb;
    target jsonb;
    doc jsonb;
    val jsonb;
    doc_key text;
    raw_seg text;
    seg text;
    snap_path text[];
    side_i integer;
    sp_len integer;
    u_cnt integer;
    prev_len integer;
    arr_len_tmp integer;
    k integer;
    acc jsonb;
    have_left boolean;
    have_right boolean;
    have_arg boolean;
    needs_arg boolean;
    do_binary boolean;
    do_method boolean;
    do_pop_arr boolean;
    ok boolean;
begin
    if p_expr is null then
        return null;
    end if;
    loop
        do_binary := false;
        do_method := false;
        if not unwinding then
            kind := cur ->> 't';
            case kind
            when 'and', 'or' then
                hl := cur -> 'a';
                arr_len_tmp := jsonb_array_length(hl);
                if arr_len_tmp = 0 then
                    return null;
                end if;
                if arr_active then
                    arr_depth := arr_depth + 1;
                    case arr_depth
                    when 1 then arr_s1 := cur_arr;
                    when 2 then arr_s2 := cur_arr;
                    when 3 then arr_s3 := cur_arr;
                    when 4 then arr_s4 := cur_arr;
                    when 5 then arr_s5 := cur_arr;
                    when 6 then arr_s6 := cur_arr;
                    when 7 then arr_s7 := cur_arr;
                    when 8 then arr_s8 := cur_arr;
                    else st_arr[arr_depth - 8] := cur_arr;
                    end case;
                    st_arr_idx[arr_depth] := cur_arr_idx;
                    st_arr_len[arr_depth] := cur_arr_len;
                    st_arr_and[arr_depth] := cur_arr_and;
                end if;
                arr_active := true;
                cur_arr := hl;
                cur_arr_idx := 0;
                cur_arr_len := arr_len_tmp;
                cur_arr_and := (kind = 'and');
                top := top + 1;
                st_op[top] := 1;
                cur := cur_arr -> 0;
                continue;
            when 'mf' then
                hint := cur -> 'h';
                if hint ->> 'b' <> 'r' and not loc_is_arr then
                    return null;
                end if;
                side_i := case when hint ->> 'b' = 'n' then 1 else 0 end;
                snap_path := case when hint ->> 'b' = 'r' then '{}'::text[] else loc_arr end;
                if hint ? 'u' then
                    u_cnt := (hint ->> 'u')::integer;
                    if u_cnt > cardinality(snap_path) then
                        return null;
                    end if;
                    if u_cnt = cardinality(snap_path) then
                        snap_path := '{}'::text[];
                    elsif u_cnt > 0 then
                        snap_path := snap_path[1:cardinality(snap_path) - u_cnt];
                    end if;
                end if;
                if hint ? 'l' then
                    hl := hint -> 'l';
                    for k in 0 .. jsonb_array_length(hl) - 1 loop
                        snap_path := array_append(snap_path, hl ->> k);
                    end loop;
                elsif hint ? 's' then
                    hl := hint -> 's';
                    for k in 0 .. jsonb_array_length(hl) - 1 loop
                        item := hl -> k;
                        if jsonb_typeof(item) = 'string' then
                            snap_path := array_append(snap_path, item #>> '{}');
                            continue;
                        end if;
                        arg := vars_map -> (item ->> 'v');
                        if arg is null or jsonb_typeof(arg) <> 'string' then
                            return null;
                        end if;
                        raw_seg := arg #>> '{}';
                        if strpos(raw_seg, '/') = 0 then
                            if raw_seg = '' or octet_length(raw_seg) > 768 or raw_seg ~ '[\]\[.#$/\x01-\x1f\x7f]' then
                                return null;
                            end if;
                            snap_path := array_append(snap_path, raw_seg);
                            continue;
                        end if;
                        prev_len := cardinality(snap_path);
                        foreach seg in array string_to_array(raw_seg, '/') loop
                            if seg <> '' then
                                if octet_length(seg) > 768 or seg ~ '[\]\[.#$/\x01-\x1f\x7f]' then
                                    return null;
                                end if;
                                snap_path := array_append(snap_path, seg);
                            end if;
                        end loop;
                        if cardinality(snap_path) = prev_len then
                            return null;
                        end if;
                    end loop;
                end if;
                mname := cur ->> 'n';
                m_args := cur -> 'a';
                have_arg := false;
                needs_arg := mname in ('child', 'hasChild') or (mname = 'hasChildren' and m_args is not null and jsonb_array_length(m_args) > 0);
                do_method := true;
            when 'b' then
                op := cur ->> 'o';
                l_expr := cur -> 'l';
                r_expr := cur -> 'r';
                have_left := false;
                sub_kind := l_expr ->> 't';
                if sub_kind = 'l' then
                    left_value := l_expr -> 'v';
                    if left_value is null then return null; end if;
                    have_left := true;
                elsif sub_kind = 'v' then
                    left_value := vars_map -> (l_expr ->> 'n');
                    if left_value is null then return null; end if;
                    have_left := true;
                elsif sub_kind = 'auth' then
                    left_value := '{}'::jsonb;
                    have_left := true;
                elsif sub_kind = 'now' then
                    if now_json is null then
                        now_json := to_jsonb((p_ctx ->> 'now')::numeric);
                    end if;
                    left_value := now_json;
                    have_left := true;
                elsif sub_kind = 'auth_uid' then
                    if not uid_loaded then
                        uid_json := coalesce(to_jsonb(auth.uid()::text), 'null'::jsonb);
                        uid_loaded := true;
                    end if;
                    left_value := uid_json;
                    have_left := true;
                end if;
                have_right := false;
                sub_kind := r_expr ->> 't';
                if sub_kind = 'l' then
                    right_value := r_expr -> 'v';
                    if right_value is null then return null; end if;
                    have_right := true;
                elsif sub_kind = 'v' then
                    right_value := vars_map -> (r_expr ->> 'n');
                    if right_value is null then return null; end if;
                    have_right := true;
                elsif sub_kind = 'auth' then
                    right_value := '{}'::jsonb;
                    have_right := true;
                elsif sub_kind = 'now' then
                    if now_json is null then
                        now_json := to_jsonb((p_ctx ->> 'now')::numeric);
                    end if;
                    right_value := now_json;
                    have_right := true;
                elsif sub_kind = 'auth_uid' then
                    if not uid_loaded then
                        uid_json := coalesce(to_jsonb(auth.uid()::text), 'null'::jsonb);
                        uid_loaded := true;
                    end if;
                    right_value := uid_json;
                    have_right := true;
                end if;
                if have_left and have_right then
                    do_binary := true;
                elsif have_left then
                    top := top + 1;
                    st_op[top] := 11;
                    st_bop[top] := op;
                    st_val[top] := left_value;
                    cur := r_expr;
                    continue;
                elsif have_right then
                    top := top + 1;
                    st_op[top] := 10;
                    st_bop[top] := op;
                    st_val[top] := right_value;
                    cur := l_expr;
                    continue;
                else
                    top := top + 1;
                    st_op[top] := 12;
                    st_bop[top] := op;
                    st_val[top] := r_expr;
                    cur := l_expr;
                    continue;
                end if;
            when 'u' then
                op := cur ->> 'o';
                if op = '!' then
                    top := top + 1;
                    st_op[top] := 6;
                    cur := cur -> 'e';
                    continue;
                elsif op = '-' then
                    top := top + 1;
                    st_op[top] := 7;
                    cur := cur -> 'e';
                    continue;
                else
                    return null;
                end if;
            when 'l' then
                res := cur -> 'v';
                if res is null then
                    return null;
                end if;
                unwinding := true;
                continue;
            when 'v' then
                res := vars_map -> (cur ->> 'n');
                if res is null then
                    return null;
                end if;
                unwinding := true;
                continue;
            when 'p' then
                if cur ->> 'n' <> 'length' then
                    return null;
                end if;
                top := top + 1;
                st_op[top] := 8;
                cur := cur -> 'o';
                continue;
            when 'f' then
                hint := cur -> 'f';
                if hint ->> 'b' <> 'r' and not loc_is_arr then
                    return null;
                end if;
                side_i := case when hint ->> 'b' = 'n' then 1 else 0 end;
                snap_path := case when hint ->> 'b' = 'r' then '{}'::text[] else loc_arr end;
                if hint ? 'u' then
                    u_cnt := (hint ->> 'u')::integer;
                    if u_cnt > cardinality(snap_path) then
                        return null;
                    end if;
                    if u_cnt = cardinality(snap_path) then
                        snap_path := '{}'::text[];
                    elsif u_cnt > 0 then
                        snap_path := snap_path[1:cardinality(snap_path) - u_cnt];
                    end if;
                end if;
                if hint ? 'l' then
                    hl := hint -> 'l';
                    for k in 0 .. jsonb_array_length(hl) - 1 loop
                        snap_path := array_append(snap_path, hl ->> k);
                    end loop;
                elsif hint ? 's' then
                    hl := hint -> 's';
                    for k in 0 .. jsonb_array_length(hl) - 1 loop
                        item := hl -> k;
                        if jsonb_typeof(item) = 'string' then
                            snap_path := array_append(snap_path, item #>> '{}');
                            continue;
                        end if;
                        arg := vars_map -> (item ->> 'v');
                        if arg is null or jsonb_typeof(arg) <> 'string' then
                            return null;
                        end if;
                        raw_seg := arg #>> '{}';
                        if strpos(raw_seg, '/') = 0 then
                            if raw_seg = '' or octet_length(raw_seg) > 768 or raw_seg ~ '[\]\[.#$/\x01-\x1f\x7f]' then
                                return null;
                            end if;
                            snap_path := array_append(snap_path, raw_seg);
                            continue;
                        end if;
                        prev_len := cardinality(snap_path);
                        foreach seg in array string_to_array(raw_seg, '/') loop
                            if seg <> '' then
                                if octet_length(seg) > 768 or seg ~ '[\]\[.#$/\x01-\x1f\x7f]' then
                                    return null;
                                end if;
                                snap_path := array_append(snap_path, seg);
                            end if;
                        end loop;
                        if cardinality(snap_path) = prev_len then
                            return null;
                        end if;
                    end loop;
                end if;
                res := jsonb_build_object('$s', side_i, 'p', to_jsonb(snap_path));
                unwinding := true;
                continue;
            when '&&', '||' then
                top := top + 1;
                st_op[top] := case when kind = '&&' then 3 else 4 end;
                st_val[top] := cur -> 'r';
                cur := cur -> 'l';
                continue;
            when 'm' then
                mname := cur ->> 'n';
                hint := case when cur ? 'f' then cur -> 'f' when (cur -> 'o' ->> 't') in ('m', 'f') and cur -> 'o' ? 'f' then cur -> 'o' -> 'f' else null end;
                if hint is not null and (hint ->> 'b' = 'r' or loc_is_arr) then
                    side_i := case when hint ->> 'b' = 'n' then 1 else 0 end;
                    snap_path := case when hint ->> 'b' = 'r' then '{}'::text[] else loc_arr end;
                    if hint ? 'u' then
                        u_cnt := (hint ->> 'u')::integer;
                        if u_cnt > cardinality(snap_path) then
                            return null;
                        end if;
                        if u_cnt = cardinality(snap_path) then
                            snap_path := '{}'::text[];
                        elsif u_cnt > 0 then
                            snap_path := snap_path[1:cardinality(snap_path) - u_cnt];
                        end if;
                    end if;
                    if hint ? 'l' then
                        hl := hint -> 'l';
                        for k in 0 .. jsonb_array_length(hl) - 1 loop
                            snap_path := array_append(snap_path, hl ->> k);
                        end loop;
                    elsif hint ? 's' then
                        hl := hint -> 's';
                        for k in 0 .. jsonb_array_length(hl) - 1 loop
                            item := hl -> k;
                            if jsonb_typeof(item) = 'string' then
                                snap_path := array_append(snap_path, item #>> '{}');
                                continue;
                            end if;
                            arg := vars_map -> (item ->> 'v');
                            if arg is null or jsonb_typeof(arg) <> 'string' then
                                return null;
                            end if;
                            raw_seg := arg #>> '{}';
                            if strpos(raw_seg, '/') = 0 then
                                if raw_seg = '' or octet_length(raw_seg) > 768 or raw_seg ~ '[\]\[.#$/\x01-\x1f\x7f]' then
                                    return null;
                                end if;
                                snap_path := array_append(snap_path, raw_seg);
                                continue;
                            end if;
                            prev_len := cardinality(snap_path);
                            foreach seg in array string_to_array(raw_seg, '/') loop
                                if seg <> '' then
                                    if octet_length(seg) > 768 or seg ~ '[\]\[.#$/\x01-\x1f\x7f]' then
                                        return null;
                                    end if;
                                    snap_path := array_append(snap_path, seg);
                                end if;
                            end loop;
                            if cardinality(snap_path) = prev_len then
                                return null;
                            end if;
                        end loop;
                    end if;
                    if cur ? 'f' then
                        res := jsonb_build_object('$s', side_i, 'p', to_jsonb(snap_path));
                        unwinding := true;
                        continue;
                    end if;
                    m_args := cur -> 'a';
                    have_arg := false;
                    needs_arg := mname in ('child', 'hasChild') or (mname = 'hasChildren' and m_args is not null and jsonb_array_length(m_args) > 0);
                    do_method := true;
                else
                    sub_kind := cur -> 'o' ->> 't';
                    if sub_kind = 'newData' and loc_is_arr then
                        side_i := 1;
                        snap_path := loc_arr;
                        m_args := cur -> 'a';
                        have_arg := false;
                        needs_arg := mname in ('child', 'hasChild') or (mname = 'hasChildren' and m_args is not null and jsonb_array_length(m_args) > 0);
                        do_method := true;
                    elsif sub_kind = 'data' and loc_is_arr then
                        side_i := 0;
                        snap_path := loc_arr;
                        m_args := cur -> 'a';
                        have_arg := false;
                        needs_arg := mname in ('child', 'hasChild') or (mname = 'hasChildren' and m_args is not null and jsonb_array_length(m_args) > 0);
                        do_method := true;
                    elsif sub_kind = 'root' then
                        side_i := 0;
                        snap_path := '{}'::text[];
                        m_args := cur -> 'a';
                        have_arg := false;
                        needs_arg := mname in ('child', 'hasChild') or (mname = 'hasChildren' and m_args is not null and jsonb_array_length(m_args) > 0);
                        do_method := true;
                    else
                        top := top + 1;
                        st_op[top] := 13;
                        st_bop[top] := mname;
                        st_val[top] := cur -> 'a';
                        cur := cur -> 'o';
                        continue;
                    end if;
                end if;
            when 'now' then
                if now_json is null then
                    now_json := to_jsonb((p_ctx ->> 'now')::numeric);
                end if;
                res := now_json;
                unwinding := true;
                continue;
            when 'auth_uid' then
                if not uid_loaded then
                    uid_json := coalesce(to_jsonb(auth.uid()::text), 'null'::jsonb);
                    uid_loaded := true;
                end if;
                res := uid_json;
                unwinding := true;
                continue;
            when 'auth_claim', 'f03_registry_key' then
                res := private.zoe_eval(cur, p_ctx, p_scope);
                if res is null then
                    return null;
                end if;
                unwinding := true;
                continue;
            when 'auth' then
                res := '{}'::jsonb;
                unwinding := true;
                continue;
            when 'root' then
                res := '{"$s":0,"p":[]}'::jsonb;
                unwinding := true;
                continue;
            when 'data' then
                res := jsonb_build_object('$s', 0, 'p', loc_json);
                unwinding := true;
                continue;
            when 'newData' then
                res := jsonb_build_object('$s', 1, 'p', loc_json);
                unwinding := true;
                continue;
            when 'arr' then
                hl := cur -> 'items';
                arr_len_tmp := jsonb_array_length(hl);
                if arr_len_tmp = 0 then
                    res := '[]'::jsonb;
                    unwinding := true;
                    continue;
                end if;
                if arr_active then
                    arr_depth := arr_depth + 1;
                    case arr_depth
                    when 1 then arr_s1 := cur_arr;
                    when 2 then arr_s2 := cur_arr;
                    when 3 then arr_s3 := cur_arr;
                    when 4 then arr_s4 := cur_arr;
                    when 5 then arr_s5 := cur_arr;
                    when 6 then arr_s6 := cur_arr;
                    when 7 then arr_s7 := cur_arr;
                    when 8 then arr_s8 := cur_arr;
                    else st_arr[arr_depth - 8] := cur_arr;
                    end case;
                    st_arr_idx[arr_depth] := cur_arr_idx;
                    st_arr_len[arr_depth] := cur_arr_len;
                    st_arr_and[arr_depth] := cur_arr_and;
                end if;
                arr_active := true;
                cur_arr := hl;
                cur_arr_idx := 0;
                cur_arr_len := arr_len_tmp;
                cur_arr_and := false;
                top := top + 1;
                st_op[top] := 15;
                st_val[top] := '[]'::jsonb;
                cur := cur_arr -> 0;
                continue;
            else
                return null;
            end case;
        else
            if top = 0 then
                return res;
            end if;
            fop := st_op[top];
            if fop = 1 then
                if jsonb_typeof(res) <> 'boolean' then
                    return null;
                end if;
                do_pop_arr := false;
                if (cur_arr_and and res = 'false'::jsonb) or (not cur_arr_and and res = 'true'::jsonb) then
                    do_pop_arr := true;
                else
                    cur_arr_idx := cur_arr_idx + 1;
                    if cur_arr_idx < cur_arr_len then
                        cur := cur_arr -> cur_arr_idx;
                        unwinding := false;
                        continue;
                    end if;
                    do_pop_arr := true;
                end if;
                if do_pop_arr then
                    top := top - 1;
                    if arr_depth > 0 then
                        case arr_depth
                        when 1 then cur_arr := arr_s1;
                        when 2 then cur_arr := arr_s2;
                        when 3 then cur_arr := arr_s3;
                        when 4 then cur_arr := arr_s4;
                        when 5 then cur_arr := arr_s5;
                        when 6 then cur_arr := arr_s6;
                        when 7 then cur_arr := arr_s7;
                        when 8 then cur_arr := arr_s8;
                        else cur_arr := st_arr[arr_depth - 8];
                        end case;
                        cur_arr_idx := st_arr_idx[arr_depth];
                        cur_arr_len := st_arr_len[arr_depth];
                        cur_arr_and := st_arr_and[arr_depth];
                        arr_depth := arr_depth - 1;
                    else
                        arr_active := false;
                        cur_arr := null;
                    end if;
                    continue;
                end if;
            elsif fop = 10 then
                left_value := res;
                right_value := st_val[top];
                op := st_bop[top];
                top := top - 1;
                do_binary := true;
            elsif fop = 11 then
                left_value := st_val[top];
                right_value := res;
                op := st_bop[top];
                top := top - 1;
                do_binary := true;
            elsif fop = 12 then
                cur := st_val[top];
                st_op[top] := 11;
                st_val[top] := res;
                unwinding := false;
                continue;
            elsif fop = 6 then
                if jsonb_typeof(res) <> 'boolean' then
                    return null;
                end if;
                res := to_jsonb(not (res = 'true'::jsonb));
                top := top - 1;
                continue;
            elsif fop = 7 then
                if jsonb_typeof(res) <> 'number' then
                    return null;
                end if;
                res := to_jsonb(-((res #>> '{}')::numeric));
                top := top - 1;
                continue;
            elsif fop = 8 then
                if jsonb_typeof(res) <> 'string' then
                    return null;
                end if;
                res := to_jsonb(private.zoe_utf16_length(res #>> '{}'));
                top := top - 1;
                continue;
            elsif fop = 3 or fop = 4 then
                if jsonb_typeof(res) <> 'boolean' then
                    return null;
                end if;
                if (fop = 3 and res = 'false'::jsonb) or (fop = 4 and res = 'true'::jsonb) then
                    top := top - 1;
                    continue;
                end if;
                cur := st_val[top];
                st_op[top] := 5;
                unwinding := false;
                continue;
            elsif fop = 5 then
                if jsonb_typeof(res) <> 'boolean' then
                    return null;
                end if;
                top := top - 1;
                continue;
            elsif fop = 13 then
                if jsonb_typeof(res) <> 'object' or not (res ? '$s') or jsonb_typeof(res -> 'p') <> 'array' then
                    return null;
                end if;
                side_i := case when (res ->> '$s') = '1' then 1 else 0 end;
                snap_path := '{}'::text[];
                hl := res -> 'p';
                for k in 0 .. jsonb_array_length(hl) - 1 loop
                    snap_path := array_append(snap_path, hl ->> k);
                end loop;
                mname := st_bop[top];
                m_args := st_val[top];
                top := top - 1;
                have_arg := false;
                needs_arg := mname in ('child', 'hasChild') or (mname = 'hasChildren' and m_args is not null and jsonb_array_length(m_args) > 0);
                do_method := true;
            elsif fop = 14 then
                arg := res;
                target := st_val[top];
                mname := st_bop[top];
                top := top - 1;
                side_i := case when (target ->> '$s') = '1' then 1 else 0 end;
                snap_path := '{}'::text[];
                hl := target -> 'p';
                for k in 0 .. jsonb_array_length(hl) - 1 loop
                    snap_path := array_append(snap_path, hl ->> k);
                end loop;
                have_arg := true;
                needs_arg := true;
                do_method := true;
            elsif fop = 15 then
                acc := st_val[top] || jsonb_build_array(res);
                cur_arr_idx := cur_arr_idx + 1;
                if cur_arr_idx < cur_arr_len then
                    st_val[top] := acc;
                    cur := cur_arr -> cur_arr_idx;
                    unwinding := false;
                    continue;
                end if;
                res := acc;
                top := top - 1;
                if arr_depth > 0 then
                    case arr_depth
                    when 1 then cur_arr := arr_s1;
                    when 2 then cur_arr := arr_s2;
                    when 3 then cur_arr := arr_s3;
                    when 4 then cur_arr := arr_s4;
                    when 5 then cur_arr := arr_s5;
                    when 6 then cur_arr := arr_s6;
                    when 7 then cur_arr := arr_s7;
                    when 8 then cur_arr := arr_s8;
                    else cur_arr := st_arr[arr_depth - 8];
                    end case;
                    cur_arr_idx := st_arr_idx[arr_depth];
                    cur_arr_len := st_arr_len[arr_depth];
                    cur_arr_and := st_arr_and[arr_depth];
                    arr_depth := arr_depth - 1;
                else
                    arr_active := false;
                    cur_arr := null;
                end if;
                continue;
            else
                return null;
            end if;
        end if;
        if do_binary then
            if (jsonb_typeof(left_value) = 'object' and left_value ? '$s')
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
                res := to_jsonb(case when op in ('===', '==') then same else not same end);
            elsif op in ('<', '<=', '>', '>=') then
                if left_type = 'number' and right_type = 'number' then
                    left_num := (left_value #>> '{}')::numeric;
                    right_num := (right_value #>> '{}')::numeric;
                    res := to_jsonb(case op when '<' then left_num < right_num when '<=' then left_num <= right_num
                        when '>' then left_num > right_num else left_num >= right_num end);
                elsif left_type = 'string' and right_type = 'string' then
                    res := to_jsonb(case op
                        when '<' then (left_value #>> '{}') collate "C" < (right_value #>> '{}') collate "C"
                        when '<=' then (left_value #>> '{}') collate "C" <= (right_value #>> '{}') collate "C"
                        when '>' then (left_value #>> '{}') collate "C" > (right_value #>> '{}') collate "C"
                        else (left_value #>> '{}') collate "C" >= (right_value #>> '{}') collate "C" end);
                else
                    res := 'false'::jsonb;
                end if;
            elsif op = '+' and left_type = 'string' and right_type = 'string' then
                res := to_jsonb((left_value #>> '{}') || (right_value #>> '{}'));
            elsif left_type = 'number' and right_type = 'number' then
                left_num := (left_value #>> '{}')::numeric;
                right_num := (right_value #>> '{}')::numeric;
                if op = '+' then
                    res := to_jsonb(left_num::float8 + right_num::float8);
                elsif op = '-' then
                    res := to_jsonb(left_num - right_num);
                elsif op = '*' then
                    res := to_jsonb(left_num * right_num);
                elsif op in ('/', '%') then
                    if right_num = 0 then
                        return null;
                    end if;
                    res := to_jsonb(case when op = '/' then left_num / right_num else left_num % right_num end);
                else
                    return null;
                end if;
            else
                return null;
            end if;
            unwinding := true;
            continue;
        end if;
        if do_method then
            if needs_arg and not have_arg then
                arg_expr := m_args -> 0;
                if arg_expr is null then
                    return null;
                end if;
                sub_kind := arg_expr ->> 't';
                if sub_kind = 'l' then
                    arg := arg_expr -> 'v';
                    if arg is null then return null; end if;
                    have_arg := true;
                elsif sub_kind = 'v' then
                    arg := vars_map -> (arg_expr ->> 'n');
                    if arg is null then return null; end if;
                    have_arg := true;
                elsif sub_kind = 'arr' and mname = 'hasChildren' then
                    hl := arg_expr -> 'items';
                    arg := '[]'::jsonb;
                    have_arg := true;
                    for k in 0 .. jsonb_array_length(hl) - 1 loop
                        item := hl -> k;
                        if item ->> 't' <> 'l' or not (item ? 'v') then
                            have_arg := false;
                            exit;
                        end if;
                        arg := arg || jsonb_build_array(item -> 'v');
                    end loop;
                end if;
                if not have_arg then
                    top := top + 1;
                    st_op[top] := 14;
                    st_bop[top] := mname;
                    st_val[top] := jsonb_build_object('$s', side_i, 'p', to_jsonb(snap_path));
                    cur := arg_expr;
                    unwinding := false;
                    continue;
                end if;
            end if;
            if mname = 'child' then
                if arg is null or jsonb_typeof(arg) <> 'string' then
                    return null;
                end if;
                raw_seg := arg #>> '{}';
                if strpos(raw_seg, '/') = 0 then
                    if raw_seg = '' or octet_length(raw_seg) > 768 or raw_seg ~ '[\]\[.#$/\x01-\x1f\x7f]' then
                        return null;
                    end if;
                    snap_path := array_append(snap_path, raw_seg);
                else
                    prev_len := cardinality(snap_path);
                    foreach seg in array string_to_array(raw_seg, '/') loop
                        if seg <> '' then
                            if octet_length(seg) > 768 or seg ~ '[\]\[.#$/\x01-\x1f\x7f]' then
                                return null;
                            end if;
                            snap_path := array_append(snap_path, seg);
                        end if;
                    end loop;
                    if cardinality(snap_path) = prev_len then
                        return null;
                    end if;
                end if;
                res := jsonb_build_object('$s', side_i, 'p', to_jsonb(snap_path));
                unwinding := true;
                continue;
            elsif mname = 'parent' then
                sp_len := cardinality(snap_path);
                if sp_len = 0 then
                    return null;
                end if;
                if sp_len = 1 then
                    snap_path := '{}'::text[];
                else
                    snap_path := snap_path[1:sp_len - 1];
                end if;
                res := jsonb_build_object('$s', side_i, 'p', to_jsonb(snap_path));
                unwinding := true;
                continue;
            end if;
            if mname = 'hasChildren' and needs_arg then
                if arg is null or jsonb_typeof(arg) <> 'array' then
                    return null;
                end if;
                for k in 0 .. jsonb_array_length(arg) - 1 loop
                    if jsonb_typeof(arg -> k) <> 'string' then
                        return null;
                    end if;
                end loop;
            elsif mname = 'hasChild' then
                if arg is null or jsonb_typeof(arg) <> 'string' then
                    return null;
                end if;
            end if;
            sp_len := cardinality(snap_path);
            if side_i = 1 and has_nv and loc_is_arr and snap_path = loc_arr then
                val := nv_val;
            elsif mname in ('isString', 'isNumber', 'isBoolean') and sp_len <= 1 then
                res := 'false'::jsonb;
                unwinding := true;
                continue;
            else
                if mname = 'hasChild' and sp_len = 1 then
                    raw_seg := arg #>> '{}';
                    if raw_seg = '' or octet_length(raw_seg) > 768 or raw_seg ~ '[\]\[.#$/\x01-\x1f\x7f]' then
                        res := 'false'::jsonb;
                        unwinding := true;
                        continue;
                    end if;
                    snap_path := array[snap_path[1], raw_seg];
                    sp_len := 2;
                    mname := 'exists';
                end if;
                if sp_len <= 1 then
                    target := jsonb_build_object('$s', side_i, 'p', to_jsonb(snap_path));
                    if mname = 'val' then
                        res := private.zoe_snap_val(target, p_ctx);
                    elsif mname = 'exists' then
                        res := to_jsonb(private.zoe_snap_exists(target, p_ctx));
                    elsif mname = 'hasChild' then
                        res := to_jsonb(private.zoe_key_ok(arg #>> '{}')
                            and private.zoe_snap_exists(jsonb_build_object('$s', side_i, 'p', jsonb_build_array(arg #>> '{}')), p_ctx));
                    elsif mname = 'hasChildren' then
                        if not needs_arg then
                            res := to_jsonb(private.zoe_snap_exists(target, p_ctx));
                        elsif not private.zoe_snap_exists(target, p_ctx) then
                            res := 'false'::jsonb;
                        else
                            ok := true;
                            for k in 0 .. jsonb_array_length(arg) - 1 loop
                                if not private.zoe_key_ok(arg ->> k)
                                        or not private.zoe_snap_exists(jsonb_build_object('$s', side_i, 'p', (target -> 'p') || (arg -> k)), p_ctx) then
                                    ok := false;
                                    exit;
                                end if;
                            end loop;
                            res := to_jsonb(ok);
                        end if;
                    else
                        return null;
                    end if;
                    unwinding := true;
                    continue;
                end if;
                if snap_path[1] = 'zoew_restore_attestations' then
                    doc := coalesce(p_ctx -> 'restoreAuthorities', '{}'::jsonb);
                    val := coalesce(doc #> snap_path[2:sp_len], 'null'::jsonb);
                else
                    if loc_touched and snap_path[1] = loc_root and snap_path[2] = loc_key then
                        doc := case when side_i = 1 then loc_post else loc_pre end;
                    else
                        doc_key := snap_path[1] || '/' || snap_path[2];
                        if touched_map ? doc_key then
                            doc := coalesce(case when side_i = 1 then post_map -> doc_key else pre_map -> doc_key end, 'null'::jsonb);
                        elsif ext_cache ? doc_key then
                            doc := ext_cache -> doc_key;
                        else
                            select coalesce(z.value, 'null'::jsonb) into doc
                            from public.zoe_docs z
                            where z.tenant_id = tenant and z.root = snap_path[1] and z.key = snap_path[2];
                            if not found then
                                doc := 'null'::jsonb;
                            end if;
                            ext_cache := ext_cache || jsonb_build_object(doc_key, doc);
                        end if;
                    end if;
                    if sp_len = 2 then
                        val := doc;
                    elsif sp_len = 3 and jsonb_typeof(doc) = 'object' then
                        val := coalesce(doc -> snap_path[3], 'null'::jsonb);
                    else
                        val := coalesce(doc #> snap_path[3:sp_len], 'null'::jsonb);
                    end if;
                end if;
            end if;
            case mname
            when 'val' then
                res := val;
            when 'exists' then
                res := to_jsonb(val <> 'null'::jsonb);
            when 'isString' then
                res := to_jsonb(jsonb_typeof(val) = 'string');
            when 'isNumber' then
                res := to_jsonb(jsonb_typeof(val) = 'number');
            when 'isBoolean' then
                res := to_jsonb(jsonb_typeof(val) = 'boolean');
            when 'hasChild' then
                res := to_jsonb(jsonb_typeof(val) = 'object' and val ? (arg #>> '{}'));
            when 'hasChildren' then
                if not needs_arg then
                    res := to_jsonb(jsonb_typeof(val) = 'object');
                elsif jsonb_typeof(val) <> 'object' then
                    res := 'false'::jsonb;
                else
                    ok := true;
                    for k in 0 .. jsonb_array_length(arg) - 1 loop
                        if not (val ? (arg ->> k)) then
                            ok := false;
                            exit;
                        end if;
                    end loop;
                    res := to_jsonb(ok);
                end if;
            else
                return null;
            end case;
            unwinding := true;
        end if;
    end loop;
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
                if i = 1 and use_fast then
                    flat_node := private.zoe_rules_flat_root_v1(seg);
                    if flat_node is not null and node = private.zoe_rules_orig_root_v1(seg) then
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

do $flat_parity$
declare
    rules_c jsonb := private.zoe_rules() -> 'c';
    orig_root jsonb;
    flat_root jsonb;
    orig_expr jsonb;
    flat_expr jsonb;
    ctx jsonb := jsonb_build_object(
        't', '00000000-0000-0000-0000-000000000000'::uuid,
        'now', 1790000000000,
        'pre', jsonb_build_object(
            'zoew_scan_operations/scan_1', '{"phase":"prepared","mode":"new","targetId":"h1","barcode":"ZTO1","scanDate":"2026-11-22","monthKey":"2026-11","cod":5,"dod":0,"price":5,"createdAt":1790000000000}'::jsonb,
            'zoew_scan_history_cod_dod/h1', '{"id":"h1","cod":2,"name":"អីវ៉ាន់😀","barcodes":{"0":{"code":"C1"}}}'::jsonb,
            'zoew_scan_pending/scan_1', '"u1"'::jsonb,
            'zoew_daily_revenue_cod_dod/2026-11-22', '{"codDollar":10,"dodDollar":0,"totalCount":2}'::jsonb,
            'zoew_monthly_revenue_cod_dod/2026-11', '{"codDollar":10,"dodDollar":0,"totalCount":2}'::jsonb,
            'zoew_recently_deleted_cod_dod/h1', 'null'::jsonb,
            'zoew_daily_pickup_cod_dod/2026-11-22', '{"packagesPickedUp":1,"pickedUpPhones":{"012":1},"pickedUpBarcodes":{"C1":"012"}}'::jsonb
        ),
        'post', jsonb_build_object(
            'zoew_scan_operations/scan_1', '{"phase":"committed","mode":"new","targetId":"h1","barcode":"ZTO1","scanDate":"2026-11-22","monthKey":"2026-11","cod":5,"dod":0,"price":5,"createdAt":1790000000000,"committedAt":1790000000000}'::jsonb,
            'zoew_scan_history_cod_dod/h1', '{"id":"h1","cod":5,"name":"អីវ៉ាន់😀","barcodes":{"0":{"code":"C1"}}}'::jsonb,
            'zoew_scan_pending/scan_1', 'null'::jsonb,
            'zoew_daily_revenue_cod_dod/2026-11-22', '{"codDollar":15,"dodDollar":0,"totalCount":3}'::jsonb,
            'zoew_monthly_revenue_cod_dod/2026-11', '{"codDollar":15,"dodDollar":0,"totalCount":3}'::jsonb,
            'zoew_recently_deleted_cod_dod/h1', '{"id":"h1","trashReason":"delete","barcodes":{"0":{"code":"C1"}}}'::jsonb,
            'zoew_daily_pickup_cod_dod/2026-11-22', '{"packagesPickedUp":2,"pickedUpPhones":{"012":2},"pickedUpBarcodes":{"C1":"012","C2":"012"}}'::jsonb
        ),
        'touched', jsonb_build_object(
            'zoew_scan_operations/scan_1', true,
            'zoew_scan_history_cod_dod/h1', true,
            'zoew_scan_pending/scan_1', true,
            'zoew_daily_revenue_cod_dod/2026-11-22', true,
            'zoew_monthly_revenue_cod_dod/2026-11', true,
            'zoew_recently_deleted_cod_dod/h1', true,
            'zoew_daily_pickup_cod_dod/2026-11-22', true
        ),
        'restoreAuthorities', '{"s1":{"status":"allow"}}'::jsonb
    );
    scope jsonb;
    res_fast jsonb;
    res_orig jsonb;
    extra_expr jsonb;
    extra_exprs jsonb[] := array[
        '{"t":"&&","l":{"t":"l","v":false},"r":{"t":"b","o":"/","l":{"t":"l","v":1},"r":{"t":"l","v":0}}}'::jsonb,
        '{"t":"||","l":{"t":"l","v":true},"r":{"t":"b","o":"/","l":{"t":"l","v":1},"r":{"t":"l","v":0}}}'::jsonb,
        '{"t":"&&","l":{"t":"l","v":true},"r":{"t":"l","v":123}}'::jsonb,
        '{"t":"u","o":"-","e":{"t":"l","v":42}}'::jsonb,
        '{"t":"m","n":"hasChildren","o":{"t":"newData"},"a":[{"t":"arr","items":[{"t":"b","o":"+","l":{"t":"l","v":"co"},"r":{"t":"l","v":"d"}},{"t":"l","v":"barcodes"}]}]}'::jsonb,
        '{"t":"m","n":"hasChild","o":{"t":"m","n":"child","o":{"t":"root"},"a":[{"t":"l","v":"zoew_restore_attestations"}],"f":{"b":"r","l":["zoew_restore_attestations"]}},"a":[{"t":"v","n":"$k"}]}'::jsonb,
        '{"t":"b","o":"<","l":{"t":"l","v":"a"},"r":{"t":"l","v":"b"}}'::jsonb,
        '{"t":"b","o":"===","l":{"t":"p","n":"length","o":{"t":"m","n":"val","o":{"t":"m","n":"child","o":{"t":"newData"},"a":[{"t":"l","v":"name"}],"f":{"b":"n","l":["name"]}},"a":[]}},"r":{"t":"l","v":9}}'::jsonb,
        '{"t":"b","o":"===","l":{"t":"m","n":"val","o":{"t":"m","n":"child","o":{"t":"m","n":"child","o":{"t":"m","n":"child","o":{"t":"root"},"a":[{"t":"l","v":"zoew_scan_history_cod_dod"}],"f":{"b":"r","l":["zoew_scan_history_cod_dod"]}},"a":[{"t":"m","n":"val","o":{"t":"m","n":"child","o":{"t":"newData"},"a":[{"t":"l","v":"id"}],"f":{"b":"n","l":["id"]}},"a":[]}]},"a":[{"t":"l","v":"cod"}]},"a":[]},"r":{"t":"l","v":2}}'::jsonb
    ];
begin
    orig_root := rules_c -> 'zoew_scan_operations';
    flat_root := private.zoe_rules_flat_root_v1('zoew_scan_operations');
    if flat_root is null or private.zoe_rules_orig_root_v1('zoew_scan_operations') is distinct from orig_root then
        raise exception 'flat-rules-scan-ops-missing';
    end if;
    orig_expr := orig_root -> 'x' -> 'r' -> 'w';
    flat_expr := flat_root -> 'x' -> 'r' -> 'w';
    scope := '{"vars":{"$scanId":"scan_1"},"loc":["zoew_scan_operations","scan_1"]}'::jsonb;
    res_fast := private.zoe_eval_fast(flat_expr, ctx, scope);
    res_orig := private.zoe_eval_fast(orig_expr, ctx, scope);
    if res_fast is distinct from res_orig then
        raise exception 'flat-parity-scan-ops-mismatch: fast=% orig=%', res_fast, res_orig;
    end if;

    orig_root := rules_c -> 'zoew_scan_history_cod_dod';
    flat_root := private.zoe_rules_flat_root_v1('zoew_scan_history_cod_dod');
    if flat_root is null or private.zoe_rules_orig_root_v1('zoew_scan_history_cod_dod') is distinct from orig_root then
        raise exception 'flat-rules-scan-history-missing';
    end if;
    orig_expr := orig_root -> 'x' -> 'r' -> 'w';
    flat_expr := flat_root -> 'x' -> 'r' -> 'w';
    scope := '{"vars":{"$itemId":"h1"},"loc":["zoew_scan_history_cod_dod","h1"]}'::jsonb;
    res_fast := private.zoe_eval_fast(flat_expr, ctx, scope);
    res_orig := private.zoe_eval_fast(orig_expr, ctx, scope);
    if res_fast is distinct from res_orig then
        raise exception 'flat-parity-scan-history-mismatch: fast=% orig=%', res_fast, res_orig;
    end if;

    orig_root := rules_c -> 'zoew_recently_deleted_cod_dod';
    flat_root := private.zoe_rules_flat_root_v1('zoew_recently_deleted_cod_dod');
    if flat_root is null or private.zoe_rules_orig_root_v1('zoew_recently_deleted_cod_dod') is distinct from orig_root then
        raise exception 'flat-rules-recent-del-missing';
    end if;
    orig_expr := orig_root -> 'x' -> 'r' -> 'w';
    flat_expr := flat_root -> 'x' -> 'r' -> 'w';
    scope := '{"vars":{"$itemId":"h1"},"loc":["zoew_recently_deleted_cod_dod","h1"]}'::jsonb;
    res_fast := private.zoe_eval_fast(flat_expr, ctx, scope);
    res_orig := private.zoe_eval_fast(orig_expr, ctx, scope);
    if res_fast is distinct from res_orig then
        raise exception 'flat-parity-recent-del-mismatch: fast=% orig=%', res_fast, res_orig;
    end if;

    orig_root := rules_c -> 'zoew_daily_pickup_cod_dod';
    flat_root := private.zoe_rules_flat_root_v1('zoew_daily_pickup_cod_dod');
    if flat_root is null
            or (flat_root #> '{x,r,c,pickedUpPhones,x,r,v}') is distinct from (orig_root #> '{x,r,c,pickedUpPhones,x,r,v}')
            or (flat_root #> '{x,r,c,pickedUpBarcodes,x,r,v}') is distinct from (orig_root #> '{x,r,c,pickedUpBarcodes,x,r,v}') then
        raise exception 'flat-rules-pickup-fastpath-drift';
    end if;
    scope := '{"vars":{"$date":"2026-11-22"},"loc":["zoew_daily_pickup_cod_dod","2026-11-22"]}'::jsonb;
    res_fast := private.zoe_eval_fast(flat_root #> '{x,r,v}', ctx, scope);
    res_orig := private.zoe_eval_fast(orig_root #> '{x,r,v}', ctx, scope);
    if res_fast is distinct from res_orig then
        raise exception 'flat-parity-pickup-mismatch: fast=% orig=%', res_fast, res_orig;
    end if;

    scope := '{"vars":{"$id":"h1","$k":"s1"},"loc":["zoew_scan_history_cod_dod","h1"],"nv":{"id":"h1","cod":5,"name":"អីវ៉ាន់😀","barcodes":{"0":{"code":"C1"}}}}'::jsonb;
    foreach extra_expr in array extra_exprs loop
        res_fast := private.zoe_eval_fast(private.zoe_flatten_expr_v1(extra_expr, true), ctx, scope);
        res_orig := private.zoe_eval(extra_expr, ctx, scope);
        if res_fast is distinct from res_orig then
            raise exception 'flat-parity-extra-mismatch: % fast=% orig=%', extra_expr::text, res_fast, res_orig;
        end if;
    end loop;
end
$flat_parity$;

revoke all on function private.zoe_flatten_expr_v1(jsonb, boolean),
    private.zoe_flatten_rules_v1(jsonb),
    private.zoe_rules_orig_root_v1(text),
    private.zoe_rules_flat_root_v1(text),
    private.zoe_eval_fast(jsonb, jsonb, jsonb),
    private.zoe_check_location(jsonb, text[], jsonb)
    from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
