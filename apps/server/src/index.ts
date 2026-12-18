import { parsePort, PROJECT_NAME } from "@repopulse/shared";
import { createApp, securityHeaders } from "./app";

const port = parsePort(process.env.PORT, 8787);

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1"]);

// Bind explicitly to a local-only hostname. Never silently widen to 0.0.0.0.
// A deployment that intentionally needs another interface must opt in via
// REPOPULSE_HOST and must also add it to REPOPULSE_ALLOWED_HOSTS.
const hostname =
  process.env.REPOPULSE_HOST !== undefined &&
  process.env.REPOPULSE_HOST.trim() !== ""
    ? process.env.REPOPULSE_HOST.trim()
    : "localhost";

const normalizedHostname = hostname.toLowerCase().replace(/^\[|\]$/g, "");
if (!LOOPBACK_HOSTNAMES.has(normalizedHostname)) {
  console.warn(
    `[${PROJECT_NAME}] WARNING: API bound to non-loopback hostname "${hostname}". ` +
      "This can expose an unauthenticated API to the network. The Host allowlist " +
      "is not authentication or a network access control. Use NODE_ENV=production " +
      "and external network controls, or bind to localhost.",
  );
}

const app = createApp();

const server = Bun.serve({
  port,
  hostname,
  fetch: app.fetch,
  error(error) {
    console.error(
      `[${PROJECT_NAME}] unhandled request error: ${
        error instanceof Error ? error.name : "unknown_error"
      }`,
    );
    return Response.json(
      {
        error: "internal_error",
        message: "An unexpected server error occurred.",
      },
      {
        status: 500,
        headers: {
          "Cache-Control": "no-store",
          ...securityHeaders(),
        },
      },
    );
  },
});

console.log(
  `[${PROJECT_NAME}] API listening on http://${hostname}:${server.port} (GET /health, POST /api/analyze, POST /api/score, POST /api/compare, GET /api/history/:owner/:repo, POST /api/dependencies)`,
);
