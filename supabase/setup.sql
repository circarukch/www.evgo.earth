-- EVGO Company documents: run once in Supabase dashboard > SQL Editor > New query.
-- Creates the private file bucket, the visitor and download log tables,
-- and security rules so only email-verified visitors can list and download files.

-- 1. Private bucket (files are never public; downloads use short-lived signed links)
insert into storage.buckets (id, name, public)
values ('documents', 'documents', false)
on conflict (id) do update set public = false;

-- 2. Verified visitors may list and download files in the bucket (read only)
drop policy if exists "verified visitors read documents" on storage.objects;
create policy "verified visitors read documents" on storage.objects
  for select to authenticated
  using (bucket_id = 'documents');

-- 3. Who verified (name, email, mobile)
create table if not exists public.document_visitors (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  email      text not null,
  full_name  text,
  phone      text,
  company    text,
  created_at timestamptz not null default now(),
  last_seen  timestamptz not null default now()
);
alter table public.document_visitors enable row level security;
drop policy if exists "own row select" on public.document_visitors;
drop policy if exists "own row insert" on public.document_visitors;
drop policy if exists "own row update" on public.document_visitors;
create policy "own row select" on public.document_visitors for select to authenticated using (auth.uid() = user_id);
create policy "own row insert" on public.document_visitors for insert to authenticated with check (auth.uid() = user_id);
create policy "own row update" on public.document_visitors for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 4. Which file each visitor downloaded, and when
create table if not exists public.document_downloads (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references auth.users (id) on delete cascade,
  file_name     text not null,
  downloaded_at timestamptz not null default now()
);
alter table public.document_downloads enable row level security;
drop policy if exists "own download insert" on public.document_downloads;
create policy "own download insert" on public.document_downloads for insert to authenticated with check (auth.uid() = user_id);

-- 5. One view for you to read in Table Editor / SQL: every download with the visitor's details
create or replace view public.document_download_log
with (security_invoker = true) as
select d.downloaded_at, v.full_name, v.email, v.phone, v.company, d.file_name
from public.document_downloads d
left join public.document_visitors v on v.user_id = d.user_id
order by d.downloaded_at desc;
revoke all on public.document_download_log from anon, authenticated;

-- 6. Table access for signed-in (verified) visitors. Row security above still limits
--    each visitor to their own rows. Needed on projects where new tables are not
--    exposed to the Data API automatically.
grant usage on schema public to authenticated;
grant select, insert, update on public.document_visitors to authenticated;
grant insert on public.document_downloads to authenticated;
