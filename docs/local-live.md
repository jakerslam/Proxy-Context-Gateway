# Live local integration

Requirements are Python 3.11+, Node 24, Docker, and installed dependencies in the PsychMap repository. The default sibling paths are LifeAtlas and psych map. Override them with LIFEATLAS_DIR and PSYCHMAP_DIR if needed.

```sh
python3 -m gateway.local
```

This starts isolated synthetic LifeAtlas, a disposable PostgreSQL container for PsychMap, and the gateway. It creates private credentials under .local and binds all HTTP services to loopback. No existing provider databases are used. Leave the process running in its terminal.

In another terminal

```sh
python3 -m gateway.probe
```

The probe negotiates MCP, discovers both providers, retrieves a confirmed factual assertion and a provisional psychological observation, proposes to both and checks denial for an unauthorized purpose. Proposals remain subject to provider review. Repeated probes can produce duplicate responses.

The MCP HTTP endpoint is http://127.0.0.1:18766/mcp. It requires the scoped GATEWAY_TOKEN in .local/credentials.json. The token is local and must not be pasted into a chat or committed.

## Codex

With the stack running, a new Codex session can use the local stdio bridge. Run from the repository root

```sh
codex exec --skip-git-repo-check \
  -c 'mcp_servers.knowledge.command="python3"' \
  -c 'mcp_servers.knowledge.args=["-m","gateway.bridge"]' \
  -c 'mcp_servers.knowledge.cwd="."' \
  'Call knowledge.get_knowledge with purpose coding, provider lifeatlas and field technology.device.model. Return the value.'
```

For interactive sessions, copy .codex-config.example.toml into a trusted project configuration. The bridge reads credentials locally. Existing chat sessions do not automatically acquire new MCP tools.

Ctrl-C in the stack terminal stops the processes and removes the disposable PsychMap container. The synthetic LifeAtlas database and logs remain in .local. Remove .local only after stopping the stack if a clean reset is needed. A stale running.lock requires checking for surviving processes before removal.

## Verification

The local probe exercises actual LifeAtlas and PsychMap HTTP services through MCP. PsychMap observations are provisional and are exposed as interpretations with attribution. The local bridge uses the same dispatcher over stdio. Results from live Codex sessions can vary with tool arguments. The HTTP endpoint accepts bearer tokens and does not implement OAuth discovery.
