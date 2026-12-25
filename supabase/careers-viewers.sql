-- EVGO job applications page (www.evgo.earth/applications/): run once in Supabase dashboard > SQL Editor > New query.
-- Lets only the people listed in careers_viewers read job applications and their files after signing in.
-- Existing applications are not changed. Nobody can add, change or delete anything from that page.
create table if not exists public.careers_viewers (
  email text primary key check (email = lower(email))
);
alter table public.careers_viewers enable row level security;
revoke all on public.careers_viewers from anon, authenticated;
-- To give someone else access later, add their email in lower case here and run this line again.
insert into public.careers_viewers (email) values ('ukch@evgo.earth') on conflict do nothing;

create or replace function public.careers_can_view() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from careers_viewers v where v.email = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
revoke execute on function public.careers_can_view() from public, anon;
grant execute on function public.careers_can_view() to authenticated;

-- The columns with the private edit link, IP address and browser stay hidden.
grant select (id, created_at, updated_at, position, full_name, email, phone, city, experience, details, message, files, resume)
  on public.job_applications to authenticated;
drop policy if exists "viewers read" on public.job_applications;
create policy "viewers read" on public.job_applications for select to authenticated using (public.careers_can_view());

drop policy if exists "job application files viewers read" on storage.objects;
create policy "job application files viewers read" on storage.objects for select to authenticated
  using (bucket_id = 'job-applications' and public.careers_can_view());
notify pgrst, 'reload schema';
