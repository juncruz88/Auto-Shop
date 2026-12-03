-- Manong Tom Taxi Stage 4: non-destructive retirement readiness gate.
--
-- DRAFT ONLY. Stage 4 is "retire, do not drop". This file deliberately does
-- not drop a table, column, trigger or constraint. It only exposes the checks
-- needed before the old APK and its legacy columns can be considered for
-- retirement.
--
-- A fresh Supabase preview branch applies the migrations to an empty database
-- that has none of the legacy tables; the readiness view needs all seven, so
-- such a database skips this file and a partial schema fails loudly.
--
-- Actual old-APK decommissioning is a manual release decision: SQL cannot see
-- which installed APK builds are still writing to the cloud.

begin;

do $stage4$
declare
  missing_tables integer;
begin
  select count(*)
  into missing_tables
  from (values
    ('mtt_vehicles'), ('mtt_drivers'), ('mtt_assignments'),
    ('mtt_trips'), ('mtt_expenses'), ('mtt_maintenance'), ('mtt_settlements')
  ) as tables(table_name)
  where to_regclass(format('public.%I', table_name)) is null;

  if missing_tables = 7 then
    raise notice 'Stage 4 gate skipped: this database has none of the legacy Manong Tom Taxi tables';
    return;
  end if;

  if missing_tables > 0 then
    raise exception 'Stage 4 gate: % of the 7 legacy tables are missing, so the schema is partial',
      missing_tables;
  end if;

  execute 'create schema if not exists mtt_private';

  execute $ddl$
create or replace view mtt_private.mtt_stage4_retirement_readiness as
select
  'canonical_ids'::text as gate,
  not exists (
    select 1 from public.mtt_vehicles
      where owner_id is null or local_ref is null or record_id is null or record_id <> local_ref
    union all
    select 1 from public.mtt_drivers
      where owner_id is null or local_ref is null or record_id is null or record_id <> local_ref
    union all
    select 1 from public.mtt_assignments
      where owner_id is null or local_ref is null or record_id is null or record_id <> local_ref
    union all
    select 1 from public.mtt_trips
      where owner_id is null or local_ref is null or record_id is null or record_id <> local_ref
    union all
    select 1 from public.mtt_expenses
      where owner_id is null or local_ref is null or record_id is null or record_id <> local_ref
    union all
    select 1 from public.mtt_maintenance
      where owner_id is null or local_ref is null or record_id is null or record_id <> local_ref
    union all
    select 1 from public.mtt_settlements
      where owner_id is null or local_ref is null or record_id is null or record_id <> local_ref
  ) as ready,
  'Canonical IDs must be non-null and equal to local_ref'::text as detail
union all
select
  'local_ref_unique'::text,
  (
    select count(distinct t.relname) = 7
    from pg_index i
    join pg_class t on t.oid = i.indrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname in (
        'mtt_vehicles', 'mtt_drivers', 'mtt_assignments',
        'mtt_trips', 'mtt_expenses', 'mtt_maintenance', 'mtt_settlements'
      )
      and i.indisunique
      and i.indisvalid
      and i.indisready
      and i.indpred is null
      and i.indnkeyatts = 2
      and i.indnatts = 2
      and pg_get_indexdef(i.indexrelid) ilike '%(owner_id, local_ref)%'
  ),
  'All seven existing (owner_id, local_ref) unique indexes must be present'::text
union all
select
  'canonical_id_index'::text,
  not exists (
    select 1
    from pg_indexes
    where schemaname = 'public'
      and indexname like '%owner_record_id%'
  ),
  'No redundant (owner_id, record_id) index should exist'::text
union all
select
  'compatibility_triggers'::text,
  (
    select count(*) = 7
    from pg_trigger
    where tgname in (
      'mtt_vehicles_fill_record_ids',
      'mtt_drivers_fill_record_ids',
      'mtt_assignments_fill_record_ids',
      'mtt_trips_fill_record_ids',
      'mtt_expenses_fill_record_ids',
      'mtt_maintenance_fill_record_ids',
      'mtt_settlements_fill_record_ids'
    )
      and tgenabled in ('O', 'A')
      and not tgisinternal
  ),
  'All seven record-id triggers must stay enabled for the old APK'::text
union all
select
  'record_id_checks'::text,
  (
    select count(*) = 7
    from pg_constraint
    where conname in (
      'mtt_vehicles_record_id_matches_local_ref',
      'mtt_drivers_record_id_matches_local_ref',
      'mtt_assignments_record_id_matches_local_ref',
      'mtt_trips_record_id_matches_local_ref',
      'mtt_expenses_record_id_matches_local_ref',
      'mtt_maintenance_record_id_matches_local_ref',
      'mtt_settlements_record_id_matches_local_ref'
    )
      and contype = 'c'
      and convalidated
  ),
  'All seven record_id = local_ref checks must be validated'::text
union all
select
  'owner_foreign_keys'::text,
  (
    select count(*) = 7
    from pg_constraint
    where conname in (
      'mtt_assignments_owner_driver_id_fkey',
      'mtt_assignments_owner_vehicle_id_fkey',
      'mtt_trips_owner_driver_id_fkey',
      'mtt_trips_owner_vehicle_id_fkey',
      'mtt_expenses_owner_vehicle_id_fkey',
      'mtt_maintenance_owner_vehicle_id_fkey',
      'mtt_settlements_owner_driver_id_fkey'
    )
      and contype = 'f'
      and convalidated
  ),
  'All seven composite owner/parent foreign keys must be validated'::text
union all
select
  'legacy_columns'::text,
  (
    select count(distinct column_name) = 5
    from information_schema.columns
    where table_schema = 'public'
      and table_name like 'mtt_%'
      and column_name in (
        'amount_php',
        'cost_php',
        'collection_php',
        'amount_paid_php',
        'driver_share_percent'
      )
  ),
  'Legacy money and percentage columns must still exist'::text
  $ddl$;

  execute 'revoke all on table mtt_private.mtt_stage4_retirement_readiness from public';

  begin
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute 'revoke all on table mtt_private.mtt_stage4_retirement_readiness from anon';
    end if;

    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute 'revoke all on table mtt_private.mtt_stage4_retirement_readiness from authenticated';
    end if;
  end;

  execute 'comment on view mtt_private.mtt_stage4_retirement_readiness is
    ''Read-only Stage 4 gate in the mtt_private schema. All true means the schema is ready to discuss retiring the old APK; it does not prove that no old APK is installed.''';
end;
$stage4$;

commit;
