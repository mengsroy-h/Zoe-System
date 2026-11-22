drop table if exists pg_temp.zoe_perf_parity_before;

create temp table zoe_perf_parity_before as
with sample(root, value) as (
    values
        ('zoew_scan_history_cod_dod'::text,
         '{"id":"row-1","barcode":"ZTO0001","cod":3,"dod":1,"price":4,"count":1,"isClosed":false,"createdAt":1790000000000,"barcodes":[{"code":"ZTO0001","cod":3,"dod":1,"createdAt":1790000000000,"isClosed":false}]}'::jsonb),
        ('zoew_daily_pickup_cod_dod'::text,
         '{"pickupRevision":2,"pickupResetEpoch":1,"packagesPickedUp":3,"pickedUpPhones":{"012000001":1,"012000002":2},"pickedUpBarcodes":{"BCD1":"012000001","BCD2":"row-2"}}'::jsonb),
        ('zoew_daily_collected_cod_dod'::text,
         '{"BCD1":{"c":5,"d":0},"BCD2":{"c":3.5,"d":1.25},"BCD3":{"c":null,"d":2},"BCD4":{"c":1,"extra":9},"BCD5":"not-obj"}'::jsonb),
        ('zoew_recently_deleted_cod_dod'::text,
         '{"ztoTerminalDecision":"signed","trashReason":"pickup","barcodes":[{"code":"T1","cod":1,"ztoSignedAt":1790000000001,"ztoReturnedAt":1790000000002,"createdAt":1790000000000}]}'::jsonb),
        ('zoew_scan_history_cod_dod'::text, 'null'::jsonb),
        ('zoew_scan_history_cod_dod'::text, '"scalar"'::jsonb)
)
select root, value,
    private.zoe_audit_summary_v1(root, value) as summary,
    private.zoe_audit_members_v1(case when root = 'zoew_daily_collected_cod_dod' then value when root = 'zoew_daily_pickup_cod_dod' then value -> 'pickedUpBarcodes' else value -> 'barcodes' end, root in ('zoew_daily_collected_cod_dod', 'zoew_daily_pickup_cod_dod'), 0) as members,
    private.zoe_canon(value) as canon
from sample;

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
    has_nv boolean := p_scope ? 'nv';
    nv_val jsonb := case when has_nv then p_scope -> 'nv' else null end;
    now_json jsonb := null;
    uid_loaded boolean := false;
    uid_json jsonb := null;
    ext_cache jsonb := '{}'::jsonb;
    st_expr jsonb[] := array[p_expr];
    st_phase smallint[] := array[0::smallint];
    st_acc jsonb[] := array[null::jsonb];
    st_idx integer[] := array[0];
    top integer := 1;
    cur jsonb;
    phase smallint;
    kind text;
    sub_kind text;
    op text;
    mname text;
    res jsonb := null;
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
    k integer;
    idx integer;
    acc jsonb;
    have_target boolean;
    have_arg boolean;
    needs_arg boolean;
    ok boolean;
