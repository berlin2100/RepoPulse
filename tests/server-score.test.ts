import { describe, expect, test } from "bun:test";
import {
  GitHubAuthError,
  GitHubNotFoundError,
  GitHubRateLimitError,
  type RepositoryRef,
} from "@repopulse/github";
import type {
  RepositoryIntelligenceReportDTO,
  RepositorySnapshotDTO,
} from "@repopulse/shared";
import { scoreRepository } from "@repopulse/scoring";
import {
  createApp,
  type AnalyzeService,
  type ScoreService,
} from "@repopulse/server";
import { buildSnapshot } from "./helpers/github";
import { localRequest } from "./helpers/local-request";

function scoreRequest(body: string, method = "POST"): Request {
  const init: RequestInit = {
    method,
    headers: { "content-type": "application/json" },
  };
  if (method !== "GET") init.body = body;
  return localRequest("http://localhost/api/score", init);
}

function scoreServiceReturning(
  report: RepositoryIntelligenceReportDTO,
  onRef?: (ref: RepositoryRef) => void,
): ScoreService {
  return {
    score: async (ref) => {
      onRef?.(ref);
      return report;
    },
  };
}

function scoreServiceThrowing(error: unknown): ScoreService {
  return {
    score: async () => {
      throw error;
    },
  };
}

