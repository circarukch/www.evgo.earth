-- EVGO Pilots portal (www.evgo.earth/pilots): run once in Supabase > SQL Editor > New query.
-- Safe to run again: it only adds what is missing and never deletes data.
--
-- Who can see anything: only emails listed in public.pilot_staff.
-- Anyone else who signs in (for example a Download Center visitor) sees nothing.

-- 0. Staff list --------------------------------------------------------------
create table if not exists public.pilot_staff (
  email      text primary key check (email = lower(email)),
  full_name  text,
  role       text not null default 'executive' check (role in ('admin', 'executive')),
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
  locked_at    timestamptz not null default now(),
  unique (period_kind, period_start)
);

-- Trips and adjustments inside an approved period cannot be added, changed or removed.
create or replace function public.pilot_guard_locked() returns trigger
language plpgsql security definer set search_path = public as $$
declare d1 date; d2 date;
begin
  if tg_table_name = 'trips' then
    d1 := case when tg_op = 'INSERT' then null else old.travel_date end;
    d2 := case when tg_op = 'DELETE' then null else new.travel_date end;
  else
    d1 := case when tg_op = 'INSERT' then null else old.on_date end;
    d2 := case when tg_op = 'DELETE' then null else new.on_date end;
  end if;
  if exists (select 1 from pay_locks l
             where (d1 between l.period_start and l.period_end) or (d2 between l.period_start and l.period_end)) then
    raise exception 'This pay period is approved and locked. Ask an admin to unlock it first.';
  end if;
  if tg_op = 'UPDATE' and tg_table_name = 'trips' then
    new.updated_by := lower(auth.jwt() ->> 'email');
    new.updated_at := now();
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

drop trigger if exists trips_lock_guard on public.trips;
create trigger trips_lock_guard before insert or update or delete on public.trips
  for each row execute function public.pilot_guard_locked();
drop trigger if exists adj_lock_guard on public.pilot_adjustments;
create trigger adj_lock_guard before insert or update or delete on public.pilot_adjustments
  for each row execute function public.pilot_guard_locked();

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

create or replace function public.pilot_rate_of(pid bigint) returns numeric
language sql stable security definer set search_path = public as $$
  select case when p.pay_cycle = 'monthly' then coalesce(p.monthly_rate, s.monthly_rate) else coalesce(p.weekly_rate, s.weekly_rate) end
  from pilots p cross join pay_settings s where p.id = pid and s.id = 1;
$$;

create or replace function public.pilot_trip_rates() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.pilot1_id is distinct from old.pilot1_id or new.pilot1_rate is null then
    new.pilot1_rate := pilot_rate_of(new.pilot1_id);
  end if;
  if new.pilot2_id is null then new.pilot2_rate := null;
  elsif tg_op = 'INSERT' or new.pilot2_id is distinct from old.pilot2_id or new.pilot2_rate is null then
    new.pilot2_rate := pilot_rate_of(new.pilot2_id);
  end if;
  return new;
end $$;
drop trigger if exists a1_trips_rates on public.trips;
create trigger a1_trips_rates before insert or update on public.trips for each row execute function public.pilot_trip_rates();

-- Existing trips without a stored rate get today's rate (only runs once).
alter table public.trips disable trigger user;
update public.trips set pilot1_rate = public.pilot_rate_of(pilot1_id) where pilot1_rate is null;
update public.trips set pilot2_rate = public.pilot_rate_of(pilot2_id) where pilot2_rate is null and pilot2_id is not null;
alter table public.trips enable trigger user;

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

do $$
declare t text;
begin
  -- staff: read and write day-to-day data
  foreach t in array array['pilots','coaches','services','trips','pilot_adjustments'] loop
    execute format('drop policy if exists "staff read" on public.%I', t);
    execute format('drop policy if exists "staff insert" on public.%I', t);
    execute format('drop policy if exists "staff update" on public.%I', t);
    execute format('create policy "staff read" on public.%I for select to authenticated using (public.pilot_is_staff())', t);
    execute format('create policy "staff insert" on public.%I for insert to authenticated with check (public.pilot_is_staff())', t);
    execute format('create policy "staff update" on public.%I for update to authenticated using (public.pilot_is_staff()) with check (public.pilot_is_staff())', t);
  end loop;
  -- staff may read these; only admins change them
  foreach t in array array['pilot_staff','pay_settings','pay_locks','pilot_change_log'] loop
    execute format('drop policy if exists "staff read" on public.%I', t);
    execute format('create policy "staff read" on public.%I for select to authenticated using (public.pilot_is_staff())', t);
  end loop;
end $$;

drop policy if exists "staff delete" on public.pilot_adjustments;
create policy "staff delete" on public.pilot_adjustments for delete to authenticated using (public.pilot_is_staff());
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

-- 7. Table access (row rules above still apply) ------------------------------
grant usage on schema public to authenticated, service_role;
grant select, insert, update on public.pilots, public.coaches, public.services, public.trips, public.pilot_adjustments to authenticated;
grant delete on public.trips, public.pilot_adjustments to authenticated;
grant select, insert, update, delete on public.pilot_staff to authenticated;
grant select, update on public.pay_settings to authenticated;
grant select, insert, delete on public.pay_locks to authenticated;
grant select on public.pilot_change_log to authenticated;
grant execute on function public.pilot_is_staff(), public.pilot_is_admin() to authenticated;
revoke execute on function public.pilot_rate_of(bigint) from public, anon;
grant all on public.pilot_staff, public.pilots, public.coaches, public.services, public.trips,
             public.pilot_adjustments, public.pay_settings, public.pay_locks, public.pilot_change_log to service_role;
revoke all on public.pilot_staff, public.pilots, public.coaches, public.services, public.trips,
              public.pilot_adjustments, public.pay_settings, public.pay_locks, public.pilot_change_log from anon;

-- 8. Starting data -----------------------------------------------------------
insert into public.pilot_staff (email, full_name, role) values
  ('ukch@evgo.earth', 'Uday Circar', 'admin')
on conflict (email) do nothing;

insert into public.coaches (reg_no) values ('AP39 WV 1127'), ('AP39 WV 1137')
on conflict (reg_no) do nothing;

insert into public.services (code, dep_time, origin, destination) values
  ('EVGO-0415-GNT--HYB', '04:15', 'Guntur', 'Hyderabad'),
  ('EVGO-1215-GNT--HYB', '12:15', 'Guntur', 'Hyderabad'),
  ('EVGO-2115-GNT--HYB', '21:15', 'Guntur', 'Hyderabad'),
  ('EVGO-0415-HYB--GNT', '04:15', 'Hyderabad', 'Guntur'),
  ('EVGO-1215-HYB--GNT', '12:15', 'Hyderabad', 'Guntur'),
  ('EVGO-2115-HYB--GNT', '21:15', 'Hyderabad', 'Guntur')
on conflict (code) do nothing;

-- Pilot names and phone numbers are added in the portal (Pilots tab), never stored in this public repo.
