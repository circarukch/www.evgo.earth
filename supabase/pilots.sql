-- EVGO Pilots portal (www.evgo.earth/pilots): run once in Supabase > SQL Editor > New query.
-- Safe to run again: it only adds what is missing and never deletes data.
--
-- Who can see anything: only emails listed in public.pilot_staff.
-- Roles: admin, executive (Command Center Executive), shareholder (Share Holder) and auditor (Auditor).
-- Share Holders and Auditors are view only: they can't add, edit or delete (they can still send Suggestions).
-- Anyone else who signs in (for example a Download Center visitor) sees nothing.

-- 0. Staff list --------------------------------------------------------------
create table if not exists public.pilot_staff (
  email      text primary key check (email = lower(email)),
  full_name  text,
  role       text not null default 'executive' check (role in ('admin', 'executive', 'shareholder', 'auditor')),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create or replace function public.pilot_is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pilot_staff s
                 where s.active and s.email = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

create or replace function public.pilot_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pilot_staff s
                 where s.active and s.role = 'admin' and s.email = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

-- 4 Dec 2026: Share Holders (role 'shareholder') can sign in and see everything, but cannot add, edit or delete.
-- This only widens the allowed role names; existing staff rows are untouched.
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.pilot_staff'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%role%' loop
    execute format('alter table public.pilot_staff drop constraint %I', c);
  end loop;
  alter table public.pilot_staff add constraint pilot_staff_role_check check (role in ('admin', 'executive', 'shareholder', 'auditor'));
end $$;
-- 5 Dec 2026: Auditors (role 'auditor') work exactly like Share Holders: see everything, cannot add, edit or delete.
-- (The block above already allows the name.) pilot_can_write() below leaves them out, so the database refuses their changes.

-- Admins and Command Center Executives can add and change data. Share Holders can only look.
create or replace function public.pilot_can_write() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pilot_staff s
                 where s.active and s.role in ('admin', 'executive') and s.email = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

-- 1. Pilots, coaches, services ------------------------------------------------
create table if not exists public.pilots (
  id         bigint generated always as identity primary key,
  full_name  text not null,
  phone      text,
  pay_cycle  text not null default 'weekly' check (pay_cycle in ('weekly', 'monthly')),
  active     boolean not null default true,
  notes      text,
  created_at timestamptz not null default now()
);
create unique index if not exists pilots_name_uq on public.pilots (lower(full_name));

create table if not exists public.coaches (
  id     bigint generated always as identity primary key,
  reg_no text not null unique,
  active boolean not null default true
);
-- 1 Dec 2026: each coach has a mobile number (optional, 10 digits). Adds a column only; existing data is untouched.
alter table public.coaches add column if not exists mobile text check (mobile is null or mobile ~ '^[6-9][0-9]{9}$');

create table if not exists public.services (
  id          bigint generated always as identity primary key,
  code        text not null unique,        -- EVGO-0415-GNT--HYB
  dep_time    time not null,
  origin      text not null,
  destination text not null,
  active      boolean not null default true
);

-- 2. Trips (one row = one one-way run, the unit of pay) ----------------------
create table if not exists public.trips (
  id          bigint generated always as identity primary key,
  travel_date date not null,
  service_id  bigint not null references public.services (id),
  coach_id    bigint not null references public.coaches (id),
  pilot1_id   bigint not null references public.pilots (id),
  pilot2_id   bigint references public.pilots (id),
  status      text not null default 'completed' check (status in ('completed', 'cancelled')),
  actual_dep  time,
  actual_arr  time,
  remarks     text,
  created_by  text default lower(auth.jwt() ->> 'email'),
  created_at  timestamptz not null default now(),
  updated_by  text,
  updated_at  timestamptz,
  constraint trips_two_pilots check (pilot2_id is null or pilot2_id <> pilot1_id)
);
create index if not exists trips_date_idx on public.trips (travel_date);
create unique index if not exists trips_service_day_uq on public.trips (travel_date, service_id, coach_id);

-- 3. Bonuses and deductions (amount > 0 adds, < 0 deducts) ---------------------
create table if not exists public.pilot_adjustments (
  id         bigint generated always as identity primary key,
  pilot_id   bigint not null references public.pilots (id),
  on_date    date not null,
  amount     numeric(10,2) not null check (amount <> 0),
  reason     text not null,
  created_by text default lower(auth.jwt() ->> 'email'),
  created_at timestamptz not null default now()
);
create index if not exists adj_date_idx on public.pilot_adjustments (on_date);

-- 4. Pay settings (one row) --------------------------------------------------
create table if not exists public.pay_settings (
  id              int primary key default 1 check (id = 1),
  weekly_rate     numeric(10,2) not null default 350,
  monthly_rate    numeric(10,2) not null default 450,
  weekly_pay_day  int not null default 1 check (weekly_pay_day between 1 and 7),  -- 1 = Monday
  monthly_pay_day int not null default 1 check (monthly_pay_day between 1 and 28),
  updated_by      text,
  updated_at      timestamptz
);
insert into public.pay_settings (id) values (1) on conflict (id) do nothing;

-- 5. Approved (locked) pay periods -------------------------------------------
create table if not exists public.pay_locks (
  id           bigint generated always as identity primary key,
  period_kind  text not null check (period_kind in ('week', 'month')),
  period_start date not null,
  period_end   date not null,
  total        numeric(12,2),
  snapshot     jsonb,
  locked_by    text default lower(auth.jwt() ->> 'email'),
  locked_at    timestamptz not null default now()
);
-- A pay run can now be made more than once for the same week/month (e.g. a pilot added later).
alter table public.pay_locks drop constraint if exists pay_locks_period_kind_period_start_key;

-- Exactly which trip seat or bonus/deduction each pay run paid. A trip seat can only ever be paid once.
create table if not exists public.pay_items (
  id        bigint generated always as identity primary key,
  run_id    bigint not null references public.pay_locks (id) on delete cascade,
  pilot_id  bigint not null references public.pilots (id),
  trip_id   bigint references public.trips (id),
  seat      int check (seat in (1, 2)),
  adj_id    bigint references public.pilot_adjustments (id),
  on_date   date not null,
  rate      numeric(10,2),
  amount    numeric(10,2) not null,
  check ((trip_id is not null and seat is not null and adj_id is null) or (trip_id is null and adj_id is not null))
);
create unique index if not exists pay_items_trip_seat_uq on public.pay_items (trip_id, seat) where trip_id is not null;
create unique index if not exists pay_items_adj_uq on public.pay_items (adj_id) where adj_id is not null;
create index if not exists pay_items_date_idx on public.pay_items (on_date);

-- A trip or bonus/deduction that has been paid cannot be changed or removed.
create or replace function public.pilot_guard_locked() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'INSERT' and exists (select 1 from pay_items i
       where (tg_table_name = 'trips' and i.trip_id = old.id) or (tg_table_name = 'pilot_adjustments' and i.adj_id = old.id)) then
    raise exception 'This has already been paid (approved and locked). Ask an admin to unlock that payment first.';
  end if;
  if tg_op = 'UPDATE' and tg_table_name = 'trips' then
    new.updated_by := lower(auth.jwt() ->> 'email');
    new.updated_at := now();
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- 30 Nov 2026: the portal no longer approves or pays (it records activity and works out amounts),
-- so trips and bonuses are never locked. (Old approvals were cleared once on 30 Nov; this file never deletes data.)
drop trigger if exists trips_lock_guard on public.trips;
drop trigger if exists adj_lock_guard on public.pilot_adjustments;

-- 5b. Edit counter and change history ----------------------------------------
-- Every change to a trip, pilot, coach or service adds 1 to edit_count and
-- keeps the old and new values in pilot_change_log.
alter table public.trips    add column if not exists dep_time time;
alter table public.trips    add column if not exists edit_count int not null default 0;
alter table public.pilots   add column if not exists edit_count int not null default 0;
alter table public.coaches  add column if not exists edit_count int not null default 0;
alter table public.services add column if not exists edit_count int not null default 0;
update public.trips t set dep_time = s.dep_time from public.services s where t.service_id = s.id and t.dep_time is null;

create table if not exists public.pilot_change_log (
  id         bigint generated always as identity primary key,
  table_name text not null,
  row_id     bigint not null,
  changed_by text,
  changed_at timestamptz not null default now(),
  old_values jsonb,
  new_values jsonb
);
create index if not exists change_log_row_idx on public.pilot_change_log (table_name, row_id);

create or replace function public.pilot_track_edits() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb; n jsonb; k text; oc jsonb := '{}'; nc jsonb := '{}';
begin
  o := to_jsonb(old) - array['edit_count','updated_by','updated_at','created_at','created_by'];
  n := to_jsonb(new) - array['edit_count','updated_by','updated_at','created_at','created_by'];
  if o = n then new.edit_count := old.edit_count; return new; end if;
  for k in select jsonb_object_keys(n) loop
    if (o -> k) is distinct from (n -> k) then
      oc := oc || jsonb_build_object(k, o -> k); nc := nc || jsonb_build_object(k, n -> k);
    end if;
  end loop;
  new.edit_count := coalesce(old.edit_count, 0) + 1;
  insert into pilot_change_log (table_name, row_id, changed_by, old_values, new_values)
  values (tg_table_name, old.id, lower(coalesce(auth.jwt() ->> 'email', 'system')), oc, nc);
  return new;
end $$;

drop trigger if exists a_trips_track on public.trips;
create trigger a_trips_track before update on public.trips for each row execute function public.pilot_track_edits();
drop trigger if exists a_pilots_track on public.pilots;
create trigger a_pilots_track before update on public.pilots for each row execute function public.pilot_track_edits();
drop trigger if exists a_coaches_track on public.coaches;
create trigger a_coaches_track before update on public.coaches for each row execute function public.pilot_track_edits();
drop trigger if exists a_services_track on public.services;
create trigger a_services_track before update on public.services for each row execute function public.pilot_track_edits();

-- 5c. Each trip keeps the service number and route it was entered with ------
alter table public.trips add column if not exists service_code text;
alter table public.trips add column if not exists origin text;
alter table public.trips add column if not exists destination text;

create or replace function public.pilot_trip_fill() returns trigger
language plpgsql security definer set search_path = public as $$
declare s record;
begin
  if tg_op = 'INSERT' or new.service_id is distinct from old.service_id or new.service_code is null then
    select * into s from services where id = new.service_id;
    if found then
      if tg_op = 'INSERT' or new.service_id is distinct from old.service_id or new.service_code is null then
        new.service_code := coalesce(new.service_code, s.code);
        new.origin := coalesce(new.origin, s.origin);
        new.destination := coalesce(new.destination, s.destination);
      end if;
      new.dep_time := coalesce(new.dep_time, s.dep_time);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists a0_trips_fill on public.trips;
create trigger a0_trips_fill before insert or update on public.trips for each row execute function public.pilot_trip_fill();

-- Fill older trips with the service number and route as they were when the trip was entered
-- (uses the change history, so trips entered before a service was edited keep the old values).
alter table public.trips disable trigger user;
update public.trips t set
  service_code = coalesce((select l.old_values ->> 'code' from public.pilot_change_log l
      where l.table_name = 'services' and l.row_id = t.service_id and l.old_values ? 'code' and l.changed_at > t.created_at
      order by l.changed_at limit 1), s.code),
  origin = coalesce((select l.old_values ->> 'origin' from public.pilot_change_log l
      where l.table_name = 'services' and l.row_id = t.service_id and l.old_values ? 'origin' and l.changed_at > t.created_at
      order by l.changed_at limit 1), s.origin),
  destination = coalesce((select l.old_values ->> 'destination' from public.pilot_change_log l
      where l.table_name = 'services' and l.row_id = t.service_id and l.old_values ? 'destination' and l.changed_at > t.created_at
      order by l.changed_at limit 1), s.destination)
from public.services s
where s.id = t.service_id and t.service_code is null;
alter table public.trips enable trigger user;

-- 5d. Amount per trip for each pilot ------------------------------------------
-- Each pilot has two amounts: per trip when paid weekly, and per trip when paid monthly.
-- Empty = the usual amount in Settings. "Paid" (weekly/monthly) picks which one applies.
-- Each trip stores the amount of each pilot at the time it was entered, so changes only affect new trips.
alter table public.pilots add column if not exists weekly_rate numeric(10,2) check (weekly_rate is null or weekly_rate > 0);
alter table public.pilots add column if not exists monthly_rate numeric(10,2) check (monthly_rate is null or monthly_rate > 0);
alter table public.trips  add column if not exists pilot1_rate numeric(10,2);
alter table public.trips  add column if not exists pilot2_rate numeric(10,2);
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pilots' and column_name = 'trip_rate') then
    alter table public.pilots disable trigger user;
    update public.pilots set weekly_rate = coalesce(weekly_rate, trip_rate) where trip_rate is not null and pay_cycle = 'weekly';
    update public.pilots set monthly_rate = coalesce(monthly_rate, trip_rate) where trip_rate is not null and pay_cycle = 'monthly';
    alter table public.pilots enable trigger user;
    alter table public.pilots drop column trip_rate;
  end if;
end $$;

-- (Per-trip rate snapshots are no longer used: the amount is fixed when a pay run is approved.)
drop trigger if exists a1_trips_rates on public.trips;
drop function if exists public.pilot_trip_rates();
drop function if exists public.pilot_rate_of(bigint);
alter table public.pilots alter column pay_cycle drop not null;

-- 5e. Approve a pay run --------------------------------------------------------
-- Pays the chosen pilots for every completed, not-yet-paid trip in the period, at their
-- weekly or monthly per-trip amount, plus their not-yet-paid bonuses/deductions.
create or replace function public.pilot_approve_pay(p_kind text, p_start date, p_end date, p_pilots bigint[])
returns bigint language plpgsql security definer set search_path = public as $$
declare rid bigint; tot numeric; st pay_settings;
begin
  if not pilot_is_admin() then raise exception 'Only an admin can approve pay.'; end if;
  if p_kind not in ('week', 'month') then raise exception 'Unknown pay run type.'; end if;
  select * into st from pay_settings where id = 1;
  insert into pay_locks (period_kind, period_start, period_end, locked_by)
    values (p_kind, p_start, p_end, lower(auth.jwt() ->> 'email')) returning id into rid;
  insert into pay_items (run_id, pilot_id, trip_id, seat, on_date, rate, amount)
  select rid, x.pid, x.tid, x.seat, x.d, r.rate, r.rate
  from (
    select t.id tid, t.travel_date d, 1 seat, t.pilot1_id pid from trips t where t.status = 'completed' and t.travel_date between p_start and p_end and t.pilot1_id = any (p_pilots)
    union all
    select t.id, t.travel_date, 2, t.pilot2_id from trips t where t.status = 'completed' and t.travel_date between p_start and p_end and t.pilot2_id = any (p_pilots)
  ) x
  join pilots p on p.id = x.pid
  cross join lateral (select case when p_kind = 'month' then coalesce(p.monthly_rate, st.monthly_rate) else coalesce(p.weekly_rate, st.weekly_rate) end as rate) r
  where not exists (select 1 from pay_items i where i.trip_id = x.tid and i.seat = x.seat);
  insert into pay_items (run_id, pilot_id, adj_id, on_date, amount)
  select rid, a.pilot_id, a.id, a.on_date, a.amount from pilot_adjustments a
  where a.on_date between p_start and p_end and a.pilot_id = any (p_pilots)
    and not exists (select 1 from pay_items i where i.adj_id = a.id);
  select sum(amount) into tot from pay_items where run_id = rid;
  if tot is null then raise exception 'Nothing left to pay for the chosen pilots in this period.'; end if;
  update pay_locks set total = tot where id = rid;
  return rid;
end $$;
revoke execute on function public.pilot_approve_pay(text, date, date, bigint[]) from public, anon;
grant execute on function public.pilot_approve_pay(text, date, date, bigint[]) to authenticated;

-- 6. Security rules ----------------------------------------------------------
alter table public.pilot_staff       enable row level security;
alter table public.pilots            enable row level security;
alter table public.coaches           enable row level security;
alter table public.services          enable row level security;
alter table public.trips             enable row level security;
alter table public.pilot_adjustments enable row level security;
alter table public.pay_settings      enable row level security;
alter table public.pay_locks         enable row level security;
alter table public.pilot_change_log  enable row level security;
alter table public.pay_items         enable row level security;

do $$
declare t text;
begin
  -- everyone on the list can read; admins and executives (not Share Holders) can add and change day-to-day data
  foreach t in array array['pilots','coaches','services','trips','pilot_adjustments'] loop
    execute format('drop policy if exists "staff read" on public.%I', t);
    execute format('drop policy if exists "staff insert" on public.%I', t);
    execute format('drop policy if exists "staff update" on public.%I', t);
    execute format('create policy "staff read" on public.%I for select to authenticated using (public.pilot_is_staff())', t);
    execute format('create policy "staff insert" on public.%I for insert to authenticated with check (public.pilot_can_write())', t);
    execute format('create policy "staff update" on public.%I for update to authenticated using (public.pilot_can_write()) with check (public.pilot_can_write())', t);
  end loop;
  -- staff may read these; only admins change them
  foreach t in array array['pilot_staff','pay_settings','pay_locks','pilot_change_log','pay_items'] loop
    execute format('drop policy if exists "staff read" on public.%I', t);
    execute format('create policy "staff read" on public.%I for select to authenticated using (public.pilot_is_staff())', t);
  end loop;
end $$;

-- 4 Dec 2026: Settings is for admins only. Others can read only their own sign-in row (to know their role),
-- not the list of everyone who can sign in.
drop policy if exists "staff read" on public.pilot_staff;
drop policy if exists "own row read" on public.pilot_staff;
create policy "own row read" on public.pilot_staff for select to authenticated
  using (public.pilot_is_admin() or (active and email = lower(coalesce(auth.jwt() ->> 'email', ''))));

drop policy if exists "staff delete" on public.pilot_adjustments;
create policy "staff delete" on public.pilot_adjustments for delete to authenticated using (public.pilot_can_write());
drop policy if exists "admin delete" on public.trips;
create policy "admin delete" on public.trips for delete to authenticated using (public.pilot_is_admin());

drop policy if exists "admin write" on public.pilot_staff;
create policy "admin write" on public.pilot_staff for all to authenticated using (public.pilot_is_admin()) with check (public.pilot_is_admin());
drop policy if exists "admin update" on public.pay_settings;
create policy "admin update" on public.pay_settings for update to authenticated using (public.pilot_is_admin()) with check (public.pilot_is_admin());
drop policy if exists "admin lock" on public.pay_locks;
create policy "admin lock" on public.pay_locks for insert to authenticated with check (public.pilot_is_admin());
drop policy if exists "admin unlock" on public.pay_locks;
create policy "admin unlock" on public.pay_locks for delete to authenticated using (public.pilot_is_admin());

-- Coaches and services can be deleted only while no trip uses them (the trips foreign key blocks it otherwise).
-- Command Center Executives can ADD coaches and services; only admins can edit, retire/stop or delete them.
drop policy if exists "staff delete" on public.coaches;
drop policy if exists "staff delete" on public.services;
drop policy if exists "staff update" on public.coaches;
drop policy if exists "staff update" on public.services;
drop policy if exists "admin update" on public.coaches;
create policy "admin update" on public.coaches for update to authenticated using (public.pilot_is_admin()) with check (public.pilot_is_admin());
drop policy if exists "admin update" on public.services;
create policy "admin update" on public.services for update to authenticated using (public.pilot_is_admin()) with check (public.pilot_is_admin());
drop policy if exists "admin delete" on public.coaches;
create policy "admin delete" on public.coaches for delete to authenticated using (public.pilot_is_admin());
drop policy if exists "admin delete" on public.services;
create policy "admin delete" on public.services for delete to authenticated using (public.pilot_is_admin());

-- 7. Table access (row rules above still apply) ------------------------------
grant usage on schema public to authenticated, service_role;
grant select, insert, update on public.pilots, public.coaches, public.services, public.trips, public.pilot_adjustments to authenticated;
grant delete on public.trips, public.pilot_adjustments, public.coaches, public.services to authenticated;
grant select, insert, update, delete on public.pilot_staff to authenticated;
grant select, update on public.pay_settings to authenticated;
grant select, insert, delete on public.pay_locks to authenticated;
grant select on public.pilot_change_log, public.pay_items to authenticated;
grant execute on function public.pilot_is_staff(), public.pilot_is_admin(), public.pilot_can_write() to authenticated;
grant all on public.pilot_staff, public.pilots, public.coaches, public.services, public.trips,
             public.pilot_adjustments, public.pay_settings, public.pay_locks, public.pilot_change_log, public.pay_items to service_role;
revoke all on public.pilot_staff, public.pilots, public.coaches, public.services, public.trips,
              public.pilot_adjustments, public.pay_settings, public.pay_locks, public.pilot_change_log, public.pay_items from anon;

-- 9. Pilot documents (photo, driving licence, Aadhaar card, and more types added in the portal) --
-- Files go in a PRIVATE storage bucket. Only signed-in Command Center Executives can see them,
-- through links that expire after 2 minutes. Website visitors who sign in on the Download Center cannot.
create table if not exists public.pilot_doc_types (
  id          bigint generated always as identity primary key,
  name        text not null unique,
  has_number  boolean not null default true,
  has_expiry  boolean not null default false,
  sort        int not null default 100,
  active      boolean not null default true,
  created_by  text default lower(auth.jwt() ->> 'email'),
  created_at  timestamptz not null default now()
);
create table if not exists public.pilot_documents (
  id           bigint generated always as identity primary key,
  pilot_id     bigint not null references public.pilots (id) on delete cascade,
  doc_type_id  bigint not null references public.pilot_doc_types (id),
  doc_no       text,
  expires_on   date,
  path         text not null unique,
  mime         text,
  size_bytes   int,
  uploaded_by  text default lower(auth.jwt() ->> 'email'),
  uploaded_at  timestamptz not null default now()
);
create index if not exists pilot_documents_pilot_idx on public.pilot_documents (pilot_id, doc_type_id, uploaded_at desc);

insert into public.pilot_doc_types (name, has_number, has_expiry, sort) values
  ('Photo', false, false, 1), ('Driving licence', true, true, 2), ('Aadhaar card', true, false, 3)
on conflict (name) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pilot-docs', 'pilot-docs', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "pilot docs staff read" on storage.objects;
create policy "pilot docs staff read" on storage.objects for select to authenticated
  using (bucket_id = 'pilot-docs' and public.pilot_is_staff());
drop policy if exists "pilot docs staff upload" on storage.objects;
create policy "pilot docs staff upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'pilot-docs' and public.pilot_can_write());
drop policy if exists "pilot docs admin delete" on storage.objects;
create policy "pilot docs admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'pilot-docs' and public.pilot_is_admin());

alter table public.pilot_doc_types enable row level security;
alter table public.pilot_documents enable row level security;
drop policy if exists "staff read" on public.pilot_doc_types;
create policy "staff read" on public.pilot_doc_types for select to authenticated using (public.pilot_is_staff());
drop policy if exists "staff insert" on public.pilot_doc_types;
create policy "staff insert" on public.pilot_doc_types for insert to authenticated with check (public.pilot_can_write());
drop policy if exists "staff update" on public.pilot_doc_types;
create policy "staff update" on public.pilot_doc_types for update to authenticated using (public.pilot_can_write()) with check (public.pilot_can_write());
drop policy if exists "staff read" on public.pilot_documents;
create policy "staff read" on public.pilot_documents for select to authenticated using (public.pilot_is_staff());
drop policy if exists "staff insert" on public.pilot_documents;
create policy "staff insert" on public.pilot_documents for insert to authenticated with check (public.pilot_can_write());
drop policy if exists "admin delete" on public.pilot_documents;
create policy "admin delete" on public.pilot_documents for delete to authenticated using (public.pilot_is_admin());

grant select, insert, update on public.pilot_doc_types to authenticated;
grant select, insert, delete on public.pilot_documents to authenticated;
grant all on public.pilot_doc_types, public.pilot_documents to service_role;
revoke all on public.pilot_doc_types, public.pilot_documents from anon;

-- 10. Charging stations and units charged on each trip ------------------------------
-- Command Center Executives can add stations and record units (kWh) charged per trip, as reported by pilots.
-- Only admins can edit, retire or delete a station. A station used on a trip cannot be deleted.
create table if not exists public.charging_stations (
  id          bigint generated always as identity primary key,
  name        text not null,
  place       text,
  active      boolean not null default true,
  created_by  text default lower(auth.jwt() ->> 'email'),
  created_at  timestamptz not null default now()
);
create unique index if not exists charging_stations_name_uq on public.charging_stations (lower(name));
create table if not exists public.trip_charges (
  id          bigint generated always as identity primary key,
  trip_id     bigint not null references public.trips (id) on delete cascade,
  station_id  bigint not null references public.charging_stations (id),
  units       numeric(10,2) not null check (units > 0 and units < 100000),
  created_by  text default lower(auth.jwt() ->> 'email'),
  created_at  timestamptz not null default now()
);
create index if not exists trip_charges_trip_idx on public.trip_charges (trip_id);

-- Stations are added in the portal (Charging stations tab).

alter table public.charging_stations enable row level security;
alter table public.trip_charges enable row level security;
drop policy if exists "staff read" on public.charging_stations;
create policy "staff read" on public.charging_stations for select to authenticated using (public.pilot_is_staff());
drop policy if exists "staff insert" on public.charging_stations;
create policy "staff insert" on public.charging_stations for insert to authenticated with check (public.pilot_can_write());
drop policy if exists "admin update" on public.charging_stations;
create policy "admin update" on public.charging_stations for update to authenticated using (public.pilot_is_admin()) with check (public.pilot_is_admin());
drop policy if exists "admin delete" on public.charging_stations;
create policy "admin delete" on public.charging_stations for delete to authenticated using (public.pilot_is_admin());
drop policy if exists "staff all" on public.trip_charges;
create policy "staff all" on public.trip_charges for all to authenticated using (public.pilot_can_write()) with check (public.pilot_can_write());
drop policy if exists "staff read" on public.trip_charges;
create policy "staff read" on public.trip_charges for select to authenticated using (public.pilot_is_staff());

grant select, insert, update, delete on public.charging_stations, public.trip_charges to authenticated;
grant all on public.charging_stations, public.trip_charges to service_role;
revoke all on public.charging_stations, public.trip_charges from anon;

-- 11. Seats, occupancy and collection (4 Dec 2026) ---------------------------------
-- Adds empty columns only; existing coaches and trips are untouched.
-- coaches.seats = No. of Seats. Each trip keeps the coach's seats at entry (trips.seats), so later
-- changes to a coach never rewrite old occupancy. Occupancy and ASP are worked out in the portal:
--   Occupancy = (seats - seats_left) / seats      ASP = collection / (seats - seats_left)
alter table public.coaches add column if not exists seats int check (seats is null or seats between 1 and 200);
alter table public.trips   add column if not exists seats int check (seats is null or seats between 1 and 200);
alter table public.trips   add column if not exists seats_left int check (seats_left is null or seats_left between 0 and 200);
alter table public.trips   add column if not exists collection numeric(12,2) check (collection is null or (collection >= 0 and collection < 100000000));

-- 12. Activity log for the Admin (4 Dec 2026) ----------------------------------------
-- Records who signed in and out, what they downloaded, and every add, edit and delete of portal data.
-- Only an Admin can read it. Nobody can change or delete it: there is no edit or delete permission,
-- and a guard stops changes even from the SQL Editor. Adds a new table only; existing data is untouched.
create table if not exists public.pilot_activity (
  id       bigint generated always as identity primary key,
  at       timestamptz not null default now(),
  email    text,
  role     text,
  kind     text not null check (kind in ('signin', 'signout', 'auto_signout', 'denied', 'download', 'view', 'add', 'edit', 'delete')),
  area     text,
  row_ref  text,
  summary  text,
  details  jsonb,
  device   text,
  ip       text
);
create index if not exists pilot_activity_at_idx on public.pilot_activity (at desc);
create index if not exists pilot_activity_email_idx on public.pilot_activity (email, at desc);

-- Who, when, which device and which internet address (from the request, so it can't be typed in by the user).
create or replace function public.pilot_activity_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
declare h json;
begin
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then h := null; end;
  new.at := now();
  new.email := lower(coalesce(auth.jwt() ->> 'email', new.email, 'system (SQL Editor)'));
  new.role := coalesce((select s.role from pilot_staff s where s.email = new.email), new.role);
  new.device := left(coalesce(h ->> 'user-agent', new.device), 400);
  new.ip := left(coalesce(h ->> 'cf-connecting-ip', h ->> 'x-real-ip', split_part(h ->> 'x-forwarded-for', ',', 1), new.ip), 60);
  return new;
end $$;
drop trigger if exists a_activity_stamp on public.pilot_activity;
create trigger a_activity_stamp before insert on public.pilot_activity for each row execute function public.pilot_activity_stamp();

-- The log can only grow: no row can be changed or removed.
create or replace function public.pilot_activity_guard() returns trigger
language plpgsql as $$
begin
  raise exception 'The activity log cannot be changed or deleted.';
end $$;
drop trigger if exists a_activity_guard on public.pilot_activity;
create trigger a_activity_guard before update or delete on public.pilot_activity for each row execute function public.pilot_activity_guard();
drop trigger if exists a_activity_guard_tr on public.pilot_activity;
create trigger a_activity_guard_tr before truncate on public.pilot_activity for each statement execute function public.pilot_activity_guard();

-- Every add, edit and delete in the portal is written to the log by the database itself.
-- If writing the log ever fails, the data entry still goes through.
create or replace function public.pilot_activity_track() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb; n jsonb; k text; oc jsonb := '{}'; r jsonb; ref text; extra jsonb := '{}';
  noise text[] := array['edit_count','updated_by','updated_at','created_at','created_by','uploaded_at','uploaded_by'];
begin
  begin
    if tg_op <> 'INSERT' then o := to_jsonb(old) - noise; end if;
    if tg_op <> 'DELETE' then n := to_jsonb(new) - noise; end if;
    if tg_op = 'UPDATE' then
      for k in select jsonb_object_keys(n) loop
        if (o -> k) is distinct from (n -> k) then oc := oc || jsonb_build_object(k, o -> k); end if;
      end loop;
      if oc = '{}'::jsonb then return null; end if;
    end if;
    r := coalesce(n, o);
    ref := coalesce(r ->> 'id', r ->> 'email');
    -- charging entries keep which trip they belong to, so the log still makes sense after a trip is deleted
    if tg_table_name = 'trip_charges' then
      select jsonb_build_object('trip', jsonb_build_object('travel_date', t.travel_date, 'dep_time', t.dep_time, 'origin', t.origin,
               'destination', t.destination, 'service_code', t.service_code, 'coach_id', t.coach_id))
        into extra from trips t where t.id = (r ->> 'trip_id')::bigint;
    end if;
    insert into pilot_activity (kind, area, row_ref, details)
    values (case tg_op when 'INSERT' then 'add' when 'UPDATE' then 'edit' else 'delete' end, tg_table_name, ref,
            jsonb_build_object('row', r) || case when tg_op = 'UPDATE' then jsonb_build_object('old', oc) else '{}'::jsonb end || coalesce(extra, '{}'::jsonb));
  exception when others then null;
  end;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['trips','trip_charges','pilots','coaches','services','charging_stations','pilot_staff','pay_settings',
                           'pilot_adjustments','pilot_documents','pilot_doc_types'] loop
    execute format('drop trigger if exists z_activity on public.%I', t);
    execute format('create trigger z_activity after insert or update or delete on public.%I for each row execute function public.pilot_activity_track()', t);
  end loop;
end $$;

-- Sign-ins, sign-outs and downloads are sent by the portal through this function (the only way in).
create or replace function public.pilot_log(p_kind text, p_area text default null, p_summary text default null, p_details jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_kind = 'denied' then
    -- someone signed in with an email that is not on the list
    if auth.jwt() ->> 'email' is null or pilot_is_staff() then return; end if;
    insert into pilot_activity (kind, area, summary) values ('denied', 'signin', 'Not on the list of people who can sign in');
    return;
  end if;
  if not pilot_is_staff() then raise exception 'permission denied'; end if;
  if p_kind not in ('signin', 'signout', 'auto_signout', 'download', 'view') then raise exception 'Unknown activity.'; end if;
  insert into pilot_activity (kind, area, summary, details)
  values (p_kind, left(p_area, 60), left(p_summary, 500), case when p_details is null or length(p_details::text) > 4000 then null else p_details end);
end $$;
revoke execute on function public.pilot_log(text, text, text, jsonb) from public, anon;
grant execute on function public.pilot_log(text, text, text, jsonb) to authenticated;

alter table public.pilot_activity enable row level security;
drop policy if exists "admin read" on public.pilot_activity;
create policy "admin read" on public.pilot_activity for select to authenticated using (public.pilot_is_admin());
revoke all on public.pilot_activity from anon, authenticated;
grant select on public.pilot_activity to authenticated;
grant select, insert on public.pilot_activity to service_role;

-- 13. Suggestions (4 Dec 2026) ---------------------------------------------------------
-- Anyone who can sign in (Admin, Command Center Executive, Share Holder, Auditor) can suggest a new feature or a change.
-- Only the Admin can accept or reject a suggestion (with an optional reason), tick it as executed, or switch it
-- between Pending, Accepted, Rejected and Executed at any time.
-- Nobody can edit someone's words or delete a suggestion. Every add and status change goes to the Activity Log.
-- Adds a new table only; existing data is untouched.
create table if not exists public.pilot_suggestions (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  created_by  text,
  created_name text,
  kind        text not null default 'feature' check (kind in ('feature', 'change')),
  page        text check (page is null or length(page) <= 60),
  title       text not null check (length(btrim(title)) between 3 and 200),
  details     text check (details is null or length(details) <= 3000),
  status      text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'executed')),
  reason      text check (reason is null or length(reason) <= 1000),
  decided_by  text,
  decided_name text,
  decided_at  timestamptz,
  executed_by text,
  executed_at timestamptz
);
alter table public.pilot_suggestions add column if not exists created_name text;
alter table public.pilot_suggestions add column if not exists decided_name text;
create index if not exists pilot_suggestions_status_idx on public.pilot_suggestions (status, created_at desc);

-- (This stamp rule is replaced in section 23, which also lets the author edit the words.)
-- Who suggested it and when come from the sign-in, never from what is typed. New suggestions always start as Pending.
-- Status changes are stamped with who decided and when; the suggestion's own words can never be changed.
create or replace function public.pilot_suggestions_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
declare me text := lower(auth.jwt() ->> 'email');
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := coalesce(me, 'system (SQL Editor)');
    new.created_name := (select nullif(btrim(s.full_name), '') from pilot_staff s where s.email = new.created_by);
    new.title := btrim(new.title);
    new.details := nullif(btrim(coalesce(new.details, '')), '');
    new.status := 'pending';
    new.reason := null; new.decided_by := null; new.decided_name := null; new.decided_at := null; new.executed_by := null; new.executed_at := null;
    return new;
  end if;
  -- UPDATE: only the Admin (the SQL Editor has no sign-in and is allowed)
  if me is not null and not pilot_is_admin() then raise exception 'Only the Admin can accept, reject or mark a suggestion as executed.'; end if;
  new.id := old.id; new.created_at := old.created_at; new.created_by := old.created_by; new.created_name := old.created_name;
  new.kind := old.kind; new.page := old.page; new.title := old.title; new.details := old.details;
  new.reason := nullif(btrim(coalesce(new.reason, '')), '');
  if new.status = 'pending' then
    new.reason := null; new.decided_by := null; new.decided_name := null; new.decided_at := null;
  elsif (new.status in ('accepted', 'rejected') and new.status <> old.status and not (new.status = 'accepted' and old.status = 'executed'))
     or (new.status = 'executed' and old.status in ('pending', 'rejected')) then
    -- a new decision (the Admin can switch freely; unticking Executed keeps the original acceptance)
    new.decided_by := coalesce(me, 'system (SQL Editor)'); new.decided_at := now();
    new.decided_name := (select nullif(btrim(s.full_name), '') from pilot_staff s where s.email = new.decided_by);
  else
    new.decided_by := old.decided_by; new.decided_name := old.decided_name; new.decided_at := old.decided_at;
  end if;
  if new.status = 'executed' and old.status <> 'executed' then
    new.executed_by := coalesce(me, 'system (SQL Editor)'); new.executed_at := now();
  elsif new.status = 'executed' then
    new.executed_by := old.executed_by; new.executed_at := old.executed_at;
  else
    new.executed_by := null; new.executed_at := null;
  end if;
  return new;
end $$;
drop trigger if exists a_suggestions_stamp on public.pilot_suggestions;
create trigger a_suggestions_stamp before insert or update on public.pilot_suggestions for each row execute function public.pilot_suggestions_stamp();

-- Adds and status changes are written to the Activity Log (same as the other portal data).
drop trigger if exists z_activity on public.pilot_suggestions;
create trigger z_activity after insert or update or delete on public.pilot_suggestions for each row execute function public.pilot_activity_track();

alter table public.pilot_suggestions enable row level security;
drop policy if exists "staff read" on public.pilot_suggestions;
create policy "staff read" on public.pilot_suggestions for select to authenticated using (public.pilot_is_staff());
drop policy if exists "staff insert" on public.pilot_suggestions;
create policy "staff insert" on public.pilot_suggestions for insert to authenticated with check (public.pilot_is_staff() and status = 'pending');
drop policy if exists "admin update" on public.pilot_suggestions;
create policy "admin update" on public.pilot_suggestions for update to authenticated using (public.pilot_is_admin()) with check (public.pilot_is_admin());
-- no delete rule: nobody can delete a suggestion from the portal
revoke all on public.pilot_suggestions from anon, authenticated;
grant select, insert, update on public.pilot_suggestions to authenticated;
grant all on public.pilot_suggestions to service_role;

-- 14. Activity log keeps 90 days (4 Dec 2026) -------------------------------------------
-- A daily job (2:00 AM India time) removes activity log entries older than 90 days.
-- Only this job can remove entries, and only ones older than 90 days. Nobody can edit or delete the log,
-- the Admin included. No other table is touched.
create or replace function public.pilot_activity_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' and current_setting('evgo.activity_cleanup', true) = 'on' and old.at < now() - interval '90 days' then
    return old;
  end if;
  raise exception 'The activity log cannot be changed or deleted.';
end $$;

create or replace function public.pilot_activity_cleanup() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform set_config('evgo.activity_cleanup', 'on', true);
  delete from public.pilot_activity where at < now() - interval '90 days';
  get diagnostics n = row_count;
  perform set_config('evgo.activity_cleanup', 'off', true);
  return n;
end $$;
revoke execute on function public.pilot_activity_cleanup() from public, anon, authenticated;

-- Daily schedule with pg_cron (built into Supabase).
do $$
begin
  begin
    create extension if not exists pg_cron with schema pg_catalog;
  exception when others then
    raise notice 'Could not turn on pg_cron (%). In Supabase open Database > Extensions, turn on pg_cron, then run this file again.', sqlerrm;
  end;
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'evgo-activity-log-90-days';
    perform cron.schedule('evgo-activity-log-90-days', '30 20 * * *', 'select public.pilot_activity_cleanup()');
  end if;
end $$;

-- 15. Odometer readings (4 Dec 2026) ------------------------------------------------------
-- Adds two empty columns only; existing trips are untouched.
-- odo_start = Odometer Reading (Trip Starting), entered with the trip in Trips: add a trip.
-- odo_end   = Odometer Reading (Trip Ending), entered later from the Trip Register once the trip is over.
-- Km for a trip = odo_end - odo_start. The ending reading can never be lower than the starting reading.
-- Odometer Statistics (Reports menu) combines these km with the units charged (kWh) on each trip.
alter table public.trips add column if not exists odo_start numeric(9,1) check (odo_start is null or odo_start >= 0);
alter table public.trips add column if not exists odo_end   numeric(9,1) check (odo_end is null or odo_end >= 0);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'trips_odo_order' and conrelid = 'public.trips'::regclass) then
    alter table public.trips add constraint trips_odo_order check (odo_start is null or odo_end is null or odo_end >= odo_start);
  end if;
