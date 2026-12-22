-- Daily Progress Report access and integrity rules. Rolled back on purpose: the last statement always raises.
-- Run after 20261222000000_dpr.sql has been applied. A passing run ends with an error that starts PASS.
do $$
declare
  v_admin uuid;
  v_cxo uuid;
  v_sup uuid;
  v_client uuid;
  v_a uuid;      -- project linked to the supervisor
  v_b uuid;      -- project not linked
  v_item_a uuid;
  v_item_b uuid;
  v_unused uuid;
  v_rep_b uuid;
  v_rep_old uuid;
  v_rep uuid;
  v_sub uuid;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_seen timestamptz;
  v_before text;
  v_n int;
  v_ok boolean;
  t text;
begin
  select id into v_admin from profiles where role = 'admin' limit 1;
  select id into v_cxo from profiles where role = 'cxo' limit 1;
  select id into v_sup from profiles where role = 'supervisor' limit 1;
  if v_admin is null or v_cxo is null or v_sup is null then
    raise exception 'FAIL: the test needs one admin, one cxo and one supervisor';
  end if;

  insert into clients (name) values ('ZZ DPR Client') returning id into v_client;
  insert into projects (name, client_id) values ('ZZ DPR Linked', v_client) returning id into v_a;
  insert into projects (name, client_id) values ('ZZ DPR Other', v_client) returning id into v_b;
  insert into supervisor_projects (profile_id, project_id) values (v_sup, v_a);
  -- An expense on the other project lets the supervisor see that project elsewhere. It must not open its reports.
  select id into v_sub from expense_sub_heads limit 1;
  insert into expenses (description, amount, date, sub_head_id, project_id, cost_center, status, created_by)
  values ('ZZ DPR expense', 1, v_today, v_sub, v_b, 'Project', 'pending', v_sup);

  select concat_ws('/', (select count(*) from journal_entries), (select count(*) from expenses),
                        (select count(*) from staff_attendance), (select count(*) from wage_accruals)) into v_before;

  -- ── As an admin: set up work items, a report on the other project and an old report on the linked one ──
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  set local role authenticated;

  insert into dpr_work_items (project_id, name, unit, total_scope) values (v_a, 'Turfing', 'sqm', 100) returning id into v_item_a;
  insert into dpr_work_items (project_id, name, unit, total_scope) values (v_b, 'Paving', 'sqm', 50) returning id into v_item_b;
  insert into dpr_work_items (project_id, name, unit) values (v_a, 'Unused', 'nos') returning id into v_unused;

  v_rep_b := save_dpr(jsonb_build_object('project_id', v_b, 'report_date', v_today, 'prepared_by', 'Admin',
    'manpower', jsonb_build_array(jsonb_build_object('trade', 'Mason', 'source', 'own', 'head_count', 2)),
    'work', jsonb_build_array(jsonb_build_object('work_item_id', v_item_b, 'quantity', 5)),
    'materials', jsonb_build_array(jsonb_build_object('name', 'Cement', 'quantity', 3, 'unit', 'bags')),
    'machinery', jsonb_build_array(jsonb_build_object('name', 'Mixer', 'units', 1, 'hours', 4))));
  insert into dpr_photos (report_id, project_id, path) values (v_rep_b, v_b, v_b || '/' || v_rep_b || '/p.jpg');
  insert into storage.objects (bucket_id, name, owner_id) values ('dpr-photos', v_b || '/' || v_rep_b || '/p.jpg', v_admin::text);
  v_rep_old := save_dpr(jsonb_build_object('project_id', v_a, 'report_date', v_today - 10, 'prepared_by', 'Admin',
    'manpower', jsonb_build_array(jsonb_build_object('trade', 'Helper', 'source', 'agency', 'head_count', 3))));

  reset role;

  -- ── As the supervisor ──
  perform set_config('request.jwt.claims', json_build_object('sub', v_sup, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_sup::text, true);
  set local role authenticated;

  -- Nothing of the other project can be read.
  select count(*) into v_n from dpr_work_items where project_id = v_b;
  if v_n <> 0 then raise exception 'FAIL: supervisor reads another project''s work items'; end if;
  select count(*) into v_n from dpr_reports where project_id = v_b;
  if v_n <> 0 then raise exception 'FAIL: supervisor reads another project''s reports'; end if;
  foreach t in array array['dpr_manpower', 'dpr_work_entries', 'dpr_materials', 'dpr_machinery', 'dpr_photos'] loop
    execute format('select count(*) from %I where report_id = $1', t) into v_n using v_rep_b;
    if v_n <> 0 then raise exception 'FAIL: supervisor reads another project''s %', t; end if;
  end loop;
  select count(*) into v_n from storage.objects where bucket_id = 'dpr-photos' and name like v_b || '/%';
  if v_n <> 0 then raise exception 'FAIL: supervisor reads another project''s photo files'; end if;

  -- Nothing of the other project can be written.
  v_ok := false;
  begin perform save_dpr(jsonb_build_object('project_id', v_b, 'report_date', v_today - 1, 'prepared_by', 'S'));
  exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FAIL: supervisor saves a report on another project'; end if;
  v_ok := false;
  begin insert into dpr_reports (project_id, report_date, prepared_by) values (v_b, v_today - 1, 'S');
  exception when insufficient_privilege then v_ok := true; end;
  if not v_ok then raise exception 'FAIL: supervisor inserts a report on another project'; end if;
  update dpr_reports set remarks = 'x' where id = v_rep_b;
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'FAIL: supervisor changes another project''s report'; end if;
  delete from dpr_manpower where report_id = v_rep_b;
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'FAIL: supervisor deletes another project''s manpower'; end if;
  v_ok := false;
  begin insert into dpr_manpower (report_id, trade, source, head_count) values (v_rep_b, 'Helper', 'own', 1);
  exception when insufficient_privilege then v_ok := true; end;
  if not v_ok then raise exception 'FAIL: supervisor adds manpower to another project'; end if;
  v_ok := false;
  begin insert into dpr_photos (report_id, project_id, path) values (v_rep_b, v_b, v_b || '/' || v_rep_b || '/q.jpg');
  exception when insufficient_privilege then v_ok := true; end;
  if not v_ok then raise exception 'FAIL: supervisor adds a photo row to another project'; end if;
  v_ok := false;
  begin insert into storage.objects (bucket_id, name, owner_id) values ('dpr-photos', v_b || '/' || v_rep_b || '/q.jpg', v_sup::text);
  exception when insufficient_privilege then v_ok := true; end;
  if not v_ok then raise exception 'FAIL: supervisor uploads a photo to another project'; end if;

  -- Own project: today and the two days before, and no other day.
  v_rep := save_dpr(jsonb_build_object('project_id', v_a, 'report_date', v_today, 'prepared_by', 'S',
    'manpower', jsonb_build_array(jsonb_build_object('trade', 'Mali / Gardener', 'source', 'own', 'head_count', 4),
                                  jsonb_build_object('trade', 'Helper', 'source', 'own', 'head_count', 0)),
    'work', jsonb_build_array(jsonb_build_object('work_item_id', v_item_a, 'quantity', 30))));
  perform save_dpr(jsonb_build_object('project_id', v_a, 'report_date', v_today - 1, 'prepared_by', 'S'));
  perform save_dpr(jsonb_build_object('project_id', v_a, 'report_date', v_today - 2, 'prepared_by', 'S'));
  select count(*) into v_n from dpr_manpower where report_id = v_rep;
  if v_n <> 1 then raise exception 'FAIL: a zero count should be left out, got % rows', v_n; end if;
  foreach t in array array[(v_today - 3)::text, (v_today + 1)::text] loop
    v_ok := false;
    begin perform save_dpr(jsonb_build_object('project_id', v_a, 'report_date', t, 'prepared_by', 'S'));
    exception when others then v_ok := true; end;
    if not v_ok then raise exception 'FAIL: supervisor saves a report dated %', t; end if;
  end loop;
  v_ok := false;
  begin insert into dpr_reports (project_id, report_date, prepared_by) values (v_a, v_today - 3, 'S');
  exception when insufficient_privilege then v_ok := true; end;
  if not v_ok then raise exception 'FAIL: supervisor inserts an old report directly'; end if;

  -- Editing: once per day, and a stale copy is refused.
  v_ok := false;
  begin perform save_dpr(jsonb_build_object('project_id', v_a, 'report_date', v_today, 'prepared_by', 'S'));
  exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FAIL: a second report for the same day was accepted'; end if;
  select updated_at into v_seen from dpr_reports where id = v_rep;
  perform save_dpr(jsonb_build_object('id', v_rep, 'updated_at', v_seen, 'project_id', v_a, 'report_date', v_today, 'prepared_by', 'S2',
    'work', jsonb_build_array(jsonb_build_object('work_item_id', v_item_a, 'quantity', 40))));
  select count(*) into v_n from dpr_work_entries where report_id = v_rep and quantity = 40;
  if v_n <> 1 then raise exception 'FAIL: editing did not replace the work entry'; end if;
  v_ok := false;
  begin perform save_dpr(jsonb_build_object('id', v_rep, 'updated_at', v_seen, 'project_id', v_a, 'report_date', v_today, 'prepared_by', 'S3'));
  exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FAIL: a stale edit was accepted'; end if;

  -- A failed save leaves nothing half written (another project's work item is refused).
  v_ok := false;
  begin perform save_dpr(jsonb_build_object('id', v_rep, 'project_id', v_a, 'report_date', v_today, 'prepared_by', 'BAD',
    'work', jsonb_build_array(jsonb_build_object('work_item_id', v_item_b, 'quantity', 1))));
  exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FAIL: another project''s work item was accepted'; end if;
  select count(*) into v_n from dpr_reports where id = v_rep and prepared_by = 'S2';
  if v_n <> 1 then raise exception 'FAIL: a failed save changed the report'; end if;

  -- An old report on the own project: readable, not changeable.
  select count(*) into v_n from dpr_manpower where report_id = v_rep_old;
  if v_n <> 1 then raise exception 'FAIL: supervisor cannot read an old report of their project'; end if;
  update dpr_reports set remarks = 'x' where id = v_rep_old;
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'FAIL: supervisor changes an old report'; end if;
  delete from dpr_manpower where report_id = v_rep_old;
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'FAIL: supervisor deletes lines of an old report'; end if;

  -- No deleting reports, no moving them, no work items.
  delete from dpr_reports where id = v_rep;
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'FAIL: supervisor deletes a report'; end if;
  v_ok := false;
  begin update dpr_reports set report_date = v_today - 20 where id = v_rep;
  exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FAIL: supervisor moves a report to another date'; end if;
  v_ok := false;
  begin insert into dpr_work_items (project_id, name, unit) values (v_a, 'S item', 'nos');
  exception when insufficient_privilege then v_ok := true; end;
  if not v_ok then raise exception 'FAIL: supervisor adds a work item'; end if;
  update dpr_work_items set total_scope = 1 where id = v_item_a;
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'FAIL: supervisor changes a work item'; end if;
  delete from dpr_work_items where id = v_unused;
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'FAIL: supervisor deletes a work item'; end if;

  -- Own photos: upload, read, remove.
  insert into storage.objects (bucket_id, name, owner_id) values ('dpr-photos', v_a || '/' || v_rep || '/s.jpg', v_sup::text);
  insert into dpr_photos (report_id, project_id, path) values (v_rep, v_a, v_a || '/' || v_rep || '/s.jpg');
  select count(*) into v_n from storage.objects where bucket_id = 'dpr-photos' and name like v_a || '/%';
  if v_n <> 1 then raise exception 'FAIL: supervisor cannot read their own photo file'; end if;
  v_ok := false;
  begin insert into storage.objects (bucket_id, name, owner_id) values ('dpr-photos', v_a || '/' || v_rep_old || '/s.jpg', v_sup::text);
  exception when insufficient_privilege then v_ok := true; end;
  if not v_ok then raise exception 'FAIL: supervisor uploads a photo to an old report'; end if;
  delete from dpr_photos where report_id = v_rep;
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'FAIL: supervisor cannot remove their own photo'; end if;

  reset role;

  -- ── As a CXO: edits anything, deletes no report ──
  perform set_config('request.jwt.claims', json_build_object('sub', v_cxo, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_cxo::text, true);
  set local role authenticated;

  update dpr_reports set remarks = 'cxo' where id = v_rep_old;
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'FAIL: a CXO cannot change an old report'; end if;
  delete from dpr_reports where id = v_rep_old;
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'FAIL: a CXO can delete a report'; end if;

  v_ok := false;
  begin delete from dpr_work_items where id = v_item_a;
  exception when foreign_key_violation then v_ok := true; end;
  if not v_ok then raise exception 'FAIL: a work item with recorded work was deleted'; end if;
  v_ok := false;
  begin update dpr_work_items set unit = 'nos' where id = v_item_a;
  exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FAIL: the unit of a used work item was changed'; end if;
  update dpr_work_items set archived_at = now() where id = v_item_a;
  delete from dpr_work_items where id = v_unused;
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'FAIL: an unused work item could not be deleted'; end if;

  reset role;

  -- ── As an admin: delete ──
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  set local role authenticated;
  delete from dpr_reports where id = v_rep_b;
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'FAIL: an admin cannot delete a report'; end if;
  select count(*) into v_n from dpr_manpower where report_id = v_rep_b;
  if v_n <> 0 then raise exception 'FAIL: deleting a report left its lines'; end if;
  reset role;

  -- ── As the public (not signed in) ──
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  foreach t in array array['dpr_work_items', 'dpr_reports', 'dpr_manpower', 'dpr_work_entries', 'dpr_materials', 'dpr_machinery', 'dpr_photos'] loop
    v_ok := false;
    begin execute format('select count(*) from %I', t) into v_n;
    exception when insufficient_privilege then v_ok := true; end;
    if not v_ok then raise exception 'FAIL: the public can query %', t; end if;
  end loop;
  v_ok := false;
  begin perform save_dpr('{}'::jsonb);
  exception when insufficient_privilege then v_ok := true; end;
  if not v_ok then raise exception 'FAIL: the public can call save_dpr'; end if;
  select count(*) into v_n from storage.objects where bucket_id = 'dpr-photos';
  if v_n <> 0 then raise exception 'FAIL: the public reads photo files'; end if;
  reset role;

  -- ── The books are untouched ──
  if v_before <> concat_ws('/', (select count(*) from journal_entries), (select count(*) from expenses),
                                (select count(*) from staff_attendance), (select count(*) from wage_accruals)) then
    raise exception 'FAIL: saving reports changed the ledger, expenses, attendance or wages';
  end if;

  raise exception 'PASS: daily progress report access and integrity checks';
end $$;
