import { join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  parseBoundedInt,
  parsePort,
  PROJECT_NAME,
} from "@repopulse/shared";

/**
 * Minimal development-only static server for the web shell with API proxy.
 *
 * - Serves files from apps/web only (path traversal is rejected).
 * - Transpiles requested .ts entrypoints in memory with Bun.build.
 * - Proxies /api/* and /health to the API server (same-origin for browser).
 * - Adds a bounded upstream timeout and structured JSON proxy errors.
 * - Not a production server and not a PWA service worker.
 */
const WEB_ROOT = normalize(
  fileURLToPath(new URL("..", import.meta.url)),
).replace(/[\\/]+$/, "");

const DEFAULT_API_BASE = "http://localhost:8787";
const DEFAULT_PROXY_TIMEOUT_MS = 15000;
const MIN_PROXY_TIMEOUT_MS = 100;
const MAX_PROXY_TIMEOUT_MS = 120000;

export interface ProxyOptions {
  apiBase: string;
  timeoutMs?: number | undefined;
}

export interface WebFetchOptions extends ProxyOptions {
  webRoot?: string | undefined;
}

export interface WebServerOptions {
  port?: number | undefined;
  apiBase?: string | undefined;
  timeoutMs?: number | undefined;
  webRoot?: string | undefined;
}

function jsonError(status: number, code: string, message: string): Response {
  return Response.json(
    { error: code, message },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "application/json; charset=utf-8",
      },
    },
  );
}

function isInsideRoot(filePath: string, root: string): boolean {
  return filePath === root || filePath.startsWith(root + sep);
}

/**
 * Proxy one `/api/*` or `/health` request to the upstream API.
 *
 * Only `content-type` and `accept` are forwarded. Browser cookies and
 * authorization headers are intentionally dropped. Upstream connection
 * failures and timeouts become structured JSON errors so the dashboard never
 * receives a large HTML error page.
 */
export async function proxyApiRequest(
  request: Request,
  options: ProxyOptions,
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_PROXY_TIMEOUT_MS;
  const url = new URL(request.url);
  const targetUrl = new URL(url.pathname + url.search, options.apiBase);

  const headers: Record<string, string> = {};
  const contentType = request.headers.get("content-type");
  if (contentType !== null) headers["content-type"] = contentType;
  const accept = request.headers.get("accept");
  if (accept !== null) headers["accept"] = accept;

  const init: RequestInit = {
    method: request.method,
    headers,
    redirect: "manual",
  };

  if (request.method !== "GET" && request.method !== "HEAD") {
    try {
      init.body = await request.arrayBuffer();
    } catch {
      return jsonError(400, "invalid_request", "Could not read the request body.");
    }
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  let response: Response;
  let body: ArrayBuffer;
  try {
    response = await fetch(targetUrl.toString(), {
      ...init,
      signal: controller.signal,
    });

    const upstreamType = (response.headers.get("content-type") ?? "").toLowerCase();
    if (!upstreamType.includes("json")) {
      await response.body?.cancel();
      return jsonError(
        502,
        "upstream_invalid_response",
        "The upstream API returned an invalid response.",
      );
    }

    // Read the body while the timeout is still armed so a stalled upstream
    // cannot hold the proxy open indefinitely.
    body = await response.arrayBuffer();
  } catch {
    if (timedOut) {
      return jsonError(504, "upstream_timeout", "The upstream API timed out.");
    }
    return jsonError(
      502,
      "upstream_unavailable",
      "The upstream API is unavailable.",
    );
  } finally {
    clearTimeout(timer);
  }

  const responseHeaders = new Headers();
  responseHeaders.set("content-type", response.headers.get("content-type") ?? "application/json");
  responseHeaders.set("cache-control", "no-store");
  const retryAfter = response.headers.get("retry-after");
  if (retryAfter !== null) responseHeaders.set("retry-after", retryAfter);

  return new Response(body, {
    status: response.status,
    headers: responseHeaders,
  });
}

/**
 * Build the full request handler (static files + proxy) without starting a
 * listener. Exported so proxy behavior can be tested offline.
 */
export function createWebFetchHandler(
  options: WebFetchOptions,
): (request: Request) => Promise<Response> {
  const webRoot = options.webRoot ?? WEB_ROOT;

  return async function fetchHandler(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (pathname.startsWith("/api/") || pathname === "/health") {
      return proxyApiRequest(request, {
        apiBase: options.apiBase,
        timeoutMs: options.timeoutMs,
      });
    }

    let relativePath: string;
    try {
      relativePath = decodeURIComponent(
        pathname === "/" ? "index.html" : pathname.replace(/^\/+/, ""),
      );
    } catch {
      return new Response("Bad request", { status: 400 });
    }

    if (relativePath.split("/").some((segment) => segment.startsWith("."))) {
      return new Response("Not found", { status: 404 });
    }

    const filePath = normalize(join(webRoot, relativePath));
    if (!isInsideRoot(filePath, webRoot)) {
      return new Response("Forbidden", { status: 403 });
    }

    const file = Bun.file(filePath);
    if (!(await file.exists())) {
      return new Response("Not found", { status: 404 });
    }

    if (filePath.endsWith(".ts")) {
      const result = await Bun.build({
        entrypoints: [filePath],
        target: "browser",
        format: "esm",
      });

      if (!result.success) {
        console.error(result.logs);
        return new Response("TypeScript build failed", { status: 500 });
      }

      const output = result.outputs[0];
      if (!output) {
        return new Response("TypeScript build produced no output", {
          status: 500,
        });
      }

      return new Response(output, {
        headers: {
          "Content-Type": "text/javascript; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }

    return new Response(file, { headers: { "Cache-Control": "no-store" } });
  };
}

/**
 * Start the development web server.
 */
export function createWebServer(options: WebServerOptions = {}) {
  const port = options.port ?? parsePort(process.env.WEB_PORT, 3000);
  const apiBase = options.apiBase ?? process.env.API_BASE_URL ?? DEFAULT_API_BASE;
  const timeoutMs =
    options.timeoutMs ??
    parseBoundedInt(
      process.env.API_PROXY_TIMEOUT_MS,
      DEFAULT_PROXY_TIMEOUT_MS,
      MIN_PROXY_TIMEOUT_MS,
      MAX_PROXY_TIMEOUT_MS,
    );

  return Bun.serve({
    port,
    fetch: createWebFetchHandler({
      apiBase,
      timeoutMs,
      webRoot: options.webRoot,
    }),
  });
}

if (import.meta.main) {
  const server = createWebServer();
  const apiBase = process.env.API_BASE_URL ?? DEFAULT_API_BASE;
  console.log(
    `[${PROJECT_NAME}] Web dashboard running at http://localhost:${server.port} (preview, API proxy → ${apiBase})`,
  );
}
