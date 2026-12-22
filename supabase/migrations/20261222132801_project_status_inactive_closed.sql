-- Applied 2026-12-22. Adds two project statuses, so a project can be Active, Inactive, Completed or Closed.
-- Additive: no row is changed. A value added to an enum cannot be removed again.
alter type project_status add value if not exists 'inactive' after 'active';
alter type project_status add value if not exists 'closed' after 'completed';
