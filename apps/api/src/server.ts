import { createApp } from "./app.js";

const port = Number(process.env.PORT ?? 3001);
const publicOrigin = new URL(process.env.AUTH_PUBLIC_ORIGIN ?? "http://localhost:3000");
const app = createApp(process.env.SESSION_SECRET, publicOrigin);

app.listen(port, process.env.API_HOST ?? "0.0.0.0", () => {
  console.log(`Express listening on port ${port}`);
});
