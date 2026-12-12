import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  HISTORY_MAX_LIMIT,
  HISTORY_SCHEMA_VERSION,
  type RepositoryHistoryFileDTO,
} from "@repopulse/shared";
import {
  createHistoryStore,
  defaultHistoryDirectory,
  HistoryIdentifierError,
  HistoryQueryError,
  repositoryFilePath,
  type HistoryStore,
} from "@repopulse/history";
import { makeReport } from "./helpers/reports";

const directories: string[] = [];

async function tempStore(options: { maxRecords?: number } = {}): Promise<{
  store: HistoryStore;
  directory: string;
}> {
  const directory = await mkdtemp(join(tmpdir(), "repopulse-history-"));
  directories.push(directory);
  return {
    directory,
    store: createHistoryStore({ directory, ...options }),
  };
}

afterEach(async () => {
  while (directories.length > 0) {
    const directory = directories.pop();
    if (directory !== undefined) await rm(directory, { recursive: true, force: true });
  }
});

describe("history store — persistence", () => {
  test("writes a versioned envelope and preserves the report timestamp", async () => {
    const { store, directory } = await tempStore();
    const report = makeReport("acme/demo", {
      analyzedAt: "2026-12-09T10:00:00.000Z",
    });

    const record = await store.saveReport(report);
    expect(record).not.toBeNull();
    expect(record?.capturedAt).toBe(report.analyzedAt);
    expect(record?.overallScore).toBe(report.overallScore);
    expect(record?.scoreLabel).toBe(report.scoreLabel);
    expect(record?.scoringModelVersion).toBe(report.scoringModelVersion);

    const path = repositoryFilePath(directory, "acme/demo");
    const file = JSON.parse(await readFile(path, "utf8")) as RepositoryHistoryFileDTO;
    expect(file.schemaVersion).toBe(HISTORY_SCHEMA_VERSION);
    expect(file.repository.fullName).toBe("acme/demo");
    expect(file.records).toHaveLength(1);
    expect(file.records[0]?.capturedAt).toBe("2026-12-09T10:00:00.000Z");
  });

  test("returns records oldest first", async () => {
    const { store } = await tempStore();
    await store.saveReport(
      makeReport("acme/demo", {
        analyzedAt: "2026-12-09T00:00:00.000Z",
        overallScore: 70,
        coverage: 80,
      }),
    );
    await store.saveReport(
      makeReport("acme/demo", {
        analyzedAt: "2026-12-10T00:00:00.000Z",
        overallScore: 75,
        coverage: 81,
      }),
    );

    const response = await store.list("acme/demo");
    expect(response.records.map((record) => record.overallScore)).toEqual([70, 75]);
    expect(response.total).toBe(2);
    expect(response.schemaVersion).toBe(HISTORY_SCHEMA_VERSION);
  });

  test("skips an identical latest record but appends a changed one", async () => {
    const { store } = await tempStore();
    const report = makeReport("acme/demo", { overallScore: 70, coverage: 80 });

    expect(await store.saveReport(report)).not.toBeNull();
    expect(await store.saveReport(report)).toBeNull();
    expect(await store.count("acme/demo")).toBe(1);

    const changed = makeReport("acme/demo", { overallScore: 71, coverage: 80 });
    expect(await store.saveReport(changed)).not.toBeNull();
    expect(await store.count("acme/demo")).toBe(2);
  });

  test("prunes beyond the configured retention bound", async () => {
    const { store } = await tempStore({ maxRecords: 3 });
    for (let index = 0; index < 5; index += 1) {
      await store.saveReport(
        makeReport("acme/demo", {
          analyzedAt: new Date(Date.UTC(2026, 11, 1 + index)).toISOString(),
          overallScore: 60 + index,
          coverage: 80 + index,
        }),
      );
    }

    const response = await store.list("acme/demo");
    expect(response.total).toBe(3);
    expect(response.records.map((record) => record.overallScore)).toEqual([62, 63, 64]);
  });

  test("preserves an insufficient (null) score instead of writing zero", async () => {
    const { store } = await tempStore();
    const report = makeReport("acme/demo", {
      overallScore: null,
      scoreLabel: "insufficient",
      available: false,
      coverage: 20,
    });
    const record = await store.saveReport(report);

    expect(record?.overallScore).toBeNull();
    const response = await store.list("acme/demo");
    expect(response.records[0]?.overallScore).toBeNull();
    expect(response.records[0]?.scoreLabel).toBe("insufficient");
  });
});

