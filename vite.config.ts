import { defineConfig } from "vite";
import tailwind from "@tailwindcss/vite";
export default defineConfig(({ mode }) => ({
  root: "client",
  plugins: [tailwind()],
  base: mode === "standalone" ? "./" : "/",
  build:
    mode === "standalone"
      ? {
          outDir: "demo",
          emptyOutDir: true,
          rollupOptions: {
            input: "client/try.html",
            output: {
              entryFileNames: "demo.js",
              assetFileNames: "[name][extname]",
            },
          },
        }
      : { outDir: "../dist", emptyOutDir: true },
  server: {
    proxy: {
      "/api": "http://localhost:3000",
      "/socket.io": { target: "http://localhost:3000", ws: true },
    },
  },
}));
