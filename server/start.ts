import { createApp } from "./app";
import { randomBytes } from "node:crypto";

if (process.env.RENDER === "true") {
  process.env.NODE_ENV = "production";
  process.env.ORIGIN ||= process.env.RENDER_EXTERNAL_URL;
  if (!process.env.JWT_SECRET && !process.env.REDIS_URL) {
    console.warn("Single-instance demo: sessions will expire on restart.");
    process.env.JWT_SECRET = randomBytes(32).toString("hex");
  }
}
const { http } = await createApp();
http.listen(Number(process.env.PORT || 3000), () =>
  console.log("Canvas listening on", http.address()),
);
