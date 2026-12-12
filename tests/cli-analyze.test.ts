import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli } from "@repopulse/cli";
import type { CliIO, WriteFlag } from "@repopulse/cli";
import {
  parseRepositoryInput,
  type RepositoryRef,
} from "@repopulse/github";
import type { RepositorySnapshotDTO } from "@repopulse/shared";
import { buildSnapshot } from "./helpers/github";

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

function fixedAnalyze(
  snapshot: RepositorySnapshotDTO = buildSnapshot(),
  onRef?: (ref: RepositoryRef) => void,
): (ref: RepositoryRef) => Promise<RepositorySnapshotDTO> {
  return async (ref) => {
    onRef?.(ref);
    return snapshot;
  };
}

async function withTempDir(
  run: (directory: string) => Promise<void>,
): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), "repopulse-cli-"));
  try {
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

describe("CLI analyze — human-readable output", () => {
  test("prints the repository summary", async () => {
    const { io, stdout, stderr } = createIO();
    let received: RepositoryRef | null = null;

    const code = await runCli(
      ["analyze", "acme/demo"],
      io,
      { analyze: fixedAnalyze(buildSnapshot(), (ref) => {
        received = ref;
      }) },
    );

    expect(code).toBe(0);
    expect(stderr).toHaveLength(0);
    const output = stdout.join("");
    expect(output).toContain("Repository: acme/demo");
    expect(output).toContain("Stars: 1234 | Forks: 42 | Open issues: 7");
    expect(output).toContain("Main language: TypeScript");
    expect(output).toContain("Commits collected: 1");
    expect(output).toContain("Contributors collected: 1");
    expect(output).toContain("File tree entries: 2");
    expect(output).toContain("Warnings: none");
    expect(output).toContain("Snapshot schema: 1.0");
    expect((received as RepositoryRef | null)?.fullName).toBe("acme/demo");
  });

  test("accepts a GitHub URL", async () => {
    const { io, stdout } = createIO();
    let received: RepositoryRef | null = null;

    const code = await runCli(
      ["analyze", "https://github.com/berlin2100/RepoPulse"],
      io,
      { analyze: fixedAnalyze(buildSnapshot(), (ref) => {
        received = ref;
      }) },
    );

    expect(code).toBe(0);
    expect((received as RepositoryRef | null)?.fullName).toBe(
      "berlin2100/RepoPulse",
    );
    expect(stdout.join("")).toContain("Repository: acme/demo");
  });

  test("prints collection warnings", async () => {
    const { io, stdout } = createIO();
    const snapshot = buildSnapshot({
      collectionWarnings: [
        { code: "languages_unavailable", message: "Could not collect languages." },
      ],
    });

    const code = await runCli(["analyze", "acme/demo"], io, {
      analyze: fixedAnalyze(snapshot),
    });

    expect(code).toBe(0);
    const output = stdout.join("");
    expect(output).toContain("Warnings (1):");
    expect(output).toContain("languages_unavailable");
  });
});

describe("CLI analyze — JSON output", () => {
  test("--json prints only machine-readable JSON", async () => {
    const { io, stdout, stderr } = createIO();
    const snapshot = buildSnapshot();

    const code = await runCli(
      ["analyze", "acme/demo", "--json"],
      io,
      { analyze: fixedAnalyze(snapshot) },
    );

    expect(code).toBe(0);
    expect(stderr).toHaveLength(0);
    expect(JSON.parse(stdout.join(""))).toEqual(snapshot);
  });

  test("handles invalid repository input", async () => {
    const { io, stdout, stderr } = createIO();
    const code = await runCli(["analyze", "acme-/demo"], io, {
      analyze: fixedAnalyze(),
    });

    expect(code).toBe(1);
    expect(stdout).toHaveLength(0);
    expect(stderr.join("")).toContain("Invalid repository (invalid_owner)");
  });

  test("redacts the token from analysis failures", async () => {
    const { io, stderr } = createIO();
    const token = "ghp_cli_secret_token";

    const code = await runCli(
      ["analyze", "acme/demo"],
      io,
      {
        env: { GITHUB_TOKEN: token },
        analyze: async () => {
          throw new Error(`upstream failed with ${token}`);
        },
      },
    );

    expect(code).toBe(1);
    const errorText = stderr.join("");
    expect(errorText).not.toContain(token);
    expect(errorText).toContain("[REDACTED]");
  });
});

describe("CLI analyze — argument validation", () => {
  test("rejects a missing --output value", async () => {
    const result = createIO();
    const code = await runCli(["analyze", "acme/demo", "--output"], result.io, {
      analyze: fixedAnalyze(),
    });
    expect(code).toBe(1);
    expect(result.stderr.join("")).toContain("--output requires a file path");
  });

  test("rejects unknown options", async () => {
    const result = createIO();
    const code = await runCli(
      ["analyze", "acme/demo", "--verbose"],
      result.io,
      { analyze: fixedAnalyze() },
    );
    expect(code).toBe(1);
    expect(result.stderr.join("")).toContain("Unknown option: --verbose");
  });

  test("rejects multiple identifiers", async () => {
    const result = createIO();
    const code = await runCli(["analyze", "acme/demo", "acme/other"], result.io, {
      analyze: fixedAnalyze(),
    });
    expect(code).toBe(1);
    expect(result.stderr.join("")).toContain(
      "Only one repository identifier",
    );
  });

  test("supports --help after analyze", async () => {
    const result = createIO();
    const code = await runCli(["analyze", "--help"], result.io, {
      analyze: fixedAnalyze(),
    });
    expect(code).toBe(0);
    expect(result.stdout.join("")).toContain("Analyze and score options:");
  });
});

describe("CLI analyze — output files", () => {
  test("writes JSON with an exclusive flag by default", async () => {
    const { io, stdout } = createIO();
    const writes: Array<{ path: string; content: string; flag: WriteFlag }> = [];

    const code = await runCli(
      ["analyze", "acme/demo", "--output", "report.json"],
      io,
      {
        cwd: "/reports",
        analyze: fixedAnalyze(),
        writeFile: async (path, content, flag) => {
          writes.push({ path, content, flag });
        },
      },
    );

    expect(code).toBe(0);
    expect(writes).toHaveLength(1);
    expect(writes[0]?.path).toBe("/reports/report.json");
    expect(writes[0]?.flag).toBe("wx");
    expect(JSON.parse(writes[0]?.content ?? "{}")).toEqual(buildSnapshot());
    expect(stdout.join("")).toContain(
      "Saved JSON report to: /reports/report.json",
    );
  });

  test("uses the overwrite flag only with --force", async () => {
    const { io } = createIO();
    const flags: WriteFlag[] = [];

    const code = await runCli(
      ["analyze", "acme/demo", "--output", "report.json", "--force"],
      io,
      {
        cwd: "/reports",
        analyze: fixedAnalyze(),
        writeFile: async (_path, _content, flag) => {
          flags.push(flag);
        },
      },
    );

    expect(code).toBe(0);
    expect(flags).toEqual(["w"]);
  });

  test("refuses to overwrite an existing file", async () => {
    const { io, stderr } = createIO();

    const code = await runCli(
      ["analyze", "acme/demo", "--output", "report.json"],
      io,
      {
        cwd: "/reports",
        analyze: fixedAnalyze(),
        writeFile: async () => {
          throw Object.assign(new Error("exists"), { code: "EEXIST" });
        },
      },
    );

    expect(code).toBe(1);
    expect(stderr.join("")).toContain("Refusing to overwrite existing file");
    expect(stderr.join("")).toContain("--force");
  });

  test("reports directory and missing-parent errors", async () => {
    for (const [code, expected] of [
      ["EISDIR", "Output path is a directory"],
      ["ENOENT", "Output directory does not exist"],
    ] as const) {
      const { io, stderr } = createIO();
      const exitCode = await runCli(
        ["analyze", "acme/demo", "--output", "report.json"],
        io,
        {
          cwd: "/reports",
          analyze: fixedAnalyze(),
          writeFile: async () => {
            throw Object.assign(new Error(code), { code });
          },
        },
      );
      expect(exitCode).toBe(1);
      expect(stderr.join("")).toContain(expected);
    }
  });

  test("writes and overwrites real files safely", async () => {
    await withTempDir(async (directory) => {
      const first = createIO();
      const code = await runCli(
        ["analyze", "acme/demo", "--output", "report.json"],
        first.io,
        { cwd: directory, analyze: fixedAnalyze() },
      );
      expect(code).toBe(0);

      const filePath = join(directory, "report.json");
      const saved = JSON.parse(await readFile(filePath, "utf8")) as unknown;
      expect(saved).toEqual(buildSnapshot());

      const second = createIO();
      const secondCode = await runCli(
        ["analyze", "acme/demo", "--output", "report.json"],
        second.io,
        { cwd: directory, analyze: fixedAnalyze() },
      );
      expect(secondCode).toBe(1);
      expect(second.stderr.join("")).toContain("Refusing to overwrite");

      const third = createIO();
      const changed = buildSnapshot({ analyzedAt: "2026-12-09T12:00:00.000Z" });
      const thirdCode = await runCli(
        ["analyze", "acme/demo", "--output", "report.json", "--force"],
        third.io,
        { cwd: directory, analyze: fixedAnalyze(changed) },
      );
      expect(thirdCode).toBe(0);
      expect(JSON.parse(await readFile(filePath, "utf8"))).toEqual(changed);
    });
  });

  test("--json with --output writes the file and prints JSON", async () => {
    await withTempDir(async (directory) => {
      const { io, stdout } = createIO();
      const code = await runCli(
        [
          "analyze",
          "acme/demo",
          "--json",
          "--output",
          "report.json",
        ],
        io,
        { cwd: directory, analyze: fixedAnalyze() },
      );

      expect(code).toBe(0);
      expect(JSON.parse(stdout.join(""))).toEqual(buildSnapshot());
      const saved = await readFile(join(directory, "report.json"), "utf8");
      expect(JSON.parse(saved)).toEqual(buildSnapshot());
    });
  });

  test("rejects NUL bytes in output paths", async () => {
    const { io, stderr } = createIO();
    const code = await runCli(
      ["analyze", "acme/demo", "--output", "bad\u0000path"],
      io,
      { analyze: fixedAnalyze() },
    );
    expect(code).toBe(1);
    expect(stderr.join("")).toContain("Invalid output path");
  });
});

describe("CLI analyze — repository parsing integration", () => {
  test("passes the parsed owner and name to the analyzer", async () => {
    const { io } = createIO();
    let received: RepositoryRef | null = null;

    await runCli(["analyze", "https://github.com/acme/demo/"], io, {
      analyze: fixedAnalyze(buildSnapshot(), (ref) => {
        received = ref;
      }),
    });

    expect(received as RepositoryRef | null).toEqual(
      parseRepositoryInput("acme/demo"),
    );
  });
});
