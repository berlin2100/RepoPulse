import { describe, expect, test, afterEach } from "bun:test";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli, type CliIO } from "@repopulse/cli";
import { createHistoryStore } from "@repopulse/history";
import { makeReport } from "./helpers/reports";

const dirs: string[] = [];

afterEach(async () => {
  while (dirs.length > 0) {
    const d = dirs.pop();
    if (d) await rm(d, { recursive: true, force: true });
  }
});

function io(): { io: CliIO; stdout: string[]; stderr: string[] } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return { io: { stdout: (t) => stdout.push(t), stderr: (t) => stderr.push(t) }, stdout, stderr };
}

async function tempDataDir(): Promise<string> {
  const d = await mkdtemp(join(tmpdir(), "rpdata-"));
  dirs.push(d);
  return d;
}

describe("CLI trends", () => {
  test("prints human-readable trends for valid repo with history", async () => {
    const dataDir = await tempDataDir();
    const store = createHistoryStore({ directory: join(dataDir, "history", "repository-history-v1") });
    await store.saveReport(makeReport("acme/demo", { analyzedAt: "2026-12-01T00:00:00.000Z", overallScore: 60 }));
    await store.saveReport(makeReport("acme/demo", { analyzedAt: "2026-12-02T00:00:00.000Z", overallScore: 70 }));

    const { io: i, stdout, stderr } = io();
    const code = await runCli(["trends", "acme/demo"], i, { env: { REPOPULSE_DATA_DIR: dataDir } });
    expect(code).toBe(0);
    const out = stdout.join("");
    expect(out).toContain("Repository: acme/demo");
    expect(out).toContain("Overall trend:");
    expect(stderr.join("")).toBe("");
  });

  test("--json prints only JSON", async () => {
    const dataDir = await tempDataDir();
    const store = createHistoryStore({ directory: join(dataDir, "history", "repository-history-v1") });
    await store.saveReport(makeReport("acme/demo", { analyzedAt: "2026-12-01T00:00:00.000Z", overallScore: 60 }));
    await store.saveReport(makeReport("acme/demo", { analyzedAt: "2026-12-02T00:00:00.000Z", overallScore: 70 }));

    const { io: i, stdout } = io();
    const code = await runCli(["trends", "acme/demo", "--json"], i, { env: { REPOPULSE_DATA_DIR: dataDir } });
    expect(code).toBe(0);
    const parsed = JSON.parse(stdout.join(""));
    expect(parsed.overall.direction).toBe("improving");
  });

  test("empty/missing history returns insufficient trends (exit 0)", async () => {
    const dataDir = await tempDataDir();
    const { io: i, stdout } = io();
    const code = await runCli(["trends", "acme/none"], i, { env: { REPOPULSE_DATA_DIR: dataDir } });
    expect(code).toBe(0);
    const out = stdout.join("");
    expect(out).toContain("insufficient");
  });

  test("invalid repository argument returns exit 1", async () => {
    const dataDir = await tempDataDir();
    const { io: i, stderr } = io();
    const code = await runCli(["trends", "not-a-repo"], i, { env: { REPOPULSE_DATA_DIR: dataDir } });
    expect(code).toBe(1);
    expect(stderr.join("")).toContain("Invalid repository");
  });
});

  test("handles corrupt history file gracefully", async () => {
    const dataDir = await tempDataDir();
    const histDir = join(dataDir, "history", "repository-history-v1", "acme");
    await mkdir(histDir, { recursive: true });
    await writeFile(join(histDir, "demo.json"), "{ not valid json", "utf8");

    const { io: i } = io();
    const code = await runCli(["trends", "acme/demo"], i, { env: { REPOPULSE_DATA_DIR: dataDir } });
    // Should not crash; may warn or return insufficient
    expect([0, 1]).toContain(code);
  });

  test("--output writes JSON trends file", async () => {
    const dataDir = await tempDataDir();
    const store = createHistoryStore({ directory: join(dataDir, "history", "repository-history-v1") });
    await store.saveReport(makeReport("acme/demo", { analyzedAt: "2026-12-01T00:00:00.000Z", overallScore: 60 }));
    await store.saveReport(makeReport("acme/demo", { analyzedAt: "2026-12-02T00:00:00.000Z", overallScore: 70 }));

    const outPath = join(dataDir, "out-trends.json");
    const { io: i, stdout } = io();
    const code = await runCli(["trends", "acme/demo", "--output", outPath], i, { env: { REPOPULSE_DATA_DIR: dataDir } });
    expect(code).toBe(0);
    const txt = stdout.join("");
    expect(txt).toContain("Saved JSON trends to:");
  });
