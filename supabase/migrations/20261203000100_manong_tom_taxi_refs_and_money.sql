-- Manong Tom Taxi: canonical IDs and integer centavos.
--
-- Additive only. Legacy id, amount/cost/percentage columns stay in place so a
-- sideloaded old APK can keep reading and writing them.
--
-- Apply this before installing a client build that sends record_id or centavos.
-- Stage 3 constraints and retirement are intentionally not part of this migration.
--
-- A fresh Supabase preview branch applies the migrations to an empty database
-- that has none of the legacy tables. All seven tables must be present for this
-- additive migration to mean anything, so a database without them skips this
-- file and a database with only some of them fails loudly. Every statement is
-- unchanged when the tables exist.

begin;

do $stage1$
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
    raise notice 'Stage 1 gate skipped: this database has none of the legacy Manong Tom Taxi tables';
    return;
  end if;

  if missing_tables > 0 then
    raise exception 'Stage 1 gate: % of the 7 legacy tables are missing, so the schema is partial',
      missing_tables;
  end if;

  -- Treat the existing sync key as the canonical record ID. `id` is still kept,
  -- so old APKs can continue to use `local_ref`-as-id without a second random ID.
  execute 'alter table public.mtt_vehicles
    add column if not exists local_ref text,
    add column if not exists record_id text';
  execute 'alter table public.mtt_drivers
    add column if not exists local_ref text,
    add column if not exists record_id text';
  execute 'alter table public.mtt_assignments
    add column if not exists local_ref text,
    add column if not exists record_id text,
    add column if not exists amount_centavos bigint,
    add column if not exists driver_share_bp integer';
  execute 'alter table public.mtt_trips
    add column if not exists local_ref text,
    add column if not exists record_id text,
    add column if not exists collection_centavos bigint';
  execute 'alter table public.mtt_expenses
    add column if not exists local_ref text,
    add column if not exists record_id text,
    add column if not exists amount_centavos bigint';
  execute 'alter table public.mtt_maintenance
    add column if not exists local_ref text,
    add column if not exists record_id text,
    add column if not exists cost_centavos bigint';
  execute 'alter table public.mtt_settlements
    add column if not exists local_ref text,
    add column if not exists record_id text,
    add column if not exists amount_paid_centavos bigint';

  execute $ddl$
create or replace function public.mtt_try_centavos(raw text)
returns bigint
language plpgsql
immutable
set search_path = public
as $$
declare
  cleaned text;
  value numeric;
begin
  if raw is null or btrim(raw) = '' then
    return null;
  end if;
  cleaned := regexp_replace(raw, '[^0-9.-]', '', 'g');
  if cleaned !~ '^-?[0-9]+(\.[0-9]+)?$' then
    return null;
  end if;
  value := cleaned::numeric;
  if value < 0 or value > 999999999999.99 then
    return null;
  end if;
  return round(value * 100)::bigint;
exception
  when others then
    return null;
end;
$$
  $ddl$;

  execute $ddl$
create or replace function public.mtt_try_basis_points(raw text)
returns integer
language plpgsql
immutable
set search_path = public
as $$
declare
  cleaned text;
  value numeric;
begin
  if raw is null or btrim(raw) = '' then
    return null;
  end if;
  cleaned := regexp_replace(raw, '[^0-9.]', '', 'g');
  if cleaned !~ '^[0-9]+(\.[0-9]+)?$' then
    return null;
  end if;
  value := cleaned::numeric;
  if value < 0 or value > 100 then
    return null;
  end if;
  return round(value * 100)::integer;
exception
  when others then
    return null;
end;
$$
  $ddl$;

  -- Backfill canonical IDs from the existing local sync key.
  execute 'update public.mtt_vehicles set local_ref = id::text where local_ref is null';
  execute 'update public.mtt_drivers set local_ref = id::text where local_ref is null';
  execute 'update public.mtt_assignments set local_ref = id::text where local_ref is null';
  execute 'update public.mtt_trips set local_ref = id::text where local_ref is null';
  execute 'update public.mtt_expenses set local_ref = id::text where local_ref is null';
  execute 'update public.mtt_maintenance set local_ref = id::text where local_ref is null';
  execute 'update public.mtt_settlements set local_ref = id::text where local_ref is null';

  execute 'update public.mtt_vehicles set record_id = local_ref where record_id is null';
  execute 'update public.mtt_drivers set record_id = local_ref where record_id is null';
  execute 'update public.mtt_assignments set record_id = local_ref where record_id is null';
  execute 'update public.mtt_trips set record_id = local_ref where record_id is null';
  execute 'update public.mtt_expenses set record_id = local_ref where record_id is null';
  execute 'update public.mtt_maintenance set record_id = local_ref where record_id is null';
  execute 'update public.mtt_settlements set record_id = local_ref where record_id is null';

  -- Fill IDs for rows created by an old APK, which sends neither new column.
  execute $ddl$
