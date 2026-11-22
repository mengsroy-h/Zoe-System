do $migration$
declare
    mismatch integer;
begin
    create temp table zoe_audit_fields_parity_before on commit drop as
    with sample(root, value) as (
        values
            ('zoew_scan_history_cod_dod'::text,
             '{"id":"row-1","barcode":"ZTO0001","cod":3,"dod":1,"price":4,"count":1,
               "isClosed":false,"createdAt":1790000000000,
               "barcodes":[{"code":"ZTO0001","cod":3,"dod":1,"createdAt":1790000000000,"isClosed":false}]}'::jsonb),
            ('zoew_scan_history_cod_dod'::text,
             jsonb_build_object(
                 'code', repeat('X', 200),
                 'trashReason', 'not-allowed',
                 'phase', 'bogus',
                 'barcodes', jsonb_build_array(jsonb_build_object(
                     'code', repeat('Y', 150), 'cod', 1, 'isDeducted', true,
                     'ztoSignedAt', 200, 'createdAt', 100)))),
            ('zoew_scan_history_cod_dod'::text,
             jsonb_build_object('barcodes',
                 (select jsonb_agg(jsonb_build_object('code', 'B' || g, 'cod', 1, 'isClosed', g % 2 = 0))
                    from generate_series(1, 250) g))),
            ('zoew_daily_pickup_cod_dod'::text,
             '{"pickupRevision":2,"pickupResetEpoch":1,"packagesPickedUp":3,
               "pickedUpPhones":{"012000001":true},"pickedUpBarcodes":{"BCD1":true}}'::jsonb),
            ('zoew_daily_collected_cod_dod'::text,
             '{"collected":{"k":{"code":"K1","cod":2,"dod":0,"createdAt":1}}}'::jsonb),
            ('zoew_recently_deleted_cod_dod'::text,
             jsonb_build_object('ztoTerminalDecision', 'signed', 'trashReason', 'delete',
                                'barcodes', jsonb_build_array(jsonb_build_object('code', 'T1', 'cod', 1)))),
            ('zoew_recently_deleted_cod_dod'::text,
             jsonb_build_object('ztoTerminalDecision', 'allow', 'ztoSignedAt', 1)),
            ('zoew_recently_deleted_cod_dod'::text,
             jsonb_build_object('ztoTerminalDecision', 42)),
            ('zoew_scan_history_cod_dod'::text,
             jsonb_build_object('cod', 123456789012345678901234567890::numeric,
                                'id', null, 'c', 1, 'd', 0)),
            ('zoew_scan_history_cod_dod'::text, 'null'::jsonb),
            ('zoew_scan_history_cod_dod'::text, '"scalar"'::jsonb)
        )
        select root,
               value,
               private.zoe_audit_summary_v1(root, value)  as summary,
               private.zoe_audit_fields_v1(value, false)  as fields_wide,
               private.zoe_audit_fields_v1(value, true)   as fields_compact,
               private.zoe_audit_members_v1(value -> 'barcodes', false, 0) as members
        from sample;

    execute $ddl$
create or replace function private.zoe_audit_fields_v1(p_value jsonb, p_compact boolean default false) returns jsonb
language plpgsql immutable security invoker set search_path = ''
as $$
declare
    result jsonb;
    fields text[] := case when p_compact then array['code','barcode','cod','dod','c','d','createdAt','restoredAt','isClosed','isDeducted','ztoSignedAt','ztoSignedExact','ztoReturnedAt','ztoSentOutAt','ztoMisplacedAt','restoreBlocked']
        else array['id','sourceId','targetId','restoreClaimId','restoreSourceId','restorePendingClaimId','restoreSourceGeneration','code','barcode','cod','dod','price','count','codDollar','dodDollar','totalCount','packagesPickedUp','pickupRevision','pickupResetEpoch','trashGeneration','generation','birth','rowBirth','createdAt','deletedAt','claimedAt','finalizedAt','closedAt','restoredAt','ztoSignedAt','ztoSignedExact','ztoReturnedAt','ztoSentOutAt','ztoMisplacedAt','isClosed','isDeducted','restoreBlocked','isFromDeletion','isCalled','trashReason','trashMode','ztoTerminalDecision','phase','kind','c','d'] end;
    string_fields text[] := array['id','sourceId','targetId','restoreClaimId','restoreSourceId','restorePendingClaimId','restoreSourceGeneration','code','barcode','trashReason','trashMode','ztoTerminalDecision','phase','kind'];
