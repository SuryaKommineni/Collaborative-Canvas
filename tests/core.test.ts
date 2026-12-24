import { it, expect } from "vitest";
import {
  apply,
  empty,
  objects,
  role,
  writable,
  command,
  type Command,
} from "../shared/state";
import request from "supertest";
import { createApp } from "../server/app";
import { io, type Socket } from "socket.io-client";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { unlinkSync } from "node:fs";
const draw = (): Command => ({
  kind: "draw",
  id: randomUUID(),
  shape: { tool: "Pen", points: [{ x: 1, y: 2 }], size: 2, color: "#123456" },
});
it("orders, deduplicates and undoes only the author, clearing branched redo", () => {
  const s = empty(),
    a = draw(),
    b = draw();
  const add = (cmd: Command, user = "a") =>
    apply(s, { ...cmd, user, seq: s.seq + 1 });
  expect(apply(s, { ...a, user: "a", seq: 3 })).toBe(false);
  add(a);
  add(b, "b");
  expect(add(a)).toBe(false);
  add({ kind: "undo", id: randomUUID() });
  expect([...objects(s).keys()]).toEqual([b.id]);
  add({ kind: "redo", id: randomUUID() });
  expect(objects(s).size).toBe(2);
  add({
    kind: "move",
    id: randomUUID(),
    target: a.id,
    transform: { x: 8, y: 0, sx: 2, sy: 2, angle: 15 },
  });
  expect(objects(s).get(a.id)?.transform.x).toBe(8);
  add({ kind: "undo", id: randomUUID() });
  add(draw());
  add({ kind: "redo", id: randomUUID() });
  expect(objects(s).get(a.id)?.transform.x).toBe(0);
  expect(command.safeParse({ ...a, shape: {} }).success).toBe(false);
});
it("enforces roles", () => {
  const board = {
    id: "x",
    title: "x",
    updated: 0,
    owner: "a",
    roles: { b: "editor", c: "viewer" } as const,
  };
  expect(["a", "b", "c", "d"].map((id) => writable(role(board, id)))).toEqual([
    true,
    true,
    false,
    false,
  ]);
});
it("isolates boards, authorizes edits, handles concurrent writes and survives restart", async () => {
  const path = randomUUID() + ".sqlite";
  const sockets: Socket[] = [];
  let app = await createApp(path);
  async function listen() {
    app.http.listen(0, "127.0.0.1");
    await once(app.http, "listening");
    return "http://127.0.0.1:" + (app.http.address() as { port: number }).port;
  }
  let url = await listen();
  const email = (name: string) => name + path + "@example.org";
  async function auth(name: string, route = "register") {
    const r = await request(url)
      .post("/api/" + route)
      .send({ name, email: email(name), password: "test-test" })
      .expect(200);
    return r.headers["set-cookie"][0].split(";")[0];
  }
  async function join(board: string, cookie: string, version = 0) {
    const s = io(url, {
      auth: { board },
      extraHeaders: { cookie },
      transports: ["websocket"],
      reconnection: false,
    });
    sockets.push(s);
    await new Promise<void>((resolve, reject) => {
      s.once("connect", resolve);
      s.once("connect_error", reject);
    });
    const data = await s.timeout(3000).emitWithAck("sync", version);
    return { s, data };
  }
  try {
    await request(url).get("/api/boards").expect(401);
    const owner = await auth("owner"),
      viewer = await auth("viewer"),
      editor = await auth("editor");
    const create = async () =>
      (
        await request(url)
          .post("/api/boards")
          .set("Cookie", owner)
          .send({ title: "Hello" })
          .expect(200)
      ).body;
    const id = await create(),
      other = await create();
    for (const name of ["viewer", "editor"])
      await request(url)
        .put("/api/boards/" + id)
        .set("Cookie", owner)
        .send({ email: email(name), role: name })
        .expect(200);
    await request(url)
      .delete("/api/boards/" + id)
      .set("Cookie", editor)
      .expect(403);
    const { s: a } = await join(id, owner),
      { s: b } = await join(id, editor),
      { s: v } = await join(id, viewer),
      { s: c } = await join(other, owner);
    let leaked = false;
    c.on("change", () => (leaked = true));
    expect(await v.emitWithAck("op", draw())).toBe("forbidden");
    expect(await a.emitWithAck("op", {})).toBe("invalid");
    const cmd = draw();
    expect(
      await Promise.all([
        a.emitWithAck("op", cmd),
        b.emitWithAck("op", draw()),
      ]),
    ).toEqual(["ok", "ok"]);
    expect(await a.emitWithAck("op", cmd)).toBe("ok");
    expect((await join(id, owner, 1)).data.events).toHaveLength(1);
    expect((await c.emitWithAck("sync", 0)).seq).toBe(0);
    expect(leaked).toBe(false);
    sockets.forEach((s) => s.close());
    await app.close();
    app = await createApp(path);
    url = await listen();
    const login = await auth("owner", "login");
    expect((await join(id, login)).data.seq).toBe(2);
    await request(url)
      .delete("/api/boards/" + id)
      .set("Cookie", login)
      .expect(200);
    await request(url)
      .delete("/api/boards/" + other)
      .set("Cookie", login)
      .expect(200);
  } finally {
    sockets.forEach((s) => s.close());
    await app.close();
    if (!process.env.MONGO_URI) unlinkSync(path);
  }
}, 30000);
