import { parsePort, PROJECT_NAME } from "@repopulse/shared";
import { createApp } from "./app";

const port = parsePort(process.env.PORT, 8787);
const app = createApp();

const server = Bun.serve({
  port,
  fetch: app.fetch,
});

console.log(
  `[${PROJECT_NAME}] API listening on http://localhost:${server.port} (GET /health, POST /api/analyze, POST /api/score, POST /api/compare, GET /api/history/:owner/:repo)`,
);
