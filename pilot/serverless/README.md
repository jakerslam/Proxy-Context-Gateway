# Serverless alternative for PR 1

Offline prototype only. No dedicated VM or changes to shared Auth settings. Use the same grants, fixture and owner review as [the original pilot](../README.md). The original VM path remains available separately.

A public Worker serves the root discovery paths and HTML at one HTTPS origin. It sends a bounded JSON request to a relay-key-protected Supabase Edge Function. Only the Edge Function accesses PostgREST and the existing knowledge-mcp endpoint. This avoids enabling project-wide OAuth or returning HTML from a default Supabase function domain. The existing gateway treats permanent Auth sessions as owners, so never forward project OAuth sessions as scoped agents.

Run from the repository root with Node 24:

    node --test pilot/oauth.test.mjs pilot/serverless/serverless.test.mjs

The second test simulates fetch and PostgREST, including atomic deletes. It cannot certify hosted redirects, cookies, real SQL isolation or client interoperability.

## Future staging after review

1. Verify pg_cron availability and review sessions.sql in an isolated test database. Check that anon and authenticated cannot access rows, service_role can insert and DELETE RETURNING exactly once under concurrency, and expired rows are cleaned. The application separately checks authenticated expiry. Rotating SESSION_KEY invalidates existing sessions.
2. Stage index.ts, edge.mjs and store.mjs together with ../oauth.mjs preserving relative paths in the Edge bundle. Function name gateway-pilot. Review Deno Node compatibility and bundle paths. Platform JWT verification must be disabled only for this function because it validates the relay key itself. Supply PUBLIC_ORIGIN (exact HTTPS origin without trailing slash), RELAY_KEY and SESSION_KEY (independent 32-byte random lowercase hex secrets). Keep Supabase service credentials exclusively inside Supabase.
3. Stage worker.mjs as a module Worker with PUBLIC_ORIGIN and secret RELAY_KEY only. Disable tracing of bodies, headers and query strings. Require ingress rate limits, including on authorization and registration. Both upstream URLs are pinned to the existing test project. Verify response Location, Set-Cookie, WWW-Authenticate and consent content type survive the actual relay. Ensure no caching. Test rejection without relay secret.
4. Follow the live checks in the pilot README with the Worker origin plus /mcp. Verify the exact client registration method, scopes and callback before updating the plugin. Review the manual grant flow before any use beyond synthetic testing.
5. To retire, revert plugin routing, disable the Worker and Edge Function, revoke the two test grants, unschedule gw-pilot-expiry and remove only the pilot session table after confirming no active use.

## Codex loopback OAuth

The deployed pilot also accepts dynamically registered public clients with
literal `http://127.0.0.1:<port>/callback` URLs (optionally followed by a
callback ID). Registration binds each client to its exact callback for 30
days. Apply `002_codex_clients.sql` to existing installations before deploying
the updated function. The ChatGPT callback remains supported. Authorization
still requires PKCE, the dedicated synthetic test grant, and the original
scopes. Re-register when a client registration expires.

## Refresh and revocation

The pilot issues rotating refresh tokens with authorization-code exchanges.
Refresh tokens are bound to the OAuth client and MCP resource. Reusing a
consumed token revokes its token family, including access tokens. Each MCP
call also rechecks the underlying gateway grant, so owner revocation takes
effect immediately. Access tokens last at most 15 minutes. Token families
last at most 30 days and cannot outlive a valid underlying grant in practice.

Apply the refresh migration before deploying the updated Edge Function.
Existing clients need to authorize again to receive a refresh token. The
pilot remains restricted to the synthetic fixture. A new grant requires owner
authorization after expiry or revocation.
