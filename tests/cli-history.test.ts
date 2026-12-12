import { describe, expect, test } from "bun:test";
import { runCli, type CliDependencies, type CliIO, type WriteFlag } from "@repopulse/cli";
import type {
  RepositoryHistoryRecordDTO,
  RepositoryHistoryResponseDTO,
  ScoreLabel,
} from "@repopulse/shared";
import { createHistoryStore } from "@repopulse/history";
import { makeReport } from "./helpers/reports";

function createIO(): { io: CliIO; stdout: string[]; stderr: string[] } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    io: {
      stdout: (text) => stdout.push(text),
      stderr: (text) => stderr.push(text),
    },
    stdout,
    stderr,
  };
}

const unusedStore = createHistoryStore({ directory: "/tmp/repopulse-unused-history" });

function record(
  fullName: string,
  overallScore: number | null,
  capturedAt: string,
  options: { label?: ScoreLabel; model?: string } = {},
): RepositoryHistoryRecordDTO {
  return unusedStore.recordFromReport(
    makeReport(fullName, {
      analyzedAt: capturedAt,
      overallScore,
      scoreLabel: options.label ?? (overallScore === null ? "insufficient" : "good"),
      available: overallScore !== null,
      coverage: 90,
      scoringModelVersion: options.model ?? "1.0.0",
    }),
  );
}

function response(
  records: RepositoryHistoryRecordDTO[],
  overrides: Partial<RepositoryHistoryResponseDTO> = {},
): RepositoryHistoryResponseDTO {
  const fullName = records[0]?.repository.fullName ?? "acme/demo";
  return {
    schemaVersion: "repository-history-v1",
    repository: { fullName, htmlUrl: `https://github.com/${fullName}` },
    records,
    total: records.length,
    limit: 50,
    from: null,
    to: null,
    warnings: [],
    ...overrides,
  };
}

function historyDeps(
  body: RepositoryHistoryResponseDTO,
  captured?: { fullName: string; query: Record<string, unknown> },
): CliDependencies {
  return {
    history: async (fullName, query) => {
      if (captured !== undefined) {
        captured.fullName = fullName;
        captured.query = { ...query };
      }
      return body;
    },
  };
}

describe("CLI history — human output", () => {
  const records = [
    record("acme/demo", 70, "2026-12-01T00:00:00.000Z"),
    record("acme/demo", 75.5, "2026-12-05T00:00:00.000Z"),
  ];

  test("prints current, previous, change, and records", async () => {
    const { io, stdout } = createIO();
    const code = await runCli(
      ["history", "acme/demo"],
      io,
      historyDeps(response(records)),
    );

    expect(code).toBe(0);
    const output = stdout.join("");
    expect(output).toContain("Repository: acme/demo");
    expect(output).toContain("Records: 2 shown of 2");
    expect(output).toContain("Current: 75.50 / 100 (good)");
    expect(output).toContain("Previous: 70 / 100 (good)");
    expect(output).toContain("Change: +5.50");
    expect(output).toContain("History (oldest first):");
    expect(output).toContain("2026-12-01T00:00:00.000Z: 70 / 100");
  });

  test("warns when records span model versions", async () => {
    const { io, stdout } = createIO();
    const mixed = [
      record("acme/demo", 70, "2026-12-01T00:00:00.000Z", { model: "1.0.0" }),
      record("acme/demo", 75, "2026-12-05T00:00:00.000Z", { model: "2.0.0" }),
    ];
    const code = await runCli(
      ["history", "acme/demo"],
      io,
      historyDeps(response(mixed)),
    );

    expect(code).toBe(0);
    expect(stdout.join("")).toContain("multiple scoring model versions (1.0.0, 2.0.0)");
  });

  test("prints an empty-state message and exits 0", async () => {
    const { io, stdout } = createIO();
    const code = await runCli(
      ["history", "acme/empty"],
      io,
      historyDeps(
        response([], {
          repository: { fullName: "acme/empty", htmlUrl: null },
        }),
      ),
    );

    expect(code).toBe(0);
    expect(stdout.join("")).toContain("No history records were found");
  });

  test("shows insufficient current records without inventing a number", async () => {
    const { io, stdout } = createIO();
    const records = [
      record("acme/demo", 70, "2026-12-01T00:00:00.000Z"),
      record("acme/demo", null, "2026-12-05T00:00:00.000Z"),
    ];
    const code = await runCli(
      ["history", "acme/demo"],
      io,
      historyDeps(response(records)),
    );

    expect(code).toBe(0);
    const output = stdout.join("");
    expect(output).toContain("2026-12-05T00:00:00.000Z: insufficient");
    expect(output).not.toContain("2026-12-05T00:00:00.000Z: 0");
  });
});

