# Architecture

## Private demo

The static entry and the account login page both mount the same demo component. It applies commands to an in-memory reducer with a tab-local sequence instead of starting a socket or writing to the server. Exiting unmounts the board. No demo data migrates into an account.

The static host serves the demo even when the Node service is asleep. Account actions still depend on that service. The backend imports MongoDB and Redis libraries only when configured; this reduces work on SQLite startup but cannot prevent hosting-level sleep.

## Boundaries

React renders authentication, dashboard, sharing and the board shell. Zustand stores tool preferences. The [connection hook](./client/src/useBoard.ts) keeps the event index, retry queue and cursor positions in refs. The [drawing surface](./client/src/Canvas.tsx) uses separate canvases for committed objects, transient previews and collaborator cursors. Inverse camera transforms convert pointer positions to world coordinates. New drawings paint incrementally; camera changes, transforms and history edits rebuild visible objects. Previews use animation frames and sampled volatile messages. Image decoding is cached per mounted board.

## Authentication and access

POST /api/register and /api/login issue a one-day HttpOnly SameSite=Strict JWT cookie. Passwords use bcrypt (cost 12). POST /api/logout clears the browser cookie; it does not revoke a previously copied token. GET /api/boards returns the caller's memberships. POST /api/boards creates a board. PUT /api/boards/:id changes an existing account's role; DELETE removes the board. Only owners can perform the last two actions.

The server validates the socket cookie and board membership before connecting and joining. The room ID comes from the authenticated handshake, never an edit. Socket expiration, owner-triggered disconnects, periodic membership checks and write-time role checks restrict access. Viewers can share cursors but cannot preview or commit changes. HTTP bodies are limited to 8 KB; socket messages to 450,000 bytes. Zod checks tool names, coordinates, sizes and UUIDs. HTTP limits are per IP per process and socket limits are per connection. Production deployments should also apply gateway limits and configure trusted proxies for their topology.

## Ordering, persistence and recovery

1. A completed edit gets a client UUID. The sender queues it and sends one at a time. Volatile previews are not history.
2. The server checks membership, catches up its cache from the durable log and rejects duplicate insertion. The primary key is board UUID plus sequence number. Concurrent writers compete for the next slot; a loser reloads missing events and retries. MongoDB, not Redis, arbitrates this sequence.
3. After insertion, the server broadcasts the accepted event including author and sequence to the board, including the sender, and acknowledges it. No second local insertion occurs. An acknowledgement timeout retries the same UUID. A version probe catches missed broadcasts.
4. The [shared reducer](./shared/state.ts) accepts only the next sequence. Undo/redo moves IDs between author-specific stacks and toggles visibility. New edits clear only that author's redo stack. A transform references the drawing's ID; the last visible absolute transform in server order wins.
5. On connection or a sequence gap, sync returns events after the client's contiguous version. SQLite or MongoDB stores users, boards, operations and a latest reducer checkpoint per board every 500 edits. Cold servers restore the checkpoint and replay the tail. Redis routes room traffic across processes, not durable edits.

## Limits

- Checkpoints include the operation index for deduplication and undo. They reduce server replay, not history size. Large checkpoints may exceed MongoDB's document limit; failed checkpoints fall back to the log. New clients still receive full history. Large boards need paginated sync, bounded history and separate image storage.
- Offline queues are tab-local. Reauthentication, revoked access, tab closure or reload can interrupt pending edits. Concurrent permission changes and deletion are not transactional with in-flight writes.
- Cursor and preview messages can be dropped. The eraser is an ordered compositing stroke, not object deletion. Selection uses bounding boxes, not pixel-perfect hit testing.
- The local load harness is not a multi-host test. Run a separate cross-replica test before relying on horizontal scaling.
