import { createApp } from "../server/app";
import { io, type Socket } from "socket.io-client";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import assert from "node:assert/strict";
import request from "supertest";
if (process.env.MONGO_URI)
  throw Error("Run this isolated benchmark without MONGO_URI");
const app = await createApp(":memory:");
const clients: Socket[] = [];
try {
  app.http.listen(0, "127.0.0.1");
  await once(app.http, "listening");
  const url =
    "http://127.0.0.1:" + (app.http.address() as { port: number }).port;
  const login = await request(url)
    .post("/api/register")
    .send({ name: "Load", email: "load@example.org", password: randomUUID() })
    .expect(200);
  const cookie = login.headers["set-cookie"][0].split(";")[0];
  const { body: board } = await request(url)
    .post("/api/boards")
    .set("Cookie", cookie)
    .send({ title: "Test" })
    .expect(200);
  const pending = new Map<string, number>(),
    samples: number[] = [];
  const counts = Array(50).fill(0);
  for (let i = 0; i < 50; i++) {
    const s = io(url, {
      auth: { board },
      extraHeaders: { cookie },
      transports: ["websocket"],
      reconnection: false,
    });
    clients.push(s);
    await s.timeout(5000).emitWithAck("sync", 0);
    s.on("change", (e) => {
      counts[i]++;
      if (i === 49 && pending.has(e.id)) {
        samples.push(performance.now() - pending.get(e.id)!);
        pending.delete(e.id);
      }
    });
  }
  const start = performance.now();
  await Promise.all(
    clients.map(async (s, i) => {
      for (let j = 0; j < 200; j++) {
        const id = randomUUID();
        pending.set(id, performance.now());
        const result = await s.timeout(15000).emitWithAck("op", {
          kind: "draw",
          id,
          shape: {
            tool: "Pen",
            color: "#112233",
            size: 3,
            points: [
              { x: i, y: j },
              { x: i + 1, y: j + 1 },
            ],
          },
        });
        assert.equal(result, "ok");
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
    }),
  );
  await Promise.all(
    clients.map((s) => s.timeout(5000).emitWithAck("sync", 10000)),
  );
  assert.ok(counts.every((n) => n === 10000));
  assert.equal(samples.length, 10000);
  console.log({
    clients: clients.length,
    operations: samples.length,
    seconds: (performance.now() - start) / 1000,
    p95ms: samples.sort((a, b) => a - b)[9499],
  });
} finally {
  clients.forEach((s) => s.close());
  await app.close();
}