end $$;
create index if not exists trips_coach_date_idx on public.trips (coach_id, travel_date);

-- 16. Unit price (Rs per kWh, excluding GST) for each charging station, with effect from a date (4 Dec 2026) ---------
-- Adds a new table only; existing stations and charging entries are untouched.
-- A station's price can change many times. Each price applies from its "with effect from" date until the
-- next price for that station starts. The cost of a charging entry = units (kWh) x the price in effect on
-- the trip's travel date, so adding a new price never changes the cost of charging recorded before that date.
-- Only the Admin can add, correct or remove a price. Everyone who can sign in can see the prices.
-- Every add, correction and removal goes to the Activity Log.
create table if not exists public.station_prices (
  id          bigint generated always as identity primary key,
  station_id  bigint not null references public.charging_stations (id) on delete cascade,
  price       numeric(8,2) not null check (price > 0 and price < 1000),
  from_date   date not null,
  note        text check (note is null or length(note) <= 200),
  created_by  text default lower(auth.jwt() ->> 'email'),
  created_at  timestamptz not null default now()
);
create unique index if not exists station_prices_uq on public.station_prices (station_id, from_date);

drop trigger if exists z_activity on public.station_prices;
create trigger z_activity after insert or update or delete on public.station_prices for each row execute function public.pilot_activity_track();

