import type {
  DependencyIntelligenceDTO,
  RepositoryComparisonDTO,
  RepositoryHistoryQueryDTO,
  RepositoryHistoryResponseDTO,
  RepositoryIntelligenceReportDTO,
  RepositorySnapshotDTO,
  RepositoryTrendsDTO,
} from "@repopulse/shared";
import {
  isDependencyIntelligenceDTO,
  isHealthResponse,
  isRecord,
  isRepositoryComparisonDTO,
  isRepositoryHistoryResponseDTO,
  isRepositoryIntelligenceReportDTO,
  isRepositorySnapshotDTO,
  isRepositoryTrendsDTO,
} from "./validate";

export interface ApiClientConfig {
  baseUrl: string;
  timeoutMs?: number;
}

export interface ApiResponse<T> {
  data: T | null;
  error: ApiError | null;
}

export interface ApiError {
  code: string;
  message: string;
  details?: unknown;
  status: number;
  retryAfterSeconds?: number | undefined;
}

type Validator<T> = (value: unknown) => value is T;

export class ApiClient {
  private baseUrl: string;
  private timeoutMs: number;
  private abortController: AbortController | null = null;

  constructor(config: ApiClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, "");
    this.timeoutMs = config.timeoutMs ?? 30000;
  }

  async analyze(repository: string): Promise<ApiResponse<RepositorySnapshotDTO>> {
    return this.post<RepositorySnapshotDTO>(
      "/api/analyze",
      { repository },
      isRepositorySnapshotDTO,
    );
  }

  async score(repository: string): Promise<ApiResponse<RepositoryIntelligenceReportDTO>> {
    return this.post<RepositoryIntelligenceReportDTO>(
      "/api/score",
      { repository },
      isRepositoryIntelligenceReportDTO,
    );
  }

  async compare(
    repositories: readonly string[],
  ): Promise<ApiResponse<RepositoryComparisonDTO>> {
    return this.post<RepositoryComparisonDTO>(
      "/api/compare",
      { repositories: [...repositories] },
      isRepositoryComparisonDTO,
    );
  }

  async history(
    owner: string,
    repository: string,
    query: RepositoryHistoryQueryDTO = {},
  ): Promise<ApiResponse<RepositoryHistoryResponseDTO>> {
    const params = new URLSearchParams();
    if (query.limit !== undefined) params.set("limit", String(query.limit));
    if (query.from !== undefined) params.set("from", query.from);
    if (query.to !== undefined) params.set("to", query.to);
    const suffix = params.toString();
    const path = `/api/history/${encodeURIComponent(owner)}/${encodeURIComponent(
      repository,
    )}${suffix === "" ? "" : `?${suffix}`}`;
    return this.get<RepositoryHistoryResponseDTO>(
      path,
      isRepositoryHistoryResponseDTO,
    );
  }

  async trends(
    owner: string,
    repository: string,
  ): Promise<ApiResponse<RepositoryTrendsDTO>> {
    const path = `/api/trends/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}`;
    return this.get<RepositoryTrendsDTO>(path, isRepositoryTrendsDTO);
  }

  async dependencies(
    repository: string,
  ): Promise<ApiResponse<DependencyIntelligenceDTO>> {
    return this.post<DependencyIntelligenceDTO>(
      "/api/dependencies",
      { repository },
      isDependencyIntelligenceDTO,
    );
  }

  async health(): Promise<ApiResponse<{ name: string; version: string; phase: number; status: string }>> {
    return this.get("/health", isHealthResponse);
  }

  private async get<T>(path: string, validate: Validator<T>): Promise<ApiResponse<T>> {
    return this.request<T>(path, { method: "GET" }, validate);
  }

  private async post<T>(
    path: string,
    body: unknown,
    validate: Validator<T>,
  ): Promise<ApiResponse<T>> {
    return this.request<T>(
      path,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
      },
      validate,
    );
  }

  private async request<T>(
    path: string,
    options: RequestInit,
    validate: Validator<T>,
  ): Promise<ApiResponse<T>> {
    const controller = new AbortController();
    this.abortController = controller;
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...options,
        signal: controller.signal,
      });

      const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
      const isJson = contentType.includes("json");
      const text = await response.text();

      if (!response.ok) {
        // Parse a structured JSON error when present, but never surface an
        // upstream HTML page (or any other unexpected body) to the user.
        let errorBody: Record<string, unknown> | null = null;
        if (isJson && text.trim() !== "") {
          try {
            const parsed: unknown = JSON.parse(text);
            if (isRecord(parsed)) errorBody = parsed;
          } catch {
            errorBody = null;
          }
        }
        const retryAfter = parseRetryAfter(response.headers.get("Retry-After"));
        return {
          data: null,
          error: {
            code:
              typeof errorBody?.error === "string"
                ? errorBody.error
                : `http_${response.status}`,
            message:
              typeof errorBody?.message === "string"
                ? errorBody.message
                : response.statusText || "The request failed.",
            details: errorBody?.details,
            status: response.status,
            retryAfterSeconds: retryAfter,
          },
        };
      }

      if (!isJson) {
        return invalidResponse(
          502,
          "invalid_response",
          "The server returned an unexpected content type.",
        );
      }

      if (text.trim() === "") {
        return invalidResponse(
          502,
          "empty_response",
          "The server returned an empty response.",
        );
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        return invalidResponse(
          502,
          "invalid_response",
          "The server returned invalid JSON.",
        );
      }

      if (!validate(parsed)) {
        return invalidResponse(
          502,
          "invalid_response",
          "The server returned a response that does not match the expected data contract.",
        );
      }

      return { data: parsed, error: null };
    } catch (err) {
      if (timedOut) {
        return {
          data: null,
          error: {
            code: "timeout",
            message: "Request timed out",
            status: 504,
          },
        };
      }
      if (isAbortError(err)) {
        return {
          data: null,
          error: {
            code: "aborted",
            message: "Request was cancelled",
            status: 499,
          },
        };
      }
      // Any other fetch failure (connection refused, DNS failure, offline)
      // is a network problem, not an unknown server failure.
      return {
        data: null,
        error: {
          code: "network_error",
          message: "Network error — could not reach the server",
          status: 503,
        },
      };
    } finally {
      clearTimeout(timeoutId);
      if (this.abortController === controller) {
        this.abortController = null;
      }
    }
  }

  abort(): void {
    this.abortController?.abort();
  }
}

function invalidResponse(
  status: number,
  code: string,
  message: string,
): { data: null; error: ApiError } {
  return {
    data: null,
    error: {
      code,
      message,
      status,
    },
  };
}

function parseRetryAfter(value: string | null): number | undefined {
  if (value === null || value.trim() === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

export function createApiClient(baseUrl?: string): ApiClient {
  const resolvedBaseUrl = baseUrl ?? (typeof window !== "undefined" ? window.location.origin : "");
  return new ApiClient({ baseUrl: resolvedBaseUrl });
}
