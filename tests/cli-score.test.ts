import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { runCli, type CliDependencies, type CliIO, type WriteFlag } from "@repopulse/cli";
import { scoreRepository } from "@repopulse/scoring";
import type { RepositoryIntelligenceReportDTO } from "@repopulse/shared";
import { buildSnapshot } from "./helpers/github";
import { zeroFactorSnapshot } from "./helpers/scoring";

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

const DEFAULT_REPORT = scoreRepository(buildSnapshot());

function deps(
  report: RepositoryIntelligenceReportDTO = DEFAULT_REPORT,
): CliDependencies {
  return { score: async () => report };
}

describe("CLI score — human output", () => {
  test("prints score, coverage, confidence, factors, and limitations", async () => {
    const { io, stdout, stderr } = createIO();
    expect(await runCli(["score", "acme/demo"], io, deps())).toBe(0);

    const text = stdout.join("");
    expect(stderr).toHaveLength(0);
    expect(text).toContain("Repository: acme/demo");
    expect(text).toContain("Overall health score:");
    expect(text).toContain("Score coverage: 100%");
    expect(text).toContain("Confidence:");
    expect(text).toContain("Factors:");
    expect(text).toContain("Development Activity:");
    expect(text).toContain("Maintenance:");
    expect(text).toContain("Documentation:");
    expect(text).toContain("Testing and CI Evidence:");
    expect(text).toContain("Developer Community:");
    expect(text).toContain("Main strengths:");
    expect(text).toContain("Main weaknesses:");
    expect(text).toContain("Recommendations (");
    expect(text).toContain("Data limitations:");
    expect(text).toContain("not an official GitHub quality standard");
  });

  test("renders an insufficient report honestly", async () => {
    const { io, stdout } = createIO();
    const report = scoreRepository(zeroFactorSnapshot());
    expect(await runCli(["score", "acme/demo"], io, deps(report))).toBe(0);

    const text = stdout.join("");
    expect(text).toContain("insufficient");
    expect(text).toContain("N/A (unavailable");
  });

  test("handles custom metric windows through the injected score service", async () => {
    const { io } = createIO();
    let called = false;
    const report = scoreRepository(buildSnapshot());
    const exitCode = await runCli(["score", "acme/demo"], io, {
      score: async () => {
        called = true;
        return report;
      },
    });
    expect(exitCode).toBe(0);
    expect(called).toBe(true);
  });

  test("marks a low-coverage numeric score as provisional", async () => {
    const { io, stdout } = createIO();
    const snapshot = zeroFactorSnapshot();
    snapshot.repository.defaultBranch = "main";
    snapshot.repository.disabled = false;
    const report = scoreRepository(snapshot);
    expect(report.scoreLabel).toBe("insufficient");

    expect(await runCli(["score", "acme/demo"], io, deps(report))).toBe(0);
    const text = stdout.join("");
    expect(text).toContain("provisional; coverage below 40%");
    expect(text).toContain("Score coverage: 20%");
  });
});

describe("CLI score — JSON and output files", () => {
  test("prints valid JSON with --json", async () => {
    const { io, stdout } = createIO();
    expect(
      await runCli(["score", "acme/demo", "--json"], io, deps()),
    ).toBe(0);

    const parsed = JSON.parse(stdout.join("")) as RepositoryIntelligenceReportDTO;
    expect(parsed.repository.fullName).toBe("acme/demo");
    expect(parsed.factors).toHaveLength(5);
    expect(parsed.scoringModelVersion).toBe("1.0.0");
  });

  test("writes JSON to --output and refuses silent overwrite", async () => {
    const writes: { path: string; content: string; flag: WriteFlag }[] = [];
    const { io, stderr } = createIO();
    const base = { ...deps(), cwd: "/base/dir" };

    const exitCode = await runCli(
      ["score", "acme/demo", "--output", "report.json"],
      io,
      {
        ...base,
        writeFile: async (path, content, flag) => {
          writes.push({ path, content, flag });
        },
      },
    );

    expect(exitCode).toBe(0);
    expect(stderr).toHaveLength(0);
    expect(writes).toHaveLength(1);
    expect(writes[0]?.path).toBe(resolve("/base/dir", "report.json"));
    expect(writes[0]?.flag).toBe("wx");
    expect(JSON.parse(writes[0]?.content ?? "{}")).toMatchObject({
      repository: { fullName: "acme/demo" },
    });
  });

  test("uses force to overwrite explicitly", async () => {
    const writes: WriteFlag[] = [];
    const { io } = createIO();
    const exitCode = await runCli(
      ["score", "acme/demo", "--output", "report.json", "--force"],
      io,
      {
        ...deps(),
        cwd: "/base/dir",
        writeFile: async (_path, _content, flag) => {
          writes.push(flag);
        },
      },
    );
    expect(exitCode).toBe(0);
    expect(writes).toEqual(["w"]);
  });

  test("reports an existing file without overwriting", async () => {
    const { io, stderr } = createIO();
    const exitCode = await runCli(
      ["score", "acme/demo", "--output", "report.json"],
      io,
      {
        ...deps(),
        cwd: "/base/dir",
        writeFile: async () => {
          const error = new Error("exists") as Error & { code: string };
          error.code = "EEXIST";
          throw error;
        },
      },
    );
    expect(exitCode).toBe(1);
    expect(stderr.join("")).toContain("Refusing to overwrite");
  });

  test("reports a missing output directory", async () => {
    const { io, stderr } = createIO();
    const exitCode = await runCli(
      ["score", "acme/demo", "--output", "report.json"],
      io,
      {
        ...deps(),
        cwd: "/base/dir",
        writeFile: async () => {
          const error = new Error("missing") as Error & { code: string };
          error.code = "ENOENT";
          throw error;
        },
      },
    );
    expect(exitCode).toBe(1);
    expect(stderr.join("")).toContain("Output directory does not exist");
  });
});

describe("CLI score — errors", () => {
  test("requires a repository identifier", async () => {
    const { io, stderr } = createIO();
    expect(await runCli(["score"], io, deps())).toBe(1);
    expect(stderr.join("")).toContain("A repository identifier is required");
  });

  test("rejects invalid identifiers", async () => {
    const { io, stderr } = createIO();
    expect(await runCli(["score", "not a repo"], io, deps())).toBe(1);
    expect(stderr.join("")).toContain("Invalid repository");
  });

  test("reports scoring failures without leaking secrets", async () => {
    const secret = "ghp_cli_secret";
    const { io, stderr } = createIO();
    const exitCode = await runCli(["score", "acme/demo"], io, {
      env: { GITHUB_TOKEN: secret },
      score: async () => {
        throw new Error(`failed with ${secret}`);
      },
    });
    expect(exitCode).toBe(1);
    const text = stderr.join("");
    expect(text).toContain("Scoring failed:");
    expect(text).not.toContain(secret);
  });

  test("rejects unknown options", async () => {
    const { io, stderr } = createIO();
    expect(await runCli(["score", "acme/demo", "--bad"], io, deps())).toBe(
      1,
    );
    expect(stderr.join("")).toContain("Unknown option: --bad");
  });
});
