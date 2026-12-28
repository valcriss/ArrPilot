# Private library activity (LIB-004/LIB-009)

This read-only activity view is scoped to one explicitly selected active source. Additions use only the native catalogue's explicit registration timestamp (`added`). Release dates and filesystem timestamps are not substitutes. The query checks the fresh bounded catalogue, separates unknown/future/older dates, sorts before 20-row pagination, and counts source copies, never distinct cross-source works.

Imports use the existing verified history path with native event filters before pagination. Download import and folder import are distinct; a history event is not evidence that a file remains on disk or that any particular transfer or command succeeded. Native total-records counts events for the requested filter, and the page summary describes only that page.

Both MCP tools require `library:read` and the selected source's current OAuth consent; the Web views use the authenticated active-source route. No new native mutation, local media replication, or historical backfill.
