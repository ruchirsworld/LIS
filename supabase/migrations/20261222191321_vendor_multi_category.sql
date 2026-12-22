-- Applied 2026-12-23. A vendor can be of several kinds, kept in vendors.category separated by commas.
-- Only replaces dpr_contractors, so a supplier who is also something else is still offered on daily reports.
-- No table, column or existing row is changed.

create or replace function public.dpr_contractors(p_project uuid) returns table (id uuid, name text)
language sql stable security definer set search_path = public
as $$
  select v.id, v.name
  from vendors v
  join projects p on p.id = p_project
  where dpr_can_access(p_project)
    and 'Manpower Supplier' = any (regexp_split_to_array(btrim(v.category), '\s*,\s*'))
    and not v.is_one_time
    and lower(btrim(v.city)) = lower(btrim(p.project_location))
  order by v.name
$$;
revoke execute on function public.dpr_contractors(uuid) from public, anon;
grant execute on function public.dpr_contractors(uuid) to authenticated;
