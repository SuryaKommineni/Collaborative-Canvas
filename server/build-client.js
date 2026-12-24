// The original Render service runs npm install as its build command.
if (process.env.RENDER === "true") {
  const { build } = await import("vite");
  await build();
}
