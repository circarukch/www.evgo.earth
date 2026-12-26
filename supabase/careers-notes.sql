-- EVGO job applications page: notes and star ratings. Run once in Supabase dashboard > SQL Editor > New query.
-- Adds two new tables. The applications themselves are not changed, and applicants never see notes or stars.
-- Only the people listed in careers_viewers can read or write them.
create table if not exists public.careers_notes (
  id             bigint generated always as identity primary key,
  application_id bigint not null references public.job_applications (id) on delete cascade,
  body           text not null check (length(btrim(body)) between 1 and 4000),
  by_email       text not null,
  created_at     timestamptz not null default now(),
  edited_at      timestamptz
);
create index if not exists careers_notes_application on public.careers_notes (application_id);
create table if not exists public.careers_ratings (
  application_id bigint primary key references public.job_applications (id) on delete cascade,
  stars          smallint not null check (stars between 1 and 5),
  by_email       text not null,
  rated_at       timestamptz not null default now()
);

-- Who and when are filled in here, not by the page
create or replace function public.careers_notes_stamp() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then new.by_email := lower(coalesce(auth.jwt() ->> 'email', '')); else new.edited_at := now(); end if;
  return new;
end $$;
create or replace function public.careers_ratings_stamp() returns trigger language plpgsql set search_path = public as $$
begin
  new.by_email := lower(coalesce(auth.jwt() ->> 'email', '')); new.rated_at := now();
  return new;
end $$;
drop trigger if exists stamp on public.careers_notes;
create trigger stamp before insert or update on public.careers_notes for each row execute function public.careers_notes_stamp();
drop trigger if exists stamp on public.careers_ratings;
create trigger stamp before insert or update on public.careers_ratings for each row execute function public.careers_ratings_stamp();

alter table public.careers_notes enable row level security;
alter table public.careers_ratings enable row level security;
revoke all on public.careers_notes, public.careers_ratings from anon, authenticated;
grant select, delete, insert (application_id, body), update (body) on public.careers_notes to authenticated;
grant select, delete, insert (application_id, stars), update (application_id, stars) on public.careers_ratings to authenticated;
drop policy if exists "viewers only" on public.careers_notes;
create policy "viewers only" on public.careers_notes for all to authenticated using (public.careers_can_view()) with check (public.careers_can_view());
drop policy if exists "viewers only" on public.careers_ratings;
create policy "viewers only" on public.careers_ratings for all to authenticated using (public.careers_can_view()) with check (public.careers_can_view());
notify pgrst, 'reload schema';
