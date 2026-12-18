import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  GitHubNotFoundError,
  GitHubRateLimitError,
  type RepositoryRef,
} from "@repopulse/github";
import type {
  RepositoryComparisonDTO,
  RepositoryIntelligenceReportDTO,
  RepositorySnapshotDTO,
} from "@repopulse/shared";
import {
  createApp,
  type ScoreService,
} from "@repopulse/server";
import { createHistoryStore, type HistoryStore } from "@repopulse/history";
import { makeReport } from "./helpers/reports";
import { localRequest } from "./helpers/local-request";

const directories: string[] = [];

afterEach(async () => {
  while (directories.length > 0) {
    const directory = directories.pop();
    if (directory !== undefined) await rm(directory, { recursive: true, force: true });
  }
});

async function tempHistory(): Promise<HistoryStore> {
  const directory = await mkdtemp(join(tmpdir(), "repopulse-server-history-"));
  directories.push(directory);
  return createHistoryStore({ directory });
}

function compareRequest(body: string, method = "POST"): Request {
  const init: RequestInit = {
    method,
    headers: { "content-type": "application/json" },
  };
  if (method !== "GET") init.body = body;
  return localRequest("http://localhost/api/compare", init);
}

function serviceFrom(
  reports: Record<string, RepositoryIntelligenceReportDTO>,
): ScoreService {
  return {
    score: async (ref: RepositoryRef) => {
      const report = reports[ref.fullName.toLowerCase()];
      if (report === undefined) throw new GitHubNotFoundError(ref.fullName);
      return report;
    },
  };
}

