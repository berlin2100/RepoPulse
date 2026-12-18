import { describe, expect, test } from "bun:test";
import {
  fetchGitBlobText,
  GitHubClient,
  GitHubError,
  GitHubForbiddenError,
  GitHubInvalidDataError,
  GitHubNetworkError,
  GitHubNotFoundError,
  GitHubRateLimitError,
  GitHubResponseTooLargeError,
  GitHubServerError,
  GitHubTimeoutError,
  parseRepositoryInput,
  type FetchLike,
  type GitHubClientOptions,
  type RepositoryRef,
} from "@repopulse/github";
import {
  createFetchMock,
  jsonResponse,
  statusResponse,
} from "./helpers/github";

const BLOB_SHA = "0123456789abcdef0123456789abcdef01234567";
const TOKEN = "ghp_blob_supersecrettoken123";
const REF = parseRepositoryInput("acme/demo");

function bytesOf(value: string | Uint8Array): Uint8Array {
  return typeof value === "string" ? new TextEncoder().encode(value) : value;
}

function base64(value: string | Uint8Array): string {
  return Buffer.from(bytesOf(value)).toString("base64");
}

function blobPayload(
  value: string | Uint8Array,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const bytes = bytesOf(value);
  return {
    sha: BLOB_SHA,
    size: bytes.byteLength,
    encoding: "base64",
    content: base64(bytes),
    ...overrides,
  };
}

function makeClient(
  fetch: FetchLike,
  overrides: Partial<GitHubClientOptions> = {},
): GitHubClient {
  return new GitHubClient({
    fetch,
    maxRetries: 0,
    retryBaseDelayMs: 0,
    sleep: async () => {},
    ...overrides,
  });
}

