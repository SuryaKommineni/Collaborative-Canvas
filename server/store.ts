import { DatabaseSync } from "node:sqlite";
import {
  apply,
  empty,
  type Board,
  type Change,
  type State,
} from "../shared/state";
export type User = { email: string; name: string; hash: string; id: string };
type Tables = {
  users: User;
  boards: Board;
  operations: Change;
  snapshots: State;
};
type Table = keyof Tables;
export async function storage(path: string) {
  const mongo = process.env.MONGO_URI;
  const db = mongo ? null : new DatabaseSync(path);
  db?.exec(
    "CREATE TABLE IF NOT EXISTS records (bucket TEXT, key TEXT, value TEXT, PRIMARY KEY(bucket,key))",
  );
  const mongoose = mongo ? (await import("mongoose")).default : undefined;
  if (mongo) await mongoose?.connect(mongo);
  function model(name: Table) {
    if (!mongoose) throw Error("MongoDB is not configured");
    return (
      mongoose.models[name] ??
      mongoose.model(
        name,
        new mongoose.Schema(
          { _id: String, value: Object },
          { versionKey: false },
        ),
      )
    );
  }
  async function get<T extends Table>(
    table: T,
    key: string,
  ): Promise<Tables[T] | undefined> {
    if (db) {
      const row = db
        .prepare("SELECT value FROM records WHERE bucket=? AND key=?")
        .get(table, key);
      return row && JSON.parse(String(row.value));
    }
    return (await model(table).findById(key))?.value;
  }
  async function put<T extends Table>(
    table: T,
    key: string,
    value: Tables[T],
    unique = false,
  ) {
    if (db)
      return !!db
        .prepare(
          "INSERT OR " +
            (unique ? "IGNORE" : "REPLACE") +
            " INTO records VALUES(?,?,?)",
        )
        .run(table, key, JSON.stringify(value)).changes;
    if (!unique) {
      await model(table).updateOne(
        { _id: key },
        { $set: { value } },
        { upsert: true },
      );
      return true;
    }
    try {
      await model(table).create({ _id: key, value });
      return true;
    } catch (e: any) {
      if (e.code === 11000) return false;
      throw e;
    }
  }
  const cache = new Map<string, State>();
  async function state(id: string) {
    const s = cache.get(id) ?? (await get("snapshots", id)) ?? empty();
    for (;;) {
      const e = await get("operations", id + ":" + (s.seq + 1));
      if (!e) break;
      apply(s, e);
    }
    if (cache.size >= 100) cache.delete(cache.keys().next().value!);
    cache.set(id, s);
    return s;
  }
  return {
    get,
    put,
    state,
    async boards(user: string): Promise<Board[]> {
      if (db)
        return db
          .prepare("SELECT value FROM records WHERE bucket='boards'")
          .all()
          .map((r) => JSON.parse(String(r.value)))
          .filter((b) => b.owner === user || b.roles[user]);
      return (
        await model("boards").find({
          $or: [
            { "value.owner": user },
            { ["value.roles." + user]: { $exists: true } },
          ],
        })
      ).map((r) => r.value);
    },
    async remove(id: string) {
      cache.delete(id);
      if (db) {
        db.prepare(
          "DELETE FROM records WHERE (bucket IN ('boards','snapshots') AND key=?) OR (bucket='operations' AND key LIKE ?)",
        ).run(id, id + ":%");
        return;
      }
      await model("boards").deleteOne({ _id: id });
      await model("operations").deleteMany({ _id: new RegExp("^" + id + ":") });
      await model("snapshots").deleteOne({ _id: id });
    },
    async close() {
      db?.close();
      await mongoose?.disconnect();
    },
  };
}
