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

/**
 * Baseline security headers for the dev web shell and proxy responses.
 *
 * The CSP Report-Only document policy is added separately for HTML document
 * responses; see `CSP_REPORT_ONLY_POLICY` below.
 */
export function securityHeaders(): Record<string, string> {
  return {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  };
}

/**
 * Initial Content Security Policy, delivered in Report-Only mode on HTML
 * documents served by the development server.
 *
 * - Report-Only browsers report violations but do not block resources.
 * - `style-src 'unsafe-inline'` is intentional for this phase because the
 *   dashboard generates inline `style` attributes. Do not remove it until the
 *   style refactor is complete.
 * - `frame-ancestors` is not enforced in Report-Only mode; the existing
 *   `X-Frame-Options: DENY` header remains the active framing control.
 * - Production header delivery is out of scope; this server is
 *   development-only.
 */
export const CSP_REPORT_ONLY_POLICY =
  "default-src 'self'; script-src 'self'; script-src-attr 'none'; " +
  "style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'; " +
  "connect-src 'self'; worker-src 'none'; manifest-src 'self'; " +
  "frame-src 'none'; object-src 'none'; base-uri 'none'; " +
  "form-action 'self'; frame-ancestors 'none'";

/**
 * Exact MIME-essence check for HTML documents.
 *
 * Media type parameters are discarded, surrounding whitespace is trimmed, and
 * the type is compared case-insensitively against `text/html` exactly. Prefix
 * lookalikes such as `text/htmlsomething` or `text/html-malicious` are not
 * HTML documents, and a missing or empty Content-Type never matches.
 *
 * Exported so the MIME decision can be exercised directly; response wiring is
 * covered by the handler-level tests below.
 */
