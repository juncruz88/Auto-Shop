import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

const migrationSql = readFileSync(
  new URL('../supabase/migrations/20261203000100_manong_tom_taxi_refs_and_money.sql', import.meta.url),
  'utf8',
);
const stage2Sql = readFileSync(
  new URL('../supabase/migrations/20261203000150_manong_tom_taxi_local_ref_unique_indexes.sql', import.meta.url),
  'utf8',
);
const stage3Sql = readFileSync(
  new URL('../supabase/migrations/20261203000200_manong_tom_taxi_stage3_constraints.sql', import.meta.url),
  'utf8',
);
const stage4Sql = readFileSync(
  new URL('../supabase/migrations/20261203000300_manong_tom_taxi_stage4_retirement_gate.sql', import.meta.url),
  'utf8',
);
const stage3RollbackSql = readFileSync(
  new URL('../supabase/rollback/20261203000200_manong_tom_taxi_stage3_rollback.sql', import.meta.url),
  'utf8',
);
const readinessGuardSql = readFileSync(
  new URL('../supabase/checks/20261203000300_manong_tom_taxi_stage4_readiness_guard.sql', import.meta.url),
  'utf8',
);

const ids = {
  owner: '00000000-0000-0000-0000-000000000001',
  vehicle: '00000000-0000-0000-0000-000000000002',
  driver: '00000000-0000-0000-0000-000000000003',
  assignment: '00000000-0000-0000-0000-000000000004',
  trip: '00000000-0000-0000-0000-000000000005',
  expense: '00000000-0000-0000-0000-000000000006',
  maintenance: '00000000-0000-0000-0000-000000000007',
  settlement: '00000000-0000-0000-0000-000000000008',
  oldAssignment: '00000000-0000-0000-0000-000000000009',
};

const fixtureSql = `
create table public.mtt_vehicles (
  id uuid primary key,
  owner_id uuid not null,
  vehicle_type text not null,
  plate_number text not null,
  make_model text,
  seating_capacity integer,
  status text,
  created_at timestamptz not null default now()
);
create table public.mtt_drivers (
  id uuid primary key,
  owner_id uuid not null,
  full_name text not null,
  mobile_number text,
  license_number text,
  status text,
  notes text,
  created_at timestamptz not null default now()
);
create table public.mtt_assignments (
  id uuid primary key,
  owner_id uuid not null,
  driver_id uuid,
  vehicle_id uuid,
  payment_arrangement text not null,
  amount_php numeric(12,2) not null,
  driver_share_percent numeric(5,2),
  start_date date,
  agreement_details text,
  created_at timestamptz not null default now()
);
create table public.mtt_trips (
  id uuid primary key,
  owner_id uuid not null,
  driver_id uuid,
  vehicle_id uuid,
  trip_date date not null,
  collection_php numeric(12,2) not null,
  notes text,
  created_at timestamptz not null default now()
);
create table public.mtt_expenses (
  id uuid primary key,
  owner_id uuid not null,
  vehicle_id uuid,
  expense_date date not null,
  category text,
  amount_php numeric(12,2) not null,
  details text,
  created_at timestamptz not null default now()
);
create table public.mtt_maintenance (
  id uuid primary key,
  owner_id uuid not null,
  vehicle_id uuid,
  service_date date not null,
  service_performed text,
  cost_php numeric(12,2) not null,
  next_service_date date,
  notes text,
  created_at timestamptz not null default now()
);
create table public.mtt_settlements (
  id uuid primary key,
  owner_id uuid not null,
  driver_id uuid,
  payment_date date not null,
  amount_paid_php numeric(12,2) not null,
  payment_method text,
  reference_number text,
  notes text,
  created_at timestamptz not null default now()
);

insert into public.mtt_vehicles (id, owner_id, vehicle_type, plate_number)
values ('${ids.vehicle}', '${ids.owner}', 'Taxi', 'ABC 123');
insert into public.mtt_drivers (id, owner_id, full_name)
values ('${ids.driver}', '${ids.owner}', 'Ana');
insert into public.mtt_assignments
  (id, owner_id, driver_id, vehicle_id, payment_arrangement, amount_php, driver_share_percent, start_date)
values
  ('${ids.assignment}', '${ids.owner}', '${ids.driver}', '${ids.vehicle}', 'Percentage sharing', 1000.50, 30, '2026-12-01');
insert into public.mtt_trips
  (id, owner_id, driver_id, vehicle_id, trip_date, collection_php)
values
  ('${ids.trip}', '${ids.owner}', '${ids.driver}', '${ids.vehicle}', '2026-12-01', 250.75);
insert into public.mtt_expenses
  (id, owner_id, vehicle_id, expense_date, category, amount_php)
values
  ('${ids.expense}', '${ids.owner}', '${ids.vehicle}', '2026-12-01', 'Fuel', 100.00);
insert into public.mtt_maintenance
  (id, owner_id, vehicle_id, service_date, service_performed, cost_php)
values
  ('${ids.maintenance}', '${ids.owner}', '${ids.vehicle}', '2026-12-01', 'Oil change', 50.25);
insert into public.mtt_settlements
  (id, owner_id, driver_id, payment_date, amount_paid_php)
values
  ('${ids.settlement}', '${ids.owner}', '${ids.driver}', '2026-12-02', 200.10);
`;

