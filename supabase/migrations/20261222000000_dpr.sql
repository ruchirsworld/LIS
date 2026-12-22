-- Daily Progress Report (DPR). Additive only: new tables, new functions, one new private bucket and policies for that bucket.
-- No existing table, row, policy or trigger is changed. DPR never touches the ledger, expenses, wages or attendance.
--
-- Who can do what
--   Admin       everything, including deleting a report.
--   CXO         see, add and change every report; manage work items.
--   Supervisor  only projects linked to them in supervisor_projects. Adds or changes reports dated today or the two days
--               before (India date). Cannot delete a report or change work items.

-- ── Helpers ──────────────────────────────────────────────────────────────────

-- The date on site. The database runs on UTC, which is a day behind India until 5:30 in the morning.
create or replace function dpr_today() returns date
language sql stable set search_path = public
as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- Linked projects only. Deliberately narrower than the projects table's own rule, which also shows a supervisor any
-- project they once filed an expense on.
create or replace function dpr_can_access(p_project uuid) returns boolean
language sql stable set search_path = public
as $$
  select is_back_office()
      or exists (select 1 from supervisor_projects sp where sp.project_id = p_project and sp.profile_id = auth.uid())
$$;

create or replace function dpr_can_write(p_project uuid, p_date date) returns boolean
language sql stable set search_path = public
as $$
  select is_back_office()
      or (dpr_can_access(p_project) and p_date between dpr_today() - 2 and dpr_today())
$$;

-- ── Tables ───────────────────────────────────────────────────────────────────

create table dpr_work_items (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  unit text not null check (unit in ('nos', 'sqm', 'rmt', 'cum', 'kg', 'bags', 'trips', 'hrs', 'ltr', 'lot')),
  total_scope numeric(14, 3) check (total_scope >= 0),
  sort_order int not null default 0,
  archived_at timestamptz,
  created_by uuid default auth.uid() references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, project_id)
);
create index dpr_work_items_project_idx on dpr_work_items (project_id);
create index dpr_work_items_by_idx on dpr_work_items (created_by);

create table dpr_reports (
  id uuid primary key default gen_random_uuid(),
  -- A project with reports cannot be deleted: its history and photos would be lost with it.
  project_id uuid not null references projects(id) on delete restrict,
  report_date date not null,
  prepared_by text not null check (btrim(prepared_by) <> ''),
  weather text,
  start_time time,
  end_time time,
  other_work text,
  hindrances text,
  toolbox_talk boolean not null default false,
  incident boolean not null default false,
  incident_note text,
  plan_tomorrow text,
  remarks text,
  created_by uuid default auth.uid() references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (project_id, report_date),
  unique (id, project_id),
  check (not incident or btrim(coalesce(incident_note, '')) <> '')
);
create index dpr_reports_date_idx on dpr_reports (report_date);
create index dpr_reports_created_by_idx on dpr_reports (created_by);
create index dpr_reports_updated_by_idx on dpr_reports (updated_by);

create table dpr_manpower (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references dpr_reports(id) on delete cascade,
  trade text not null check (trade in (
    'Site Supervisor', 'Mali / Gardener', 'Skilled Labour', 'Unskilled Labour', 'Plumber', 'Electrician', 'Mason',
    'Driver / Operator', 'Helper')),
  source text not null check (source in ('own', 'agency')),
  head_count int not null check (head_count > 0),
  unique (report_id, trade, source)
);

-- project_id is carried so the two foreign keys below can refuse a work item of another project.
create table dpr_work_entries (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null,
  project_id uuid not null,
  work_item_id uuid not null,
  quantity numeric(14, 3) not null check (quantity > 0),
  unique (report_id, work_item_id),
  foreign key (report_id, project_id) references dpr_reports (id, project_id) on delete cascade,
  -- No cascade: a work item with recorded work can be archived, never deleted.
  foreign key (work_item_id, project_id) references dpr_work_items (id, project_id)
);
create index dpr_work_entries_item_idx on dpr_work_entries (work_item_id);