begin
    if p_expr is null then
        return null;
    end if;
    loop
        cur := st_expr[top];
        phase := st_phase[top];
        kind := cur ->> 't';
        case kind
        when 'l' then
            res := cur -> 'v';
            if res is null then
                return null;
            end if;
            top := top - 1;
            if top = 0 then return res; end if;
        when 'v' then
            res := vars_map -> (cur ->> 'n');
            if res is null then
                return null;
            end if;
            top := top - 1;
            if top = 0 then return res; end if;
        when 'now' then
            if now_json is null then
                now_json := to_jsonb((p_ctx ->> 'now')::numeric);
            end if;
            res := now_json;
            top := top - 1;
            if top = 0 then return res; end if;
        when 'auth_uid' then
            if not uid_loaded then
                uid_json := coalesce(to_jsonb(auth.uid()::text), 'null'::jsonb);
                uid_loaded := true;
            end if;
            res := uid_json;
            top := top - 1;
            if top = 0 then return res; end if;
        when 'auth_claim', 'f03_registry_key' then
            res := private.zoe_eval(cur, p_ctx, p_scope);
            if res is null then
                return null;
            end if;
            top := top - 1;
            if top = 0 then return res; end if;
        when 'auth' then
            res := '{}'::jsonb;
            top := top - 1;
            if top = 0 then return res; end if;
        when 'root' then
            res := '{"$s":0,"p":[]}'::jsonb;
            top := top - 1;
            if top = 0 then return res; end if;
        when 'data' then
            res := jsonb_build_object('$s', 0, 'p', loc_json);
            top := top - 1;
            if top = 0 then return res; end if;
        when 'newData' then
            res := jsonb_build_object('$s', 1, 'p', loc_json);
            top := top - 1;
            if top = 0 then return res; end if;
        when '&&', '||' then
            if phase = 0 then
                st_phase[top] := 1;
                top := top + 1;
                st_expr[top] := cur -> 'l';
                st_phase[top] := 0;
            elsif phase = 1 then
                if jsonb_typeof(res) <> 'boolean' then
                    return null;
                end if;
                if (kind = '&&' and res = 'false'::jsonb) or (kind = '||' and res = 'true'::jsonb) then
                    top := top - 1;
                    if top = 0 then return res; end if;
                elsif (cur -> 'r' ->> 't') in ('&&', '||') then
                    st_expr[top] := cur -> 'r';
                    st_phase[top] := 0;
                else
                    st_phase[top] := 2;
                    top := top + 1;
                    st_expr[top] := cur -> 'r';
                    st_phase[top] := 0;
                end if;
            else
                if jsonb_typeof(res) <> 'boolean' then
                    return null;
                end if;
                top := top - 1;
                if top = 0 then return res; end if;
            end if;
        when 'u' then
            if phase = 0 then
                st_phase[top] := 1;
                top := top + 1;
                st_expr[top] := cur -> 'e';
                st_phase[top] := 0;
            else
                op := cur ->> 'o';
                if jsonb_typeof(res) = 'object' and res ? '$s' then
                    return null;
                end if;
                if op = '!' then
                    if jsonb_typeof(res) <> 'boolean' then
                        return null;
                    end if;
                    res := to_jsonb(not (res = 'true'::jsonb));
                elsif op = '-' and jsonb_typeof(res) = 'number' then
                    res := to_jsonb(-((res #>> '{}')::numeric));
                else
                    return null;
                end if;
                top := top - 1;
                if top = 0 then return res; end if;
            end if;
        when 'p' then
            if phase = 0 then
                st_phase[top] := 1;
                top := top + 1;
                st_expr[top] := cur -> 'o';
                st_phase[top] := 0;
            else
                if jsonb_typeof(res) <> 'string' or cur ->> 'n' <> 'length' then
                    return null;
                end if;
                res := to_jsonb(private.zoe_utf16_length(res #>> '{}'));
                top := top - 1;
                if top = 0 then return res; end if;
            end if;
        when 'arr' then
            if phase = 0 then
                hl := cur -> 'items';
                if jsonb_array_length(hl) = 0 then
                    res := '[]'::jsonb;
                    top := top - 1;
                    if top = 0 then return res; end if;
                else
                    st_acc[top] := '[]'::jsonb;
                    st_idx[top] := 0;
                    st_phase[top] := 1;
                    top := top + 1;
                    st_expr[top] := hl -> 0;
                    st_phase[top] := 0;
                end if;
            else
                hl := cur -> 'items';
                acc := st_acc[top] || jsonb_build_array(res);
                idx := st_idx[top] + 1;
                if idx >= jsonb_array_length(hl) then
                    res := acc;
                    top := top - 1;
                    if top = 0 then return res; end if;
                else
                    st_acc[top] := acc;
                    st_idx[top] := idx;
                    top := top + 1;
                    st_expr[top] := hl -> idx;
                    st_phase[top] := 0;
                end if;
            end if;
        when 'b' then
            op := cur ->> 'o';
            if phase = 0 then
                sub_kind := cur -> 'l' ->> 't';
                if sub_kind = 'l' then
                    left_value := cur -> 'l' -> 'v';
                    if left_value is null then return null; end if;
                elsif sub_kind = 'v' then
                    left_value := vars_map -> (cur -> 'l' ->> 'n');
                    if left_value is null then return null; end if;
                else
                    st_phase[top] := 1;
                    top := top + 1;
                    st_expr[top] := cur -> 'l';
                    st_phase[top] := 0;
                    continue;
                end if;
                sub_kind := cur -> 'r' ->> 't';
                if sub_kind = 'l' then
                    right_value := cur -> 'r' -> 'v';
                    if right_value is null then return null; end if;
                elsif sub_kind = 'v' then
                    right_value := vars_map -> (cur -> 'r' ->> 'n');
                    if right_value is null then return null; end if;
                else
                    st_acc[top] := left_value;
                    st_phase[top] := 2;
                    top := top + 1;
                    st_expr[top] := cur -> 'r';
                    st_phase[top] := 0;
                    continue;
                end if;
            elsif phase = 1 then
                left_value := res;
                sub_kind := cur -> 'r' ->> 't';
                if sub_kind = 'l' then
                    right_value := cur -> 'r' -> 'v';
                    if right_value is null then return null; end if;
                elsif sub_kind = 'v' then
                    right_value := vars_map -> (cur -> 'r' ->> 'n');
                    if right_value is null then return null; end if;
                else
                    st_acc[top] := left_value;
                    st_phase[top] := 2;
                    top := top + 1;
                    st_expr[top] := cur -> 'r';
                    st_phase[top] := 0;
                    continue;
                end if;
            else
                left_value := st_acc[top];
                right_value := res;
            end if;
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
            top := top - 1;
            if top = 0 then return res; end if;
        when 'm' then
            mname := cur ->> 'n';
            have_target := false;
            have_arg := false;
            if phase = 0 then
                hint := case when cur ? 'f' then cur -> 'f' when cur -> 'o' ? 'f' then cur -> 'o' -> 'f' else null end;
                if hint is not null and loc_is_arr then
                    side_i := case when hint ->> 'b' = 'n' then 1 else 0 end;
                    snap_path := case when hint ->> 'b' = 'r' then '{}'::text[] else loc_arr end;
                    u_cnt := coalesce((hint ->> 'u')::integer, 0);
                    if u_cnt > cardinality(snap_path) then
                        return null;
                    end if;
                    if u_cnt = cardinality(snap_path) then
                        snap_path := '{}'::text[];
                    elsif u_cnt > 0 then
                        snap_path := snap_path[1:cardinality(snap_path) - u_cnt];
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
                        top := top - 1;
                        if top = 0 then return res; end if;
                        continue;
                    end if;
                    have_target := true;
                else
                    sub_kind := cur -> 'o' ->> 't';
                    if sub_kind = 'newData' and loc_is_arr then
                        side_i := 1;
                        snap_path := loc_arr;
                        have_target := true;
                    elsif sub_kind = 'data' and loc_is_arr then
                        side_i := 0;
                        snap_path := loc_arr;
                        have_target := true;
                    elsif sub_kind = 'root' then
                        side_i := 0;
                        snap_path := '{}'::text[];
                        have_target := true;
                    else
                        st_phase[top] := 1;
                        top := top + 1;
                        st_expr[top] := cur -> 'o';
                        st_phase[top] := 0;
                        continue;
                    end if;
                end if;
            elsif phase = 1 then
                if jsonb_typeof(res) <> 'object' or not (res ? '$s') or jsonb_typeof(res -> 'p') <> 'array' then
                    return null;
                end if;
                side_i := case when (res ->> '$s') = '1' then 1 else 0 end;
                snap_path := '{}'::text[];
                hl := res -> 'p';
                for k in 0 .. jsonb_array_length(hl) - 1 loop
                    snap_path := array_append(snap_path, hl ->> k);
                end loop;
                have_target := true;
            else
                arg := res;
                target := st_acc[top];
                side_i := case when (target ->> '$s') = '1' then 1 else 0 end;
                snap_path := '{}'::text[];
                hl := target -> 'p';
                for k in 0 .. jsonb_array_length(hl) - 1 loop
                    snap_path := array_append(snap_path, hl ->> k);
                end loop;
                have_target := true;
                have_arg := true;
            end if;
            needs_arg := mname in ('child', 'hasChild') or (mname = 'hasChildren' and jsonb_array_length(cur -> 'a') > 0);
            if needs_arg and not have_arg then
                arg_expr := cur -> 'a' -> 0;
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
                    st_acc[top] := jsonb_build_object('$s', side_i, 'p', to_jsonb(snap_path));
                    st_phase[top] := 2;
                    top := top + 1;
                    st_expr[top] := arg_expr;
                    st_phase[top] := 0;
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
                top := top - 1;
                if top = 0 then return res; end if;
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
                top := top - 1;
                if top = 0 then return res; end if;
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
                top := top - 1;
                if top = 0 then return res; end if;
                continue;
            else
                if mname = 'hasChild' and sp_len = 1 then
                    raw_seg := arg #>> '{}';
                    if raw_seg = '' or octet_length(raw_seg) > 768 or raw_seg ~ '[\]\[.#$/\x01-\x1f\x7f]' then
                        res := 'false'::jsonb;
                        top := top - 1;
                        if top = 0 then return res; end if;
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
                    top := top - 1;
                    if top = 0 then return res; end if;
                    continue;
                end if;
                if snap_path[1] = 'zoew_restore_attestations' then
                    doc := coalesce(p_ctx -> 'restoreAuthorities', '{}'::jsonb);
                    val := coalesce(doc #> snap_path[2:sp_len], 'null'::jsonb);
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
                    if sp_len = 2 then
                        val := doc;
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
            top := top - 1;
            if top = 0 then return res; end if;
        else
            return null;
        end case;
    end loop;
end
$$;

create or replace function private.zoe_validate_tree(p_node jsonb, p_path text[], p_value jsonb, p_vars jsonb, p_ctx jsonb) returns boolean
language plpgsql stable set search_path = ''
as $$
declare
    children jsonb := coalesce(p_node -> 'c', '{}'::jsonb);
    wild jsonb := p_node -> 'x' -> 'r';
    wild_name text := p_node -> 'x' ->> 'n';
    use_fast boolean := cardinality(p_path) >= 1 and starts_with(p_path[1], 'zoew_');
    child_key text;
    child_value jsonb;
    child_node jsonb;
    child_vars jsonb;
    child_path text[];
    v_expr jsonb;
    v_ok boolean;
    v_num numeric;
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
        if child_node ? 'v' then
            v_expr := child_node -> 'v';
            if v_expr = '{"t":"l","v":false}'::jsonb then
                return false;
            elsif v_expr = '{"t":"l","v":true}'::jsonb then
                v_ok := true;
            elsif v_expr = '{"t":"m","n":"isString","o":{"t":"newData"},"a":[]}'::jsonb then
                v_ok := jsonb_typeof(child_value) = 'string';
            elsif v_expr = '{"t":"m","n":"isNumber","o":{"t":"newData"},"a":[]}'::jsonb then
                v_ok := jsonb_typeof(child_value) = 'number';
            elsif v_expr = '{"t":"m","n":"isBoolean","o":{"t":"newData"},"a":[]}'::jsonb then
                v_ok := jsonb_typeof(child_value) = 'boolean';
            elsif v_expr = '{"t":"m","n":"hasChildren","o":{"t":"newData"},"a":[]}'::jsonb then
                v_ok := jsonb_typeof(child_value) = 'object';
            elsif v_expr = '{"t":"&&","l":{"t":"m","n":"isNumber","o":{"t":"newData"},"a":[]},"r":{"t":"b","o":">=","l":{"t":"m","n":"val","o":{"t":"newData"},"a":[]},"r":{"t":"l","v":0}}}'::jsonb then
                if jsonb_typeof(child_value) = 'number' then
                    v_ok := (child_value #>> '{}')::numeric >= 0;
                else
                    v_ok := false;
                end if;
            elsif v_expr = '{"t":"&&","l":{"t":"m","n":"isNumber","o":{"t":"newData"},"a":[]},"r":{"t":"b","o":">","l":{"t":"m","n":"val","o":{"t":"newData"},"a":[]},"r":{"t":"l","v":0}}}'::jsonb then
                if jsonb_typeof(child_value) = 'number' then
                    v_ok := (child_value #>> '{}')::numeric > 0;
                else
                    v_ok := false;
                end if;
            elsif v_expr = '{"t":"&&","l":{"t":"&&","l":{"t":"&&","l":{"t":"m","n":"isNumber","o":{"t":"newData"},"a":[]},"r":{"t":"b","o":">=","l":{"t":"m","n":"val","o":{"t":"newData"},"a":[]},"r":{"t":"l","v":1}}},"r":{"t":"b","o":"<=","l":{"t":"m","n":"val","o":{"t":"newData"},"a":[]},"r":{"t":"l","v":9007199254740990}}},"r":{"t":"b","o":"===","l":{"t":"b","o":"%","l":{"t":"m","n":"val","o":{"t":"newData"},"a":[]},"r":{"t":"l","v":1}},"r":{"t":"l","v":0}}}'::jsonb then
                if jsonb_typeof(child_value) = 'number' then
                    v_num := (child_value #>> '{}')::numeric;
                    v_ok := v_num >= 1 and v_num <= 9007199254740990 and v_num = trunc(v_num);
                else
                    v_ok := false;
                end if;
            elsif v_expr = '{"t":"&&","l":{"t":"&&","l":{"t":"&&","l":{"t":"m","n":"isNumber","o":{"t":"newData"},"a":[]},"r":{"t":"b","o":">=","l":{"t":"m","n":"val","o":{"t":"newData"},"a":[]},"r":{"t":"l","v":0}}},"r":{"t":"b","o":"<=","l":{"t":"m","n":"val","o":{"t":"newData"},"a":[]},"r":{"t":"l","v":9007199254740990}}},"r":{"t":"b","o":"===","l":{"t":"b","o":"%","l":{"t":"m","n":"val","o":{"t":"newData"},"a":[]},"r":{"t":"l","v":1}},"r":{"t":"l","v":0}}}'::jsonb then
                if jsonb_typeof(child_value) = 'number' then
                    v_num := (child_value #>> '{}')::numeric;
                    v_ok := v_num >= 0 and v_num <= 9007199254740990 and v_num = trunc(v_num);
                else
                    v_ok := false;
                end if;
            elsif v_expr = '{"t":"&&","l":{"t":"&&","l":{"t":"m","n":"isString","o":{"t":"newData"},"a":[]},"r":{"t":"b","o":">=","l":{"t":"p","n":"length","o":{"t":"m","n":"val","o":{"t":"newData"},"a":[]}},"r":{"t":"l","v":1}}},"r":{"t":"b","o":"<=","l":{"t":"p","n":"length","o":{"t":"m","n":"val","o":{"t":"newData"},"a":[]}},"r":{"t":"l","v":2048}}}'::jsonb then
                if jsonb_typeof(child_value) = 'string' then
                    v_ok := private.zoe_utf16_length(child_value #>> '{}') between 1 and 2048;
                else
                    v_ok := false;
                end if;
            elsif v_expr = '{"t":"&&","l":{"t":"&&","l":{"t":"m","n":"isString","o":{"t":"newData"},"a":[]},"r":{"t":"b","o":">=","l":{"t":"p","n":"length","o":{"t":"m","n":"val","o":{"t":"newData"},"a":[]}},"r":{"t":"l","v":1}}},"r":{"t":"b","o":"<=","l":{"t":"p","n":"length","o":{"t":"m","n":"val","o":{"t":"newData"},"a":[]}},"r":{"t":"l","v":128}}}'::jsonb then
                if jsonb_typeof(child_value) = 'string' then
                    v_ok := private.zoe_utf16_length(child_value #>> '{}') between 1 and 128;
                else
                    v_ok := false;
                end if;
            elsif v_expr = '{"t":"&&","l":{"t":"m","n":"isString","o":{"t":"newData"},"a":[]},"r":{"t":"b","o":">","l":{"t":"p","n":"length","o":{"t":"m","n":"val","o":{"t":"newData"},"a":[]}},"r":{"t":"l","v":0}}}'::jsonb then
                if jsonb_typeof(child_value) = 'string' then
                    v_ok := private.zoe_utf16_length(child_value #>> '{}') > 0;
                else
                    v_ok := false;
                end if;
            elsif use_fast then
                v_ok := coalesce(private.zoe_eval_fast(v_expr, p_ctx,
                    jsonb_build_object('vars', child_vars, 'loc', to_jsonb(child_path), 'nv', child_value)) = 'true'::jsonb, false);
            else
                v_ok := coalesce(private.zoe_eval(v_expr, p_ctx,
                    jsonb_build_object('vars', child_vars, 'loc', to_jsonb(child_path), 'nv', child_value)) = 'true'::jsonb, false);
            end if;
            if not v_ok then
                return false;
            end if;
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
    use_fast boolean := depth >= 1 and starts_with(p_path[1], 'zoew_');
    i integer;
    seg text;
    scope jsonb;
    post jsonb;
    w_expr jsonb;
begin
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

create or replace function private.zoe_audit_members_v1(p_members jsonb, p_keyed boolean default false, p_parent_created numeric default 0) returns jsonb
language sql immutable security invoker set search_path = ''
as $$
    with entries as (
        select e.key, e.value, jsonb_typeof(e.value) as val_type
        from jsonb_each(case when jsonb_typeof(p_members) = 'object' then p_members else '{}'::jsonb end) e
        union all
        select (e.ordinality - 1)::text, e.value, jsonb_typeof(e.value) as val_type
        from jsonb_array_elements(case when jsonb_typeof(p_members) = 'array' then p_members else '[]'::jsonb end) with ordinality e
    ), projected as materialized (
        select e.key, e.value, e.val_type,
            case
                when e.val_type <> 'object' then '{}'::jsonb
                when (e.value - 'c' - 'd') = '{}'::jsonb
                    and (not (e.value ? 'c') or (jsonb_typeof(e.value -> 'c') = 'number' and octet_length((e.value -> 'c')::text) <= 48))
                    and (not (e.value ? 'd') or (jsonb_typeof(e.value -> 'd') = 'number' and octet_length((e.value -> 'd')::text) <= 48))
                    then e.value
                else private.zoe_audit_fields_v1(e.value, true)
            end
            || case when p_keyed then jsonb_build_object('entryKey', left(e.key, 128), 'entryKeyTruncated', length(e.key) > 128) else '{}'::jsonb end as projected,
            row_number() over (order by e.key) as ordinal
        from entries e
    )
    select jsonb_build_object('total', count(*), 'sampleLimit', 20, 'truncated', count(*) > 20,
        'sample', coalesce(jsonb_agg(p.projected order by p.key) filter (where p.ordinal <= 20), '[]'::jsonb),
        'sha256', encode(sha256(convert_to(coalesce(string_agg(jsonb_build_array(p.key, p.projected)::text, ',' order by p.key), ''), 'UTF8')), 'hex'),
        'closed', count(*) filter (where p.val_type = 'object' and p.value -> 'isClosed' = 'true'::jsonb),
        'deducted', count(*) filter (where p.val_type = 'object' and p.value -> 'isDeducted' = 'true'::jsonb),
        'signed', count(*) filter (where case when p.val_type = 'object' and jsonb_typeof(p.value -> 'ztoSignedAt') = 'number' then (p.value ->> 'ztoSignedAt')::numeric > 0 else false end),
        'returnEvidence', count(*) filter (where case when p.val_type = 'object' and jsonb_typeof(p.value -> 'ztoReturnedAt') = 'number' then (p.value ->> 'ztoReturnedAt')::numeric > 0 else false end),
        'returned', count(*) filter (where case
            when p.val_type = 'object' and p.value -> 'isClosed' is distinct from 'true'::jsonb and jsonb_typeof(p.value -> 'ztoReturnedAt') = 'number' then
                (p.value ->> 'ztoReturnedAt')::numeric >= greatest(
                    case when jsonb_typeof(p.value -> 'createdAt') = 'number' and (p.value ->> 'createdAt')::numeric <> 0 then (p.value ->> 'createdAt')::numeric else p_parent_created end,
                    case when jsonb_typeof(p.value -> 'restoredAt') = 'number' then (p.value ->> 'restoredAt')::numeric else 0 end
                ) and (p.value ->> 'ztoReturnedAt')::numeric > greatest(
                    0,
                    case when jsonb_typeof(p.value -> 'ztoSentOutAt') = 'number' then (p.value ->> 'ztoSentOutAt')::numeric else 0 end,
                    case when jsonb_typeof(p.value -> 'ztoMisplacedAt') = 'number' then (p.value ->> 'ztoMisplacedAt')::numeric else 0 end
                )
            else false end))
        || private.zoe_audit_fields_v1(jsonb_build_object(
            'cod', coalesce(sum(case when p.val_type <> 'object' then 0 when jsonb_typeof(p.value -> 'cod') = 'number' then (p.value ->> 'cod')::numeric when jsonb_typeof(p.value -> 'c') = 'number' then (p.value ->> 'c')::numeric else 0 end), 0),
            'dod', coalesce(sum(case when p.val_type <> 'object' then 0 when jsonb_typeof(p.value -> 'dod') = 'number' then (p.value ->> 'dod')::numeric when jsonb_typeof(p.value -> 'd') = 'number' then (p.value ->> 'd')::numeric else 0 end), 0)
        ), true)
    from projected p
$$;

create or replace function private.zoe_audit_summary_v1(p_root text, p_value jsonb) returns jsonb
language plpgsql immutable security invoker set search_path = ''
as $$
declare
    result jsonb;
    members jsonb;
    claim jsonb;
    field text;
    phones jsonb;
    phone_count bigint;
begin
    if p_value is null or p_value = 'null'::jsonb then return '{"exists":false,"location":"absent"}'::jsonb; end if;
    result := private.zoe_audit_fields_v1(p_value) || jsonb_build_object('exists', true, 'location', case p_root when 'zoew_scan_history_cod_dod' then 'history' when 'zoew_recently_deleted_cod_dod' then 'trash' else 'business_record' end);
    if p_root in ('zoew_scan_history_cod_dod', 'zoew_recently_deleted_cod_dod') then
        members := p_value -> 'barcodes';
        if members is null and jsonb_typeof(p_value -> 'barcode') = 'string' then members := jsonb_build_array(private.zoe_audit_fields_v1(p_value, true) || jsonb_build_object('code', p_value -> 'barcode')); end if;
        result := result || jsonb_build_object('barcodes', private.zoe_audit_members_v1(members, false, case when jsonb_typeof(p_value -> 'createdAt') = 'number' then (p_value ->> 'createdAt')::numeric else 0 end));
    elsif p_root = 'zoew_daily_collected_cod_dod' then
        result := result || jsonb_build_object('collected', private.zoe_audit_members_v1(p_value, true));
    elsif p_root = 'zoew_daily_pickup_cod_dod' then
        phones := p_value -> 'pickedUpPhones';
        phone_count := case jsonb_typeof(phones)
            when 'object' then (select count(*) from jsonb_object_keys(phones))
            when 'array' then jsonb_array_length(phones)::bigint
            else 0::bigint
        end;
        result := result || jsonb_build_object('pickedUpPhoneCount', phone_count, 'pickedUpBarcodes', private.zoe_audit_members_v1(p_value -> 'pickedUpBarcodes', true));
    end if;
    foreach field in array array['ops', 'ded', 'back', 'undo'] loop
        if jsonb_typeof(p_value -> field) = 'object' then result := result || jsonb_build_object(field || 'Count', (select count(*) from jsonb_object_keys(p_value -> field))); end if;
    end loop;
    claim := p_value -> 'restoreClaim';
    if jsonb_typeof(claim) = 'object' then
        result := result || jsonb_build_object('restoreClaim', private.zoe_audit_fields_v1(claim));
        if jsonb_typeof(claim -> 'token') = 'string' then result := result || jsonb_build_object('claimCorrelationHash', encode(sha256(convert_to(claim ->> 'token', 'UTF8')), 'hex')); end if;
    end if;
    if p_root = 'zoew_scan_history_cod_dod' and jsonb_typeof(p_value -> 'restoreAddedCodes') = 'string' then result := result || jsonb_build_object('restoreAddedCodes', private.zoe_audit_codes_v1(p_value ->> 'restoreAddedCodes')); end if;
    if p_root = 'zoew_scan_history_cod_dod' and jsonb_typeof(p_value -> 'restoreClaimToken') = 'string' then result := result || jsonb_build_object('claimCorrelationHash', encode(sha256(convert_to(p_value ->> 'restoreClaimToken', 'UTF8')), 'hex')); end if;
    if p_root in ('zoew_trash_consumptions', 'zoew_restore_finalizations') and jsonb_typeof(p_value -> 'token') = 'string' then
        result := result || jsonb_build_object('claimCorrelationHash', encode(sha256(convert_to(p_value ->> 'token', 'UTF8')), 'hex'));
    end if;
    return result;
end
$$;

create or replace function private.zoe_business_audit_capture_v1() returns trigger
language plpgsql volatile security definer set search_path = ''
as $$
declare
    old_value jsonb;
    new_value jsonb;
    tenant uuid;
    row_root text;
    row_key text;
    row_seq bigint;
    operation text;
    origin_kind text := 'direct_sql';
    actor uuid := auth.uid();
    context jsonb;
    before_summary jsonb;
    after_summary jsonb;
    before_status jsonb;
    after_status jsonb;
    fields text[];
    event_action text;
    event_reason text;
begin
    if tg_op = 'DELETE' then tenant := old.tenant_id; row_root := old.root; row_key := old.key; row_seq := old.seq; old_value := old.value;
    else tenant := new.tenant_id; row_root := new.root; row_key := new.key; row_seq := new.seq; new_value := new.value; if tg_op = 'UPDATE' then old_value := old.value; end if; end if;
    if old_value is not distinct from new_value or row_root not in ('zoew_scan_history_cod_dod','zoew_recently_deleted_cod_dod','zoew_daily_revenue_cod_dod','zoew_monthly_revenue_cod_dod','zoew_daily_pickup_cod_dod','zoew_daily_collected_cod_dod','zoew_scan_operations','zoew_trash_consumptions','zoew_restore_finalizations','zoew_registry_releases') then return null; end if;
    begin context := nullif(current_setting('zoe.audit_context', true), '')::jsonb; exception when invalid_text_representation then context := null; end;
    if context ->> 'tenant' = tenant::text and context ->> 'operation' ~ '^[A-Za-z0-9_-]{16,64}$' and context ->> 'origin' in ('app_engine', 'admin_engine') then
        operation := context ->> 'operation'; origin_kind := context ->> 'origin';
    else operation := 'sql_' || txid_current()::text || '_' || floor(extract(epoch from statement_timestamp()) * 1000000)::bigint::text; end if;
    if old_value is null or old_value = 'null'::jsonb then
        before_summary := '{"exists":false,"location":"absent"}'::jsonb;
        before_status := '{"exists":false,"location":"absent"}'::jsonb;
    else
        before_summary := private.zoe_audit_summary_v1(row_root, old_value);
        before_status := private.zoe_audit_status_v1(before_summary);
    end if;
    if new_value is null or new_value = 'null'::jsonb then
        after_summary := '{"exists":false,"location":"absent"}'::jsonb;
        after_status := '{"exists":false,"location":"absent"}'::jsonb;
    else
        after_summary := private.zoe_audit_summary_v1(row_root, new_value);
        after_status := private.zoe_audit_status_v1(after_summary);
    end if;
    select coalesce(array_agg(k order by k), '{}'::text[]) into fields from (select jsonb_object_keys(before_summary) k union select jsonb_object_keys(after_summary)) f where before_summary -> k is distinct from after_summary -> k;
    event_action := case when old_value is null then 'create' when new_value is null then 'delete' else 'update' end;
    event_reason := case when new_value is null then 'record_removed' when old_value is null then 'record_created' else 'stored_fields_changed' end;
    if row_root = 'zoew_recently_deleted_cod_dod' then
        event_reason := coalesce(after_summary ->> 'trashReason', before_summary ->> 'trashReason', event_reason);
        if old_value is null then event_action := case event_reason when 'delete' then 'delete' when 'remove' then 'remove' when 'pickup' then 'cleanup' when 'returned' then 'cleanup' else event_action end; end if;
    elsif row_root = 'zoew_trash_consumptions' and after_summary ->> 'kind' in ('restore', 'purge') then event_action := after_summary ->> 'kind'; event_reason := 'stored_consumption';
    elsif after_summary #>> '{barcodes,signed}' is distinct from before_summary #>> '{barcodes,signed}' and coalesce((after_summary #>> '{barcodes,signed}')::bigint, 0) > coalesce((before_summary #>> '{barcodes,signed}')::bigint, 0) then event_action := 'observed_zto_sign'; event_reason := 'stored_positive_sign_mark';
    elsif after_summary #>> '{barcodes,returned}' is distinct from before_summary #>> '{barcodes,returned}' and coalesce((after_summary #>> '{barcodes,returned}')::bigint, 0) > coalesce((before_summary #>> '{barcodes,returned}')::bigint, 0) then event_action := 'observed_zto_return'; event_reason := 'stored_positive_return_mark';
    end if;
    insert into public.zoe_business_audit(tenant_id, origin_tenant_id, operation_id, seq, actor_uid, actor_kind, origin, root, record_key, action, reason, previous_status, new_status, before_value, after_value, changed_fields, changed_fields_truncated, summary_unchanged)
    values(tenant, tenant, operation, row_seq, actor, case when origin_kind = 'admin_engine' then 'admin' when actor is not null then 'user' else 'system' end, origin_kind, row_root, row_key, event_action, event_reason,
        before_status, after_status, before_summary, after_summary, fields[1:32], cardinality(fields) > 32, before_summary = after_summary);
    return null;
end
$$;

create or replace function private.zoe_canon(p_value jsonb, p_depth integer default 0) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
    keys text[] := '{}'::text[];
    vals jsonb[] := '{}'::jsonb[];
    result jsonb := '{}'::jsonb;
    kind text;
    child_key text;
    child jsonb;
    child_kind text;
    n integer;
begin
    if p_value is null then
        return 'null'::jsonb;
    end if;
    if p_depth > 32 then
        raise exception 'invalid_data' using errcode = '22023', detail = 'depth';
    end if;
    kind := jsonb_typeof(p_value);
    if kind = 'number' then
        if abs((p_value #>> '{}')::numeric) > 1.7976931348623157e308 then
            raise exception 'invalid_data' using errcode = '22023', detail = 'number';
        end if;
        if abs((p_value #>> '{}')::numeric) < 2.2250738585072014e-308 then
            return '0'::jsonb;
        end if;
        return to_jsonb((p_value #>> '{}')::float8);
    end if;
    if kind <> 'object' and kind <> 'array' then
        return p_value;
    end if;
    for child_key, child in
        select e.key, e.value from jsonb_each(case when kind = 'object' then p_value else '{}'::jsonb end) e
        union all
        select (e.ordinality - 1)::text, e.value from jsonb_array_elements(case when kind = 'array' then p_value else '[]'::jsonb end) with ordinality e
    loop
        if kind = 'object' and (octet_length(child_key) not between 1 and 768 or child_key ~ '[\]\[.#$/\x01-\x1f\x7f]') then
            raise exception 'invalid_data' using errcode = '22023', detail = 'key';
        end if;
        child_kind := jsonb_typeof(child);
        if p_depth >= 32 or child_kind = 'object' or child_kind = 'array' then
            child := private.zoe_canon(child, p_depth + 1);
        elsif child_kind = 'number' then
            if abs((child #>> '{}')::numeric) > 1.7976931348623157e308 then
                raise exception 'invalid_data' using errcode = '22023', detail = 'number';
            end if;
            if abs((child #>> '{}')::numeric) < 2.2250738585072014e-308 then
                child := '0'::jsonb;
            else
                child := to_jsonb((child #>> '{}')::float8);
            end if;
        end if;
        if child <> 'null'::jsonb then
            keys := array_append(keys, child_key);
            vals := array_append(vals, child);
        end if;
    end loop;
    if cardinality(keys) = 0 then
        return 'null'::jsonb;
    end if;
    if cardinality(keys) > 16 then
        return private.zoe_json_object(keys, vals);
    end if;
    for n in 1 .. cardinality(keys) loop
        result := result || jsonb_build_object(keys[n], vals[n]);
    end loop;
    return result;
end
$$;

do $zoe_realtime$
begin
    if to_regclass('realtime.messages') is not null then
        execute $policy$
            drop policy if exists zoe_tenant_broadcast_read on realtime.messages
        $policy$;
        execute $policy$
            create policy zoe_tenant_broadcast_read on realtime.messages for select to authenticated
            using (
                case
                    when realtime.messages.extension = 'broadcast'
                        and (select realtime.topic()) ~ '^zoe:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                    then true
                and (select realtime.topic()) = 'zoe:' || (select private.current_tenant_id())::text
                    else false
                end
            )
        $policy$;
    end if;
end
$zoe_realtime$;

do $perf_parity_after$
declare
    mismatch integer;
    ctx jsonb := jsonb_build_object(
        't', '00000000-0000-0000-0000-000000000000'::uuid,
        'now', 1790000000000,
        'pre', '{"zoew_scan_history_cod_dod/h1":{"cod":2,"barcodes":{"0":{"code":"C1"}}}}'::jsonb,
        'post', '{"zoew_scan_history_cod_dod/h1":{"cod":5,"name":"អីវ៉ាន់😀","barcodes":{"0":{"code":"C1"}}}}'::jsonb,
        'touched', '{"zoew_scan_history_cod_dod/h1":true}'::jsonb,
        'restoreAuthorities', '{"s1":{"status":"allow"}}'::jsonb
    );
    scope jsonb := '{"vars":{"$id":"h1","$k":"s1"},"loc":["zoew_scan_history_cod_dod","h1"],"nv":{"cod":5,"name":"អីវ៉ាន់😀","barcodes":{"0":{"code":"C1"}}}}'::jsonb;
    expr jsonb;
    exprs jsonb[] := array[
        '{"t":"&&","l":{"t":"b","o":"!=","l":{"t":"auth"},"r":{"t":"l","v":null}},"r":{"t":"b","o":"===","l":{"t":"m","n":"val","o":{"t":"m","n":"child","o":{"t":"newData"},"a":[{"t":"l","v":"cod"}],"f":{"b":"n","l":["cod"]}},"a":[]},"r":{"t":"l","v":5}}}'::jsonb,
        '{"t":"||","l":{"t":"b","o":"<","l":{"t":"l","v":"b"},"r":{"t":"l","v":"a"}},"r":{"t":"b","o":"===","l":{"t":"p","n":"length","o":{"t":"m","n":"val","o":{"t":"m","n":"child","o":{"t":"newData"},"a":[{"t":"l","v":"name"}],"f":{"b":"n","l":["name"]}},"a":[]}},"r":{"t":"l","v":9}}}'::jsonb,
        '{"t":"m","n":"hasChildren","o":{"t":"newData"},"a":[{"t":"arr","items":[{"t":"l","v":"cod"},{"t":"l","v":"barcodes"}]}]}'::jsonb,
        '{"t":"m","n":"hasChild","o":{"t":"m","n":"child","o":{"t":"root"},"a":[{"t":"l","v":"zoew_restore_attestations"}],"f":{"b":"r","l":["zoew_restore_attestations"]}},"a":[{"t":"v","n":"$k"}]}'::jsonb,
        '{"t":"b","o":"+","l":{"t":"l","v":0.1},"r":{"t":"l","v":0.2}}'::jsonb,
        '{"t":"b","o":"/","l":{"t":"l","v":1},"r":{"t":"l","v":0}}'::jsonb,
        '{"t":"&&","l":{"t":"l","v":false},"r":{"t":"b","o":"/","l":{"t":"l","v":1},"r":{"t":"l","v":0}}}'::jsonb,
        '{"t":"b","o":"===","l":{"t":"m","n":"val","o":{"t":"m","n":"child","o":{"t":"data"},"a":[{"t":"l","v":"cod"}],"f":{"b":"d","l":["cod"]}},"a":[]},"r":{"t":"l","v":2}}'::jsonb
    ];
begin
    select count(*) into mismatch
    from zoe_perf_parity_before b
    where b.summary is distinct from private.zoe_audit_summary_v1(b.root, b.value)
       or b.members is distinct from private.zoe_audit_members_v1(case when b.root = 'zoew_daily_collected_cod_dod' then b.value when b.root = 'zoew_daily_pickup_cod_dod' then b.value -> 'pickedUpBarcodes' else b.value -> 'barcodes' end, b.root in ('zoew_daily_collected_cod_dod', 'zoew_daily_pickup_cod_dod'), 0)
       or b.canon is distinct from private.zoe_canon(b.value);
    if mismatch > 0 then
        raise exception 'perf-audit-canon-parity-mismatch: %', mismatch;
    end if;
    foreach expr in array exprs loop
        if private.zoe_eval_fast(expr, ctx, scope) is distinct from private.zoe_eval(expr, ctx, scope) then
            raise exception 'perf-eval-fast-parity-mismatch: %', expr::text;
        end if;
    end loop;
end
$perf_parity_after$;

drop table if exists pg_temp.zoe_perf_parity_before;

revoke all on function private.zoe_eval_fast(jsonb, jsonb, jsonb),
    private.zoe_validate_tree(jsonb, text[], jsonb, jsonb, jsonb),
    private.zoe_check_location(jsonb, text[], jsonb),
    private.zoe_audit_members_v1(jsonb, boolean, numeric),
    private.zoe_audit_summary_v1(text, jsonb),
    private.zoe_business_audit_capture_v1(),
    private.zoe_canon(jsonb, integer)
    from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
