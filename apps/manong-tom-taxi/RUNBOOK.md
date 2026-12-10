# Stage 3 and Stage 4 runbook

Stage 2, Stage 3 and Stage 4 are **unapplied drafts**. Apply them only on
staging first. Keep the Stage 1 migration, compatibility triggers and legacy
columns in place; none of these stages drops data.

Run every preflight query with `psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1`.
Do not apply Stage 3 unless every result matches the “expect” line.

## Stage 1 and the empty preview branch

Stage 1
(`supabase/migrations/20261203000100_manong_tom_taxi_refs_and_money.sql`) is the
additive canonical-ID/centavo migration and only runs when all seven legacy
`mtt_*` tables exist. A fresh Supabase preview branch starts from an empty
database without those tables, so every migration file, Stage 1 included, skips
itself with a notice instead of failing. A database with only some of the seven
tables present fails loudly rather than being gated as if it were complete.

## Dry run on staging

Export the staging connection in the environment, never in chat:

```bash
export SUPABASE_DB_URL='postgres://…staging…'
export STAGING_DB_HOST='staging-db-host-without-port'
bash scripts/manong-tom-taxi-stage2-4-dry-run.sh
```

It requires `psql`, `SUPABASE_DB_URL` and `STAGING_DB_HOST`. The target guard
refuses to run unless the URL host exactly matches `STAGING_DB_HOST`, and it
checks that before invoking `psql`.

It prints the readiness rows and raises if any `ready` value is false, so a
false gate fails the dry run. Any failure rolls back; success also rolls back,
so it never commits the new indexes, constraints or view. It refuses to run if
any top-level transaction control remains after stripping.

## Apply Stage 2

Apply after Stage 1 and before the Stage 3 preflight. It creates the seven
unique `(owner_id, local_ref)` indexes. It fails before creating any of them if
duplicate owner/local-ref pairs exist, or if a canonical index name already
belongs to a different or invalid index:

```bash
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 \
  -f supabase/migrations/20261203000150_manong_tom_taxi_local_ref_unique_indexes.sql
```

## Stage 3 preflight

### 1. Compatibility triggers

Expect **7**.

```sql
select count(*) as compatibility_triggers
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
  and not tgisinternal;
```

### 2. Existing unique `(owner_id, local_ref)` indexes

Expect **7 rows**.

```sql
select t.relname as table_name, i.indexrelid::regclass as index_name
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
order by t.relname;
```

### 3. Canonical-ID mismatches

Expect **0 in every row**.

```sql
select 'mtt_vehicles' as table_name, count(*)::int as bad_rows
from public.mtt_vehicles
where owner_id is null or local_ref is null or record_id is null or record_id <> local_ref
union all
select 'mtt_drivers', count(*)::int
from public.mtt_drivers
where owner_id is null or local_ref is null or record_id is null or record_id <> local_ref
union all
select 'mtt_assignments', count(*)::int
from public.mtt_assignments
where owner_id is null or local_ref is null or record_id is null or record_id <> local_ref
union all
select 'mtt_trips', count(*)::int
from public.mtt_trips
where owner_id is null or local_ref is null or record_id is null or record_id <> local_ref
union all
select 'mtt_expenses', count(*)::int
from public.mtt_expenses
where owner_id is null or local_ref is null or record_id is null or record_id <> local_ref
union all
select 'mtt_maintenance', count(*)::int
from public.mtt_maintenance
where owner_id is null or local_ref is null or record_id is null or record_id <> local_ref
union all
select 'mtt_settlements', count(*)::int
from public.mtt_settlements
where owner_id is null or local_ref is null or record_id is null or record_id <> local_ref;
```

### 4. Cross-owner or orphan links

Expect **0 in every row**.

