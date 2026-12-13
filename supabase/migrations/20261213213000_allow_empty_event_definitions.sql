-- Allow empty event drafts while preserving ownership, locks and retry semantics.
create or replace function tournament_private.save_event_definition(p_id uuid,p_expected_revision integer,p_name text,p_members text[],p_capacity integer,p_venue jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare owner uuid:=tournament_private.owner_account(); old tournament_private.online_events; current_members text[]; m text; i integer:=0;
begin
 if p_id is null or p_expected_revision is null or p_expected_revision<0 or p_expected_revision>=2147483647
  or p_name is null or length(btrim(p_name)) not between 1 and 100 or p_members is null or cardinality(p_members) not between 0 and 500
  or array_position(p_members,null) is not null or (select count(distinct value) from unnest(p_members) value)<>cardinality(p_members)
  or exists(select 1 from unnest(p_members) value where value!~'^local-[a-zA-Z0-9-]{1,140}$') then raise exception 'invalid event definition' using errcode='22023';end if;
 perform tournament_private.validate_event_venue(p_capacity,p_venue,p_members);
 perform pg_advisory_xact_lock(hashtextextended('online-events:'||owner::text,0));
 -- Acquire member locks in consistent order. Ownership and archive checks
 -- are made against the same protected tournament records.
 for m in select value from unnest(p_members) value order by value loop
  perform pg_advisory_xact_lock(hashtextextended(m,0));
  if not exists(select 1 from tournament_private.online_tournaments t where t.id=m and t.owner_id=owner)
   or exists(select 1 from tournament_private.online_archives a where a.tournament_id=m) then raise exception 'event member unavailable' using errcode='42501';end if;
 end loop;
 select * into old from tournament_private.online_events e where e.id=p_id and e.owner_id=owner for update;
 if found then
  select coalesce(array_agg(tournament_id order by position),'{}'::text[]) into current_members from tournament_private.online_event_members where event_id=p_id;
  -- Same expected revision and exact payload allow a safe retry after lost reply.
  if old.revision=p_expected_revision+1 and old.name=btrim(p_name) and old.capacity is not distinct from p_capacity and old.venue is not distinct from p_venue and current_members=p_members then return tournament_private.event_definition_json(p_id);end if;
  if old.revision<>p_expected_revision then raise exception 'event revision conflict' using errcode='40001';end if;
 else
  if p_expected_revision<>0 then raise exception 'event unavailable' using errcode='42501';end if;
 end if;
 if exists(select 1 from tournament_private.online_event_members em where em.tournament_id=any(p_members) and em.event_id<>p_id) then raise exception 'event member already assigned' using errcode='23505';end if;
 if p_expected_revision=0 then
  insert into tournament_private.online_events(id,owner_id,name,revision,capacity,venue) values(p_id,owner,btrim(p_name),1,p_capacity,p_venue) on conflict(id) do nothing;
  if not found then raise exception 'event unavailable' using errcode='42501';end if;
 else
  update tournament_private.online_events set name=btrim(p_name),revision=p_expected_revision+1,capacity=p_capacity,venue=p_venue,updated_at=now() where id=p_id and owner_id=owner;
 end if;
 delete from tournament_private.online_event_members where event_id=p_id;
 foreach m in array p_members loop
  i:=i+1;insert into tournament_private.online_event_members(event_id,tournament_id,position) values(p_id,m,i);
 end loop;
 return tournament_private.event_definition_json(p_id);
end $$;