export function isHtmlDocumentContentType(
  contentType: string | null | undefined,
): boolean {
  const essence =
    (contentType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  return essence === "text/html";
}

export interface ProxyOptions {
  apiBase: string;
  timeoutMs?: number | undefined;
}

export interface WebFetchOptions extends ProxyOptions {
  webRoot?: string | undefined;
}

export interface WebServerOptions {
  port?: number | undefined;
  hostname?: string | undefined;
  apiBase?: string | undefined;
  timeoutMs?: number | undefined;
  webRoot?: string | undefined;
}

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1"]);

function normalizeHostname(name: string): string {
  const lower = name.trim().toLowerCase();
  if (lower.startsWith("[") && lower.endsWith("]")) {
    return lower.slice(1, -1);
  }
  return lower;
}

interface RequestAuthority {
  hostname: string;
  port: string;
}

type HostValidation =
  | { ok: true; authority: RequestAuthority }
  | { ok: false; response: Response };

/**
 * Parse a raw `Host` header into a normalized hostname and optional port.
 *
 * Returns `null` for missing, empty, duplicate (Bun exposes duplicates as
 * `"a, b"`), or syntactically malformed values. A syntactically valid but
 * disallowed hostname is handled separately so it can return 403 rather than
 * 400.
 */
function parseHostHeader(host: string): RequestAuthority | null {
  const trimmed = host.trim();
  if (trimmed === "" || trimmed.includes(",")) return null;
  if (/[\s/\\@?#%]/.test(trimmed)) return null;

  let hostname: string;
  let port = "";

  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    if (end === -1) return null;
    hostname = trimmed.slice(1, end).toLowerCase();
    if (!/^[0-9a-f:.]+$/i.test(hostname)) return null;
    const rest = trimmed.slice(end + 1);
    if (rest !== "") {
      if (!rest.startsWith(":")) return null;
      port = rest.slice(1);
      if (port === "" || !/^\d+$/.test(port)) return null;
    }
    try {
      new URL(`http://[${hostname}]/`);
    } catch {
      return null;
    }
  } else {
    const firstColon = trimmed.indexOf(":");
    const lastColon = trimmed.lastIndexOf(":");
    if (firstColon !== lastColon) return null;
    if (firstColon === -1) {
      hostname = trimmed.toLowerCase();
    } else {
      hostname = trimmed.slice(0, firstColon).toLowerCase();
      port = trimmed.slice(firstColon + 1);
      if (port === "" || !/^\d+$/.test(port)) return null;
    }
    if (hostname === "") return null;
    if (!/^[a-z0-9._-]+$/i.test(hostname)) return null;
  }

  if (port !== "") {
    const numeric = Number(port);
    if (!Number.isInteger(numeric) || numeric < 0 || numeric > 65535) {
      return null;
    }
  }

  return { hostname, port };
}

/**
 * Validate the dev-server request `Host` before any URL parsing, Origin
 * comparison, static handling, or proxying.
 *
 * The development proxy is loopback-only by design. It intentionally does not
 * consult `REPOPULSE_ALLOWED_HOSTS`; that could silently expose a development
 * server outside the local machine. A configured-host model would require an
 * explicit review before being added.
 */
function validateRequestHost(request: Request): HostValidation {
  const host = request.headers.get("host");
  if (host === null) {
    return {
      ok: false,
      response: jsonError(
        400,
        "invalid_host",
        "The request Host is missing or malformed.",
      ),
    };
  }

  const authority = parseHostHeader(host);
  if (authority === null) {
    return {
      ok: false,
      response: jsonError(
        400,
        "invalid_host",
        "The request Host is missing or malformed.",
      ),
    };
  }

  if (!LOOPBACK_HOSTNAMES.has(authority.hostname)) {
    return {
      ok: false,
      response: jsonError(
        403,
        "host_not_allowed",
        "The request Host is not allowed.",
      ),
    };
  }

  return { ok: true, authority };
}

interface RequestContext {
  url: URL;
  protocol: string;
  hostname: string;
  port: string;
  origin: string;
}

/**
 * Build the trusted request context from the validated Host authority. The
 * request origin used for Origin/Fetch Metadata comparisons is derived from
 * the validated Host, not from a potentially mismatched absolute URL.
 */
function buildRequestContext(
  request: Request,
  authority: RequestAuthority,
): RequestContext | null {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  const hostLiteral = authority.hostname.includes(":")
    ? `[${authority.hostname}]`
    : authority.hostname;
  const portSuffix = authority.port === "" ? "" : `:${authority.port}`;

  let authorityUrl: URL;
  try {
    authorityUrl = new URL(`${url.protocol}//${hostLiteral}${portSuffix}/`);
  } catch {
    return null;
  }

  return {
    url,
    protocol: url.protocol,
    hostname: normalizeHostname(authorityUrl.hostname),
    port: authorityUrl.port,
    origin: authorityUrl.origin,
  };
}

/**
 * Parse an `Origin` header without relying on normalized properties alone.
 *
 * A valid serialized Origin is scheme://host[:port] with no user information,
 * path, query, or fragment. URL parsing would silently discard userinfo and
 * path components, so those are rejected from the original value instead.
 */
function parseOriginHeader(origin: string): URL | null {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username !== "" || url.password !== "") return null;
  if (url.pathname !== "/" || url.search !== "" || url.hash !== "") return null;
  return url;
}

/**
 * Reject explicitly cross-origin browser requests on proxied routes.
 *
 * - `Sec-Fetch-Site: cross-site` is definitive browser evidence and is
 *   rejected for every proxied method, including GET.
 * - A supplied `Origin` must match the exact request origin. A narrow loopback
 *   alias is allowed only when scheme, hostname, and normalized port match.
 * - A missing `Origin` is treated as a non-browser caller (CLI) and allowed.
 */
function rejectCrossOrigin(
  request: Request,
  context: RequestContext,
): Response | null {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return jsonError(
      403,
      "cross_origin_rejected",
      "Cross-site requests are not allowed.",
    );
  }

  const origin = request.headers.get("origin");
  if (origin === null) return null;

  const originUrl = parseOriginHeader(origin);
  if (originUrl === null) {
    return jsonError(
      403,
      "cross_origin_rejected",
      "The request Origin is invalid.",
    );
  }

  if (originUrl.origin === context.origin) return null;

  const sameLoopback =
    originUrl.protocol === context.protocol &&
    LOOPBACK_HOSTNAMES.has(normalizeHostname(originUrl.hostname)) &&
    LOOPBACK_HOSTNAMES.has(context.hostname) &&
    originUrl.port === context.port;
  if (sameLoopback) return null;

  return jsonError(
    403,
    "cross_origin_rejected",
    "Cross-origin requests are not allowed for this endpoint.",
  );
}

function jsonError(status: number, code: string, message: string): Response {
  return Response.json(
    { error: code, message },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "application/json; charset=utf-8",
        ...securityHeaders(),
      },
    },
  );
}

function isInsideRoot(filePath: string, root: string): boolean {
  return filePath === root || filePath.startsWith(root + sep);
}

/**
 * Clone a response with the baseline security headers applied, preserving
 * status, body, and existing headers (content-type, cache-control, etc.).
 *
 * CSP is a document policy: the Report-Only policy is attached only to
 * responses that are actually HTML documents. JSON, JavaScript, CSS, images,
 * manifests, and plain-text error responses must not receive a misleading
 * document policy.
 */
