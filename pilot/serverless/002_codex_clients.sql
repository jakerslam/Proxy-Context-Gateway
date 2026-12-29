-- Allow OAuth client registrations for approved loopback callbacks.
begin;
alter table public.gw_pilot_sessions drop constraint gw_pilot_sessions_kind_check;
alter table public.gw_pilot_sessions add constraint gw_pilot_sessions_kind_check
  check (kind in ('form','code','access','client'));
commit;
