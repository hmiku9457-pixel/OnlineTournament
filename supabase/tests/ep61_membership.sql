begin;
create temporary table ep61_cases(id text, payload jsonb);
create trigger test_ep61 before update on ep61_cases
for each row execute function tournament_private.validate_ep61_membership();
do $$
declare
  k text := 'online-tournament:local-prototype-tournaments:v1:record:cup';
  h jsonb := '{"hasStarted":true,"participantIds":{"Anna":"1","Eva":"2"}}';
  bad jsonb;
begin
  insert into ep61_cases values('cup',jsonb_build_object('entries',jsonb_build_object(k,jsonb_build_object('tournament',h)::text)));
  foreach bad in array array['{"Anna":"1"}'::jsonb,'{"Anna":"1","Eva":"2","Max":"3"}'::jsonb,'{"Anna":"1","Max":"3"}'::jsonb] loop
    begin
      update ep61_cases set payload=jsonb_build_object('entries',jsonb_build_object(k,jsonb_build_object('tournament',jsonb_set(h,'{participantIds}',bad))::text));
      raise exception 'Changed membership accepted';
    exception when sqlstate '22023' then null;
    end;
  end loop;
  update ep61_cases set payload=jsonb_build_object('entries',jsonb_build_object(k,jsonb_build_object('tournament',jsonb_set(h,'{participantIds}','{"Anne":"1","Eva":"2"}'))::text));
end $$;
rollback;
