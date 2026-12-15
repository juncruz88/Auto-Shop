-- Stage 4 readiness guard. Run after the readiness view exists.
-- Raises when any readiness row is false.

do $$
declare
  failed bigint;
begin
  select count(*) into failed
  from mtt_private.mtt_stage4_retirement_readiness
  where not ready;

  if failed > 0 then
    raise exception 'Stage 4 readiness gate failed: % rows are not ready', failed;
  end if;
end;
$$;
