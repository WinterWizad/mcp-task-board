# Security

## Scope

MCP Task Board is a personal / LAN tool, not a hardened multi-user service.

## Known gaps

- **No authentication** - anyone who can reach the port can read, post, like or delete notes.
- **No authorization** - there are no users or roles.
- **No rate limiting** - the MCP and REST endpoints are open to floods.
- **Uploads are trusted by content type only** - the server does not re-encode or scan images.
- **HTML escaping is the front end's job** - note text is rendered by `public/app.js`; review it before feeding untrusted content.

## Running it safely

- Bind it to localhost or a private network, never directly to the public internet.
- If you need remote access, put it behind a reverse proxy with TLS and its own auth layer.
- Keep `data/` private - it contains every note and uploaded image.

## Reporting

Open an issue at <https://github.com/WinterWizad/mcp-task-board/issues> for anything that looks like a real vulnerability. There is no bounty program.
