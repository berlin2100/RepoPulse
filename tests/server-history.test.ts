import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  RepositoryHistoryResponseDTO,
  RepositoryIntelligenceReportDTO,
} from "@repopulse/shared";
import { createApp, type ScoreService } from "@repopulse/server";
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
  const directory = await mkdtemp(join(tmpdir(), "repopulse-history-api-"));
  directories.push(directory);
  return createHistoryStore({ directory });
}

function historyRequest(
  path: string,
  method = "GET",
  body?: string,
): Request {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.headers = { "content-type": "application/json" };
    init.body = body;
  }
  return localRequest(`http://localhost${path}`, init);
}

async function seed(
  store: HistoryStore,
  fullName: string,
  scores: readonly number[],
): Promise<void> {
  for (let index = 0; index < scores.length; index += 1) {
    await store.saveReport(
      makeReport(fullName, {
        analyzedAt: `2026-12-0${index + 1}T00:00:00.000Z`,
        overallScore: scores[index] ?? 0,
        coverage: 80 + index,
      }),
    );
  }
}

describe("GET /api/history/:owner/:repo", () => {
  test("returns an empty response for an unknown repository", async () => {
    const store = await tempHistory();
    const app = createApp({ historyStore: store });

    const response = await app.fetch(historyRequest("/api/history/acme/unknown"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");

    const body = (await response.json()) as RepositoryHistoryResponseDTO;
    expect(body.repository.fullName).toBe("acme/unknown");
    expect(body.records).toEqual([]);
    expect(body.total).toBe(0);
    expect(body.limit).toBe(50);
    expect(body.from).toBeNull();
    expect(body.to).toBeNull();
  });

  test("returns stored records oldest first", async () => {
    const store = await tempHistory();
    await seed(store, "acme/demo", [70, 75, 80]);
    const app = createApp({ historyStore: store });

    const response = await app.fetch(historyRequest("/api/history/acme/demo"));
    const body = (await response.json()) as RepositoryHistoryResponseDTO;

    expect(body.records.map((record) => record.overallScore)).toEqual([70, 75, 80]);
    expect(body.total).toBe(3);
    expect(body.records[0]?.capturedAt).toBe("2026-12-01T00:00:00.000Z");
  });

  test("supports limit, from, and to query parameters", async () => {
    const store = await tempHistory();
    await seed(store, "acme/demo", [70, 75, 80, 85]);
    const app = createApp({ historyStore: store });

    const limited = await app.fetch(
      historyRequest("/api/history/acme/demo?limit=2"),
    );
    const limitedBody = (await limited.json()) as RepositoryHistoryResponseDTO;
    expect(limitedBody.records.map((record) => record.overallScore)).toEqual([80, 85]);
    expect(limitedBody.total).toBe(4);
    expect(limitedBody.limit).toBe(2);

    const ranged = await app.fetch(
      historyRequest(
        "/api/history/acme/demo?from=2026-12-02T00:00:00.000Z&to=2026-12-03T00:00:00.000Z",
      ),
    );
    const rangedBody = (await ranged.json()) as RepositoryHistoryResponseDTO;
    expect(rangedBody.records.map((record) => record.overallScore)).toEqual([75, 80]);
    expect(rangedBody.total).toBe(2);
    expect(rangedBody.from).toBe("2026-12-02T00:00:00.000Z");
    expect(rangedBody.to).toBe("2026-12-03T00:00:00.000Z");
  });

  test("validates query parameters", async () => {
    const store = await tempHistory();
    const app = createApp({ historyStore: store });

    for (const query of [
      "?limit=0",
      "?limit=201",
      "?limit=1.5",
      "?limit=abc",
      "?from=not-a-date",
      "?to=not-a-date",
      "?from=2026-12-05T00:00:00.000Z&to=2026-12-01T00:00:00.000Z",
    ]) {
      const response = await app.fetch(historyRequest(`/api/history/acme/demo${query}`));
      expect(response.status).toBe(400);
      expect(((await response.json()) as { error: string }).error).toBe("invalid_query");
    }
  });

  test("rejects non-GET methods", async () => {
    const store = await tempHistory();
    const app = createApp({ historyStore: store });

    const response = await app.fetch(historyRequest("/api/history/acme/demo", "POST"));
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET");
  });

  test("returns 404 for incomplete history paths", async () => {
    const app = createApp({ historyStore: await tempHistory() });

    const one = await app.fetch(historyRequest("/api/history/acme"));
    expect(one.status).toBe(404);

    const extra = await app.fetch(historyRequest("/api/history/acme/demo/extra"));
    expect(extra.status).toBe(404);
  });

  test("rejects traversal-like identifiers without touching storage", async () => {
    const app = createApp({ historyStore: await tempHistory() });

    // URL normalization collapses the encoded dot segments before routing. The
    // request must not reach storage, whether it is a 404 or a 400.
    const response = await app.fetch(
      historyRequest("/api/history/%2E%2E/secret"),
    );
    expect([400, 404]).toContain(response.status);
    const text = await response.text();
    expect(text).not.toContain("data/history");
    expect(text).not.toContain("/etc/");
  });

  test("returns an empty response when no store is configured", async () => {
    const report = makeReport("acme/demo", { overallScore: 80, coverage: 90 });
    const app = createApp({
      scoreService: { score: async () => report },
    });

    const response = await app.fetch(historyRequest("/api/history/acme/demo"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as RepositoryHistoryResponseDTO;
    expect(body.records).toEqual([]);
    expect(body.total).toBe(0);
  });
});

describe("/api/score history persistence", () => {
  function scoreRequest(body: string): Request {
    return localRequest("http://localhost/api/score", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
  }

  test("stores a successful score and skips an identical repeat", async () => {
    const store = await tempHistory();
    const report: RepositoryIntelligenceReportDTO = makeReport("acme/demo", {
      overallScore: 81,
      coverage: 92,
    });
    const app = createApp({
      scoreService: { score: async () => report },
      historyStore: store,
    });

    const first = await app.fetch(
      scoreRequest(JSON.stringify({ repository: "acme/demo" })),
    );
    expect(first.status).toBe(200);
    const second = await app.fetch(
      scoreRequest(JSON.stringify({ repository: "acme/demo" })),
    );
    expect(second.status).toBe(200);

    expect(await store.count("acme/demo")).toBe(1);

    const history = await app.fetch(historyRequest("/api/history/acme/demo"));
    const body = (await history.json()) as RepositoryHistoryResponseDTO;
    expect(body.records).toHaveLength(1);
    expect(body.records[0]?.overallScore).toBe(81);
    expect(body.records[0]?.overallScore).not.toBe(0);
  });

  test("does not persist failed score requests", async () => {
    const store = await tempHistory();
    const service: ScoreService = {
      score: async () => {
        throw new Error("boom");
      },
    };
    const app = createApp({ scoreService: service, historyStore: store });

    const response = await app.fetch(
      scoreRequest(JSON.stringify({ repository: "acme/demo" })),
    );
    expect(response.status).toBe(500);
    expect(await store.count("acme/demo")).toBe(0);
  });
});
