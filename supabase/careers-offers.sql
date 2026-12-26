-- EVGO job applications page: role-closed emails and job offers. Run once in Supabase dashboard > SQL Editor > New query.
-- Adds two new tables. The applications themselves are not changed.
-- Only the people listed in careers_viewers can read them.

-- The offer being prepared for an application (salary, joining date, terms). Nothing here is sent until Send is pressed.
create table if not exists public.careers_offers (
  application_id bigint primary key references public.job_applications (id) on delete cascade,
  data           jsonb not null check (jsonb_typeof(data) = 'object' and length(data::text) < 20000),
  by_email       text not null,
  saved_at       timestamptz not null default now()
);
create or replace function public.careers_offers_stamp() returns trigger language plpgsql set search_path = public as $$
begin
  new.by_email := lower(coalesce(auth.jwt() ->> 'email', '')); new.saved_at := now();
  return new;
end $$;
drop trigger if exists stamp on public.careers_offers;
create trigger stamp before insert or update on public.careers_offers for each row execute function public.careers_offers_stamp();

-- What was emailed to whom, exactly as sent. Written only by the Edge Function "careers", so it cannot be changed from the page.
create table if not exists public.careers_letters (
  id             bigint generated always as identity primary key,
  application_id bigint not null references public.job_applications (id) on delete cascade,
  kind           text not null check (kind in ('closed', 'offer')),
  email          text not null,
  data           jsonb not null,
  by_email       text not null,
  sent_at        timestamptz not null default now()
);
create index if not exists careers_letters_application on public.careers_letters (application_id);
-- Nobody can be told twice that the role is closed
create unique index if not exists careers_letters_closed_once on public.careers_letters (application_id) where kind = 'closed';

alter table public.careers_offers enable row level security;
alter table public.careers_letters enable row level security;
revoke all on public.careers_offers, public.careers_letters from anon, authenticated;
grant select, insert (application_id, data), update (application_id, data) on public.careers_offers to authenticated;
grant select on public.careers_letters to authenticated;
grant select, insert, delete on public.careers_letters to service_role;
drop policy if exists "viewers only" on public.careers_offers;
create policy "viewers only" on public.careers_offers for all to authenticated using (public.careers_can_view()) with check (public.careers_can_view());
drop policy if exists "viewers read" on public.careers_letters;
create policy "viewers read" on public.careers_letters for select to authenticated using (public.careers_can_view());
notify pgrst, 'reload schema';
