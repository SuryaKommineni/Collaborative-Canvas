import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import {
  apply,
  empty,
  type Change,
  type Command,
  type Point,
} from "../../shared/state";
export function useBoard(id: string) {
  const state = useRef(empty()),
    pending = useRef(new Map<string, Command>());
  const cursors = useRef(new Map<string, Point & { name: string }>());
  const [users, setUsers] = useState<{ id: string; name: string }[]>([]);
  const [status, statusSet] = useState("Connecting"),
    [role, setRole] = useState("");
  const [error, setError] = useState("");
  const [sessionEnded, setSessionEnded] = useState(false);
  const redraw = useRef<(change?: Change) => void>(() => {}),
    refreshPreview = useRef(() => {}),
    pointer = useRef(() => {});
  const [socket] = useState(() =>
    io({ auth: { board: id }, autoConnect: false, transports: ["websocket"] }),
  );
  const flush = useRef(() => {});
  useEffect(() => {
    let ready = false,
      busy = false,
      syncing = false,
      closed = false;
    // Only ordered events advance the confirmed board. An ack alone has no
    // sequence number and can arrive before the broadcast or after a retry.
    function confirm(e: Change) {
      if (!apply(state.current, e)) return false;
      pending.current.delete(e.id);
      return true;
    }
    function sync() {
      if (syncing || !socket.connected) return;
      syncing = true;
      socket
        .timeout(10000)
        .emit(
          "sync",
          state.current.seq,
          (
            err: Error,
            data: { events: Change[]; seq: number; role: string },
          ) => {
            syncing = false;
            if (closed || err || !socket.connected) return;
            for (const e of data.events) confirm(e);
            redraw.current();
            if (state.current.seq < data.seq) return sync();
            setRole(data.role);
            ready = true;
            flush.current();
          },
        );
    }
    flush.current = () => {
      if (!ready || busy) return;
      const cmd = pending.current.values().next().value;
      if (!cmd) {
        statusSet("Saved");
        return;
      }
      statusSet("Saving…");
      busy = true;
      socket.timeout(5000).emit("op", cmd, (err: Error, result: string) => {
        busy = false;
        if (closed) return;
        if (!pending.current.has(cmd.id)) {
          flush.current();
          return;
        }
        if (err || result === "retry") {
          setTimeout(() => {
            if (!closed) flush.current();
          }, 800);
          return;
        }
        if (result === "ok") {
          // Keep the preview during recovery. A timed-out sync is retried
          // by the normal reconnect timer rather than resending the edit.
          ready = false;
          sync();
          return;
        }
        pending.current.delete(cmd.id);
        setError("Edit rejected: " + result);
        refreshPreview.current();
        flush.current();
      });
    };
    function endSession() {
      ready = false;
      setRole("");
      setSessionEnded(true);
    }
    socket.on("connect", sync).on("connect_error", (e) => {
      if (e.message === "Access denied") endSession();
      else statusSet("Reconnecting…");
    });
    socket.on("disconnect", (reason) => {
      ready = false;
      if (reason === "io server disconnect") endSession();
      else statusSet("Offline · edits queued");
      cursors.current.clear();
      pointer.current();
      setUsers([]);
    });
    socket.on("users", (list) => {
      setUsers(list);
      for (const key of cursors.current.keys())
        if (!list.some((u: { id: string }) => u.id === key))
          cursors.current.delete(key);
      pointer.current();
    });
    socket.on("cursor", (p) => {
      cursors.current.set(p.id, p);
      pointer.current();
    });
    socket.on("change", (e: Change) => {
      if (confirm(e)) redraw.current(e);
      else if (e.seq > state.current.seq) sync();
    });
    const offline = () => {
      socket.disconnect();
      statusSet("Offline · edits queued");
    };
    const online = () => {
      socket.connect();
    };
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    if (navigator.onLine) online();
    else offline();
    const timer = setInterval(() => {
      if (!ready) sync();
      else socket.volatile.emit("version", state.current.seq);
    }, 4000);
    socket.on("stale", sync);
    const warn = (e: BeforeUnloadEvent) => {
      if (pending.current.size) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      closed = true;
      clearInterval(timer);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      window.removeEventListener("beforeunload", warn);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [socket]);
  function send(cmd: Command) {
    pending.current.set(cmd.id, cmd);
    if (cmd.kind === "draw") refreshPreview.current();
    flush.current();
  }
  return {
    sessionEnded,
    state,
    send,
    role,
    status,
    users,
    cursors,
    redraw,
    refreshPreview,
    pointer,
    socket,
    error,
    pending,
  };
}