describe("POST /api/compare — success", () => {
  const reports: Record<string, RepositoryIntelligenceReportDTO> = {
    "acme/first": makeReport("acme/first", { overallScore: 91, coverage: 95 }),
    "acme/second": makeReport("acme/second", { overallScore: 84, coverage: 90 }),
    "acme/third": makeReport("acme/third", { overallScore: 70, coverage: 85 }),
  };
  const app = createApp({ scoreService: serviceFrom(reports) });

  test("returns a ranked comparison with every factor", async () => {
    const response = await app.fetch(
      compareRequest(
        JSON.stringify({
          repositories: ["acme/first", "acme/second", "acme/third"],
        }),
      ),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");

    const body = (await response.json()) as RepositoryComparisonDTO;
    expect(body.items).toHaveLength(3);
    expect(body.items.map((item) => item.rank)).toEqual([1, 2, 3]);
    expect(body.ranking.map((entry) => entry.fullName)).toEqual([
      "acme/first",
      "acme/second",
      "acme/third",
    ]);
    expect(body.items.every((item) => item.factors.length === 5)).toBe(true);
    expect(body.comparable).toBe(true);
  });

  test("accepts a single-item identifier array only when count is valid", async () => {
    const response = await app.fetch(
      compareRequest(JSON.stringify({ repositories: ["acme/first"] })),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("invalid_count");
  });

  test("rejects duplicates", async () => {
    const response = await app.fetch(
      compareRequest(
        JSON.stringify({ repositories: ["acme/first", "ACME/FIRST"] }),
      ),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("duplicate_repository");
  });

  test("rejects invalid identifiers", async () => {
    const response = await app.fetch(
      compareRequest(JSON.stringify({ repositories: ["acme/first", "nope"] })),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("invalid_repository");
  });

  test("rejects a missing repositories array and invalid JSON", async () => {
    const missing = await app.fetch(compareRequest(JSON.stringify({})));
    expect(missing.status).toBe(400);
    expect(((await missing.json()) as { error: string }).error).toBe(
      "invalid_request",
    );

    const invalid = await app.fetch(compareRequest("{not json"));
    expect(invalid.status).toBe(400);
    expect(((await invalid.json()) as { error: string }).error).toBe("invalid_json");
  });

  test("rejects non-POST methods with Allow", async () => {
    const response = await app.fetch(compareRequest("", "GET"));
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });

  test("enforces the body size limit", async () => {
    const limited = createApp({
      scoreService: serviceFrom(reports),
      maxBodyBytes: 32,
    });
    const response = await limited.fetch(
      compareRequest(
        JSON.stringify({
          repositories: ["acme/first", "acme/second"],
          padding: "x".repeat(200),
        }),
      ),
    );
    expect(response.status).toBe(413);
  });
});

describe("POST /api/compare — partial failures", () => {
  test("returns 200 with successful items and structured per-item errors", async () => {
    const reports: Record<string, RepositoryIntelligenceReportDTO> = {
      "acme/good": makeReport("acme/good", { overallScore: 88, coverage: 90 }),
      "acme/rl": makeReport("acme/rl", { overallScore: 77, coverage: 90 }),
    };
    const service: ScoreService = {
      score: async (ref) => {
        if (ref.fullName === "acme/missing") {
          throw new GitHubNotFoundError("acme/missing");
        }
        if (ref.fullName === "acme/rl") {
          throw new GitHubRateLimitError({
            status: 429,
            retryAfterSeconds: 30,
            resetAt: "2026-12-10T01:00:00.000Z",
          });
        }
        const report = reports[ref.fullName.toLowerCase()];
        if (report === undefined) throw new GitHubNotFoundError(ref.fullName);
        return report;
      },
    };
    const app = createApp({ scoreService: service });

    const response = await app.fetch(
      compareRequest(
        JSON.stringify({
          repositories: ["acme/good", "acme/missing", "acme/rl", "acme/unknown"],
        }),
      ),
    );
    expect(response.status).toBe(200);

    const body = (await response.json()) as RepositoryComparisonDTO;
    expect(body.items[0]?.status).toBe("success");
    expect(body.items[1]?.status).toBe("error");
    expect(body.items[1]?.error?.code).toBe("repository_not_found");
    expect(body.items[2]?.error?.code).toBe("github_rate_limited");
    expect(body.items[3]?.error?.code).toBe("repository_not_found");
    // One reliable score is not enough to rank, but the successful item is kept.
    expect(body.ranking).toEqual([]);
    expect(body.items[0]?.overallScore).not.toBeNull();
    expect(body.warnings.length).toBeGreaterThan(0);
  });

  test("does not leak a configured token through item errors", async () => {
    const secret = "ghp_super_secret_value";
    const app = createApp({
      env: { GITHUB_TOKEN: secret },
      scoreService: {
        score: async () => {
          throw new Error(`boom ${secret}`);
        },
      },
    });

    const response = await app.fetch(
      compareRequest(JSON.stringify({ repositories: ["a/one", "a/two"] })),
    );
    const text = await response.text();
    expect(text).not.toContain(secret);
  });
});

describe("POST /api/compare — history persistence", () => {
  test("stores successful reports in an injected history store", async () => {
    const store = await tempHistory();
    const reports: Record<string, RepositoryIntelligenceReportDTO> = {
      "acme/one": makeReport("acme/one", { overallScore: 70, coverage: 90 }),
      "acme/two": makeReport("acme/two", { overallScore: 80, coverage: 90 }),
    };
    const app = createApp({ scoreService: serviceFrom(reports), historyStore: store });

    const response = await app.fetch(
      compareRequest(JSON.stringify({ repositories: ["acme/one", "acme/two"] })),
    );
    expect(response.status).toBe(200);

    expect(await store.count("acme/one")).toBe(1);
    expect(await store.count("acme/two")).toBe(1);

    const history = await store.list("acme/two");
    expect(history.records[0]?.overallScore).toBe(80);
    expect(history.records[0]?.capturedAt).toBe(reports["acme/two"]?.analyzedAt);
  });

  test("does not persist failed items", async () => {
    const store = await tempHistory();
    const app = createApp({
      scoreService: {
        score: async (ref) => {
          if (ref.fullName === "acme/good") {
            return makeReport("acme/good", { overallScore: 60, coverage: 80 });
          }
          throw new GitHubNotFoundError(ref.fullName);
        },
      },
      historyStore: store,
    });

    const response = await app.fetch(
      compareRequest(JSON.stringify({ repositories: ["acme/good", "acme/bad"] })),
    );
    expect(response.status).toBe(200);
    expect(await store.count("acme/good")).toBe(1);
    expect(await store.count("acme/bad")).toBe(0);
  });
});

describe("POST /api/compare — history persistence failure observability", () => {
  test("logs a warning when history store saveReport rejects but returns 200", async () => {
    const originalWarn = console.warn;
    const warns: string[] = [];
    console.warn = (...args) => warns.push(args.join(" "));

    try {
      const failingStore = {
        saveReport: async () => {
          throw new Error("disk full");
        },
      };

      const reports: Record<string, RepositoryIntelligenceReportDTO> = {
        "acme/one": makeReport("acme/one", { overallScore: 70, coverage: 90 }),
        "acme/two": makeReport("acme/two", { overallScore: 80, coverage: 90 }),
      };

      const app = createApp({
        scoreService: serviceFrom(reports),
        historyStore: failingStore as unknown as import("@repopulse/history").HistoryStore,
      });

      const response = await app.fetch(
        compareRequest(JSON.stringify({ repositories: ["acme/one", "acme/two"] })),
      );

      expect(response.status).toBe(200);
      expect(warns.length).toBeGreaterThan(0);
      expect(warns.some((w) => w.includes("[history] failed to persist score for acme/one"))).toBe(true);
    } finally {
      console.warn = originalWarn;
    }
  });

  test("does not leak secrets in history persistence warning", async () => {
    const secret = "ghp_super_secret_value";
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
        scoreService: {
          score: async (ref) => makeReport(ref.fullName, { overallScore: 80, coverage: 90 }),
        },
        historyStore: failingStore as unknown as import("@repopulse/history").HistoryStore,
      });

      const response = await app.fetch(
        compareRequest(JSON.stringify({ repositories: ["acme/one", "acme/two"] })),
      );

      expect(response.status).toBe(200);
      const warnText = warns.join("\n");
      expect(warnText).not.toContain(secret);
    } finally {
      console.warn = originalWarn;
    }
  });
});

describe("comparison regression — existing endpoints still work", () => {
  test("GET /health remains available", async () => {
    const app = createApp({ scoreService: serviceFrom({}) });
    const response = await app.fetch(localRequest("http://localhost/health"));
    expect(response.status).toBe(200);
    expect(((await response.json()) as { status: string }).status).toBe("ok");
  });

  test("POST /api/score remains available", async () => {
    const app = createApp({
      scoreService: {
        score: async () => makeReport("acme/demo", { overallScore: 80, coverage: 90 }),
      },
    });
    const response = await app.fetch(
      localRequest("http://localhost/api/score", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ repository: "acme/demo" }),
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as RepositoryIntelligenceReportDTO;
    expect(body.overallScore).toBe(80);
  });
});

// Keeps the snapshot type referenced so this test file documents that compare
// is report-based, not snapshot-based.
export type CompareSnapshotProbe = RepositorySnapshotDTO;