create or replace function public.mtt_fill_record_ids()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.local_ref is null then
    new.local_ref := new.id::text;
  end if;
  if new.record_id is null then
    new.record_id := new.local_ref;
  end if;
  return new;
end;
$$
  $ddl$;

  -- Backfill integer-centavo money from the legacy numeric columns.
  execute 'update public.mtt_assignments
    set amount_centavos = public.mtt_try_centavos(amount_php::text)
    where amount_centavos is null
      and amount_php is not null
      and public.mtt_try_centavos(amount_php::text) is not null';

  execute 'update public.mtt_assignments
    set driver_share_bp = public.mtt_try_basis_points(driver_share_percent::text)
    where driver_share_bp is null
      and driver_share_percent is not null
      and public.mtt_try_basis_points(driver_share_percent::text) is not null';

  execute 'update public.mtt_trips
    set collection_centavos = public.mtt_try_centavos(collection_php::text)
    where collection_centavos is null
      and collection_php is not null
      and public.mtt_try_centavos(collection_php::text) is not null';

  execute 'update public.mtt_expenses
    set amount_centavos = public.mtt_try_centavos(amount_php::text)
    where amount_centavos is null
      and amount_php is not null
      and public.mtt_try_centavos(amount_php::text) is not null';

  execute 'update public.mtt_maintenance
    set cost_centavos = public.mtt_try_centavos(cost_php::text)
    where cost_centavos is null
      and cost_php is not null
      and public.mtt_try_centavos(cost_php::text) is not null';

  execute 'update public.mtt_settlements
    set amount_paid_centavos = public.mtt_try_centavos(amount_paid_php::text)
    where amount_paid_centavos is null
      and amount_paid_php is not null
      and public.mtt_try_centavos(amount_paid_php::text) is not null';

  -- Compatibility functions. An old APK changes only the legacy column; a new
  -- client changes only the canonical column. Whichever changes wins, and the
  -- other is derived from it. Invalid legacy money stays as entered and leaves
  -- the new column null for validation later, rather than rejecting the old
  -- client's save.
  execute $ddl$
create or replace function public.mtt_sync_money_pair()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  legacy_col text := tg_argv[0];
  canonical_col text := tg_argv[1];
  legacy_value text := to_jsonb(new) ->> legacy_col;
  canonical_value bigint := nullif(to_jsonb(new) ->> canonical_col, '')::bigint;
begin
  if tg_op = 'INSERT' then
    if canonical_value is null then
      new := jsonb_populate_record(new, jsonb_build_object(
        canonical_col,
        public.mtt_try_centavos(legacy_value)
      ));
    end if;
    if legacy_value is null and canonical_value is not null then
      new := jsonb_populate_record(new, jsonb_build_object(
        legacy_col,
        canonical_value / 100.0
      ));
    end if;
    return new;
  end if;

  if legacy_value is distinct from (to_jsonb(old) ->> legacy_col) then
    new := jsonb_populate_record(new, jsonb_build_object(
      canonical_col,
      public.mtt_try_centavos(legacy_value)
    ));
  elsif canonical_value is distinct from nullif(to_jsonb(old) ->> canonical_col, '')::bigint then
    new := jsonb_populate_record(new, jsonb_build_object(
      legacy_col,
      canonical_value / 100.0
    ));
  end if;
  return new;
end;
$$
  $ddl$;

  execute $ddl$
create or replace function public.mtt_sync_percent_pair()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  legacy_col text := tg_argv[0];
  canonical_col text := tg_argv[1];
  legacy_value text := to_jsonb(new) ->> legacy_col;
  canonical_value integer := nullif(to_jsonb(new) ->> canonical_col, '')::integer;