```sql
select 'mtt_assignments' as table_name, count(*)::int as bad_rows
from public.mtt_assignments a
left join public.mtt_drivers d
  on d.id = a.driver_id and d.owner_id = a.owner_id
left join public.mtt_vehicles v
  on v.id = a.vehicle_id and v.owner_id = a.owner_id
where (a.driver_id is not null and d.id is null)
   or (a.vehicle_id is not null and v.id is null)
union all
select 'mtt_trips', count(*)::int
from public.mtt_trips t
left join public.mtt_drivers d
  on d.id = t.driver_id and d.owner_id = t.owner_id
left join public.mtt_vehicles v
  on v.id = t.vehicle_id and v.owner_id = t.owner_id
where (t.driver_id is not null and d.id is null)
   or (t.vehicle_id is not null and v.id is null)
union all
select 'mtt_expenses', count(*)::int
from public.mtt_expenses e
left join public.mtt_vehicles v
  on v.id = e.vehicle_id and v.owner_id = e.owner_id
where e.vehicle_id is not null and v.id is null
union all
select 'mtt_maintenance', count(*)::int
from public.mtt_maintenance m
left join public.mtt_vehicles v
  on v.id = m.vehicle_id and v.owner_id = m.owner_id
where m.vehicle_id is not null and v.id is null
union all
select 'mtt_settlements', count(*)::int
from public.mtt_settlements s
left join public.mtt_drivers d
  on d.id = s.driver_id and d.owner_id = s.owner_id
where s.driver_id is not null and d.id is null;
```

## Apply Stage 3

After every preflight result passes:

```bash
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 \
  -f supabase/migrations/20261203000200_manong_tom_taxi_stage3_constraints.sql
```

The migration gates internally as well. A failed gate rolls back the whole
transaction. It adds checks and foreign keys, not a second `record_id` index.

## Apply Stage 4

Apply after Stage 3 succeeds:

```bash
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 \
  -f supabase/migrations/20261203000300_manong_tom_taxi_stage4_retirement_gate.sql
```

Then require every gate to be ready:

```sql
select gate, ready, detail
from mtt_private.mtt_stage4_retirement_readiness
order by gate;
```

All rows must be `ready = true`. This view is a technical gate only. Retiring
the old APK is still a manual release decision.

## Rollback

Stage 4 rollback only removes the readiness view:

```sql
begin;
drop view if exists mtt_private.mtt_stage4_retirement_readiness;
commit;
```

Stage 3 rollback removes its checks, its foreign keys, its parent unique keys,
and the `local_ref`/`record_id` `NOT NULL` constraints. Run:

```bash
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 \
  -f supabase/rollback/20261203000200_manong_tom_taxi_stage3_rollback.sql
```

Stage 3 recorded each table's pre-Stage-3 `owner_id` nullability in
`mtt_private.mtt_stage3_nullability_baseline`. The rollback restores `owner_id` nullability
only for tables where that baseline says it was nullable before Stage 3. It leaves
`owner_id` `NOT NULL` where Stage 3 did not change it. If the baseline table is
missing, it leaves `owner_id` `NOT NULL` rather than guessing.

Leave the Stage 1 triggers, legacy columns and existing indexes in place. They
keep the old APK working. Do not drop Stage 1 as part of a Stage 3 rollback.

## CI staging gate

The pull-request job **Manong Tom Taxi Stage 2-4 staging dry run** reads these
repository secrets:

- `STAGING_SUPABASE_DB_URL`
- `STAGING_DB_HOST`

Add both under Settings → Secrets and variables → Actions → **Repository
secrets**. The job declares no `environment:`, so environment secrets never
reach it, and Dependabot secrets only reach the Dependabot pull requests this
job skips.

`STAGING_SUPABASE_DB_URL` must be a `postgres://` or `postgresql://` URI for a
staging database that has all seven `mtt_*` tables. Prefer the session pooler
URI (`<project-ref>.pooler.supabase.com:5432`); the direct
`db.<project-ref>.supabase.co` host is IPv6-only, which a GitHub runner may not
reach.

`STAGING_DB_HOST` is that URI's host with no scheme, user or port. The dry-run
script compares it with the URL host and refuses to run on any difference, so
copy it from the URI verbatim.

Repository secrets are read when the job starts, so adding them needs no
commit: re-run the failed job from the Actions run page.

It installs `psql`, runs the Stage 2-4 dry run and executes the shared readiness
guard. A false readiness row fails the job. The default branch requires this
check, with enforcement applying to admins too. Keep it required in branch
protection. Never point the dry-run script at production.

