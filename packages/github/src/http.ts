import { PROJECT_VERSION, redactSecrets } from "@repopulse/shared";
import {
  GitHubAuthError,
  GitHubError,
  GitHubForbiddenError,
  GitHubHttpError,
  GitHubInvalidResponseError,
  GitHubNetworkError,
  GitHubNotFoundError,
  GitHubRateLimitError,
  GitHubResponseTooLargeError,
  GitHubServerError,
  GitHubTimeoutError,
  GitHubUnprocessableError,
} from "./errors";

export const GITHUB_API_VERSION = "2022-11-28";
export const GITHUB_API_BASE_URL = "https://api.github.com";

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export interface GitHubClientOptions {
  fetch?: FetchLike;
  token?: string;
  apiBaseUrl?: string;
  requestTimeoutMs?: number;
  maxResponseBytes?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  maxRetryWaitMs?: number;
  cacheTtlMs?: number;
  maxCacheEntries?: number;
  maxConcurrentRequests?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export interface RequestJsonOptions {
  /**
   * Set to `false` to bypass the generic process-local response cache (reads,
   * writes, and ETag revalidation). Defaults to `true`, preserving existing
   * behavior for all callers.
   */
  cache?: boolean;
}

export interface PaginationOptions {
  maxPages?: number;
  limit?: number;
  perPage?: number;
}

export interface PaginatedResult<T> {
  items: T[];
  truncated: boolean;
  pagesFetched: number;
}

interface CacheEntry {
  etag: string | null;
  link: string | null;
  data: unknown;
  storedAt: number;
}

interface RawResult {
  status: number;
  headers: Headers;
  text: string;
}

const DEFAULTS = {
  timeoutMs: 10_000,
  maxResponseBytes: 5 * 1024 * 1024,
  maxRetries: 2,
  retryBaseDelayMs: 250,
  maxRetryWaitMs: 2_000,
  cacheTtlMs: 60_000,
  maxCacheEntries: 200,
  maxConcurrentRequests: 4,
} as const;

class Semaphore {
  private active = 0;
  private readonly queue: Array<() => void> = [];
  private readonly limit: number;

  constructor(limit: number) {
    this.limit = Math.max(1, limit);
  }

  async acquire(): Promise<() => void> {
    if (this.active >= this.limit) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active -= 1;
      this.queue.shift()?.();
    };
  }
}

function positiveInt(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isInteger(value) || value < 1) {
    return fallback;
  }
  return value;
}

function nonNegativeInt(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isInteger(value) || value < 0) {
    return fallback;
  }
  return value;
}

function headerInt(headers: Headers, name: string): number | null {
  const raw = headers.get(name);
  if (raw === null || raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? Math.trunc(value) : null;
}

function parseRetryAfter(
  headers: Headers,
  nowMs: number,
): number | null {
  const raw = headers.get("retry-after");
  if (raw === null || raw.trim() === "") return null;

  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.ceil(seconds);
  }

  const dateMs = Date.parse(raw);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, Math.ceil((dateMs - nowMs) / 1000));
  }

  return null;
}

/**
 * Typed GitHub REST client.
 *
 * Security properties:
 * - The token is sent only in the Authorization header of server-side calls.
 * - Request URLs are constrained to the configured API origin.
 * - Error messages never include the token.
 */
export class GitHubClient {
  readonly apiBaseUrl: string;
  readonly apiVersion: string;

  private readonly fetchImpl: FetchLike;
  private readonly token: string | null;
  private readonly apiOrigin: string;
  private readonly requestTimeoutMs: number;
  private readonly maxResponseBytes: number;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  private readonly maxRetryWaitMs: number;
  private readonly cacheTtlMs: number;
  private readonly maxCacheEntries: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly semaphore: Semaphore;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<unknown>>();

