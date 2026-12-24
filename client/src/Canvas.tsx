import { useEffect, useRef } from "react";
import { create } from "zustand";
import {
  objects,
  writable,
  type Shape,
  type Point,
  type Change,
} from "../../shared/state";
import type { useBoard } from "./useBoard";
type Tool = Shape["tool"] | "Pan" | "Select";
const tools: Tool[] = [
  "Select",
  "Pan",
  "Pen",
  "Erase",
  "Line",
  "Box",
  "Ellipse",
  "Text",
  "Note",
  "Image",
];
const useTools = create(() => ({
  tool: "Pen" as Tool,
  color: "#5343d9",
  size: 4,
}));
type Item = ReturnType<typeof objects> extends Map<string, infer T> ? T : never;
const identity = { x: 0, y: 0, sx: 1, sy: 1, angle: 0 };
const uuid = () => crypto.randomUUID();
function matrix({ shape, transform: t }: Item) {
  const a = shape.points[0];
  return new DOMMatrix()
    .translate(a.x + t.x, a.y + t.y)
    .rotate(t.angle)
    .scale(t.sx, t.sy)
    .translate(-a.x, -a.y);
}
function bounds(s: Shape) {
  const xs = s.points.map((p) => p.x),
    ys = s.points.map((p) => p.y),
    x = Math.min(...xs),
    y = Math.min(...ys);
  if (s.tool === "Note") return [x, y, 180, 120];
  if (s.tool === "Text")
    return [
      x,
      y,
      Math.max(20, (s.text?.length || 0) * (16 + s.size)),
      24 + s.size,
    ];
  return [x, y, Math.max(...xs) - x, Math.max(...ys) - y];
}
type Board = ReturnType<typeof useBoard>;
type CanvasModel = Pick<
  Board,
  | "role"
  | "state"
  | "send"
  | "pending"
  | "cursors"
  | "redraw"
  | "refreshPreview"
  | "pointer"
