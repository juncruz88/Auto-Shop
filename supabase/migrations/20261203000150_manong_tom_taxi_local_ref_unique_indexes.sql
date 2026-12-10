-- Manong Tom Taxi Stage 2: unique (owner_id, local_ref) indexes.
--
-- These are the indexes the old APK uses for its upsert and the indexes
-- Stage 3 relies on for unique record IDs. This migration is additive.
--
-- It fails before creating anything if duplicate owner/local-ref pairs exist.
-- A table that is not deployed in this database is skipped: a fresh Supabase
-- preview branch applies the migrations to an empty database, and a table that
-- does not exist has nothing to index.

begin;

do $$
declare
  duplicate_table text;
  duplicate_groups bigint;
begin
  for duplicate_table in
    select table_name from (values
      ('mtt_vehicles'), ('mtt_drivers'), ('mtt_assignments'),
      ('mtt_trips'), ('mtt_expenses'), ('mtt_maintenance'), ('mtt_settlements')
    ) as tables(table_name)
  loop
    if to_regclass(format('public.%I', duplicate_table)) is null then
      raise notice 'Stage 2 gate skipped: public.%I is not deployed in this database', duplicate_table;
      continue;
    end if;

    execute format(
      'select count(*) from (
         select 1 from public.%I
         where owner_id is not null and local_ref is not null
         group by owner_id, local_ref
         having count(*) > 1
       ) duplicates',
      duplicate_table
    ) into duplicate_groups;

    if duplicate_groups > 0 then
      raise exception
        'Stage 2 gate: % has % duplicate (owner_id, local_ref) groups',
        duplicate_table, duplicate_groups;
    end if;
  end loop;
end;
$$;

do $$
declare
  spec record;
begin
  for spec in
    select * from (values
      ('mtt_vehicles', 'mtt_vehicles_owner_local_ref_key'),
      ('mtt_drivers', 'mtt_drivers_owner_local_ref_key'),
      ('mtt_assignments', 'mtt_assignments_owner_local_ref_key'),
      ('mtt_trips', 'mtt_trips_owner_local_ref_key'),
      ('mtt_expenses', 'mtt_expenses_owner_local_ref_key'),
      ('mtt_maintenance', 'mtt_maintenance_owner_local_ref_key'),
      ('mtt_settlements', 'mtt_settlements_owner_local_ref_key')
    ) as indexes(table_name, index_name)
  loop
    if to_regclass(format('public.%I', spec.table_name)) is null then
      raise notice 'Stage 2 gate skipped: public.%I is not deployed in this database', spec.table_name;
      continue;
    end if;

    if not exists (
      select 1
      from pg_index i
      join pg_class t on t.oid = i.indrelid
      join pg_namespace n on n.oid = t.relnamespace
      where n.nspname = 'public'
        and t.relname = spec.table_name
        and i.indisunique
        and i.indisvalid
        and i.indisready
        and i.indpred is null
        and i.indnkeyatts = 2
        and i.indnatts = 2
        and pg_get_indexdef(i.indexrelid) ilike '%(owner_id, local_ref)%'
    ) then
      if to_regclass(format('public.%I', spec.index_name)) is not null then
        raise exception
          'Stage 2 gate: index name % already exists but is not a valid non-partial two-column unique (owner_id, local_ref) index',
          spec.index_name;
      end if;

      execute format(
        'create unique index %I on public.%I (owner_id, local_ref)',
        spec.index_name, spec.table_name
      );
    end if;
  end loop;
end;
$$;

commit;