begin
  if tg_op = 'INSERT' then
    if canonical_value is null then
      new := jsonb_populate_record(new, jsonb_build_object(
        canonical_col,
        public.mtt_try_basis_points(legacy_value)
      ));
    end if;
    if legacy_value is null and canonical_value is not null then
      new := jsonb_populate_record(new, jsonb_build_object(
        legacy_col,
        canonical_value / 100.0
      ));
    end if;
    return new;
  end if;

  if legacy_value is distinct from (to_jsonb(old) ->> legacy_col) then
    new := jsonb_populate_record(new, jsonb_build_object(
      canonical_col,
      public.mtt_try_basis_points(legacy_value)
    ));
  elsif canonical_value is distinct from nullif(to_jsonb(old) ->> canonical_col, '')::integer then
    new := jsonb_populate_record(new, jsonb_build_object(
      legacy_col,
      canonical_value / 100.0
    ));
  end if;
  return new;
end;
$$
  $ddl$;

  execute 'drop trigger if exists mtt_vehicles_fill_record_ids on public.mtt_vehicles';
  execute 'create trigger mtt_vehicles_fill_record_ids
    before insert on public.mtt_vehicles
    for each row execute function public.mtt_fill_record_ids()';

  execute 'drop trigger if exists mtt_drivers_fill_record_ids on public.mtt_drivers';
  execute 'create trigger mtt_drivers_fill_record_ids
    before insert on public.mtt_drivers
    for each row execute function public.mtt_fill_record_ids()';

  execute 'drop trigger if exists mtt_assignments_fill_record_ids on public.mtt_assignments';
  execute 'create trigger mtt_assignments_fill_record_ids
    before insert on public.mtt_assignments
    for each row execute function public.mtt_fill_record_ids()';

  execute 'drop trigger if exists mtt_trips_fill_record_ids on public.mtt_trips';
  execute 'create trigger mtt_trips_fill_record_ids
    before insert on public.mtt_trips
    for each row execute function public.mtt_fill_record_ids()';

  execute 'drop trigger if exists mtt_expenses_fill_record_ids on public.mtt_expenses';
  execute 'create trigger mtt_expenses_fill_record_ids
    before insert on public.mtt_expenses
    for each row execute function public.mtt_fill_record_ids()';

  execute 'drop trigger if exists mtt_maintenance_fill_record_ids on public.mtt_maintenance';
  execute 'create trigger mtt_maintenance_fill_record_ids
    before insert on public.mtt_maintenance
    for each row execute function public.mtt_fill_record_ids()';

  execute 'drop trigger if exists mtt_settlements_fill_record_ids on public.mtt_settlements';
  execute 'create trigger mtt_settlements_fill_record_ids
    before insert on public.mtt_settlements
    for each row execute function public.mtt_fill_record_ids()';

  execute 'drop trigger if exists mtt_assignments_sync_amount on public.mtt_assignments';
  execute 'create trigger mtt_assignments_sync_amount
    before insert or update on public.mtt_assignments
    for each row execute function public.mtt_sync_money_pair(''amount_php'', ''amount_centavos'')';

  execute 'drop trigger if exists mtt_assignments_sync_share on public.mtt_assignments';
  execute 'create trigger mtt_assignments_sync_share
    before insert or update on public.mtt_assignments
    for each row execute function public.mtt_sync_percent_pair(''driver_share_percent'', ''driver_share_bp'')';

  execute 'drop trigger if exists mtt_trips_sync_collection on public.mtt_trips';
  execute 'create trigger mtt_trips_sync_collection
    before insert or update on public.mtt_trips
    for each row execute function public.mtt_sync_money_pair(''collection_php'', ''collection_centavos'')';

  execute 'drop trigger if exists mtt_expenses_sync_amount on public.mtt_expenses';
  execute 'create trigger mtt_expenses_sync_amount
    before insert or update on public.mtt_expenses
    for each row execute function public.mtt_sync_money_pair(''amount_php'', ''amount_centavos'')';

  execute 'drop trigger if exists mtt_maintenance_sync_cost on public.mtt_maintenance';
  execute 'create trigger mtt_maintenance_sync_cost
    before insert or update on public.mtt_maintenance
    for each row execute function public.mtt_sync_money_pair(''cost_php'', ''cost_centavos'')';

  execute 'drop trigger if exists mtt_settlements_sync_paid on public.mtt_settlements';
  execute 'create trigger mtt_settlements_sync_paid
    before insert or update on public.mtt_settlements
    for each row execute function public.mtt_sync_money_pair(''amount_paid_php'', ''amount_paid_centavos'')';
end;
$stage1$;

commit;