describe("history store — bounded queries", () => {
  async function seeded(): Promise<HistoryStore> {
    const { store } = await tempStore();
    for (let index = 0; index < 5; index += 1) {
      await store.saveReport(
        makeReport("acme/demo", {
          analyzedAt: `2026-12-0${index + 1}T00:00:00.000Z`,
          overallScore: 60 + index,
          coverage: 80 + index,
        }),
      );
    }
    return store;
  }

  test("limit returns the newest records and reports the full total", async () => {
    const store = await seeded();
    const response = await store.list("acme/demo", { limit: 2 });

    expect(response.records.map((record) => record.overallScore)).toEqual([63, 64]);
    expect(response.total).toBe(5);
    expect(response.limit).toBe(2);
  });

  test("clamps an oversized limit defensively", async () => {
    const store = await seeded();
    const response = await store.list("acme/demo", { limit: HISTORY_MAX_LIMIT + 500 });
    expect(response.limit).toBe(HISTORY_MAX_LIMIT);
  });

  test("filters by inclusive from/to dates", async () => {
    const store = await seeded();
    const response = await store.list("acme/demo", {
      from: "2026-12-02T00:00:00.000Z",
      to: "2026-12-04T00:00:00.000Z",
    });

    expect(response.records.map((record) => record.overallScore)).toEqual([61, 62, 63]);
    expect(response.total).toBe(3);
    expect(response.from).toBe("2026-12-02T00:00:00.000Z");
    expect(response.to).toBe("2026-12-04T00:00:00.000Z");
  });

  test("rejects invalid limits and dates", async () => {
    const store = await seeded();
    await expect(store.list("acme/demo", { limit: 0 })).rejects.toBeInstanceOf(
      HistoryQueryError,
    );
    await expect(store.list("acme/demo", { limit: 1.5 })).rejects.toBeInstanceOf(
      HistoryQueryError,
    );
    await expect(store.list("acme/demo", { from: "not-a-date" })).rejects.toBeInstanceOf(
      HistoryQueryError,
    );
    await expect(
      store.list("acme/demo", {
        from: "2026-12-05T00:00:00.000Z",
        to: "2026-12-01T00:00:00.000Z",
      }),
    ).rejects.toBeInstanceOf(HistoryQueryError);
  });

  test("returns an empty response for an unknown repository", async () => {
    const { store } = await tempStore();
    const response = await store.list("acme/unknown");
    expect(response.records).toEqual([]);
    expect(response.total).toBe(0);
    expect(response.repository.fullName).toBe("acme/unknown");
  });
});

describe("history store — corruption and concurrency", () => {
  test("backs up a corrupt file and reports a warning", async () => {
    const { store, directory } = await tempStore();
    const path = repositoryFilePath(directory, "acme/demo");
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, "{not valid json", "utf8");

    const response = await store.list("acme/demo");
    expect(response.records).toEqual([]);
    expect(response.warnings[0]).toContain("corrupted");

    const files = await readdir(dirname(path));
    expect(files.some((file) => file.includes(".corrupt-"))).toBe(true);
    expect(await readFile(`${dirname(path)}/${files.find((file) => file.includes(".corrupt-"))}`, "utf8")).toBe(
      "{not valid json",
    );
  });

  test("backs up an unsupported schema instead of trusting it", async () => {
    const { store, directory } = await tempStore();
    const path = repositoryFilePath(directory, "acme/demo");
    await mkdir(dirname(path), { recursive: true });
    await writeFile(
      path,
      JSON.stringify({
        schemaVersion: "repository-history-v0",
        repository: { id: 1, name: "demo", fullName: "acme/demo", htmlUrl: "" },
        updatedAt: "2026-12-09T00:00:00.000Z",
        records: [],
      }),
      "utf8",
    );

    const response = await store.list("acme/demo");
    expect(response.warnings[0]).toContain("unsupported");
    const files = await readdir(dirname(path));
    expect(files.some((file) => file.includes(".unsupported-"))).toBe(true);
  });

  test("drops invalid records while keeping valid ones", async () => {
    const { store, directory } = await tempStore();
    const valid = store.recordFromReport(makeReport("acme/demo"));
    const path = repositoryFilePath(directory, "acme/demo");
    await mkdir(dirname(path), { recursive: true });
    await writeFile(
      path,
      JSON.stringify({
        schemaVersion: HISTORY_SCHEMA_VERSION,
        repository: valid.repository,
        updatedAt: "2026-12-09T00:00:00.000Z",
        records: [valid, { id: "broken" }],
      }),
      "utf8",
    );

    const response = await store.list("acme/demo");
    expect(response.records).toHaveLength(1);
    expect(response.records[0]?.id).toBe(valid.id);
    expect(response.warnings[0]).toContain("invalid");
  });

  test("serializes concurrent writes without losing records", async () => {
    const { store } = await tempStore();
    await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        store.saveReport(
          makeReport("acme/demo", {
            overallScore: 40 + index,
            coverage: 80,
            confidence: 80,
          }),
        ),
      ),
    );

    expect(await store.count("acme/demo")).toBe(20);
  });
});

describe("history store — identifiers and defaults", () => {
  test("repositoryFilePath rejects traversal and malformed names", () => {
    expect(() => repositoryFilePath("/data", "../etc/passwd")).toThrow(
      HistoryIdentifierError,
    );
    expect(() => repositoryFilePath("/data", "owner/../secret")).toThrow(
      HistoryIdentifierError,
    );
    expect(() => repositoryFilePath("/data", "owner")).toThrow(
      HistoryIdentifierError,
    );
    expect(() => repositoryFilePath("/data", "owner/name/extra")).toThrow(
      HistoryIdentifierError,
    );
  });

  test("list rejects an identifier that would escape the directory", async () => {
    const { store } = await tempStore();
    await expect(store.list("../etc")).rejects.toBeInstanceOf(HistoryIdentifierError);
  });

  test("defaultHistoryDirectory honors REPOPULSE_DATA_DIR", () => {
    const directory = defaultHistoryDirectory(
      { REPOPULSE_DATA_DIR: "/srv/repopulse" },
      "/tmp/project",
    );
    expect(directory).toBe(join("/srv/repopulse", "history", HISTORY_SCHEMA_VERSION));
  });

  test("defaultHistoryDirectory falls back to ./data", () => {
    const directory = defaultHistoryDirectory({}, "/tmp/project");
    expect(directory).toBe(join("/tmp/project", "data", "history", HISTORY_SCHEMA_VERSION));
  });
});
