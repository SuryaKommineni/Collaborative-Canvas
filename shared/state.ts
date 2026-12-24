import { z } from "zod";
const coord = z.number().min(-1e6).max(1e6);
export const point = z.object({ x: coord, y: coord });
export const shape = z.object({
  tool: z.enum([
    "Pen",
    "Erase",
    "Box",
    "Ellipse",
    "Line",
    "Text",
    "Note",
    "Image",
  ]),
  points: z.array(point).min(1).max(4096),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  size: z.number().min(1).max(80),
  text: z.string().max(300).optional(),
  image: z
    .string()
    .max(350000)
    .regex(/^data:image\/(png|jpeg);base64,[a-zA-Z0-9+/]+=*$/)
    .optional(),
});
const scale = z.number().min(0.01).max(100);
export const transform = point.extend({ angle: coord, sx: scale, sy: scale });
export const command = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("draw"), id: z.uuid(), shape }),
  z.object({
    kind: z.literal("move"),
    id: z.uuid(),
    target: z.uuid(),
    transform,
  }),
  z.object({ kind: z.enum(["undo", "redo"]), id: z.uuid() }),
]);
export type Shape = z.infer<typeof shape>;
export type Point = z.infer<typeof point>;
export type Command = z.infer<typeof command>;
export type Change = Command & { user: string; seq: number };
export type Board = {
  id: string;
  title: string;
  owner: string;
  roles: Record<string, "viewer" | "editor">;
  updated: number;
};
export function role(b: Board, user: string) {
  return b.owner === user ? "owner" : b.roles[user];
}
export function writable(r: string | undefined) {
  return r === "owner" || r === "editor";
}
export function empty() {
  return {
    seq: 0,
    ops: {} as Record<string, Change>,
    stacks: {} as Record<string, { undo: string[]; redo: string[] }>,
    hidden: {} as Record<string, boolean>,
  };
}
export type State = ReturnType<typeof empty>;
export function apply(s: State, e: Change) {
  if (e.seq !== s.seq + 1 || s.ops[e.id]) return false;
  const stack = (s.stacks[e.user] ??= { undo: [], redo: [] });
  if (e.kind === "undo" || e.kind === "redo") {
    const id = stack[e.kind].pop();
    if (id) {
      stack[e.kind === "undo" ? "redo" : "undo"].push(id);
      s.hidden[id] = e.kind === "undo";
    }
  } else {
    stack.undo.push(e.id);
    stack.redo = [];
  }
  s.ops[e.id] = e;
  s.seq = e.seq;
  return true;
}
export function objects(s: State) {
  const items = new Map<
    string,
    { shape: Shape; transform: z.infer<typeof transform> }
  >();
  for (const e of Object.values(s.ops)) {
    if (s.hidden[e.id]) continue;
    if (e.kind === "draw")
      items.set(e.id, {
        shape: e.shape,
        transform: { x: 0, y: 0, angle: 0, sx: 1, sy: 1 },
      });
    if (e.kind === "move") {
      const item = items.get(e.target);
      if (item) item.transform = e.transform;
    }
  }
  return items;
}
