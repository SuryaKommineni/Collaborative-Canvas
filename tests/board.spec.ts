import { test, expect } from "@playwright/test";
test("create, draw, reopen, undo and redo", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Create account").click();
  await page.getByPlaceholder("Display name").fill("Tester");
  await page
    .getByPlaceholder("Email")
    .fill("test" + Date.now() + "@example.org");
  await page.getByPlaceholder(/Password/).fill("test-password");
  await page.getByText("Register").click();
  page.once("dialog", (d) => d.accept("Sketch"));
  await page.getByText("+ New board").click();
  await expect(page.getByText(/owner · Saved/)).toBeVisible();
  const area = page.getByLabel("Drawing area");
  const box = (await area.boundingBox())!;
  await page.mouse.move(box.x + 50, box.y + 50);
  await page.mouse.down();
  await page.mouse.move(box.x + 150, box.y + 50, { steps: 10 });
  await page.mouse.up();
  const pixel = () =>
    page
      .locator("canvas")
      .first()
      .evaluate(
        (el) =>
          (el as HTMLCanvasElement)
            .getContext("2d")!
            .getImageData(100, 50, 1, 1).data[3],
      );
  await expect.poll(pixel).toBe(255);
  await page.reload();
  await expect.poll(pixel).toBe(255);
  await page.getByText("Undo").click();
  await expect.poll(pixel).toBe(0);
  await page.getByText("Redo").click();
  await expect.poll(pixel).toBe(255);
  await page.context().setOffline(true);
  await expect(page.getByText(/Offline/)).toBeVisible();
  await page.getByText("Undo").click();
  await page.context().setOffline(false);
  await expect.poll(pixel, { timeout: 15000 }).toBe(0);
  await expect(page.getByText(/owner · Saved/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/owner · Saved/)).toBeVisible();
  expect(await pixel()).toBe(0);
});
