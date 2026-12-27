-- Physical hall occupancy belongs to the event, independent of engine slots.
-- The existing single-tournament triggers still validate sporting snapshots.
create function tournament_private.validate_hall(doc jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare
 c jsonb:=doc->'control'; ev jsonb:=doc->'event'; v jsonb:=ev->'venue';
 backup jsonb; e jsonb; t jsonb; life jsonb; m jsonb; fixture jsonb; rule jsonb;
 tid text; n int; used int[]:='{}'; assigned int; side text; pname text;
 parts text[]; pos int; k text; link jsonb; ident text; normalized text;
 known jsonb:='{}'; present jsonb:='{}'; names jsonb:='{}'; prior jsonb; row_data jsonb;
begin
 if c is null or c='null'::jsonb then return;end if;
 if ev->'id' is null or c->'eventId' is distinct from ev->'id'
    or c->'members' is distinct from ev->'members' or c->'eventRevision' is distinct from ev->'revision'
    or c->'venue' is distinct from v or jsonb_typeof(v) is distinct from 'object'
    or jsonb_typeof(c->'links') is distinct from 'object' then
   raise exception 'HALL_Leitung und Hallenplan stimmen nicht überein.' using errcode='22023';
 end if;
 for row_data in select value from jsonb_array_elements(ev->'roster') loop
   for k in select jsonb_array_elements_text(row_data->'keys') loop
     if known ? k or nullif(row_data->>'id','') is null then
       raise exception 'HALL_Doppelte oder ungültige Zuordnung im Teilnehmerstamm.' using errcode='22023';
     end if;
     known:=known||jsonb_build_object(k,row_data->>'id');
   end loop;
 end loop;
 for backup in select value from jsonb_array_elements(doc->'tournaments') loop
   tid:=backup->>'tournamentId'; e:=backup->'entries'; assigned:=0;
   t:=((e->>('online-tournament:local-prototype-tournaments:v1:record:'||tid))::jsonb)->'tournament';
   life:=(e->>'online-tournament:mock-phase-lifecycle:v1')::jsonb->0;
   for m in select r from jsonb_array_elements((e->>'online-tournament:mock-match-runtime:v1')::jsonb) r
    where r->>'status' in ('LIVE','READY','CONFIRMATION')
     and (r->>'table' like 'Tisch %' or r ? 'physicalTable')
     and not exists(select from jsonb_array_elements((e->>'online-tournament:mock-match-results:v2')::jsonb) f
        where f->>'matchId'=r->>'matchId' and f->>'status'='FINISHED')
     and exists(select from jsonb_array_elements_text(life->'startedStageIds') phase(id)
        where not ((life->'completedStageIds') ? phase.id) and starts_with(r->>'matchId',phase.id||'-'))
   loop
     if m->>'eventId' is distinct from ev->>'id' or jsonb_typeof(m->'physicalTable') is distinct from 'number'
        or coalesce(m->>'physicalTable','') !~ '^[1-9][0-9]{0,2}$' or coalesce(m->>'table','') not like 'Tisch %' then
       raise exception 'HALL_Fehlender Hallentisch in %.',t->>'name' using errcode='22023';
     end if;
     n:=(m->>'physicalTable')::int;
     select r into rule from jsonb_array_elements(v->'tables') r where (r->>'number')::int=n;
     if rule is null or rule->>'blocked' is distinct from 'false' or n=any(used)
        or (rule->>'reservedFor' is not null and rule->>'reservedFor'<>tid) then
       raise exception 'HALL_Tisch % ist belegt, gesperrt oder reserviert (%).',n,t->>'name' using errcode='22023';
     end if;
     used:=array_append(used,n);assigned:=assigned+1;
     if assigned>least((t->>'tables')::int,(v->'limits'->>tid)::int,(v->>'tableCount')::int) then
       raise exception 'HALL_Tischkontingent überschritten (%).',t->>'name' using errcode='22023';
     end if;
     select f into fixture from jsonb_array_elements(doc->'book'->'assignments') f
       where f->>'fixture'=m->>'matchId' and f->>'tournamentId'=tid and f->>'cancelled'='false';
     if fixture is null or fixture->>'a' is null or fixture->>'b' is null then
       raise exception 'HALL_Verbindliche Paarung fehlt an Tisch %.',n using errcode='22023';
     end if;
     foreach side in array array[fixture->>'a',fixture->>'b'] loop
       select x.key into pname from jsonb_each_text(t->'participantIds') x where x.value=side;
       if pname is null then raise exception 'HALL_Unbekannte Meldung an Tisch %.',n using errcode='22023';end if;
       parts:=case when t->>'discipline'='DOUBLES' then regexp_split_to_array(pname,'[[:space:]]+/[[:space:]]+') else array[pname] end;
       if t->>'discipline'='DOUBLES' and cardinality(parts)<>2 then
         raise exception 'HALL_Doppel unvollständig an Tisch %.',n using errcode='22023';
       end if;
       for pos in 1..cardinality(parts) loop
         k:='['||to_jsonb(tid)::text||','||to_jsonb(side)::text||','||(pos-1)::text||']';
         normalized:=lower(normalize(regexp_replace(trim(parts[pos]),'[[:space:]]+',' ','g'),NFC));
         link:=c->'links'->k;
         if link->>'nameKey' is distinct from normalized then link:=null;end if;
         ident:=coalesce(known->>k,link->>'identity');
         if known ? k and link->>'identity' is distinct from ident then
           raise exception 'HALL_Widersprüchliche Identität an Tisch %.',n using errcode='22023';
         end if;
         if ident is not null and present ? ident then
           raise exception 'HALL_Dieselbe Person ist an Tisch % und % zugeordnet.',present->>ident,n using errcode='22023';
         end if;
         for prior in select value from jsonb_array_elements(names->normalized) loop
           if ident is null or prior->>'id' is null or not coalesce(
              (link->'distinctIdentities') ? (prior->>'id') or (prior->'different') ? ident,false) then
             raise exception 'HALL_Namensgleichheit an Tisch % und % prüfen.',prior->>'table',n using errcode='22023';
           end if;
         end loop;
         if ident is not null then present:=present||jsonb_build_object(ident,n);end if;
         names:=jsonb_set(names,array[normalized],coalesce(names->normalized,'[]'::jsonb)||
           jsonb_build_array(jsonb_build_object('id',ident,'different',link->'distinctIdentities','table',n)));
       end loop;
     end loop;
   end loop;
 end loop;
end $$;
revoke all on function tournament_private.validate_hall(jsonb) from public,anon,authenticated;

-- Preserve the V2 protocol for existing clients. Timing is opt-in.
create or replace function tournament_private.event_workspace(action text, body jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid:=tournament_private.owner_account(); eid uuid; tok uuid:=(body->>'token')::uuid;
 ids uuid[]; acquired uuid[]:='{}'; revisions jsonb; generations jsonb:='{}'; heads jsonb;
 op jsonb; oid uuid; digest text; existing text; c jsonb; doc jsonb; b jsonb; ev jsonb;
 previous jsonb; donor jsonb; oldbook jsonb; a jsonb; p jsonb; m text; pos integer;
 rec tournament_private.online_events; lease tournament_private.online_event_leases;
 t tournament_private.online_tournaments; former text[]; members text[]; r integer;
begin
 if action is null or action not in ('read','claim','renew','release','commit') or jsonb_typeof(body) is distinct from 'object' then raise exception 'INVALID_REQUEST' using errcode='22023';end if;
 if action<>'read' then
  if tok is null or body->>'session' is null or body->>'device' is null then raise exception 'INVALID_SESSION' using errcode='22023';end if;
  perform pg_advisory_xact_lock(hashtextextended('workspace:'||u,0));
 end if;
 if action in ('claim','renew','release') then
  for eid in select distinct value::uuid from jsonb_array_elements_text(body->'ids') order by 1 loop
   if action<>'release' and not exists(select 1 from tournament_private.online_events where id=eid and owner_id=u and deleted_at is null and workspace is not null)
    then raise exception 'EVENT_UNAVAILABLE' using errcode='42501';end if;
   select * into lease from tournament_private.online_event_leases where event_id=eid for update;
   if action='release' then
    if body ? 'handover' then
     if jsonb_array_length(body->'ids')<>1 or body#>>'{handover,id}' is distinct from eid::text
       or lease.device is distinct from (body->>'device')::uuid
       or lease.session_id is distinct from (body->>'session')::uuid or lease.expires_at<=clock_timestamp()
       or not exists(select from tournament_private.online_events e where e.id=eid and e.owner_id=u
        and e.deleted_at is null and e.revision=(body#>>'{handover,revision}')::int
        and encode(sha256(convert_to(e.workspace::text,'UTF8')),'hex')=body#>>'{handover,hash}')
       then raise exception 'HANDOVER_UNCONFIRMED' using errcode='55P03';end if;
    end if;
    update tournament_private.online_event_leases set token=null,expires_at=clock_timestamp()
     where event_id=eid and token=tok and generation=(body->'generations'->>eid::text)::bigint;
    if body ? 'handover' and not found then raise exception 'HANDOVER_UNCONFIRMED' using errcode='55P03';end if;
    if found then
     if body ? 'handover' then generations:=jsonb_build_object('released',jsonb_build_array(eid));end if;
     delete from tournament_private.online_workspace_leases where token=tok and tournament_id in (select tournament_id from tournament_private.online_event_members where event_id=eid);end if;
    continue;
   end if;
   if action='renew' and (lease.token is distinct from tok or lease.expires_at<=clock_timestamp() or lease.generation is distinct from (body->'generations'->>eid::text)::bigint)
    then raise exception 'LEASE_EXPIRED' using errcode='55P03';end if;
   if lease.expires_at>clock_timestamp() and (lease.token is distinct from tok or lease.session_id is distinct from (body->>'session')::uuid or lease.device is distinct from (body->>'device')::uuid)
    then raise exception 'LEASE_HELD' using errcode='55P03';end if;
   insert into tournament_private.online_event_leases as l values(eid,1,tok,(body->>'device')::uuid,(body->>'session')::uuid,clock_timestamp()+interval '90 seconds')
    on conflict(event_id) do update set token=tok,session_id=excluded.session_id,device=excluded.device,expires_at=excluded.expires_at,
     generation=case when l.token=tok and l.expires_at>clock_timestamp() then l.generation else l.generation+1 end returning * into lease;
   generations:=generations||jsonb_build_object(eid,lease.generation);
   insert into tournament_private.online_workspace_leases(tournament_id,token,expires_at)
    select tournament_id,tok,lease.expires_at from tournament_private.online_event_members where event_id=eid
    on conflict(tournament_id) do update set token=excluded.token,expires_at=excluded.expires_at;
  end loop;
  return generations;
 end if;
 if action='commit' then
  if jsonb_typeof(body->'operations') is distinct from 'array' or jsonb_array_length(body->'operations')=0 then raise exception 'EMPTY_BATCH';end if;
  for op in select value from jsonb_array_elements(body->'operations') loop
   oid:=(op->>'operationId')::uuid;
   digest:=encode(sha256(convert_to(op::text,'UTF8')),'hex');
   select request_hash into existing from tournament_private.online_event_operations where owner_id=u and operation_id=oid;
   if found then
    if existing<>digest then raise exception 'OPERATION_HASH_MISMATCH' using errcode='22023';end if;
    continue;
   end if;
   select array_agg(distinct (value->>'id')::uuid order by (value->>'id')::uuid) into ids from jsonb_array_elements(op->'changes');
   if ids is null or cardinality(ids)<>jsonb_array_length(op->'changes') then raise exception 'INVALID_BATCH';end if;
   revisions:='{}';
   foreach eid in array ids loop
    select value into c from jsonb_array_elements(op->'changes') where (value->>'id')::uuid=eid;
    select * into rec from tournament_private.online_events where id=eid for update;
    if found then
     if rec.owner_id<>u or rec.workspace is null or rec.deleted_at is not null then raise exception 'EVENT_UNAVAILABLE' using errcode='42501';end if;
     if rec.revision is distinct from (c->>'expected')::int then raise exception 'REVISION_CONFLICT' using errcode='40001';end if;
     if not eid=any(acquired) and not exists(select 1 from tournament_private.online_event_leases where event_id=eid and token=tok and device=(body->>'device')::uuid and session_id=(body->>'session')::uuid and expires_at>clock_timestamp() and generation=(body->'generations'->>eid::text)::bigint)
      then raise exception 'FENCE_MISMATCH' using errcode='55P03';end if;
     if not eid=any(acquired) and encode(sha256(convert_to(rec.workspace::text,'UTF8')),'hex') is distinct from body->'hashes'->>eid::text then raise exception 'STATE_HASH_MISMATCH' using errcode='40001';end if;
    elsif (c->>'expected')::int is distinct from 0 or c->'document'='null'::jsonb then raise exception 'REVISION_CONFLICT' using errcode='40001';
    end if;
    acquired:=array_append(acquired,eid);
   end loop;
   -- Check every predecessor before replacing any membership.
   for previous in select workspace->'book' from tournament_private.online_events where id=any(ids) loop
    select value->'document'->'book' into oldbook from jsonb_array_elements(op->'changes') where (value->>'id')::uuid=(previous->>'id')::uuid;
    if oldbook is null then
     select value->'document'->'book' into donor from jsonb_array_elements(op->'changes') where (value->'document'->'book'->'members') ? (previous->'members'->>0) limit 1;
     if previous->>'kind'='IMPLICIT' and donor is not null then
      if previous->>'numberingActive'='true' and exists(select 1 from tournament_private.online_events where id=(donor->>'id')::uuid and numbering_active) then raise exception 'NUMBERING_ACTIVE_CONFLICT';end if;
      oldbook:=donor;
     elsif previous->>'numberingActive'='true' and exists(select 1 from jsonb_array_elements(op->'changes') x where (x->'document'->'book'->'members') ?| array(select jsonb_array_elements_text(previous->'members'))) then raise exception 'ACTIVE_TOURNAMENT_DETACH';
     end if;
    end if;
    if oldbook is not null then
     if not ((oldbook->'members') @> (previous->'active')) then raise exception 'ACTIVE_TOURNAMENT_DETACH';end if;
     if exists(select from jsonb_array_elements(previous->'assignments') with ordinality as x(v,i)
       where (v-'cancelled') is distinct from ((oldbook->'assignments'->(i::int-1))-'cancelled')
       or v->>'cancelled'='true' and oldbook->'assignments'->(i::int-1)->>'cancelled'<>'true') then raise exception 'NUMBER_REUSE';end if;
    end if;
   end loop;
   select array_agg(tournament_id) into former from tournament_private.online_event_members where event_id=any(ids);
   delete from tournament_private.online_workspace_leases where tournament_id=any(former);
   delete from tournament_private.online_event_members where event_id=any(ids);
   for c in select value from jsonb_array_elements(op->'changes') loop
    eid:=(c->>'id')::uuid;doc:=c->'document';r:=(c->>'expected')::int+1;
    revisions:=revisions||jsonb_build_object(eid,r);
    if doc='null'::jsonb then
     update tournament_private.online_events set revision=r,deleted_at=clock_timestamp(),updated_at=clock_timestamp(),workspace=null where id=eid;
     update tournament_private.online_event_leases set token=null,expires_at=clock_timestamp() where event_id=eid;
     continue;
    end if;
    b:=doc->'book'; ev:=doc->'event';
    members:=array(select jsonb_array_elements_text(b->'members'));
    if b->>'id' is distinct from eid::text or jsonb_typeof(b->'assignments') is distinct from 'array' or jsonb_typeof(b->'active') is distinct from 'array'
     or jsonb_typeof(b->'members') is distinct from 'array' or jsonb_typeof(doc->'tournaments') is distinct from 'array'
     or (b->>'nextMatchNumber')::int is distinct from jsonb_array_length(b->'assignments')+1
     or (b->>'numberingActive')::boolean is distinct from (jsonb_array_length(b->'assignments')>0)
     or ((b->>'kind'='IMPLICIT' and cardinality(members)=1 and ev='null'::jsonb) or
         (b->>'kind'='EXPLICIT' and ev->>'id'=eid::text and ev->'members'=b->'members')) is not true
     or cardinality(members)<>jsonb_array_length(doc->'tournaments') then raise exception 'INVALID_STATE';end if;
    perform tournament_private.validate_hall(doc);
    perform tournament_private.validate_event_venue((ev->>'capacity')::int,nullif(ev->'venue','null'::jsonb),members);
    insert into tournament_private.online_events(id,owner_id,name,revision,capacity,venue,workspace,numbering_active,next_match_number)
     values(eid,u,coalesce(ev->>'name','Einzelturnier'),r,(ev->>'capacity')::int,ev->'venue',doc,(b->>'numberingActive')::boolean,(b->>'nextMatchNumber')::int)
     on conflict(id) do update set revision=r,name=excluded.name,venue=excluded.venue,capacity=excluded.capacity,workspace=doc,numbering_active=excluded.numbering_active,next_match_number=excluded.next_match_number,updated_at=clock_timestamp()
     where online_events.owner_id=u and online_events.revision=r-1 and online_events.deleted_at is null;
    if not found then raise exception 'REVISION_CONFLICT' using errcode='40001';end if;
    pos:=0;
    for p in select value from jsonb_array_elements(doc->'tournaments') loop
     pos:=pos+1;m:=p->>'tournamentId';
     if m is distinct from members[pos] then raise exception 'INVALID_MEMBER';end if;
     select * into t from tournament_private.online_tournaments where id=m;
     if found and (t.owner_id<>u or (m=any(coalesce(former,'{}'))) is not true) then raise exception 'INVALID_MEMBER' using errcode='42501';end if;
     if t.payload is distinct from p then
      perform tournament_private.commit_online(m,((p->'entries'->>('online-tournament:local-prototype-tournaments:v1:record:'||m))::jsonb)->'tournament'->>'name',coalesce(t.revision,0),oid,p);
     end if;
     update tournament_private.online_tournaments set numbering_active=(b->'active' ? m) where id=m and numbering_active is distinct from (b->'active' ? m);
     insert into tournament_private.online_event_members values(eid,m,pos);
     insert into tournament_private.online_workspace_leases select m,token,expires_at from tournament_private.online_event_leases where event_id=eid and token=tok;
    end loop;
    delete from tournament_private.online_match_numbers where event_id=eid;
    pos:=0;
    for a in select value from jsonb_array_elements(b->'assignments') loop
     pos:=pos+1;m:=a->>'tournamentId';
     if (a->>'number')::int is distinct from pos or not m=any(members) or not (b->'active' ? m) or not starts_with(a->>'fixture',m||'-phase-')
       or a->>'a' is not distinct from a->>'b' or a->>'a' is null or a->>'b' is null then raise exception 'INVALID_NUMBER';end if;
     insert into tournament_private.online_match_numbers values(eid,a->>'matchId',m,pos,a->>'fixture',(a->>'cancelled')::boolean);
    end loop;
    if exists(select from jsonb_array_elements_text(b->'active') x where not exists(select from tournament_private.online_match_numbers where event_id=eid and tournament_id=x)) then raise exception 'INVALID_ACTIVE';end if;
   end loop;
   delete from tournament_private.online_tournaments t0 where t0.id=any(former) and t0.owner_id=u and not exists(select from tournament_private.online_event_members where tournament_id=t0.id);
   insert into tournament_private.online_event_operations(owner_id,operation_id,request_hash,revisions) values(u,oid,digest,revisions);
  end loop;
 end if;
 select coalesce(jsonb_object_agg(e.id,jsonb_build_object('revision',e.revision,'hash',encode(sha256(convert_to(coalesce(e.workspace::text,'null'),'UTF8')),'hex'),'document',e.workspace,'updated',e.updated_at)),'{}') into heads
 from tournament_private.online_events e where e.owner_id=u and (workspace is not null or deleted_at is not null);
 return (case when action='read' and body->>'leaseInfo'='true' then
    jsonb_build_object('serverTime',clock_timestamp(),'leases',coalesce((
      select jsonb_object_agg(l.event_id,l.expires_at)
      from tournament_private.online_event_leases l join tournament_private.online_events e on e.id=l.event_id
      where e.owner_id=u and e.deleted_at is null and l.token is not null and l.expires_at>clock_timestamp()
    ),'{}'::jsonb)) else '{}'::jsonb end) ||
 jsonb_build_object('receipts',(select coalesce(jsonb_object_agg(o.operation_id,o.revisions),'{}') from tournament_private.online_event_operations o join jsonb_array_elements(body->'operations') req on (req->>'operationId')::uuid=o.operation_id and o.request_hash=encode(sha256(convert_to(req::text,'UTF8')),'hex') where o.owner_id=u),'schema',2,'owner',u,'heads',heads,'versions',(select coalesce(jsonb_object_agg(id,revision),'{}') from tournament_private.online_tournaments where owner_id=u));
end $$;
