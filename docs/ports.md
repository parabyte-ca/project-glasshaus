# Ports

| Port | Service | Container | Notes |
| --- | --- | --- | --- |
| 8470 | web (nginx + React) | `web` | `GLASSHAUS_WEB_PORT`; the only port users need |
| 8471 | API (FastAPI) | `api` | `GLASSHAUS_API_PORT`; bound to 127.0.0.1 unless `GLASSHAUS_API_BIND_ADDRESS` says otherwise |
| 8472 | MCP server | `mcp` | `GLASSHAUS_MCP_PORT` |

Before changing a port, audit what is listening (`sudo ss -tlnp`) and record the change in the shared port registry (`dev-sop/ports.md`).
