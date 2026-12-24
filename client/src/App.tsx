import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Canvas } from "./Canvas";
import { Demo, DemoButton } from "./Demo";
import { useBoard } from "./useBoard";
import "./style.css";
type Listing = { id: string; title: string; updated: number; role: string };
type Home = { user: { name: string }; boards: Listing[] };
async function api(path: string, method = "GET", body?: unknown) {
  const res = await fetch("/api/" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok)
    throw Error(
      (
        {
          401: "Sign in with your email and password.",
          409: "Email already registered.",
          403: "Owner access required.",
          400: "Check your input. Invitations require a registered account.",
          429: "Too many requests. Try again later.",
        } as Record<number, string>
      )[res.status] || "Request failed",
    );
  return res.json();
}
function Login({
  startDemo,
  unavailable,
}: {
  startDemo: () => void;
  unavailable: boolean;
}) {
  const [register, toggle] = useState(location.hash === "#register"),
    [error, set] = useState("");
  return (
    <main className="login">
      <form
        className="panel grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api(
              register ? "register" : "login",
              "POST",
              Object.fromEntries(new FormData(e.currentTarget)),
            );
            if (location.hash === "#register")
              history.replaceState(null, "", location.pathname);
            location.reload();
          } catch (e) {
            set((e as Error).message);
          }
        }}
      >
        <Brand />
        <h1>{register ? "Create account" : "Welcome back"}</h1>
        {register && (
          <input
            required
            name="name"
            placeholder="Display name"
            maxLength={40}
          />
        )}
        <input required type="email" name="email" placeholder="Email" />
        <input
          required
          type="password"
          name="password"
          minLength={8}
          placeholder="Password · 8+ characters"
        />
        <button className="primary">{register ? "Register" : "Sign in"}</button>
        <button
          type="button"
          onClick={() => {
            toggle(!register);
            set("");
          }}
        >
          {register ? "Back to sign in" : "Create account"}
        </button>
        <DemoButton start={startDemo} />
        <span role="alert">
          {error ||
            (unavailable
              ? "Account service unavailable. You can still try the demo."
              : "")}
        </span>
      </form>
    </main>
  );
}
function Brand() {
  return (
    <strong className="flex items-center gap-2">
      <i>✳</i> Collaborative Canvas
    </strong>
  );
}
function Dashboard({ home }: { home: Home }) {
  const [q, search] = useState(""),
    [alpha, sort] = useState(false);
  return (
    <main className="max-w-5xl mx-auto p-6">
      <header>
        <Brand />
        <span className="ml-auto">{home.user.name}</span>
        <button
          onClick={async () => {
            await api("logout", "POST");
            location.reload();
          }}
        >
          Sign out
        </button>
      </header>
      <h1 className="mt-16 mb-6">Your boards</h1>
      <header>
        <input
          placeholder="Search boards"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        <button onClick={() => sort(!alpha)}>
          {alpha ? "A–Z" : "Newest first"} ↓
        </button>
        <button
          className="primary ml-auto"
          onClick={async () => {
            const title = prompt("Board title", "Untitled board");
            if (title?.trim())
              try {
                location.hash = await api("boards", "POST", { title });
              } catch (e) {
                alert(e);
              }
          }}
        >
          + New board
        </button>
      </header>
      <section className="grid gap-4 mt-6 sm:grid-cols-2 lg:grid-cols-3">
        {home.boards
          .filter((b) => b.title.toLowerCase().includes(q.toLowerCase()))
          .sort((a, b) =>
            alpha ? a.title.localeCompare(b.title) : b.updated - a.updated,
          )
          .map((b) => (
            <article className="panel" key={b.id}>
              <a href={"#" + b.id}>
                <div className="preview">✳</div>
                <h2 className="font-bold break-words mt-4">{b.title}</h2>
              </a>
              <header>
                <small>
                  {b.role} · {new Date(b.updated).toLocaleDateString()}
                </small>
                {b.role === "owner" && (
                  <button
                    className="ml-auto"
                    onClick={async () => {
                      if (confirm("Permanently delete this board?")) {
                        await api("boards/" + b.id, "DELETE");
                        location.reload();
                      }
                    }}
                  >
                    Delete
                  </button>
                )}
              </header>
            </article>
          ))}
      </section>
      {!home.boards.length && (
        <p className="mt-8">
          Create your first board or ask an owner to invite your email.
        </p>
      )}
    </main>
  );
}
function Share({ board, close }: { board: Listing; close: () => void }) {
  const [msg, set] = useState("");
  return (
    <div className="fixed inset-0 z-20 bg-black/30 grid place-items-center">
      <form
        role="dialog"
        aria-label="Share board"
        className="panel grid gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api(
              "boards/" + board.id,
              "PUT",
              Object.fromEntries(new FormData(e.currentTarget)),
            );
            set("Access updated. Share the link with your collaborator.");
          } catch (e) {
            set((e as Error).message);
          }
        }}
      >
        <header>
          <b>Share board</b>
          <button type="button" className="ml-auto" onClick={close}>
            Close
          </button>
        </header>
        <input
          readOnly
          value={location.href}
          onFocus={(e) => e.target.select()}
        />
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(location.href);
              set("Link copied");
            } catch {
              set("Copy blocked. Select the link above and copy it manually.");
            }
          }}
        >
          Copy link
        </button>
        <small>Only invited accounts can open this link.</small>
        {board.role === "owner" && (
          <>
            <input
              name="email"
              type="email"
              required
              placeholder="Registered email"
            />
            <select name="role">
              <option>viewer</option>
              <option>editor</option>
              <option>remove</option>
            </select>
            <button className="primary">Update access</button>
          </>
        )}
        <span role="status">{msg}</span>
      </form>
    </div>
  );
}
function Whiteboard({ board }: { board: Listing }) {
  const model = useBoard(board.id),
    [share, set] = useState(false);
  if (model.sessionEnded)
    return (
      <main className="login">
        <section className="panel grid gap-4">
          <h1>Session changed</h1>
          <p>Reload to check whether you still have access to this board.</p>
          {model.pending.current.size > 0 && (
            <p role="alert">Reloading will discard unsaved edits.</p>
          )}
          <button className="primary" onClick={() => location.reload()}>
            Reload board
          </button>
        </section>
      </main>
    );
  return (
    <main className="flex flex-col h-dvh">
      <header className="bg-white p-3 border-b border-slate-200">
        <button
          onClick={() => {
            if (
              !model.pending.current.size ||
              confirm("Leave and discard unsaved changes?")
            )
              location.hash = "";
          }}
        >
          ← Boards
        </button>
        <b className="truncate max-w-48">{board.title}</b>
        <small>
          {model.role} · {model.status} {model.error}
        </small>
        <span className="ml-auto text-sm truncate max-w-48">
          {model.users.map((u) => u.name).join(", ")}
        </span>
        <button className="primary" onClick={() => set(true)}>
          Share
        </button>
      </header>
      <Canvas model={model} />
      {share && <Share board={board} close={() => set(false)} />}
    </main>
  );
}
function App() {
  const [demo, setDemo] = useState(location.hash === "#demo");
  const [home, set] = useState<Home | null>(),
    [error, fail] = useState(false);
  useEffect(() => {
    if (demo) return;
    let active = true;
    api("boards")
      .then((data) => {
        if (active) set(data);
      })
      .catch((e) => {
        if (active) e.message.startsWith("Sign in") ? set(null) : fail(true);
      });
    return () => {
      active = false;
    };
  }, [demo]);
  if (demo)
    return (
      <Demo
        exit={() => {
          if (location.hash === "#demo")
            history.replaceState(null, "", location.pathname);
          setDemo(false);
        }}
      />
    );
  if (!home)
    return <Login startDemo={() => setDemo(true)} unavailable={error} />;
  const id = location.hash === "#register" ? "" : location.hash.slice(1),
    board = home.boards.find((b) => b.id === id);
  if (id && !board)
    return (
      <main className="p-8">
        Board unavailable for this account. <a href="/">Back to boards</a>
      </main>
    );
  return board ? <Whiteboard board={board} /> : <Dashboard home={home} />;
}
window.onhashchange = () => location.reload();
createRoot(document.getElementById("root")!).render(<App />);
