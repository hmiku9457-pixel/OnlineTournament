-- Owner-scoped online event definitions. No public event or participant data.
-- Sporting snapshots and their existing workspace leases remain unchanged.
create table tournament_private.online_events (
 id uuid primary key,
 owner_id uuid not null references auth.users(id) on delete cascade,
 name text not null check(length(btrim(name)) between 1 and 100),
 revision integer not null check(revision>=1),
 capacity integer check(capacity between 1 and 9999),
 venue jsonb,
 updated_at timestamptz not null default now()
);
create index online_events_owner_idx on tournament_private.online_events(owner_id,id);
create table tournament_private.online_event_members (
 event_id uuid not null references tournament_private.online_events(id) on delete cascade,
 tournament_id text not null references tournament_private.online_tournaments(id) on delete restrict,
 position integer not null check(position between 1 and 500),
 primary key(event_id,tournament_id),
 unique(tournament_id),
 unique(event_id,position)
);
alter table tournament_private.online_events enable row level security;
alter table tournament_private.online_event_members enable row level security;
revoke all on tournament_private.online_events,tournament_private.online_event_members from public,anon,authenticated;

create function tournament_private.validate_event_venue(p_capacity integer,p_venue jsonb,p_members text[])
returns void language plpgsql immutable security invoker set search_path='' as $$
declare
 n integer; columns integer; rows integer; cell text; item jsonb; ord bigint; desk_count integer:=0;
 seen integer[]:='{}'; num integer; k text; v jsonb; dock text;
begin
 if p_capacity is not null and p_capacity not between 1 and 9999 then raise exception 'invalid capacity' using errcode='22023';end if;
 if p_venue is null then return;end if;
 if jsonb_typeof(p_venue) is distinct from 'object' or octet_length(p_venue::text)>524288
    or jsonb_typeof(p_venue->'tableCount') is distinct from 'number'
    or jsonb_typeof(p_venue->'layout') is distinct from 'object'
    or jsonb_typeof(p_venue->'tables') is distinct from 'array'
    or jsonb_typeof(p_venue->'limits') is distinct from 'object'
    or p_venue->>'tableCount' !~ '^[1-9][0-9]{0,2}$' then raise exception 'invalid venue' using errcode='22023';end if;
 n:=(p_venue->>'tableCount')::int;
 if n>200 or p_capacity is distinct from n or jsonb_array_length(p_venue->'tables')<>n then raise exception 'invalid table count' using errcode='22023';end if;
 if jsonb_typeof(p_venue->'layout'->'columns') is distinct from 'number'
    or jsonb_typeof(p_venue->'layout'->'rows') is distinct from 'number'
    or p_venue->'layout'->>'columns' !~ '^[1-9][0-9]{0,2}$'
    or p_venue->'layout'->>'rows' !~ '^[1-9][0-9]{0,2}$'
    or jsonb_typeof(p_venue->'layout'->'cells') is distinct from 'array'
    or jsonb_typeof(p_venue->'layout'->'deskDock') is distinct from 'string' then raise exception 'invalid layout' using errcode='22023';end if;
 columns:=(p_venue->'layout'->>'columns')::int;rows:=(p_venue->'layout'->>'rows')::int;dock:=p_venue->'layout'->>'deskDock';
 if columns>200 or rows>200 or columns*rows>12000 or jsonb_array_length(p_venue->'layout'->'cells')<>columns*rows or dock not in ('none','top','right','bottom','left') then raise exception 'invalid layout dimensions' using errcode='22023';end if;
 for item in select value from jsonb_array_elements(p_venue->'layout'->'cells') loop
  if jsonb_typeof(item) is distinct from 'string' then raise exception 'invalid layout cell' using errcode='22023';end if;
  cell:=item#>>'{}';
  if cell='desk' then desk_count:=desk_count+1;
  elsif cell in ('','space') then null;
  elsif cell~'^table:[1-9][0-9]{0,2}$' then
   num:=substring(cell from 7)::int;
   if num>n or num=any(seen) then raise exception 'duplicate or invalid table' using errcode='22023';end if;
   seen:=array_append(seen,num);
  else raise exception 'invalid layout cell' using errcode='22023';end if;
 end loop;
 if cardinality(seen)<>n or desk_count>1 or (desk_count>0 and dock<>'none') then raise exception 'incomplete layout' using errcode='22023';end if;
 for item,ord in select value,ordinality from jsonb_array_elements(p_venue->'tables') with ordinality loop
  if jsonb_typeof(item) is distinct from 'object' or jsonb_typeof(item->'number') is distinct from 'number'
   or item->>'number' is distinct from ord::text or jsonb_typeof(item->'blocked') is distinct from 'boolean'
   or coalesce(jsonb_typeof(item->'reservedFor'),'missing') not in ('null','string')
   or (jsonb_typeof(item->'reservedFor')='string' and not(item->>'reservedFor'=any(p_members))) then raise exception 'invalid table rule' using errcode='22023';end if;
 end loop;
 for k,v in select key,value from jsonb_each(p_venue->'limits') loop
  if not(k=any(p_members)) or jsonb_typeof(v) is distinct from 'number' or v::text !~ '^[1-9][0-9]{0,2}$' then raise exception 'invalid table limit' using errcode='22023';end if;
  if (v::text)::int>n then raise exception 'invalid table limit' using errcode='22023';end if;
 end loop;
