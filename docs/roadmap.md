# Roadmap and investigation

## Existing projects

LifeAtlas uses Python, SQLite, field ontology, scoped opaque credentials, REST and MCP. Its proposal workflow retains conflicts and requires owner review. PsychMap uses TypeScript, PostgreSQL, domain and purpose grants, encrypted source storage, MCP and optional OIDC token verification. Its observations and interpretations have separate lifecycle states. Proxy uses a standalone TypeScript service and SQLite for conversations and private drafts. It has no required dependency on the gateway.

The providers differ in field granularity, identity mapping, sensitivity and review semantics. Adapters map their public APIs while preserving provider ownership. No existing project was modified.

## Delivery

The local foundation includes scoped grants, revocation, review, audit, reference storage, HTTP and stdio MCP, REST, a control center and portable instructions. The synthetic demo exercises two credentials and conventional software access.

## Remaining work

- Validate live LifeAtlas and PsychMap integrations against running deployments and fix any version differences.
- Add an external OAuth authorization server, resource metadata, PKCE, audience validation, consent UI and remote transport tests.
- Add field specific disclosure grants, entity restrictions, rate limits, bulk extraction detection and encrypted storage.
- Extend provenance and conflict reconciliation, incremental sync, complete export and provider deletion workflows.
- Add robust pagination, token counting, semantic search and retrieval benchmarks.
- Validate two independently developed AI clients and a conventional consumer with synthetic profiles. Record versions and results.
- Exercise adversarial provider responses, indirect search, concurrent updates, retention and cross-user boundaries before production.
