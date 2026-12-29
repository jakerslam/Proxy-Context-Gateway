# Compatibility

| Client | Transport | Status |
| --- | --- | --- |
| Built-in HTTP client | REST and MCP JSON | Verified by synthetic demo |
| Codex | Local stdio | Configuration example, live client not verified |
| Claude Code | Local stdio | Configuration example, live client not verified |
| Cursor | Local stdio | Configuration example, live client not verified |
| Gemini CLI | Local stdio | Configuration example, live client not verified |
| ChatGPT | Remote MCP | OAuth and public HTTPS deployment required, unverified |
| Claude | Remote MCP | OAuth and public HTTPS deployment required, unverified |

Client support varies by version and host. The service does not grant access to chat histories or run in the background. Install the portable skill where the host supports skills and otherwise add its instructions to the host's project instructions. Never commit credentials to client configuration.
