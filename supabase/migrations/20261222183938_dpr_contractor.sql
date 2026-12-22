-- Applied 2026-12-23. A city on vendors, and the contractor (a manpower supplier) on a daily report.
-- Only adds columns and functions and replaces save_dpr. No existing row is changed.

alter table public.vendors add column city text;

-- The name is kept with the report: supervisors cannot read the vendor list, and removing a vendor must not blank old reports.
alter table public.dpr_reports add column contractor_vendor_id uuid references public.vendors(id) on delete set null;
alter table public.dpr_reports add column contractor_name text;

-- Manpower suppliers in the project's city, for someone who may see that project. Only the id and name are returned.
create or replace function public.dpr_contractors(p_project uuid) returns table (id uuid, name text)
language sql stable security definer set search_path = public
as $$
  select v.id, v.name
  from vendors v
  join projects p on p.id = p_project
  where dpr_can_access(p_project)
    and v.category = 'Manpower Supplier'
    and not v.is_one_time
    and lower(btrim(v.city)) = lower(btrim(p.project_location))
  order by v.name
$$;
revoke execute on function public.dpr_contractors(uuid) from public, anon;
grant execute on function public.dpr_contractors(uuid) to authenticated;

-- The saved name always comes from the vendor list, never from what the caller sends.
create or replace function public.dpr_report_contractor() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.contractor_vendor_id is null then
    -- A name may stay (its vendor was removed) or be cleared, but not be typed in.
    if tg_op = 'INSERT' or new.contractor_name is distinct from old.contractor_name then
      new.contractor_name := null;
    end if;
  elsif tg_op = 'UPDATE' and new.contractor_vendor_id is not distinct from old.contractor_vendor_id then
    new.contractor_name := old.contractor_name;
  else
    select c.name into new.contractor_name from dpr_contractors(new.project_id) c where c.id = new.contractor_vendor_id;
    if not found then
      raise exception 'That contractor is not a manpower supplier in this project''s city.';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.dpr_report_contractor() from public, anon, authenticated;
create trigger dpr_report_contractor before insert or update on public.dpr_reports
  for each row execute function public.dpr_report_contractor();

-- save_dpr as before, with the two contractor fields.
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
    remarks = nullif(btrim(p ->> 'remarks'), ''),
    contractor_vendor_id = nullif(p ->> 'contractor_vendor_id', '')::uuid,
    contractor_name = nullif(p ->> 'contractor_name', '')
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
