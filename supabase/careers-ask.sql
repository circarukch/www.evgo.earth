-- EVGO careers, asking applicants for missing details: run once in Supabase dashboard > SQL Editor > New query.
-- Adds one column that remembers when an applicant was last asked. Existing applications are not changed.
alter table public.job_applications add column if not exists asked_at timestamptz;
grant select (asked_at) on public.job_applications to authenticated; -- only people in careers_viewers see any rows
notify pgrst, 'reload schema';
