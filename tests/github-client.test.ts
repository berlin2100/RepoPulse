import { describe, expect, test } from "bun:test";
import {
  GITHUB_API_VERSION,
  GitHubAuthError,
  GitHubClient,
  GitHubError,
  GitHubForbiddenError,
  GitHubInvalidResponseError,
  GitHubNetworkError,
  GitHubNotFoundError,
  GitHubRateLimitError,
  GitHubResponseTooLargeError,
  GitHubServerError,
  GitHubTimeoutError,
  GitHubUnprocessableError,
} from "@repopulse/github";
import {
  createFetchMock,
  jsonResponse,
  statusResponse,
  textResponse,
} from "./helpers/github";

const TOKEN = "ghp_supersecrettoken123";

function noSleep(): { sleep: (ms: number) => Promise<void>; waits: number[] } {
  const waits: number[] = [];
  return {
    waits,
    sleep: async (ms) => {
      waits.push(ms);
    },
  };
}

describe("GitHubClient — request construction", () => {
  test("sets the documented API headers and server-side token", async () => {
    const mock = createFetchMock(() => jsonResponse({ ok: true }));
    const client = new GitHubClient({ fetch: mock.fetch, token: TOKEN });

    const body = await client.requestJson<{ ok: boolean }>("/repos/acme/demo");

    expect(body).toEqual({ ok: true });
    expect(GITHUB_API_VERSION).toBe("2022-11-28");
    expect(client.apiVersion).toBe("2022-11-28");
    expect(client.hasToken()).toBe(true);

    const request = mock.calls[0];
    expect(request).toBeDefined();
    expect(request?.url.toString()).toBe(
      "https://api.github.com/repos/acme/demo",
    );
    expect(request?.headers.get("accept")).toBe(
      "application/vnd.github+json",
    );
    expect(request?.headers.get("x-github-api-version")).toBe("2022-11-28");
    expect(request?.headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
    expect(request?.headers.get("user-agent")).toContain("RepoPulse/0.6.0");
    expect(request?.headers.get("user-agent")).toContain("berlin2100");
  });

  test("omits the Authorization header without a token", async () => {
    const mock = createFetchMock(() => jsonResponse({ ok: true }));
    const client = new GitHubClient({ fetch: mock.fetch });

    await client.requestJson("/repos/acme/demo");

    expect(client.hasToken()).toBe(false);
    expect(mock.calls[0]?.headers.get("authorization")).toBeNull();
  });

  test("refuses unsafe API paths", async () => {
    const mock = createFetchMock(() => jsonResponse({}));
    const client = new GitHubClient({ fetch: mock.fetch });

    const paths = [
      "repos/acme/demo",
      "//evil.example/x",
      "/repos/../../users",
      "/repos/acme/demo?x=1",
      "/repos/acme/demo#fragment",
    ];

    for (const path of paths) {
      await expect(client.requestJson(path)).rejects.toMatchObject({
        code: "github_invalid_path",
      });
    }
    expect(mock.calls).toHaveLength(0);
  });

  test("rejects insecure or malformed API base URLs", () => {
    expect(
      () => new GitHubClient({ apiBaseUrl: "http://api.github.com" }),
    ).toThrow(GitHubError);
    expect(
      () => new GitHubClient({ apiBaseUrl: "https://user:pass@api.github.com" }),
    ).toThrow(GitHubError);
    expect(
      () => new GitHubClient({ apiBaseUrl: "https://api.github.com?x=1" }),
    ).toThrow(GitHubError);
    expect(() => new GitHubClient({ apiBaseUrl: "not a url" })).toThrow(
      GitHubError,
    );
  });
});

describe("GitHubClient — HTTP error mapping", () => {
  test("maps 401 to a non-retried auth error", async () => {
    const mock = createFetchMock(() => statusResponse(401));
    const client = new GitHubClient({ fetch: mock.fetch, maxRetries: 2 });

    await expect(client.requestJson("/repos/a/b")).rejects.toBeInstanceOf(
      GitHubAuthError,
    );
    expect(mock.calls).toHaveLength(1);
  });

  test("maps 404 to a not-found error with the resource path", async () => {
    const mock = createFetchMock(() => statusResponse(404));
    const client = new GitHubClient({ fetch: mock.fetch, maxRetries: 2 });

    try {
      await client.requestJson("/repos/a/missing");
      throw new Error("expected a 404 error");
    } catch (error) {
      expect(error).toBeInstanceOf(GitHubNotFoundError);
      expect((error as GitHubNotFoundError).resource).toBe(
        "/repos/a/missing",
      );
      expect((error as GitHubNotFoundError).status).toBe(404);
    }
    expect(mock.calls).toHaveLength(1);
  });

  test("maps 422 to an unprocessable error", async () => {
    const mock = createFetchMock(() => statusResponse(422));
    const client = new GitHubClient({ fetch: mock.fetch, maxRetries: 2 });
    await expect(client.requestJson("/repos/a/b")).rejects.toBeInstanceOf(
      GitHubUnprocessableError,
    );
  });

  test("maps a plain 403 to a forbidden error", async () => {
    const mock = createFetchMock(() => statusResponse(403));
    const client = new GitHubClient({ fetch: mock.fetch, maxRetries: 0 });
    await expect(client.requestJson("/repos/a/b")).rejects.toBeInstanceOf(
      GitHubForbiddenError,
    );
  });

  test("detects a rate limit from x-ratelimit-remaining", async () => {
    const fixedNow = 1_000_000;
    const mock = createFetchMock(() =>
      statusResponse(403, {
        "x-ratelimit-remaining": "0",
        "x-ratelimit-reset": String(Math.floor(fixedNow / 1000) + 120),
      }),
    );
    const client = new GitHubClient({
      fetch: mock.fetch,
      maxRetries: 0,
      now: () => fixedNow,
    });

    try {
      await client.requestJson("/repos/a/b");
      throw new Error("expected a rate-limit error");
    } catch (error) {
      expect(error).toBeInstanceOf(GitHubRateLimitError);
      const rateLimit = error as GitHubRateLimitError;
      expect(rateLimit.status).toBe(403);
      expect(rateLimit.retryAfterSeconds).toBe(120);
      expect(rateLimit.resetAt).not.toBeNull();
    }
  });

  test("retries a short Retry-After rate limit", async () => {
    const { sleep, waits } = noSleep();
    let calls = 0;
    const mock = createFetchMock(() => {
      calls += 1;
      if (calls === 1) {
        return statusResponse(429, { "retry-after": "1" });
      }
      return jsonResponse({ ok: true });
    });
    const client = new GitHubClient({
      fetch: mock.fetch,
      maxRetries: 1,
      maxRetryWaitMs: 2000,
      sleep,
    });

    await expect(client.requestJson("/repos/a/b")).resolves.toEqual({
      ok: true,
    });
    expect(mock.calls).toHaveLength(2);
    expect(waits).toEqual([1000]);
  });

  test("does not wait for a Retry-After beyond the local limit", async () => {
    const { sleep, waits } = noSleep();
    const mock = createFetchMock(() =>
      statusResponse(429, { "retry-after": "60" }),
    );
    const client = new GitHubClient({
      fetch: mock.fetch,
      maxRetries: 2,
      maxRetryWaitMs: 2000,
      sleep,
    });

    await expect(client.requestJson("/repos/a/b")).rejects.toBeInstanceOf(
      GitHubRateLimitError,
    );
    expect(mock.calls).toHaveLength(1);
    expect(waits).toEqual([]);
  });

  test("retries 5xx responses within the retry budget", async () => {
    let calls = 0;
    const mock = createFetchMock(() => {
      calls += 1;
      return calls === 1 ? statusResponse(502) : jsonResponse({ ok: true });
    });
    const client = new GitHubClient({
      fetch: mock.fetch,
      maxRetries: 1,
      retryBaseDelayMs: 0,
      sleep: async () => {},
    });

    await expect(client.requestJson("/repos/a/b")).resolves.toEqual({
      ok: true,
    });
    expect(mock.calls).toHaveLength(2);
  });

  test("gives up after the retry budget with a server error", async () => {
    const mock = createFetchMock(() => statusResponse(503));
    const client = new GitHubClient({
      fetch: mock.fetch,
      maxRetries: 1,
      retryBaseDelayMs: 0,
      sleep: async () => {},
    });

    await expect(client.requestJson("/repos/a/b")).rejects.toBeInstanceOf(
      GitHubServerError,
    );
    expect(mock.calls).toHaveLength(2);
  });
});

describe("GitHubClient — network failures", () => {
  test("retries a transient network error", async () => {
    let calls = 0;
    const mock = createFetchMock(() => {
      calls += 1;
      if (calls === 1) throw new Error("socket hang up");
      return jsonResponse({ ok: true });
    });
    const client = new GitHubClient({
      fetch: mock.fetch,
      maxRetries: 1,
      retryBaseDelayMs: 0,
      sleep: async () => {},
    });

    await expect(client.requestJson("/repos/a/b")).resolves.toEqual({
      ok: true,
    });
    expect(mock.calls).toHaveLength(2);
  });

  test("maps exhausted network failures to a typed error", async () => {
    const mock = createFetchMock(() => {
      throw new Error("connection refused");
    });
    const client = new GitHubClient({
      fetch: mock.fetch,
      maxRetries: 0,
      retryBaseDelayMs: 0,
      sleep: async () => {},
    });

    await expect(client.requestJson("/repos/a/b")).rejects.toBeInstanceOf(
      GitHubNetworkError,
    );
  });

  test("times out stalled requests without retrying", async () => {
    const mock = createFetchMock(
      () => new Promise<Response>(() => {}),
    );
    const client = new GitHubClient({
      fetch: mock.fetch,
      requestTimeoutMs: 20,
      maxRetries: 2,
    });

    await expect(client.requestJson("/repos/a/b")).rejects.toBeInstanceOf(
      GitHubTimeoutError,
    );
    expect(mock.calls).toHaveLength(1);
  });

  test("redacts the token from network error messages", async () => {
    const mock = createFetchMock(() => {
      throw new Error(`request failed for token ${TOKEN}`);
    });
    const client = new GitHubClient({
      fetch: mock.fetch,
      token: TOKEN,
      maxRetries: 0,
    });

    try {
      await client.requestJson("/repos/a/b");
      throw new Error("expected a network error");
    } catch (error) {
      expect(error).toBeInstanceOf(GitHubNetworkError);
      const message = (error as Error).message;
      expect(message).not.toContain(TOKEN);
      expect(message).toContain("[REDACTED]");
    }
  });
});

describe("GitHubClient — response validation", () => {
  test("rejects invalid JSON", async () => {
    const mock = createFetchMock(() => textResponse("{not json"));
    const client = new GitHubClient({ fetch: mock.fetch, maxRetries: 0 });
    await expect(client.requestJson("/repos/a/b")).rejects.toBeInstanceOf(
      GitHubInvalidResponseError,
    );
  });

  test("rejects an empty JSON body", async () => {
    const mock = createFetchMock(() => textResponse("   "));
    const client = new GitHubClient({ fetch: mock.fetch, maxRetries: 0 });
    await expect(client.requestJson("/repos/a/b")).rejects.toBeInstanceOf(
      GitHubInvalidResponseError,
    );
  });

  test("treats 204 as a null body", async () => {
    const mock = createFetchMock(() => statusResponse(204));
    const client = new GitHubClient({ fetch: mock.fetch });
    await expect(client.requestJson("/repos/a/b")).resolves.toBeNull();
  });

  test("rejects declared oversized responses before reading", async () => {
    const declaredOversized = {
      status: 200,
      headers: new Headers({
        "content-type": "application/json",
        "content-length": "999999",
      }),
      body: null,
      text: async () => "{}",
    } as unknown as Response;
    const mock = createFetchMock(() => declaredOversized);
    const client = new GitHubClient({
      fetch: mock.fetch,
      maxResponseBytes: 100,
      maxRetries: 0,
    });
    await expect(client.requestJson("/repos/a/b")).rejects.toBeInstanceOf(
      GitHubResponseTooLargeError,
    );
  });

  test("rejects oversized response bodies", async () => {
    const mock = createFetchMock(() => textResponse(`"${"a".repeat(500)}"`));
    const client = new GitHubClient({
      fetch: mock.fetch,
      maxResponseBytes: 100,
      maxRetries: 0,
    });
    await expect(client.requestJson("/repos/a/b")).rejects.toBeInstanceOf(
      GitHubResponseTooLargeError,
    );
  });

  test("bounds chunked response bodies without unbounded buffering", async () => {
    let pulls = 0;
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        if (pulls > 64) {
          controller.close();
          return;
        }
        controller.enqueue(new Uint8Array(32).fill(0x61));
      },
      cancel() {
        cancelled = true;
      },
    });
    const response = new Response(stream, {
      status: 200,
      headers: { "content-type": "application/json" },
    });
    expect(response.headers.get("content-length")).toBeNull();
    const mock = createFetchMock(() => response);
    const client = new GitHubClient({
      fetch: mock.fetch,
      maxResponseBytes: 100,
      maxRetries: 0,
    });

    await expect(client.requestJson("/repos/a/b")).rejects.toBeInstanceOf(
      GitHubResponseTooLargeError,
    );
    expect(cancelled).toBe(true);
    expect(pulls).toBeLessThan(64);
    expect(pulls).toBeLessThanOrEqual(5);
  });
});

