// @vitest-environment jsdom
import { expect, it } from "vitest";
import { io } from "socket.io-client";
import { render, screen, fireEvent } from "@testing-library/react";
import { Canvas } from "../client/src/Canvas";
import type { useBoard } from "../client/src/useBoard";
it("exposes drawing controls only to writers", () => {
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
    value: () => ({}),
  });
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
    unobserve() {}
  };
  const model = {
    socket: io({ autoConnect: false }),
    role: "viewer",
    redraw: {},
    refreshPreview: {},
    pointer: {},
  } as ReturnType<typeof useBoard>;
  const view = render(<Canvas model={model} />);
  expect(screen.queryByText("Pen")).toBeNull();
  view.rerender(<Canvas model={{ ...model, role: "editor" }} />);
  fireEvent.click(screen.getByText("Select"));
  expect(screen.getByText("Rotate")).toBeTruthy();
});
