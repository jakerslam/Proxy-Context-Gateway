# Reference catalog

| Reference | Application |
| --- | --- |
| [MCP specification](https://modelcontextprotocol.io/specification) | Tool discovery, JSON RPC and transports |
| [MCP authorization](https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization) | Future protected resource and OAuth integration |
| [OAuth security BCP](https://datatracker.ietf.org/doc/html/rfc9700) | Audience restriction and credential protection |
| [OpenID Connect](https://openid.net/specs/openid-connect-core-1_0.html) | Identity federation |
| [W3C PROV](https://www.w3.org/TR/prov-overview/) | Entity, activity and agent provenance concepts |
| [JSON Schema](https://json-schema.org/draft/2020-12) | Interoperable tool input descriptions |
| [SQLite isolation](https://sqlite.org/isolation.html) | Transactional reference storage |
| [Open Policy Agent](https://www.openpolicyagent.org/docs/) | Policy engine candidate for complex policies |
| [Solid](https://solidproject.org/) | Personal data stores and decentralized access |
| [W3C Web Access Control](https://solidproject.org/TR/wac) | Resource permissions |
| [OpenFGA](https://openfga.dev/docs) | Relationship based authorization candidate |
| [Mem0](https://docs.mem0.ai/) | Agent memory comparison |
| [local-first software](https://www.inkandswitch.com/local-first/) | Local deployment and portability |
| [JSON-LD](https://www.w3.org/TR/json-ld11/) | Future semantic interchange |

The initial implementation uses explicit deterministic policy checks because the policy surface is small. Reassess an established policy engine and external authorization server before remote deployment.
