-- A resolved empty KO branch propagates a bye, never an unresolved slot.
create or replace function tournament_private.ko_expected_pairs(p_id text,p_payload jsonb,p_stage text,p_slots jsonb) returns jsonb
language plpgsql immutable security invoker set search_path='' as $$
declare current_slots text[]; next_slots text[]; result_index jsonb; expected jsonb:='{}'; n integer; rn integer:=1; ix integer;
 a text; b text; w text; mid text; r jsonb; sa integer; sb integer; losers text[]:='{}'; entrant_count integer;
begin
 select array_agg(case when value->>'kind'='participant' then value->>'participantId' when value->>'kind'='bye' then 'ot:slot:bye' else null end order by ordinality)
 into current_slots from jsonb_array_elements(p_slots) with ordinality;
 n:=cardinality(current_slots)/2;
 select count(*) into entrant_count from unnest(current_slots) x where x<>'ot:slot:bye';
 select coalesce(jsonb_object_agg(value->>'matchId',value),'{}'::jsonb) into result_index
 from jsonb_array_elements((p_payload->'entries'->>'online-tournament:mock-match-results:v2')::jsonb);
 while n>=1 loop
  next_slots:='{}';
  for ix in 1..n loop
   a:=current_slots[ix*2-1]; b:=current_slots[ix*2]; w:=null;
   mid:=p_stage||'-r'||rn||'-m'||ix;
   if a='ot:slot:bye' and b='ot:slot:bye' then w:='ot:slot:bye';
   elsif a='ot:slot:bye' and b is not null and b<>'ot:slot:bye' then w:=b;
   elsif b='ot:slot:bye' and a is not null and a<>'ot:slot:bye' then w:=a;
   elsif a is not null and b is not null and a<>'ot:slot:bye' and b<>'ot:slot:bye' then
    expected:=expected||jsonb_build_object(mid,jsonb_build_array(a,b));
    r:=result_index->mid;
    if r->>'status'='FINISHED' then
     if r ? 'forcedWinner' then
      if r->>'forcedWinner'='ot:slot:unclaimed' then w:='ot:slot:bye';
      elsif r->>'forcedWinner' in (a,b) then w:=r->>'forcedWinner'; end if;
     elsif r->>'decisionSide'='A' then w:=a;
     elsif r->>'decisionSide'='B' then w:=b;
     else
      select count(*) filter(where (s->>'sideAScore')::numeric>(s->>'sideBScore')::numeric),
             count(*) filter(where (s->>'sideBScore')::numeric>(s->>'sideAScore')::numeric)
      into sa,sb from jsonb_array_elements(r->'sets') s;
      if sa>sb then w:=a; elsif sb>sa then w:=b; end if;
     end if;
    end if;
   end if;
   if n=2 then
    losers:=array_append(losers,case when w=a and b<>'ot:slot:bye' then b when w=b and a<>'ot:slot:bye' then a else null end);
   end if;
   next_slots:=array_append(next_slots,w);
  end loop;
  current_slots:=next_slots; n:=n/2; rn:=rn+1;
 end loop;
 if entrant_count>=4 and losers[1] is not null and losers[2] is not null then
  expected:=expected||jsonb_build_object(p_stage||'-third-place',jsonb_build_array(losers[1],losers[2]));
 end if;
 return expected;
end $$;

-- Apply to new phases and changed sporting evidence, leaving historical snapshots intact.
create function tournament_private.validate_ep3_sport() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
 e jsonb:=new.payload->'entries';
 h jsonb:=tournament_private.report_header(new.id,new.payload);
 life jsonb:=((e->>'online-tournament:mock-phase-lifecycle:v1')::jsonb)->0;
 extras jsonb:=(e->>'online-tournament:swiss-extra-rounds:v1')::jsonb;
 fixtures jsonb:=(e->>'online-tournament:swiss-round-fixtures:v1')::jsonb;
 results jsonb:=(e->>'online-tournament:mock-match-results:v2')::jsonb;
 old_e jsonb; old_life jsonb; old_h jsonb; stage jsonb; previous jsonb;
 sid text; field jsonb; rounds integer; extra integer; total integer;
 old_result jsonb; current_result jsonb; result_index jsonb; started boolean;
begin
 if tg_op='UPDATE' then
   old_e:=old.payload->'entries';
   old_h:=tournament_private.report_header(old.id,old.payload);
   old_life:=((old_e->>'online-tournament:mock-phase-lifecycle:v1')::jsonb)->0;
   select jsonb_object_agg(value->>'matchId',value) into result_index from jsonb_array_elements(results);
   for old_result in select value from jsonb_array_elements((old_e->>'online-tournament:mock-match-results:v2')::jsonb)
     where value ? 'forcedWinner' and value->>'status'='FINISHED' loop
     current_result:=result_index->(old_result->>'matchId');
     if current_result is null or current_result->>'status' is distinct from 'FINISHED'
       or ((current_result->>'forcedWinner' is distinct from old_result->>'forcedWinner'
         or current_result->'sets' is distinct from old_result->'sets')
         and not coalesce(current_result->>'forcedWinner'='ot:slot:unclaimed'
           and current_result->'sets'='[]'::jsonb,false)) then
       raise exception 'automatic result locked' using errcode='22023';
     end if;
   end loop;
 end if;
 for stage in select value from jsonb_array_elements(h->'stages') where value->>'type' in ('SWISS','KNOCKOUT') loop
   sid:=stage->>'id';
   if not coalesce(life->'startedStageIds' ? sid,false) then continue; end if;
   started:=coalesce(old_life->'startedStageIds' ? sid,false);
   field:=life->'stageEntrants'->sid;
   select value into previous from jsonb_array_elements(old_h->'stages') where value->>'id'=sid;
   if started and (previous->'settings'->'rounds' is distinct from stage->'settings'->'rounds'
       or previous->'settings'->'roundBestOf' is distinct from stage->'settings'->'roundBestOf'
       or previous->'bestOf' is distinct from stage->'bestOf'
       or old_life->'stageEntrants'->sid is distinct from field) then
     raise exception 'started competition frozen' using errcode='22023';
   end if;
   if stage->>'type'='SWISS' then
     if started and old_e->>'online-tournament:swiss-extra-rounds:v1' is not distinct from e->>'online-tournament:swiss-extra-rounds:v1'
        and old_e->>'online-tournament:swiss-round-fixtures:v1' is not distinct from e->>'online-tournament:swiss-round-fixtures:v1' then continue; end if;
     rounds:=(stage->'settings'->>'rounds')::int;
     extra:=coalesce((extras->>(new.id||':'||sid))::int,0);
     total:=rounds+extra;
     if field is null or rounds is null or rounds<2 or extra<0 or total>=jsonb_array_length(field)
       or exists(select from jsonb_array_elements(fixtures) f where f->>'stageId'=sid and (f->>'round')::int>total) then
       raise exception 'invalid Swiss round limit' using errcode='22023';
     end if;
   end if;
 end loop;
 return new;
end $$;
revoke all on function tournament_private.validate_ep3_sport() from public,anon,authenticated;
create trigger zzzzzzzz_ep3_sport before insert or update of payload on tournament_private.online_tournaments
for each row execute function tournament_private.validate_ep3_sport();