async function withSecurityHeaders(response: Response): Promise<Response> {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(securityHeaders())) {
    headers.set(name, value);
  }
  if (isHtmlDocumentContentType(headers.get("content-type"))) {
    headers.set("Content-Security-Policy-Report-Only", CSP_REPORT_ONLY_POLICY);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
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

  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return jsonError(400, "invalid_request", "The request URL is malformed.");
  }

  let targetUrl: URL;
  try {
    targetUrl = new URL(url.pathname + url.search, options.apiBase);
  } catch {
    return jsonError(
      500,
      "internal_error",
      "The upstream API base URL is invalid.",
    );
  }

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
  for (const [name, value] of Object.entries(securityHeaders())) {
    responseHeaders.set(name, value);
  }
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
    try {
      const hostValidation = validateRequestHost(request);
      if (!hostValidation.ok) {
        return withSecurityHeaders(hostValidation.response);
      }

      const context = buildRequestContext(request, hostValidation.authority);
      if (context === null) {
        return withSecurityHeaders(
          jsonError(400, "invalid_request", "The request URL is malformed."),
        );
      }

      const { pathname } = context.url;

      if (pathname.startsWith("/api/") || pathname === "/health") {
        const originRejection = rejectCrossOrigin(request, context);
        if (originRejection !== null) {
          return withSecurityHeaders(originRejection);
        }
        return withSecurityHeaders(
          await proxyApiRequest(request, {
            apiBase: options.apiBase,
            timeoutMs: options.timeoutMs,
          }),
        );
      }

      let relativePath: string;
      try {
        relativePath = decodeURIComponent(
          pathname === "/" ? "index.html" : pathname.replace(/^\/+/, ""),
        );
      } catch {
        return withSecurityHeaders(
          new Response("Bad request", { status: 400 }),
        );
      }

      if (
        relativePath
          .split("/")
          .some((segment) => segment.startsWith("."))
      ) {
        return withSecurityHeaders(new Response("Not found", { status: 404 }));
      }

      const filePath = normalize(join(webRoot, relativePath));
      if (!isInsideRoot(filePath, webRoot)) {
        return withSecurityHeaders(new Response("Forbidden", { status: 403 }));
      }

      const file = Bun.file(filePath);
      if (!(await file.exists())) {
        return withSecurityHeaders(new Response("Not found", { status: 404 }));
      }

      if (filePath.endsWith(".ts")) {
        const result = await Bun.build({
          entrypoints: [filePath],
          target: "browser",
          format: "esm",
        });

        if (!result.success) {
          console.error(result.logs);
          return withSecurityHeaders(
            new Response("TypeScript build failed", { status: 500 }),
          );
        }

        const output = result.outputs[0];
        if (!output) {
          return withSecurityHeaders(
            new Response("TypeScript build produced no output", {
              status: 500,
            }),
          );
        }

        return withSecurityHeaders(
          new Response(output, {
            headers: {
              "Content-Type": "text/javascript; charset=utf-8",
              "Cache-Control": "no-store",
            },
          }),
        );
      }

      return withSecurityHeaders(
        new Response(file, { headers: { "Cache-Control": "no-store" } }),
      );
    } catch (error) {
      console.error(
        `[dev] unexpected request failure: ${
          error instanceof Error ? error.name : "unknown_error"
        }`,
      );
      return jsonError(
        500,
        "internal_error",
        "An unexpected server error occurred.",
      );
    }
  };
}

/**
 * Start the development web server.
 */
export function createWebServer(options: WebServerOptions = {}) {
  const port = options.port ?? parsePort(process.env.WEB_PORT, 3000);
  const webHostname =
    options.hostname !== undefined && options.hostname.trim() !== ""
      ? options.hostname.trim()
      : "localhost";
  const apiBase = options.apiBase ?? process.env.API_BASE_URL ?? DEFAULT_API_BASE;
  const timeoutMs =
    options.timeoutMs ??
    parseBoundedInt(
      process.env.API_PROXY_TIMEOUT_MS,
      DEFAULT_PROXY_TIMEOUT_MS,
      MIN_PROXY_TIMEOUT_MS,
      MAX_PROXY_TIMEOUT_MS,
    );

  if (!LOOPBACK_HOSTNAMES.has(normalizeHostname(webHostname))) {
    console.warn(
      `[${PROJECT_NAME}] WARNING: dev server bound to non-loopback hostname "${webHostname}". ` +
        "The development proxy is loopback-only by default and is not intended " +
        "for network exposure.",
    );
  }

  return Bun.serve({
    port,
    hostname: webHostname,
    fetch: createWebFetchHandler({
      apiBase,
      timeoutMs,
      webRoot: options.webRoot,
    }),
    error(error) {
      console.error(
        `[${PROJECT_NAME}] unhandled dev request error: ${
          error instanceof Error ? error.name : "unknown_error"
        }`,
      );
      return jsonError(
        500,
        "internal_error",
        "An unexpected server error occurred.",
      );
    },
  });
}

if (import.meta.main) {
  const server = createWebServer();
  const apiBase = process.env.API_BASE_URL ?? DEFAULT_API_BASE;
  console.log(
    `[${PROJECT_NAME}] Web dashboard running at http://localhost:${server.port} (preview, API proxy → ${apiBase})`,
  );
}
