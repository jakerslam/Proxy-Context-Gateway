begin;
create table public.gw_context_sessions (
  id text primary key check (id ~ '^[0-9a-f]{64}$'),
  kind text not null check (kind in ('form','consent','owner','code','access','client','family','refresh')),
  payload text not null check (length(payload) <= 65536),
  expires_at timestamptz not null
);
alter table public.gw_context_sessions enable row level security;
revoke all on public.gw_context_sessions from public, anon, authenticated, service_role;
grant select,insert,delete on public.gw_context_sessions to service_role;
create index gw_context_sessions_expiry on public.gw_context_sessions(expires_at);
create table public.gw_context_rate_limits (
  key text primary key check (key ~ '^[0-9a-f]{64}$'),
  hits integer not null,
  expires_at timestamptz not null
);
alter table public.gw_context_rate_limits enable row level security;
revoke all on public.gw_context_rate_limits from public, anon, authenticated, service_role;
grant select,insert,update,delete on public.gw_context_rate_limits to service_role;
create index gw_context_rate_expiry on public.gw_context_rate_limits(expires_at);
create function public.gw_context_rate_hit(p_key text) returns integer
language plpgsql security invoker set search_path = public as $$
declare n integer;
begin
  insert into public.gw_context_rate_limits(key,hits,expires_at)
    values (p_key,1,now()+interval '15 minutes')
    on conflict (key) do update set
      hits=case when gw_context_rate_limits.expires_at <= now() then 1 else least(gw_context_rate_limits.hits+1,1000000) end,
      expires_at=case when gw_context_rate_limits.expires_at <= now() then now()+interval '15 minutes' else gw_context_rate_limits.expires_at end
    returning hits into n;
  return n;
end $$;
revoke all on function public.gw_context_rate_hit(text) from public,anon,authenticated;
grant execute on function public.gw_context_rate_hit(text) to service_role;
select cron.schedule('gw-context-expiry','*/5 * * * *',
  'delete from public.gw_context_sessions where expires_at <= now(); delete from public.gw_context_rate_limits where expires_at <= now()');
commit;
