import { describe, expect, test } from "bun:test";
import {
  runCli,
  type CliDependencies,
  type CliFetch,
  type CliIO,
  type WriteFlag,
} from "@repopulse/cli";
import type { RepositoryRef } from "@repopulse/github";
import {
  DEPENDENCY_INTELLIGENCE_LIMITATIONS,
  DEPENDENCY_MANIFEST_ANALYSIS_STATUSES,
  type DependencyIntelligenceDTO,
} from "@repopulse/shared";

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

function validDependencyDTO(): DependencyIntelligenceDTO {
  return {
    schemaVersion: "1.0",
    generatedAt: "2026-12-16T00:00:00.000Z",
    repository: {
      id: 424242,
      name: "demo",
      fullName: "acme/demo",
      htmlUrl: "https://github.com/acme/demo",
    },
    inventory: {
      status: "present",
      treeTruncated: false,
      treeTruncatedReason: null,
      packageRootCount: 1,
      manifestCount: 1,
      ecosystems: [{ id: "nodejs", packageRootCount: 1 }],
      isLowerBound: false,
    },
    manifests: [
      {
        detection: "detected",
        path: "package.json",
        packageRoot: "",
        ecosystem: "nodejs",
        format: "package-json",
        blobSha: "a".repeat(40),
        sizeBytes: 123,
        analysisStatus: "parsed",
        statusReason: null,
        declarations: [
          {
            name: "react",
            ecosystem: "nodejs",
            manifestPath: "package.json",
            packageRoot: "",
            group: "runtime",
            constraint: "^18.2.0",
          },
          {
            name: "typescript",
            ecosystem: "nodejs",
            manifestPath: "package.json",
            packageRoot: "",
            group: "development",
            constraint: "^5.9.0",
          },
        ],
        diagnostics: [],
      },
    ],
    summary: {
      parsedManifests: 1,
      partialManifests: 0,
      unsupportedManifests: 0,
      unavailableManifests: 0,
      tooLargeManifests: 0,
      invalidManifests: 0,
      notAnalyzedManifests: 0,
      observedDeclarations: 2,
    },
    warnings: [],
    limitations: [...DEPENDENCY_INTELLIGENCE_LIMITATIONS],
  };
}

function multiEcosystemDTO(): DependencyIntelligenceDTO {
  const dto = validDependencyDTO();
  dto.manifests.push({
    detection: "detected",
    path: "services/api/requirements.txt",
    packageRoot: "services/api",
    ecosystem: "python",
    format: "requirements-txt",
    blobSha: "b".repeat(40),
    sizeBytes: 64,
    analysisStatus: "parsed",
    statusReason: null,
    declarations: [
      {
        name: "requests",
        ecosystem: "python",
        manifestPath: "services/api/requirements.txt",
        packageRoot: "services/api",
        group: "runtime",
        constraint: ">=2.31",
      },
    ],
    diagnostics: [],
  });
  dto.inventory.manifestCount = 2;
  dto.inventory.packageRootCount = 2;
  dto.inventory.ecosystems = [
    { id: "nodejs", packageRootCount: 1 },
    { id: "python", packageRootCount: 1 },
  ];
  dto.summary.parsedManifests = 2;
  dto.summary.observedDeclarations = 3;
  return dto;
}

function missingInventoryDTO(): DependencyIntelligenceDTO {
  const dto = validDependencyDTO();
  dto.inventory = {
    status: "missing",
    treeTruncated: false,
    treeTruncatedReason: null,
    packageRootCount: 0,
    manifestCount: 0,
    ecosystems: [],
    isLowerBound: false,
  };
  dto.manifests = [];
  dto.summary = {
    parsedManifests: 0,
    partialManifests: 0,
    unsupportedManifests: 0,
    unavailableManifests: 0,
    tooLargeManifests: 0,
    invalidManifests: 0,
    notAnalyzedManifests: 0,
    observedDeclarations: 0,
  };
  dto.warnings = [
    {
      code: "no_supported_manifests",
      message: "No supported dependency manifests were found in the collected tree.",
      manifestPath: null,
    },
  ];
  return dto;
}

function unavailableInventoryDTO(): DependencyIntelligenceDTO {
  const dto = validDependencyDTO();
  dto.inventory = {
    status: "unavailable",
    treeTruncated: false,
    treeTruncatedReason: null,
    packageRootCount: null,
    manifestCount: null,
    ecosystems: [],
    isLowerBound: false,
  };
  dto.manifests = [];
  dto.summary = {
    parsedManifests: null,
    partialManifests: null,
    unsupportedManifests: null,
    unavailableManifests: null,
    tooLargeManifests: null,
    invalidManifests: null,
    notAnalyzedManifests: null,
    observedDeclarations: null,
  };
  dto.warnings = [
    {
      code: "tree_unavailable",
      message:
        "No collected repository tree entries were available for dependency discovery.",
      manifestPath: null,
    },
  ];
  return dto;
}