  constructor(options: GitHubClientOptions = {}) {
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
    this.token =
      typeof options.token === "string" && options.token.trim().length > 0
        ? options.token.trim()
        : null;
    this.apiBaseUrl = normalizeApiBaseUrl(
      options.apiBaseUrl ?? GITHUB_API_BASE_URL,
    );
    this.apiVersion = GITHUB_API_VERSION;
    this.apiOrigin = new URL(this.apiBaseUrl).origin;
    this.requestTimeoutMs = positiveInt(
      options.requestTimeoutMs,
      DEFAULTS.timeoutMs,
    );
    this.maxResponseBytes = positiveInt(
      options.maxResponseBytes,
      DEFAULTS.maxResponseBytes,
    );
    this.maxRetries = nonNegativeInt(options.maxRetries, DEFAULTS.maxRetries);
    this.retryBaseDelayMs = nonNegativeInt(
      options.retryBaseDelayMs,
      DEFAULTS.retryBaseDelayMs,
    );
    this.maxRetryWaitMs = nonNegativeInt(
      options.maxRetryWaitMs,
      DEFAULTS.maxRetryWaitMs,
    );
    this.cacheTtlMs = nonNegativeInt(options.cacheTtlMs, DEFAULTS.cacheTtlMs);
    this.maxCacheEntries = positiveInt(
      options.maxCacheEntries,
      DEFAULTS.maxCacheEntries,
    );
    this.sleep =
      options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.now = options.now ?? (() => Date.now());
    this.semaphore = new Semaphore(
      positiveInt(options.maxConcurrentRequests, DEFAULTS.maxConcurrentRequests),
    );
  }

  hasToken(): boolean {
    return this.token !== null;
  }

  /** Fetch a JSON resource from a path relative to the API base URL. */
  async requestJson<T>(
    path: string,
    params?: Record<string, string | number | boolean | undefined>,
    options: RequestJsonOptions = {},
  ): Promise<T> {
    const url = this.buildUrl(path, params);
    const result = await this.requestUrlWithMeta<T>(
      url,
      options.cache !== false,
    );
    return result.data;
  }

  /**
   * Follow `page` pagination up to `maxPages` and/or `limit` items.
   * The GitHub `Link` header is used only to detect that more data exists;
   * the client never follows an arbitrary link target.
   */
  async paginate<T>(
    path: string,
    params: Record<string, string | number | boolean | undefined> = {},
    options: PaginationOptions = {},
  ): Promise<PaginatedResult<T>> {
    const maxPages = Math.max(1, Math.trunc(options.maxPages ?? 1));
    const limit = Math.max(1, Math.trunc(options.limit ?? 100));
    const perPage = Math.min(
      100,
      Math.max(1, Math.trunc(options.perPage ?? Math.min(limit, 100))),
    );

    const items: T[] = [];

    for (let page = 1; page <= maxPages; page += 1) {
      const url = this.buildUrl(path, {
        ...params,
        per_page: perPage,
        page,
      });
      const result = await this.requestUrlWithMeta<T[]>(url);
      const pageItems =
        result.data === null ? [] : result.data;

      if (!Array.isArray(pageItems)) {
        throw new GitHubInvalidResponseError("expected a JSON array");
      }

      items.push(...pageItems);

      if (items.length >= limit) {
        const overflow = items.length > limit;
        items.length = limit;
        return {
          items,
          truncated: overflow || result.link !== null,
          pagesFetched: page,
        };
      }

      if (result.link === null) {
        return { items, truncated: false, pagesFetched: page };
      }

      if (page === maxPages) {
        return { items, truncated: true, pagesFetched: page };
      }
    }

    return { items, truncated: false, pagesFetched: maxPages };
  }

  clearCache(): void {
    this.cache.clear();
  }

  private buildUrl(
    path: string,
    params?: Record<string, string | number | boolean | undefined>,
  ): string {
    if (
      !path.startsWith("/") ||
      path.startsWith("//") ||
      path.includes("..") ||
      path.includes("?") ||
      path.includes("#")
    ) {
      throw new GitHubError(
        "github_invalid_path",
        "Refusing to build an unsafe GitHub API path.",
      );
    }

    const url = new URL(`${this.apiBaseUrl}${path}`);
    if (url.origin !== this.apiOrigin) {
      throw new GitHubError(
        "github_invalid_path",
        "Refusing to request a URL outside the GitHub API origin.",
      );
    }

    if (params) {
      for (const [key, value] of Object.entries(params)) {
        if (value === undefined) continue;
        url.searchParams.set(key, String(value));
      }
    }

    return url.toString();
  }

  private baseHeaders(): Headers {
    const headers = new Headers({
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": this.apiVersion,
      "User-Agent": `RepoPulse/${PROJECT_VERSION} (+https://github.com/berlin2100/RepoPulse)`,
    });
    if (this.token !== null) {
      headers.set("Authorization", `Bearer ${this.token}`);
    }
    return headers;
  }