describe("GitHubClient — caching", () => {
  test("serves repeated requests from the in-memory cache", async () => {
    const mock = createFetchMock(() =>
      jsonResponse({ value: 1 }, { headers: { etag: '"abc"' } }),
    );
    const client = new GitHubClient({
      fetch: mock.fetch,
      cacheTtlMs: 60_000,
      now: () => 1000,
    });

    const first = await client.requestJson("/repos/a/b");
    const second = await client.requestJson("/repos/a/b");

    expect(first).toEqual({ value: 1 });
    expect(second).toEqual({ value: 1 });
    expect(mock.calls).toHaveLength(1);
  });

  test("revalidates with If-None-Match and handles 304", async () => {
    let now = 1000;
    const mock = createFetchMock((request) => {
      const etag = request.headers.get("if-none-match");
      if (etag === '"abc"') return statusResponse(304);
      return jsonResponse({ value: 1 }, { headers: { etag: '"abc"' } });
    });
    const client = new GitHubClient({
      fetch: mock.fetch,
      cacheTtlMs: 10_000,
      now: () => now,
    });

    await client.requestJson("/repos/a/b");
    now += 20_000;
    const revalidated = await client.requestJson("/repos/a/b");

    expect(revalidated).toEqual({ value: 1 });
    expect(mock.calls).toHaveLength(2);
    expect(mock.calls[1]?.headers.get("if-none-match")).toBe('"abc"');
  });

  test("rejects a 304 without a cached entry", async () => {
    const mock = createFetchMock(() => statusResponse(304));
    const client = new GitHubClient({
      fetch: mock.fetch,
      cacheTtlMs: 0,
      maxRetries: 0,
    });

    await expect(client.requestJson("/repos/a/b")).rejects.toBeInstanceOf(
      GitHubInvalidResponseError,
    );
  });

  test("does not cache authorization failures", async () => {
    const mock = createFetchMock(() => statusResponse(401));
    const client = new GitHubClient({ fetch: mock.fetch, maxRetries: 0 });

    await expect(client.requestJson("/repos/a/b")).rejects.toBeInstanceOf(
      GitHubAuthError,
    );
    await expect(client.requestJson("/repos/a/b")).rejects.toBeInstanceOf(
      GitHubAuthError,
    );
    expect(mock.calls).toHaveLength(2);
  });

  test("deduplicates simultaneous requests for the same URL", async () => {
    let release: (response: Response) => void = () => {};
    const gate = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const mock = createFetchMock(() => gate);
    const client = new GitHubClient({ fetch: mock.fetch });

    const first = client.requestJson<{ ok: boolean }>("/repos/a/b");
    const second = client.requestJson<{ ok: boolean }>("/repos/a/b");

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mock.calls).toHaveLength(1);
    release(jsonResponse({ ok: true }));

    const [a, b] = await Promise.all([first, second]);
    expect(a).toEqual({ ok: true });
    expect(b).toEqual({ ok: true });
    expect(mock.calls).toHaveLength(1);
  });

  test("limits concurrent requests", async () => {
    let active = 0;
    let maxActive = 0;
    const mock = createFetchMock(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return jsonResponse({ ok: true });
    });
    const client = new GitHubClient({
      fetch: mock.fetch,
      maxConcurrentRequests: 1,
    });

    await Promise.all([
      client.requestJson("/repos/a/one"),
      client.requestJson("/repos/a/two"),
      client.requestJson("/repos/a/three"),
    ]);

    expect(maxActive).toBe(1);
  });
});

