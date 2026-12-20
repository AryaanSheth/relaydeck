# Data boundaries

Use Relaydeck only in repositories you trust. The launcher starts an agent with your user privileges. Repository instructions, external skills and MCP servers can influence its actions. A separate profile is a storage convention, not a sandbox.

- Keep the profile and vault outside version control. Avoid cloud-synced paths for sensitive data. Review provider permissions, environment variables and repository instructions.
- The graph reads local task and session journals, including the text needed to show pending questions. The inbox attempts to hide sensitive requests, but pattern matching can miss them. Never type credentials into the panel.
- Sending a structured answer requires a local control connection, matching session and pending request, review and a deliberate send. If delivery is unconfirmed, check the original session before retrying.
- Memory search can expose internal notes on screen. Only explicit publication with `--apply` submits a note summary through the memory bridge. The hosted endpoint additionally requires `--hosted` and is restricted to public summaries. Direct agent access to files and networks is separate.
- Use `npm run check` after staging changes. The scan covers the Git index and common patterns. Review the actual diff and any history you intend to share.

Report security issues privately to the maintainer. Remove credentials, personal paths, project names, raw journals and customer details from reproductions.
