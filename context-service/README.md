# Proxy Context

Owner-scoped MCP service for relevant personal context. The public Worker
relays bounded requests to the Supabase Edge Function using a shared secret.
The Edge Function verifies Supabase Auth sessions, issues scoped OAuth grants,
and forwards authorized operations to the existing knowledge gateway.

## Connect

- ChatGPT: open [Proxy Context](https://chatgpt.com/plugins/plugins_6b34336ec9448191b10dd57aac763db3), install it and connect the MCP server.
- Codex: the global `proxy-context` server and an implicit-invocation skill
  have been configured locally. Complete the pending browser sign-in, or run
  `codex mcp login proxy-context --oauth-client-registration dcr --scopes context.read,context.propose,offline_access`.
  Restart or start a new Codex session to discover the skill.
- Sign in using an existing confirmed Runium email/password account. This
  preview supports password sign-in. The password goes directly to Supabase
  Auth. OAuth-only accounts need a password configured through Runium first.
- Select fields, a purpose, and optionally permission to propose updates.
  Review pending proposals, revoke grants, or remove records at
  [Owner review](https://proxy-context-service.proxy-knowledge-jay.workers.dev/owner).

The plugin skill requests relevant context for personal questions and submits
explicit durable statements as pending proposals when permitted. Host tool
selection depends on plugin/skill availability and the host model. No real
personal records were imported automatically. The owner must approve proposals
before they become searchable. The service currently supports the fields and
purposes enumerated in `service.mjs`.

## Security and operation

OAuth uses authorization code + PKCE, exact ChatGPT or IPv4 loopback
redirects, short-lived access tokens, rotating refresh tokens and 30-day
owner grants. Access is checked against the underlying grant on each tool
call. Session payloads are encrypted and stored under hashed random tokens.
Owner review is authenticated and CSRF protected. Rate limits are enforced
in Postgres. The new tables and Edge Function are separate from the synthetic
pilot. This is a preview deployment and has not received an independent
security audit. The owner interface currently lists up to 100 records and
100 grants per state/query.

Apply the `context_service_sessions` migration before deployment. Bundle
`index.ts`, `edge.mjs`, `service.mjs`, `backend.mjs`, `config.mjs` and
`pilot/serverless/store.mjs` as `store.mjs`, rewriting the store import in
`edge.mjs` to `./store.mjs`. The Edge Function validates the relay secret
itself and requires platform JWT verification disabled for that function.
Supabase provides its URL, anon key and service role key to Edge Functions.
Set the Worker `PUBLIC_ORIGIN` plain-text binding and `RELAY_KEY` secret
binding. Set `relayHash` in `config.mjs` to the SHA-256 hex digest of that
64-character random hex secret. Never commit the secret. The service role
key and relay secret must remain server-side.

## Verification

Run `node --test context-service/service.test.mjs pilot/oauth.test.mjs pilot/serverless/serverless.test.mjs`.
A live test used two temporary synthetic password accounts to verify OAuth,
proposals, owner review, isolated search/fetch, refresh and revocation.
The temporary accounts were deleted afterward. ChatGPT's automatic selection
in a real signed-in conversation remains to be verified after installation.
