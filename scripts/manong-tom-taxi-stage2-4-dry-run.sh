#!/usr/bin/env bash
set -Eeuo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd -- "$script_dir/.." && pwd)"
cd "$repo_root"

: "${SUPABASE_DB_URL:?Set SUPABASE_DB_URL to the staging database before running this dry run}"
: "${STAGING_DB_HOST:?Set STAGING_DB_HOST to the staging database host, without a port}"

case "$SUPABASE_DB_URL" in
  postgres://*|postgresql://*) ;;
  *)
    printf '%s\n' 'Refusing dry run: SUPABASE_DB_URL is not a Postgres URL.' >&2
    exit 1
    ;;
esac

url_without_scheme="${SUPABASE_DB_URL#*://}"
url_authority="${url_without_scheme%%/*}"
url_authority="${url_authority##*@}"
url_host="${url_authority%%:*}"

if [ "$url_host" != "$STAGING_DB_HOST" ]; then
  printf 'Refusing dry run: URL host %s does not match STAGING_DB_HOST %s.\n' \
    "$url_host" "$STAGING_DB_HOST" >&2
  exit 1
fi

if ! command -v psql >/dev/null 2>&1; then
  printf '%s\n' 'psql is required for the staging dry run.' >&2
  exit 1
fi

stage2="supabase/migrations/20261203000150_manong_tom_taxi_local_ref_unique_indexes.sql"
stage3="supabase/migrations/20261203000200_manong_tom_taxi_stage3_constraints.sql"
stage4="supabase/migrations/20261203000300_manong_tom_taxi_stage4_retirement_gate.sql"
readiness_guard="supabase/checks/20261203000300_manong_tom_taxi_stage4_readiness_guard.sql"

for file in "$stage2" "$stage3" "$stage4" "$readiness_guard"; do
  if [ ! -f "$file" ]; then
    printf 'Missing migration: %s\n' "$file" >&2
    exit 1
  fi
done

tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

# The migrations own their apply transactions. Strip only top-level BEGIN/COMMIT
# so this wrapper can run all three and roll back without committing anything.
for stage in 2 3 4; do
  file_var="stage$stage"
  file="${!file_var}"
  sed \
    -e '/^begin;[[:space:]]*$/d' \
    -e '/^commit;[[:space:]]*$/d' \
    "$file" > "$tmp_dir/stage$stage.sql"

  if grep -qE '^[[:space:]]*(begin|commit);' "$tmp_dir/stage$stage.sql"; then
    printf 'Refusing dry run: %s still has top-level transaction control.\n' "$file" >&2
    exit 1
  fi
done

if grep -qE '^[[:space:]]*(begin|commit);' "$readiness_guard"; then
  printf 'Refusing dry run: %s has top-level transaction control.\n' "$readiness_guard" >&2
  exit 1
fi

printf '%s\n' 'Running Stage 2-4 dry run in one transaction; nothing will be committed.'

{
  printf '%s\n' 'begin;'
  cat "$tmp_dir/stage2.sql"
  cat "$tmp_dir/stage3.sql"
  cat "$tmp_dir/stage4.sql"
  cat <<'SQL'
select gate, ready, detail
from mtt_private.mtt_stage4_retirement_readiness
order by gate;
SQL
  cat "$readiness_guard"
  printf '%s\n' 'rollback;'
} | psql "$SUPABASE_DB_URL" -X -v ON_ERROR_STOP=1

printf '%s\n' 'Dry run rolled back; no staging schema changes were committed.'
