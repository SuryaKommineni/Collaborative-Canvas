import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Demo, DemoButton } from "./Demo";
import "./style.css";

const service = "https://collaborative-canvas-abbg.onrender.com/";

function Landing() {
  const [demo, setDemo] = useState(location.hash === "#demo");
  if (demo)
    return (
      <Demo
        exit={() => {
          history.replaceState(null, "", location.pathname);
          setDemo(false);
        }}
      />
    );
  return (
    <main className="login">
      <section className="panel grid gap-4 w-[min(400px,94vw)]">
        <strong className="flex items-center gap-2">
          <i>✳</i> Collaborative Canvas
        </strong>
        <h1>Welcome back</h1>
        <button className="primary" onClick={() => location.assign(service)}>
          Sign in
        </button>
        <button onClick={() => location.assign(service + "#register")}>
          Create account
        </button>
        <DemoButton start={() => setDemo(true)} />
        <small>
          Demo drawings stay in this tab. Sign in to save and share boards.
        </small>
      </section>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Landing />);
