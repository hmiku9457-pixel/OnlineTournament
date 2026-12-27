-- Test-only, transaction-local fixtures. Both competitions use local slot 1.
begin;
do $$
declare
 d jsonb; venue jsonb; m jsonb; bad jsonb; tid text; t jsonb; e jsonb;
 alt jsonb; reason text; i int; pair jsonb; who text; links jsonb;
begin
 venue := '{"tableCount":2,"tables":[{"number":1,"blocked":false},{"number":2,"blocked":false}],"limits":{}}';
 d:=jsonb_build_object('event',jsonb_build_object('id','day','members',jsonb_build_array('s','d'),'revision',1,'venue',venue),
  'control',jsonb_build_object('eventId','day','members',jsonb_build_array('s','d'),'eventRevision',1,'venue',venue,'links','{}'::jsonb),
  'tournaments','[]'::jsonb,'book','{"assignments":[]}'::jsonb);
 for i in 1..2 loop
  tid:=case i when 1 then 's' else 'd' end;
  who:=case i when 1 then 'Anna Paul' else 'Mona Kurz / Anna Paul' end;
  t:=jsonb_build_object('name',tid,'discipline',case i when 1 then 'SINGLES' else 'DOUBLES' end,
   'tables',1,'participantIds',jsonb_build_object(who,'a',case i when 1 then 'Lena Paul' else 'Petra Test / Inge Beispiel' end,'b'));
  m:=jsonb_build_object('matchId',tid||'-phase-1-rr-d1-m1','table','Tisch 1','physicalTable',i,'eventId','day','status','LIVE');
  e:=jsonb_build_object('online-tournament:mock-phase-lifecycle:v1',jsonb_build_array(jsonb_build_object(
   'startedStageIds',jsonb_build_array(tid||'-phase-1'),'completedStageIds','[]'::jsonb))::text,
   'online-tournament:local-prototype-tournaments:v1:record:'||tid,jsonb_build_object('tournament',t)::text,
   'online-tournament:mock-match-runtime:v1',jsonb_build_array(m)::text,'online-tournament:mock-match-results:v2','[]');
  pair:=jsonb_build_object('fixture',m->>'matchId','a','a','b','b','cancelled',false,'tournamentId',tid);
  d:=jsonb_set(d,'{book,assignments}',(d#>'{book,assignments}')||pair);
  d:=jsonb_set(d,'{tournaments}',(d->'tournaments')||jsonb_build_object('tournamentId',tid,'entries',e));
 end loop;
 links:='{"[\"s\",\"a\",0]":{"identity":"p","nameKey":"anna paul","distinctIdentities":["q"]},"[\"d\",\"a\",1]":{"identity":"q","nameKey":"anna paul"}}';
 alt:=jsonb_set(d,'{control,links}',links);
 perform tournament_private.validate_hall(alt);
 for i in 1..6 loop
   bad:=alt;
   case i
   when 1 then
     bad:=jsonb_set(bad,'{tournaments,1,entries,online-tournament:mock-match-runtime:v1}',to_jsonb(jsonb_build_array(m||'{"physicalTable":1}'::jsonb)::text));
     reason:='HALL_Tisch';
   when 2 then bad:=jsonb_set(bad,'{control,venue,tables,1,blocked}','true');reason:='HALL_Tisch';
   when 3 then bad:=jsonb_set(bad,'{control,venue,tables,1,reservedFor}','"s"');reason:='HALL_Tisch';
   when 4 then bad:=jsonb_set(bad,'{control,venue,limits,d}','0');reason:='HALL_Tischkontingent';
   when 5 then bad:=d;reason:='HALL_Namensgleichheit';
   when 6 then bad:=jsonb_set(bad,array['control','links','["d","a",1]','identity'],'"p"');reason:='HALL_Dieselbe Person';
   end case;
   bad:=jsonb_set(bad,'{event,venue}',bad#>'{control,venue}');
   begin
     perform tournament_private.validate_hall(bad);
     raise exception 'Expected failure %',i;
   exception when invalid_parameter_value then
     if not starts_with(sqlerrm,reason) then raise;end if;
   end;
 end loop;
 perform tournament_private.validate_hall(jsonb_set(d,'{tournaments,1,entries,online-tournament:mock-match-results:v2}',
   to_jsonb(jsonb_build_array(m||'{"status":"FINISHED"}'::jsonb)::text)));
end $$;
rollback;