describe("POST /api/score — success", () => {
  test("returns a structured intelligence report", async () => {
    const snapshot = buildSnapshot();
    const report = scoreRepository(snapshot);
    let received: RepositoryRef | null = null;

    const app = createApp({
      scoreService: scoreServiceReturning(report, (ref) => {
        received = ref;
      }),
    });

    const response = await app.fetch(
      scoreRequest(JSON.stringify({ repository: "acme/demo" })),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");

    const body = (await response.json()) as RepositoryIntelligenceReportDTO;
    expect(body.schemaVersion).toBe("1.0");
    expect(body.scoringModelVersion).toBe("1.0.0");
    expect(body.repository.fullName).toBe("acme/demo");
    expect(body.factors).toHaveLength(5);
    expect(body.analyzedAt).toBe(snapshot.analyzedAt);
    const captured = received as RepositoryRef | null;
    expect(captured).not.toBeNull();
    expect(captured?.owner).toBe("acme");
    expect(captured?.name).toBe("demo");
    expect(captured?.fullName).toBe("acme/demo");
    expect(captured?.canonicalUrl).toBe("https://github.com/acme/demo");
  });

  test("reuses the injected ingestion service by default", async () => {
    const snapshot: RepositorySnapshotDTO = buildSnapshot({
      repository: { fullName: "reuse/demo", name: "demo" },
    });
    const service: AnalyzeService = {
      analyze: async () => snapshot,
    };

    const app = createApp({ service });
    const response = await app.fetch(
      scoreRequest(JSON.stringify({ repository: "reuse/demo" })),
    );
    expect(response.status).toBe(200);

    const body = (await response.json()) as RepositoryIntelligenceReportDTO;
    expect(body.repository.fullName).toBe("reuse/demo");
    expect(body.overallScore).not.toBeNull();
  });
});

describe("POST /api/score — validation", () => {
  const app = createApp({
    scoreService: scoreServiceReturning(scoreRepository(buildSnapshot())),
  });

  test("rejects non-POST methods", async () => {
    const response = await app.fetch(scoreRequest("", "GET"));
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });

  test("rejects invalid JSON", async () => {
    const response = await app.fetch(scoreRequest("{not json"));
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("invalid_json");
  });

  test("requires a repository string", async () => {
    const response = await app.fetch(scoreRequest("{}"));
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("invalid_request");
  });

  test("rejects invalid repository identifiers", async () => {
    const response = await app.fetch(
      scoreRequest(JSON.stringify({ repository: "not a repo" })),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("invalid_repository");
  });

  test("enforces the request body limit", async () => {
    const limited = createApp({
      scoreService: scoreServiceReturning(scoreRepository(buildSnapshot())),
      maxBodyBytes: 16,
    });
    const response = await limited.fetch(
      scoreRequest(
        JSON.stringify({ repository: "acme/demo", padding: "x".repeat(100) }),
      ),
    );
    expect(response.status).toBe(413);
  });
});

describe("POST /api/score — error handling", () => {
  test("maps not-found errors", async () => {
    const app = createApp({
      scoreService: scoreServiceThrowing(
        new GitHubNotFoundError("acme/missing"),
      ),
    });
    const response = await app.fetch(
      scoreRequest(JSON.stringify({ repository: "acme/missing" })),
    );
    expect(response.status).toBe(404);
  });

  test("maps rate limits and exposes retry metadata", async () => {
    const app = createApp({
      scoreService: scoreServiceThrowing(
        new GitHubRateLimitError({
          status: 429,
          retryAfterSeconds: 30,
          resetAt: "2026-12-09T01:00:00.000Z",
        }),
      ),
    });
    const response = await app.fetch(
      scoreRequest(JSON.stringify({ repository: "acme/demo" })),
    );
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("30");
    const body = (await response.json()) as {
      error: string;
      details: { retryAfterSeconds: number };
    };
    expect(body.error).toBe("github_rate_limited");
    expect(body.details.retryAfterSeconds).toBe(30);
  });

  test("does not leak the configured token", async () => {
    const secret = "ghp_super_secret_value";
    const app = createApp({
      env: { GITHUB_TOKEN: secret },
      scoreService: scoreServiceThrowing(new GitHubAuthError()),
    });
    const response = await app.fetch(
      scoreRequest(JSON.stringify({ repository: "acme/demo" })),
    );
    const text = await response.text();
    expect(response.status).toBe(502);
    expect(text).not.toContain(secret);
  });
});

describe("POST /api/score — history persistence failure observability", () => {
  test("logs a warning when history store saveReport rejects but returns 200", async () => {
    const snapshot = buildSnapshot();
    const report = scoreRepository(snapshot);
    const originalWarn = console.warn;
    const warns: string[] = [];
    console.warn = (...args) => warns.push(args.join(" "));

    try {
      const failingStore = {
        saveReport: async () => {
          throw new Error("disk full");
        },
      };

      const app = createApp({
        scoreService: scoreServiceReturning(report),
        historyStore: failingStore as unknown as import("@repopulse/history").HistoryStore,
      });

      const response = await app.fetch(
        localRequest("http://localhost/api/score", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ repository: "acme/demo" }),
        }),
      );

      expect(response.status).toBe(200);
      expect(warns.length).toBeGreaterThan(0);
      expect(warns[0]).toContain("[history] failed to persist score for acme/demo");
    } finally {
      console.warn = originalWarn;
    }
  });

  test("does not leak secrets in history persistence warning", async () => {
    const secret = "ghp_super_secret_value";
    const snapshot = buildSnapshot();
    const report = scoreRepository(snapshot);
    const originalWarn = console.warn;
    const warns: string[] = [];
    console.warn = (...args) => warns.push(args.join(" "));

    try {
      const failingStore = {
        saveReport: async () => {
          throw new Error(`disk full ${secret}`);
        },
      };

      const app = createApp({
        env: { GITHUB_TOKEN: secret },
        scoreService: scoreServiceReturning(report),
        historyStore: failingStore as unknown as import("@repopulse/history").HistoryStore,
      });

      const response = await app.fetch(
        localRequest("http://localhost/api/score", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ repository: "acme/demo" }),
        }),
      );

      expect(response.status).toBe(200);
      const warnText = warns.join("\n");
      expect(warnText).not.toContain(secret);
    } finally {
      console.warn = originalWarn;
    }
  });
});

describe("POST /api/analyze regression", () => {
  test("still returns a snapshot when scoring is configured", async () => {
    const snapshot = buildSnapshot();
    const app = createApp({
      service: { analyze: async () => snapshot },
      scoreService: scoreServiceReturning(scoreRepository(snapshot)),
    });
    const response = await app.fetch(
      localRequest("http://localhost/api/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ repository: "acme/demo" }),
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as RepositorySnapshotDTO;
    expect(body.schemaVersion).toBe("1.0");
    expect(body.repository.fullName).toBe("acme/demo");
  });
});
