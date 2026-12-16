-- AXEL EDITOR PRO V3.0 — Supabase database setup
-- Run this entire file in Supabase Dashboard > SQL Editor.
-- IMPORTANT: after creating your account, replace the UUID below with your own auth.users.id
-- to make yourself the first administrator.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  username text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  role text not null default 'member' check (role in ('member','admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text not null default '' check (char_length(content) <= 2000),
  media_path text,
  media_type text,
  created_at timestamptz not null default now(),
  constraint post_has_content_or_media check (char_length(trim(content)) > 0 or media_path is not null)
);

create table if not exists public.likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id,user_id)
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 500),
  created_at timestamptz not null default now()
);

create table if not exists public.follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  following_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id,following_id),
  check (follower_id <> following_id)
);

create index if not exists posts_created_at_idx on public.posts(created_at desc);
create index if not exists posts_user_id_idx on public.posts(user_id);
create index if not exists comments_post_id_idx on public.comments(post_id);
create index if not exists profiles_status_idx on public.profiles(status);

-- Create a profile automatically for every new auth user. New users are always pending.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_username text;
  requested_name text;
begin
  requested_username := lower(coalesce(new.raw_user_meta_data ->> 'username','creator_' || substr(new.id::text,1,8)));
  requested_name := coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'),''),'New Creator');
  insert into public.profiles(id,display_name,username,status,role)
  values(new.id, left(requested_name,40), requested_username, 'pending', 'member');
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

-- Helper functions keep role/status checks consistent and avoid recursive profile RLS.
create or replace function public.is_approved_member()
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.profiles p where p.id=auth.uid() and p.status='approved') $$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='admin') $$;

revoke all on function public.is_approved_member() from public;
revoke all on function public.is_admin() from public;
grant execute on function public.is_approved_member() to authenticated;
grant execute on function public.is_admin() to authenticated;

-- Prevent ordinary members from changing protected account fields even through direct API calls.
create or replace function public.protect_profile_fields()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.status is distinct from old.status or new.role is distinct from old.role or new.username is distinct from old.username then
      raise exception 'Only an administrator can change membership status, role or username.';
    end if;
  end if;
  return new;
end;
$$;

create trigger protect_profile_fields_before_update before update on public.profiles for each row execute function public.protect_profile_fields();

alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.likes enable row level security;
alter table public.comments enable row level security;
alter table public.follows enable row level security;

-- Users can see their own status while approved members can discover approved profiles.
create policy "profile read self or approved directory" on public.profiles
for select to authenticated
using (id=auth.uid() or (public.is_approved_member() and status='approved') or public.is_admin());

-- A user can edit only their display name; username/status/role are not client-editable.
create policy "profile update own display name" on public.profiles
for update to authenticated
using (id=auth.uid() and status='approved')
with check (id=auth.uid() and status='approved' and role='member');

create policy "admin updates membership" on public.profiles
for update to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy "approved members read posts" on public.posts
for select to authenticated using (public.is_approved_member() or public.is_admin());
create policy "approved members create own posts" on public.posts
for insert to authenticated with check (user_id=auth.uid() and public.is_approved_member());
create policy "authors or admins delete posts" on public.posts
for delete to authenticated using (user_id=auth.uid() or public.is_admin());

create policy "approved members read likes" on public.likes
for select to authenticated using (public.is_approved_member() or public.is_admin());
create policy "members like as self" on public.likes
for insert to authenticated with check (user_id=auth.uid() and public.is_approved_member());
create policy "members unlike as self" on public.likes
for delete to authenticated using (user_id=auth.uid() or public.is_admin());

create policy "approved members read comments" on public.comments
for select to authenticated using (public.is_approved_member() or public.is_admin());
create policy "members comment as self" on public.comments
for insert to authenticated with check (user_id=auth.uid() and public.is_approved_member());
create policy "authors or admins delete comments" on public.comments
for delete to authenticated using (user_id=auth.uid() or public.is_admin());

create policy "approved members read follows" on public.follows
for select to authenticated using (public.is_approved_member() or public.is_admin());
create policy "members follow as self" on public.follows
for insert to authenticated with check (follower_id=auth.uid() and public.is_approved_member());
create policy "members unfollow as self" on public.follows
for delete to authenticated using (follower_id=auth.uid() or public.is_admin());

-- Media bucket. Files are private; the app creates short-lived signed URLs for approved members.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('community-media','community-media',false,20971520,array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm'])
on conflict(id) do update set public=false,file_size_limit=20971520,
allowed_mime_types=array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm'];

create policy "approved members upload own media folder" on storage.objects
for insert to authenticated
with check (bucket_id='community-media' and (storage.foldername(name))[1]=auth.uid()::text and public.is_approved_member());

create policy "approved members read community media" on storage.objects
for select to authenticated
using (bucket_id='community-media' and (public.is_approved_member() or public.is_admin()));

create policy "owners or admins delete media" on storage.objects
for delete to authenticated
using (bucket_id='community-media' and ((storage.foldername(name))[1]=auth.uid()::text or public.is_admin()));

-- FIRST ADMIN SETUP:
-- 1) Sign up through the website and confirm your email.
-- 2) In Supabase > Authentication > Users, copy your user UUID.
-- 3) Run the following after replacing YOUR_AUTH_USER_UUID:
-- update public.profiles set role='admin', status='approved'
-- where id='YOUR_AUTH_USER_UUID';
