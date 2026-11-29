-- Tableau : base de données Supabase
-- À exécuter une seule fois : Supabase → SQL Editor → New query → coller tout le fichier → Run.
-- Sécurité : chacun ne voit que ses tableaux et ceux qu'on lui a partagés (Row Level Security).

-- ============ Tableaux ============

create table if not exists public.boards (
  id text primary key,
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null default '',
  icon text not null default '📋',
  data jsonb not null default '{"title": "", "nodes": {}, "links": {}}'::jsonb,
  share_code text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.board_members (
  board_id text not null references public.boards (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (board_id, user_id)
);

create index if not exists board_members_user_idx on public.board_members (user_id);

-- Vrai si l'utilisateur connecté a accès au tableau
create or replace function public.is_board_member(p_board text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.board_members m
    where m.board_id = p_board and m.user_id = (select auth.uid())
  );
$$;

-- Le créateur d'un tableau en devient automatiquement membre
create or replace function public.add_owner_as_member()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.board_members (board_id, user_id) values (new.id, new.owner) on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists boards_add_owner on public.boards;
create trigger boards_add_owner after insert on public.boards
  for each row execute function public.add_owner_as_member();

alter table public.boards enable row level security;
alter table public.board_members enable row level security;

revoke all on public.boards from anon, authenticated;
revoke all on public.board_members from anon, authenticated;
grant select, insert, delete on public.boards to authenticated;
grant update (title, icon, data, share_code, updated_at) on public.boards to authenticated;
grant select, delete on public.board_members to authenticated;

drop policy if exists boards_select on public.boards;
drop policy if exists boards_insert on public.boards;
drop policy if exists boards_update on public.boards;
drop policy if exists boards_delete on public.boards;
create policy boards_select on public.boards for select to authenticated
  using (owner = (select auth.uid()) or public.is_board_member(id));
create policy boards_insert on public.boards for insert to authenticated
  with check (owner = (select auth.uid()));
create policy boards_update on public.boards for update to authenticated
  using (public.is_board_member(id)) with check (public.is_board_member(id));
create policy boards_delete on public.boards for delete to authenticated
  using (owner = (select auth.uid()));

drop policy if exists members_select on public.board_members;
drop policy if exists members_delete on public.board_members;
create policy members_select on public.board_members for select to authenticated
  using (user_id = (select auth.uid()) or public.is_board_member(board_id));
create policy members_delete on public.board_members for delete to authenticated
  using (user_id = (select auth.uid()));

-- Applique une modification partielle (éléments ajoutés, modifiés ou supprimés)
-- sans écraser ce que les autres personnes ont changé en même temps.
create or replace function public.patch_board(
  p_id text,
  p_nodes jsonb default '{}'::jsonb,
  p_deleted text[] default '{}',
  p_links jsonb default '{}'::jsonb,
  p_deleted_links text[] default '{}',
  p_title text default null
) returns timestamptz
language plpgsql security invoker set search_path = ''
as $$
declare
  t timestamptz := now();
begin
  update public.boards b set
    data = jsonb_build_object(
      'title', coalesce(p_title, b.data ->> 'title', ''),
      'nodes', (coalesce(b.data -> 'nodes', '{}'::jsonb) - p_deleted) || coalesce(p_nodes, '{}'::jsonb),
      'links', (coalesce(b.data -> 'links', '{}'::jsonb) - p_deleted_links) || coalesce(p_links, '{}'::jsonb)
    ),
    title = coalesce(p_title, b.title),
    updated_at = t
  where b.id = p_id;
  if not found then
    raise exception 'Tableau introuvable ou accès refusé';
  end if;
  return t;
end;
$$;

-- Rejoindre un tableau grâce à son lien de partage
create or replace function public.join_board(p_code text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  b text;
begin
  if auth.uid() is null then
    raise exception 'Connexion requise';
  end if;
  select id into b from public.boards where share_code = p_code;
  if b is null then
    raise exception 'Lien de partage invalide';
  end if;
  insert into public.board_members (board_id, user_id) values (b, auth.uid()) on conflict do nothing;
  return b;
end;
$$;

revoke execute on function public.patch_board(text, jsonb, text[], jsonb, text[], text) from anon;
revoke execute on function public.join_board(text) from anon;
grant execute on function public.patch_board(text, jsonb, text[], jsonb, text[], text) to authenticated;
grant execute on function public.join_board(text) to authenticated;

-- ============ Réglages de chaque utilisateur (étiquettes) ============

create table if not exists public.settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  labels jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.settings enable row level security;
revoke all on public.settings from anon, authenticated;
grant select, insert, update on public.settings to authenticated;

drop policy if exists settings_select on public.settings;
drop policy if exists settings_insert on public.settings;
drop policy if exists settings_update on public.settings;
create policy settings_select on public.settings for select to authenticated
  using ((select auth.uid()) = user_id);
create policy settings_insert on public.settings for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy settings_update on public.settings for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- ============ Fichiers : privés, rangés par tableau, 50 Mo maximum ============

insert into storage.buckets (id, name, public, file_size_limit)
values ('files', 'files', false, 52428800)
on conflict (id) do nothing;

drop policy if exists files_select on storage.objects;
drop policy if exists files_insert on storage.objects;
drop policy if exists files_update on storage.objects;
drop policy if exists files_delete on storage.objects;
create policy files_select on storage.objects for select to authenticated
  using (bucket_id = 'files' and public.is_board_member((storage.foldername(name))[1]));
create policy files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and public.is_board_member((storage.foldername(name))[1]));
create policy files_update on storage.objects for update to authenticated
  using (bucket_id = 'files' and public.is_board_member((storage.foldername(name))[1]));
create policy files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'files' and public.is_board_member((storage.foldername(name))[1]));

-- ============ Temps réel : seuls les membres d'un tableau voient ce qui s'y passe ============

drop policy if exists realtime_board_read on realtime.messages;
drop policy if exists realtime_board_write on realtime.messages;
create policy realtime_board_read on realtime.messages for select to authenticated
  using (public.is_board_member(split_part((select realtime.topic()), ':', 2)));
create policy realtime_board_write on realtime.messages for insert to authenticated
  with check (public.is_board_member(split_part((select realtime.topic()), ':', 2)));

-- ============ Jauge de stockage ============

create or replace function public.storage_usage()
returns json
language sql stable security definer set search_path = ''
as $$
  select json_build_object(
    'total', coalesce(sum((o.metadata ->> 'size')::bigint), 0),
    'mine', coalesce(sum((o.metadata ->> 'size')::bigint) filter (
      where exists (
        select 1 from public.boards b
        where b.id = (storage.foldername(o.name))[1] and b.owner = (select auth.uid())
      )
    ), 0)
  )
  from storage.objects o
  where o.bucket_id = 'files';
$$;

revoke execute on function public.storage_usage() from public, anon;
grant execute on function public.storage_usage() to authenticated;