> & {
  socket?: Board["socket"];
};
export function Canvas({ model: m }: { model: CanvasModel }) {
  const base = useRef<HTMLCanvasElement>(null),
    preview = useRef<HTMLCanvasElement>(null),
    pointers = useRef<HTMLCanvasElement>(null);
  const { tool, color, size } = useTools();
  const edit = writable(m.role);
  const controls = useRef<(action: string) => void>(() => {});
  useEffect(() => {
    const layers = [base.current!, preview.current!, pointers.current!];
    const [ink, temp, cursor] = layers.map((el) => el.getContext("2d")!);
    const images = new Map<string, HTMLImageElement>();
    const remote = new Map<string, { shape: Shape; until: number }>();
    let zoom = 1,
      x = 0,
      y = 0,
      frame = 0,
      last = 0,
      active: number | undefined,
      pan = false,
      start: Point,
      stroke: Shape | undefined,
      selected = "",
      moving: Item | undefined;
    const send = m.send;
    function clear(c: CanvasRenderingContext2D) {
      c.resetTransform();
      c.clearRect(0, 0, c.canvas.width, c.canvas.height);
      c.setTransform(zoom, 0, 0, zoom, x, y);
    }
    function paint(c: CanvasRenderingContext2D, item: Item, ghost = false) {
      const { shape: s } = item,
        a = s.points[0],
        b = s.points.at(-1)!,
        [l, t, w, h] = bounds(s);
      c.save();
      c.setTransform(c.getTransform().multiply(matrix(item)));
      c.fillStyle = c.strokeStyle = s.color;
      c.lineWidth = s.size;
      c.lineCap = c.lineJoin = "round";
      c.beginPath();
      switch (s.tool) {
        case "Text":
        case "Note":
          if (s.tool === "Note") {
            c.fillStyle = "#ffec98";
            c.fillRect(l, t, w, h);
            c.fillStyle = "#322c21";
          }
          c.textBaseline = "top";
          c.font = (s.tool === "Note" ? 16 : 16 + s.size) + "px system-ui";
          if (s.tool === "Note")
            s.text
              ?.match(/.{1,18}/g)
              ?.slice(0, 5)
              .forEach((line, i) =>
                c.fillText(line, l + 10, t + 10 + i * 20, 160),
              );
          else c.fillText(s.text || "", l, t);
          break;
        case "Image":
          if (s.image) {
            let img = images.get(s.image);
            if (!img) {
              img = new Image();
              images.set(s.image, img);
              img.onload = () => render();
              img.src = s.image;
            }
            if (img.naturalWidth) c.drawImage(img, l, t, w, h);
          }
          break;
        case "Box":
          c.strokeRect(l, t, w, h);
          break;
        case "Ellipse":
          c.ellipse(l + w / 2, t + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
          c.stroke();
          break;
        default:
          if (s.tool === "Erase") {
            if (ghost) c.strokeStyle = "#aaa";
            else c.globalCompositeOperation = "destination-out";
          }
          c.moveTo(a.x, a.y);
          if (s.tool === "Line") c.lineTo(b.x, b.y);
          else for (const p of s.points) c.lineTo(p.x, p.y);
          c.stroke();
      }
      c.restore();
    }
    function paintPending(c: CanvasRenderingContext2D) {
      for (const cmd of m.pending.current.values()) {
        if (cmd.kind === "draw")
          paint(c, { shape: cmd.shape, transform: identity });
      }
    }
    function overlay() {
      clear(temp);
      // destination-out cannot erase pixels on a different canvas. While
      // erasing, composite from the pristine ink bitmap in screen space.
      const erasing =
        stroke?.tool === "Erase" ||
        Array.from(m.pending.current.values()).some(
          (cmd) => cmd.kind === "draw" && cmd.shape.tool === "Erase",
        );
      ink.canvas.style.visibility = erasing ? "hidden" : "";
      if (erasing && ink.canvas.width && ink.canvas.height) {
        temp.save();
        temp.resetTransform();
        temp.drawImage(ink.canvas, 0, 0);
        temp.restore();
      }
      paintPending(temp);
      for (const p of remote.values())
        paint(temp, { shape: p.shape, transform: identity }, true);
      if (stroke) paint(temp, { shape: stroke, transform: identity });
      const item =
        moving || (selected && objects(m.state.current).get(selected));
      if (item) {
        if (moving) paint(temp, item, true);
        temp.save();
        temp.setTransform(temp.getTransform().multiply(matrix(item)));
        const [l, t, w, h] = bounds(item.shape);
        temp.strokeStyle = "#6653ed";
        temp.lineWidth = 1 / zoom;
        temp.setLineDash([5, 3]);
        temp.strokeRect(l - 5, t - 5, w + 10, h + 10);
        temp.restore();
      }
    }
    function cursors() {
      clear(cursor);
      for (const p of m.cursors.current.values()) {
        cursor.fillStyle = "#000";
        cursor.strokeStyle = "#fff";
        cursor.lineWidth = 3 / zoom;
        cursor.lineJoin = "round";
        cursor.font = 14 / zoom + "px system-ui";
        cursor.strokeText("➤ " + p.name, p.x, p.y);
        cursor.fillText("➤ " + p.name, p.x, p.y);
      }
    }
    function render(e?: Change) {
      if (e?.kind === "draw") {
        paint(ink, { shape: e.shape, transform: identity });
        overlay();
        return;
      }
      clear(ink);
      for (const item of objects(m.state.current).values()) paint(ink, item);
      overlay();
      cursors();
    }
    m.redraw.current = render;
    m.refreshPreview.current = schedule;
    m.pointer.current = cursors;
    function schedule() {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          overlay();
        });
    }
    function world(e: PointerEvent | WheelEvent) {
      return { x: (e.offsetX - x) / zoom, y: (e.offsetY - y) / zoom };
    }
    function scale(
      f: number,
      cx = ink.canvas.width / 2,
      cy = ink.canvas.height / 2,
    ) {
      const z = Math.max(0.1, Math.min(8, zoom * f));
      x = cx - ((cx - x) * z) / zoom;
      y = cy - ((cy - y) * z) / zoom;
      zoom = z;
      render();
    }
    function down(e: PointerEvent) {
      if (active !== undefined) return;
      const { tool, color, size } = useTools.getState();
      active = e.pointerId;
      layers[2].setPointerCapture(active);
      start = world(e);
      pan = !edit || tool === "Pan" || e.button === 1;
      if (pan || tool === "Pan") return;
      selected = "";
      if (tool === "Select") {
        for (const [id, item] of [...objects(m.state.current)].reverse()) {
          const p = matrix(item).inverse().transformPoint(start),
            [l, t, w, h] = bounds(item.shape);
          if (
            p.x >= l - 6 &&
            p.x <= l + w + 6 &&
            p.y >= t - 6 &&
            p.y <= t + h + 6
          ) {
            selected = id;
            moving = structuredClone(item);
            break;
          }
        }
        overlay();
        return;
      }
      if (tool === "Image") {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = "image/png,image/jpeg";
        const a = start;
        input.onchange = async () => {
          if (!input.files?.length) return;
          let img: ImageBitmap;
          try {
            img = await createImageBitmap(input.files[0]);
          } catch {
            alert("Cannot open this image. Choose a valid PNG or JPEG.");
            return;
          }
          const el = document.createElement("canvas");
          el.width = 640;
          el.height = Math.max(
            1,
            Math.min(800, (640 * img.height) / img.width),
          );
          const c = el.getContext("2d")!;
          c.fillStyle = "white";
          c.fillRect(0, 0, el.width, el.height);
          c.drawImage(img, 0, 0, el.width, el.height);
          img.close();
          send({
            kind: "draw",
            id: uuid(),
            shape: {
              tool,
              color,
              size,
              image: el.toDataURL("image/jpeg", 0.65),
              points: [a, { x: a.x + 320, y: a.y + el.height / 2 }],
            },
          });
        };
        input.click();
        active = undefined;
        return;
      }
      if (tool === "Text" || tool === "Note") {
        const text = prompt(tool);
        if (text)
          send({
            kind: "draw",
            id: uuid(),
            shape: {
              tool,
              color,
              size,
              text: text.slice(0, tool === "Note" ? 90 : 300),
              points: [start],
            },
          });
        active = undefined;
        return;
      }
      stroke = { tool, color, size, points: [start] };
    }
    let sent = 0;
    function move(e: PointerEvent) {
      const p = world(e);
      if (e.timeStamp - last > 40) {
        last = e.timeStamp;
        m.socket?.volatile.emit("cursor", p);
      }
      if (e.pointerId !== active) return;
      if (pan) {
        x = e.offsetX - start.x * zoom;
        y = e.offsetY - start.y * zoom;
        render();
        return;
      }
      if (moving) {
        moving.transform.x += p.x - start.x;
        moving.transform.y += p.y - start.y;
        start = p;
      }
      if (stroke) {
        const pts = stroke.points;
        if (stroke.tool === "Pen" || stroke.tool === "Erase") {
          pts.push(p);
          if (pts.length === 4096) {
            send({ kind: "draw", id: uuid(), shape: stroke });
            stroke = { ...stroke, points: [p] };
          }
        } else pts[1] = p;
        if (e.timeStamp - sent > 50 && m.socket?.connected) {
          sent = e.timeStamp;
          const stride = Math.ceil(stroke.points.length / 192);
          m.socket.volatile.emit("preview", {
            ...stroke,
            points: stroke.points.filter((_, i) => i % stride === 0),
          });
        }
      }
      schedule();
    }
    function up(e: PointerEvent) {
      if (active !== e.pointerId) return;
      if (e.type === "pointerup") {
        move(e);
        if (stroke) send({ kind: "draw", id: uuid(), shape: stroke });
        if (
          moving &&
          (moving.transform.x !==
            objects(m.state.current).get(selected)?.transform.x ||
            moving.transform.y !==
              objects(m.state.current).get(selected)?.transform.y)
        )
          send({
            kind: "move",
            id: uuid(),
            target: selected,
            transform: moving.transform,
          });
      }
      if (stroke && m.socket?.connected) m.socket.emit("preview", null);
      stroke = undefined;
      moving = undefined;
      active = undefined;
      schedule();
    }
    controls.current = (action) => {
      if (action === "PNG") {
        const el = document.createElement("canvas");
        el.width = ink.canvas.width;
        el.height = ink.canvas.height;
        const c = el.getContext("2d")!;
        c.drawImage(ink.canvas, 0, 0);
        c.setTransform(ink.getTransform());
        paintPending(c);
        c.resetTransform();
        c.globalCompositeOperation = "destination-over";
        c.fillStyle = "white";
        c.fillRect(0, 0, el.width, el.height);
        const link = document.createElement("a");
        link.download = "board.png";
        link.href = el.toDataURL();
        link.click();
        return;
      }
      if (action === "+" || action === "−")
        return scale(action === "+" ? 1.2 : 1 / 1.2);
      if (!edit) return;
      if (action === "Undo" || action === "Redo")
        return send({ kind: action === "Undo" ? "undo" : "redo", id: uuid() });
      const item = objects(m.state.current).get(selected);
      if (!item) return alert("Select an object first.");
      const transform = { ...item.transform };
      if (action === "Rotate") transform.angle += 15;
      else
        transform.sx = transform.sy = Math.max(
          0.01,
          Math.min(100, transform.sx * (action === "Grow" ? 1.2 : 1 / 1.2)),
        );
      send({ kind: "move", id: uuid(), target: selected, transform });
    };
    function showPreview(id: string, shape: Shape | null) {
      if (shape) remote.set(id, { shape, until: Date.now() + 2500 });
      else remote.delete(id);
      schedule();
    }
    m.socket?.on("preview", showPreview);
    const expire = setInterval(() => {
      for (const [id, p] of remote)
        if (p.until < Date.now()) showPreview(id, null);
    }, 1000);
    const top = layers[2];
    top.onpointerdown = down;
    top.onpointermove = move;
    top.onpointerup = top.onpointercancel = up;
    top.onwheel = (e) => {
      e.preventDefault();
      scale(e.deltaY > 0 ? 0.9 : 1.1, e.offsetX, e.offsetY);
    };
    const resize = new ResizeObserver(([entry]) => {
      for (const el of layers) {
        el.width = entry.contentRect.width;
        el.height = entry.contentRect.height;
      }
      render();
    });
    resize.observe(top.parentElement!);
    function key(e: KeyboardEvent) {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "z" &&
        !(e.target instanceof HTMLInputElement)
      ) {
        e.preventDefault();
        controls.current(e.shiftKey ? "Redo" : "Undo");
      }
    }
    window.addEventListener("keydown", key);
    return () => {
      clearInterval(expire);
      m.socket?.off("preview", showPreview);
      resize.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", key);
      for (const img of images.values()) img.onload = null;
    };
  }, [edit]);
  return (
    <>
      <header className="p-2 justify-center">
        {edit && (
          <>
            {tools.map((t) => (
              <button
                key={t}
                aria-pressed={t === tool}
                onClick={() => useTools.setState({ tool: t })}
              >
                {t}
              </button>
            ))}
            <input
              className="!p-1 h-9 w-10"
              type="color"
              aria-label="Color"
              value={color}
              onChange={(e) => useTools.setState({ color: e.target.value })}
            />
            <input
              className="w-24"
              type="range"
              aria-label="Width"
              min={1}
              max={50}
              value={size}
              onChange={(e) => useTools.setState({ size: +e.target.value })}
            />
          </>
        )}
        {[
          ...(edit
            ? [
                "Undo",
                "Redo",
                ...(tool === "Select" ? ["Grow", "Shrink", "Rotate"] : []),
              ]
            : []),
          "−",
          "+",
          "PNG",
        ].map((a) => (
          <button key={a} onClick={() => controls.current(a)}>
            {a}
          </button>
        ))}
      </header>
      <div className="relative flex-1 bg-white overflow-hidden">
        <canvas ref={base} />
        <canvas ref={preview} />
        <canvas
          aria-label="Drawing area"
          className={edit && tool !== "Pan" ? "drawing-cursor" : "cursor-grab"}
          ref={pointers}
        />
      </div>
    </>
  );
}
