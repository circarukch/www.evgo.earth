-- EVGO website enquiry form: run once in Supabase dashboard > SQL Editor > New query.
-- Stores every enquiry sent from www.evgo.earth. Only the "enquiry" Edge Function
-- (which uses the service role) can write or read it; the public website cannot.
create table if not exists public.enquiries (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  division    text not null,
  topic       text,
  full_name   text not null,
  email       text not null,
  phone       text,
  company     text,
  message     text,
  details     jsonb not null default '[]'::jsonb,
  page        text,
  ip          text,
  user_agent  text,
  emailed     boolean not null default false,
  email_error text
);
create index if not exists enquiries_created_at on public.enquiries (created_at desc);
create index if not exists enquiries_ip_time on public.enquiries (ip, created_at desc);
alter table public.enquiries enable row level security;
revoke all on public.enquiries from anon, authenticated;

-- Easy reading in Table Editor / SQL: newest first, details flattened to text.
create or replace view public.enquiry_log
with (security_invoker = true) as
select created_at, division, topic, full_name, email, phone, company,
       (select string_agg(d->>0 || ': ' || (d->>1), E'\n') from jsonb_array_elements(details) d) as details,
       message, emailed
from public.enquiries
order by created_at desc;
revoke all on public.enquiry_log from anon, authenticated;

-- The Edge Function writes with the service role. Needed on projects where new
-- tables are not exposed to the Data API automatically.
grant usage on schema public to service_role;
grant select, insert, update on public.enquiries to service_role;