function partialDTO(): DependencyIntelligenceDTO {
  const dto = validDependencyDTO();
  const manifest = dto.manifests[0];
  if (manifest === undefined) throw new Error("fixture manifest missing");
  manifest.analysisStatus = "partial";
  manifest.statusReason = "partial_analysis";
  manifest.declarations = manifest.declarations.slice(0, 1);
  manifest.diagnostics = [
    {
      code: "unsupported_entry",
      message: "Skipped an unsupported dependency entry.",
      manifestPath: "package.json",
    },
  ];
  dto.summary.parsedManifests = 0;
  dto.summary.partialManifests = 1;
  dto.summary.observedDeclarations = 1;
  return dto;
}

function truncatedDTO(): DependencyIntelligenceDTO {
  const dto = validDependencyDTO();
  dto.inventory.treeTruncated = true;
  dto.inventory.treeTruncatedReason = "github";
  dto.inventory.isLowerBound = true;
  dto.warnings = [
    {
      code: "tree_truncated",
      message:
        "The collected repository tree was truncated; dependency manifest discovery is a lower bound.",
      manifestPath: null,
    },
  ];
  dto.limitations = [
    ...dto.limitations,
    "The collected repository tree was truncated; dependency manifest discovery is a lower bound and some manifests may be missing.",
  ];
  return dto;
}

function allManifestStatusesDTO(): DependencyIntelligenceDTO {
  const dto = validDependencyDTO();
  const statuses = [...DEPENDENCY_MANIFEST_ANALYSIS_STATUSES];
  dto.manifests = statuses.map((status, index) => ({
    detection: "detected" as const,
    path: `pkg-${index}/manifest-${status}.txt`,
    packageRoot: `pkg-${index}`,
    ecosystem: "nodejs" as const,
    format: status === "unsupported" ? null : "package-json",
    blobSha: (index + 1).toString(16).padStart(40, "0"),
    sizeBytes: null,
    analysisStatus: status,
    statusReason: status === "parsed" ? null : "fixture_reason",
    declarations: [],
    diagnostics: [],
  }));
  dto.inventory.manifestCount = statuses.length;
  dto.inventory.packageRootCount = statuses.length;
  dto.inventory.ecosystems = [
    { id: "nodejs", packageRootCount: statuses.length },
  ];
  dto.summary = {
    parsedManifests: 1,
    partialManifests: 1,
    unsupportedManifests: 1,
    unavailableManifests: 1,
    tooLargeManifests: 1,
    invalidManifests: 1,
    notAnalyzedManifests: 1,
    observedDeclarations: 0,
  };
  return dto;
}

interface RecordedCall {
  url: string;
  init: RequestInit;
}

function recordingFetch(
  calls: RecordedCall[],
  responder: (call: RecordedCall) => Response | Promise<Response>,
): CliFetch {
  return async (url, init) => {
    const call = { url, init };
    calls.push(call);
    return await responder(call);
  };
}