alter table public.station_prices enable row level security;
drop policy if exists "staff read" on public.station_prices;
create policy "staff read" on public.station_prices for select to authenticated using (public.pilot_is_staff());
drop policy if exists "admin insert" on public.station_prices;
create policy "admin insert" on public.station_prices for insert to authenticated with check (public.pilot_is_admin());
drop policy if exists "admin update" on public.station_prices;
create policy "admin update" on public.station_prices for update to authenticated using (public.pilot_is_admin()) with check (public.pilot_is_admin());
drop policy if exists "admin delete" on public.station_prices;
create policy "admin delete" on public.station_prices for delete to authenticated using (public.pilot_is_admin());
revoke all on public.station_prices from anon, authenticated;
grant select, insert, update, delete on public.station_prices to authenticated;
grant all on public.station_prices to service_role;

-- 17. Amenities & Tolls (4 Dec 2026) -------------------------------------------------------
-- Adds two new tables only; existing trips, coaches and all other data are untouched.
-- toll_daily = one line per day: the amount debited from the toll (FASTag) wallet for that day,
--   covering all tolls, all coaches and all services. Usually entered the next day from the wallet statement.
--   Admins and Command Center Executives can add, correct and remove it. Share Holders can only look.
-- amenity_rates = the amenity budget in Rs per passenger, with effect from a date (like charging unit prices).
--   Amenity cost of a trip = passengers (seats - seats left over, from the Trip Register) x the budget in effect
--   on the trip's travel date. Nothing is typed per trip. A new budget applies only from its date, so earlier
--   costs stay the same. Only the Admin can add, correct or remove a budget.
-- Every add, correction and removal goes to the Activity Log.
create table if not exists public.toll_daily (
  id          bigint generated always as identity primary key,
  on_date     date not null,
  amount      numeric(12,2) not null check (amount >= 0 and amount < 100000000),
  remarks     text check (remarks is null or length(remarks) <= 300),
  created_by  text default lower(auth.jwt() ->> 'email'),
  created_at  timestamptz not null default now(),
  updated_by  text,
  updated_at  timestamptz
);
create unique index if not exists toll_daily_date_uq on public.toll_daily (on_date);

