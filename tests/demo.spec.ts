import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const standalone = "http://localhost:3211/try.html";
const demoLabel = "Try Demo — No registration required";
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const alpha = (p: Page, x: number, y: number) =>
  p
    .locator("canvas")
    .first()
    .evaluate(
      (el, [x, y]) =>
        (el as HTMLCanvasElement).getContext("2d")!.getImageData(x, y, 1, 1)
          .data[3],
      [x, y],
    );

test("The sign-in screen can open a demo without waiting for the API", async ({
  page,
}) => {
  let requests = 0;
  await page.route("**/api/**", async (route) => {
    requests++;
    await route.abort();
  });
  await page.goto("/");
  await expect(button(page, "Sign in")).toBeVisible();
  await expect(button(page, "Create account")).toBeVisible();
  await button(page, demoLabel).click();
  await expect(page.getByText("Private demo")).toBeVisible();
  await button(page, "Exit demo").click();
  await expect(button(page, demoLabel)).toBeVisible();
  const before = requests;
  await page.goto("/?direct=1#demo");
  await expect(page.getByLabel("Drawing area")).toBeVisible();
  expect(requests).toBe(before);
});

test("Static demo works offline and keeps each tab's drawings private", async ({
  page: p,
  context,
}) => {
  test.setTimeout(60000);
  const network: string[] = [];
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (
      url.origin !== new URL(standalone).origin ||
      url.pathname.startsWith("/api/")
    ) {
      network.push(url.href);
      return route.abort();
    }
    return route.continue();
  });
  await context.routeWebSocket("**/*", (ws) => {
    network.push(ws.url());
    ws.close();
  });
  const other = await context.newPage();
  await other.goto(standalone + "#demo");
  await expect(other.getByLabel("Drawing area")).toBeVisible();
  await p.goto(standalone);
  await expect(button(p, demoLabel)).toBeVisible();
  await context.setOffline(true);
  await button(p, demoLabel).click();
  await expect(button(p, "Share")).toHaveCount(0);
  const area = p.getByLabel("Drawing area");
  const b = (await area.boundingBox())!;
  async function draw(tool: string, y: number) {
    await button(p, tool).click();
    await p.mouse.move(b.x + 40, b.y + y);
    await p.mouse.down();
    await p.mouse.move(b.x + 200, b.y + y + (tool === "Box" ? 70 : 0), {
      steps: 6,
    });
    await p.mouse.up();
    await expect.poll(() => alpha(p, 90, y)).toBe(255);
  }
  await draw("Pen", 60);
  await draw("Box", 130);
  await button(p, "Undo").click();
  expect(await alpha(p, 90, 130)).toBe(0);
  await button(p, "Redo").click();
  expect(await alpha(p, 90, 130)).toBe(255);
  await button(p, "Text").click();
  p.once("dialog", (d) => d.accept("Private sketch"));
  await area.click({ position: { x: 320, y: 60 } });
  expect(
    await p
      .locator("canvas")
      .first()
      .evaluate((el) =>
        (el as HTMLCanvasElement)
          .getContext("2d")!
          .getImageData(320, 60, 170, 40)
          .data.some((v) => v > 0),
      ),
  ).toBe(true);
  await button(p, "Image").click();
  const chooser = p.waitForEvent("filechooser");
  await area.click({ position: { x: 320, y: 130 } });
  await (await chooser).setFiles("docs/dashboard.png");
  await expect.poll(() => alpha(p, 360, 170)).toBe(255);
  const download = p.waitForEvent("download");
  await button(p, "PNG").click();
  const png = await readFile(await (await download).path());
  expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  await test
    .info()
    .attach("Offline demo", {
      body: await p.screenshot(),
      contentType: "image/png",
    });
  expect(await alpha(other, 90, 60)).toBe(0);
  p.once("dialog", (d) => d.dismiss());
  await button(p, "Exit demo").click();
  expect(await alpha(p, 90, 60)).toBe(255);
  p.once("dialog", (d) => d.accept());
  await button(p, "Exit demo").click();
  await button(p, demoLabel).click();
  await expect(area).toBeVisible();
  expect(await alpha(p, 90, 60)).toBe(0);
  expect(network).toEqual([]);
});
