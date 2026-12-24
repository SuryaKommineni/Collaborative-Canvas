# Collaborative Canvas

Collaborative Canvas is a shared whiteboard for teams working through ideas together.
Sketch a flow, see where teammates are pointing, and undo your own edits without removing theirs. Reopen the same board later instead of passing screenshots back and forth.

[Try Demo — No registration required](https://collaborative-canvas-1.onrender.com/demo/try.html#demo) · [Sign in for collaboration](https://collaborative-canvas-abbg.onrender.com/) · [Run locally](#installation--setup) · [API reference](#api-documentation) · [Engineering notes](./ARCHITECTURE.md)

## Screenshots & demo

Two collaborators mapping a checkout flow. The purple cursor shows where Maya is pointing.

![Whiteboard showing a three-step checkout journey with arrows, sticky notes and a live collaborator cursor](./docs/whiteboard.png)

<details>
<summary>View the saved-board dashboard</summary>

![Dashboard with search, sorting and three sample boards](./docs/dashboard.png)

</details>

**Private demo:** The static site loads independently of the account server. Drawings stay in memory in the current tab. Download a PNG before you exit or refresh. No account, database or WebSocket is used. To collaborate, sign in and create a separate board.

**Hosted accounts:** Use sample data. Unless Render has a persistent disk or an external database, restarting or redeploying the service can erase accounts and boards.

## Features

- **Private boards:** Create, search, sort and reopen boards. Owners can grant editing or viewing access, revoke it and delete boards.
- **Live collaboration:** See who is online, follow named cursors and watch strokes take shape before the other person releases the pointer.
- **Drawing and layout:** Combine freehand strokes, shapes, text, notes and images. Pan, zoom, move, resize or rotate objects and export the visible area as a PNG.
- **Personal history:** Undo or redo your own actions, even if another person has edited the board since.
- **Connection recovery:** The app queues edits during a brief outage and retrieves missed changes after reconnecting. Keep the tab open until it reports **Saved**.

## Tech stack

| Layer | Technology and responsibility |
| --- | --- |
| Interface | React and TypeScript organize the dashboard, sharing controls and editor. Zustand stores tool preferences, Tailwind CSS styles the UI and Vite builds it. |
| Drawing | Canvas 2D renders objects, previews and cursors independently. Pointer events support mouse, pen and touch. |
| Server | Node.js and Express serve the built client and REST API. Socket.IO carries board events over WebSockets. |
| Access control | bcrypt hashes passwords. A JWT in an HttpOnly cookie identifies the user. The server checks board roles and validates payloads with Zod. |
| Storage | SQLite provides a single-server default. Mongoose connects to MongoDB for shared storage. The optional Redis adapter relays events between servers. |
| Delivery | Docker Compose runs the app with MongoDB and Redis. GitHub Actions checks builds, tests and the Docker image. Render hosts the demo. |

## Architecture

```mermaid
flowchart LR
    A[React client A] <-->|REST and WebSocket| S[Express and Socket.IO]
    B[React client B] <-->|REST and WebSocket| S
    S -->|Accounts, boards and edits| DB[(SQLite or MongoDB)]
    S <-.->|Optional pub/sub| R[(Redis)]
    R <-.-> S2[Additional Node server]
    S2 -->|Shared MongoDB only| DB
```

REST handles accounts and board membership. Each open board has its own Socket.IO room. When a stroke ends, the server checks permission, stores the edit with a sequence number and broadcasts it to the room, including the author. Clients use that sequence to detect missing edits.

See [Architecture](./ARCHITECTURE.md) for ordering, recovery and storage details.

## Project structure

```text
client/src/
  App.tsx          Sign-in, dashboard, board navigation and sharing
  Canvas.tsx       Tools, pointer input, layered rendering and export
  useBoard.ts      Socket connection, pending edits and synchronization
  style.css        Tailwind import and application styles
shared/state.ts    Validation schemas, permissions and undo/redo logic
server/
  server.js        Node entry point for the TypeScript server
  start.ts         Hosting configuration and HTTP listener
  app.ts           REST routes, authentication and Socket.IO handlers
  store.ts         SQLite/MongoDB storage and checkpoint recovery
tests/             Unit, component, integration, browser and load tests
docs/              Product screenshots and supporting diagrams
compose.yaml       Local app, MongoDB and Redis services
.github/workflows/ci.yml   Push and pull request checks
```

## Installation & setup

### Demo only

The existing static Render site publishes `client/` directly. Its [standalone entry](./client/src/standalone.tsx) uses the same drawing surface as signed-in boards. The generated [demo bundle](./client/demo/) is included because this host serves files without a build step. After changing the demo or shared UI, run `npm run build:demo` and include the refreshed files in the change.

To preview without the account server, run `npm ci`, then `npm run build:demo` and `npx vite preview --outDir demo --port 3211`. Open [the static demo](http://localhost:3211/try.html#demo). The first visit needs a connection to the static host; drawing and export work offline once loaded.

### Local app with SQLite

Install Git and Node.js 22.17.1 with npm. This is the version pinned in [.node-version](./.node-version). No separate database service is needed.

```sh
git clone https://github.com/SuryaKommineni/Collaborative-Canvas.git
cd Collaborative-Canvas
npm ci
npm run build
npm start
```

Open [http://localhost:3000](http://localhost:3000). The server creates `canvas.sqlite` in the project directory. The experimental SQLite warning on Node 22.17.1 is expected.

For frontend development, leave the server running and run `npm run dev` in another terminal. Open the URL Vite prints. Its proxy forwards API and WebSocket requests to port 3000. Rebuild before checking frontend changes through Express.

### Database and environment variables

Set variables in the shell that starts the app. The local default needs none.

| Variable | Default or requirement |
| --- | --- |
| `PORT` | HTTP listener port, default `3000`. |
| `DB_PATH` | SQLite file path, default `canvas.sqlite`. Use a persistent volume on a host with temporary storage. |
| `MONGO_URI` | Set to a MongoDB connection string such as `mongodb://127.0.0.1:27017/canvas` to use MongoDB instead. Switching stores does not migrate data. |
| `REDIS_URL` | Optional, for example `redis://127.0.0.1:6379`. Requires shared MongoDB and a common JWT secret. |
| `JWT_SECRET` | Use a random secret of at least 32 characters. Local and single-instance Render demos can generate a temporary key, invalidating sessions on restart. Set a stable secret for production. |
| `NODE_ENV` | `production` enables Secure cookies and requires HTTPS. Render sets production mode through the startup script. |
| `ORIGIN` | Exact public origin without a trailing slash. Defaults to HTTP plus the request host locally, or the external service URL on Render. |

### Docker Compose with MongoDB and Redis

With Docker and Compose installed, run these commands in PowerShell from the project root:

```powershell
$env:JWT_SECRET = node -p "require('node:crypto').randomBytes(32).toString('hex')"
docker compose up --build
```

Stop any existing server on port 3000 first. Compose stores MongoDB data in a named volume. Keep the same secret across restarts to preserve sessions. Never commit credentials.

On Render, the existing service uses `npm install` and `node server/server.js`. The prepare hook builds the client when `RENDER=true`. For other hosts, build explicitly and forward HTTPS and WebSocket upgrades to the Node service.

## Usage

1. **Start a board.** Create an account, click **+ New board** and give it a title.
2. **Invite a teammate.** Have them register first. Open **Share**, enter their email, select **editor** or **viewer** and click **Update access**. Copy the link and send it yourself. The link alone does not grant access.
3. **Try collaboration.** Open the link as the second user in a separate browser profile. Draw a box as the owner and add a note as the editor. When the owner presses **Undo**, the box disappears but the editor’s note stays.
4. **Navigate and export.** Use **Pan** or middle-drag to move, and the wheel or **+ / −** to zoom. Choose **Select** to move an object or use **Grow**, **Shrink** and **Rotate**. Export with **PNG**.
5. **Return later.** Wait for **Saved**, then choose **Boards**. To change or revoke access, use the same email in **Share**. The affected user must reload.

Keyboard shortcuts: **Ctrl/Cmd + Z** to undo and **Ctrl/Cmd + Shift + Z** to redo.

## API documentation

Send JSON bodies with `Content-Type: application/json`. Registration and login set a one-day `session` cookie with `HttpOnly` and `SameSite=Strict`. Reuse the cookie on authenticated requests. All successful routes below return HTTP 200 with JSON.

| Method and path | Access | Required input | Success response |
| --- | --- | --- | --- |
| `POST /api/register` | Public | `name`, `email`, `password` | `true` and session cookie |
| `POST /api/login` | Public | `email`, `password` | `true` and session cookie |
| `POST /api/logout` | Public | None | `true`; clears cookie |
| `GET /api/boards` | Signed in | None | User and accessible boards, shown below |
| `POST /api/boards` | Signed in | `title` | Board UUID as a JSON string |
| `PUT /api/boards/:id` | Owner | Board UUID in path; registered user’s `email` and `role` of `editor`, `viewer` or `remove` | `true` |
| `DELETE /api/boards/:id` | Owner | Board UUID in path | `true`; deletes board and history |

Names are 1–40 characters and titles are 1–80 after trimming. Passwords must be at least 8 characters and at most 72 UTF-8 bytes. Emails must be valid and at most 254 characters.

Example `GET /api/boards` response (illustrative values):

```json
{
  "user": { "id": "ea67d568-fc49-4d3f-bd99-d206ecd4bf53", "name": "Arun", "exp": 1800000000 },
  "boards": [
    { "id": "fa458edd-b328-484d-98b4-85d8011e91ef", "title": "Checkout journey", "updated": 1799913600000, "role": "owner" }
  ]
}
```

`exp` is in Unix seconds. `updated` is in milliseconds and currently records creation time, not the most recent stroke.

**Errors:** Expect plain text for invalid input or an unknown invitee (400), missing or invalid credentials (401), a failed owner check (403), duplicate registration (409), JSON larger than 8 KB (413) or rate limiting (429). The API allows 180 requests per IP per minute with a separate combined limit of 20 login and registration attempts.

### Real-time protocol

Connect a Socket.IO client using the session cookie, WebSocket transport and `auth: { board: boardId }`. The handshake checks membership. Event payload types are defined in [shared/state.ts](./shared/state.ts).

| Event | Direction | Purpose |
| --- | --- | --- |
| `sync` | Client → server | Send the last applied sequence (0 initially). The acknowledgement returns `{role, seq, events}`. |
| `op` | Owner/editor → server | Submit a UUID-tagged draw, move, undo or redo command. Acknowledgement: `ok`, `invalid`, `forbidden` or `retry`. |
| `change` | Server → room | Deliver a committed command with its author and sequence. |
| `users`, `cursor`, `preview` | Server → participants | Report presence and relay temporary cursor positions and drawing previews. |
| `version` / `stale` | Client → server / server → client | Compare sequence numbers and request another sync if they differ. |

## Engineering decisions

- **Persist edits, not pointer movements.** A stroke preview can be dropped without corrupting history. The final edit is acknowledged and retried with the same ID, so an uncertain network response does not create a second stroke.
- **Order globally, undo individually.** A board-wide sequence keeps drawing order consistent. Each author has separate undo and redo stacks. Undo can still require repainting the board.
- **Separate drawing from React updates.** Refs and dedicated canvas layers let cursors move without rebuilding the drawing. New strokes paint incrementally; zoom and history changes cost more.
- **Keep Redis out of the durable write path.** MongoDB arbitrates competing sequence inserts across replicas. Redis distributes room messages. SQLite keeps single-server development simple.
- **Serve the UI and API together.** A single origin lets REST and Socket.IO share an HttpOnly session cookie. Clearing the cookie signs out that browser but does not revoke a copied token.

## Testing

| Command | What it checks |
| --- | --- |
| `npm run build` | TypeScript checking and the Vite production build. |
| `npm test` | Vitest and React Testing Library check the reducer and role-specific controls. Supertest and Socket.IO clients exercise authorization, room isolation, concurrent writes, deduplication and restart recovery. |
| `npm run coverage` | V8 coverage for the shared state and permission module only. |
| `npm run e2e` | Playwright registers a user, draws, reloads, undoes, redoes and reconnects after an offline edit. Build first. Uses Edge on Windows or Chromium elsewhere; install Chromium with `npx playwright install chromium`. |
| `npm run load` | Runs a local Socket.IO benchmark against in-memory SQLite. Unset `MONGO_URI` and `REDIS_URL` first. |

Use a disposable database for integration tests. The browser suite starts a temporary server on port 3210. [GitHub Actions](./.github/workflows/ci.yml) tests both SQLite and MongoDB with Redis, runs the browser suite, builds Docker and uploads the client artifact.

**Local benchmark:** In one Windows run on Node 22.17.1, 50 connections sharing one account each submitted 200 two-point strokes. All 50 received all 10,000 changes. The run took 14.30 seconds, with **66.6 ms p95** from send to receipt at one observer. The [harness](./tests/load.ts) waits 15 ms after each acknowledgement. This loopback test excludes browser rendering, disk I/O and Internet latency.

## Limitations & future improvements

| Current limitation | Next improvement |
| --- | --- |
| Pending edits live in the open tab. Reloading offline can lose them. | Persist the queue in IndexedDB and reconcile it after sign-in. |
| New clients download full history. Server checkpoints every 500 edits still contain the entire operation index. | Paginate synchronization, compact old history and store images separately. |
| Selection uses bounding boxes. Simultaneous transforms use the last visible transform in server order. | Add shape-aware hit testing and show when another editor is manipulating an object. |
| Access changes and deletion are not transactional with edits already in flight. | Coordinate permission updates and writes, then exercise those races in multi-server tests. |
| The local benchmark does not measure frame rate or cross-region latency. | Profile rendering on large boards and test multiple replicas under realistic network conditions. |
