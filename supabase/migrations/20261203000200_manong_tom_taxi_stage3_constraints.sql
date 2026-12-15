-- Manong Tom Taxi Stage 3: canonical-ID and owner-consistent constraints.
--
-- DRAFT ONLY. Do not apply this until the Stage 3 gates below pass on staging.
--
-- A fresh Supabase preview branch applies the migrations to an empty database
-- that has none of the legacy tables. All seven tables must be present for the
-- gates below to mean anything, so a database without them skips this file and
-- a database with only some of them fails loudly instead of being gated as if
-- it were complete. All gates below are unchanged when the tables exist.
--
-- There is deliberately no unique (owner_id, record_id) index. `record_id` is
-- an alias of the existing unique `local_ref`; this migration enforces that
-- equality and keeps the one unique index the old APK's upsert already uses.
--
-- Foreign keys are composite (owner_id, parent_id). They prove both parent
-- existence and tenant ownership. A null child id is allowed because the old
-- APK can still upload an unlinked trip.
--
-- Stage 4 is not implemented here. Legacy columns and compatibility triggers
-- remain in place.

begin;

do $stage3$
declare
  missing_tables integer;
  bad bigint;
begin
  select count(*)
  into missing_tables
  from (values
    ('mtt_vehicles'), ('mtt_drivers'), ('mtt_assignments'),
    ('mtt_trips'), ('mtt_expenses'), ('mtt_maintenance'), ('mtt_settlements')
  ) as tables(table_name)
  where to_regclass(format('public.%I', table_name)) is null;

  if missing_tables = 7 then
    raise notice 'Stage 3 gate skipped: this database has none of the legacy Manong Tom Taxi tables';
    return;
  end if;

  if missing_tables > 0 then
    raise exception 'Stage 3 gate: % of the 7 legacy tables are missing, so the schema is partial',
      missing_tables;
  end if;

  -- -------------------------------------------------------------------------
  -- Stage 3 gates. These abort before any constraint is added.
  -- -------------------------------------------------------------------------

  -- Old-APK inserts do not send record_id or local_ref. Without these triggers
  -- the NOT NULL constraints below would reject the old client.
  if (
    select count(*)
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
  ) <> 7 then
    raise exception 'Stage 3 gate: one or more record-id compatibility triggers are missing or disabled';
  end if;

  -- record_id uniqueness is inherited from this index. The old APK upsert also
  -- conflicts on it, so it must exist before the equality constraint is added.
  if (
    select count(distinct t.relname)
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
  ) <> 7 then
    raise exception 'Stage 3 gate: a unique (owner_id, local_ref) index is missing on one or more tables';
  end if;

  select count(*) into bad
  from (
    select id from public.mtt_vehicles
      where owner_id is null or local_ref is null or record_id is null or record_id <> local_ref
    union all
    select id from public.mtt_drivers
      where owner_id is null or local_ref is null or record_id is null or record_id <> local_ref
    union all
    select id from public.mtt_assignments
      where owner_id is null or local_ref is null or record_id is null or record_id <> local_ref
    union all
    select id from public.mtt_trips
      where owner_id is null or local_ref is null or record_id is null or record_id <> local_ref
    union all
    select id from public.mtt_expenses
      where owner_id is null or local_ref is null or record_id is null or record_id <> local_ref
    union all
    select id from public.mtt_maintenance
      where owner_id is null or local_ref is null or record_id is null or record_id <> local_ref
    union all
    select id from public.mtt_settlements
      where owner_id is null or local_ref is null or record_id is null or record_id <> local_ref
  ) bad_ids;

  if bad > 0 then
    raise exception 'Stage 3 gate: % rows have a null owner, local_ref or record_id, or record_id <> local_ref', bad;
  end if;

  -- Composite foreign keys require the child owner and the parent owner to
  -- match. Null child IDs are intentionally allowed.
  if exists (
    select 1
    from public.mtt_assignments a
    left join public.mtt_drivers d
      on d.id = a.driver_id and d.owner_id = a.owner_id
    left join public.mtt_vehicles v
      on v.id = a.vehicle_id and v.owner_id = a.owner_id
    where (a.driver_id is not null and d.id is null)
       or (a.vehicle_id is not null and v.id is null)
  ) then
    raise exception 'Stage 3 gate: mtt_assignments has an orphan or cross-owner driver/vehicle link';
  end if;

  if exists (
    select 1
    from public.mtt_trips t
    left join public.mtt_drivers d
      on d.id = t.driver_id and d.owner_id = t.owner_id
    left join public.mtt_vehicles v
      on v.id = t.vehicle_id and v.owner_id = t.owner_id
    where (t.driver_id is not null and d.id is null)
       or (t.vehicle_id is not null and v.id is null)
  ) then
    raise exception 'Stage 3 gate: mtt_trips has an orphan or cross-owner driver/vehicle link';
  end if;

  if exists (
    select 1
    from public.mtt_expenses e
    left join public.mtt_vehicles v
      on v.id = e.vehicle_id and v.owner_id = e.owner_id
    where e.vehicle_id is not null and v.id is null
  ) then
    raise exception 'Stage 3 gate: mtt_expenses has an orphan or cross-owner vehicle link';
  end if;

  if exists (
    select 1
    from public.mtt_maintenance m
    left join public.mtt_vehicles v
      on v.id = m.vehicle_id and v.owner_id = m.owner_id
    where m.vehicle_id is not null and v.id is null
  ) then
    raise exception 'Stage 3 gate: mtt_maintenance has an orphan or cross-owner vehicle link';
  end if;

  if exists (
    select 1
    from public.mtt_settlements s
    left join public.mtt_drivers d
      on d.id = s.driver_id and d.owner_id = s.owner_id
    where s.driver_id is not null and d.id is null
  ) then
    raise exception 'Stage 3 gate: mtt_settlements has an orphan or cross-owner driver link';
  end if;

  -- -------------------------------------------------------------------------
  -- Stage 3 changes. Everything below runs only when all gates above passed.
  -- -------------------------------------------------------------------------

  -- Record the pre-Stage-3 owner_id nullability so rollback changes only what
  -- Stage 3 actually changed. Re-running Stage 3 preserves the first baseline.
  -- This is migration bookkeeping, not client data. The dedicated mtt_private
  -- schema is not exposed by the Supabase API, and only this table is revoked
  -- here; no schema-wide revoke can affect unrelated objects.
  execute 'create schema if not exists mtt_private';

  execute $ddl$
    create table if not exists mtt_private.mtt_stage3_nullability_baseline (
      table_name text not null,
      column_name text not null,
      was_nullable boolean not null,
      primary key (table_name, column_name)
    )
  $ddl$;

  execute 'revoke all on table mtt_private.mtt_stage3_nullability_baseline from public';

  begin
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute 'revoke all on table mtt_private.mtt_stage3_nullability_baseline from anon';
    end if;

    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute 'revoke all on table mtt_private.mtt_stage3_nullability_baseline from authenticated';
    end if;
  end;

  insert into mtt_private.mtt_stage3_nullability_baseline (table_name, column_name, was_nullable)
  select
    table_name,
    'owner_id',
    is_nullable = 'YES'
  from information_schema.columns
  where table_schema = 'public'
    and table_name in (
      'mtt_vehicles', 'mtt_drivers', 'mtt_assignments',
      'mtt_trips', 'mtt_expenses', 'mtt_maintenance', 'mtt_settlements'
    )
    and column_name = 'owner_id'
  on conflict (table_name, column_name) do nothing;

  -- Canonical IDs and equality with the existing local_ref unique index.
  execute 'alter table public.mtt_vehicles alter column owner_id set not null';
  execute 'alter table public.mtt_drivers alter column owner_id set not null';
  execute 'alter table public.mtt_assignments alter column owner_id set not null';
  execute 'alter table public.mtt_trips alter column owner_id set not null';
  execute 'alter table public.mtt_expenses alter column owner_id set not null';
  execute 'alter table public.mtt_maintenance alter column owner_id set not null';
  execute 'alter table public.mtt_settlements alter column owner_id set not null';

  execute 'alter table public.mtt_vehicles alter column local_ref set not null';
  execute 'alter table public.mtt_drivers alter column local_ref set not null';
  execute 'alter table public.mtt_assignments alter column local_ref set not null';
  execute 'alter table public.mtt_trips alter column local_ref set not null';
  execute 'alter table public.mtt_expenses alter column local_ref set not null';
  execute 'alter table public.mtt_maintenance alter column local_ref set not null';
  execute 'alter table public.mtt_settlements alter column local_ref set not null';

  execute 'alter table public.mtt_vehicles alter column record_id set not null';
  execute 'alter table public.mtt_drivers alter column record_id set not null';
  execute 'alter table public.mtt_assignments alter column record_id set not null';
  execute 'alter table public.mtt_trips alter column record_id set not null';
  execute 'alter table public.mtt_expenses alter column record_id set not null';
  execute 'alter table public.mtt_maintenance alter column record_id set not null';
  execute 'alter table public.mtt_settlements alter column record_id set not null';

  execute 'alter table public.mtt_vehicles
    add constraint mtt_vehicles_record_id_matches_local_ref
    check (record_id = local_ref) not valid';
  execute 'alter table public.mtt_drivers
    add constraint mtt_drivers_record_id_matches_local_ref
    check (record_id = local_ref) not valid';
  execute 'alter table public.mtt_assignments
    add constraint mtt_assignments_record_id_matches_local_ref
    check (record_id = local_ref) not valid';
  execute 'alter table public.mtt_trips
    add constraint mtt_trips_record_id_matches_local_ref
    check (record_id = local_ref) not valid';
  execute 'alter table public.mtt_expenses
    add constraint mtt_expenses_record_id_matches_local_ref
    check (record_id = local_ref) not valid';
  execute 'alter table public.mtt_maintenance
    add constraint mtt_maintenance_record_id_matches_local_ref
    check (record_id = local_ref) not valid';
  execute 'alter table public.mtt_settlements
    add constraint mtt_settlements_record_id_matches_local_ref
    check (record_id = local_ref) not valid';

  execute 'alter table public.mtt_vehicles validate constraint mtt_vehicles_record_id_matches_local_ref';
  execute 'alter table public.mtt_drivers validate constraint mtt_drivers_record_id_matches_local_ref';
  execute 'alter table public.mtt_assignments validate constraint mtt_assignments_record_id_matches_local_ref';
  execute 'alter table public.mtt_trips validate constraint mtt_trips_record_id_matches_local_ref';
  execute 'alter table public.mtt_expenses validate constraint mtt_expenses_record_id_matches_local_ref';
  execute 'alter table public.mtt_maintenance validate constraint mtt_maintenance_record_id_matches_local_ref';
  execute 'alter table public.mtt_settlements validate constraint mtt_settlements_record_id_matches_local_ref';

  -- The parent composite unique keys are required by the owner-consistent FKs.
  -- `id` is already globally unique; this extra key is not a record-ID index.
  execute 'alter table public.mtt_drivers
    add constraint mtt_drivers_owner_id_key unique (owner_id, id)';
  execute 'alter table public.mtt_vehicles
    add constraint mtt_vehicles_owner_id_key unique (owner_id, id)';

  execute 'alter table public.mtt_assignments
    add constraint mtt_assignments_owner_driver_id_fkey
      foreign key (owner_id, driver_id) references public.mtt_drivers(owner_id, id) not valid,
    add constraint mtt_assignments_owner_vehicle_id_fkey
      foreign key (owner_id, vehicle_id) references public.mtt_vehicles(owner_id, id) not valid';

  execute 'alter table public.mtt_trips
    add constraint mtt_trips_owner_driver_id_fkey
      foreign key (owner_id, driver_id) references public.mtt_drivers(owner_id, id) not valid,
    add constraint mtt_trips_owner_vehicle_id_fkey
      foreign key (owner_id, vehicle_id) references public.mtt_vehicles(owner_id, id) not valid';

  execute 'alter table public.mtt_expenses
    add constraint mtt_expenses_owner_vehicle_id_fkey
      foreign key (owner_id, vehicle_id) references public.mtt_vehicles(owner_id, id) not valid';

  execute 'alter table public.mtt_maintenance
    add constraint mtt_maintenance_owner_vehicle_id_fkey
      foreign key (owner_id, vehicle_id) references public.mtt_vehicles(owner_id, id) not valid';

  execute 'alter table public.mtt_settlements
    add constraint mtt_settlements_owner_driver_id_fkey
      foreign key (owner_id, driver_id) references public.mtt_drivers(owner_id, id) not valid';

  execute 'alter table public.mtt_assignments validate constraint mtt_assignments_owner_driver_id_fkey';
  execute 'alter table public.mtt_assignments validate constraint mtt_assignments_owner_vehicle_id_fkey';
  execute 'alter table public.mtt_trips validate constraint mtt_trips_owner_driver_id_fkey';
  execute 'alter table public.mtt_trips validate constraint mtt_trips_owner_vehicle_id_fkey';
  execute 'alter table public.mtt_expenses validate constraint mtt_expenses_owner_vehicle_id_fkey';
  execute 'alter table public.mtt_maintenance validate constraint mtt_maintenance_owner_vehicle_id_fkey';
  execute 'alter table public.mtt_settlements validate constraint mtt_settlements_owner_driver_id_fkey';
end;
$stage3$;

commit;
