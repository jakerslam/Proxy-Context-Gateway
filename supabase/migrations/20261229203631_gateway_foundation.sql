-- All access goes through the authenticated Edge Function.
create table public.gw_grants (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  app text not null,
  token_hash text not null unique,
  policy jsonb not null,
  expires_at timestamptz not null,
  revoked boolean not null default false
);
create table public.gw_providers (
  owner_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  domains jsonb not null,
  primary key (owner_id, provider)
);
create table public.gw_records (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  fingerprint text not null,
  body jsonb not null,
  state text not null default 'pending' check (state in ('pending','accepted','rejected','conflicting','superseded','revoked')),
  unique(owner_id, provider, fingerprint),
  foreign key(owner_id, provider) references public.gw_providers(owner_id, provider) on delete cascade
);
create table public.gw_audit (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now(),
  app text not null,
  action text not null,
  target text not null
);
alter table public.gw_grants enable row level security;
alter table public.gw_providers enable row level security;
alter table public.gw_records enable row level security;
alter table public.gw_audit enable row level security;
revoke all on public.gw_grants, public.gw_providers, public.gw_records, public.gw_audit from public, anon, authenticated;
grant select, insert, update, delete on public.gw_grants, public.gw_providers, public.gw_records, public.gw_audit to service_role;
create index gw_records_owner_state on public.gw_records(owner_id, state);
create index gw_audit_owner_at on public.gw_audit(owner_id, at desc);
