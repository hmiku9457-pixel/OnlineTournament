-- Only synthetic test rows. Verify both the fixture trigger and scoring guard.
begin;
create temporary table ep31_snapshots(id text, payload jsonb);
create trigger check_decisions before insert or update on ep31_snapshots
for each row execute function tournament_private.validate_tie_rounds();
create trigger check_scores before insert or update on ep31_snapshots
for each row execute function tournament_private.validate_online_scoring();
do $$
declare
 k text:='online-tournament:group-cutoff-decisions:v1';
 sk text:='online-tournament:mock-match-results:v2';
 lk text:='online-tournament:mock-phase-lifecycle:v1';
 h jsonb:='{"sport":"table_tennis","stages":[{"id":"s","type":"GROUPS","bestOf":1}]}';
 life jsonb:='[{"startedStageIds":["s"],"stageEntrants":{"s":["a","b","c","d"]}}]';
 d jsonb:='[{"tournamentId":"cup","stageId":"s","rounds":[{"id":"s-tie-one","kind":"MATCH","slots":1,"bestOf":3,"players":["a","c"],"games":[{"id":"s-tie-one-m1","sideA":"a","sideB":"c"}]}]}]';
 scores jsonb:='[{"matchId":"s-tie-one-m1","status":"FINISHED","sets":[{"number":1,"sideAScore":11,"sideBScore":5},{"number":2,"sideAScore":11,"sideBScore":6}]}]';
 e jsonb; bad jsonb;
begin
 e:=jsonb_build_object('online-tournament:local-prototype-tournaments:v1:record:cup',jsonb_build_object('tournament',h)::text,
    lk,life::text,k,d::text,sk,'[]');
 insert into ep31_snapshots values('cup',jsonb_build_object('entries',e));
 if tournament_private.tie_game(e,'s','s-tie-one-m1') is distinct from '["a","c",3]'::jsonb then raise exception 'pair lookup failed'; end if;
 foreach bad in array array[
   jsonb_build_object(k,jsonb_set(d,'{0,rounds,0,bestOf}','4')::text),
   jsonb_build_object(k,jsonb_set(d,'{0,rounds,0,bestOf}','5')::text),
   jsonb_build_object(k,jsonb_set(d,'{0,rounds,0,kind}','"SET"')::text),
   jsonb_build_object(k,jsonb_set(d,'{0,rounds,0,games,0,sideB}','"a"')::text),
   jsonb_build_object(k,jsonb_set(d,'{0,rounds,0,players,1}','"z"')::text),
   jsonb_build_object(k,'[]'),
   jsonb_build_object(sk,(scores#-'{0,sets,1}')::text),
   jsonb_build_object(sk,jsonb_set(scores,'{0,matchId}','"s-tie-missing-m1"')::text),
   jsonb_build_object(lk,jsonb_set(life,'{0,completedStageIds}','["s"]')::text)
 ] loop
   begin
    update ep31_snapshots set payload=jsonb_build_object('entries',e||bad);
    raise exception 'invalid decision accepted %',bad;
   exception when invalid_parameter_value then null;
   end;
 end loop;
 e:=e||jsonb_build_object(sk,scores::text,lk,jsonb_set(life,'{0,completedStageIds}','["s"]')::text);
 update ep31_snapshots set payload=jsonb_build_object('entries',e);
 begin
   update ep31_snapshots set payload=jsonb_build_object('entries',e||jsonb_build_object(sk,'[]'));
   raise exception 'decision result removed';
 exception when invalid_parameter_value then null;
 end;
end $$;
rollback;
