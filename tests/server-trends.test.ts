import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@repopulse/server";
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
  const directory = await mkdtemp(join(tmpdir(), "repopulse-trends-api-"));
  directories.push(directory);
  return createHistoryStore({ directory });
}

describe("GET /api/trends/:owner/:repo", () => {
  test("returns insufficient trends for empty history", async () => {
    const store = await tempHistory();
    const app = createApp({ historyStore: store });
    const res = await app.fetch(localRequest("http://localhost/api/trends/acme/unknown"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.overall.direction).toBe("insufficient_data");
    expect(body.risks.status).toBe("unavailable_from_stored_history");
    expect(body.codeQuality.status).toBe("unavailable_from_stored_history");
  });

  test("returns trends for existing history", async () => {
    const store = await tempHistory();
    await store.saveReport(makeReport("acme/demo", { analyzedAt: "2026-12-01T00:00:00.000Z", overallScore: 60 }));
    await store.saveReport(makeReport("acme/demo", { analyzedAt: "2026-12-02T00:00:00.000Z", overallScore: 70 }));
    const app = createApp({ historyStore: store });
    const res = await app.fetch(localRequest("http://localhost/api/trends/acme/demo"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.overall.direction).toBe("improving");
  });
});