describe("GitHubClient — pagination", () => {
  test("follows page parameters and uses Link only as a presence signal", async () => {
    const links = "<https://api.github.com/repos/a/b/commits?page=2>; rel=\"next\"";
    const mock = createFetchMock((request) => {
      const page = request.url.searchParams.get("page");
      if (page === "1") {
        return jsonResponse([{ id: 1 }, { id: 2 }], {
          headers: { link: links },
        });
      }
      return jsonResponse([{ id: 3 }]);
    });
    const client = new GitHubClient({ fetch: mock.fetch });

    const result = await client.paginate<{ id: number }>(
      "/repos/a/b/commits",
      {},
      { maxPages: 3, limit: 10, perPage: 2 },
    );

    expect(result.items).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
    expect(result.truncated).toBe(false);
    expect(result.pagesFetched).toBe(2);
    expect(mock.calls[0]?.url.searchParams.get("per_page")).toBe("2");
    expect(mock.calls[1]?.url.searchParams.get("page")).toBe("2");
  });

  test("trims to the limit and reports truncation", async () => {
    const mock = createFetchMock(() =>
      jsonResponse([{ id: 1 }, { id: 2 }, { id: 3 }], {
        headers: {
          link: '<https://api.github.com/repos/a/b/commits?page=2>; rel="next"',
        },
      }),
    );
    const client = new GitHubClient({ fetch: mock.fetch });

    const result = await client.paginate<{ id: number }>(
      "/repos/a/b/commits",
      {},
      { maxPages: 3, limit: 2, perPage: 3 },
    );

    expect(result.items).toEqual([{ id: 1 }, { id: 2 }]);
    expect(result.truncated).toBe(true);
    expect(result.pagesFetched).toBe(1);
  });

  test("reports truncation when maxPages ends before the last page", async () => {
    const mock = createFetchMock(() =>
      jsonResponse([{ id: 1 }], {
        headers: {
          link: '<https://api.github.com/repos/a/b/commits?page=2>; rel="next"',
        },
      }),
    );
    const client = new GitHubClient({ fetch: mock.fetch });

    const result = await client.paginate<{ id: number }>(
      "/repos/a/b/commits",
      {},
      { maxPages: 1, limit: 100, perPage: 100 },
    );

    expect(result.truncated).toBe(true);
    expect(result.pagesFetched).toBe(1);
  });

  test("treats an empty page (204) as an empty list", async () => {
    const mock = createFetchMock(() => statusResponse(204));
    const client = new GitHubClient({ fetch: mock.fetch });

    const result = await client.paginate("/repos/a/b/contributors");
    expect(result.items).toEqual([]);
    expect(result.truncated).toBe(false);
  });

  test("rejects non-array page payloads", async () => {
    const mock = createFetchMock(() => jsonResponse({ not: "an array" }));
    const client = new GitHubClient({ fetch: mock.fetch, maxRetries: 0 });

    await expect(
      client.paginate("/repos/a/b/commits"),
    ).rejects.toBeInstanceOf(GitHubInvalidResponseError);
  });
});
