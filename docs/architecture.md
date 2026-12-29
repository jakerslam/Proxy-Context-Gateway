# Architecture and contracts

The gateway is a standalone Python service. PsychMap owns psychological interpretations, LifeAtlas owns factual assertions, and Proxy Chat remains an ordinary optional consumer. Direct provider access remains possible. The bundled SQLite reference provider is for synthetic development and does not replace either canonical store.

## Protocol version 1

Provider identifiers and field names are stable strings. A user reference is the operator's local subject identifier. Configure each upstream credential for the same subject. Do not reuse one upstream credential across users. Assertions contain provider, field, entity, value, source and kind (statement or inference). Optional valid_from and valid_to describe effective time. The gateway records acquisition time and the authenticated application identity. Sensitivity is normal or restricted. Restricted field prefixes health, finance and psychology require restricted classification in the reference provider. Psychological interpretations remain inferences.

Reference proposals start pending and require owner review. Accepted, rejected, conflicting, superseded and revoked are supported review states. Exact duplicate fingerprints do not create new assertions. The reference implementation does not promote inference confidence or reconcile domain conflicts automatically. Provider adapters delegate canonical validation and review to their respective systems.

## Boundaries

The gateway enforces operation, provider, field, purpose, sensitivity, expiration and user scope. Grants are opaque random bearer credentials stored as SHA-256 hashes. Each request checks revocation. Owner controls are unavailable to application credentials. Local service binds loopback and rejects foreign browser origins. The local owner is trusted to configure upstream credentials and classify fields. Remote provider credentials must be separately scoped. No LLM is required.

The gateway routes to explicitly configured endpoints only. Provider connections are trusted operator configuration. A remote provider can return hostile content, so clients must treat all values as untrusted. Audit records contain operation metadata rather than assertion values. Deletion removes reference records, but SQLite free pages, backups and remote providers require separate erasure procedures.

## Decisions

- SQLite transactions support local reference storage and deterministic grants.
- Existing provider APIs remain canonical. Adapters translate narrow fields without copying their stores.
- MCP uses JSON responses for HTTP POST and newline JSON for stdio. REST uses the same dispatcher.
- Local bearer credentials enable development. Production OAuth authorization, consent and external identity integration are future work.

## Security limits

This release is for trusted local synthetic development. It does not provide TLS termination, OAuth discovery, encryption at rest, rate limiting, secure secret vault integration, external disclosure enforcement, hardened multi-tenant hosting or secure deletion from backups. Do not expose the loopback server through a public tunnel or use real sensitive profiles. Remote providers are configured per service instance and must be restricted to the same user. Independent security review is required before production use.
