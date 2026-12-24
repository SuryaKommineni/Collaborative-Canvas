import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";

const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const click = (p: Page, name: string) => button(p, name).click();
const saved = (p: Page, role = "owner") =>
  expect(p.getByText(role + " · Saved")).toBeVisible();
const email = (name: string) => name + randomUUID() + "@example.org";
const password = "Sample9!" + randomUUID();
async function register(p: Page, name: string, address: string) {
  await p.goto("/");
  await click(p, "Create account");
  await p.getByPlaceholder("Display name").fill(name);
  await p.getByPlaceholder("Email").fill(address);
  await p.getByPlaceholder(/Password/).fill(password);
  await click(p, "Register");
  await expect(p.getByText("Your boards")).toBeVisible();
}
async function create(p: Page, title: string) {
  p.once("dialog", (d) => d.accept(title));
  await click(p, "+ New board");
  await saved(p);
}
async function shot(p: Page, name: string) {
  await test
    .info()
    .attach(name, { body: await p.screenshot(), contentType: "image/png" });
}
async function drag(p: Page, x: number, y: number, endX: number, endY: number) {
  const box = (await p.getByLabel("Drawing area").boundingBox())!;
  await p.mouse.move(box.x + x, box.y + y);
  await p.mouse.down();
  await p.mouse.move(box.x + endX, box.y + endY, { steps: 10 });
  await p.mouse.up();
}
const pixel = (p: Page, x: number, y: number) =>
  p
    .locator("canvas")
    .first()
    .evaluate(
      (el, [x, y]) =>
        Array.from(
          (el as HTMLCanvasElement).getContext("2d")!.getImageData(x, y, 1, 1)
            .data,
        ),
      [x, y],
    );
const ink = (p: Page, x: number, y: number, alpha = 255) =>
  expect
    .poll(async () => (await pixel(p, x, y))[3], {
      message: "Opacity at " + x + "," + y,
    })
    .toBe(alpha);