create table if not exists public.amenity_rates (
  id          bigint generated always as identity primary key,
  rate        numeric(8,2) not null check (rate >= 0 and rate < 100000),
  from_date   date not null,
  note        text check (note is null or length(note) <= 200),
  created_by  text default lower(auth.jwt() ->> 'email'),
  created_at  timestamptz not null default now()
);
create unique index if not exists amenity_rates_date_uq on public.amenity_rates (from_date);

-- Who entered or corrected the day's tolls comes from the sign-in.
create or replace function public.toll_daily_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
declare me text := lower(auth.jwt() ->> 'email');
begin
  new.remarks := nullif(btrim(coalesce(new.remarks, '')), '');
  if tg_op = 'INSERT' then
    new.created_at := now(); new.created_by := coalesce(me, 'system (SQL Editor)'); new.updated_by := null; new.updated_at := null;
  else
    new.created_at := old.created_at; new.created_by := old.created_by; new.updated_by := coalesce(me, 'system (SQL Editor)'); new.updated_at := now();
  end if;
  return new;
end $$;
drop trigger if exists a_toll_daily_stamp on public.toll_daily;
create trigger a_toll_daily_stamp before insert or update on public.toll_daily for each row execute function public.toll_daily_stamp();

do $$
declare t text;
begin
  foreach t in array array['toll_daily', 'amenity_rates'] loop
    execute format('drop trigger if exists z_activity on public.%I', t);
    execute format('create trigger z_activity after insert or update or delete on public.%I for each row execute function public.pilot_activity_track()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "staff read" on public.%I', t);
    execute format('create policy "staff read" on public.%I for select to authenticated using (public.pilot_is_staff())', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
-- Daily tolls: Admins and Command Center Executives.
drop policy if exists "staff insert" on public.toll_daily;
create policy "staff insert" on public.toll_daily for insert to authenticated with check (public.pilot_can_write());
drop policy if exists "staff update" on public.toll_daily;
create policy "staff update" on public.toll_daily for update to authenticated using (public.pilot_can_write()) with check (public.pilot_can_write());
drop policy if exists "staff delete" on public.toll_daily;
create policy "staff delete" on public.toll_daily for delete to authenticated using (public.pilot_can_write());
-- Amenity budget: Admin only.
drop policy if exists "admin insert" on public.amenity_rates;
create policy "admin insert" on public.amenity_rates for insert to authenticated with check (public.pilot_is_admin());
drop policy if exists "admin update" on public.amenity_rates;
create policy "admin update" on public.amenity_rates for update to authenticated using (public.pilot_is_admin()) with check (public.pilot_is_admin());
drop policy if exists "admin delete" on public.amenity_rates;
create policy "admin delete" on public.amenity_rates for delete to authenticated using (public.pilot_is_admin());

-- 18. Profit & Loss: expenses, coach loans (EMI) and GST / commission (5 Dec 2026) ----------------------------
-- Adds new tables only; existing trips, coaches and all other data are untouched.
-- Who: only the Admin adds, corrects or removes these. Everyone else who can sign in (Command Center Executives,
--   Share Holders) can see them (view only).
-- pl_rates       = dated rates for the Profit & Loss, each kind with its own "with effect from" dates:
--                  'gst' = GST % included in the collection (GST = collection - collection / (1 + GST %));
--                  'commission' = booking commission % of the fare excluding GST, shown as a cost of its own;
--                  'maint' = Vehicle Maintenance in Rs per km: odometer km run (all coaches) x this rate.
-- expense_heads  = the list of expense types, each either 'management' (salaries, office rent...) or 'operating'.
--                  Vehicle running upkeep is the Vehicle Maintenance rate per km, so no operating heads to start.
-- fleet_expenses = each bill or payment: date, head, coach (empty = whole fleet / office), amount as paid.
--                  spread_months: 0 = counts on its date only; 1, 3, 6, 12... = spread evenly over that many months
--                  from its date (for example a yearly insurance premium spread over 12 months).
-- coach_loans    = one line per loan (usually one per coach): lender, loan amount, interest rate, EMI, first EMI date.
-- loan_emis      = each month's EMI split into interest and principal (from the lender's schedule). Interest is an
--                  expense in the Profit & Loss; principal is loan repayment, shown separately under cash flow.

