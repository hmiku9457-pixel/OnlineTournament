begin;
insert into auth.users(id) values ('00000000-0000-4000-8000-0000000000a1'),('00000000-0000-4000-8000-0000000000b2');
set local role authenticated;
do $$
declare
 id1 uuid:=gen_random_uuid(); id2 uuid:=gen_random_uuid(); token uuid:=gen_random_uuid();
 body jsonb:=jsonb_build_object('token',token,'session',gen_random_uuid(),'device',gen_random_uuid(),'ids',jsonb_build_array(id1,id2));
 d jsonb; op jsonb; result jsonb; g jsonb; peer jsonb; entry jsonb; snap jsonb; member text:='local-rpc-test';
begin
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000a1',true);
 d:=jsonb_build_object('book',jsonb_build_object('id',id1,'kind','EXPLICIT','members','[]'::jsonb,'active','[]'::jsonb,'numberingActive',false,'nextMatchNumber',1,'assignments','[]'::jsonb),'event',jsonb_build_object('name','Leer','id',id1,'members','[]'::jsonb),'control',null,'tournaments','[]'::jsonb);
 op:=jsonb_build_object('operationId',gen_random_uuid(),'changes',jsonb_build_array(jsonb_build_object('id',id1,'expected',0,'document',d),jsonb_build_object('id',id2,'expected',0,'document',replace(d::text,id1::text,id2::text)::jsonb)));
 body:=body||jsonb_build_object('operations',jsonb_build_array(op));
 result:=public.event_workspace_v2('commit',body);
 if result<>public.event_workspace_v2('commit',body) or result#>>array['heads',id1::text,'revision']<>'1' then raise exception 'retry';end if;
 begin
  perform public.event_workspace_v2('commit',jsonb_set(body,'{operations,0,changes,0,expected}','1'));
  raise exception 'replay allowed';
 exception when invalid_parameter_value then null;end;
 g:=public.event_workspace_v2('claim',body);
 body:=body||jsonb_build_object('generations',g,'hashes',jsonb_build_object(id1,result#>>array['heads',id1::text,'hash'],id2,result#>>array['heads',id2::text,'hash']));
 -- EP2. A rejected second document rolls back the first write and receipt.
 entry:=public.event_workspace_v2('read',body||'{"leaseInfo":true}'::jsonb);
 if entry->>'serverTime' is null or entry->'leases'->>id1::text is null or entry-'leases'-'serverTime'<>result then
    raise exception 'missing lease estimate or changed V2 response';
 end if;
 begin
   perform public.event_workspace_v2('release',body||jsonb_build_object(
     'ids',jsonb_build_array(id1),'handover',jsonb_build_object('id',id1,'revision',0,'hash',body->'hashes'->>id1::text)));
   raise exception 'unconfirmed release';
 exception when lock_not_available then null;end;
 op:=jsonb_set(jsonb_set(op,'{changes,0,expected}','1'),'{changes,1,expected}','1');
 op:=jsonb_set(jsonb_set(op,'{operationId}',to_jsonb(gen_random_uuid())),'{changes,1,document,control}','{}');
 begin
   perform public.event_workspace_v2('commit',body||jsonb_build_object('operations',jsonb_build_array(op)));
   raise exception 'invalid control accepted';
 exception when invalid_parameter_value then
   if left(sqlerrm,5)<>'HALL_' then raise;end if;
 end;
 if public.event_workspace_v2('read',body)<>result or public.event_workspace_v2('read',
     jsonb_build_object('operations',jsonb_build_array(op)))->'receipts'<>'{}'::jsonb then
    raise exception 'partial event commit after hall rejection';
 end if;
 peer:=body||jsonb_build_object('token',gen_random_uuid());
 begin perform public.event_workspace_v2('claim',peer);raise exception 'stolen';exception when lock_not_available then null;end;
 perform public.event_workspace_v2('renew',body);
 perform public.event_workspace_v2('release',body);
 perform public.event_workspace_v2('claim',peer);
 begin perform public.event_workspace_v2('renew',body);raise exception 'old token';exception when lock_not_available then null;end;
 perform public.event_workspace_v2('release',peer||jsonb_build_object('generations',public.event_workspace_v2('claim',peer)));
 g:=public.event_workspace_v2('claim',body);
 if (g->>id1::text)::int<>3 then raise exception 'fence';end if;
 body:=body||jsonb_build_object('generations',g);
 entry := jsonb_build_object(
   'online-tournament:local-prototype-tournaments:v1:record:local-rpc-test',
   '{"sortOrder":1,"tournament":{"id":"local-rpc-test","name":"Test","status":"READY","visibility":"PRIVATE","discipline":"SINGLES","sport":"Tischtennis","hasStarted":false,"tables":2,"participantNames":["A","B","C"],"participantIds":{"A":"p-a","B":"p-b","C":"p-c"},"stages":[{"id":"local-rpc-test-phase-1","tournamentId":"local-rpc-test","type":"ROUND_ROBIN","bestOf":1,"settings":{}}]}}',
   'online-tournament:mock-draw-config:v1','[]','online-tournament:mock-phase-lifecycle:v1','[]',
   'online-tournament:mock-audit:v1','[]','online-tournament:mock-inline-breaks:v2','[]',
   'online-tournament:group-cutoff-decisions:v1','[]','online-tournament:mock-match-results:v2','[]',
   'online-tournament:mock-match-runtime:v1','[]','online-tournament:swiss-round-fixtures:v1','[]',
   'online-tournament:withdrawn-participants:v1','{}','online-tournament:withdrawal-timing:v1','{}',
   'online-tournament:withdrawal-restore:v1','{}','online-tournament:mock-blocked-tables:v1','{}',
   'online-tournament:swiss-cutoff-decisions:v1','{}','online-tournament:swiss-round-robin-history:v1','{}',
   'online-tournament:swiss-extra-rounds:v1','{}');
 snap := jsonb_build_object('version',1,'tournamentId',member,'exportedAt','2026-11-27T00:00:00Z','entries',entry);
 d:=jsonb_set(jsonb_set(jsonb_set(d,'{book,members}',jsonb_build_array(member)),'{event,members}',jsonb_build_array(member)),'{tournaments}',jsonb_build_array(snap));
 op:=jsonb_build_object('operationId',gen_random_uuid(),'changes',jsonb_build_array(jsonb_build_object('id',id1,'expected',1,'document',d),jsonb_build_object('id',id2,'expected',99,'document',null)));
 begin perform public.event_workspace_v2('commit',body||jsonb_build_object('operations',jsonb_build_array(op)));raise exception 'accepted stale';exception when serialization_failure then null;end;
 if public.event_workspace_v2('read',body)<>result then raise exception 'partial';end if;
 op:=jsonb_set(op,'{changes,1,expected}','1');
 result:=public.event_workspace_v2('commit',body||jsonb_build_object('operations',jsonb_build_array(op)));
 if result#>>array['heads',id1::text,'revision']<>'2' or result#>>array['heads',id2::text,'document'] is not null then raise exception 'update failed';end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000b2',true);
 if public.event_workspace_v2('read','{}')->'heads'<>'{}'::jsonb then raise exception 'owner leak';end if;
 begin perform public.event_workspace_v2('claim',body);raise exception 'foreign grant';exception when insufficient_privilege then null;end;
 if has_function_privilege('authenticated','tournament_private.commit_with_workspace(text,text,integer,uuid,jsonb,uuid)','execute') or has_function_privilege('anon','public.event_workspace_v2(text,jsonb)','execute') then raise exception 'grants';end if;
end $$;
rollback;
