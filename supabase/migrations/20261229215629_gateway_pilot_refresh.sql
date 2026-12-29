-- Expand the private, RLS-protected OAuth session store for rotating refresh tokens.
alter table public.gw_pilot_sessions drop constraint gw_pilot_sessions_kind_check;
alter table public.gw_pilot_sessions add constraint gw_pilot_sessions_kind_check
  check (kind in ('form','code','access','client','family','refresh'));