create table if not exists public.pl_rates (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('gst', 'commission', 'maint')),
  from_date   date not null,
  value       numeric(8,2) not null check (value >= 0 and value < 10000 and (kind = 'maint' or value <= 50)),
  note        text check (note is null or length(note) <= 200),
  created_by  text default lower(auth.jwt() ->> 'email'),
  created_at  timestamptz not null default now()
);
create unique index if not exists pl_rates_uq on public.pl_rates (kind, from_date);

create table if not exists public.expense_heads (
  id          bigint generated always as identity primary key,
  name        text not null check (length(btrim(name)) between 1 and 60),
  kind        text not null check (kind in ('operating', 'management')),
  active      boolean not null default true,
  sort        smallint not null default 100,
  created_at  timestamptz not null default now()
);
create unique index if not exists expense_heads_name_uq on public.expense_heads (lower(name));

create table if not exists public.fleet_expenses (
  id             bigint generated always as identity primary key,
  on_date        date not null,
  head_id        bigint not null references public.expense_heads (id),
  coach_id       bigint references public.coaches (id),
  amount         numeric(12,2) not null check (amount > 0 and amount < 100000000),
  spread_months  smallint not null default 0 check (spread_months between 0 and 60),
  description    text check (description is null or length(description) <= 300),
  bill_no        text check (bill_no is null or length(bill_no) <= 60),
  created_by     text default lower(auth.jwt() ->> 'email'),
  created_at     timestamptz not null default now(),
  updated_by     text,
  updated_at     timestamptz
);
create index if not exists fleet_expenses_date_ix on public.fleet_expenses (on_date);

