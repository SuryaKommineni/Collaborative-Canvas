import express from "express";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import { createServer } from "node:http";
import { randomUUID, randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { Server } from "socket.io";
import { z } from "zod";
import {
  command,
  apply,
  point,
  shape,
  role,
  writable,
  type Board,
} from "../shared/state";
import { storage } from "./store";

const email = z.email().max(254).toLowerCase();
const preview = shape.omit({ text: true, image: true }).extend({
  points: z.array(point).min(1).max(192),
  tool: z.enum(["Pen", "Erase", "Box", "Line", "Ellipse"]),
});
const credentials = z.object({
  email,
  password: z
    .string()
    .min(8)
    .refine((p) => Buffer.byteLength(p) <= 72),
  name: z.string().trim().min(1).max(40).optional(),
});
export async function createApp(path = process.env.DB_PATH || "canvas.sqlite") {
  const prod = process.env.NODE_ENV === "production";
  if (
    (prod || process.env.REDIS_URL) &&
    (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)
  )
    throw Error("Set JWT_SECRET (32+ characters)");
  const secret = process.env.JWT_SECRET || randomBytes(32).toString("hex");
  const db = await storage(path);
  const app = express(),
    http = createServer(app);
  const io = new Server(http, {
    maxHttpBufferSize: 450000,
    transports: ["websocket"],
    allowRequest: (req, cb) =>
      cb(
        null,
        !req.headers.origin ||
          req.headers.origin ===
            (process.env.ORIGIN || "http://" + req.headers.host),
      ),
  });
  const cleanup: Array<() => Promise<unknown>> = [];
  if (process.env.REDIS_URL) {
    if (!process.env.MONGO_URI) throw Error("Redis requires shared MongoDB");
    const [{ createAdapter }, { createClient }] = await Promise.all([
      import("@socket.io/redis-adapter"),
      import("redis"),
    ]);
    const pub = createClient({ url: process.env.REDIS_URL }),
      sub = pub.duplicate();
    for (const c of [pub, sub]) {
      c.on("error", console.error);
      await c.connect();
      cleanup.push(() => c.quit());
    }
    io.adapter(createAdapter(pub, sub));
  }
  function identity(token: string) {
    const { sub, name, exp } = jwt.verify(token, secret) as jwt.JwtPayload;
    if (!sub || !exp) throw Error();
    return { id: sub, name, exp };
  }
  app.use(
    "/api",
    rateLimit({ windowMs: 60000, limit: 180 }),
    express.json({ limit: "8kb" }),
    cookieParser(),
  );
  app.post("/api/logout", (_, res) => {
    res.clearCookie("session").json(true);
  });
  app.post(
    ["/api/login", "/api/register"],
    rateLimit({ windowMs: 60000, limit: 20 }),
    async (req, res) => {
      const data = credentials.parse(req.body);
      let u = await db.get("users", data.email);
      if (req.path.endsWith("register")) {
        if (!data.name) return void res.sendStatus(400);
        u = {
          name: data.name,
          id: randomUUID(),
          email: data.email,
          hash: await bcrypt.hash(data.password, 12),
        };
        if (!(await db.put("users", data.email, u, true)))
          return void res.sendStatus(409);
      } else if (!u || !(await bcrypt.compare(data.password, u.hash)))
        return void res.sendStatus(401);
      res
        .cookie(
          "session",
          jwt.sign({ sub: u.id, name: u.name }, secret, { expiresIn: "1d" }),
          {
            httpOnly: true,
            sameSite: "strict",
            secure: prod,
            maxAge: 86400000,
          },
        )
        .json(true);
    },
  );
  app.use("/api", (req, res, next) => {
    try {
      res.locals.user = identity(req.cookies.session);
      next();
    } catch {
      res.sendStatus(401);
    }
  });
  app.get("/api/boards", async (_, res) => {
    const user = res.locals.user;
    res.json({
      user,
      boards: (await db.boards(user.id)).map((b) => ({
        id: b.id,
        title: b.title,
        updated: b.updated,
        role: role(b, user.id),
      })),
    });
  });
  app.post("/api/boards", async (req, res) => {
    const b: Board = {
      id: randomUUID(),
      title: z.string().trim().min(1).max(80).parse(req.body?.title),
      updated: Date.now(),
      owner: res.locals.user.id,
      roles: {},
    };
    await db.put("boards", b.id, b);
    res.json(b.id);
  });
  app.use("/api/boards/:id", async (req, res, next) => {
    const b = await db.get("boards", z.uuid().parse(req.params.id));
    if (!b || b.owner !== res.locals.user.id) return void res.sendStatus(403);
    res.locals.board = b;
    next();
  });
  app.put("/api/boards/:id", async (req, res) => {
    const b: Board = res.locals.board;
    const data = z
      .object({ email, role: z.enum(["editor", "viewer", "remove"]) })
      .parse(req.body);
    const u = await db.get("users", data.email);
    if (!u || u.id === b.owner) return void res.sendStatus(400);
    if (data.role === "remove") delete b.roles[u.id];
    else b.roles[u.id] = data.role;
    await db.put("boards", b.id, b);
    io.in(b.id)
      .fetchSockets()
      .then((list) =>
        list
          .filter((s) => s.data.user.id === u.id)
          .forEach((s) => s.disconnect(true)),
      )
      .catch(console.error);
    res.json(true);
  });
  app.delete("/api/boards/:id", async (_, res) => {
    const { id } = res.locals.board;
    await db.remove(id);
    io.in(id).disconnectSockets(true);
    res.json(true);
  });
  app.use(express.static("dist"));
  app.use(((err, req, res, next) => {
    if (err instanceof z.ZodError || err.status === 400 || err.status === 413)
      res.sendStatus(err.status || 400);
    else {
      console.error(err);
      res.sendStatus(500);
    }
  }) as express.ErrorRequestHandler);
  io.use(async (s, next) => {
    try {
      const user = identity(
        s.handshake.headers.cookie?.match(/(?:^|; *)session=([^;]+)/)?.[1] ||
          "",
      );
      const id = z.uuid().parse(s.handshake.auth.board);
      const b = await db.get("boards", id);
      if (!b || !role(b, user.id)) throw Error();
      s.data = { user, id, role: role(b, user.id) };
      next();
    } catch {
      next(Error("Access denied"));
    }
  });
  let closing = false;
  async function presence(id: string) {
    if (closing) return;
    const sockets = await io.in(id).fetchSockets();
    if (closing) return;
    io.to(id).emit(
      "users",
      sockets.map((s) => ({ id: s.id, name: s.data.user.name })),
    );
  }
  io.on("connection", (s) => {
    const { id, user } = s.data;
    const expiry = setTimeout(
      () => s.disconnect(true),
      user.exp * 1000 - Date.now(),
    );
    let count = 0,
      until = 0;
    s.use((_, next) => {
      if (Date.now() > until) {
        count = 0;
        until = Date.now() + 1000;
      }
      if (++count > 100) s.disconnect(true);
      else next();
    });
    s.on("disconnect", () => {
      clearTimeout(expiry);
      void presence(id).catch(console.error);
    });
    s.on("sync", async (version, ack) => {
      if (typeof ack !== "function") return;
      try {
        const b = await db.get("boards", id);
        if (!b || !role(b, user.id)) return s.disconnect(true);
        await s.join(id);
        const state = await db.state(id);
        const since = z.number().int().nonnegative().parse(version);
        s.data.role = role(b, user.id);
        ack({
          role: s.data.role,
          seq: state.seq,
          events:
            since === state.seq ? [] : Object.values(state.ops).slice(since),
        });
        await presence(id);
      } catch (e) {
        console.error(e);
        s.disconnect(true);
      }
    });
    s.on("version", async (v) => {
      if (!s.rooms.has(id)) return;
      try {
        const b = await db.get("boards", id);
        if (!b || !role(b, user.id)) return s.disconnect(true);
        if ((await db.state(id)).seq !== v) s.emit("stale");
      } catch {
        s.disconnect(true);
      }
    });
    s.on("preview", (raw) => {
      if (!s.rooms.has(id) || !writable(s.data.role)) return;
      if (raw === null) return s.to(id).emit("preview", s.id, null);
      const data = preview.safeParse(raw);
      if (data.success) s.to(id).volatile.emit("preview", s.id, data.data);
    });
    s.on("cursor", (p) => {
      const data = point.safeParse(p);
      if (s.rooms.has(id) && data.success)
        s.to(id).volatile.emit("cursor", {
          ...data.data,
          id: s.id,
          name: user.name,
        });
    });
    s.on("op", async (raw, ack) => {
      if (typeof ack !== "function" || !s.rooms.has(id)) return;
      const parsed = command.safeParse(raw);
      if (!parsed.success) return ack("invalid");
      const cmd = parsed.data;
      try {
        for (let retry = 0; retry < 20; retry++) {
          const b = await db.get("boards", id);
          if (!b || !writable(role(b, user.id))) return ack("forbidden");
          const state = await db.state(id);
          if (state.ops[cmd.id])
            return ack(state.ops[cmd.id].user === user.id ? "ok" : "invalid");
          if (cmd.kind === "move" && state.ops[cmd.target]?.kind !== "draw")
            return ack("invalid");
          const e = { ...cmd, user: user.id, seq: state.seq + 1 };
          if (!(await db.put("operations", id + ":" + e.seq, e, true)))
            continue;
          apply(state, e);
          io.to(id).emit("change", e);
          ack("ok");
          if (e.seq % 500 === 0) {
            try {
              await db.put("snapshots", id, structuredClone(state));
            } catch (error) {
              console.error("Snapshot skipped", error);
            }
          }
          return;
        }
        ack("retry");
      } catch (err) {
        console.error(err);
        ack("retry");
      }
    });
  });
  return {
    http,
    async close() {
      closing = true;
      await io.close();
      await Promise.all(cleanup.map((f) => f()));
      await db.close();
    },
  };
}
