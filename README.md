# Proxy Context Gateway

A local, provider independent knowledge access foundation with scoped REST and MCP interfaces, a synthetic reference provider, owner review and independent LifeAtlas and PsychMap adapters.

## Run

Requires Python 3.11 or newer. No runtime packages are required.

```sh
python3 -m gateway.server init
python3 -m gateway.server serve
```

Open http://127.0.0.1:8766 and enter the credential in `gateway.sqlite.secret`. Register a reference provider with ID `lifeatlas` and domain `technology`. Create a scoped application grant in the control center and copy its returned credential. Credentials are shown once. Use a different database path with `--db PATH` on both commands.

## Demonstration and tests

```sh
python3 -m gateway.demo
python3 -m unittest discover -s tests -v
```

The demo creates temporary synthetic data, proposes a fact with one credential, accepts it as owner and retrieves it with a second credential over REST and MCP.

## Interfaces

All calls use POST with `Authorization: Bearer TOKEN` and a JSON object. REST operations are at `/v1/OPERATION`. MCP JSON RPC is at `/mcp`.

```sh
curl http://127.0.0.1:8766/v1/discover_providers \
  -H "Authorization: Bearer $GATEWAY_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"purpose":"coding"}'
```

Operations are discover_providers, get_schema, get_knowledge, propose_knowledge, propose_batch and get_permissions. Include a purpose. Retrieval supports provider, field, entity, query, limit and budget. A proposal uses an item object as described in [the architecture](docs/architecture.md). Batch submission is sequential and may partially succeed. Owner operations under `/v1/admin/` manage grants, registration, review, erasure and activity.

## Connect existing providers

Run LifeAtlas and PsychMap independently. Create scoped credentials in each provider for the intended subject, purpose and domains. Copy `providers.example.toml` to a private configuration file, set the named token environment variables, register the matching provider IDs in the owner interface and start with `--config PATH`. LifeAtlas field names follow its ontology. PsychMap fields use `psychology.DOMAIN` and are restricted. PsychMap proposals require an attributed `evidence` excerpt. Provider permissions and review remain authoritative. Live compatibility depends on the installed provider versions and credentials.

## Local MCP

```sh
GATEWAY_TOKEN=your_scoped_token python3 -m gateway.server stdio
```

Configure the client to launch Python with arguments `-m gateway.server stdio` from this directory and supply GATEWAY_TOKEN through its secret environment configuration. Add `--config PATH` for upstream adapters. See [compatibility](docs/compatibility.md) and the portable instructions in `skills/knowledge/SKILL.md`.

## Design and limits

Read [architecture](docs/architecture.md) before deployment. This is a local development foundation for synthetic profiles. Production OAuth, encrypted storage, disclosure controls, rate limiting, full provider erasure and live client certification remain open. Do not expose publicly or use real sensitive information.

[Reference catalog](docs/references.md) and [roadmap](docs/roadmap.md) document research and remaining work.

See [on-demand agent context](docs/agent-context.md) for search, fetch, proposal
workflows and the current hosted pilot limits.

## Live local services and hosting

Run `python3 -m gateway.local` to start isolated synthetic LifeAtlas, PsychMap and gateway services. Run `python3 -m gateway.probe` in another terminal to exercise the live MCP endpoint.

See [local integration](docs/local-live.md) for Codex setup and [Supabase deployment](docs/supabase.md) for the hosted reference function and migration.
