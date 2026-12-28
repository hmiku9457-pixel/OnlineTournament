-- EP3.1. Decision matches share the normal lifecycle and scoring pipeline,
-- but never count as a regular group, round robin or Swiss fixture.
create function tournament_private.tie_game(e jsonb,sid text,mid text) returns jsonb
language sql immutable security invoker set search_path='' as $$
 select jsonb_build_array(g->>'sideA',g->>'sideB',r->'bestOf')
 from jsonb_array_elements((e->>'online-tournament:group-cutoff-decisions:v1')::jsonb) d
 cross join lateral jsonb_array_elements(d->'rounds') r
 cross join lateral jsonb_array_elements(r->'games') g
 where d->>'stageId'=sid and g->>'id'=mid
$$;

create function tournament_private.validate_tie_rounds() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
 e jsonb:=new.payload->'entries'; h jsonb:=tournament_private.report_header(new.id,new.payload);
 k text:='online-tournament:group-cutoff-decisions:v1';
 life jsonb:=((e->>'online-tournament:mock-phase-lifecycle:v1')::jsonb)->0;
 scores jsonb:=(e->>'online-tournament:mock-match-results:v2')::jsonb;
 rt jsonb:=(e->>'online-tournament:mock-match-runtime:v1')::jsonb;
 rounds jsonb:='{}'; games jsonb:='{}'; idx jsonb; sid text; d jsonb; r jsonb; g jsonb; n int;
 field jsonb; players jsonb; previous jsonb; pending boolean:=false; old_scores jsonb; sid_completed boolean;
begin
 select jsonb_object_agg(value->>'matchId',value) into idx from jsonb_array_elements(scores);
 for d in select value from jsonb_array_elements((e->>k)::jsonb) where value ? 'rounds' loop
  sid:=d->>'stageId';
  field:=life->'stageEntrants'->sid;
  if d->>'tournamentId' is distinct from new.id or not coalesce(life->'startedStageIds' ? sid,false)
     or jsonb_typeof(field) is distinct from 'array' or not exists(select from jsonb_array_elements(h->'stages') s
      where s->>'id'=sid and s->>'type' in ('SWISS','GROUPS','ROUND_ROBIN'))
    then raise exception 'invalid decision phase' using errcode='22023'; end if;
  sid_completed:=coalesce(life->'completedStageIds' ? sid,false) or h->>'status'='FINISHED';
  for r in select value from jsonb_array_elements(d->'rounds') loop
   players:=r->'players'; n:=jsonb_array_length(players);
   if not coalesce(starts_with(r->>'id',sid||'-tie-') and not (rounds ? (r->>'id'))
      and r->'bestOf' in ('1','3','5','7') and (r->>'slots')::int between 1 and n-1
      and ((n=2 and (r->>'kind'='MATCH' or (r->>'kind'='SET' and r->>'bestOf'='1')))
        or (n>2 and r->>'kind'='LEAGUE'))
      and (lower(h->>'sport') not in ('football','fußball','futsal','handball','hockey','ice_hockey','eishockey','basketball')
        or (r->>'kind'<>'SET' and r->>'bestOf'='1'))
      and players <@ field and n=(select count(distinct value) from jsonb_array_elements_text(players))
      and jsonb_array_length(r->'games')=n::bigint*(n-1)/2
      and jsonb_array_length(r->'games')=(select count(distinct (least(x->>'sideA',x->>'sideB'),greatest(x->>'sideA',x->>'sideB')))
        from jsonb_array_elements(r->'games') x),false)
   then raise exception 'invalid decision format or pairings' using errcode='22023'; end if;
   rounds:=rounds||jsonb_build_object(r->>'id',r);
   for g in select value from jsonb_array_elements(r->'games') loop
    if not coalesce(starts_with(g->>'id',(r->>'id')||'-m') and not (games ? (g->>'id'))
      and players ? (g->>'sideA') and players ? (g->>'sideB') and g->>'sideA'<>g->>'sideB',false)
      or idx->(g->>'id') ? 'forcedWinner' or idx->(g->>'id') ? 'thirdPlaceSkipped'
    then raise exception 'invalid decision game' using errcode='22023'; end if;
    games:=games||jsonb_build_object(g->>'id',true);
    if not coalesce((r->>'retired')::boolean,false) and idx->(g->>'id')->>'status' is distinct from 'FINISHED' then
      if sid_completed or pending then raise exception 'unfinished decision' using errcode='22023'; end if;
    end if;
   end loop;
   if not coalesce((r->>'retired')::boolean,false) and exists(select from jsonb_array_elements(r->'games') x
       where idx->(x->>'id')->>'status' is distinct from 'FINISHED') then pending:=true; end if;
  end loop;
 end loop;
 if exists(select from jsonb_array_elements(coalesce(scores,'[]')||coalesce(rt,'[]')) x
    join jsonb_array_elements(h->'stages') s on starts_with(x->>'matchId',(s->>'id')||'-tie-')
    where not (games ? (x->>'matchId'))) then raise exception 'unknown decision match' using errcode='22023'; end if;
 if tg_op='UPDATE' then
  select jsonb_object_agg(value->>'matchId',value) into old_scores
    from jsonb_array_elements((old.payload->'entries'->>'online-tournament:mock-match-results:v2')::jsonb);
  for previous in select x from jsonb_array_elements((old.payload->'entries'->>k)::jsonb) y
    cross join lateral jsonb_array_elements(y->'rounds') x loop
   r:=rounds->(previous->>'id');
   if r-'retired' is distinct from previous-'retired' or (previous->>'retired'='true' and r is distinct from previous)
     then raise exception 'decision fixture locked' using errcode='22023'; end if;
   if r->>'retired'='true' and previous->>'retired' is distinct from 'true'
      and exists(select from jsonb_array_elements(previous->'games') j where old_scores->(j->>'id')->>'status' is distinct from 'FINISHED')
      and exists(select from jsonb_array_elements(previous->'games') j
        join jsonb_array_elements(coalesce((old.payload->'entries'->>'online-tournament:mock-match-runtime:v1')::jsonb,'[]')
          ||coalesce((old.payload->'entries'->>'online-tournament:mock-match-results:v2')::jsonb,'[]')) x
          on j->>'id'=x->>'matchId' where x->>'startedAt' is not null or x->>'status'='FINISHED' or jsonb_array_length(x->'sets')>0)
      then raise exception 'started decision locked' using errcode='22023'; end if;
   for g in select value from jsonb_array_elements(previous->'games') loop
    if (r->>'retired'='true' and idx->(g->>'id') is distinct from old_scores->(g->>'id'))
      or (old_scores->(g->>'id')->>'status'='FINISHED' and idx->(g->>'id') is null)
      then raise exception 'decision history locked' using errcode='22023'; end if;
   end loop;
  end loop;
 end if;
 return new;