create table if not exists public.coach_loans (
  id           bigint generated always as identity primary key,
  coach_id     bigint references public.coaches (id),
  lender       text not null check (length(btrim(lender)) between 1 and 80),
  loan_no      text check (loan_no is null or length(loan_no) <= 60),
  amount       numeric(14,2) not null check (amount > 0),
  rate_pct     numeric(6,3) check (rate_pct is null or (rate_pct >= 0 and rate_pct < 60)),
  months       smallint check (months is null or months between 1 and 360),
  emi          numeric(12,2) check (emi is null or emi > 0),
  first_emi    date not null,
  active       boolean not null default true,
  note         text check (note is null or length(note) <= 200),
  created_by   text default lower(auth.jwt() ->> 'email'),
  created_at   timestamptz not null default now()
);

create table if not exists public.loan_emis (
  id          bigint generated always as identity primary key,
  loan_id     bigint not null references public.coach_loans (id),   -- no cascade: a loan with EMIs cannot be deleted
  due_date    date not null,
  interest    numeric(12,2) not null check (interest >= 0),
  principal   numeric(12,2) not null check (principal >= 0),
  paid_on     date,
  note        text check (note is null or length(note) <= 200),
  created_by  text default lower(auth.jwt() ->> 'email'),
  created_at  timestamptz not null default now(),
  updated_by  text,
  updated_at  timestamptz
);
create unique index if not exists loan_emis_uq on public.loan_emis (loan_id, due_date);