end $$;

create function tournament_private.event_definition_json(p_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',e.id,'revision',e.revision,'name',e.name,'source','online','ownerId',e.owner_id,'capacity',e.capacity,'cloud',true,
 'members',coalesce((select jsonb_agg(m.tournament_id order by m.position) from tournament_private.online_event_members m where m.event_id=e.id),'[]'::jsonb))
 || case when e.venue is null then '{}'::jsonb else jsonb_build_object('venue',e.venue) end
 from tournament_private.online_events e where e.id=p_id;
$$;

create function tournament_private.list_event_definitions()
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(tournament_private.event_definition_json(e.id) order by e.name,e.id),'[]'::jsonb)
 from tournament_private.online_events e where e.owner_id=tournament_private.owner_account();
$$;

create function tournament_private.save_event_definition(p_id uuid,p_expected_revision integer,p_name text,p_members text[],p_capacity integer,p_venue jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare owner uuid:=tournament_private.owner_account(); old tournament_private.online_events; current_members text[]; m text; i integer:=0;
begin
 if p_id is null or p_expected_revision is null or p_expected_revision<0 or p_expected_revision>=2147483647
  or p_name is null or length(btrim(p_name)) not between 1 and 100 or p_members is null or cardinality(p_members) not between 1 and 500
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
  select array_agg(tournament_id order by position) into current_members from tournament_private.online_event_members where event_id=p_id;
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

create function tournament_private.delete_event_definition(p_id uuid,p_revision integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare owner uuid:=tournament_private.owner_account(); current_revision integer;
begin
 perform pg_advisory_xact_lock(hashtextextended('online-events:'||owner::text,0));
 select revision into current_revision from tournament_private.online_events where id=p_id and owner_id=owner for update;
 if not found then raise exception 'event unavailable' using errcode='42501';end if;
 if p_revision is distinct from current_revision then raise exception 'event revision conflict' using errcode='40001';end if;
 delete from tournament_private.online_events where id=p_id and owner_id=owner;
 return true;
end $$;

create function public.list_online_event_definitions()
returns jsonb language sql stable security invoker set search_path='' as $$select tournament_private.list_event_definitions();$$;
create function public.save_online_event_definition(p_id uuid,p_expected_revision integer,p_name text,p_members text[],p_capacity integer,p_venue jsonb)
returns jsonb language sql security invoker set search_path='' as $$select tournament_private.save_event_definition(p_id,p_expected_revision,p_name,p_members,p_capacity,p_venue);$$;
create function public.delete_online_event_definition(p_id uuid,p_revision integer)
returns boolean language sql security invoker set search_path='' as $$select tournament_private.delete_event_definition(p_id,p_revision);$$;

revoke all on function tournament_private.validate_event_venue(integer,jsonb,text[]),tournament_private.event_definition_json(uuid),tournament_private.list_event_definitions(),tournament_private.save_event_definition(uuid,integer,text,text[],integer,jsonb),tournament_private.delete_event_definition(uuid,integer),public.list_online_event_definitions(),public.save_online_event_definition(uuid,integer,text,text[],integer,jsonb),public.delete_online_event_definition(uuid,integer) from public,anon,authenticated;
grant execute on function tournament_private.list_event_definitions(),tournament_private.save_event_definition(uuid,integer,text,text[],integer,jsonb),tournament_private.delete_event_definition(uuid,integer),public.list_online_event_definitions(),public.save_online_event_definition(uuid,integer,text,text[],integer,jsonb),public.delete_online_event_definition(uuid,integer) to authenticated;