function jsonResponse(
  body: unknown,
  init: ResponseInit = {},
): Response {
  const headers = new Headers(init.headers);
  if (!headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  return new Response(
    typeof body === "string" ? body : JSON.stringify(body),
    { ...init, headers },
  );
}

describe("CLI dependencies — human-readable output", () => {
  test("prints inventory, manifests, declarations, groups, and limitations for owner/name", async () => {
    const { io, stdout, stderr } = createIO();
    let received: RepositoryRef | null = null;
    let writes = 0;

    const code = await runCli(["dependencies", "acme/demo"], io, {
      dependencies: async (ref) => {
        received = ref;
        return validDependencyDTO();
      },
      writeFile: async () => {
        writes += 1;
      },
    });

    expect(code).toBe(0);
    expect(stderr).toHaveLength(0);
    expect(writes).toBe(0);
    expect((received as RepositoryRef | null)?.fullName).toBe("acme/demo");
    const output = stdout.join("");
    expect(output).toContain("Repository: acme/demo");
    expect(output).toContain("Inventory:");
    expect(output).toContain("Status: present");
    expect(output).toContain("Tree truncated: no");
    expect(output).toContain("Lower bound: no");
    expect(output).toContain("Completeness: complete");
    expect(output).toContain("Manifests discovered: 1");
    expect(output).toContain("Package roots: 1");
    expect(output).toContain("Ecosystems: nodejs (1 package root)");
    expect(output).toContain("Parsed manifests: 1");
    expect(output).toContain("Observed declarations: 2");
    expect(output).toContain("- path: package.json");
    expect(output).toContain("ecosystem: nodejs");
    expect(output).toContain("package root: (repository root)");
    expect(output).toContain("parser status: parsed");
    expect(output).toContain("declarations observed: 2");
    expect(output).toContain("groups: runtime=1, development=1");
    expect(output).toContain("react [runtime]: ^18.2.0");
    expect(output).toContain("typescript [development]: ^5.9.0");
    expect(output).toContain("Warnings: none");
    expect(output).toContain("Limitations:");
    expect(output).toContain(
      "Dependency declarations are bounded manifest constraints, not installed or resolved package versions.",
    );
    expect(output).not.toMatch(/\binstalled versions?\b/i);
    expect(output).not.toMatch(/(no vulnerabilities|is vulnerable|vulnerability scan)/i);
  });

  test("accepts a supported GitHub URL form", async () => {
    const { io, stdout, stderr } = createIO();
    let received: RepositoryRef | null = null;
    const dto = validDependencyDTO();
    dto.repository = {
      id: 7,
      name: "RepoPulse",
      fullName: "berlin2100/RepoPulse",
      htmlUrl: "https://github.com/berlin2100/RepoPulse",
    };

    const code = await runCli(
      ["dependencies", "https://github.com/berlin2100/RepoPulse/"],
      io,
      {
        dependencies: async (ref) => {
          received = ref;
          return dto;
        },
      },
    );

    expect(code).toBe(0);
    expect(stderr).toHaveLength(0);
    expect((received as RepositoryRef | null)?.fullName).toBe(
      "berlin2100/RepoPulse",
    );
    expect(stdout.join("")).toContain("Repository: berlin2100/RepoPulse");
  });

  test("renders multiple manifest ecosystems and package roots", async () => {
    const { io, stdout } = createIO();
    const code = await runCli(["dependencies", "acme/demo"], io, {
      dependencies: async () => multiEcosystemDTO(),
    });

    expect(code).toBe(0);
    const output = stdout.join("");
    expect(output).toContain(
      "Ecosystems: nodejs (1 package root), python (1 package root)",
    );
    expect(output).toContain("Manifests discovered: 2");
    expect(output).toContain("Package roots: 2");
    expect(output).toContain("- path: package.json");
    expect(output).toContain("- path: services/api/requirements.txt");
    expect(output).toContain("ecosystem: python");
    expect(output).toContain("package root: services/api");
    expect(output).toContain("requests [runtime]: >=2.31");
  });

  test("explains missing manifests without claiming there are no dependencies", async () => {
    const { io, stdout, stderr } = createIO();
    const code = await runCli(["dependencies", "acme/demo"], io, {
      dependencies: async () => missingInventoryDTO(),
    });

    expect(code).toBe(0);
    expect(stderr).toHaveLength(0);
    const output = stdout.join("");
    expect(output).toContain("Status: missing");
    expect(output).toContain("Manifests discovered: 0");
    expect(output).toContain("Package roots: 0");
    expect(output).toContain("Ecosystems: none detected");
    expect(output).toContain("Manifests: none detected");
    expect(output).toContain(
      "No supported dependency manifest was detected in the available repository tree.",
    );
    expect(output).toContain(
      "This does not establish that dependencies are absent.",
    );
    expect(output).not.toMatch(/\bno dependencies\b/i);
    expect(output).toContain("[no_supported_manifests]");
  });

  test("renders partial manifests, diagnostics, and parsed declaration evidence", async () => {
    const { io, stdout } = createIO();
    const code = await runCli(["dependencies", "acme/demo"], io, {
      dependencies: async () => partialDTO(),
    });

    expect(code).toBe(0);
    const output = stdout.join("");
    expect(output).toContain("Partial manifests: 1");
    expect(output).toContain("parser status: partial (partial_analysis)");
    expect(output).toContain("declarations observed: 1");
    expect(output).toContain("groups: runtime=1");
    expect(output).toContain("diagnostics (1):");
    expect(output).toContain("[unsupported_entry]");
    expect(output).toContain("Skipped an unsupported dependency entry.");
  });

  test("visibly marks truncated tree and lower-bound results as incomplete", async () => {
    const { io, stdout } = createIO();
    const code = await runCli(["dependencies", "acme/demo"], io, {
      dependencies: async () => truncatedDTO(),
    });

    expect(code).toBe(0);
    const output = stdout.join("");
    expect(output).toContain("Tree truncated: yes (github)");
    expect(output).toContain("Lower bound: yes");
    expect(output).toContain("Completeness: LOWER BOUND");
    expect(output).toContain(
      "Results are incomplete and represent a lower bound",
    );
    expect(output).toContain("[tree_truncated]");
  });

  test("renders unavailable numeric values as N/A, not zero", async () => {
    const { io, stdout } = createIO();
    const code = await runCli(["dependencies", "acme/demo"], io, {
      dependencies: async () => unavailableInventoryDTO(),
    });

    expect(code).toBe(0);
    const output = stdout.join("");
    expect(output).toContain("Status: unavailable");
    expect(output).toContain("Manifests discovered: N/A");
    expect(output).toContain("Package roots: N/A");
    expect(output).toContain("Ecosystems: N/A");
    expect(output).toContain("Parsed manifests: N/A");
    expect(output).toContain("Observed declarations: N/A");
    expect(output).toContain("Manifests: N/A (inventory unavailable)");
    expect(output).toContain("Unavailable counts are shown as N/A, not zero.");
    expect(output).not.toContain("Manifests discovered: 0");
    expect(output).not.toContain("Package roots: 0");
    expect(output).toContain("[tree_unavailable]");
  });

  test("distinguishes every manifest analysis status", async () => {
    const { io, stdout } = createIO();
    const code = await runCli(["dependencies", "acme/demo"], io, {
      dependencies: async () => allManifestStatusesDTO(),
    });

    expect(code).toBe(0);
    const output = stdout.join("");
    for (const status of DEPENDENCY_MANIFEST_ANALYSIS_STATUSES) {
      expect(output).toContain(`parser status: ${status}`);
    }
    for (const status of [
      "unsupported",
      "unavailable",
      "too_large",
      "invalid",
      "not_analyzed",
    ]) {
      expect(output).toContain(`declarations observed: N/A (${status})`);
    }
    expect(output).toContain("size: N/A");
  });
});

describe("CLI dependencies — JSON and output files", () => {
  test("--json prints only the validated DTO", async () => {
    const { io, stdout, stderr } = createIO();
    const dto = validDependencyDTO();
    const code = await runCli(["dependencies", "acme/demo", "--json"], io, {
      dependencies: async () => dto,
    });

    expect(code).toBe(0);
    expect(stderr).toHaveLength(0);
    expect(JSON.parse(stdout.join(""))).toEqual(dto);
  });

  test("--output saves JSON with exclusive write and --force overwrites", async () => {
    const writes: Array<{ path: string; content: string; flag: WriteFlag }> = [];
    const { io, stdout } = createIO();
    const dto = validDependencyDTO();

    const code = await runCli(
      ["dependencies", "acme/demo", "--output", "deps.json", "--force"],
      io,
      {
        cwd: "/reports",
        dependencies: async () => dto,
        writeFile: async (path, content, flag) => {
          writes.push({ path, content, flag });
        },
      },
    );

    expect(code).toBe(0);
    expect(writes).toHaveLength(1);
    expect(writes[0]?.path).toBe("/reports/deps.json");
    expect(writes[0]?.flag).toBe("w");
    expect(JSON.parse(writes[0]?.content ?? "{}")).toEqual(dto);
    expect(stdout.join("")).toContain("Saved JSON report to: /reports/deps.json");
  });

  test("--json with --output writes the file and prints only JSON", async () => {
    const writes: Array<{ content: string; flag: WriteFlag }> = [];
    const { io, stdout } = createIO();
    const dto = validDependencyDTO();
    const code = await runCli(
      ["dependencies", "acme/demo", "--json", "--output", "deps.json"],
      io,
      {
        cwd: "/reports",
        dependencies: async () => dto,
        writeFile: async (_path, content, flag) => {
          writes.push({ content, flag });
        },
      },
    );

    expect(code).toBe(0);
    expect(writes).toHaveLength(1);
    expect(writes[0]?.flag).toBe("wx");
    expect(JSON.parse(stdout.join(""))).toEqual(dto);
  });
});

describe("CLI dependencies — argument validation", () => {
  test("rejects a missing repository argument", async () => {
    const { io, stdout, stderr } = createIO();
    const code = await runCli(["dependencies"], io, {});
    expect(code).toBe(1);
    expect(stdout).toHaveLength(0);
    expect(stderr.join("")).toContain("A repository identifier is required.");
    expect(stderr.join("")).toContain("repopulse dependencies");
  });

  test("rejects too many repository arguments", async () => {
    const { io, stderr } = createIO();
    const code = await runCli(
      ["dependencies", "acme/demo", "acme/other"],
      io,
      {},
    );
    expect(code).toBe(1);
    expect(stderr.join("")).toContain(
      "Only one repository identifier may be provided.",
    );
  });

  test("rejects invalid repository arguments", async () => {
    for (const identifier of [
      "not a repo",
      "http://github.com/acme/demo",
      "acme/demo/extra",
    ]) {
      const { io, stdout, stderr } = createIO();
      const code = await runCli(["dependencies", identifier], io, {});
      expect(code).toBe(1);
      expect(stdout).toHaveLength(0);
      expect(stderr.join("")).toContain("Invalid repository");
    }
  });

  test("rejects unknown options", async () => {
    const { io, stderr } = createIO();
    const code = await runCli(
      ["dependencies", "acme/demo", "--verbose"],
      io,
      {},
    );
    expect(code).toBe(1);
    expect(stderr.join("")).toContain("Unknown option: --verbose");
  });

  test("supports --help without contacting the server", async () => {
    const { io, stdout, stderr } = createIO();
    let called = false;
    const code = await runCli(["dependencies", "--help"], io, {
      fetch: async () => {
        called = true;
        return jsonResponse(validDependencyDTO());
      },
    });
    expect(code).toBe(0);
    expect(stderr).toHaveLength(0);
    expect(called).toBe(false);
    expect(stdout.join("")).toContain("dependencies <owner/repository>");
  });
});

describe("CLI dependencies — HTTP request contract", () => {
  test("sends exactly one POST JSON request without CLI credentials", async () => {
    const token = "ghp_cli_dependency_secret_token";
    const calls: RecordedCall[] = [];
    const ioResult = createIO();
    const code = await runCli(
      ["dependencies", "https://github.com/acme/demo/"],
      ioResult.io,
      {
        env: {
          API_BASE_URL: "http://api.local:9999/base/",
          GITHUB_TOKEN: token,
        },
        fetch: recordingFetch(calls, () =>
          jsonResponse(validDependencyDTO()),
        ),
      },
    );

    expect(code).toBe(0);
    expect(ioResult.stderr).toHaveLength(0);
    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call?.url).toBe("http://api.local:9999/base/api/dependencies");
    expect(call?.init.method).toBe("POST");
    const headers = new Headers(call?.init.headers);
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("accept")).toBe("application/json");
    expect(headers.has("authorization")).toBe(false);
    expect(String(call?.init.body)).not.toContain(token);
    expect(JSON.parse(String(call?.init.body))).toEqual({
      repository: "acme/demo",
    });
    expect(call?.init.signal).toBeInstanceOf(AbortSignal);
  });

  test("uses the default localhost API URL when API_BASE_URL is absent", async () => {
    const calls: RecordedCall[] = [];
    const { io } = createIO();
    const code = await runCli(["dependencies", "acme/demo"], io, {
      env: {},
      fetch: recordingFetch(calls, () => jsonResponse(validDependencyDTO())),
    });
    expect(code).toBe(0);
    expect(calls[0]?.url).toBe("http://localhost:8787/api/dependencies");
  });

  test("rejects invalid API_BASE_URL configuration without echoing secrets", async () => {
    const secret = "api-url-secret";
    const calls: RecordedCall[] = [];
    const { io, stdout, stderr } = createIO();
    const code = await runCli(["dependencies", "acme/demo"], io, {
      env: { API_BASE_URL: `http://user:${secret}@api.local` },
      fetch: recordingFetch(calls, () =>
        jsonResponse(validDependencyDTO()),
      ),
    });

    expect(code).toBe(1);
    expect(stdout).toHaveLength(0);
    expect(calls).toHaveLength(0);
    const error = stderr.join("");
    expect(error).toContain("Invalid API_BASE_URL configuration");
    expect(error).not.toContain(secret);
  });
});

