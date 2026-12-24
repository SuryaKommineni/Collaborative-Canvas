import { useRef } from "react";
import { apply, empty, type Change, type Command } from "../../shared/state";
import { Canvas } from "./Canvas";

export function DemoButton({ start }: { start: () => void }) {
  return (
    <button className="demo-button" type="button" onClick={start}>
      Try Demo — No registration required
    </button>
  );
}

export function Demo({ exit }: { exit: () => void }) {
  // One reducer per mount. No session, transport or persistent browser storage.
  const state = useRef(empty());
  const redraw = useRef<(change?: Change) => void>(() => {});
  const pending = useRef(new Map<string, Command>());
  const cursors = useRef(new Map());
  const pointer = useRef(() => {});
  const refreshPreview = useRef(() => {});
  function send(command: Command) {
    const event = { ...command, user: "demo", seq: state.current.seq + 1 };
    if (apply(state.current, event)) redraw.current(event);
  }
  return (
    <main className="flex flex-col h-dvh">
      <header className="bg-white p-3 border-b border-slate-200">
        <b>Private demo</b>
        <small>
          Temporary board · Download PNG before leaving or refreshing.
        </small>
        <button
          className="ml-auto"
          onClick={() => {
            if (
              !state.current.seq ||
              confirm(
                "Discard this temporary board? Download a PNG first to keep a copy.",
              )
            )
              exit();
          }}
        >
          Exit demo
        </button>
      </header>
      <Canvas
        model={{
          role: "editor",
          state,
          send,
          redraw,
          pending,
          cursors,
          pointer,
          refreshPreview,
        }}
      />
    </main>
  );
}