end $$;
revoke all on function tournament_private.validate_tie_rounds(), tournament_private.tie_game(jsonb,text,text) from public,anon,authenticated;
create trigger ep31_ties before insert or update of payload on tournament_private.online_tournaments
 for each row execute function tournament_private.validate_tie_rounds();

CREATE OR REPLACE FUNCTION tournament_private.validate_online_scoring()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  t jsonb:=((new.payload->'entries'->>('online-tournament:local-prototype-tournaments:v1:record:'||new.id))::jsonb)->'tournament';
  results jsonb:=(new.payload->'entries'->>'online-tournament:mock-match-results:v2')::jsonb;
  sport text;
  item jsonb; stage jsonb; suffix text; bo integer; round_number integer;
  options text[]; candidate text; valid boolean; finished boolean; requires_winner boolean;
begin
  sport:=case lower(t->>'sport')
    when 'tischtennis' then 'table_tennis' when 'fußball' then 'football'
    when 'beachvolleyball' then 'beach_volleyball' when 'eishockey' then 'ice_hockey'
    else lower(t->>'sport') end;
  if coalesce(sport,'') not in ('table_tennis','volleyball','beach_volleyball','tennis','badminton','padel','squash','football','futsal','handball','hockey','ice_hockey','basketball') then
    raise exception 'unknown sport' using errcode='22023';
  end if;
  for item in select value from jsonb_array_elements(results) loop
    if not tournament_private.valid_score_decision(sport,item) then raise exception 'invalid score decision' using errcode='22023'; end if;
    if item->>'forcedWinner' is not null and (item->>'status'<>'FINISHED' or (item->>'forcedWinner'<>'ot:slot:unclaimed' and not exists(select 1 from jsonb_each_text(t->'participantIds') i where i.value=item->>'forcedWinner'))) then raise exception 'invalid administrative winner' using errcode='22023'; end if;
    -- Withdrawals and omitted bronze matches are administrative decisions,
    -- not played results. Their detailed rules require domain commands.
    if item->>'forcedWinner' is not null or item->>'thirdPlaceSkipped'='true' or item->>'status'='CANCELLED' then continue; end if;
    select value into stage from jsonb_array_elements(t->'stages') where starts_with(item->>'matchId',(value->>'id')||'-') limit 1;
    if stage is null or stage->>'type'='BREAK' then raise exception 'invalid scoring phase' using errcode='22023'; end if;
    suffix:=substring(item->>'matchId' from length(stage->>'id')+2);
    bo:=(stage->>'bestOf')::integer;
    finished:=item->>'status'='FINISHED';
    requires_winner:=stage->>'type' in ('KNOCKOUT','DOUBLE_ELIMINATION','PLACEMENT') or suffix like 'sw-cutoff-set-%' or suffix like 'sw-playoff-%' or suffix like 'tie-%';
    options:=regexp_split_to_array(coalesce(stage->'settings'->>'roundBestOf',''),',');
    if suffix like 'tie-%' then bo:=(tournament_private.tie_game(new.payload->'entries',stage->>'id',item->>'matchId')->>2)::int;
    elsif suffix like 'sw-cutoff-set-%' or suffix like 'sw-playoff-%' then bo:=1;
    elsif stage->>'type' in ('KNOCKOUT','DOUBLE_ELIMINATION','PLACEMENT') and suffix ~ '^r[1-9][0-9]*-m[1-9][0-9]*$' then
      round_number:=substring(suffix from '^r([0-9]+)-')::integer;
      if coalesce(options[round_number],'') ~ '^[1-9][0-9]*$' then bo:=options[round_number]::integer; end if;
    end if;
    valid:=tournament_private.valid_online_score(sport,bo,item->'sets',finished,requires_winner,item->>'decisionSide');
    -- Bronze uses the final's actual Best-of; bracket-size changes can alter
    -- which configured round is the final. Accept a configured candidate here.
    if suffix='third-place' and not valid then
      foreach candidate in array options loop
        if candidate ~ '^[1-9][0-9]*$' and tournament_private.valid_online_score(sport,candidate::integer,item->'sets',finished,requires_winner,item->>'decisionSide') then valid:=true; exit; end if;
      end loop;
    end if;
    if not coalesce(valid,false) then raise exception 'invalid sport-specific result' using errcode='22023'; end if;
  end loop;
  return new;