  private requestUrlWithMeta<T>(
    url: string,
    cacheEnabled = true,
  ): Promise<{ data: T; link: string | null }> {
    const key = cacheEnabled ? url : `no-cache:${url}`;
    const existing = this.inFlight.get(key);
    if (existing !== undefined) {
      return existing as Promise<{ data: T; link: string | null }>;
    }

    const promise = this.loadUrl<T>(url, cacheEnabled).finally(() => {
      this.inFlight.delete(key);
    });
    this.inFlight.set(key, promise);
    return promise;
  }

  private async loadUrl<T>(
    url: string,
    cacheEnabled: boolean,
  ): Promise<{ data: T; link: string | null }> {
    const cached = cacheEnabled ? this.cache.get(url) : undefined;
    const now = this.now();

    if (
      cached !== undefined &&
      this.cacheTtlMs > 0 &&
      now - cached.storedAt < this.cacheTtlMs
    ) {
      return { data: cached.data as T, link: cached.link };
    }

    const headers = this.baseHeaders();
    if (cacheEnabled && cached?.etag) {
      headers.set("If-None-Match", cached.etag);
    }

    const response = await this.fetchWithRetry(url, headers);

    if (response.status === 304) {
      if (cached === undefined) {
        throw new GitHubInvalidResponseError(
          "received 304 without a cached response",
        );
      }
      cached.storedAt = this.now();
      return { data: cached.data as T, link: cached.link };
    }

    const data =
      response.status === 204 ? (null as T) : this.parseJson<T>(response);
    const link = response.headers.get("link");
    const etag = response.headers.get("etag");

    if (cacheEnabled && this.cacheTtlMs > 0) {
      this.storeCache(url, {
        etag,
        link,
        data,
        storedAt: this.now(),
      });
    }

    return { data, link };
  }

  private storeCache(url: string, entry: CacheEntry): void {
    if (this.cache.size >= this.maxCacheEntries) {
      let oldestKey: string | null = null;
      let oldestAt = Number.POSITIVE_INFINITY;
      for (const [key, value] of this.cache) {
        if (value.storedAt < oldestAt) {
          oldestAt = value.storedAt;
          oldestKey = key;
        }
      }
      if (oldestKey !== null) this.cache.delete(oldestKey);
    }
    this.cache.set(url, entry);
  }

