-- EVGO careers page, part 2: lets applicants correct their application.
-- Run once in Supabase dashboard > SQL Editor, after careers.sql. It only adds columns;
-- applications already received are not changed. Safe to run again.
alter table public.job_applications
  add column if not exists edit_token_hash text,             -- SHA-256 of the private edit link; the link itself is never stored
  add column if not exists edit_expires_at timestamptz,
  add column if not exists edits           integer not null default 0,
  add column if not exists updated_at      timestamptz,
  add column if not exists history         jsonb   not null default '[]'::jsonb;  -- what each correction changed: [{ at, changes: [[field, old, new]] }]
create unique index if not exists job_applications_edit_token on public.job_applications (edit_token_hash);
