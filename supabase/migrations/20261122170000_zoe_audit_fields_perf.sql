-- =============================================================================
-- Proposed migration (NOT applied) — ZoeW 2.50.224 / SQL-only candidate
-- File to place in repo: supabase/migrations/20261122170000_zoe_audit_fields_perf.sql
--
-- Purpose: reduce CPU per zoe_docs row during bulk ZTO import WITHOUT changing
-- one byte of the audit projection. `private.zoe_audit_fields_v1()` is called
-- for every changed zoe_docs row (twice via zoe_audit_summary_v1: before/after)
-- and once per barcode member via zoe_audit_members_v1(). The original body is
-- a plpgsql FOREACH loop doing ~50 (or ~16 compact) `result := result || jsonb_build_object(...)`
-- operations, each of which allocates a new jsonb value.
--
-- This replaces the loop with ONE set-based `jsonb_object_agg` over the same
-- deterministic field list. Output jsonb is byte-for-byte equivalent (JSONB
-- canonical ordering), so sha256 in zoe_audit_members_v1, changed_fields,
-- previous_status/new_status and all archive exports stay identical.
--
-- SAFETY: the whole migration is one DO block. It snapshots outputs of the
-- OLD function for representative payloads (including the 20k-barcode shape,
-- long strings, disallowed enum values, huge numbers and null input), installs
-- the new body, recomputes, and RAISES on any difference. A mismatch rolls the
-- entire function replacement back automatically.
--
-- ⛔ Never edit an already-recorded migration. This is a NEW append-only file.
-- ⛔ Do not touch private.zoe_eval / private.zoe_apply_engine_v1 / realtime schema.
-- =============================================================================

do $migration$
declare
    mismatch integer;
begin
    -- ---------- 1. snapshot behaviour of the CURRENT (old) function ----------
    create temp table zoe_audit_fields_parity_before on commit drop as
    with sample(root, value) as (
        values
            -- typical ZTO row: one barcode, mixed field kinds
            ('zoew_scan_history_cod_dod'::text,
             '{"id":"row-1","barcode":"ZTO0001","cod":3,"dod":1,"price":4,"count":1,
               "isClosed":false,"createdAt":1790000000000,
               "barcodes":[{"code":"ZTO0001","cod":3,"dod":1,"createdAt":1790000000000,"isClosed":false}]}'::jsonb),
            -- >128 char string => Bounds hash; invalid enum strings must be skipped
            ('zoew_scan_history_cod_dod'::text,
             jsonb_build_object(
                 'code', repeat('X', 200),
                 'trashReason', 'not-allowed',
                 'phase', 'bogus',
                 'barcodes', jsonb_build_array(jsonb_build_object(
                     'code', repeat('Y', 150), 'cod', 1, 'isDeducted', true,
                     'ztoSignedAt', 200, 'createdAt', 100)))),
            -- large barcode group path (structure, not 20k rows: hash covers all members)
            ('zoew_scan_history_cod_dod'::text,
             jsonb_build_object('barcodes',
                 (select jsonb_agg(jsonb_build_object('code', 'B' || g, 'cod', 1, 'isClosed', g % 2 = 0))
                    from generate_series(1, 250) g))),
            -- pickup/get roots exercise the other summary branches
            ('zoew_daily_pickup_cod_dod'::text,
             '{"pickupRevision":2,"pickupResetEpoch":1,"packagesPickedUp":3,
               "pickedUpPhones":{"012000001":true},"pickedUpBarcodes":{"BCD1":true}}'::jsonb),
            ('zoew_daily_collected_cod_dod'::text,
             '{"collected":{"k":{"code":"K1","cod":2,"dod":0,"createdAt":1}}}'::jsonb),
            -- huge numeric value => truncated sha256 branch; json null and scalar input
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

    -- ---------- 2. install the set-based equivalent ----------
    execute $ddl$
create or replace function private.zoe_audit_fields_v1(p_value jsonb, p_compact boolean default false) returns jsonb
language plpgsql immutable security invoker set search_path = ''
as $$
declare
    result jsonb;
    fields text[] := case when p_compact then array['code','barcode','cod','dod','c','d','createdAt','restoredAt','isClosed','isDeducted','ztoSignedAt','ztoSignedExact','ztoReturnedAt','ztoSentOutAt','ztoMisplacedAt','restoreBlocked']
        else array['id','sourceId','targetId','restoreClaimId','restoreSourceId','restorePendingClaimId','restoreSourceGeneration','code','barcode','cod','dod','price','count','codDollar','dodDollar','totalCount','packagesPickedUp','pickupRevision','pickupResetEpoch','trashGeneration','generation','birth','rowBirth','createdAt','deletedAt','claimedAt','finalizedAt','closedAt','restoredAt','ztoSignedAt','ztoSignedExact','ztoReturnedAt','ztoSentOutAt','ztoMisplacedAt','isClosed','isDeducted','restoreBlocked','isFromDeletion','isCalled','trashReason','trashMode','phase','kind','c','d'] end;
    string_fields text[] := array['id','sourceId','targetId','restoreClaimId','restoreSourceId','restorePendingClaimId','restoreSourceGeneration','code','barcode','trashReason','trashMode','phase','kind'];
begin
    if jsonb_typeof(p_value) <> 'object' then return '{}'::jsonb; end if;

    select coalesce(jsonb_object_agg(x.k, x.v) filter (where x.v is not null), '{}'::jsonb)
      into result
      from (
            select u.f as k,
                   case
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
           ) as x;

    return result;
end
$$;
    $ddl$;

    -- ---------- 3. fail closed on any projection drift ----------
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

    -- ---------- 4. metadata must stay identical (ACL/owner/search_path/volatility) ----------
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
