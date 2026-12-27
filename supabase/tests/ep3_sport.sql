-- Isolate the same trigger with synthetic snapshots, including rejected writes.
begin;
create temporary table ep3_cases(id text, payload jsonb);
create trigger test_ep3 before insert or update on ep3_cases
for each row execute function tournament_private.validate_ep3_sport();
do $$
declare
  h jsonb := '{"stages":[{"id":"s","type":"SWISS","settings":{"rounds":2}}]}';
  e jsonb; bad jsonb; slots jsonb; expected jsonb;
begin
  e:=jsonb_build_object('online-tournament:local-prototype-tournaments:v1:record:cup',jsonb_build_object('tournament',h)::text,
    'online-tournament:mock-phase-lifecycle:v1','[{"startedStageIds":["s"],"stageEntrants":{"s":["a","b","c","d"]}}]',
    'online-tournament:swiss-extra-rounds:v1','{"cup:s":1}',
    'online-tournament:mock-match-results:v2','[{"matchId":"s-sw-r1-m1","forcedWinner":"a","sets":[],"status":"FINISHED"}]');
  insert into ep3_cases values('cup',jsonb_build_object('entries',e));
  foreach bad in array array[
    jsonb_build_object('online-tournament:swiss-extra-rounds:v1','{"cup:s":2}'),
    jsonb_build_object('online-tournament:swiss-round-fixtures:v1','[{"stageId":"s","round":4}]'),
    jsonb_build_object('online-tournament:mock-match-results:v2','[]'),
    jsonb_build_object('online-tournament:mock-match-results:v2','[{"matchId":"s-sw-r1-m1","sets":[],"status":"FINISHED"}]'),
    jsonb_build_object('online-tournament:local-prototype-tournaments:v1:record:cup',jsonb_build_object('tournament',jsonb_set(h,'{stages,0,settings,rounds}','3'))::text)
  ] loop
    begin
      update ep3_cases set payload=jsonb_build_object('entries',e||bad);
      raise exception 'invalid sporting update accepted %',bad;
    exception when invalid_parameter_value then null;
    end;
  end loop;
  select jsonb_agg(jsonb_build_object('kind','participant','participantId',i::text) order by i)
    into slots from generate_series(1,8) i;
  e:=jsonb_build_object('online-tournament:mock-match-results:v2',
    '[{"matchId":"k-r1-m1","status":"FINISHED","forcedWinner":"ot:slot:unclaimed"},
      {"matchId":"k-r1-m2","status":"FINISHED","forcedWinner":"3"},
      {"matchId":"k-r1-m3","status":"FINISHED","forcedWinner":"5"},
      {"matchId":"k-r1-m4","status":"FINISHED","forcedWinner":"7"},
      {"matchId":"k-r2-m2","status":"FINISHED","forcedWinner":"7"}]');
  expected:=tournament_private.ko_expected_pairs('cup',jsonb_build_object('entries',e),'k',slots);
  if expected->'k-r3-m1' is distinct from '["3","7"]'::jsonb or expected ? 'k-r2-m1' then
    raise exception 'unclaimed branch was propagated incorrectly %',expected;
  end if;
end $$;
rollback;
