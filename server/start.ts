import { createApp } from "./app";
const { http } = await createApp();
http.listen(Number(process.env.PORT || 3000), () =>
  console.log("Canvas listening on", http.address()),
);
