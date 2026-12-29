# ChatGPT synthetic OAuth pilot

Run Node 24.5+ from the repository root.

    node --test pilot/oauth.test.mjs
    PUBLIC_ORIGIN=https://gateway.example.org node pilot/oauth.mjs

Replace the example origin with a dedicated HTTPS origin without a trailing slash. Reverse proxy all paths to 127.0.0.1:8787 on a single private instance. Enforce the canonical host, TLS, rate and request limits at ingress. Disable body, header and query logging. Never cache responses. Restarting invalidates all local sessions. Do not use multiple workers, serverless replicas or real personal data.

The pilot pins the ChatGPT public client to the stable issuer-aware callback and supports registration with no client secret. Check the actual callback and client auth method in the ChatGPT management page before testing. Only the combined fixture.read and fixture.propose scope is supported. No refresh tokens. Codes last 60 seconds. Access expires after 15 minutes or sooner if the owner revokes the upstream grant. POST /revoke with a form token to terminate a pilot access token. Revoke the underlying grant separately to invalidate all sessions using it.

## Owner setup

Use two separate permanent test accounts. Follow docs/supabase.md for owner-only provider registration and grant creation. Register lifeatlas with technology. For each account create a fresh grant with a unique app label, e.g. chatgpt-pilot-a, ttl 1800 and exactly this policy (array order matters).

    {"operations":["discover","read","propose"],"providers":["lifeatlas"],"fields":["technology.device.model"],"purposes":["coding"],"sensitivities":["normal"]}

Enter the scoped pkgw_ grant only on the trusted pilot consent page. Never paste credentials into chat. This pilot delegates an existing grant. It does not authenticate a Runium session or automatically provision a grant. The issuer process holds the scoped grant in memory and must be trusted. Other clients and the original endpoint remain independent. The underlying grant can access other records in that field outside the pilot, so use empty synthetic accounts only.

## Live checks still required

1. Verify both well-known metadata routes and tools/list over HTTPS. Point the private plugin MCP URL at the pilot origin plus /mcp and refresh discovery. Select OAuth with public dynamic registration. Verify that the actual callback matches the pinned URI. Do not relax the allowlist.
2. In ChatGPT as A, request a synthetic proposal for coding using the exact Example 42 item from the tool schema. Consent and verify pending. Confirm a lookup returns no accepted result.
3. Separately as owner A inspect pending and accept only the matching ID. Repeat get_knowledge with purpose coding. Verify the returned ID. Reads filter the first 100 accepted records from the upstream window, so use a fresh account.
4. In a separate ChatGPT account as B authorize a distinct B grant. Confirm successful permissions and an empty lookup. Check the respective owner audit logs. Revoke both grants, verify access fails and erase the test record.

Local tests execute the repository Edge handler with simulated PostgREST and owner approval. They cannot establish live tenancy or ChatGPT interoperability. Review before deployment.
