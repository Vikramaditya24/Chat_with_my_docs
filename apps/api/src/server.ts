import express from "express";
import { checkDatabase } from "./db.js";

const app = express();
const port = Number(process.env.PORT ?? 3001);

app.disable("x-powered-by");

app.get("/health", async (_request, response) => {
  response.set("Cache-Control", "no-store");
  try {
    await checkDatabase();
    response.json({ status: "ok", database: "ok" });
  } catch {
    response.status(503).json({ status: "unavailable", database: "unavailable" });
  }
});

app.listen(port, "0.0.0.0", () => {
  console.log(`Express listening on port ${port}`);
});
