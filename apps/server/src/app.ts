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
  createHistoryStore,
  defaultHistoryDirectory,
  HistoryIdentifierError,
  HistoryQueryError,
  type HistoryStore,
} from "@repopulse/history";

const DEFAULT_MAX_BODY_BYTES = 16 * 1024;

export interface AnalyzeService {
  analyze(ref: RepositoryRef): Promise<RepositorySnapshotDTO>;
}

export interface ScoreService {
  score(ref: RepositoryRef): Promise<RepositoryIntelligenceReportDTO>;
}

export interface AppOptions {
  service?: AnalyzeService;
  scoreService?: ScoreService;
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
 *
 * Services are injectable so route behavior can be tested offline.
 */
export function createApp(options: AppOptions = {}): {
  fetch(request: Request): Promise<Response>;
} {
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  const service =
    options.service ??
    createGitHubIngestionFromEnv(options.env ?? process.env);
  const scoreService: ScoreService =
    options.scoreService ?? {
      score: async (ref) =>
        scoreRepository(
          await service.analyze(ref),
          scoringOptionsFromEnv(options.env ?? process.env),
        ),
    };

  // Persist history for normal server runs. When tests inject a service but no
  // store, avoid touching the real `data/` directory.
  const historyStore: HistoryStore | null =
    options.historyStore ??
    (options.service === undefined && options.scoreService === undefined
      ? createHistoryStore({
          directory: defaultHistoryDirectory(options.env ?? process.env),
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
        await historyStore.saveReport(report).catch(() => undefined);
      }
      return json(report);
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
                await store.saveReport(report).catch(() => undefined);
              },
            }
          : {}),
      });
      return json(comparison);
    } catch (error) {
      return mapServiceError(error);
    }
  }

  async function handleHistory(request: Request): Promise<Response> {
    if (request.method !== "GET") {
      return errorResponse(405, "method_not_allowed", "Use GET for this endpoint.", {
        headers: { Allow: "GET" },
      });
    }

    const url = new URL(request.url);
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

  return {
    async fetch(request: Request): Promise<Response> {
      const { pathname } = new URL(request.url);

      if (pathname === "/health") {
        return json({
          name: PROJECT_NAME,
          version: PROJECT_VERSION,
          phase: CURRENT_PHASE,
          status: "ok",
        });
      }

      if (pathname === "/api/analyze") {
        return handleAnalyze(request);
      }

      if (pathname === "/api/score") {
        return handleScore(request);
      }

      if (pathname === "/api/compare") {
        return handleCompare(request);
      }

      if (pathname === "/api/history" || pathname.startsWith("/api/history/")) {
        return handleHistory(request);
      }

      return json(
        {
          error: "not_found",
          message: `No route for ${request.method} ${pathname}`,
        },
        { status: 404 },
      );
    },
  };
}