begin
    if jsonb_typeof(p_value) <> 'object' then return '{}'::jsonb; end if;

    select coalesce(jsonb_object_agg(x.k, x.v) filter (where x.v is not null), '{}'::jsonb)
      into result
      from (
            select u.f as k,
                   case
                       when u.f = 'ztoTerminalDecision'
                            and (jsonb_typeof(p_value -> u.f) is distinct from 'string'
                                 or p_value ->> u.f not in ('signed','returned')) then null
                       when jsonb_typeof(p_value -> u.f) in ('number','boolean') then
                            case when octet_length((p_value -> u.f)::text) <= 48 then p_value -> u.f
                                 else jsonb_build_object('truncated', true,
                                     'sha256', encode(sha256(convert_to((p_value -> u.f)::text,'UTF8')),'hex')) end
                       when jsonb_typeof(p_value -> u.f) = 'string' and u.f = any(string_fields) then
                            case
                                when u.f = 'trashReason' and p_value ->> u.f not in ('delete','remove','pickup','returned') then null
                                when u.f = 'trashMode'  and p_value ->> u.f not in ('local','cookie','palm') then null
                                when u.f = 'phase'      and p_value ->> u.f not in ('admitted','prepared','committed','cancelled') then null
                                when u.f = 'kind'       and p_value ->> u.f not in ('restore','purge') then null
                                else to_jsonb(left(p_value ->> u.f, 128))
                            end
                       else null
                   end as v
              from unnest(fields) as u(f)
            union all
            select u.f || 'Bounds',
                   jsonb_build_object('truncated', true,
                       'length', length(p_value ->> u.f),
                       'sha256', encode(sha256(convert_to(p_value ->> u.f,'UTF8')),'hex'))
              from unnest(fields) as u(f)
             where u.f = any(string_fields)
               and jsonb_typeof(p_value -> u.f) = 'string'
               and length(p_value ->> u.f) > 128
               and not (u.f = 'trashReason' and p_value ->> u.f not in ('delete','remove','pickup','returned'))
               and not (u.f = 'trashMode'  and p_value ->> u.f not in ('local','cookie','palm'))
               and not (u.f = 'phase'      and p_value ->> u.f not in ('admitted','prepared','committed','cancelled'))
               and not (u.f = 'kind'       and p_value ->> u.f not in ('restore','purge'))
               and not (u.f = 'ztoTerminalDecision' and p_value ->> u.f not in ('signed','returned'))
           ) as x;

    return result;
end
$$;
    $ddl$;

    select count(*) into mismatch
      from zoe_audit_fields_parity_before b
     where b.summary        is distinct from private.zoe_audit_summary_v1(b.root, b.value)
        or b.fields_wide    is distinct from private.zoe_audit_fields_v1(b.value, false)
        or b.fields_compact is distinct from private.zoe_audit_fields_v1(b.value, true)
        or b.members        is distinct from private.zoe_audit_members_v1(b.value -> 'barcodes', false, 0);

    if mismatch > 0 then
        raise exception 'audit-fields-parity-mismatch: % sample(s) changed', mismatch
            using hint = 'Function replacement was rolled back; do not deploy this candidate.';
    end if;

    if exists (
        select 1 from pg_proc p
         where p.oid = 'private.zoe_audit_fields_v1(jsonb,boolean)'::regprocedure
           and (p.provolatile <> 'i' or p.prosecdef or p.proconfig is distinct from array['search_path=""'])
    ) then
        raise exception 'audit-fields-metadata-mismatch';
    end if;

    notify pgrst, 'reload schema';
end
$migration$;
