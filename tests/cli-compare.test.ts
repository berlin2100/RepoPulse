import { describe, expect, test } from "bun:test";
import { runCli, type CliDependencies, type CliIO, type WriteFlag } from "@repopulse/cli";
import { compareRepositories } from "@repopulse/comparison";
import type { RepositoryComparisonDTO } from "@repopulse/shared";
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

const REPORTS = {
  "acme/high": makeReport("acme/high", { overallScore: 92, coverage: 95 }),
  "acme/mid": makeReport("acme/mid", { overallScore: 81, coverage: 90 }),
  "acme/low": makeReport("acme/low", { overallScore: 64, coverage: 85 }),
};

function compareDeps(
  override: Partial<CliDependencies> = {},
): CliDependencies {
  return {
    compare: async (repositories) =>
      compareRepositories(repositories, {
        score: async (ref) => {
          const report = REPORTS[ref.fullName as keyof typeof REPORTS];
          if (report === undefined) throw new Error("missing fixture");
          return report;
        },
        now: () => new Date("2026-12-10T00:00:00.000Z"),
      }),
    ...override,
  };
}

describe("CLI compare — human output", () => {
  test("prints ranking, scores, all factors, and model version", async () => {
    const { io, stdout, stderr } = createIO();
    const code = await runCli(
      ["compare", "acme/low", "acme/high", "acme/mid"],
      io,
      compareDeps(),
    );

    expect(code).toBe(0);
    expect(stderr).toEqual([]);
    const output = stdout.join("");
    expect(output).toContain("Repositories: 3");
    expect(output).toContain("Comparable: yes");
    expect(output).toContain("Ranking:");
    expect(output).toContain("1. acme/high");
    expect(output).toContain("3. acme/low");
    expect(output).toContain("acme/high: 92 / 100");
    expect(output).toContain("Development Activity");
    expect(output).toContain("Model: 1.0.0");
    expect(output).toContain("Coverage: 95%");
  });

  test("prints per-item failures and still exits 0 for a partial result", async () => {
    const { io, stdout, stderr } = createIO();
    const code = await runCli(
      ["compare", "acme/high", "acme/missing"],
      io,
      {
        compare: async (repositories) =>
          compareRepositories(repositories, {
            score: async (ref) => {
              if (ref.fullName === "acme/missing") throw new Error("nope");
              return REPORTS["acme/high"] ?? makeReport("acme/high");
            },
            mapError: () => ({ code: "repository_not_found", message: "Not found." }),
          }),
      },
    );

    expect(code).toBe(0);
    expect(stdout.join("")).toContain("acme/missing: FAILED (repository_not_found)");
    expect(stderr.join("")).toContain("1 of 2 repositories failed");
  });

  test("exits 1 when every repository fails", async () => {
    const { io, stdout, stderr } = createIO();
    const code = await runCli(["compare", "acme/a", "acme/b"], io, {
      compare: async (repositories) =>
        compareRepositories(repositories, {
          score: async () => {
            throw new Error("down");
          },
          mapError: () => ({ code: "github_timeout", message: "Timed out." }),
        }),
    });

    expect(code).toBe(1);
    expect(stdout.join("")).toContain("FAILED");
    expect(stderr.join("")).toContain("No repositories could be compared.");
  });

  test("prints an explicit no-ranking message when scores are insufficient", async () => {
    const { io, stdout } = createIO();
    const code = await runCli(["compare", "acme/a", "acme/b"], io, {
      compare: async (repositories) =>
        compareRepositories(repositories, {
          score: async (ref) =>
            makeReport(ref.fullName, {
              overallScore: null,
              scoreLabel: "insufficient",
              available: false,
              coverage: 10,
            }),
        }),
    });

    expect(code).toBe(0);
    const output = stdout.join("");
    expect(output).toContain("Comparable: no");
    expect(output).toContain("Ranking: not available");
    expect(output).toContain("insufficient (no reliable score)");
  });
});

describe("CLI compare — JSON and output files", () => {
  test("prints only valid JSON with --json", async () => {
    const { io, stdout } = createIO();
    const code = await runCli(
      ["compare", "acme/high", "acme/low", "--json"],
      io,
      compareDeps(),
    );

    expect(code).toBe(0);
    const parsed = JSON.parse(stdout.join("")) as RepositoryComparisonDTO;
    expect(parsed.schemaVersion).toBe("1.0");
    expect(parsed.items).toHaveLength(2);
    expect(parsed.ranking[0]?.fullName).toBe("acme/high");
  });

  test("writes JSON with --output and reports the saved path", async () => {
    const writes: { path: string; content: string; flag: WriteFlag }[] = [];
    const { io, stdout } = createIO();
    const code = await runCli(
      ["compare", "acme/high", "acme/low", "--output", "comparison.json"],
      io,
      compareDeps({
        cwd: "/tmp/work",
        writeFile: async (path, content, flag) => {
          writes.push({ path, content, flag });
        },
      }),
    );

    expect(code).toBe(0);
    expect(writes).toHaveLength(1);
    expect(writes[0]?.path).toBe("/tmp/work/comparison.json");
    expect(writes[0]?.flag).toBe("wx");
    expect(JSON.parse(writes[0]?.content ?? "")).toMatchObject({
      schemaVersion: "1.0",
    });
    expect(stdout.join("")).toContain("Saved JSON comparison to: /tmp/work/comparison.json");
  });

  test("uses overwrite mode only with --force", async () => {
    const flags: WriteFlag[] = [];
    const { io } = createIO();
    await runCli(
      ["compare", "acme/high", "acme/low", "--output", "out.json", "--force"],
      io,
      compareDeps({
        writeFile: async (_path, _content, flag) => {
          flags.push(flag);
        },
      }),
    );

    expect(flags).toEqual(["w"]);
  });

  test("refuses to overwrite unless forced", async () => {
    const { io, stderr } = createIO();
    const existing = Object.assign(new Error("exists"), { code: "EEXIST" });
    const code = await runCli(
      ["compare", "acme/high", "acme/low", "--output", "out.json"],
      io,
      compareDeps({
        writeFile: async () => {
          throw existing;
        },
      }),
    );

    expect(code).toBe(1);
    expect(stderr.join("")).toContain("Refusing to overwrite");
  });
});

describe("CLI compare — validation", () => {
  test("rejects too few repositories", async () => {
    const { io, stderr } = createIO();
    const code = await runCli(["compare", "acme/one"], io, compareDeps());
    expect(code).toBe(1);
    expect(stderr.join("")).toContain("between 2 and 5");
  });

  test("rejects duplicates", async () => {
    const { io, stderr } = createIO();
    const code = await runCli(
      ["compare", "acme/one", "ACME/ONE"],
      io,
      compareDeps(),
    );
    expect(code).toBe(1);
    expect(stderr.join("")).toContain("Duplicate repository");
  });

  test("rejects unknown options and missing output values", async () => {
    const missing = createIO();
    expect(
      await runCli(["compare", "a/b", "c/d", "--output"], missing.io, compareDeps()),
    ).toBe(1);
    expect(missing.stderr.join("")).toContain("--output requires a file path");

    const unknown = createIO();
    expect(
      await runCli(["compare", "a/b", "c/d", "--nope"], unknown.io, compareDeps()),
    ).toBe(1);
    expect(unknown.stderr.join("")).toContain("Unknown option");
  });

  test("prints usage for --help", async () => {
    const { io, stdout } = createIO();
    expect(await runCli(["compare", "--help"], io)).toBe(0);
    expect(stdout.join("")).toContain("compare <owner/repo>");
  });
});
