import {
  CURRENT_PHASE,
  HISTORY_DEFAULT_LIMIT,
  HISTORY_MAX_LIMIT,
  HISTORY_SCHEMA_VERSION,
  PROJECT_NAME,
  PROJECT_VERSION,
  type RepositoryHistoryQueryDTO,
  type RepositoryHistoryResponseDTO,
  type RepositoryIntelligenceReportDTO,
  type RepositorySnapshotDTO,
} from "@repopulse/shared";
import {
  scoreRepository,
  scoringOptionsFromEnv,
} from "@repopulse/scoring";
import {
  createGitHubIngestionFromEnv,
  GitHubAuthError,
  GitHubError,
  GitHubForbiddenError,
  GitHubInvalidDataError,
  GitHubInvalidResponseError,
  GitHubNetworkError,
  GitHubNotFoundError,
  GitHubRateLimitError,
  GitHubResponseTooLargeError,
  GitHubServerError,
  GitHubTimeoutError,
  GitHubUnprocessableError,
  parseRepositoryInput,
  RepositoryInputError,
  type RepositoryRef,
} from "@repopulse/github";
import {
  compareRepositories,
  validateComparisonRepositories,
} from "@repopulse/comparison";
import {
  computeRepositoryTrends,
  createHistoryStore,
  defaultHistoryDirectory,
  HistoryIdentifierError,
  HistoryQueryError,
  type HistoryStore,
} from "@repopulse/history";
import {
  createGitHubDependencyServiceFromEnv,
  type DependencyService,
} from "./dependency-service";

export {
  GitHubDependencyService,
  createGitHubDependencyService,
  createGitHubDependencyServiceFromEnv,
  type DependencyService,
  type GitHubDependencyServiceFactoryOverrides,
  type GitHubDependencyServiceOptions,
} from "./dependency-service";

const DEFAULT_MAX_BODY_BYTES = 16 * 1024;

/**
 * Baseline security headers for all API responses.
 *
 * The API serves JSON, so it intentionally does not attach the web shell's
 * document CSP. The development web server attaches a
 * `Content-Security-Policy-Report-Only` policy to HTML documents only.
 * Production CSP delivery remains unconfigured and out of scope; no CSP
 * enforcement is claimed.
 */