describe("CLI history — JSON, queries, and output", () => {
  const records = [record("acme/demo", 80, "2026-12-05T00:00:00.000Z")];

  test("prints only valid JSON with --json", async () => {
    const { io, stdout } = createIO();
    const code = await runCli(
      ["history", "acme/demo", "--json"],
      io,
      historyDeps(response(records)),
    );

    expect(code).toBe(0);
    const parsed = JSON.parse(stdout.join("")) as RepositoryHistoryResponseDTO;
    expect(parsed.schemaVersion).toBe("repository-history-v1");
    expect(parsed.records).toHaveLength(1);
    expect(parsed.records[0]?.overallScore).toBe(80);
  });

  test("forwards limit, from, and to to the history dependency", async () => {
    const captured = { fullName: "", query: {} as Record<string, unknown> };
    const { io } = createIO();
    const code = await runCli(
      [
        "history",
        "https://github.com/acme/demo",
        "--limit",
        "7",
        "--from",
        "2026-12-01T00:00:00.000Z",
        "--to",
        "2026-12-31T00:00:00.000Z",
      ],
      io,
      historyDeps(response(records), captured),
    );

    expect(code).toBe(0);
    expect(captured.fullName).toBe("acme/demo");
    expect(captured.query).toEqual({
      limit: 7,
      from: "2026-12-01T00:00:00.000Z",
      to: "2026-12-31T00:00:00.000Z",
    });
  });

  test("writes JSON with --output", async () => {
    const writes: { path: string; content: string; flag: WriteFlag }[] = [];
    const { io, stdout } = createIO();
    const code = await runCli(
      ["history", "acme/demo", "--output", "history.json"],
      io,
      {
        ...historyDeps(response(records)),
        cwd: "/tmp/work",
        writeFile: async (path, content, flag) => {
          writes.push({ path, content, flag });
        },
      },
    );

    expect(code).toBe(0);
    expect(writes[0]?.path).toBe("/tmp/work/history.json");
    expect(writes[0]?.flag).toBe("wx");
    expect(JSON.parse(writes[0]?.content ?? "")).toMatchObject({
      schemaVersion: "repository-history-v1",
    });
    expect(stdout.join("")).toContain("Saved JSON history to: /tmp/work/history.json");
  });
});

describe("CLI history — validation and failures", () => {
  const records = [record("acme/demo", 80, "2026-12-05T00:00:00.000Z")];

  test("requires a repository identifier", async () => {
    const { io, stderr } = createIO();
    const code = await runCli(["history"], io, historyDeps(response(records)));
    expect(code).toBe(1);
    expect(stderr.join("")).toContain("repository identifier is required");
  });

  test("rejects an invalid repository identifier", async () => {
    const { io, stderr } = createIO();
    const code = await runCli(
      ["history", "not a repo"],
      io,
      historyDeps(response(records)),
    );
    expect(code).toBe(1);
    expect(stderr.join("")).toContain("Invalid repository");
  });

  test("validates limit and date flags", async () => {
    for (const args of [
      ["history", "acme/demo", "--limit", "0"],
      ["history", "acme/demo", "--limit", "201"],
      ["history", "acme/demo", "--limit", "abc"],
      ["history", "acme/demo", "--from", "nope"],
      ["history", "acme/demo", "--to", "nope"],
      [
        "history",
        "acme/demo",
        "--from",
        "2026-12-05T00:00:00.000Z",
        "--to",
        "2026-12-01T00:00:00.000Z",
      ],
    ]) {
      const { io, stderr } = createIO();
      expect(await runCli(args, io, historyDeps(response(records)))).toBe(1);
      expect(stderr.join("")).toContain("--");
    }
  });

  test("rejects multiple repository identifiers", async () => {
    const { io, stderr } = createIO();
    const code = await runCli(
      ["history", "a/b", "c/d"],
      io,
      historyDeps(response(records)),
    );
    expect(code).toBe(1);
    expect(stderr.join("")).toContain("Only one repository identifier");
  });

  test("maps a dependency failure to exit 1 and redacts secrets", async () => {
    const secret = "ghp_super_secret_value";
    const { io, stderr } = createIO();
    const code = await runCli(
      ["history", "acme/demo"],
      io,
      {
        env: { GITHUB_TOKEN: secret },
        history: async () => {
          throw new Error(`storage failure ${secret}`);
        },
      },
    );

    expect(code).toBe(1);
    expect(stderr.join("")).toContain("History lookup failed");
    expect(stderr.join("")).not.toContain(secret);
  });

  test("prints usage for --help", async () => {
    const { io, stdout } = createIO();
    expect(await runCli(["history", "--help"], io)).toBe(0);
    expect(stdout.join("")).toContain("history <owner/repository>");
  });
});
