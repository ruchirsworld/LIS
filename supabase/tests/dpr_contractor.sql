-- Contractor on a daily report. Rolled back on purpose: the last statement always raises.
-- Run after 20261222183938_dpr_contractor.sql and 20261222191321_vendor_multi_category.sql. A passing run ends with an error that starts PASS.
do $$
declare
  v_admin uuid; v_sup uuid; v_client uuid; v_a uuid; v_b uuid;
  v_here uuid; v_away uuid; v_other uuid; v_rep uuid; v_name text; v_n int;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select id into v_admin from profiles where role = 'admin' limit 1;
  select id into v_sup from profiles where role = 'supervisor' limit 1;
  if v_admin is null or v_sup is null then raise exception 'FAIL: the test needs an admin and a supervisor'; end if;

  insert into clients (name) values ('ZZ DPR Client') returning id into v_client;
  insert into projects (name, client_id, project_location) values ('ZZ Linked', v_client, 'Dehradun') returning id into v_a;
  insert into projects (name, client_id, project_location) values ('ZZ Other', v_client, 'Dehradun') returning id into v_b;
  insert into supervisor_projects (profile_id, project_id) values (v_sup, v_a);
  insert into vendors (name, category, city) values ('ZZ Crew Here', 'Material, Manpower Supplier', ' dehradun ') returning id into v_here;
  insert into vendors (name, category, city) values ('ZZ Crew Away', 'Manpower Supplier', 'Ujjain') returning id into v_away;
  insert into vendors (name, category, city) values ('ZZ Builder', 'Contractor, Manpower', 'Dehradun') returning id into v_other;

  perform set_config('request.jwt.claims', json_build_object('sub', v_sup, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_sup::text, true);
  set local role authenticated;

  select count(*) into v_n from dpr_contractors(v_a) where id in (v_here, v_away, v_other);
  if v_n <> 1 then raise exception 'FAIL: expected only the Dehradun manpower supplier, got %', v_n; end if;
  select count(*) into v_n from dpr_contractors(v_b);
  if v_n <> 0 then raise exception 'FAIL: names shown for a project that is not the supervisor''s'; end if;

  v_rep := save_dpr(jsonb_build_object('project_id', v_a, 'report_date', v_today, 'prepared_by', 'Sup',
    'contractor_vendor_id', v_here, 'contractor_name', 'Made up'));
  select contractor_name into v_name from dpr_reports where id = v_rep;
  if v_name <> 'ZZ Crew Here' then raise exception 'FAIL: the name did not come from the vendor list: %', v_name; end if;

  begin
    perform save_dpr(jsonb_build_object('id', v_rep, 'project_id', v_a, 'report_date', v_today, 'prepared_by', 'Sup', 'contractor_vendor_id', v_away));
    raise exception 'FAIL: a supplier from another city was accepted';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;

  -- Removing the vendor keeps the name on the report.
  reset role;
  delete from vendors where id = v_here;
  select contractor_name into v_name from dpr_reports where id = v_rep;
  if v_name is distinct from 'ZZ Crew Here' then raise exception 'FAIL: the name was lost with the vendor'; end if;

  set local role anon;
  begin
    perform dpr_contractors(v_a);
    raise exception 'FAIL: anon can call dpr_contractors';
  exception when insufficient_privilege then null;
  end;
  reset role;

  raise exception 'PASS: contractor rules hold (everything rolled back)';
end $$;
