import { describe, expect, test } from "bun:test";
import {
  GitHubAuthError,
  GitHubNetworkError,
  GitHubNotFoundError,
  GitHubRateLimitError,
  GitHubTimeoutError,
  type RepositoryRef,
} from "@repopulse/github";
import type { RepositorySnapshotDTO } from "@repopulse/shared";
import { createApp, type AnalyzeService } from "@repopulse/server";
import { buildSnapshot } from "./helpers/github";
import { localRequest } from "./helpers/local-request";

function analyzeRequest(body: string, method = "POST"): Request {
  const init: RequestInit = {
    method,
    headers: { "content-type": "application/json" },
  };
  if (method !== "GET") init.body = body;
  return localRequest("http://localhost/api/analyze", init);
}

function serviceReturning(
  snapshot: RepositorySnapshotDTO,
  onRef?: (ref: RepositoryRef) => void,
): AnalyzeService {
  return {
    analyze: async (ref) => {
      onRef?.(ref);
      return snapshot;
    },
  };
}

function serviceThrowing(error: unknown): AnalyzeService {
  return {
    analyze: async () => {
      throw error;
    },
  };
}

describe("POST /api/analyze — success", () => {
  test("returns a normalized snapshot", async () => {
    const snapshot = buildSnapshot();
    let received: RepositoryRef | null = null;
    const app = createApp({
      service: serviceReturning(snapshot, (ref) => {
        received = ref;
      }),
    });

    const response = await app.fetch(
      analyzeRequest(JSON.stringify({ repository: "acme/demo" })),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain(
      "application/json",
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual(snapshot);
    expect(received).not.toBeNull();
    expect((received as RepositoryRef | null)?.fullName).toBe("acme/demo");
  });

  test("accepts a GitHub URL and normalizes it", async () => {
    let received: RepositoryRef | null = null;
    const app = createApp({
      service: serviceReturning(buildSnapshot(), (ref) => {
        received = ref;
      }),
    });

    const response = await app.fetch(
      analyzeRequest(
        JSON.stringify({
          repository: "https://github.com/berlin2100/RepoPulse",
        }),
      ),
    );

    expect(response.status).toBe(200);
    expect((received as RepositoryRef | null)?.fullName).toBe(
      "berlin2100/RepoPulse",
    );
  });
});

describe("POST /api/analyze — request validation", () => {
  const app = createApp({ service: serviceReturning(buildSnapshot()) });

  test("rejects malformed JSON", async () => {
    const response = await app.fetch(analyzeRequest("{not json"));
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("invalid_json");
  });

  test("rejects an empty body", async () => {
    const response = await app.fetch(analyzeRequest(""));
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("invalid_json");
  });

  test("requires a repository string", async () => {
    for (const body of ["{}", JSON.stringify({ repository: 42 }), "[]"]) {
      const response = await app.fetch(analyzeRequest(body));
      expect(response.status).toBe(400);
      const parsed = (await response.json()) as { error: string };
      expect(parsed.error).toBe("invalid_request");
    }
  });

  test("returns typed repository validation errors", async () => {
    const response = await app.fetch(
      analyzeRequest(JSON.stringify({ repository: "-acme/demo" })),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as {
      error: string;
      details?: { reason?: string };
    };
    expect(body.error).toBe("invalid_repository");
    expect(body.details?.reason).toBe("invalid_owner");
  });

  test("rejects oversized request bodies", async () => {
    const small = createApp({
      service: serviceReturning(buildSnapshot()),
      maxBodyBytes: 10,
    });
    const response = await small.fetch(
      analyzeRequest(JSON.stringify({ repository: "acme/demo" })),
    );
    expect(response.status).toBe(413);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("payload_too_large");
  });

  test("rejects non-POST methods with 405 and Allow", async () => {
    const response = await app.fetch(analyzeRequest("", "GET"));
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("method_not_allowed");
  });
});

describe("POST /api/analyze — GitHub error mapping", () => {
  test("maps not-found to 404", async () => {
    const app = createApp({
      service: serviceThrowing(new GitHubNotFoundError("/repos/a/b")),
    });
    const response = await app.fetch(
      analyzeRequest(JSON.stringify({ repository: "acme/missing" })),
    );
    expect(response.status).toBe(404);
    const body = (await response.json()) as { error: string; message: string };
    expect(body.error).toBe("repository_not_found");
    expect(body.message).toContain("not found");
  });

  test("maps rate limits to 429 with Retry-After", async () => {
    const app = createApp({
      service: serviceThrowing(
        new GitHubRateLimitError({
          status: 429,
          retryAfterSeconds: 30,
          resetAt: "2026-12-09T01:00:00.000Z",
        }),
      ),
    });
    const response = await app.fetch(
      analyzeRequest(JSON.stringify({ repository: "acme/demo" })),
    );
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("30");
    const body = (await response.json()) as {
      error: string;
      details: { retryAfterSeconds: number; resetAt: string | null };
    };
    expect(body.error).toBe("github_rate_limited");
    expect(body.details.retryAfterSeconds).toBe(30);
  });

  test("maps timeouts to 504", async () => {
    const app = createApp({
      service: serviceThrowing(new GitHubTimeoutError(10_000)),
    });
    const response = await app.fetch(
      analyzeRequest(JSON.stringify({ repository: "acme/demo" })),
    );
    expect(response.status).toBe(504);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("github_timeout");
  });

  test("maps authentication and network failures to safe 502s", async () => {
    const auth = createApp({
      service: serviceThrowing(new GitHubAuthError()),
    });
    const authResponse = await auth.fetch(
      analyzeRequest(JSON.stringify({ repository: "acme/demo" })),
    );
    expect(authResponse.status).toBe(502);
    const authBody = (await authResponse.json()) as { error: string };
    expect(authBody.error).toBe("github_authentication_failed");

    const network = createApp({
      service: serviceThrowing(
        new GitHubNetworkError("token ghp_should_not_leak failed"),
      ),
    });
    const networkResponse = await network.fetch(
      analyzeRequest(JSON.stringify({ repository: "acme/demo" })),
    );
    expect(networkResponse.status).toBe(502);
    const networkBody = (await networkResponse.json()) as {
      error: string;
      message: string;
    };
    expect(networkBody.error).toBe("github_unreachable");
    expect(JSON.stringify(networkBody)).not.toContain("ghp_should_not_leak");
  });

  test("does not leak unexpected error details or stack traces", async () => {
    const app = createApp({
      service: serviceThrowing(new Error("secret internal failure")),
    });
    const response = await app.fetch(
      analyzeRequest(JSON.stringify({ repository: "acme/demo" })),
    );
    expect(response.status).toBe(500);
    const serialized = await response.text();
    expect(serialized).not.toContain("secret internal failure");
    expect(serialized).not.toContain("stack");
    const body = JSON.parse(serialized) as { error: string; message: string };
    expect(body.error).toBe("internal_error");
    expect(body.message).toBe("An unexpected server error occurred.");
  });
});