async function remove(p: Page, title: string) {
  p.once("dialog", (d) => d.accept());
  await p
    .locator("article")
    .filter({ hasText: title })
    .getByText("Delete")
    .click();
  await expect(p.getByRole("heading", { name: title })).toHaveCount(0);
}
test.setTimeout(90000);
test("Pending strokes stay visible until ordered sync, retry or rejection", async ({
  page: p,
}) => {
  let hold = false,
    retries = 0,
    reject = false;
  const delayed: (() => void)[] = [];
  const ids: string[] = [];
  await p.routeWebSocket("**/socket.io/**", (ws) => {
    const server = ws.connectToServer();
    server.onMessage((msg) => {
      if (hold && typeof msg === "string" && msg.startsWith('42["change"'))
        return;
      ws.send(msg);
    });
    ws.onMessage((msg) => {
      if (typeof msg === "string") {
        const match = msg.match(/^42(\d+)\["(op|sync)",/);
        if (match?.[2] === "sync" && hold) {
          delayed.push(() => server.send(msg));
          return;
        }
        if (match?.[2] === "op") {
          ids.push(JSON.parse(msg.slice(2 + match[1].length))[1].id);
          if (retries > 0) {
            retries--;
            ws.send("43" + match[1] + '["retry"]');
            return;
          }
          if (reject) {
            server.send("42" + match[1] + '["op",{}]');
            return;
          }
        }
      }
      server.send(msg);
    });
  });
  await register(p, "Jordan", email("latency"));
  await create(p, "Delayed confirmations");
  const preview = (x: number, y: number) =>
    p
      .locator("canvas")
      .nth(1)
      .evaluate(
        (el, [x, y]) =>
          (el as HTMLCanvasElement).getContext("2d")!.getImageData(x, y, 1, 1)
            .data[3],
        [x, y],
      );
  hold = true;
  await drag(p, 40, 50, 260, 50);
  await expect.poll(() => delayed.length).toBeGreaterThan(0);
  await ink(p, 120, 50, 0);
  await expect.poll(() => preview(120, 50)).toBe(255);
  await drag(p, 40, 100, 260, 100);
  await expect.poll(() => preview(120, 100)).toBe(255);
  await expect(p.getByText(/Saving/)).toBeVisible();
  await shot(p, "Two strokes while server history is delayed");
  hold = false;
  for (const release of delayed) release();
  await saved(p);
  await ink(p, 120, 50);
  await ink(p, 120, 100);
  await expect.poll(() => preview(120, 50)).toBe(0);
  expect(ids).toHaveLength(2);
  retries = 1;
  await drag(p, 40, 150, 260, 150);
  await expect.poll(() => preview(120, 150)).toBe(255);
  await ink(p, 120, 150);
  await saved(p);
  expect(ids[2]).toBe(ids[3]);
  await click(p, "Undo");
  await ink(p, 120, 150, 0);
  await ink(p, 120, 100);
  await p.context().setOffline(true);
  await expect(p.getByText(/Offline/)).toBeVisible();
  await drag(p, 40, 200, 260, 200);
  await click(p, "Erase");
  await drag(p, 120, 25, 120, 225);
  await expect(p.locator("canvas").first()).toBeHidden();
  await ink(p, 120, 50);
  for (const y of [50, 100, 200]) {
    await expect.poll(() => preview(120, y)).toBe(0);
    expect(await preview(80, y)).toBe(255);
  }
  await shot(p, "Offline eraser crossing confirmed and pending strokes");
  await p.context().setOffline(false);
  await saved(p);
  await expect(p.locator("canvas").first()).toBeVisible();
  await ink(p, 120, 50, 0);
  await ink(p, 120, 200, 0);
  await ink(p, 80, 200);
  await click(p, "Undo");
  await ink(p, 120, 50);
  await ink(p, 120, 200);
  reject = true;
  await drag(p, 120, 25, 120, 225);
  await expect(p.getByText(/Edit rejected/)).toBeVisible();
  await expect(p.locator("canvas").first()).toBeVisible();
  await ink(p, 120, 50);
  await ink(p, 120, 200);
  await p.reload();
  await saved(p);
  await ink(p, 120, 200);
  await ink(p, 120, 150, 0);
});
test("Phone: touch input, blocked clipboard and damaged image", async ({
  browser,
}) => {
  const p = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  try {
    const errors: string[] = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await register(p, "Sam", email("mobile"));
    await create(p, "Mobile ideas");
    await expect
      .poll(() => p.evaluate(() => document.documentElement.scrollWidth))
      .toBe(390);
    await button(p, "Note").tap();
    p.once("dialog", (d) => d.accept("Phone idea"));
    await p.getByLabel("Drawing area").tap({ position: { x: 50, y: 70 } });
    await ink(p, 100, 140);
    await button(p, "Undo").tap();
    await ink(p, 100, 140, 0);
    await button(p, "Redo").tap();
    await ink(p, 100, 140);
    await shot(p, "Mobile editor after touch input");
    await button(p, "Image").tap();
    const chooser = p.waitForEvent("filechooser");
    await p.getByLabel("Drawing area").tap({ position: { x: 55, y: 250 } });
    const warning = p.waitForEvent("dialog");
    await (
      await chooser
    ).setFiles({
      name: "broken.png",
      mimeType: "image/png",
      buffer: Buffer.from("broken"),
    });
    const dialog = await warning;
    expect(dialog.message()).toContain("Cannot open");
    await dialog.accept();
    const cdp = await p.context().newCDPSession(p);
    await cdp.send("Browser.setPermission", {
      permission: { name: "clipboard-write" },
      setting: "denied",
      origin: new URL(p.url()).origin,
      browserContextId: (await cdp.send("Target.getTargetInfo")).targetInfo
        .browserContextId,
    });
    await button(p, "Share").tap();
    await button(p, "Copy link").tap();
    await expect(p.getByRole("status")).toContainText("Copy blocked");
    await expect(p.locator("input[readonly]")).toHaveValue(p.url());
    await button(p, "Close").tap();
    await click(p, "← Boards");
    await remove(p, "Mobile ideas");
    expect(errors).toEqual([]);
  } finally {
    await p.close();
  }
});
test("Account, search, sort, reopen and confirmed deletion", async ({
  page: p,
}) => {
  const address = email("alex");
  await p.goto("/");
  await click(p, "Create account");
  await click(p, "Back to sign in");
  await expect(p.getByText("Welcome back")).toBeVisible();
  await register(p, "Alex", address);
  await click(p, "Sign out");
  await p.getByPlaceholder("Email").fill(address);
  await p.getByPlaceholder(/Password/).fill("incorrect-password");
  await click(p, "Sign in");
  await expect(p.getByRole("alert")).toContainText("Sign in with");
  await p.getByPlaceholder(/Password/).fill(password);
  await click(p, "Sign in");
  p.once("dialog", (d) => d.dismiss());
  await click(p, "+ New board");
  await expect(p.locator("article")).toHaveCount(0);
  for (const name of ["Alpha", "Zebra"]) {
    await create(p, name);
    await click(p, "← Boards");
  }
  const cards = p.locator("article h2");
  await expect(cards).toHaveText(["Zebra", "Alpha"]);
  await click(p, "Newest first ↓");
  await expect(cards).toHaveText(["Alpha", "Zebra"]);
  await click(p, "A–Z ↓");
  await expect(cards).toHaveText(["Zebra", "Alpha"]);
  await shot(p, "Saved boards");
  const search = p.getByPlaceholder("Search boards");
  await search.fill("ALP");
  await expect(cards).toHaveText(["Alpha"]);
  await p.getByText("Alpha", { exact: true }).click();
  await saved(p);
  await click(p, "← Boards");
  p.once("dialog", (d) => d.dismiss());
  await button(p, "Delete").first().click();
  await expect(cards).toHaveCount(2);
  await remove(p, "Zebra");
  await expect(cards).toHaveText(["Alpha"]);
  await remove(p, "Alpha");
  await expect(cards).toHaveCount(0);
});

test("Drawing tools, object transforms, pan, zoom, image and PNG download", async ({
  page: p,
}) => {
  await register(p, "Maya", email("artist"));
  await create(p, "Design review");
  await test.step("Change pen color and width; erase part, undo and redo", async () => {
    await click(p, "Pen");
    await p.getByLabel("Color").fill("#047857");
    await p.getByLabel("Width").press("Home");
    for (let i = 0; i < 7; i++) await p.getByLabel("Width").press("ArrowRight");
    await drag(p, 50, 60, 250, 60);
    await expect.poll(() => pixel(p, 90, 63)).toEqual([4, 120, 87, 255]);
    await click(p, "Erase");
    await drag(p, 140, 40, 140, 80);
    await ink(p, 140, 60, 0);
    await click(p, "Undo");
    await ink(p, 140, 60);
    await click(p, "Redo");
    await ink(p, 140, 60, 0);
  });
  await test.step("Line, box and ellipse produce distinct outlines", async () => {
    await click(p, "Line");
    await drag(p, 50, 100, 250, 100);
    await ink(p, 120, 100);
    await click(p, "Box");
    await drag(p, 60, 150, 200, 230);
    await ink(p, 120, 150);
    await ink(p, 120, 190, 0);
    await click(p, "Ellipse");
    await drag(p, 400, 150, 560, 230);
    await ink(p, 480, 150);
    await ink(p, 400, 150, 0);
  });
  await test.step("Select and move a box, grow it, shrink it and rotate it", async () => {
    await click(p, "Select");
    await drag(p, 120, 180, 160, 230);
    await ink(p, 120, 150, 0);
    await ink(p, 160, 200);
    await click(p, "Grow");
    await ink(p, 268, 230);
    await click(p, "Shrink");
    await ink(p, 268, 230, 0);
    await click(p, "Rotate");
    await ink(p, 177, 221);
    await ink(p, 177, 200, 0);
  });
  await test.step("Insert text, note and an actual PNG from disk", async () => {
    await click(p, "Text");
    p.once("dialog", (d) => d.accept("Checkout flow"));
    await p.getByLabel("Drawing area").click({ position: { x: 400, y: 50 } });
    await expect
      .poll(() =>
        p
          .locator("canvas")
          .first()
          .evaluate((c) =>
            (c as HTMLCanvasElement)
              .getContext("2d")!
              .getImageData(400, 50, 190, 45)
              .data.some((v) => v > 0),
          ),
      )
      .toBe(true);
    await click(p, "Note");
    p.once("dialog", (d) => d.accept("Review copy"));
    await p.getByLabel("Drawing area").click({ position: { x: 400, y: 300 } });
    await expect.poll(() => pixel(p, 440, 360)).toEqual([255, 236, 152, 255]);
    await click(p, "Image");
    const chooser = p.waitForEvent("filechooser");
    await p.getByLabel("Drawing area").click({ position: { x: 720, y: 120 } });
    await (await chooser).setFiles("docs/dashboard.png");
    await ink(p, 800, 170);
    await saved(p);
    await p.reload();
    await saved(p);
    await ink(p, 800, 170);
    await ink(p, 177, 221);
  });
  await test.step("Pan, zoom both ways and export the viewport", async () => {
    await click(p, "Pan");
    await drag(p, 350, 270, 400, 310);
    await ink(p, 90, 60, 0);
    await ink(p, 140, 100);
    await click(p, "+");
    await ink(p, 140, 100, 0);
    await click(p, "−");
    await ink(p, 140, 100);
    await shot(p, "Reopened drawing with imported image");
    const download = p.waitForEvent("download");
    await click(p, "PNG");
    const file = await download;
    expect(file.suggestedFilename()).toBe("board.png");
    const bytes = await readFile(await file.path());
    expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    const box = (await p.getByLabel("Drawing area").boundingBox())!;
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([
      box.width,
      box.height,
    ]);
    await test.info().attach("Downloaded board.png", {
      body: bytes,
      contentType: "image/png",
    });
  });
  await click(p, "← Boards");
  await remove(p, "Design review");
});

test("Private link, live collaboration, personal undo, viewer and removal", async ({
  browser,
  page: p,
}) => {
  const guest = await browser.newPage(),
    viewer = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
  const editorEmail = email("editor"),
    viewerEmail = email("viewer");
  try {
    await register(guest, "Kai", editorEmail);
    await register(viewer, "Lea", viewerEmail);
    await register(p, "Nina", email("owner"));
    await create(p, "Team sketch");
    const url = p.url();
    await guest.goto(url);
    await expect(guest.getByText(/Board unavailable/)).toBeVisible();
    await guest.getByText("Back to boards").click();
    await expect(guest.getByText("Your boards")).toBeVisible();
    await p.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await p.bringToFront();
    await click(p, "Share");
    await click(p, "Copy link");
    await expect(p.getByRole("status")).toHaveText("Link copied");
    expect(await p.evaluate(() => navigator.clipboard.readText())).toBe(url);
    const grant = async (address: string, role: string) => {
      await p.getByPlaceholder("Registered email").fill(address);
      await p.getByRole("combobox").selectOption(role);
      const response = p.waitForResponse((r) => r.request().method() === "PUT");
      await click(p, "Update access");
      return (await response).status();
    };
    expect(await grant(email("missing"), "editor")).toBe(400);
    await expect(p.getByRole("status")).toContainText("registered account");
    expect(await grant(editorEmail, "editor")).toBe(200);
    expect(await grant(viewerEmail, "viewer")).toBe(200);
    await click(p, "Close");
    await guest.goto(url);
    await viewer.goto(url);
    await saved(guest, "editor");
    await saved(viewer, "viewer");
    await expect(button(viewer, "Pen")).toHaveCount(0);
    await expect(button(viewer, "Undo")).toHaveCount(0);
    await click(viewer, "Share");
    await expect(button(viewer, "Update access")).toHaveCount(0);
    await click(viewer, "Close");
    await expect(p.locator("header").first()).toContainText("Kai");
    await expect(p.getByLabel("Drawing area")).toHaveCSS(
      "cursor",
      /url\(.+\) 16 16, crosshair/,
    );
    await drag(p, 50, 90, 260, 90);
    await ink(guest, 100, 90);
    await expect
      .poll(() =>
        guest.getByLabel("Drawing area").evaluate((el) => {
          const canvas = el as HTMLCanvasElement;
          const pixels = canvas
            .getContext("2d")!
            .getImageData(0, 0, canvas.width, canvas.height).data;
          for (let i = 0; i < pixels.length; i += 4) {
            if (
              pixels[i + 3] === 255 &&
              pixels[i] + pixels[i + 1] + pixels[i + 2] === 0
            )
              return true;
          }
          return false;
        }),
      )
      .toBe(true);
    await ink(viewer, 100, 90);
    await click(guest, "Box");
    await drag(guest, 60, 180, 280, 260);
    await ink(p, 120, 180);
    await ink(viewer, 120, 180);
    await shot(viewer, "Phone viewer");
    await shot(p, "Two authors and one viewer");
    await click(p, "Undo");
    await ink(guest, 100, 90, 0);
    await ink(guest, 120, 180);
    await click(p, "Redo");
    await ink(viewer, 100, 90);
    await click(p, "Share");
    expect(await grant(editorEmail, "viewer")).toBe(200);
    await expect(guest.getByText(/Session changed/)).toBeVisible();
    await expect(button(guest, "Pen")).toHaveCount(0);
    await expect(guest.getByLabel("Drawing area")).toHaveCount(0);
    await click(guest, "Reload board");
    await saved(guest, "viewer");
    await expect(button(guest, "Pen")).toHaveCount(0);
    expect(await grant(editorEmail, "remove")).toBe(200);
    await expect(guest.getByText(/Session changed/)).toBeVisible();
    await click(guest, "Reload board");
    await expect(guest.getByText(/Board unavailable/)).toBeVisible();
    await click(p, "Close");
    await click(p, "← Boards");
    await remove(p, "Team sketch");
    await expect(viewer.getByText(/Session changed/)).toBeVisible();
    await click(viewer, "Reload board");
    await expect(viewer.getByText(/Board unavailable/)).toBeVisible();
  } finally {
    await guest.close();
    await viewer.close();
  }
});