describe("fetchGitBlobText — successful retrieval", () => {
  test("retrieves exact text with headers, safe URL, token, and metadata", async () => {
    const mock = createFetchMock(() =>
      jsonResponse(blobPayload("{\"name\":\"demo\"}"), {
        headers: { etag: '"blob-etag"' },
      }),
    );
    const client = makeClient(mock.fetch, { token: TOKEN });

    const result = await fetchGitBlobText(client, REF, BLOB_SHA, {
      maxBytes: 100,
    });

    expect(result).toEqual({
      ok: true,
      sha: BLOB_SHA,
      text: "{\"name\":\"demo\"}",
      byteLength: 15,
    });
    expect(mock.calls).toHaveLength(1);
    const request = mock.calls[0];
    expect(request?.url.toString()).toBe(
      `https://api.github.com/repos/acme/demo/git/blobs/${BLOB_SHA}`,
    );
    expect(request?.headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
    expect(request?.headers.get("accept")).toBe(
      "application/vnd.github+json",
    );
    expect(request?.headers.get("x-github-api-version")).toBe("2022-11-28");
  });

  test("accepts GitHub-style line breaks in base64 content", async () => {
    const mock = createFetchMock(() =>
      jsonResponse({
        ...blobPayload("hello"),
        content: "aGVs\nbG8=",
      }),
    );
    const client = makeClient(mock.fetch);

    const result = await fetchGitBlobText(client, REF, BLOB_SHA, {
      maxBytes: 10,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.text).toBe("hello");
  });

  test("allows missing response size metadata when content decodes within bounds", async () => {
    const payload = blobPayload("ok");
    delete payload.size;
    const mock = createFetchMock(() => jsonResponse(payload));
    const client = makeClient(mock.fetch);

    const result = await fetchGitBlobText(client, REF, BLOB_SHA, {
      maxBytes: 10,
    });

    expect(result).toEqual({
      ok: true,
      sha: BLOB_SHA,
      text: "ok",
      byteLength: 2,
    });
  });

  test("uses safe URL path components from a validated repository ref", async () => {
    const ref = parseRepositoryInput(
      "https://github.com/acme-org/demo.repo_1",
    );
    const mock = createFetchMock(() => jsonResponse(blobPayload("ok")));
    const client = makeClient(mock.fetch);

    await fetchGitBlobText(client, ref, BLOB_SHA, { maxBytes: 10 });

    expect(mock.calls[0]?.url.pathname).toBe(
      `/repos/acme-org/demo.repo_1/git/blobs/${BLOB_SHA}`,
    );
    expect(mock.calls[0]?.url.search).toBe("");
    expect(mock.calls[0]?.url.hash).toBe("");
  });
});

describe("fetchGitBlobText — validation before request", () => {
  test("rejects invalid SHA values without making a request", async () => {
    const mock = createFetchMock(() => jsonResponse(blobPayload("ok")));
    const client = makeClient(mock.fetch);

    const invalidShas = [
      "",
      "b1",
      "A".repeat(40),
      "g".repeat(40),
      "a".repeat(41),
      "../".repeat(14),
      `${"a".repeat(40)}\u0000`,
    ];
    for (const sha of invalidShas) {
      await expect(
        fetchGitBlobText(client, REF, sha, { maxBytes: 10 }),
      ).rejects.toBeInstanceOf(GitHubInvalidDataError);
    }
    expect(mock.calls).toHaveLength(0);
  });

  test("rejects invalid repository refs and options without making a request", async () => {
    const mock = createFetchMock(() => jsonResponse(blobPayload("ok")));
    const client = makeClient(mock.fetch);
    const invalidRefs: RepositoryRef[] = [
      { owner: "", name: "demo", fullName: "/demo", canonicalUrl: "" },
      { owner: "acme/evil", name: "demo", fullName: "acme/evil/demo", canonicalUrl: "" },
      { owner: "acme", name: "..", fullName: "acme/..", canonicalUrl: "" },
    ];
    for (const ref of invalidRefs) {
      await expect(
        fetchGitBlobText(client, ref, BLOB_SHA, { maxBytes: 10 }),
      ).rejects.toBeInstanceOf(GitHubInvalidDataError);
    }

    for (const options of [
      { maxBytes: 0 },
      { maxBytes: 1.5 },
      { maxBytes: Number.NaN },
      { maxBytes: 10, expectedSizeBytes: -1 },
      { maxBytes: 10, expectedSizeBytes: 1.5 },
    ]) {
      await expect(
        fetchGitBlobText(client, REF, BLOB_SHA, options),
      ).rejects.toBeInstanceOf(GitHubError);
    }
    expect(mock.calls).toHaveLength(0);
  });

  test("rejects a tree-reported oversized blob before making a request", async () => {
    const mock = createFetchMock(() => jsonResponse(blobPayload("ok")));
    const client = makeClient(mock.fetch);

    const result = await fetchGitBlobText(client, REF, BLOB_SHA, {
      maxBytes: 10,
      expectedSizeBytes: 11,
    });

    expect(result).toMatchObject({ ok: false, reason: "too_large" });
    expect(mock.calls).toHaveLength(0);
  });
});

describe("fetchGitBlobText — response validation and content safety", () => {
  test("validates response structure and encoding", async () => {
    const cases: Array<{
      payload: unknown;
      reason: string;
    }> = [
      { payload: null, reason: "invalid_response" },
      { payload: [], reason: "invalid_response" },
      { payload: { encoding: "utf-8", content: base64("ok") }, reason: "invalid_encoding" },
      { payload: { size: 2, sha: BLOB_SHA }, reason: "invalid_encoding" },
      { payload: { encoding: "base64", size: 2, sha: BLOB_SHA }, reason: "invalid_response" },
      { payload: { encoding: "base64", content: 123, size: 2 }, reason: "invalid_response" },
    ];

    for (const item of cases) {
      const mock = createFetchMock(() => jsonResponse(item.payload));
      const client = makeClient(mock.fetch);
      const result = await fetchGitBlobText(client, REF, BLOB_SHA, {
        maxBytes: 10,
      });
      expect(result).toMatchObject({ ok: false, reason: item.reason });
    }
  });

  test("rejects malformed base64 strictly without leaking raw input", async () => {
    const marker = "SECRET_RAW_MARKER";
    const invalidContents = [
      "not base64!!!",
      "abc",
      "====",
      "A===",
      "TQ=A",
      "AB==",
      "AA=A",
      "é",
      `\t${marker}`,
    ];
    for (const content of invalidContents) {
      const payload = blobPayload("ok", { content, size: 2 });
      const mock = createFetchMock(() => jsonResponse(payload));
      const client = makeClient(mock.fetch);
      const result = await fetchGitBlobText(client, REF, BLOB_SHA, {
        maxBytes: 100,
      });
      expect(result).toMatchObject({ ok: false, reason: "invalid_base64" });
      if (!result.ok) {
        expect(result.message).not.toContain(marker);
        expect(result.message).not.toContain(content);
      }
    }
  });

  test("rejects invalid size metadata and inconsistent reported size", async () => {
    const invalidSizes = [-1, 2.5, "2", Number.MAX_SAFE_INTEGER + 1];
    for (const size of invalidSizes) {
      const mock = createFetchMock(() =>
        jsonResponse(blobPayload("ok", { size })),
      );
      const client = makeClient(mock.fetch);
      const result = await fetchGitBlobText(client, REF, BLOB_SHA, {
        maxBytes: 100,
      });
      expect(result).toMatchObject({ ok: false, reason: "invalid_response" });
    }

    const mismatchMock = createFetchMock(() =>
      jsonResponse(blobPayload("ok", { size: 3 })),
    );
    const mismatchClient = makeClient(mismatchMock.fetch);
    const mismatch = await fetchGitBlobText(
      mismatchClient,
      REF,
      BLOB_SHA,
      { maxBytes: 100 },
    );
    expect(mismatch).toMatchObject({ ok: false, reason: "size_mismatch" });
  });

  test("rejects SHA metadata mismatch and invalid SHA metadata type", async () => {
    const mismatchMock = createFetchMock(() =>
      jsonResponse(blobPayload("ok", { sha: "f".repeat(40) })),
    );
    const mismatch = await fetchGitBlobText(
      makeClient(mismatchMock.fetch),
      REF,
      BLOB_SHA,
      { maxBytes: 100 },
    );
    expect(mismatch).toMatchObject({ ok: false, reason: "sha_mismatch" });

    const invalidTypeMock = createFetchMock(() =>
      jsonResponse(blobPayload("ok", { sha: 123 })),
    );
    const invalidType = await fetchGitBlobText(
      makeClient(invalidTypeMock.fetch),
      REF,
      BLOB_SHA,
      { maxBytes: 100 },
    );
    expect(invalidType).toMatchObject({
      ok: false,
      reason: "invalid_response",
    });
  });

  test("enforces decoded byte limits with and without reported size", async () => {
    for (const includeSize of [true, false]) {
      const payload = blobPayload("0123456789");
      if (!includeSize) delete payload.size;
      const mock = createFetchMock(() => jsonResponse(payload));
      const result = await fetchGitBlobText(makeClient(mock.fetch), REF, BLOB_SHA, {
        maxBytes: 5,
      });
      expect(result).toMatchObject({ ok: false, reason: "too_large" });
    }
  });

  test("preserves the existing HTTP client response-size error", async () => {
    const mock = createFetchMock(() =>
      jsonResponse(blobPayload("a".repeat(200))),
    );
    const client = makeClient(mock.fetch, { maxResponseBytes: 80 });

    await expect(
      fetchGitBlobText(client, REF, BLOB_SHA, { maxBytes: 1_000 }),
    ).rejects.toBeInstanceOf(GitHubResponseTooLargeError);
  });

  test("rejects invalid UTF-8 and NUL-containing content without leaking raw data", async () => {
    const invalidUtf8 = new Uint8Array([0xff, 0xfe, 0xfd]);
    const utf8Mock = createFetchMock(() =>
      jsonResponse(blobPayload(invalidUtf8)),
    );
    const utf8Result = await fetchGitBlobText(
      makeClient(utf8Mock.fetch),
      REF,
      BLOB_SHA,
      { maxBytes: 100 },
    );
    expect(utf8Result).toMatchObject({ ok: false, reason: "invalid_content" });
    if (!utf8Result.ok) {
      expect(utf8Result.message).not.toContain(base64(invalidUtf8));
    }

    const nulpPayload = blobPayload("a\u0000b");
    const nulMock = createFetchMock(() => jsonResponse(nulpPayload));
    const nulResult = await fetchGitBlobText(
      makeClient(nulMock.fetch),
      REF,
      BLOB_SHA,
      { maxBytes: 100 },
    );
    expect(nulResult).toMatchObject({ ok: false, reason: "invalid_content" });
    if (!nulResult.ok) {
      expect(nulResult.message).not.toContain("a\u0000b");
      expect(nulResult.message).not.toContain(String(nulpPayload.content));
    }
  });
});

describe("fetchGitBlobText — HTTP errors and secret redaction", () => {
  test("preserves typed 404 and plain 403 errors without token leakage", async () => {
    const notFoundMock = createFetchMock(() => statusResponse(404));
    await expect(
      fetchGitBlobText(makeClient(notFoundMock.fetch, { token: TOKEN }), REF, BLOB_SHA, {
        maxBytes: 100,
      }),
    ).rejects.toBeInstanceOf(GitHubNotFoundError);

    const forbiddenMock = createFetchMock(() => statusResponse(403));
    try {
      await fetchGitBlobText(
        makeClient(forbiddenMock.fetch, { token: TOKEN }),
        REF,
        BLOB_SHA,
        { maxBytes: 100 },
      );
      throw new Error("expected forbidden error");
    } catch (error) {
      expect(error).toBeInstanceOf(GitHubForbiddenError);
      expect((error as Error).message).not.toContain(TOKEN);
    }
  });

  test("maps a rate-limit 403 to GitHubRateLimitError", async () => {
    const now = 1_000_000;
    const mock = createFetchMock(() =>
      statusResponse(403, {
        "x-ratelimit-remaining": "0",
        "x-ratelimit-reset": String(Math.floor(now / 1000) + 120),
      }),
    );
    const client = makeClient(mock.fetch, { now: () => now });

    try {
      await fetchGitBlobText(client, REF, BLOB_SHA, { maxBytes: 100 });
      throw new Error("expected rate limit error");
    } catch (error) {
      expect(error).toBeInstanceOf(GitHubRateLimitError);
      expect((error as GitHubRateLimitError).status).toBe(403);
      expect((error as GitHubRateLimitError).retryAfterSeconds).toBe(120);
    }
  });

  test("preserves server, network, and timeout error types", async () => {
    const serverMock = createFetchMock(() => statusResponse(503));
    await expect(
      fetchGitBlobText(makeClient(serverMock.fetch), REF, BLOB_SHA, {
        maxBytes: 100,
      }),
    ).rejects.toBeInstanceOf(GitHubServerError);

    const networkMock = createFetchMock(() => {
      throw new Error(`network failed for ${TOKEN}`);
    });
    try {
      await fetchGitBlobText(
        makeClient(networkMock.fetch, { token: TOKEN }),
        REF,
        BLOB_SHA,
        { maxBytes: 100 },
      );
      throw new Error("expected network error");
    } catch (error) {
      expect(error).toBeInstanceOf(GitHubNetworkError);
      const message = (error as Error).message;
      expect(message).not.toContain(TOKEN);
      expect(message).toContain("[REDACTED]");
    }

    const timeoutMock = createFetchMock(
      () => new Promise<Response>(() => {}),
    );
    await expect(
      fetchGitBlobText(
        makeClient(timeoutMock.fetch, {
          requestTimeoutMs: 20,
          maxRetries: 2,
        }),
        REF,
        BLOB_SHA,
        { maxBytes: 100 },
      ),
    ).rejects.toBeInstanceOf(GitHubTimeoutError);
    expect(timeoutMock.calls).toHaveLength(1);
  });
});

describe("fetchGitBlobText — cache bypass behavior", () => {
  test("does not read or write blob content in the generic response cache", async () => {
    const mock = createFetchMock((request) => {
      if (request.url.pathname.includes("/git/blobs/")) {
        return jsonResponse(blobPayload("cached?"), {
          headers: { etag: '"blob-etag"' },
        });
      }
      return jsonResponse({ ok: true }, { headers: { etag: '"probe-etag"' } });
    });
    const client = makeClient(mock.fetch, {
      cacheTtlMs: 60_000,
      now: () => 1000,
    });

    const first = await fetchGitBlobText(client, REF, BLOB_SHA, {
      maxBytes: 100,
    });
    const second = await fetchGitBlobText(client, REF, BLOB_SHA, {
      maxBytes: 100,
    });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(mock.calls).toHaveLength(2);
    expect(mock.calls[1]?.headers.get("if-none-match")).toBeNull();

    await client.requestJson("/repos/acme/cache-probe", undefined, {
      cache: false,
    });
    await client.requestJson("/repos/acme/cache-probe", undefined, {
      cache: false,
    });
    expect(mock.calls).toHaveLength(4);
    expect(mock.calls[3]?.headers.get("if-none-match")).toBeNull();

    await client.requestJson("/repos/acme/cache-probe");
    await client.requestJson("/repos/acme/cache-probe");
    expect(mock.calls).toHaveLength(5);
  });
});
