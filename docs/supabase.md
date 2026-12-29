# Supabase deployment path

The supabase directory contains a Postgres migration and a stateless Edge Function for a hosted reference provider and MCP endpoint. This is a separate deployment target. It does not automatically connect to local LifeAtlas or PsychMap. No existing hosted project has been changed.

The migration enables RLS on every table, removes client role grants and permits access only through the server side service role. The function verifies permanent Supabase user sessions through the Auth API. A signed in user can manage their own provider registrations, grants, reviews and records. Agents receive opaque scoped credentials whose hashes are stored in the database. The function checks expiration, revocation, user ownership, operation, purpose, provider, field and sensitivity.

## Deploy to a dedicated project

Use the Supabase CLI with a project you own. Review the migration before applying it.

```sh
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
supabase functions deploy knowledge-mcp
```

The function uses the platform supplied SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY. Keep service credentials on the server. The function disables the platform JWT check because it accepts opaque agent credentials as well as user sessions. Authentication is performed explicitly inside the function.

The endpoint is https://YOUR_PROJECT_REF.supabase.co/functions/v1/knowledge-mcp. POST JSON RPC with an Authorization Bearer header and Accept application/json, text/event-stream. The function supports stateless JSON responses.

## Owner controls

POST to the function URL with /admin appended using a valid permanent Supabase Auth user access token. Use these request bodies in order

```json
{"action":"register","provider":"lifeatlas","domains":["technology"]}
```

```json
{"action":"grant","app":"local-codex","ttl":3600,"policy":{"operations":["discover","read","propose"],"providers":["lifeatlas"],"fields":["technology.device.model"],"purposes":["coding"],"sensitivities":["normal"]}}
```

Copy the returned token once. Use it as the bearer credential on MCP requests. Owner actions also include pending, review with id and state, grants, revoke with id, activity and erase with id. User sessions have owner authority. Never distribute them to agents.

## Limits and next steps

This deployment hosts reference records. It needs a trusted provider ingress and per-user upstream credential management before it can federate live LifeAtlas and PsychMap instances. Hosted functions cannot reach loopback services on a laptop. Production client support needs an OAuth authorization server, protected resource metadata, consent, audience validation, rate limiting and an independent security review. Manual bearer credentials work with compatible local clients. No public tunnel is required for local testing.

Validation includes Deno type checking and applying the SQL to an isolated PostgreSQL 17 instance with stand-in Supabase roles. A hosted Supabase deployment and Auth integration have not been verified.

References are the [Supabase RLS guide](https://supabase.com/docs/guides/database/postgres/row-level-security) and [Edge Function authentication guide](https://supabase.com/docs/guides/functions/auth).

## Temporary Runium deployment

The gateway reference deployment is hosted at
`https://umwjauzyrqtxczjiuack.supabase.co/functions/v1/knowledge-mcp`.
The `gw_*` tables have RLS enabled and client grants revoked. The existing
`runium_profiles` table was left unchanged. The function shares Runium's
project resources and Auth user pool. It is intended for synthetic testing.

The endpoint was verified to reject requests without credentials. An
authenticated end-to-end test requires a permanent Supabase Auth session.
Use the owner's session access token with the /admin operations above to
register a synthetic provider and issue a scoped agent credential. Keep the
session token private. Configure a compatible MCP client with the endpoint
and the scoped credential. For Codex use

```sh
codex mcp add knowledge-cloud \
  --url https://umwjauzyrqtxczjiuack.supabase.co/functions/v1/knowledge-mcp \
  --bearer-token-env-var KNOWLEDGE_CLOUD_TOKEN
```

Set KNOWLEDGE_CLOUD_TOKEN in the environment of the new Codex session.
The current endpoint uses manually issued bearer tokens. OAuth discovery
and remote federation to LifeAtlas and PsychMap remain unimplemented.
