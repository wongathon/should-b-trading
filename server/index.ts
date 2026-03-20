import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getDashboardData } from "./marketDataService.js";
import { TradingMode } from "../shared/types.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const candidateClientPaths = [
  path.resolve(__dirname, "../../client"),
  path.resolve(__dirname, "../dist/client"),
  path.resolve(__dirname, "../client"),
];
const clientDist = candidateClientPaths.find((candidatePath) =>
  fs.existsSync(candidatePath),
);
const app = express();
const port = Number(process.env.PORT ?? 8787);

app.get("/api/health", (_request, response) => {
  response.json({ ok: true, timestamp: new Date().toISOString() });
});

app.get("/api/dashboard", async (request, response) => {
  const mode = request.query.mode === "day" ? "day" : "swing";
  try {
    const data = await getDashboardData(mode as TradingMode);
    response.json(data);
  } catch (error) {
    response.status(500).json({
      error: error instanceof Error ? error.message : "Unexpected server error",
    });
  }
});

if (clientDist) {
  app.use(express.static(clientDist));

  app.get("*", (_request, response) => {
    response.sendFile(path.join(clientDist, "index.html"));
  });
}

app.listen(port, () => {
  console.log(
    `Should I Be Trading server listening on http://localhost:${port}`,
  );
});
