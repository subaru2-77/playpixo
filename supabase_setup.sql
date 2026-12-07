-- =====================================================================
-- PlayPixo cloud database setup (Supabase / Postgres)
--
-- How to use: Supabase dashboard -> SQL Editor -> New query -> paste this
-- whole file -> Run. Run it once, on a fresh project.
--
-- What it creates
--   games         every published game (the playable HTML + info)
--   game_sources  the editable Studio project; readable only if the game is
--                 open source or you are its author  (this is the "locked source")
--   game_likes    who liked what (changed only through toggle_like())
--   reports       "Report this game" messages (only you can read them, in the dashboard)
-- =====================================================================

create table public.games (
  id           uuid primary key default gen_random_uuid(),
  author_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  author_name  text not null check (char_length(author_name) between 1 and 40),
  title        text not null check (char_length(title) between 2 and 60),
  description  text not null default '' check (char_length(description) <= 500),
  thumb        text check (thumb is null or char_length(thumb) <= 60000),
  html         text not null check (char_length(html) <= 2000000),
  open_source  boolean not null default false,
  plays        integer not null default 0,
  likes        integer not null default 0,
  created_at   timestamptz not null default now()
);
create index games_created_idx on public.games (created_at desc);
create index games_author_idx  on public.games (author_id);

create table public.game_sources (
  game_id  uuid primary key references public.games (id) on delete cascade,
  project  jsonb not null
);

create table public.game_likes (
  game_id  uuid not null references public.games (id) on delete cascade,
  user_id  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  primary key (game_id, user_id)
);

create table public.reports (
  id           bigint generated always as identity primary key,
  game_id      uuid references public.games (id) on delete cascade,
  reporter_id  uuid default auth.uid() references auth.users (id) on delete set null,
  reason       text not null check (char_length(reason) between 3 and 300),
  created_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------- row level security
alter table public.games        enable row level security;
alter table public.game_sources enable row level security;
alter table public.game_likes   enable row level security;
alter table public.reports      enable row level security;

-- games: everyone can read; only logged-in authors can add / edit / delete their own
create policy "anyone can read games" on public.games
  for select using (true);
create policy "members can publish" on public.games
  for insert to authenticated with check (author_id = auth.uid());
create policy "owners can edit" on public.games
  for update to authenticated using (author_id = auth.uid()) with check (author_id = auth.uid());
create policy "owners can delete" on public.games
  for delete to authenticated using (author_id = auth.uid());

-- game_sources: the LOCK. Only open-source games, or your own, can be read.
create policy "read open or own sources" on public.game_sources
  for select using (exists (
    select 1 from public.games g
    where g.id = game_sources.game_id and (g.open_source or g.author_id = auth.uid())
  ));
create policy "owners add sources" on public.game_sources
  for insert to authenticated with check (exists (
    select 1 from public.games g
    where g.id = game_sources.game_id and g.author_id = auth.uid()
  ));

-- game_likes: you can see your own likes; changes go through toggle_like() below
create policy "see own likes" on public.game_likes
  for select to authenticated using (user_id = auth.uid());

-- reports: logged-in users can send one; nobody can read them from the website
create policy "members can report" on public.reports
  for insert to authenticated with check (reporter_id = auth.uid());

-- ---------------------------------------------------------------- column permissions
-- Stops people from setting their own play / like counts.
revoke insert, update on public.games from anon, authenticated;
grant  insert (author_name, title, description, thumb, html, open_source) on public.games to authenticated;
grant  update (title, description, thumb, open_source) on public.games to authenticated;

revoke all on public.game_likes from anon, authenticated;
grant  select on public.game_likes to authenticated;

revoke all on public.reports from anon, authenticated;
grant  insert (game_id, reason) on public.reports to authenticated;

-- ---------------------------------------------------------------- functions
create or replace function public.increment_plays(gid uuid) returns void
language sql security definer set search_path = public as $$
  update public.games set plays = plays + 1 where id = gid;
$$;
grant execute on function public.increment_plays(uuid) to anon, authenticated;

create or replace function public.toggle_like(gid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid   uuid := auth.uid();
  liked boolean;
  total integer;
begin
  if uid is null then raise exception 'Please log in to like games.'; end if;
  if exists (select 1 from public.game_likes where game_id = gid and user_id = uid) then
    delete from public.game_likes where game_id = gid and user_id = uid;
    liked := false;
  else
    insert into public.game_likes (game_id, user_id) values (gid, uid);
    liked := true;
  end if;
  update public.games g
     set likes = (select count(*) from public.game_likes l where l.game_id = gid)
   where g.id = gid
  returning g.likes into total;
  return jsonb_build_object('liked', liked, 'likes', coalesce(total, 0));
end $$;
revoke execute on function public.toggle_like(uuid) from public, anon;
grant  execute on function public.toggle_like(uuid) to authenticated;

-- Anti-spam: at most 5 new games per author per day. Change the 5 if you like.
create or replace function public.limit_publishing() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.games
       where author_id = new.author_id and created_at > now() - interval '1 day') >= 5 then
    raise exception 'You can publish up to 5 games per day. Please try again tomorrow.';
  end if;
  return new;
end $$;
create trigger games_limit_publishing
  before insert on public.games
  for each row execute function public.limit_publishing();