async function disposableDatabase() {
  const db = new PGlite();
  await db.exec(fixtureSql);
  await db.exec(migrationSql);
  await db.exec(stage2Sql);
  await db.exec(stage3Sql);
  await db.exec(stage4Sql);
  return db;
}

async function oneRow(db, sql) {
  const { rows } = await db.query(sql);
  return rows[0];
}

const wrongUniqueIndexes = [
  { kind: 'partial', label: 'a partial' },
  { kind: 'extra-column', label: 'an extra-column' },
  { kind: 'invalid', label: 'an invalid' },
];

async function databaseWithWrongUniqueIndex(kind) {
  const db = new PGlite();
  await db.exec(fixtureSql);
  await db.exec(migrationSql);
  await db.exec(stage2Sql);
  await db.exec('drop index public.mtt_assignments_owner_local_ref_key');

  if (kind === 'partial') {
    await db.exec(`
      create unique index mtt_assignments_owner_local_ref_key
        on public.mtt_assignments (owner_id, local_ref)
        where local_ref is not null
    `);
  } else if (kind === 'extra-column') {
    await db.exec(`
      create unique index mtt_assignments_owner_local_ref_key
        on public.mtt_assignments (owner_id, local_ref, id)
    `);
  } else if (kind === 'invalid') {
    await db.exec(`
      create unique index mtt_assignments_owner_local_ref_key
        on public.mtt_assignments (owner_id, local_ref)
    `);
    await db.exec(`
      update pg_index set indisvalid = false
      where indexrelid = 'public.mtt_assignments_owner_local_ref_key'::regclass
    `);
  } else {
    throw new Error(`Unknown wrong-index kind: ${kind}`);
  }

  return db;
}