export function securityHeaders(): Record<string, string> {
  return {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  };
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

/** Validate the request `Host` before any URL parsing or route handling. */
function validateRequestHost(
  request: Request,
  allowed: ReadonlySet<string>,
): HostValidation {
  const host = request.headers.get("host");
  if (host === null) {
    return {
      ok: false,
      response: errorResponse(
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
      response: errorResponse(
        400,
        "invalid_host",
        "The request Host is missing or malformed.",
      ),
    };
  }

  if (!allowed.has(authority.hostname)) {
    return {
      ok: false,
      response: errorResponse(
        403,
        "host_not_allowed",
        "The request Host is not allowed.",
      ),
    };
  }

  return { ok: true, authority };
}

/** Allowed Host names: loopback plus comma-separated `REPOPULSE_ALLOWED_HOSTS`. */
function allowedHostnames(
  env: Readonly<Record<string, string | undefined>>,
): Set<string> {
  const allowed = new Set(LOOPBACK_HOSTNAMES);
  const configured = env.REPOPULSE_ALLOWED_HOSTS;
  if (typeof configured === "string") {
    for (const entry of configured.split(",")) {
      const name = normalizeHostname(entry);
      if (name !== "") allowed.add(name);
    }
  }
  return allowed;
}

interface RequestContext {
  url: URL;
  protocol: string;
  hostname: string;
  port: string;
  origin: string;
}

/**
 * Build the trusted request context from the validated Host authority.
 *
 * The request origin used for Origin/Fetch Metadata comparisons is derived
 * from the validated Host, not from a potentially mismatched absolute URL.
 * Returns `null` when the request target is not a parseable HTTP(S) URL.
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
 * Reject an explicitly cross-origin browser request.
 *
 * - `Sec-Fetch-Site: cross-site` is definitive browser evidence and is
 *   rejected for every route and method, including GET.
 * - A supplied `Origin` must match the exact request origin. A narrow loopback
 *   alias is allowed only when scheme, hostname, and normalized port match.
 * - A missing `Origin` is treated as a non-browser caller (CLI/proxy) and is
 *   allowed, but never assumed trusted.
 */
function rejectCrossOrigin(
  request: Request,
  context: RequestContext,
): Response | null {
  const secFetchSite = request.headers.get("sec-fetch-site");
  if (secFetchSite === "cross-site") {
    return errorResponse(
      403,
      "cross_origin_rejected",
      "Cross-site requests are not allowed.",
    );
  }

  const origin = request.headers.get("origin");
  if (origin === null) return null;

  const originUrl = parseOriginHeader(origin);
  if (originUrl === null) {
    return errorResponse(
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

  return errorResponse(
    403,
    "cross_origin_rejected",
    "Cross-origin requests are not allowed for this endpoint.",
  );
}

/** Require `application/json`, allowing parameters such as `; charset=utf-8`. */
function isJsonContentType(request: Request): boolean {
  const header = request.headers.get("content-type");
  if (header === null) return false;
  const mediaType = header.split(";")[0]?.trim().toLowerCase();
  return mediaType === "application/json";
}

export interface AnalyzeService {
  analyze(ref: RepositoryRef): Promise<RepositorySnapshotDTO>;
}

export interface ScoreService {
  score(ref: RepositoryRef): Promise<RepositoryIntelligenceReportDTO>;
}

export interface AppOptions {
  service?: AnalyzeService;
  scoreService?: ScoreService;
  dependencyService?: DependencyService;
  /** Explicit store; when omitted, default-run persistence is used. */
  historyStore?: HistoryStore;
  maxBodyBytes?: number;
  env?: Readonly<Record<string, string | undefined>>;
}

interface JsonOptions {
  status?: number;
  headers?: Record<string, string>;
}

interface ServiceErrorDescriptor {
  status: number;
  code: string;
  message: string;
  details?: unknown;
  headers?: Record<string, string>;
}

function json(body: unknown, options: JsonOptions = {}): Response {
  return Response.json(body, {
    status: options.status ?? 200,
    headers: {
      "Cache-Control": "no-store",
      ...securityHeaders(),
      ...options.headers,
    },
  });
}

function errorResponse(
  status: number,
  code: string,
  message: string,
  extra: { details?: unknown; headers?: Record<string, string> } = {},
): Response {
  const body: Record<string, unknown> = { error: code, message };
  if (extra.details !== undefined) body.details = extra.details;
  const headers: Record<string, string> = {};
  if (extra.headers !== undefined) Object.assign(headers, extra.headers);
  return json(body, { status, headers });
}

class BodyTooLargeError extends Error {
  readonly limit: number;

  constructor(limit: number) {
    super(`Request body exceeds ${limit} bytes.`);
    this.name = "BodyTooLargeError";
    this.limit = limit;
  }
}

async function readBodyLimited(
  request: Request,
  limit: number,
): Promise<string> {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > limit) {
      throw new BodyTooLargeError(limit);
    }
  }

  if (request.body === null) return "";

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw new BodyTooLargeError(limit);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(combined);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Map any service failure to a safe status/code/message descriptor.
 *
 * Shared by single-repository routes (which render a Response) and comparison
 * items (which embed `{ code, message }`).
 */
function describeServiceError(error: unknown): ServiceErrorDescriptor {
  if (error instanceof RepositoryInputError) {
    return {
      status: 400,
      code: "invalid_repository",
      message: error.message,
      details: { reason: error.code },
    };
  }
  if (error instanceof GitHubNotFoundError) {
    return {
      status: 404,
      code: "repository_not_found",
      message: "The repository was not found or is not publicly accessible.",
    };
  }
  if (error instanceof GitHubAuthError) {
    return {
      status: 502,
      code: "github_authentication_failed",
      message: "The server could not authenticate with GitHub.",
    };
  }
  if (error instanceof GitHubRateLimitError) {
    const headers: Record<string, string> = {};
    if (
      error.retryAfterSeconds !== null &&
      error.retryAfterSeconds >= 0
    ) {
      headers["Retry-After"] = String(error.retryAfterSeconds);
    }
    return {
      status: 429,
      code: "github_rate_limited",
      message: "GitHub rate limit reached. Try again later.",
      headers,
      details: {
        retryAfterSeconds: error.retryAfterSeconds,
        resetAt: error.resetAt,
      },
    };
  }
  if (error instanceof GitHubTimeoutError) {
    return {
      status: 504,
      code: "github_timeout",
      message: "The GitHub request timed out. Try again later.",
    };
  }
  if (error instanceof GitHubUnprocessableError) {
    return {
      status: 422,
      code: "github_validation_failed",
      message: "GitHub could not process this repository request.",
    };
  }
  if (error instanceof GitHubForbiddenError) {
    return {
      status: 502,
      code: "github_forbidden",
      message: "The server is not permitted to access this repository.",
    };
  }
  if (error instanceof GitHubServerError) {
    return {
      status: 502,
      code: "github_upstream_error",
      message: "GitHub returned a server error. Try again later.",
    };
  }
  if (error instanceof GitHubNetworkError) {
    return {
      status: 502,
      code: "github_unreachable",
      message: "The server could not reach GitHub.",
    };
  }
  if (
    error instanceof GitHubResponseTooLargeError ||
    error instanceof GitHubInvalidResponseError ||
    error instanceof GitHubInvalidDataError
  ) {
    return {
      status: 502,
      code: "github_invalid_response",
      message: "GitHub returned a response that could not be processed safely.",
    };
  }
  if (error instanceof GitHubError) {
    return {
      status: 502,
      code: "github_upstream_error",
      message: "The GitHub request could not be completed.",
    };
  }
  return {
    status: 500,
    code: "internal_error",
    message: "An unexpected server error occurred.",
  };
}

function mapServiceError(error: unknown): Response {
  const descriptor = describeServiceError(error);
  return errorResponse(descriptor.status, descriptor.code, descriptor.message, {
    ...(descriptor.details !== undefined
      ? { details: descriptor.details }
      : {}),
    ...(descriptor.headers !== undefined
      ? { headers: descriptor.headers }
      : {}),
  });
}

function parseHistoryQuery(
  url: URL,
): { ok: true; query: RepositoryHistoryQueryDTO } | { ok: false; response: Response } {
  const query: RepositoryHistoryQueryDTO = {};
  const params = url.searchParams;

  const limit = params.get("limit");
  if (limit !== null) {
    if (!/^\d+$/.test(limit)) {
      return {
        ok: false,
        response: errorResponse(
          400,
          "invalid_query",
          "limit must be a positive integer.",
        ),
      };
    }
    const parsed = Number(limit);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > HISTORY_MAX_LIMIT) {
      return {
        ok: false,
        response: errorResponse(
          400,
          "invalid_query",
          `limit must be between 1 and ${HISTORY_MAX_LIMIT}.`,
        ),
      };
    }
    query.limit = parsed;
  }

  const from = params.get("from");
  if (from !== null) {
    if (!Number.isFinite(Date.parse(from))) {
      return {
        ok: false,
        response: errorResponse(
          400,
          "invalid_query",
          "from must be a valid ISO date.",
        ),
      };
    }
    query.from = from;
  }

  const to = params.get("to");
  if (to !== null) {
    if (!Number.isFinite(Date.parse(to))) {
      return {
        ok: false,
        response: errorResponse(
          400,
          "invalid_query",
          "to must be a valid ISO date.",
        ),
      };
    }
    query.to = to;
  }

  if (
    query.from !== undefined &&
    query.to !== undefined &&
    Date.parse(query.from) > Date.parse(query.to)
  ) {
    return {
      ok: false,
      response: errorResponse(
        400,
        "invalid_query",
        "from must be earlier than to.",
      ),
    };
  }

  return { ok: true, query };
}

function parseHistoryPath(
  pathname: string,
): { ok: true; fullName: string } | { ok: false; response: Response } {
  const prefix = "/api/history/";
  const rest = pathname.slice(prefix.length);
  const segments = rest.split("/");

  if (segments.length !== 2 || segments.some((segment) => segment.length === 0)) {
    return {
      ok: false,
      response: errorResponse(
        404,
        "not_found",
        `No route for GET ${pathname}`,
      ),
    };
  }

  let owner: string;
  let name: string;
  try {
    owner = decodeURIComponent(segments[0] ?? "");
    name = decodeURIComponent(segments[1] ?? "");
  } catch {
    return {
      ok: false,
      response: errorResponse(
        400,
        "invalid_repository",
        "Repository identifier could not be decoded.",
      ),
    };
  }

  try {
    const ref = parseRepositoryInput(`${owner}/${name}`);
    return { ok: true, fullName: ref.fullName };
  } catch (error) {
    return { ok: false, response: mapServiceError(error) };
  }
}

function parseTrendsPath(
  pathname: string,
): { ok: true; fullName: string } | { ok: false; response: Response } {
  const prefix = "/api/trends/";
  const rest = pathname.slice(prefix.length);
  const segments = rest.split("/");

  if (segments.length !== 2 || segments.some((segment) => segment.length === 0)) {
    return {
      ok: false,
      response: errorResponse(
        404,
        "not_found",
        `No route for GET ${pathname}`,
      ),
    };
  }

  let owner: string;
  let name: string;
  try {
    owner = decodeURIComponent(segments[0] ?? "");
    name = decodeURIComponent(segments[1] ?? "");
  } catch {
    return {
      ok: false,
      response: errorResponse(
        400,
        "invalid_repository",
        "Repository identifier could not be decoded.",
      ),
    };
  }

  try {
    const ref = parseRepositoryInput(`${owner}/${name}`);
    return { ok: true, fullName: ref.fullName };
  } catch (error) {
    return { ok: false, response: mapServiceError(error) };
  }
}

function emptyHistoryResponse(
  fullName: string,
  query: RepositoryHistoryQueryDTO,
): RepositoryHistoryResponseDTO {
  return {
    schemaVersion: HISTORY_SCHEMA_VERSION,
    repository: { fullName, htmlUrl: null },
    records: [],
    total: 0,
    limit: query.limit ?? HISTORY_DEFAULT_LIMIT,
    from: query.from ?? null,
    to: query.to ?? null,
    warnings: [],
  };
}

/**
 * Build the HTTP request handler for the RepoPulse API.
 *
 * Routes:
 * - GET /health
 * - POST /api/analyze
 * - POST /api/score (also records score history when persistence is enabled)
 * - POST /api/compare
 * - GET /api/history/:owner/:repo
 * - POST /api/dependencies
 *
 * Services are injectable so route behavior can be tested offline.
 */
export function createApp(options: AppOptions = {}): {
  fetch(request: Request): Promise<Response>;
} {
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  const env = options.env ?? process.env;
  const allowedHosts = allowedHostnames(env);
  const service =
    options.service ??
    createGitHubIngestionFromEnv(env);
  const scoreService: ScoreService =
    options.scoreService ?? {
      score: async (ref) =>
        scoreRepository(
          await service.analyze(ref),
          scoringOptionsFromEnv(env),
        ),
    };
  const dependencyService: DependencyService =
    options.dependencyService ??
    createGitHubDependencyServiceFromEnv(env);

  // Persist history for normal server runs. When tests inject a service but no
  // store, avoid touching the real `data/` directory.
  const historyStore: HistoryStore | null =
    options.historyStore ??
    (options.service === undefined &&
    options.scoreService === undefined &&
    options.dependencyService === undefined
      ? createHistoryStore({
          directory: defaultHistoryDirectory(env),
        })
      : null);

  type ParsedRequest =
    | { ok: true; ref: RepositoryRef }
    | { ok: false; response: Response };

  async function parseRepositoryRequest(
    request: Request,
  ): Promise<ParsedRequest> {
    if (request.method !== "POST") {
      return {
        ok: false,
        response: errorResponse(
          405,
          "method_not_allowed",
          "Use POST for this endpoint.",
          { headers: { Allow: "POST" } },
        ),
      };
    }

    if (!isJsonContentType(request)) {
      return {
        ok: false,
        response: errorResponse(
          415,
          "unsupported_media_type",
          'Request body must use "application/json".',
        ),
      };
    }

    let text: string;
    try {
      text = await readBodyLimited(request, maxBodyBytes);
    } catch (error) {
      if (error instanceof BodyTooLargeError) {
        return {
          ok: false,
          response: errorResponse(
            413,
            "payload_too_large",
            `Request body must not exceed ${maxBodyBytes} bytes.`,
          ),
        };
      }
      return {
        ok: false,
        response: errorResponse(
          400,
          "invalid_request",
          "Could not read the request body.",
        ),
      };
    }

    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return {
        ok: false,
        response: errorResponse(
          400,
          "invalid_json",
          "Request body must be valid JSON.",
        ),
      };
    }

    if (!isRecord(body) || typeof body.repository !== "string") {
      return {
        ok: false,
        response: errorResponse(
          400,
          "invalid_request",
          'Request body must contain a "repository" string.',
        ),
      };
    }

    try {
      return { ok: true, ref: parseRepositoryInput(body.repository) };
    } catch (error) {
      return { ok: false, response: mapServiceError(error) };
    }
  }

  async function handleAnalyze(request: Request): Promise<Response> {
    const parsed = await parseRepositoryRequest(request);
    if (!parsed.ok) return parsed.response;

    try {
      const snapshot = await service.analyze(parsed.ref);
      return json(snapshot);
    } catch (error) {
      return mapServiceError(error);
    }
  }

  async function handleScore(request: Request): Promise<Response> {
    const parsed = await parseRepositoryRequest(request);
    if (!parsed.ok) return parsed.response;

    try {
      const report = await scoreService.score(parsed.ref);
      if (historyStore !== null) {
        await historyStore.saveReport(report).catch((error) => {
          const repoId = report.repository.fullName;
          const code = error instanceof Error ? error.name : "unknown_error";
          console.warn(`[history] failed to persist score for ${repoId}: ${code}`);
        });
      }
      return json(report);
    } catch (error) {
      return mapServiceError(error);
    }
  }

  async function handleDependencies(request: Request): Promise<Response> {
    const parsed = await parseRepositoryRequest(request);
    if (!parsed.ok) return parsed.response;

    try {
      const dependencies = await dependencyService.collect(parsed.ref);
      return json(dependencies);
    } catch (error) {
      return mapServiceError(error);
    }
  }

  async function handleCompare(request: Request): Promise<Response> {
    if (request.method !== "POST") {
      return errorResponse(405, "method_not_allowed", "Use POST for this endpoint.", {
        headers: { Allow: "POST" },
      });
    }

    if (!isJsonContentType(request)) {
      return errorResponse(
        415,
        "unsupported_media_type",
        'Request body must use "application/json".',
      );
    }

    let text: string;
    try {
      text = await readBodyLimited(request, maxBodyBytes);
    } catch (error) {
      if (error instanceof BodyTooLargeError) {
        return errorResponse(
          413,
          "payload_too_large",
          `Request body must not exceed ${maxBodyBytes} bytes.`,
        );
      }
      return errorResponse(
        400,
        "invalid_request",
        "Could not read the request body.",
      );
    }

    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return errorResponse(
        400,
        "invalid_json",
        "Request body must be valid JSON.",
      );
    }

    if (!isRecord(body) || !("repositories" in body)) {
      return errorResponse(
        400,
        "invalid_request",
        'Request body must contain a "repositories" array.',
      );
    }

    const validation = validateComparisonRepositories(body.repositories);
    if (!validation.ok || validation.error !== null) {
      const error = validation.error ?? {
        code: "invalid_request" as const,
        message: "Invalid comparison request.",
      };
      return errorResponse(400, error.code, error.message, {
        ...(error.details !== undefined ? { details: error.details } : {}),
      });
    }

    // Validation guarantees every entry is a string.
    const repositories = (body.repositories as unknown[]).filter(
      (entry): entry is string => typeof entry === "string",
    );
    const store = historyStore;

    try {
      const comparison = await compareRepositories(repositories, {
        score: (ref) => scoreService.score(ref),
        mapError: (error) => {
          const descriptor = describeServiceError(error);
          return { code: descriptor.code, message: descriptor.message };
        },
        ...(store !== null
          ? {
              onReport: async (
                report: RepositoryIntelligenceReportDTO,
              ): Promise<void> => {
                await store.saveReport(report).catch((error) => {
                  const repoId = report.repository.fullName;
                  const code = error instanceof Error ? error.name : "unknown_error";
                  console.warn(`[history] failed to persist score for ${repoId}: ${code}`);
                });
              },
            }
          : {}),
      });
      return json(comparison);
    } catch (error) {
      return mapServiceError(error);
    }
  }

  async function handleHistory(
    request: Request,
    context: RequestContext,
  ): Promise<Response> {
    if (request.method !== "GET") {
      return errorResponse(405, "method_not_allowed", "Use GET for this endpoint.", {
        headers: { Allow: "GET" },
      });
    }

    const url = context.url;
    const parsedPath = parseHistoryPath(url.pathname);
    if (!parsedPath.ok) return parsedPath.response;

    const parsedQuery = parseHistoryQuery(url);
    if (!parsedQuery.ok) return parsedQuery.response;

    try {
      const response =
        historyStore !== null
          ? await historyStore.list(parsedPath.fullName, parsedQuery.query)
          : emptyHistoryResponse(parsedPath.fullName, parsedQuery.query);
      return json(response);
    } catch (error) {
      if (error instanceof HistoryQueryError) {
        return errorResponse(400, "invalid_query", error.message);
      }
      if (error instanceof HistoryIdentifierError) {
        return errorResponse(400, "invalid_repository", error.message);
      }
      return errorResponse(
        500,
        "internal_error",
        "An unexpected server error occurred.",
      );
    }
  }

  async function handleTrends(
    request: Request,
    context: RequestContext,
  ): Promise<Response> {
    if (request.method !== "GET") {
      return errorResponse(405, "method_not_allowed", "Use GET for this endpoint.", {
        headers: { Allow: "GET" },
      });
    }
    const url = context.url;
    const parsedPath = parseTrendsPath(url.pathname);
    if (!parsedPath.ok) return parsedPath.response;

    try {
      if (historyStore === null) {
        const trends = computeRepositoryTrends(parsedPath.fullName, null, [], new Date().toISOString(), [
          "History storage is not configured on this server.",
        ]);
        return json(trends);
      }
      const history = await historyStore.list(parsedPath.fullName, { limit: HISTORY_MAX_LIMIT });
      const trends = computeRepositoryTrends(
        history.repository.fullName,
        history.repository.htmlUrl,
        history.records,
        new Date().toISOString(),
        history.warnings,
      );
      return json(trends);
    } catch (error) {
      if (error instanceof HistoryIdentifierError) {
        return errorResponse(400, "invalid_repository", error.message);
      }
      if (error instanceof HistoryQueryError) {
        return errorResponse(400, "invalid_query", error.message);
      }
      return errorResponse(500, "internal_error", "An unexpected server error occurred.");
    }
  }

  return {
    async fetch(request: Request): Promise<Response> {
      try {
        const hostValidation = validateRequestHost(request, allowedHosts);
        if (!hostValidation.ok) return hostValidation.response;

        const context = buildRequestContext(
          request,
          hostValidation.authority,
        );
        if (context === null) {
          return errorResponse(
            400,
            "invalid_request",
            "The request URL is malformed.",
          );
        }

        const originRejection = rejectCrossOrigin(request, context);
        if (originRejection !== null) return originRejection;

        const { pathname } = context.url;

        if (pathname === "/health") {
          return json({
            name: PROJECT_NAME,
            version: PROJECT_VERSION,
            phase: CURRENT_PHASE,
            status: "ok",
          });
        }

        if (pathname === "/api/analyze") {
          return await handleAnalyze(request);
        }

        if (pathname === "/api/score") {
          return await handleScore(request);
        }

        if (pathname === "/api/dependencies") {
          return await handleDependencies(request);
        }

        if (pathname === "/api/compare") {
          return await handleCompare(request);
        }

        if (
          pathname === "/api/history" ||
          pathname.startsWith("/api/history/")
        ) {
          return await handleHistory(request, context);
        }

        if (pathname.startsWith("/api/trends/")) {
          return await handleTrends(request, context);
        }

        return json(
          {
            error: "not_found",
            message: `No route for ${request.method} ${pathname}`,
          },
          { status: 404 },
        );
      } catch (error) {
        console.error(
          `[server] unexpected request failure: ${
            error instanceof Error ? error.name : "unknown_error"
          }`,
        );
        return errorResponse(
          500,
          "internal_error",
          "An unexpected server error occurred.",
        );
      }
    },
  };
}
