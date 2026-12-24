import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  testMatch: "*.spec.ts",
  use: {
    baseURL: "http://localhost:3210",
    channel: process.platform === "win32" ? "msedge" : undefined,
  },
  webServer: [
    {
      command: "npm start",
      env: { PORT: "3210", DB_PATH: ":memory:" },
      url: "http://localhost:3210",
    },
    {
      command:
        "npm run build:demo && vite preview --outDir demo --port 3211 --strictPort",
      url: "http://localhost:3211/try.html",
    },
  ],
});