### Checks that skip by design

These skips are expected, not failures to fix:

- **Manong Tom Taxi Stage 2-4 staging dry run** skips pull requests from forks
  and from Dependabot. Neither receives repository secrets, so the staging
  guard cannot pass there. A Dependabot pull request stays skipped even after a
  human pushes to its branch, because the job tests the pull request author,
  not the actor.
- **Web and single-file build** and **Android APK** skip pull requests by
  design (`if: github.event_name != 'pull_request'`) and run on branch pushes
  and manual dispatches.
- **Supabase Preview** skips pull requests while per-PR preview branches are
  disabled in the Supabase project. Only the default-branch run exercises it.
  Enabling per-PR previews would also give each pull request an empty preview
  database, which is the empty-database path Stage 1 skips.
- **Publish GitHub Release** runs only for `v*` tags.

### Running a check by hand

The **Build** workflow also takes a manual dispatch: on GitHub, open
**Actions → Build**, choose **Run workflow**, pick the branch and start it. The
web build, the Android APK and the staging dry run all run, and the staging job
stops skipping itself because a dispatch is not a pull request. It still needs
both repository secrets above; `Publish GitHub Release` still waits for `v*` tags.

The separate **Workflow lint** workflow runs `actionlint` over
`.github/workflows` on every push and pull request.

## Production apply order

Use the production connection as `PRODUCTION_DB_URL`. Run one step at a time; do
not continue if a command fails.

1. **Stage 1 must already be applied.** Verify the compatibility triggers and
   legacy columns still exist.
2. **Apply Stage 2.** It creates the seven unique `(owner_id, local_ref)` indexes
   and fails on duplicate owner/local-ref pairs.
3. **Run the Stage 3 preflight** from this runbook against production. Apply
   Stage 3 only when every query matches its expected result.
4. **Apply Stage 4** and query the readiness view. Every row must be `true`.
5. **Retire the old APK only after readiness is green** and the release window
   is approved. SQL cannot detect which installed APKs are still writing.

```bash
psql "$PRODUCTION_DB_URL" -v ON_ERROR_STOP=1 \
  -f supabase/migrations/20261203000150_manong_tom_taxi_local_ref_unique_indexes.sql

psql "$PRODUCTION_DB_URL" -v ON_ERROR_STOP=1 \
  -f supabase/migrations/20261203000200_manong_tom_taxi_stage3_constraints.sql

psql "$PRODUCTION_DB_URL" -v ON_ERROR_STOP=1 \
  -f supabase/migrations/20261203000300_manong_tom_taxi_stage4_retirement_gate.sql
```

If production readiness is false, stop and roll back Stage 4, then Stage 3. Do
not retire the old APK.

## Production rollback order

1. **Drop the readiness view.**
2. **Roll back Stage 3.**
3. **Leave the Stage 2 indexes in place while any old APK can still write.**
   They are the old APK’s upsert target.
4. **Only after the old APK is retired**, drop the Stage 2 indexes if they are no
   longer needed.
5. **Never roll back Stage 1 as part of this sequence.**

```sql
-- 1. Stage 4
begin;
drop view if exists mtt_private.mtt_stage4_retirement_readiness;
commit;
```

```bash
# 2. Stage 3
psql "$PRODUCTION_DB_URL" -v ON_ERROR_STOP=1 \
  -f supabase/rollback/20261203000200_manong_tom_taxi_stage3_rollback.sql
```

```sql
-- 3. Optional only after the old APK is retired: Stage 2
-- Leave these in place while any old APK is still installed.
drop index if exists public.mtt_vehicles_owner_local_ref_key;
drop index if exists public.mtt_drivers_owner_local_ref_key;
drop index if exists public.mtt_assignments_owner_local_ref_key;
drop index if exists public.mtt_trips_owner_local_ref_key;
drop index if exists public.mtt_expenses_owner_local_ref_key;
drop index if exists public.mtt_maintenance_owner_local_ref_key;
drop index if exists public.mtt_settlements_owner_local_ref_key;
```
