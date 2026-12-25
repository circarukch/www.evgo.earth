-- EVGO careers page, resume details: run once in Supabase dashboard > SQL Editor > New query.
-- Adds one column to job_applications for the work history, education, skills and languages
-- typed into the form. Existing applications are not changed.
alter table public.job_applications add column if not exists resume jsonb not null default '{}'::jsonb;