-- Who entered or corrected an expense or EMI comes from the sign-in.
create or replace function public.pilot_fin_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
declare me text := lower(auth.jwt() ->> 'email');
begin
  if tg_op = 'INSERT' then
    new.created_at := now(); new.created_by := coalesce(me, 'system (SQL Editor)'); new.updated_by := null; new.updated_at := null;
  else
    new.created_at := old.created_at; new.created_by := old.created_by; new.updated_by := coalesce(me, 'system (SQL Editor)'); new.updated_at := now();
  end if;
  return new;
end $$;
drop trigger if exists a_fleet_expenses_stamp on public.fleet_expenses;
create trigger a_fleet_expenses_stamp before insert or update on public.fleet_expenses for each row execute function public.pilot_fin_stamp();
drop trigger if exists a_loan_emis_stamp on public.loan_emis;
create trigger a_loan_emis_stamp before insert or update on public.loan_emis for each row execute function public.pilot_fin_stamp();

do $$
declare t text;
begin
  foreach t in array array['pl_rates', 'expense_heads', 'fleet_expenses', 'coach_loans', 'loan_emis'] loop
    execute format('drop trigger if exists z_activity on public.%I', t);
    execute format('create trigger z_activity after insert or update or delete on public.%I for each row execute function public.pilot_activity_track()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "staff read" on public.%I', t);
    execute format('create policy "staff read" on public.%I for select to authenticated using (public.pilot_is_staff())', t);
    execute format('drop policy if exists "admin insert" on public.%I', t);
    execute format('create policy "admin insert" on public.%I for insert to authenticated with check (public.pilot_is_admin())', t);
    execute format('drop policy if exists "admin update" on public.%I', t);
    execute format('create policy "admin update" on public.%I for update to authenticated using (public.pilot_is_admin()) with check (public.pilot_is_admin())', t);
    execute format('drop policy if exists "admin delete" on public.%I', t);
    execute format('create policy "admin delete" on public.%I for delete to authenticated using (public.pilot_is_admin())', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
-- Expense heads are never deleted from the portal (only switched off), so old expenses keep their head.
drop policy if exists "admin delete" on public.expense_heads;

-- Starting list of management expense heads (added only if missing; the Admin can add or switch off heads later).
insert into public.expense_heads (name, kind, sort) values
  ('Salaries (office & management)', 'management', 110), ('Office rent', 'management', 120),
  ('Office electricity, phone & internet', 'management', 130), ('Travel & conveyance', 'management', 140),
  ('Professional & bank charges', 'management', 150), ('Other management', 'management', 190)
on conflict do nothing;
-- Starting Vehicle Maintenance rate: Rs 5 per km from 1 Nov 2026, added only the first time (when there is no
-- maintenance rate at all). The Admin changes it later by adding a new rate with its own "with effect from" date.
insert into public.pl_rates (kind, from_date, value, note)
select 'maint', date '2026-11-01', 5, 'Starting rate'
where not exists (select 1 from public.pl_rates where kind = 'maint');

-- 20. Calendar on Home: tasks (7 Dec 2026) ------------------------------
-- Everyone who can sign in (Admin, Command Center Executive, Share Holder, Auditor) can add, edit and delete
-- calendar tasks. This is the ONLY place where Share Holders and Auditors can change something (Admin's choice).
-- Dates and times are India time (IST). Time is optional (empty = all day).
-- Each task is seen by everyone, or only by the people picked (plus whoever added it, and the Admin).
-- People can edit and delete the tasks they can see.
-- Who added or last changed a task comes from the sign-in, never from what is typed.
-- Every add, edit and delete goes to the Activity Log. Adds a new table only; existing data is untouched.
create table if not exists public.pilot_events (
  id           bigint generated always as identity primary key,
  on_date      date not null,
  at_time      time,
  title        text not null check (length(btrim(title)) between 2 and 200),
  details      text check (details is null or length(details) <= 2000),
  visible_to   text[],
  created_at   timestamptz not null default now(),
  created_by   text,
  created_name text,
  updated_at   timestamptz,
  updated_by   text,
  updated_name text
);
create index if not exists pilot_events_date_idx on public.pilot_events (on_date, at_time);

-- Who can see a task: empty (null) = everyone who can sign in. Otherwise only the emails listed, plus the person
-- who added it and the Admin. The database enforces this, so a hidden task never reaches anyone else's screen.
create or replace function public.pilot_event_visible(p_to text[], p_by text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.pilot_is_staff() and (
    p_to is null or public.pilot_is_admin()
    or lower(coalesce(auth.jwt() ->> 'email', '')) = p_by
    or lower(coalesce(auth.jwt() ->> 'email', '')) = any (p_to));
$$;

-- Names of the people who can sign in, for the "Who can see this task?" list (anyone signed in to the portal).
create or replace function public.pilot_people() returns table (email text, full_name text, role text)
language sql stable security definer set search_path = public as $$
  select s.email, s.full_name, s.role from public.pilot_staff s
  where s.active and public.pilot_is_staff() order by coalesce(nullif(btrim(s.full_name), ''), s.email);
$$;
revoke execute on function public.pilot_people() from public, anon;
grant execute on function public.pilot_people() to authenticated;

create or replace function public.pilot_events_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
declare me text := coalesce(lower(auth.jwt() ->> 'email'), 'system (SQL Editor)');
        nm text := (select nullif(btrim(s.full_name), '') from pilot_staff s where s.email = lower(auth.jwt() ->> 'email'));
begin
  new.title := btrim(new.title);
  new.details := nullif(btrim(coalesce(new.details, '')), '');
  -- picked people: lower case, no repeats; an empty pick means everyone
  if new.visible_to is not null then
    new.visible_to := (select array_agg(distinct lower(btrim(x)) order by lower(btrim(x))) from unnest(new.visible_to) x where btrim(coalesce(x, '')) <> '');
  end if;
  if tg_op = 'INSERT' then
    new.created_at := now(); new.created_by := me; new.created_name := nm;
    new.updated_at := null; new.updated_by := null; new.updated_name := null;
  else
    new.id := old.id; new.created_at := old.created_at; new.created_by := old.created_by; new.created_name := old.created_name;
    new.updated_at := now(); new.updated_by := me; new.updated_name := nm;
  end if;
  return new;
end $$;
drop trigger if exists a_events_stamp on public.pilot_events;
create trigger a_events_stamp before insert or update on public.pilot_events for each row execute function public.pilot_events_stamp();

drop trigger if exists z_activity on public.pilot_events;
create trigger z_activity after insert or update or delete on public.pilot_events for each row execute function public.pilot_activity_track();

alter table public.pilot_events enable row level security;
drop policy if exists "staff read" on public.pilot_events;
create policy "staff read" on public.pilot_events for select to authenticated using (public.pilot_event_visible(visible_to, created_by));
drop policy if exists "staff insert" on public.pilot_events;
create policy "staff insert" on public.pilot_events for insert to authenticated with check (public.pilot_is_staff());
drop policy if exists "staff update" on public.pilot_events;
create policy "staff update" on public.pilot_events for update to authenticated using (public.pilot_event_visible(visible_to, created_by)) with check (public.pilot_is_staff());
drop policy if exists "staff delete" on public.pilot_events;
create policy "staff delete" on public.pilot_events for delete to authenticated using (public.pilot_event_visible(visible_to, created_by));
revoke all on public.pilot_events from anon, authenticated;
grant select, insert, update, delete on public.pilot_events to authenticated;
grant all on public.pilot_events to service_role;
notify pgrst, 'reload schema';

-- 21. Expenses that repeat every month, with effect from a date (7 Dec 2026) ----------------
-- repeat_monthly = the amount is per month from on_date ("with effect from") onward, until until_date (empty = ongoing)
-- or until a newer monthly entry for the same head and coach takes over. Old rows default to false, so nothing changes.
alter table public.fleet_expenses add column if not exists repeat_monthly boolean not null default false;
alter table public.fleet_expenses add column if not exists until_date date;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'fleet_expenses_until_ck') then
    alter table public.fleet_expenses add constraint fleet_expenses_until_ck check (until_date is null or until_date >= on_date);
  end if;
end $$;
notify pgrst, 'reload schema';

-- 22. Thumbs up / thumbs down on suggestions (10 Dec 2026) ------------------------
-- Everyone who can sign in (Admin, Command Center Executive, Share Holder, Auditor) can give each suggestion
-- a thumbs up or a thumbs down, once per person. Tapping again takes the vote back; tapping the other one switches it.
-- Nobody can vote on their own suggestion. Who voted comes from the sign-in, never from what is typed.
-- Everyone can see the counts and who voted. Adds a new table only; existing data is untouched.
create table if not exists public.pilot_suggestion_votes (
  id            bigint generated always as identity primary key,
  suggestion_id bigint not null references public.pilot_suggestions (id),
  voter         text not null,
  voter_name    text,
  vote          smallint not null check (vote in (1, -1)),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz,
  unique (suggestion_id, voter)
);
create index if not exists pilot_suggestion_votes_sugg_idx on public.pilot_suggestion_votes (suggestion_id);

create or replace function public.pilot_suggestion_votes_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
declare me text := lower(auth.jwt() ->> 'email');
begin
  if me is null then raise exception 'Votes are given from the portal after signing in.'; end if;
  if tg_op = 'INSERT' then
    if exists (select 1 from pilot_suggestions s where s.id = new.suggestion_id and s.created_by = me) then
      raise exception 'You cannot vote on your own suggestion.';
    end if;
    new.voter := me; new.created_at := now(); new.updated_at := null;
  else
    new.id := old.id; new.suggestion_id := old.suggestion_id; new.voter := old.voter; new.created_at := old.created_at;
    new.updated_at := now();
  end if;
  new.voter_name := (select nullif(btrim(s.full_name), '') from pilot_staff s where s.email = me);
  return new;
end $$;
drop trigger if exists a_suggestion_votes_stamp on public.pilot_suggestion_votes;
create trigger a_suggestion_votes_stamp before insert or update on public.pilot_suggestion_votes for each row execute function public.pilot_suggestion_votes_stamp();

drop trigger if exists z_activity on public.pilot_suggestion_votes;
create trigger z_activity after insert or update or delete on public.pilot_suggestion_votes for each row execute function public.pilot_activity_track();

alter table public.pilot_suggestion_votes enable row level security;
drop policy if exists "staff read" on public.pilot_suggestion_votes;
create policy "staff read" on public.pilot_suggestion_votes for select to authenticated using (public.pilot_is_staff());
drop policy if exists "own insert" on public.pilot_suggestion_votes;
create policy "own insert" on public.pilot_suggestion_votes for insert to authenticated
  with check (public.pilot_is_staff() and voter = lower(auth.jwt() ->> 'email'));
drop policy if exists "own update" on public.pilot_suggestion_votes;
create policy "own update" on public.pilot_suggestion_votes for update to authenticated
  using (public.pilot_is_staff() and voter = lower(auth.jwt() ->> 'email')) with check (voter = lower(auth.jwt() ->> 'email'));
drop policy if exists "own delete" on public.pilot_suggestion_votes;
create policy "own delete" on public.pilot_suggestion_votes for delete to authenticated
  using (public.pilot_is_staff() and voter = lower(auth.jwt() ->> 'email'));
revoke all on public.pilot_suggestion_votes from anon, authenticated;
grant select, insert, update, delete on public.pilot_suggestion_votes to authenticated;
grant all on public.pilot_suggestion_votes to service_role;
notify pgrst, 'reload schema';

-- 23. Edit a suggestion's words (10 Dec 2026) ----------------------------------------------
-- The person who made a suggestion, and the Admin, can change its type, one-line title and details, only while it is Pending.
-- Only the Admin can still accept, reject, mark executed or change the status. Votes stay as they are.
-- Who last changed the words, and when, is stamped from the sign-in. The old words stay in the Activity Log.
-- Adds two columns and replaces the stamp rule; existing suggestions are untouched.
alter table public.pilot_suggestions add column if not exists edited_at timestamptz;
alter table public.pilot_suggestions add column if not exists edited_by text;

create or replace function public.pilot_suggestions_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
declare me text := lower(auth.jwt() ->> 'email'); adm boolean := me is null or pilot_is_admin();
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := coalesce(me, 'system (SQL Editor)');
    new.created_name := (select nullif(btrim(s.full_name), '') from pilot_staff s where s.email = new.created_by);
    new.title := btrim(new.title);
    new.details := nullif(btrim(coalesce(new.details, '')), '');
    new.status := 'pending';
    new.reason := null; new.decided_by := null; new.decided_name := null; new.decided_at := null; new.executed_by := null; new.executed_at := null;
    new.edited_at := null; new.edited_by := null;
    return new;
  end if;
  -- UPDATE: the Admin (and the SQL Editor, which has no sign-in), or the person who made the suggestion (words only)
  if not adm and me is distinct from old.created_by then raise exception 'Only the Admin or the person who made this suggestion can change it.'; end if;
  new.id := old.id; new.created_at := old.created_at; new.created_by := old.created_by; new.created_name := old.created_name;
  new.page := old.page;
  new.title := btrim(new.title);
  new.details := nullif(btrim(coalesce(new.details, '')), '');
  if new.title is distinct from old.title or new.details is distinct from old.details or new.kind is distinct from old.kind then
    if old.status <> 'pending' and me is not null then raise exception 'A suggestion can be edited only while it is Pending.'; end if;
    new.edited_at := now(); new.edited_by := coalesce(me, 'system (SQL Editor)');
  else
    new.edited_at := old.edited_at; new.edited_by := old.edited_by;
  end if;
  if not adm then
    -- the author can change the words only; the decision stays exactly as the Admin left it
    new.status := old.status; new.reason := old.reason; new.decided_by := old.decided_by; new.decided_name := old.decided_name;
    new.decided_at := old.decided_at; new.executed_by := old.executed_by; new.executed_at := old.executed_at;
    return new;
  end if;
  new.reason := nullif(btrim(coalesce(new.reason, '')), '');
  if new.status = 'pending' then
    new.reason := null; new.decided_by := null; new.decided_name := null; new.decided_at := null;
  elsif (new.status in ('accepted', 'rejected') and new.status <> old.status and not (new.status = 'accepted' and old.status = 'executed'))
     or (new.status = 'executed' and old.status in ('pending', 'rejected')) then
    new.decided_by := coalesce(me, 'system (SQL Editor)'); new.decided_at := now();
    new.decided_name := (select nullif(btrim(s.full_name), '') from pilot_staff s where s.email = new.decided_by);
  else
    new.decided_by := old.decided_by; new.decided_name := old.decided_name; new.decided_at := old.decided_at;
  end if;
  if new.status = 'executed' and old.status <> 'executed' then
    new.executed_by := coalesce(me, 'system (SQL Editor)'); new.executed_at := now();
  elsif new.status = 'executed' then
    new.executed_by := old.executed_by; new.executed_at := old.executed_at;
  else
    new.executed_by := null; new.executed_at := null;
  end if;
  return new;
end $$;

drop policy if exists "author update" on public.pilot_suggestions;
create policy "author update" on public.pilot_suggestions for update to authenticated
  using (public.pilot_is_staff() and created_by = lower(auth.jwt() ->> 'email'))
  with check (public.pilot_is_staff() and created_by = lower(auth.jwt() ->> 'email'));
notify pgrst, 'reload schema';

-- 8. Starting data -----------------------------------------------------------
insert into public.pilot_staff (email, full_name, role) values
  ('ukch@evgo.earth', 'Uday Circar', 'admin')
on conflict (email) do nothing;

-- Coaches and services are added in the portal (Coaches & Services tab).

-- Pilot names and phone numbers are added in the portal (Pilots tab), never stored in this public repo.