create table dpr_materials (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references dpr_reports(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  quantity numeric(14, 3) not null check (quantity >= 0),
  unit text not null check (unit in ('nos', 'sqm', 'rmt', 'cum', 'kg', 'bags', 'trips', 'hrs', 'ltr', 'lot')),
  sort_order int not null default 0
);
create index dpr_materials_report_idx on dpr_materials (report_id);

create table dpr_machinery (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references dpr_reports(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  units int not null check (units > 0),
  hours numeric(6, 2) not null default 0 check (hours >= 0),
  sort_order int not null default 0
);
create index dpr_machinery_report_idx on dpr_machinery (report_id);

create table dpr_photos (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null,
  project_id uuid not null,
  path text not null unique,
  caption text,
  created_by uuid default auth.uid() references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (report_id, project_id) references dpr_reports (id, project_id) on delete cascade,
  check (path like project_id::text || '/' || report_id::text || '/%')
);
create index dpr_photos_report_idx on dpr_photos (report_id);
create index dpr_photos_by_idx on dpr_photos (created_by);

-- ── Guards on the new tables ─────────────────────────────────────────────────

-- A report never moves to another project or date (one per project per day, and photo paths carry the project),
-- and who made it first stays on record.
create or replace function dpr_report_guard() returns trigger
language plpgsql set search_path = public
as $$
begin
  if new.project_id <> old.project_id or new.report_date <> old.report_date then
    raise exception 'A report''s project and date cannot be changed.';
  end if;
  -- created_by may only be cleared (by removing the user), never handed to someone else.
  if new.created_by is not null and new.created_by is distinct from old.created_by then
    new.created_by := old.created_by;
  end if;
  new.created_at := old.created_at;
  new.updated_at := clock_timestamp();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end $$;
create trigger dpr_report_guard before update on dpr_reports for each row execute function dpr_report_guard();

-- Changing the unit or the project of an item with recorded work would turn its totals into nonsense.
create or replace function dpr_work_item_guard() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if (new.unit <> old.unit or new.project_id <> old.project_id)
     and exists (select 1 from dpr_work_entries e where e.work_item_id = old.id) then
    raise exception 'This item already has recorded work, so its unit cannot be changed. Archive it and add a new item.';
  end if;
  return new;
end $$;
create trigger dpr_work_item_guard before update on dpr_work_items for each row execute function dpr_work_item_guard();

-- ── Row level security ───────────────────────────────────────────────────────

alter table dpr_work_items enable row level security;
alter table dpr_reports enable row level security;
alter table dpr_manpower enable row level security;
alter table dpr_work_entries enable row level security;
alter table dpr_materials enable row level security;
alter table dpr_machinery enable row level security;
alter table dpr_photos enable row level security;

revoke all on dpr_work_items, dpr_reports, dpr_manpower, dpr_work_entries, dpr_materials, dpr_machinery, dpr_photos from anon;

create policy dpr_work_items_select on dpr_work_items for select to authenticated using (dpr_can_access(project_id));
create policy dpr_work_items_insert on dpr_work_items for insert to authenticated with check ((select is_back_office()));
create policy dpr_work_items_update on dpr_work_items for update to authenticated
  using ((select is_back_office())) with check ((select is_back_office()));
create policy dpr_work_items_delete on dpr_work_items for delete to authenticated using ((select is_back_office()));

create policy dpr_reports_select on dpr_reports for select to authenticated using (dpr_can_access(project_id));
create policy dpr_reports_insert on dpr_reports for insert to authenticated
  with check (dpr_can_write(project_id, report_date) and created_by = (select auth.uid()));
create policy dpr_reports_update on dpr_reports for update to authenticated
  using (dpr_can_write(project_id, report_date)) with check (dpr_can_write(project_id, report_date));
create policy dpr_reports_delete on dpr_reports for delete to authenticated using ((select is_admin()));

-- The lines of a report: seen by whoever sees the report, changed by whoever may change it. (The lookup on dpr_reports
-- runs under that table's own rules.) Editing a report replaces its lines, so writers may delete lines.
do $$
declare t text;
begin
  foreach t in array array['dpr_manpower', 'dpr_work_entries', 'dpr_materials', 'dpr_machinery'] loop
    execute format('create policy %I on %I for select to authenticated using (exists (select 1 from dpr_reports r where r.id = %I.report_id))',
      t || '_select', t, t);
    execute format('create policy %I on %I for insert to authenticated with check (exists (select 1 from dpr_reports r where r.id = %I.report_id and dpr_can_write(r.project_id, r.report_date)))',
      t || '_insert', t, t);
    execute format('create policy %I on %I for delete to authenticated using (exists (select 1 from dpr_reports r where r.id = %I.report_id and dpr_can_write(r.project_id, r.report_date)))',
      t || '_delete', t, t);
  end loop;
end $$;

create policy dpr_photos_select on dpr_photos for select to authenticated using (dpr_can_access(project_id));
create policy dpr_photos_insert on dpr_photos for insert to authenticated
  with check (created_by = (select auth.uid())
    and exists (select 1 from dpr_reports r where r.id = dpr_photos.report_id and dpr_can_write(r.project_id, r.report_date)));
create policy dpr_photos_delete on dpr_photos for delete to authenticated
  using (((select is_back_office()) or created_by = (select auth.uid()))
    and exists (select 1 from dpr_reports r where r.id = dpr_photos.report_id and dpr_can_write(r.project_id, r.report_date)));

-- ── Saving a whole report at once ────────────────────────────────────────────

-- Runs with the caller's own rights, so every rule above applies. Give "id" and "updated_at" to change a report; leave
-- them out to add one. A second new report for the same project and day is refused rather than written over the first.
create or replace function save_dpr(p jsonb) returns uuid
language plpgsql security invoker set search_path = public
as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_project uuid := (p ->> 'project_id')::uuid;
  v_date date := (p ->> 'report_date')::date;
  v_seen timestamptz := nullif(p ->> 'updated_at', '')::timestamptz;
  v_old dpr_reports%rowtype;
begin
  if not dpr_can_access(v_project) then
    raise exception 'You do not have access to this project.';
  end if;
  if v_date > dpr_today() then
    raise exception 'A report cannot be dated in the future.';
  end if;
  if not dpr_can_write(v_project, v_date) then
    raise exception 'Reports can be added or changed only for today and the two days before.';
  end if;

  if v_id is null then
    if exists (select 1 from dpr_reports where project_id = v_project and report_date = v_date) then
      raise exception 'There is already a report for this project on this date. Open it to make changes.';
    end if;
    insert into dpr_reports (project_id, report_date, prepared_by)
    values (v_project, v_date, p ->> 'prepared_by')
    returning id into v_id;
  else
    select * into v_old from dpr_reports where id = v_id for update;
    if not found or v_old.project_id <> v_project or v_old.report_date <> v_date then
      raise exception 'This report was not found. It may have been deleted.';
    end if;
    if v_seen is not null and v_old.updated_at <> v_seen then
      raise exception 'Someone else changed this report while you were editing it. Open it again before saving.';
    end if;
  end if;

  update dpr_reports set
    prepared_by = p ->> 'prepared_by',
    weather = nullif(btrim(p ->> 'weather'), ''),
    start_time = nullif(p ->> 'start_time', '')::time,
    end_time = nullif(p ->> 'end_time', '')::time,
    other_work = nullif(btrim(p ->> 'other_work'), ''),
    hindrances = nullif(btrim(p ->> 'hindrances'), ''),
    toolbox_talk = coalesce((p ->> 'toolbox_talk')::boolean, false),
    incident = coalesce((p ->> 'incident')::boolean, false),
    incident_note = nullif(btrim(p ->> 'incident_note'), ''),
    plan_tomorrow = nullif(btrim(p ->> 'plan_tomorrow'), ''),
    remarks = nullif(btrim(p ->> 'remarks'), '')
  where id = v_id;

  delete from dpr_manpower where report_id = v_id;
  insert into dpr_manpower (report_id, trade, source, head_count)
  select v_id, x.trade, x.source, x.head_count
  from jsonb_to_recordset(coalesce(p -> 'manpower', '[]')) as x(trade text, source text, head_count int)
  where x.head_count > 0;

  delete from dpr_work_entries where report_id = v_id;
  insert into dpr_work_entries (report_id, project_id, work_item_id, quantity)
  select v_id, v_project, x.work_item_id, x.quantity
  from jsonb_to_recordset(coalesce(p -> 'work', '[]')) as x(work_item_id uuid, quantity numeric)
  where x.quantity > 0;

  delete from dpr_materials where report_id = v_id;
  insert into dpr_materials (report_id, name, quantity, unit, sort_order)
  select v_id, x.value ->> 'name', (x.value ->> 'quantity')::numeric, x.value ->> 'unit', x.ordinality::int
  from jsonb_array_elements(coalesce(p -> 'materials', '[]')) with ordinality x;

  delete from dpr_machinery where report_id = v_id;
  insert into dpr_machinery (report_id, name, units, hours, sort_order)
  select v_id, x.value ->> 'name', (x.value ->> 'units')::int, coalesce((x.value ->> 'hours')::numeric, 0), x.ordinality::int
  from jsonb_array_elements(coalesce(p -> 'machinery', '[]')) with ordinality x;

  return v_id;
end $$;

revoke execute on function dpr_today(), dpr_can_access(uuid), dpr_can_write(uuid, date), save_dpr(jsonb) from public, anon;
grant execute on function dpr_today(), dpr_can_access(uuid), dpr_can_write(uuid, date), save_dpr(jsonb) to authenticated;
revoke execute on function dpr_report_guard(), dpr_work_item_guard() from public, anon, authenticated;

-- ── Photos ───────────────────────────────────────────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dpr-photos', 'dpr-photos', false, 5242880, array['image/jpeg']);

-- Files are stored as <project id>/<report id>/<file>. The report must exist before its photos are uploaded.
create policy dpr_photos_files_select on storage.objects for select to authenticated
  using (bucket_id = 'dpr-photos' and (
    (select public.is_back_office())
    or exists (select 1 from public.supervisor_projects sp
               where sp.profile_id = (select auth.uid()) and sp.project_id::text = (storage.foldername(objects.name))[1])));

create policy dpr_photos_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'dpr-photos' and exists (
    select 1 from public.dpr_reports r
    where r.project_id::text = (storage.foldername(objects.name))[1]
      and r.id::text = (storage.foldername(objects.name))[2]
      and public.dpr_can_write(r.project_id, r.report_date)));

create policy dpr_photos_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'dpr-photos' and (
    (select public.is_back_office())
    or (owner_id = (select auth.uid())::text and exists (
      select 1 from public.dpr_reports r
      where r.project_id::text = (storage.foldername(objects.name))[1]
        and r.id::text = (storage.foldername(objects.name))[2]
        and public.dpr_can_write(r.project_id, r.report_date)))));
