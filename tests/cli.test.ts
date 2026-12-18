import { describe, expect, test } from "bun:test";
import { runCli } from "@repopulse/cli";
import type { CliIO } from "@repopulse/cli";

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

describe("CLI scaffold", () => {
  test("prints the version", async () => {
    const { io, stdout, stderr } = createIO();
    expect(await runCli(["--version"], io)).toBe(0);
    expect(stdout.join("")).toContain("RepoPulse 0.6.0");
    expect(stderr).toHaveLength(0);
  });

  test("prints help with no arguments", async () => {
    const { io, stdout } = createIO();
    expect(await runCli([], io)).toBe(0);
    expect(stdout.join("")).toContain("analyze <owner/repository>");
    expect(stdout.join("")).toContain("score <owner/repository>");
    expect(stdout.join("")).toContain("--json");
  });

  test("rejects unknown commands with exit code 1", async () => {
    const { io, stderr } = createIO();
    expect(await runCli(["frobnicate"], io)).toBe(1);
    expect(stderr.join("")).toContain("Unknown command: frobnicate");
  });

  test("rejects analyze without a repository identifier", async () => {
    const { io, stderr } = createIO();
    expect(await runCli(["analyze"], io)).toBe(1);
    expect(stderr.join("")).toContain("A repository identifier is required");
  });
});
