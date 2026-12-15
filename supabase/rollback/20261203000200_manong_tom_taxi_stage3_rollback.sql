-- Manong Tom Taxi Stage 3 rollback.
--
-- Removes only the constraints added by Stage 3. It keeps Stage 1, the
-- compatibility triggers, the legacy columns and the old APK's unique
-- (owner_id, local_ref) indexes.
--
-- owner_id is made nullable again only for tables where Stage 3 recorded that
-- it was nullable before Stage 3. local_ref and record_id were nullable after
-- Stage 1, so Stage 3's NOT NULL constraints are always removed here.

begin;

-- Restore only the owner_id nullability that Stage 3 actually changed.
do $$
declare
  target_table text;
begin
  if to_regclass('mtt_private.mtt_stage3_nullability_baseline') is not null then
    for target_table in
      select table_name
      from mtt_private.mtt_stage3_nullability_baseline
      where column_name = 'owner_id' and was_nullable
      order by table_name
    loop
      execute format(
        'alter table public.%I alter column owner_id drop not null',
        target_table
      );
    end loop;
  end if;
end;
$$;

alter table public.mtt_vehicles alter column local_ref drop not null;
alter table public.mtt_drivers alter column local_ref drop not null;
alter table public.mtt_assignments alter column local_ref drop not null;
alter table public.mtt_trips alter column local_ref drop not null;
alter table public.mtt_expenses alter column local_ref drop not null;
alter table public.mtt_maintenance alter column local_ref drop not null;
alter table public.mtt_settlements alter column local_ref drop not null;

alter table public.mtt_vehicles alter column record_id drop not null;
alter table public.mtt_drivers alter column record_id drop not null;
alter table public.mtt_assignments alter column record_id drop not null;
alter table public.mtt_trips alter column record_id drop not null;
alter table public.mtt_expenses alter column record_id drop not null;
alter table public.mtt_maintenance alter column record_id drop not null;
alter table public.mtt_settlements alter column record_id drop not null;

-- Composite owner/parent foreign keys first, then their parent unique keys.
alter table public.mtt_assignments
  drop constraint if exists mtt_assignments_owner_driver_id_fkey,
  drop constraint if exists mtt_assignments_owner_vehicle_id_fkey;
alter table public.mtt_trips
  drop constraint if exists mtt_trips_owner_driver_id_fkey,
  drop constraint if exists mtt_trips_owner_vehicle_id_fkey;
alter table public.mtt_expenses
  drop constraint if exists mtt_expenses_owner_vehicle_id_fkey;
alter table public.mtt_maintenance
  drop constraint if exists mtt_maintenance_owner_vehicle_id_fkey;
alter table public.mtt_settlements
  drop constraint if exists mtt_settlements_owner_driver_id_fkey;

alter table public.mtt_vehicles
  drop constraint if exists mtt_vehicles_record_id_matches_local_ref;
alter table public.mtt_drivers
  drop constraint if exists mtt_drivers_record_id_matches_local_ref;
alter table public.mtt_assignments
  drop constraint if exists mtt_assignments_record_id_matches_local_ref;
alter table public.mtt_trips
  drop constraint if exists mtt_trips_record_id_matches_local_ref;
alter table public.mtt_expenses
  drop constraint if exists mtt_expenses_record_id_matches_local_ref;
alter table public.mtt_maintenance
  drop constraint if exists mtt_maintenance_record_id_matches_local_ref;
alter table public.mtt_settlements
  drop constraint if exists mtt_settlements_record_id_matches_local_ref;

alter table public.mtt_drivers
  drop constraint if exists mtt_drivers_owner_id_key;
alter table public.mtt_vehicles
  drop constraint if exists mtt_vehicles_owner_id_key;

-- The baseline has served its purpose; a later Stage 3 re-apply records it again.
drop table if exists mtt_private.mtt_stage3_nullability_baseline;

commit;