end $function$
;

create or replace function tournament_private.validate_online_round_robin() returns trigger
language plpgsql set search_path='' as $$
declare e jsonb:=new.payload->'entries'; h jsonb:=tournament_private.report_header(new.id,new.payload);
 life jsonb:=((e->>'online-tournament:mock-phase-lifecycle:v1')::jsonb)->0;
 old_life jsonb; old_h jsonb; old_draws jsonb; old_assign jsonb;
 draws jsonb:=(e->>'online-tournament:mock-draw-config:v1')::jsonb;
 results jsonb:=(e->>'online-tournament:mock-match-results:v2')::jsonb;
 runtime jsonb:=(e->>'online-tournament:mock-match-runtime:v1')::jsonb;
 result_index jsonb; stage jsonb; sid text; entrants jsonb; assignments jsonb; groups int; item jsonb; pair jsonb; active_ids text[]; pid text; expected_count bigint; recorded_count bigint;
begin
 if tg_op='UPDATE' then
  old_life:=((old.payload->'entries'->>'online-tournament:mock-phase-lifecycle:v1')::jsonb)->0;
  old_h:=tournament_private.report_header(old.id,old.payload);
  old_draws:=(old.payload->'entries'->>'online-tournament:mock-draw-config:v1')::jsonb;
 end if;
 select coalesce(jsonb_object_agg(value->>'matchId',value),'{}') into result_index from jsonb_array_elements(results);
 for stage in select value from jsonb_array_elements(h->'stages') where value->>'type' in ('GROUPS','ROUND_ROBIN') loop
  sid:=stage->>'id';
  if not coalesce(life->'startedStageIds' ? sid,false) then continue; end if;
  entrants:=life->'stageEntrants'->sid;
  if jsonb_typeof(entrants) is distinct from 'array' then raise exception 'started round robin needs entrants' using errcode='22023'; end if;
  if tg_op='UPDATE' and coalesce(old_life->'startedStageIds' ? sid,false) and old_life->'stageEntrants'->sid is not null
   and entrants is distinct from old_life->'stageEntrants'->sid then raise exception 'started round robin field cannot change' using errcode='22023'; end if;
  assignments:=null;
  if stage->>'type'='GROUPS' then
   groups:=greatest(1,coalesce((stage->'settings'->>'groups')::int,1));
   if groups>4096 then raise exception 'invalid group count' using errcode='22023'; end if;
   select value->'groupAssignments' into assignments from jsonb_array_elements(draws) where value->>'stageId'=sid;
   if assignments is not null then
    if jsonb_typeof(assignments) is distinct from 'object' or (select count(*) from jsonb_object_keys(assignments))<>jsonb_array_length(entrants)
      or exists(select 1 from jsonb_each(assignments) j where not(entrants ? j.key) or jsonb_typeof(j.value)<>'number' or not coalesce((j.value#>>'{}') ~ '^[0-9]{1,4}$',false) or (j.value#>>'{}')::int>=groups)
    then raise exception 'invalid frozen group assignments' using errcode='22023'; end if;
   end if;
   if tg_op='UPDATE' and coalesce(old_life->'startedStageIds' ? sid,false) then
    select value->'groupAssignments' into old_assign from jsonb_array_elements(old_draws) where value->>'stageId'=sid;
    if exists(select 1 from jsonb_array_elements_text(entrants) with ordinality j(v,pos)
      where coalesce((old_assign->>v)::int,mod(pos-1,groups)::int) is distinct from coalesce((assignments->>v)::int,mod(pos-1,groups)::int)) then raise exception 'started group draw cannot change' using errcode='22023'; end if;
    if (select s->'settings'->'groups' from jsonb_array_elements(old_h->'stages') s where s->>'id'=sid) is distinct from stage->'settings'->'groups' then raise exception 'started group count cannot change' using errcode='22023'; end if;
   end if;
  end if;
  if jsonb_array_length(entrants)<2 then raise exception 'round robin needs at least two entrants' using errcode='22023'; end if;
  if stage->>'type'='GROUPS' then
   if exists(select 1 from generate_series(0,groups-1) g where (select count(*) from jsonb_array_elements_text(entrants) with ordinality j(v,pos) where coalesce((assignments->>v)::int,mod(pos-1,groups)::int)=g)<2)
   then raise exception 'started group is empty or has one entrant' using errcode='22023'; end if;
   select coalesce(sum(n*(n-1)/2),0) into expected_count from (
    select count(*) n from jsonb_array_elements_text(entrants) with ordinality j(v,pos)
    group by coalesce((assignments->>v)::int,mod(pos-1,groups)::int)
   ) counts;
  else expected_count:=jsonb_array_length(entrants)::bigint*(jsonb_array_length(entrants)-1)/2;
  end if;
  if coalesce(life->'completedStageIds' ? sid,false) then
   select count(*) into recorded_count from jsonb_array_elements(results) r where starts_with(r->>'matchId',sid||'-') and not starts_with(r->>'matchId',sid||'-tie-') and r->>'status'='FINISHED';
   if recorded_count<>expected_count then raise exception 'round robin phase has unfinished fixtures' using errcode='22023'; end if;
  end if;
  active_ids:='{}';
  for item in select value from jsonb_array_elements(results||runtime) where starts_with(value->>'matchId',sid||'-') loop
   if item->>'status'='CANCELLED' and item->>'startedAt' is null and jsonb_array_length(coalesce(item->'sets','[]'::jsonb))=0 then continue; end if;
   pair:=case when starts_with(item->>'matchId',sid||'-tie-') then tournament_private.tie_game(e,sid,item->>'matchId') else tournament_private.round_robin_pair(stage,entrants,assignments,item->>'matchId') end;
   if pair is null then raise exception 'unknown round robin match' using errcode='22023'; end if;
   if item ? 'forcedWinner' and not coalesce(item->>'forcedWinner' in (pair->>0,pair->>1,'ot:slot:unclaimed'),false) then raise exception 'forced winner outside round robin pairing' using errcode='22023'; end if;
   -- Only runtime records hold a real table; the result record may repeat the
   -- same ID. Check active assignments independently in the second loop.
  end loop;
  if not coalesce(life->'completedStageIds' ? sid,false) and h->>'status' in ('RUNNING','PAUSED') then
   for item in select value from jsonb_array_elements(runtime) where starts_with(value->>'matchId',sid||'-') and value->>'status' in ('LIVE','READY','CONFIRMATION') and value->>'table' like 'Tisch %' loop
    if result_index->(item->>'matchId')->>'status' in ('FINISHED','CANCELLED') then continue; end if;
    pair:=case when starts_with(item->>'matchId',sid||'-tie-') then tournament_private.tie_game(e,sid,item->>'matchId') else tournament_private.round_robin_pair(stage,entrants,assignments,item->>'matchId') end;
    foreach pid in array array[pair->>0,pair->>1] loop
     if pid=any(active_ids) then raise exception 'duplicate active round robin participant' using errcode='22023'; end if;
     active_ids:=array_append(active_ids,pid);
    end loop;
   end loop;
  end if;
 end loop;
 return new;
end $$;

create or replace function tournament_private.round_robin_report_pair_valid(f tournament_private.online_report_fixtures,t tournament_private.online_tournaments) returns boolean
language plpgsql stable set search_path='' as $$
declare e jsonb:=t.payload->'entries'; stage jsonb; entrants jsonb; assignments jsonb; pair jsonb;
begin
 select value into stage from jsonb_array_elements(tournament_private.report_header(t.id,t.payload)->'stages') where value->>'type' in ('GROUPS','ROUND_ROBIN') and starts_with(f.match_id,(value->>'id')||'-');
 if stage is null then return true; end if;
 entrants:=((e->>'online-tournament:mock-phase-lifecycle:v1')::jsonb)->0->'stageEntrants'->(stage->>'id');
 if entrants is null then return true; end if;
 select value->'groupAssignments' into assignments from jsonb_array_elements((e->>'online-tournament:mock-draw-config:v1')::jsonb) where value->>'stageId'=stage->>'id';
 pair:=case when starts_with(f.match_id,(stage->>'id')||'-tie-') then tournament_private.tie_game(e,(stage->>'id'),f.match_id) else tournament_private.round_robin_pair(stage,entrants,assignments,f.match_id) end;
 return coalesce(pair->>0=f.a_id and pair->>1=f.b_id,false);
end $$;

create or replace function tournament_private.validate_online_corrections() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  old_e jsonb:=old.payload->'entries'; new_e jsonb:=new.payload->'entries';
  t jsonb:=((old_e->>('online-tournament:local-prototype-tournaments:v1:record:'||old.id))::jsonb)->'tournament';
  old_results jsonb:=(old_e->>'online-tournament:mock-match-results:v2')::jsonb;
  new_results jsonb:=(new_e->>'online-tournament:mock-match-results:v2')::jsonb;
  old_runtime jsonb:=(old_e->>'online-tournament:mock-match-runtime:v1')::jsonb;
  started jsonb:=coalesce(((old_e->>'online-tournament:mock-phase-lifecycle:v1')::jsonb)->0->'startedStageIds','[]'::jsonb);
  r jsonb; replacement jsonb; stage jsonb; s_id text; match_id text; suffix text; prefix text; round_no integer;
  dep boolean; terminal boolean; entrant_count integer; final_round integer;
  life jsonb:=((old_e->>'online-tournament:mock-phase-lifecycle:v1')::jsonb)->0;
begin
  terminal:=t->>'status' in ('FINISHED','ABORTED');
  for r in select value from jsonb_array_elements(old_results) loop
    if r->>'status'<>'FINISHED' then continue; end if;
    match_id:=r->>'matchId';
    select value into replacement from jsonb_array_elements(new_results) where value->>'matchId'=match_id;
    if (r - array['confirmedA','confirmedB','adminConfirmed','reviewConfirmed','finishedAt']) is not distinct from
       (replacement - array['confirmedA','confirmedB','adminConfirmed','reviewConfirmed','finishedAt']) then continue; end if;
    if terminal or r->>'thirdPlaceSkipped'='true' then raise exception 'finished result locked' using errcode='22023'; end if;
    select value into stage from jsonb_array_elements(t->'stages') where starts_with(match_id,(value->>'id')||'-') limit 1;
    if stage is null then continue; end if;
    s_id:=stage->>'id';
    select exists(select 1 from jsonb_array_elements(t->'stages') s
      where (s->>'orderIndex')::integer>(stage->>'orderIndex')::integer and s->>'type'<>'BREAK' and started ? (s->>'id')) into dep;
    if dep then raise exception 'dependent phase already started' using errcode='22023'; end if;
    suffix:=substring(match_id from length(s_id)+2);
    -- Swiss cutoff deciding sets have sequential winner dependencies.
    if stage->>'type'='SWISS' and suffix ~ '^sw-cutoff-set-m[1-9][0-9]{0,5}$' then
      round_no:=substring(suffix from '-m([0-9]+)$')::int;
      select exists(
        select 1 from jsonb_array_elements(old_runtime||old_results) e
        where starts_with(e->>'matchId',s_id||'-sw-cutoff-set-m')
        and (e->>'startedAt' is not null or e->>'status'='FINISHED' or jsonb_array_length(coalesce(e->'sets','[]'::jsonb))>0)
        and case when substring(e->>'matchId' from length(s_id)+2) ~ '^sw-cutoff-set-m[1-9][0-9]{0,5}$'
          then substring(e->>'matchId' from '-m([0-9]+)$')::int>round_no else false end
      ) into dep;
      if dep then raise exception 'dependent cutoff match already started' using errcode='22023'; end if;
    end if;
    prefix:=case when suffix ~ '^sw-r[0-9]+-m[0-9]+$' then 'sw-r'
      when suffix ~ '^r[0-9]+-m[0-9]+$' then 'r' else null end;
    if prefix is null then continue; end if;
    round_no:=substring(suffix from ('^'||prefix||'([0-9]+)-'))::integer;
    -- Bronze and final are on the same level. Freeze only earlier rounds
    -- and derive the bracket depth from the actual qualified stage roster.
    if stage->>'type'='KNOCKOUT' and prefix='r' then
      entrant_count:=coalesce(jsonb_array_length(life->'stageEntrants'->s_id),
        jsonb_array_length(t->'participantNames'));
      final_round:=ceil(log(2::numeric,greatest(2,entrant_count)::numeric))::int;
      if round_no<final_round and exists(
        select 1 from jsonb_array_elements(old_runtime||old_results) e
        where e->>'matchId'=s_id||'-third-place'
        and not coalesce(r ? 'forcedWinner' and replacement->>'forcedWinner'='ot:slot:unclaimed'
          and e ? 'forcedWinner' and e->'sets'='[]' and e->>'startedAt' is null and e->>'reviewConfirmed' is distinct from 'true'
          and not exists(select from jsonb_array_elements(new_results) j where j->>'matchId'=s_id||'-third-place'),false)
        and (e->>'startedAt' is not null or e->>'status'='FINISHED' or jsonb_array_length(coalesce(e->'sets','[]'::jsonb))>0)
      ) then raise exception 'dependent third-place match already started' using errcode='22023'; end if;
    end if;
    select exists(
      select 1 from (
        select value from jsonb_array_elements(old_runtime) where value->>'startedAt' is not null
        union all select value from jsonb_array_elements(old_results) where value->>'status'='FINISHED' or jsonb_array_length(value->'sets')>0
      ) e where starts_with(e.value->>'matchId',s_id||'-'||prefix)
      and case when substring(e.value->>'matchId' from length(s_id)+2) ~ ('^'||prefix||'[0-9]+-m[0-9]+$')
        then substring(substring(e.value->>'matchId' from length(s_id)+2) from ('^'||prefix||'([0-9]+)-'))::integer > round_no else false end
    ) into dep;
    if dep then raise exception 'dependent round already started' using errcode='22023'; end if;
  end loop;
  return new;
end $$;

create or replace function tournament_private.validate_ep3_sport() returns trigger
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
     -- A second withdrawal in the same semifinal can void an unplayed, provisional bronze walkover.
     if current_result is null and old_result->>'reviewConfirmed' is distinct from 'true' and old_result->'sets'='[]'
       and exists(select from jsonb_array_elements(old_h->'stages') k
         cross join lateral jsonb_array_elements((old_e->>'online-tournament:mock-match-results:v2')::jsonb) p
         where k->>'type'='KNOCKOUT' and old_result->>'matchId'=(k->>'id')||'-third-place'
         and p ? 'forcedWinner' and p->>'forcedWinner'<>'ot:slot:unclaimed'
         and p->>'matchId' in ((k->>'id')||'-r'||(ceil(log(2::numeric,jsonb_array_length(old_life->'stageEntrants'->(k->>'id'))::numeric))::int-1)||'-m1',
            (k->>'id')||'-r'||(ceil(log(2::numeric,jsonb_array_length(old_life->'stageEntrants'->(k->>'id'))::numeric))::int-1)||'-m2')
         and result_index->(p->>'matchId')->>'forcedWinner'='ot:slot:unclaimed') then continue; end if;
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
