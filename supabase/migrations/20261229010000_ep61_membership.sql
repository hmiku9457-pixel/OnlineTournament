-- Freeze membership by participant identity, allowing corrections to display names.
create function tournament_private.validate_ep61_membership() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  previous jsonb := tournament_private.report_header(old.id, old.payload);
  proposed jsonb := tournament_private.report_header(new.id, new.payload);
  lifecycle jsonb := (old.payload->'entries'->>'online-tournament:mock-phase-lifecycle:v1')::jsonb->0;
begin
  if previous->>'hasStarted'='true' or previous->>'status' in ('RUNNING','PAUSED','FINISHED')
     or jsonb_array_length(lifecycle->'startedStageIds')>0 then
    if (select array_agg(value order by value) from jsonb_each_text(previous->'participantIds'))
       is distinct from
       (select array_agg(value order by value) from jsonb_each_text(proposed->'participantIds')) then
      raise exception 'Nach Turnierstart sind keine Änderungen der Teilnehmerzuordnung erlaubt.' using errcode='22023';
    end if;
  end if;
  return new;
end $$;
revoke all on function tournament_private.validate_ep61_membership() from public,anon,authenticated;
create trigger ep61_membership before update of payload on tournament_private.online_tournaments
for each row execute function tournament_private.validate_ep61_membership();