describe("CLI dependencies — network, timeout, and HTTP failures", () => {
  function runHttpFailure(
    responder: (call: RecordedCall) => Response | Promise<Response>,
    env: Record<string, string | undefined> = {
      API_BASE_URL: "http://api.local",
    },
  ) {
    const calls: RecordedCall[] = [];
    const result = createIO();
    let writes = 0;
    const deps: CliDependencies = {
      env,
      fetch: recordingFetch(calls, responder),
      writeFile: async () => {
        writes += 1;
      },
    };
    return {
      calls,
      result,
      writes: () => writes,
      run: (args: readonly string[] = []) =>
        runCli(["dependencies", "acme/demo", ...args], result.io, deps),
    };
  }

  test("reports unreachable server without leaking raw transport details", async () => {
    const secret = "ghp_transport_secret";
    const run = runHttpFailure(async () => {
      throw new TypeError(`connect ECONNREFUSED with ${secret}`);
    });

    const code = await run.run();
    expect(code).toBe(1);
    expect(run.calls).toHaveLength(1);
    expect(run.writes()).toBe(0);
    expect(run.result.stdout).toHaveLength(0);
    const error = run.result.stderr.join("");
    expect(error).toContain("Could not reach the RepoPulse API server");
    expect(error).not.toContain(secret);
    expect(error).not.toContain("ECONNREFUSED");
  });

  test("reports request timeout", async () => {
    const run = runHttpFailure(
      (_call) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = _call.init.signal;
          if (signal?.aborted) {
            reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
            return;
          }
          signal?.addEventListener("abort", () => {
            reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
          });
        }),
      {
        API_BASE_URL: "http://api.local",
        API_PROXY_TIMEOUT_MS: "100",
      },
    );

    const code = await run.run();
    expect(code).toBe(1);
    expect(run.result.stdout).toHaveLength(0);
    const error = run.result.stderr.join("");
    expect(error).toContain("Dependency request timed out after 100 ms.");
  });

  test("maps HTTP status failures and never prints raw server payloads", async () => {
    const secret = "ghp_server_raw_secret";
    for (const status of [
      400, 401, 403, 404, 413, 415, 422, 500, 502, 504,
    ] as const) {
      const run = runHttpFailure(() =>
        jsonResponse(
          {
            error: "raw_server_error",
            message: `Sensitive payload ${secret}`,
            details: { secret },
          },
          { status },
        ),
      );
      const code = await run.run();
      expect(code).toBe(1);
      expect(run.calls).toHaveLength(1);
      expect(run.writes()).toBe(0);
      expect(run.result.stdout).toHaveLength(0);
      const error = run.result.stderr.join("");
      expect(error).toContain(`HTTP ${status}`);
      expect(error).not.toContain(secret);
      expect(error).not.toContain("raw_server_error");
      expect(error).not.toContain("Sensitive payload");
    }
  });

  test("reports HTTP 429 with a sanitized Retry-After value", async () => {
    const run = runHttpFailure(() =>
      jsonResponse(
        { error: "github_rate_limited", message: "secret body" },
        { status: 429, headers: { "Retry-After": "17" } },
      ),
    );

    const code = await run.run();
    expect(code).toBe(1);
    const error = run.result.stderr.join("");
    expect(error).toContain("HTTP 429");
    expect(error).toContain("Retry after 17 seconds.");
    expect(error).not.toContain("secret body");
  });

  test("handles HTTP 429 without Retry-After", async () => {
    const run = runHttpFailure(() =>
      jsonResponse({ error: "rate" }, { status: 429 }),
    );
    const code = await run.run();
    expect(code).toBe(1);
    const error = run.result.stderr.join("");
    expect(error).toContain("HTTP 429");
    expect(error).toContain("Try again later.");
  });

  test("rejects malformed JSON responses", async () => {
    const run = runHttpFailure(() =>
      jsonResponse("{ not valid json", { status: 200 }),
    );
    const code = await run.run();
    expect(code).toBe(1);
    expect(run.result.stdout).toHaveLength(0);
    expect(run.result.stderr.join("")).toContain(
      "The server returned malformed JSON.",
    );
  });

  test("rejects empty and non-JSON successful responses", async () => {
    const empty = runHttpFailure(() => jsonResponse("", { status: 200 }));
    expect(await empty.run()).toBe(1);
    expect(empty.result.stderr.join("")).toContain(
      "The server returned an empty response.",
    );

    const nonJson = runHttpFailure(
      () =>
        new Response("<html>not json</html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
    );
    expect(await nonJson.run()).toBe(1);
    expect(nonJson.result.stderr.join("")).toContain(
      "The server returned a non-JSON response.",
    );
  });

  test("rejects invalid Dependency Intelligence DTO responses", async () => {
    const run = runHttpFailure(() =>
      jsonResponse({ schemaVersion: "1.0" }, { status: 200 }),
    );
    const code = await run.run();
    expect(code).toBe(1);
    expect(run.result.stdout).toHaveLength(0);
    expect(run.result.stderr.join("")).toContain(
      "invalid Dependency Intelligence response",
    );
  });

  test("reports unexpected injected errors and redacts credentials", async () => {
    const secret = "ghp_injected_unexpected_secret";
    const { io, stdout, stderr } = createIO();
    const code = await runCli(["dependencies", "acme/demo"], io, {
      env: { GITHUB_TOKEN: secret },
      dependencies: async () => {
        throw new Error(
          `unexpected failure ghp_otherToken123456789 Authorization: Bearer ${secret}`,
        );
      },
    });

    expect(code).toBe(1);
    expect(stdout).toHaveLength(0);
    const error = stderr.join("");
    expect(error).toContain("Dependency request failed:");
    expect(error).not.toContain(secret);
    expect(error).not.toContain("ghp_otherToken123456789");
    expect(error).toContain("[REDACTED]");
  });

  test("rejects injected invalid DTOs before rendering", async () => {
    const { io, stdout, stderr } = createIO();
    const invalid = {
      ...validDependencyDTO(),
      inventory: {
        ...validDependencyDTO().inventory,
        status: "unknown",
      },
    } as unknown as DependencyIntelligenceDTO;

    const code = await runCli(["dependencies", "acme/demo"], io, {
      dependencies: async () => invalid,
    });

    expect(code).toBe(1);
    expect(stdout).toHaveLength(0);
    expect(stderr.join("")).toContain(
      "invalid Dependency Intelligence response",
    );
  });

  test("rejects malformed DTO nested status and unavailable null policy violations", async () => {
    const badManifest = validDependencyDTO();
    const manifest = badManifest.manifests[0];
    if (manifest === undefined) throw new Error("fixture manifest missing");
    manifest.analysisStatus = "parsed_extra" as typeof manifest.analysisStatus;

    const badInventory = unavailableInventoryDTO();
    badInventory.inventory.manifestCount = 0;

    for (const dto of [badManifest, badInventory]) {
      const run = runHttpFailure(() => jsonResponse(dto, { status: 200 }));
      expect(await run.run()).toBe(1);
      expect(run.result.stderr.join("")).toContain(
        "invalid Dependency Intelligence response",
      );
    }
  });

  test("rejects contradictory cross-field Dependency Intelligence DTOs", async () => {
    const variants: DependencyIntelligenceDTO[] = [];

    const truncatedWithoutLowerBound = validDependencyDTO();
    truncatedWithoutLowerBound.inventory.treeTruncated = true;
    truncatedWithoutLowerBound.inventory.treeTruncatedReason = "github";
    truncatedWithoutLowerBound.inventory.isLowerBound = false;
    variants.push(truncatedWithoutLowerBound);

    const reasonWithoutTruncation = validDependencyDTO();
    reasonWithoutTruncation.inventory.treeTruncatedReason = "github";
    variants.push(reasonWithoutTruncation);

    const presentWithoutManifests = validDependencyDTO();
    presentWithoutManifests.inventory.manifestCount = 0;
    presentWithoutManifests.inventory.packageRootCount = 0;
    presentWithoutManifests.inventory.ecosystems = [];
    presentWithoutManifests.manifests = [];
    presentWithoutManifests.summary = {
      parsedManifests: 0,
      partialManifests: 0,
      unsupportedManifests: 0,
      unavailableManifests: 0,
      tooLargeManifests: 0,
      invalidManifests: 0,
      notAnalyzedManifests: 0,
      observedDeclarations: 0,
    };
    variants.push(presentWithoutManifests);

    const missingWithManifest = missingInventoryDTO();
    const templateManifest = validDependencyDTO().manifests[0];
    if (templateManifest === undefined) {
      throw new Error("fixture manifest missing");
    }
    missingWithManifest.manifests = [structuredClone(templateManifest)];
    missingWithManifest.inventory.manifestCount = 1;
    missingWithManifest.inventory.packageRootCount = 1;
    missingWithManifest.inventory.ecosystems = [
      { id: "nodejs", packageRootCount: 1 },
    ];
    missingWithManifest.summary.parsedManifests = 1;
    missingWithManifest.summary.observedDeclarations = 2;
    variants.push(missingWithManifest);

    const unavailableWithManifest = unavailableInventoryDTO();
    unavailableWithManifest.manifests = [structuredClone(templateManifest)];
    variants.push(unavailableWithManifest);

    const summaryMismatch = validDependencyDTO();
    summaryMismatch.summary.parsedManifests = 0;
    variants.push(summaryMismatch);

    const observedMismatch = validDependencyDTO();
    observedMismatch.summary.observedDeclarations = 1;
    variants.push(observedMismatch);

    const ecosystemMismatch = validDependencyDTO();
    ecosystemMismatch.inventory.ecosystems = [
      { id: "nodejs", packageRootCount: 2 },
    ];
    variants.push(ecosystemMismatch);

    const duplicateEcosystem = validDependencyDTO();
    duplicateEcosystem.inventory.ecosystems = [
      { id: "nodejs", packageRootCount: 1 },
      { id: "nodejs", packageRootCount: 1 },
    ];
    variants.push(duplicateEcosystem);

    const declarationEcosystemMismatch = validDependencyDTO();
    const ecosystemDeclaration =
      declarationEcosystemMismatch.manifests[0]?.declarations[0];
    if (ecosystemDeclaration === undefined) {
      throw new Error("fixture declaration missing");
    }
    ecosystemDeclaration.ecosystem = "python";
    variants.push(declarationEcosystemMismatch);

    const declarationPathMismatch = validDependencyDTO();
    const pathDeclaration = declarationPathMismatch.manifests[0]?.declarations[0];
    if (pathDeclaration === undefined) {
      throw new Error("fixture declaration missing");
    }
    pathDeclaration.manifestPath = "other/package.json";
    variants.push(declarationPathMismatch);

    const declarationRootMismatch = validDependencyDTO();
    const rootDeclaration = declarationRootMismatch.manifests[0]?.declarations[0];
    if (rootDeclaration === undefined) {
      throw new Error("fixture declaration missing");
    }
    rootDeclaration.packageRoot = "packages/other";
    variants.push(declarationRootMismatch);

    for (const dto of variants) {
      const run = runHttpFailure(() => jsonResponse(dto, { status: 200 }));
      expect(await run.run()).toBe(1);
      expect(run.result.stdout).toHaveLength(0);
      expect(run.result.stderr.join("")).toContain(
        "invalid Dependency Intelligence response",
      );
    }
  });

  test("requires an exact JSON media type and cancels unread non-JSON bodies", async () => {
    for (const contentType of [
      "application/jsonp",
      "text/html; note=application/json",
      "text/plain",
    ]) {
      let cancelled = false;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.enqueue(new TextEncoder().encode("<html>not json</html>"));
        },
        cancel() {
          cancelled = true;
        },
      });
      const run = runHttpFailure(
        () =>
          new Response(stream, {
            status: 200,
            headers: { "content-type": contentType },
          }),
      );
      expect(await run.run()).toBe(1);
      expect(run.result.stderr.join("")).toContain(
        "The server returned a non-JSON response.",
      );
      expect(cancelled).toBe(true);
    }

    const accepted = runHttpFailure(
      () =>
        new Response(JSON.stringify(validDependencyDTO()), {
          status: 200,
          headers: { "content-type": "application/json; charset=utf-8" },
        }),
    );
    expect(await accepted.run()).toBe(0);
  });

  test("cancels unread bodies for declared oversized responses", async () => {
    let cancelled = false;
    let pulls = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        controller.enqueue(new Uint8Array(1024));
      },
      cancel() {
        cancelled = true;
      },
    });
    const run = runHttpFailure(
      () =>
        new Response(stream, {
          status: 200,
          headers: {
            "content-type": "application/json",
            "content-length": String(32 * 1024 * 1024),
          },
        }),
    );

    expect(await run.run()).toBe(1);
    expect(run.result.stderr.join("")).toContain(
      "exceeded the 16777216 byte safety limit",
    );
    expect(cancelled).toBe(true);
    expect(pulls).toBeLessThanOrEqual(1);
  });

  test("rejects streamed oversized responses after bounded reading and cancels the stream", async () => {
    const chunkSize = 1024 * 1024;
    const totalChunks = 64;
    let cancelled = false;
    let pulls = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        if (pulls > totalChunks) {
          controller.close();
          return;
        }
        controller.enqueue(new Uint8Array(chunkSize));
      },
      cancel() {
        cancelled = true;
      },
    });
    const run = runHttpFailure(
      () =>
        new Response(stream, {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );

    expect(await run.run()).toBe(1);
    expect(run.result.stderr.join("")).toContain(
      "exceeded the 16777216 byte safety limit",
    );
    expect(cancelled).toBe(true);
    expect(pulls).toBeLessThanOrEqual(18);
    expect(pulls).toBeLessThan(totalChunks);
  });

  test("redacts full Authorization schemes and secrets from injected errors", async () => {
    const secrets = [
      "dXNlcjpwYXNzd29yZF9zZWNyZXQ=",
      "token_header_secret_value",
      "cHJveHlfdXNlcjpwcm94eV9zZWNyZXQ=",
      "digest_response_secret_value",
    ];
    const messages = [
      `upstream Authorization: Basic ${secrets[0]}`,
      `upstream Authorization: Token ${secrets[1]}`,
      `upstream Proxy-Authorization: Basic ${secrets[2]}`,
      `upstream Authorization=Digest username="user", response="${secrets[3]}"`,
    ];

    for (let index = 0; index < messages.length; index += 1) {
      const { io, stdout, stderr } = createIO();
      const code = await runCli(["dependencies", "acme/demo"], io, {
        dependencies: async () => {
          throw new Error(messages[index]);
        },
      });
      expect(code).toBe(1);
      expect(stdout).toHaveLength(0);
      const error = stderr.join("");
      expect(error).toContain("[REDACTED]");
      for (const secret of secrets) {
        expect(error).not.toContain(secret);
      }
    }
  });
});

describe("CLI dependencies — regressions", () => {
  test("existing CLI version and help commands still work", async () => {
    const version = createIO();
    expect(await runCli(["--version"], version.io)).toBe(0);
    expect(version.stdout.join("")).toContain("RepoPulse 0.6.0");

    const help = createIO();
    expect(await runCli(["help"], help.io)).toBe(0);
    expect(help.stdout.join("")).toContain("dependencies <owner/repository>");
    expect(help.stdout.join("")).toContain("analyze <owner/repository>");
  });

  test("existing analyze command remains unaffected", async () => {
    const result = createIO();
    const code = await runCli(["analyze", "acme/demo"], result.io, {
      analyze: async () => {
        throw new Error("expected existing analyze error shape");
      },
    });
    expect(code).toBe(1);
    expect(result.stderr.join("")).toContain("Analysis failed:");
  });
});
