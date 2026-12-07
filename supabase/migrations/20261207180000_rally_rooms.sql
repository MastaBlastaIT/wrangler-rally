begin;

create table public.rally_rooms (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 60),
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.rally_room_members (
  room_id uuid not null references public.rally_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  nickname text not null check (char_length(btrim(nickname)) between 1 and 32),
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index rally_room_members_user_idx on public.rally_room_members(user_id);

create table public.rally_room_invites (
  room_id uuid primary key references public.rally_rooms(id) on delete cascade,
  token uuid not null unique default gen_random_uuid()
);

create table public.rally_room_scores (
  room_id uuid not null,
  user_id uuid not null,
  best_score integer not null check (best_score between 0 and 10000),
  updated_at timestamptz not null default now(),
  primary key (room_id, user_id),
  foreign key (room_id, user_id) references public.rally_room_members(room_id, user_id) on delete cascade
);

alter table public.rally_rooms enable row level security;
alter table public.rally_room_members enable row level security;
alter table public.rally_room_invites enable row level security;
alter table public.rally_room_scores enable row level security;

revoke all on public.rally_rooms, public.rally_room_members, public.rally_room_invites, public.rally_room_scores
  from public, anon, authenticated;
grant select on public.rally_rooms, public.rally_room_members, public.rally_room_scores to authenticated;

create function public.rally_is_member(p_room_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.rally_room_members
    where room_id = p_room_id and user_id = auth.uid()
  );
$$;

create policy rally_rooms_read on public.rally_rooms for select to authenticated
  using (public.rally_is_member(id));
create policy rally_members_read on public.rally_room_members for select to authenticated
  using (public.rally_is_member(room_id));
create policy rally_scores_read on public.rally_room_scores for select to authenticated
  using (public.rally_is_member(room_id));

create function public.rally_create_room(p_title text, p_nickname text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
  new_room uuid;
begin
  if player is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if p_title is null or char_length(btrim(p_title)) not between 1 and 60
    or p_nickname is null or char_length(btrim(p_nickname)) not between 1 and 32 then
    raise exception 'Invalid room title or nickname' using errcode = '22023';
  end if;
  insert into public.rally_rooms (title, owner_id) values (btrim(p_title), player)
    returning id into new_room;
  insert into public.rally_room_members (room_id, user_id, nickname)
    values (new_room, player, btrim(p_nickname));
  insert into public.rally_room_invites (room_id) values (new_room);
  return new_room;
end;
$$;

create function public.rally_join_room(p_invite uuid, p_nickname text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
  joined_room uuid;
begin
  if player is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if p_nickname is null or char_length(btrim(p_nickname)) not between 1 and 32 then
    raise exception 'Invalid nickname' using errcode = '22023';
  end if;
  select room_id into joined_room from public.rally_room_invites where token = p_invite;
  if joined_room is null then
    raise exception 'Invalid invitation' using errcode = '22023';
  end if;
  insert into public.rally_room_members (room_id, user_id, nickname)
    values (joined_room, player, btrim(p_nickname))
    on conflict (room_id, user_id) do nothing;
  return joined_room;
end;
$$;

create function public.rally_room_invite(p_room_id uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  invitation uuid;
begin
  select invites.token into invitation from public.rally_rooms as rooms
    join public.rally_room_invites as invites on invites.room_id = rooms.id
    where rooms.id = p_room_id and rooms.owner_id = auth.uid();
  if invitation is null then
    raise exception 'Organizer access required' using errcode = '42501';
  end if;
  return invitation;
end;
$$;

create function public.rally_submit_score(p_room_id uuid, p_score integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
  record_score integer;
begin
  if not public.rally_is_member(p_room_id) then
    raise exception 'Room membership required' using errcode = '42501';
  end if;
  if p_score is null or p_score not between 0 and 10000 then
    raise exception 'Invalid score' using errcode = '22023';
  end if;
  insert into public.rally_room_scores as scores (room_id, user_id, best_score)
    values (p_room_id, player, p_score)
  on conflict (room_id, user_id) do update set
    best_score = greatest(scores.best_score, excluded.best_score),
    updated_at = case when excluded.best_score > scores.best_score then now() else scores.updated_at end
  returning best_score into record_score;
  return record_score;
end;
$$;

revoke all on function public.rally_is_member(uuid), public.rally_create_room(text, text),
  public.rally_join_room(uuid, text), public.rally_room_invite(uuid), public.rally_submit_score(uuid, integer)
  from public, anon, authenticated;
grant execute on function public.rally_is_member(uuid), public.rally_create_room(text, text),
  public.rally_join_room(uuid, text), public.rally_room_invite(uuid), public.rally_submit_score(uuid, integer)
  to authenticated;

commit;
