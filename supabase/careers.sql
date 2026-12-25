-- EVGO careers page: run once in Supabase dashboard > SQL Editor > New query.
-- Adds one table and one private file folder. Nothing existing is changed.
-- Only the "careers" Edge Function (service role) can write or read them; the website cannot.
create table if not exists public.job_applications (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  position    text not null,
  full_name   text not null,
  email       text not null,
  phone       text not null,
  city        text,
  experience  text,
  details     jsonb not null default '[]'::jsonb,
  message     text,
  files       jsonb not null default '[]'::jsonb,  -- [{ kind (Photo, Resume, Other), name, path, size }]
  ip          text,
  user_agent  text,
  emailed     boolean not null default false,
  email_error text
);
create index if not exists job_applications_created_at on public.job_applications (created_at desc);
create index if not exists job_applications_ip_time on public.job_applications (ip, created_at desc);
alter table public.job_applications enable row level security;
revoke all on public.job_applications from anon, authenticated;
grant usage on schema public to service_role;
grant select, insert, update, delete on public.job_applications to service_role;

-- Private folder for resumes and other attachments. No storage policies are added,
-- so visitors and signed-in users cannot list or open the files.
insert into storage.buckets (id, name, public, file_size_limit)
values ('job-applications', 'job-applications', false, 5242880)
on conflict (id) do nothing;