  private parseJson<T>(response: RawResult): T {
    const text = response.text;
    if (text.trim().length === 0) {
      throw new GitHubInvalidResponseError("empty JSON body");
    }
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new GitHubInvalidResponseError("body is not valid JSON");
    }
  }

  private async fetchWithRetry(
    url: string,
    headers: Headers,
  ): Promise<RawResult> {
    let lastError: unknown;

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      try {
        const response = await this.executeOnce(url, headers);
        if (response.status === 304 || (response.status >= 200 && response.status < 300)) {
          return response;
        }

        const error = this.classifyError(response, url);
        if (attempt >= this.maxRetries) throw error;

        if (error instanceof GitHubRateLimitError) {
          if (
            error.retryAfterSeconds !== null &&
            error.retryAfterSeconds * 1000 <= this.maxRetryWaitMs
          ) {
            await this.sleep(error.retryAfterSeconds * 1000);
            continue;
          }
          throw error;
        }

        if (error instanceof GitHubServerError) {
          if (this.retryBaseDelayMs > 0) {
            await this.sleep(this.retryBaseDelayMs * 2 ** attempt);
          }
          continue;
        }

        throw error;
      } catch (error) {
        lastError = error;

        if (!(error instanceof GitHubError)) {
          throw new GitHubNetworkError(
            `GitHub request failed: ${this.safeMessage(error)}`,
            { cause: error },
          );
        }

        if (error instanceof GitHubTimeoutError) throw error;
        if (attempt >= this.maxRetries) throw error;

        const retryable =
          error instanceof GitHubNetworkError ||
          error instanceof GitHubServerError;
        if (!retryable) throw error;

        if (this.retryBaseDelayMs > 0) {
          await this.sleep(this.retryBaseDelayMs * 2 ** attempt);
        }
      }
    }

    if (lastError instanceof GitHubError) throw lastError;
    throw new GitHubNetworkError("GitHub request failed after retries.");
  }

  private classifyError(response: RawResult, url: string): GitHubError {
    const status = response.status;

    if (status === 401) return new GitHubAuthError();

    if (status === 403 || status === 429) {
      const remaining = headerInt(response.headers, "x-ratelimit-remaining");
      const resetSeconds = headerInt(response.headers, "x-ratelimit-reset");
      const retryAfter = parseRetryAfter(response.headers, this.now());

      const rateLimited =
        status === 429 || remaining === 0 || retryAfter !== null;
      if (rateLimited) {
        const resetAt =
          resetSeconds !== null
            ? new Date(resetSeconds * 1000).toISOString()
            : null;
        const retryAfterSeconds =
          retryAfter ??
          (resetSeconds !== null
            ? Math.max(0, resetSeconds - Math.floor(this.now() / 1000))
            : null);
        return new GitHubRateLimitError({
          status: status === 429 ? 429 : 403,
          retryAfterSeconds,
          resetAt,
        });
      }
      if (status === 403) return new GitHubForbiddenError();
    }

    if (status === 404) {
      return new GitHubNotFoundError(new URL(url).pathname);
    }
    if (status === 422) return new GitHubUnprocessableError();
    if (status >= 500 && status < 600) return new GitHubServerError(status);

    return new GitHubHttpError(status);
  }

  private async executeOnce(url: string, headers: Headers): Promise<RawResult> {
    const release = await this.semaphore.acquire();
    const controller = new AbortController();
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        controller.abort();
        reject(new GitHubTimeoutError(this.requestTimeoutMs));
      }, this.requestTimeoutMs);
    });

    const work = (async (): Promise<RawResult> => {
      const response = await this.fetchImpl(url, {
        method: "GET",
        headers,
        signal: controller.signal,
      });

      const contentLength = headerInt(response.headers, "content-length");
      if (
        contentLength !== null &&
        contentLength > this.maxResponseBytes
      ) {
        await response.body?.cancel();
        throw new GitHubResponseTooLargeError(this.maxResponseBytes);
      }

      const text = await this.readResponseTextLimited(response);

      return {
        status: response.status,
        headers: response.headers,
        text,
      };
    })();

    try {
      return await Promise.race([work, timeoutPromise]);
    } catch (error) {
      if (error instanceof GitHubError) throw error;
      if (controller.signal.aborted) {
        throw new GitHubTimeoutError(this.requestTimeoutMs);
      }
      throw new GitHubNetworkError(
        `GitHub request failed: ${this.safeMessage(error)}`,
        { cause: error },
      );
    } finally {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
      release();
    }
  }

  private async readResponseTextLimited(response: Response): Promise<string> {
    const body = response.body as
      | ReadableStream<Uint8Array>
      | null
      | undefined;
    if (
      body !== null &&
      body !== undefined &&
      typeof body.getReader === "function"
    ) {
      const reader = body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value === undefined) continue;
          total += value.byteLength;
          if (total > this.maxResponseBytes) {
            await reader.cancel().catch(() => undefined);
            throw new GitHubResponseTooLargeError(this.maxResponseBytes);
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

    const text = await response.text();
    const byteLength = new TextEncoder().encode(text).byteLength;
    if (byteLength > this.maxResponseBytes) {
      throw new GitHubResponseTooLargeError(this.maxResponseBytes);
    }
    return text;
  }

  private safeMessage(error: unknown): string {
    const raw =
      error instanceof Error ? error.message : "unknown network error";
    return redactSecrets(raw, [this.token]);
  }
}

function normalizeApiBaseUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new GitHubError(
      "github_invalid_config",
      "GITHUB_API_BASE_URL must be a valid URL.",
    );
  }

  if (url.protocol !== "https:") {
    throw new GitHubError(
      "github_invalid_config",
      "GITHUB_API_BASE_URL must use https.",
    );
  }
  if (url.username.length > 0 || url.password.length > 0) {
    throw new GitHubError(
      "github_invalid_config",
      "GITHUB_API_BASE_URL must not contain credentials.",
    );
  }
  if (url.search.length > 0 || url.hash.length > 0) {
    throw new GitHubError(
      "github_invalid_config",
      "GITHUB_API_BASE_URL must not contain a query or fragment.",
    );
  }

  return url.toString().replace(/\/+$/, "");
}
