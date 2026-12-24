# Collaborative Canvas

[Live demo on Render](https://collaborative-canvas-abbg.onrender.com/) · Use test data only. Without a persistent disk or MongoDB, demo accounts and boards can disappear on restart or redeployment.

A shared whiteboard built with React, TypeScript, Vite, Tailwind CSS, Zustand, Canvas 2D, Express and Socket.IO. Each board has a private membership list and an ordered, persistent edit log.

## Run locally

Use Node.js 22.17+ (including node:sqlite) and npm. From the repository root:

```sh
npm ci
npm run build
npm start
```

Open [localhost:3000](http://localhost:3000). For frontend hot reload, keep the backend running and run `npm run dev` in another terminal; Vite proxies the API and WebSocket to port 3000. Repeat the build after changing frontend code if serving from Express.

1. Create an account, choose **New board** and name it. Search and sort boards on the dashboard.
2. Register a second account in another browser profile. As owner, open **Share**, enter that account's email, choose editor or viewer and update access. Copy the link and give it to your collaborator. No email is sent. A link alone does not grant access.
3. Owners can change or remove access using the same form, or delete boards from the dashboard. Affected users must reload after a role change.
4. Drag with a mouse, pen or touch. Select **Pan** or middle-drag to move around; zoom with the wheel or +/−. Choose **Image**, **Text** or **Note** and click the insertion point. **Select** uses object bounds; drag to move or use Grow, Shrink and Rotate. Undo/redo affects your edits only (Ctrl/Cmd+Z and Shift+Ctrl/Cmd+Z). PNG exports the visible viewport.
5. Wait for **Saved** before closing. Edits are queued in memory while disconnected. Do not close or reload with pending edits.

## Configuration

The existing Render service can use `npm install` and `node server/server.js`. The prepare hook builds the client on Render. For durable hosting, set MONGO_URI or mount a persistent disk and point DB_PATH to it. Set JWT_SECRET to retain sessions across restarts. Single-instance Render demos generate a temporary secret if none is provided.

Set environment variables in the launching shell. The local default uses a SQLite file, not a cloud service.

| Setting | Behavior |
| --- | --- |
| PORT | HTTP port, default 3000 |
| DB_PATH | SQLite file, default canvas.sqlite. Single server only. |
| JWT_SECRET | Use a persistent random secret of at least 32 characters. Without one, local sessions expire on restart; boards and accounts remain. |
| MONGO_URI | Use MongoDB via Mongoose instead of SQLite. The stores are independent. |
| REDIS_URL | Optional Socket.IO Redis adapter. Requires shared MongoDB and JWT secret. |
| NODE_ENV | production requires the secret and sets Secure cookies. |
| ORIGIN | Exact public origin without trailing slash, e.g. https://canvas.example.org. Defaults to HTTP and the request host. |

For local Docker Compose, set JWT_SECRET and run `docker compose up --build`. Compose includes MongoDB with a named volume and Redis. For public hosting, configure HTTPS, WebSocket upgrades, production mode, ORIGIN, private database networking, credentials and backups. Do not publish database ports. Keep the secret, origin, MongoDB and Redis configuration consistent across replicas.

## Verification

- `npm test`: Vitest, React Testing Library, Supertest and Socket.IO clients. Use only a disposable database when overriding MONGO_URI.
- `npm run coverage`: V8 coverage for the shared state and permissions module, not the entire application.
- `npm run e2e`: after building, Playwright uses Edge on Windows or Chromium elsewhere (install with `npx playwright install chromium`). Uses port 3210 and an isolated SQLite backend by default.
- `npm run load`: self-contained Socket.IO benchmark with in-memory SQLite. Run without MongoDB or Redis environment variables.
- GitHub Actions runs on pushes and PRs, tests SQLite and MongoDB/Redis, checks the browser flow, builds the Docker image and uploads the frontend artifact. It does not publish to a hosting account.

### Local benchmark

Windows, Node 22.17.1, loopback, one process, 50 Socket.IO connections sharing one account, 200 two-point strokes each, 15 ms pause after acknowledgements. The harness checks every client received 10,000 changes and measures send-to-change at one observer, including its own writes. One run with snapshots every 100 edits took 17.99 s (101.1 ms p95); a subsequent run with snapshots every 500 edits and a sync fast path took 14.30 s (66.6 ms p95). These are individual runs, not controlled evidence of a speedup. They exclude browser painting, WAN delay, disk I/O and MongoDB/Redis. No FPS or production latency claim.

See [architecture and limitations](./ARCHITECTURE.md).
