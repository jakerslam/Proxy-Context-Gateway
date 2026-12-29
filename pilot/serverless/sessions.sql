-- Manual staging only. Requires pg_cron. Keep out of automatic migrations.
begin;
create table public.gw_pilot_sessions (
  id text primary key check (id ~ '^[0-9a-f]{64}$'),
  kind text not null check (kind in ('form','code','access','client','family','refresh')),
  payload text not null check (length(payload) <= 65536),
  expires_at timestamptz not null
);
alter table public.gw_pilot_sessions enable row level security;
revoke all on public.gw_pilot_sessions from public, anon, authenticated, service_role;
grant select,insert,delete on public.gw_pilot_sessions to service_role;
create index gw_pilot_expiry on public.gw_pilot_sessions(expires_at);
select cron.schedule('gw-pilot-expiry','*/5 * * * *',
  'delete from public.gw_pilot_sessions where expires_at <= now()');
commit;