describe('Manong Tom Taxi Supabase migration', () => {
  it('applies every stage without creating anything on an empty database', async () => {
    const db = new PGlite();
    try {
      await db.exec(migrationSql);
      await db.exec(stage2Sql);
      await db.exec(stage3Sql);
      await db.exec(stage4Sql);

      const leftovers = await oneRow(db, `
        select
          to_regclass('public.mtt_vehicles')::text as vehicles,
          to_regclass('mtt_private.mtt_stage3_nullability_baseline')::text as baseline,
          to_regclass('mtt_private.mtt_stage4_retirement_readiness')::text as readiness,
          to_regprocedure('public.mtt_try_centavos(text)')::text as helper
      `);
      expect(leftovers).toEqual({
        vehicles: null,
        baseline: null,
        readiness: null,
        helper: null,
      });
    } finally {
      await db.close();
    }
  });

  it('fails Stage 1 on a partial schema instead of skipping it', async () => {
    const db = new PGlite();
    try {
      await db.exec(`
        create table public.mtt_vehicles (id uuid primary key, owner_id uuid);
        create table public.mtt_drivers (id uuid primary key, owner_id uuid);
        create table public.mtt_assignments (id uuid primary key, owner_id uuid);
      `);

      await expect(db.exec(migrationSql)).rejects.toThrow(
        /Stage 1 gate: 4 of the 7 legacy tables are missing/,
      );
    } finally {
      await db.close();
    }
  });

  it('runs on a disposable Postgres and backfills existing rows', async () => {
    const db = await disposableDatabase();
    try {
      const assignment = await oneRow(db, `
        select local_ref, record_id, amount_centavos::text as centavos, driver_share_bp
        from public.mtt_assignments
        where id = '${ids.assignment}'
      `);
      expect(assignment).toMatchObject({
        local_ref: ids.assignment,
        record_id: ids.assignment,
        centavos: '100050',
        driver_share_bp: 3000,
      });

      const trip = await oneRow(db, `
        select collection_centavos::text as centavos
        from public.mtt_trips where id = '${ids.trip}'
      `);
      expect(trip.centavos).toBe('25075');

      const expense = await oneRow(db, `
        select amount_centavos::text as centavos
        from public.mtt_expenses where id = '${ids.expense}'
      `);
      expect(expense.centavos).toBe('10000');

      const maintenance = await oneRow(db, `
        select cost_centavos::text as centavos
        from public.mtt_maintenance where id = '${ids.maintenance}'
      `);
      expect(maintenance.centavos).toBe('5025');

      const settlement = await oneRow(db, `
        select amount_paid_centavos::text as centavos
        from public.mtt_settlements where id = '${ids.settlement}'
      `);
      expect(settlement.centavos).toBe('20010');
    } finally {
      await db.close();
    }
  });

  it('keeps an old APK and a canonical client in agreement', async () => {
    const db = await disposableDatabase();
    try {
      await db.exec(`
        insert into public.mtt_assignments
          (id, owner_id, driver_id, vehicle_id, payment_arrangement, amount_php, driver_share_percent, start_date)
        values
          ('${ids.oldAssignment}', '${ids.owner}', '${ids.driver}', '${ids.vehicle}', 'Daily boundary', 200.25, 0, '2026-12-03')
      `);

      let row = await oneRow(db, `
        select local_ref, record_id, amount_centavos::text as centavos, driver_share_bp
        from public.mtt_assignments where id = '${ids.oldAssignment}'
      `);
      expect(row).toMatchObject({
        local_ref: ids.oldAssignment,
        record_id: ids.oldAssignment,
        centavos: '20025',
        driver_share_bp: 0,
      });

      await db.exec(`
        update public.mtt_assignments
        set amount_php = 300.10, driver_share_percent = 40
        where id = '${ids.oldAssignment}'
      `);
      row = await oneRow(db, `
        select amount_centavos::text as centavos, driver_share_bp
        from public.mtt_assignments where id = '${ids.oldAssignment}'
      `);
      expect(row).toMatchObject({ centavos: '30010', driver_share_bp: 4000 });

      await db.exec(`
        update public.mtt_assignments
        set amount_centavos = 35025, driver_share_bp = 5000
        where id = '${ids.oldAssignment}'
      `);
      row = await oneRow(db, `
        select amount_php::text as amount, driver_share_percent::text as percent
        from public.mtt_assignments where id = '${ids.oldAssignment}'
      `);
      expect(Number(row.amount)).toBe(350.25);
      expect(Number(row.percent)).toBe(50);
    } finally {
      await db.close();
    }
  });

  it('enforces canonical IDs without adding a second record_id index', async () => {
    const db = await disposableDatabase();
    try {
      const indexes = await db.query(`
        select indexname from pg_indexes
        where schemaname = 'public' and indexname like '%owner_record_id%'
      `);
      expect(indexes.rows).toHaveLength(0);

      const checks = await oneRow(db, `
        select count(*) filter (where convalidated)::int as validated
        from pg_constraint
        where conname like 'mtt_%_record_id_matches_local_ref' and contype = 'c'
      `);
      expect(checks.validated).toBe(7);

      await expect(db.exec(`
        update public.mtt_assignments
        set record_id = 'different-id'
        where id = '${ids.assignment}'
      `)).rejects.toThrow();

      const gates = await db.query(`
        select gate, ready from mtt_private.mtt_stage4_retirement_readiness
      `);
      expect(Object.fromEntries(gates.rows.map((row) => [row.gate, row.ready]))).toEqual({
        canonical_ids: true,
        local_ref_unique: true,
        canonical_id_index: true,
        compatibility_triggers: true,
        record_id_checks: true,
        owner_foreign_keys: true,
        legacy_columns: true,
      });
    } finally {
      await db.close();
    }
  });

  it('enforces owner-consistent foreign keys but allows an old unlinked trip', async () => {
    const db = await disposableDatabase();
    try {
      const otherOwner = '00000000-0000-0000-0000-000000000011';
      const otherVehicle = '00000000-0000-0000-0000-000000000012';
      const unlinkedTrip = '00000000-0000-0000-0000-000000000013';

      await db.exec(`
        insert into public.mtt_vehicles (id, owner_id, vehicle_type, plate_number)
        values ('${otherVehicle}', '${otherOwner}', 'Taxi', 'OTHER 456')
      `);

      await expect(db.exec(`
        insert into public.mtt_trips
          (id, owner_id, driver_id, vehicle_id, trip_date, collection_php)
        values
          ('00000000-0000-0000-0000-000000000014', '${ids.owner}', '${ids.driver}', '${otherVehicle}', '2026-12-04', 10.00)
      `)).rejects.toThrow();

      await db.exec(`
        insert into public.mtt_trips
          (id, owner_id, driver_id, vehicle_id, trip_date, collection_php)
        values
          ('${unlinkedTrip}', '${ids.owner}', null, null, '2026-12-04', 10.00)
      `);

      const nullable = await oneRow(db, `
        select is_nullable
        from information_schema.columns
        where table_schema = 'public' and table_name = 'mtt_trips' and column_name = 'driver_id'
      `);
      expect(nullable.is_nullable).toBe('YES');

      const fks = await oneRow(db, `
        select count(*) filter (where convalidated)::int as validated
        from pg_constraint
        where conname like '%_owner_%_id_fkey' and contype = 'f'
      `);
      expect(fks.validated).toBe(7);
    } finally {
      await db.close();
    }
  });

  it('lets the old APK upsert on (owner_id, local_ref) after Stage 3', async () => {
    const db = await disposableDatabase();
    try {
      await db.exec(`
        insert into public.mtt_assignments
          (id, owner_id, local_ref, driver_id, vehicle_id, payment_arrangement, amount_php, driver_share_percent, start_date)
        values
          ('00000000-0000-0000-0000-000000000020', '${ids.owner}', 'apk-upsert', '${ids.driver}', '${ids.vehicle}', 'Daily boundary', 100.05, 30, '2026-12-03')
        on conflict (owner_id, local_ref) do update
          set amount_php = excluded.amount_php,
              driver_share_percent = excluded.driver_share_percent
      `);

      await db.exec(`
        insert into public.mtt_assignments
          (id, owner_id, local_ref, driver_id, vehicle_id, payment_arrangement, amount_php, driver_share_percent, start_date)
        values
          ('00000000-0000-0000-0000-000000000021', '${ids.owner}', 'apk-upsert', '${ids.driver}', '${ids.vehicle}', 'Daily boundary', 250.50, 40, '2026-12-03')
        on conflict (owner_id, local_ref) do update
          set amount_php = excluded.amount_php,
              driver_share_percent = excluded.driver_share_percent
      `);

      const rows = await db.query(`
        select id, local_ref, record_id, amount_centavos::text as centavos, driver_share_bp
        from public.mtt_assignments where owner_id = '${ids.owner}' and local_ref = 'apk-upsert'
      `);
      expect(rows.rows).toHaveLength(1);
      expect(rows.rows[0]).toMatchObject({
        id: '00000000-0000-0000-0000-000000000020',
        local_ref: 'apk-upsert',
        record_id: 'apk-upsert',
        centavos: '25050',
        driver_share_bp: 4000,
      });
    } finally {
      await db.close();
    }
  });

  it('rolls Stage 3 back with only its own NOT NULL changes', async () => {
    const db = new PGlite();
    try {
      await db.exec(fixtureSql);
      await db.exec(migrationSql);
      await db.exec(stage2Sql);

      // Simulate a pre-Stage-3 schema whose assignment owner_id was nullable.
      await db.exec(`
        alter table public.mtt_assignments alter column owner_id drop not null
      `);
      await db.exec(stage3Sql);

      expect((await oneRow(db, `
        select is_nullable from information_schema.columns
        where table_schema = 'public' and table_name = 'mtt_assignments' and column_name = 'owner_id'
      `)).is_nullable).toBe('NO');

      await db.exec(stage3RollbackSql);

      const assignmentOwner = await oneRow(db, `
        select is_nullable from information_schema.columns
        where table_schema = 'public' and table_name = 'mtt_assignments' and column_name = 'owner_id'
      `);
      const tripOwner = await oneRow(db, `
        select is_nullable from information_schema.columns
        where table_schema = 'public' and table_name = 'mtt_trips' and column_name = 'owner_id'
      `);
      expect(assignmentOwner.is_nullable).toBe('YES');
      expect(tripOwner.is_nullable).toBe('NO');

      const canonicalColumns = await oneRow(db, `
        select
          count(*) filter (where is_nullable = 'YES')::int as nullable
        from information_schema.columns
        where table_schema = 'public'
          and table_name like 'mtt_%'
          and column_name in ('local_ref', 'record_id')
      `);
      expect(canonicalColumns.nullable).toBe(14);

      const constraints = await oneRow(db, `
        select
          count(*) filter (where conname like 'mtt_%_owner_%_fkey')::int as fks,
          count(*) filter (where conname like 'mtt_%_record_id_matches_%')::int as checks
        from pg_constraint
      `);
      expect(constraints).toMatchObject({ fks: 0, checks: 0 });

      const parentKeys = await oneRow(db, `
        select count(*)::int as remaining
        from pg_constraint
        where conname in ('mtt_drivers_owner_id_key', 'mtt_vehicles_owner_id_key')
      `);
      expect(parentKeys.remaining).toBe(0);

      const triggers = await oneRow(db, `
        select count(*)::int as enabled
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
      `);
      expect(triggers.enabled).toBe(7);

      const baseline = await oneRow(db, `
        select to_regclass('mtt_private.mtt_stage3_nullability_baseline')::text as table_name
      `);
      expect(baseline.table_name).toBeNull();

      const indexes = await db.query(`
        select t.relname
        from pg_index i
        join pg_class t on t.oid = i.indrelid
        join pg_namespace n on n.oid = t.relnamespace
        where n.nspname = 'public'
          and t.relname in (
            'mtt_vehicles', 'mtt_drivers', 'mtt_assignments',
            'mtt_trips', 'mtt_expenses', 'mtt_maintenance', 'mtt_settlements'
          )
          and i.indisunique
          and pg_get_indexdef(i.indexrelid) ilike '%(owner_id, local_ref)%'
      `);
      expect(indexes.rows).toHaveLength(7);

      const row = await oneRow(db, `
        select id, local_ref, record_id
        from public.mtt_assignments where id = '${ids.assignment}'
      `);
      expect(row).toMatchObject({
        id: ids.assignment,
        local_ref: ids.assignment,
        record_id: ids.assignment,
      });
    } finally {
      await db.close();
    }
  });

  it('leaves owner_id NOT NULL when the Stage 3 baseline is missing', async () => {
    const db = new PGlite();
    try {
      await db.exec(fixtureSql);
      await db.exec(migrationSql);
      await db.exec(stage2Sql);
      await db.exec(`
        alter table public.mtt_assignments alter column owner_id drop not null
      `);
      await db.exec(stage3Sql);
      await db.exec('drop table mtt_private.mtt_stage3_nullability_baseline');

      await db.exec(stage3RollbackSql);

      const assignmentOwner = await oneRow(db, `
        select is_nullable from information_schema.columns
        where table_schema = 'public' and table_name = 'mtt_assignments' and column_name = 'owner_id'
      `);
      expect(assignmentOwner.is_nullable).toBe('NO');

      const canonicalColumns = await oneRow(db, `
        select count(*) filter (where is_nullable = 'YES')::int as nullable
        from information_schema.columns
        where table_schema = 'public'
          and table_name like 'mtt_%'
          and column_name in ('local_ref', 'record_id')
      `);
      expect(canonicalColumns.nullable).toBe(14);
    } finally {
      await db.close();
    }
  });

  it('drops only the Stage 4 readiness view', async () => {
    const db = await disposableDatabase();
    try {
      const before = await oneRow(db, `
        select to_regclass('mtt_private.mtt_stage4_retirement_readiness') is not null as exists
      `);
      expect(before.exists).toBe(true);

      await db.exec('drop view if exists mtt_private.mtt_stage4_retirement_readiness');

      const after = await oneRow(db, `
        select to_regclass('mtt_private.mtt_stage4_retirement_readiness') is not null as exists
      `);
      expect(after.exists).toBe(false);

      const constraints = await oneRow(db, `
        select
          count(*) filter (where conname like 'mtt_%_owner_%_fkey')::int as fks,
          count(*) filter (where conname like 'mtt_%_record_id_matches_%')::int as checks
        from pg_constraint
      `);
      expect(constraints).toMatchObject({ fks: 7, checks: 7 });

      const parentKeys = await oneRow(db, `
        select count(*)::int as remaining
        from pg_constraint
        where conname in ('mtt_drivers_owner_id_key', 'mtt_vehicles_owner_id_key')
      `);
      expect(parentKeys.remaining).toBe(2);

      const triggers = await oneRow(db, `
        select count(*)::int as enabled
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
      `);
      expect(triggers.enabled).toBe(7);

      const row = await oneRow(db, `
        select id, local_ref, record_id
        from public.mtt_trips where id = '${ids.trip}'
      `);
      expect(row).toMatchObject({
        id: ids.trip,
        local_ref: ids.trip,
        record_id: ids.trip,
      });
    } finally {
      await db.close();
    }
  });

  it('rejects duplicate (owner_id, local_ref) rows in Stage 2', async () => {
    const db = new PGlite();
    try {
      await db.exec(fixtureSql);
      await db.exec(migrationSql);
      await db.exec(`
        insert into public.mtt_assignments
          (id, owner_id, local_ref, driver_id, vehicle_id, payment_arrangement, amount_php, driver_share_percent, start_date)
        values
          ('00000000-0000-0000-0000-000000000030', '${ids.owner}', '${ids.assignment}', '${ids.driver}', '${ids.vehicle}', 'Daily boundary', 1.00, 0, '2026-12-03')
      `);

      await expect(db.exec(stage2Sql)).rejects.toThrow(
        /duplicate \(owner_id, local_ref\) groups/,
      );
    } finally {
      await db.close();
    }
  });

  it('keeps the Stage 3 baseline in the mtt_private schema', async () => {
    const db = new PGlite();
    try {
      await db.exec('create role anon; create role authenticated; create schema mtt_private;');
      await db.exec('grant usage on schema mtt_private to anon, authenticated;');
      await db.exec(fixtureSql);
      await db.exec(migrationSql);
      await db.exec(stage2Sql);
      await db.exec(`
        create table mtt_private.mtt_stage3_nullability_baseline (
          table_name text not null,
          column_name text not null,
          was_nullable boolean not null,
          primary key (table_name, column_name)
        );
        grant all on table mtt_private.mtt_stage3_nullability_baseline to anon, authenticated;
      `);

      await db.exec(stage3Sql);

      const access = await oneRow(db, `
        select
          to_regclass('public.mtt_stage3_nullability_baseline')::text as public_table,
          to_regclass('mtt_private.mtt_stage3_nullability_baseline')::text as private_table,
          has_schema_privilege('anon', 'mtt_private', 'USAGE') as anon_usage,
          has_schema_privilege('authenticated', 'mtt_private', 'USAGE') as authenticated_usage,
          has_table_privilege('anon', 'mtt_private.mtt_stage3_nullability_baseline', 'SELECT') as anon_select,
          has_table_privilege('authenticated', 'mtt_private.mtt_stage3_nullability_baseline', 'SELECT') as authenticated_select
      `);

      expect(access.public_table).toBeNull();
      expect(access.private_table).not.toBeNull();
      expect(access).toMatchObject({
        anon_usage: true,
        authenticated_usage: true,
        anon_select: false,
        authenticated_select: false,
      });
    } finally {
      await db.close();
    }
  });

  it('keeps the Stage 4 readiness view in the mtt_private schema', async () => {
    const db = new PGlite();
    try {
      await db.exec('create role anon; create role authenticated; create schema mtt_private;');
      await db.exec(fixtureSql);
      await db.exec(migrationSql);
      await db.exec(stage2Sql);
      await db.exec(stage3Sql);
      await db.exec('grant usage on schema mtt_private to anon, authenticated;');

      await db.exec(stage4Sql);
      await db.exec(`
        grant select on table mtt_private.mtt_stage4_retirement_readiness
          to anon, authenticated
      `);
      await db.exec(stage4Sql);

      const access = await oneRow(db, `
        select
          to_regclass('public.mtt_stage4_retirement_readiness')::text as public_view,
          to_regclass('mtt_private.mtt_stage4_retirement_readiness')::text as private_view,
          has_schema_privilege('anon', 'mtt_private', 'USAGE') as anon_usage,
          has_schema_privilege('authenticated', 'mtt_private', 'USAGE') as authenticated_usage,
          has_table_privilege('anon', 'mtt_private.mtt_stage4_retirement_readiness', 'SELECT') as anon_select,
          has_table_privilege('authenticated', 'mtt_private.mtt_stage4_retirement_readiness', 'SELECT') as authenticated_select
      `);

      expect(access.public_view).toBeNull();
      expect(access.private_view).not.toBeNull();
      expect(access).toMatchObject({
        anon_usage: true,
        authenticated_usage: true,
        anon_select: false,
        authenticated_select: false,
      });
    } finally {
      await db.close();
    }
  });

  it('fails the readiness guard against a false readiness row', async () => {
    const db = await databaseWithWrongUniqueIndex('partial');
    try {
      await db.exec(stage4Sql);

      const falseRows = await oneRow(db, `
        select count(*)::int as failed
        from mtt_private.mtt_stage4_retirement_readiness
        where not ready
      `);
      expect(falseRows.failed).toBeGreaterThan(0);

      await expect(db.exec(readinessGuardSql)).rejects.toThrow(
        /Stage 4 readiness gate failed/,
      );
    } finally {
      await db.close();
    }
  });

  it('refuses a Stage 2 canonical index name collision', async () => {
    const db = new PGlite();
    try {
      await db.exec(fixtureSql);
      await db.exec(migrationSql);
      await db.exec(`
        create unique index mtt_assignments_owner_local_ref_key
          on public.mtt_assignments (owner_id, local_ref)
          where local_ref is not null
      `);

      await expect(db.exec(stage2Sql)).rejects.toThrow(
        /index name .* already exists/,
      );
    } finally {
      await db.close();
    }
  });

  for (const wrongIndex of wrongUniqueIndexes) {
    it(`rejects ${wrongIndex.label} unique index in Stage 3`, async () => {
      const db = await databaseWithWrongUniqueIndex(wrongIndex.kind);
      try {
        await expect(db.exec(stage3Sql)).rejects.toThrow(
          /unique \(owner_id, local_ref\) index is missing/,
        );
      } finally {
        await db.close();
      }
    });

    it(`reports ${wrongIndex.label} unique index as not ready in Stage 4`, async () => {
      const db = await databaseWithWrongUniqueIndex(wrongIndex.kind);
      try {
        await db.exec(stage4Sql);
        const gate = await oneRow(db, `
          select ready, detail
          from mtt_private.mtt_stage4_retirement_readiness
          where gate = 'local_ref_unique'
        `);
        expect(gate.ready).toBe(false);
      } finally {
        await db.close();
      }
    });
  }
});
