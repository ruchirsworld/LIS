-- Applied 2026-12-22. Lets a daily report record manpower under "Others".
-- The earlier trade names stay allowed, so nothing already saved is refused. No row is changed.
alter table dpr_manpower drop constraint dpr_manpower_trade_check;
alter table dpr_manpower add constraint dpr_manpower_trade_check check (trade in (
  'Site Supervisor', 'Mali / Gardener', 'Skilled Labour', 'Unskilled Labour', 'Plumber', 'Electrician', 'Mason',
  'Driver / Operator', 'Helper', 'Others'));
