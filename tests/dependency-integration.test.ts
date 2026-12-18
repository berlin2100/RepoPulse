import { describe, expect, test } from "bun:test";
import { runCli, type CliFetch, type CliIO } from "@repopulse/cli";
import { GitHubClient } from "@repopulse/github";
import {
  createApp,
  createGitHubDependencyService,
  type DependencyService,
} from "@repopulse/server";
import {
  DEPENDENCY_INTELLIGENCE_LIMITATIONS,
  type DependencyDeclarationDTO,
  type DependencyIntelligenceDTO,
  type DependencyManifestDTO,
} from "@repopulse/shared";
import {
  createFetchMock,
  jsonResponse,
  type FetchMock,
  type RecordedRequest,
} from "./helpers/github";
import { localRequest } from "./helpers/local-request";

const SECRET = "ghp_phase_5616_integration_secret";
const API_PREFIX = "/repos/acme/demo";
const BLOB_PREFIX = `${API_PREFIX}/git/blobs/`;

const PACKAGE_JSON = JSON.stringify({
  name: "demo",
  description: "RAW_MANIFEST_PAYLOAD_MARKER",
  dependencies: { react: "^18.2.0" },
  devDependencies: { typescript: "^5.9.0" },
});
const COMPOSER_JSON = JSON.stringify({
  require: { php: "^8.2", "monolog/monolog": "^3.0" },
  "require-dev": { "phpunit/phpunit": "^11.0" },
});
const GO_MOD = [
  "module example.com/demo",
  "go 1.22",
  "require example.com/direct v1.2.3",
  "require example.com/indirect v1.0.0 // indirect",
].join("\n");
const REQUIREMENTS = "requests>=2.31,<3\nflask[async]\n";

function shaFor(value: number): string {
  return value.toString(16).padStart(40, "0");
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function repositoryPayload(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 424242,
    name: "demo",
    full_name: "acme/demo",
    description: "Fixture repository for RepoPulse tests",
    html_url: "https://github.com/acme/demo",
    homepage: null,
    created_at: "2020-01-02T03:04:05.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    pushed_at: "2026-12-08T12:00:00.000Z",
    default_branch: "main",
    stargazers_count: 1234,
    watchers_count: 50,
    forks_count: 42,
    open_issues_count: 7,
    size: 512,
    visibility: "public",
    archived: false,
    disabled: false,
    license: null,
    topics: [],
    ...overrides,
  };
}

function treeEntryPayload(
  path: string,
  sha: string,
  content: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    path,
    mode: "100644",
    type: "blob",
    sha,
    size: byteLength(content),
    url: `https://api.github.com${BLOB_PREFIX}${sha}`,
    ...overrides,
  };
}

function treePayload(
  entries: readonly Record<string, unknown>[],
  truncated = false,
): Record<string, unknown> {
  return {
    sha: "f".repeat(40),
    url: "https://api.github.com/repos/acme/demo/git/trees/main",
    tree: entries,
    truncated,
  };
}

function blobPayload(sha: string, content: string): Record<string, unknown> {
  return {
    sha,
    size: byteLength(content),
    encoding: "base64",
    content: Buffer.from(content, "utf8").toString("base64"),
  };
}

type RouteHandler = (
  request: RecordedRequest,
) => Response | Promise<Response>;

interface MockGitHubOptions {
  repo?: RouteHandler;
  tree?: RouteHandler;
  blobs?: Record<string, RouteHandler>;
}

function mockGitHub(options: MockGitHubOptions = {}): FetchMock {
  return createFetchMock(async (request) => {
    const path = request.url.pathname;
    if (path === API_PREFIX) {
      return options.repo
        ? await options.repo(request)
        : jsonResponse(repositoryPayload());
    }
    if (path === `${API_PREFIX}/git/trees/main`) {
      return options.tree
        ? await options.tree(request)
        : jsonResponse(treePayload([]));
    }
    if (path.startsWith(BLOB_PREFIX)) {
      const sha = path.slice(BLOB_PREFIX.length);
      const handler = options.blobs?.[sha];
      if (handler === undefined) {
        return jsonResponse(
          { message: "unexpected blob request" },
          { status: 404 },
        );
      }
      return await handler(request);
    }
    return jsonResponse(
      { message: `unexpected GitHub route: ${path}` },
      { status: 500 },
    );
  });
}

interface ScenarioEntry {
  path: string;
  sha: string;
  content?: string;
  overrides?: Record<string, unknown>;
}

interface Scenario {
  defaultBranch?: string | null;
  entries?: readonly ScenarioEntry[];
  treeTruncated?: boolean;
  treeOrder?: readonly number[];
  blobHandlers?: Record<string, RouteHandler>;
}

function scenarioMock(scenario: Scenario = {}): FetchMock {
  const entries = [...(scenario.entries ?? [])];
  const ordered =
    scenario.treeOrder === undefined
      ? entries
      : scenario.treeOrder
          .map((index) => entries[index])
          .filter((item): item is ScenarioEntry => item !== undefined);
  const treeEntries = ordered.map((item) =>
    item.content !== undefined
      ? treeEntryPayload(item.path, item.sha, item.content, item.overrides)
      : {
          path: item.path,
          mode: "100644",
          type: "blob",
          sha: item.sha,
          size: 0,
          url: null,
          ...item.overrides,
        },
  );
  const blobs: Record<string, RouteHandler> = {
    ...(scenario.blobHandlers ?? {}),
  };
  for (const item of entries) {
    if (item.content !== undefined && blobs[item.sha] === undefined) {
      const content = item.content;
      blobs[item.sha] = () =>
        jsonResponse(blobPayload(item.sha, content));
    }
  }
  const defaultBranch =
    scenario.defaultBranch === undefined ? "main" : scenario.defaultBranch;
  return mockGitHub({
    repo: () =>
      jsonResponse(repositoryPayload({ default_branch: defaultBranch })),
    tree: () =>
      jsonResponse(treePayload(treeEntries, scenario.treeTruncated ?? false)),
    blobs,
  });
}

const MANIFEST_FIXTURES: readonly ScenarioEntry[] = [
  { path: "package.json", sha: shaFor(1), content: PACKAGE_JSON },
  { path: "backend/composer.json", sha: shaFor(2), content: COMPOSER_JSON },
  { path: "services/api/go.mod", sha: shaFor(3), content: GO_MOD },
  {
    path: "services/api/requirements.txt",
    sha: shaFor(4),
    content: REQUIREMENTS,
  },
];

function dependencyApp(
  mock: FetchMock,
  options: { maxTreeEntries?: number } = {},
): ReturnType<typeof createApp> {
  const client = new GitHubClient({
    fetch: mock.fetch,
    token: SECRET,
    maxRetries: 0,
    retryBaseDelayMs: 0,
    cacheTtlMs: 0,
    requestTimeoutMs: 1_000,
  });
  return createApp({
    env: {
      GITHUB_TOKEN: SECRET,
      GITHUB_MAX_RETRIES: "0",
      GITHUB_CACHE_TTL_MS: "0",
    },
    dependencyService: createGitHubDependencyService({
      client,
      ...(options.maxTreeEntries !== undefined
        ? { maxTreeEntries: options.maxTreeEntries }
        : {}),
    }),
  });
}

interface BridgeCall {
  url: string;
  method: string;
  headers: Headers;
  body: string;
}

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

async function runViaServer(
  app: ReturnType<typeof createApp>,
  args: readonly string[] = [],
  env: Readonly<Record<string, string | undefined>> = {},
): Promise<{
  code: number;
  stdout: string;
  stderr: string;
  bridgeCalls: BridgeCall[];
}> {
  const { io, stdout, stderr } = createIO();
  const bridgeCalls: BridgeCall[] = [];
  const fetchImpl: CliFetch = async (url, init) => {
    const parsed = new URL(url);
    const headers = new Headers(init.headers);
    const recordedHeaders = new Headers(init.headers);
    headers.set("host", parsed.host);
    bridgeCalls.push({
      url,
      method: init.method ?? "GET",
      headers: recordedHeaders,
      body: typeof init.body === "string" ? init.body : "",
    });
    return await app.fetch(
      new Request(url, {
        ...init,
        headers,
      }),
    );
  };
  const code = await runCli(
    ["dependencies", "acme/demo", ...args],
    io,
    {
      env: { API_BASE_URL: "http://localhost", ...env },
      fetch: fetchImpl,
    },
  );
  return {
    code,
    stdout: stdout.join(""),
    stderr: stderr.join(""),
    bridgeCalls,
  };
}

function blobCalls(mock: FetchMock): string[] {
  return mock.calls
    .filter((call) => call.url.pathname.startsWith(BLOB_PREFIX))
    .map((call) => call.url.pathname.slice(BLOB_PREFIX.length));
}

function makeValidDTO(): DependencyIntelligenceDTO {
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
      observedDeclarations: 1,
    },
    warnings: [],
    limitations: [...DEPENDENCY_INTELLIGENCE_LIMITATIONS],
  };
}

describe("Dependency Intelligence end-to-end integration", () => {
  test("multi-ecosystem GitHub -> server -> CLI --json full flow", async () => {
    const mock = scenarioMock({
      entries: MANIFEST_FIXTURES,
      treeOrder: [3, 1, 0, 2],
    });
    const app = dependencyApp(mock);

    const result = await runViaServer(app, ["--json"], {
      GITHUB_TOKEN: SECRET,
      API_PROXY_TIMEOUT_MS: "5000",
    });

    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.bridgeCalls).toHaveLength(1);
    const bridgeCall = result.bridgeCalls[0];
    expect(bridgeCall?.url).toBe("http://localhost/api/dependencies");
    expect(bridgeCall?.method).toBe("POST");
    expect(bridgeCall?.headers.has("authorization")).toBe(false);
    expect(bridgeCall?.headers.get("content-type")).toBe("application/json");
    expect(JSON.parse(bridgeCall?.body ?? "{}")).toEqual({
      repository: "acme/demo",
    });
    expect(bridgeCall?.body).not.toContain(SECRET);

    expect(result.stdout).not.toContain(SECRET);
    expect(result.stdout).not.toContain("ghp_");
    expect(result.stdout).not.toContain("RAW_MANIFEST_PAYLOAD_MARKER");
    const dto = JSON.parse(result.stdout) as DependencyIntelligenceDTO;
    expect(dto.schemaVersion).toBe("1.0");
    expect(dto.repository).toEqual({
      id: 424242,
      name: "demo",
      fullName: "acme/demo",
      htmlUrl: "https://github.com/acme/demo",
    });
    expect(dto.inventory).toEqual({
      status: "present",
      treeTruncated: false,
      treeTruncatedReason: null,
      packageRootCount: 3,
      manifestCount: 4,
      ecosystems: [
        { id: "nodejs", packageRootCount: 1 },
        { id: "python", packageRootCount: 1 },
        { id: "go", packageRootCount: 1 },
        { id: "php", packageRootCount: 1 },
      ],
      isLowerBound: false,
    });
    expect(dto.manifests.map((manifest) => manifest.path)).toEqual([
      "backend/composer.json",
      "package.json",
      "services/api/go.mod",
      "services/api/requirements.txt",
    ]);
    expect(dto.manifests.map((manifest) => manifest.analysisStatus)).toEqual([
      "parsed",
      "parsed",
      "parsed",
      "parsed",
    ]);
    expect(dto.summary).toEqual({
      parsedManifests: 4,
      partialManifests: 0,
      unsupportedManifests: 0,
      unavailableManifests: 0,
      tooLargeManifests: 0,
      invalidManifests: 0,
      notAnalyzedManifests: 0,
      observedDeclarations: 9,
    });
    expect(dto.warnings).toEqual([]);
    expect(dto.limitations).toEqual([...DEPENDENCY_INTELLIGENCE_LIMITATIONS]);

    expect(mock.calls).toHaveLength(6);
    for (const call of mock.calls) {
      expect(call.headers.get("authorization")).toBe(`Bearer ${SECRET}`);
      expect(call.url.toString()).not.toContain(SECRET);
    }
    expect(blobCalls(mock)).toEqual([
      shaFor(2),
      shaFor(1),
      shaFor(3),
      shaFor(4),
    ]);
  });

  test("human-readable output describes multi-ecosystem evidence without overclaims or leaks", async () => {
    const mock = scenarioMock({ entries: MANIFEST_FIXTURES });
    const app = dependencyApp(mock);

    const result = await runViaServer(app, [], { GITHUB_TOKEN: SECRET });

    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    const output = result.stdout;
    expect(output).toContain("Repository: acme/demo");
    expect(output).toContain("Status: present");
    expect(output).toContain("Manifests discovered: 4");
    expect(output).toContain("Package roots: 3");
    expect(output).toContain(
      "Ecosystems: nodejs (1 package root), python (1 package root), go (1 package root), php (1 package root)",
    );
    expect(output).toContain("Observed declarations: 9");
    expect(output).toContain("- path: backend/composer.json");
    expect(output).toContain("- path: package.json");
    expect(output).toContain("- path: services/api/go.mod");
    expect(output).toContain("- path: services/api/requirements.txt");
    expect(output).toContain("react [runtime]: ^18.2.0");
    expect(output).toContain("requests [runtime]: >=2.31,<3");
    expect(output).toContain("example.com/direct [runtime]: v1.2.3");
    expect(output).toContain("monolog/monolog [runtime]: ^3.0");
    expect(output).toContain("Warnings: none");
    expect(output).toContain(
      "Dependency declarations are bounded manifest constraints, not installed or resolved package versions.",
    );
    expect(output).toContain(
      "Dependency Intelligence does not evaluate vulnerabilities, security health, freshness, license risk, build success, or dependency risk scores.",
    );
    expect(output).not.toContain(SECRET);
    expect(output).not.toContain("RAW_MANIFEST_PAYLOAD_MARKER");
    expect(output).not.toMatch(/\binstalled\s+versions?\s*:/i);
    expect(output).not.toMatch(/\bresolved\s+versions?\s*:/i);
    expect(output).not.toMatch(
      /\bvulnerabilit(?:y|ies)\s+(?:found|detected|present)\b/i,
    );
  });

  test("missing inventory is distinct from unavailable and does not claim dependencies are absent", async () => {
    const mock = scenarioMock({
      entries: [{ path: "README.md", sha: shaFor(99), content: "readme" }],
    });
    const app = dependencyApp(mock);

    const human = await runViaServer(app);
    expect(human.code).toBe(0);
    expect(human.stderr).toBe("");
    expect(human.stdout).toContain("Status: missing");
    expect(human.stdout).toContain("Manifests discovered: 0");
    expect(human.stdout).toContain("Package roots: 0");
    expect(human.stdout).toContain("Ecosystems: none detected");
    expect(human.stdout).toContain("Observed declarations: 0");
    expect(human.stdout).toContain(
      "No supported dependency manifest was detected in the available repository tree. This does not establish that dependencies are absent.",
    );
    expect(human.stdout).toContain("[no_supported_manifests]");
    expect(blobCalls(mock)).toEqual([]);

    const json = await runViaServer(app, ["--json"]);
    expect(json.code).toBe(0);
    const dto = JSON.parse(json.stdout) as DependencyIntelligenceDTO;
    expect(dto.inventory).toEqual({
      status: "missing",
      treeTruncated: false,
      treeTruncatedReason: null,
      packageRootCount: 0,
      manifestCount: 0,
      ecosystems: [],
      isLowerBound: false,
    });
    expect(dto.manifests).toEqual([]);
    expect(dto.summary).toEqual({
      parsedManifests: 0,
      partialManifests: 0,
      unsupportedManifests: 0,
      unavailableManifests: 0,
      tooLargeManifests: 0,
      invalidManifests: 0,
      notAnalyzedManifests: 0,
      observedDeclarations: 0,
    });
  });

  test("preserves GitHub and entry-limit truncation as an explicit lower bound", async () => {
    const githubMock = scenarioMock({
      entries: [{ path: "package.json", sha: shaFor(1), content: PACKAGE_JSON }],
      treeTruncated: true,
    });
    const githubRun = await runViaServer(dependencyApp(githubMock));
    expect(githubRun.code).toBe(0);
    expect(githubRun.stderr).toBe("");
    expect(githubRun.stdout).toContain("Tree truncated: yes (github)");
    expect(githubRun.stdout).toContain("Lower bound: yes");
    expect(githubRun.stdout).toContain(
      "LOWER BOUND (incomplete; some evidence may be missing)",
    );
    expect(githubRun.stdout).toContain("[tree_truncated]");

    const githubJson = await runViaServer(dependencyApp(githubMock), ["--json"]);
    expect(githubJson.code).toBe(0);
    expect(
      (JSON.parse(githubJson.stdout) as DependencyIntelligenceDTO).inventory,
    ).toMatchObject({
      treeTruncated: true,
      treeTruncatedReason: "github",
      isLowerBound: true,
    });

    const limitMock = scenarioMock({
      entries: [
        { path: "package.json", sha: shaFor(1), content: PACKAGE_JSON },
        { path: "README.md", sha: shaFor(2), content: "readme" },
      ],
    });
    const limitRun = await runViaServer(
      dependencyApp(limitMock, { maxTreeEntries: 1 }),
    );
    expect(limitRun.code).toBe(0);
    expect(limitRun.stderr).toBe("");
    expect(limitRun.stdout).toContain("Tree truncated: yes (entry_limit)");
    expect(limitRun.stdout).toContain("Lower bound: yes");
    expect(limitRun.stdout).toContain(
      "LOWER BOUND (incomplete; some evidence may be missing)",
    );
    expect(limitRun.stdout).toContain("[tree_truncated]");
  });

  test("separates partial manifest failures from unavailable inventory and preserves nulls", async () => {
    const partialMock = scenarioMock({
      entries: [
        { path: "package.json", sha: shaFor(1), content: PACKAGE_JSON },
        {
          path: "services/api/requirements.txt",
          sha: shaFor(2),
          content: REQUIREMENTS,
        },
      ],
      blobHandlers: {
        [shaFor(2)]: () =>
          jsonResponse(
            { message: "raw-blob-failure-marker" },
            { status: 404 },
          ),
      },
    });
    const partialApp = dependencyApp(partialMock);
    const partialHuman = await runViaServer(partialApp);
    expect(partialHuman.code).toBe(0);
    expect(partialHuman.stderr).toBe("");
    expect(partialHuman.stdout).toContain("Status: present");
    expect(partialHuman.stdout).toContain("Manifests discovered: 2");
    expect(partialHuman.stdout).toContain("Parsed manifests: 1");
    expect(partialHuman.stdout).toContain("Unavailable manifests: 1");
    expect(partialHuman.stdout).toContain("Observed declarations: 2");
    expect(partialHuman.stdout).toContain(
      "parser status: unavailable (retrieval_failed)",
    );
    expect(partialHuman.stdout).toContain("blob_retrieval_failed");
    expect(partialHuman.stdout).not.toContain("raw-blob-failure-marker");
    expect(partialHuman.stdout).not.toContain(SECRET);

    const partialJson = await runViaServer(partialApp, ["--json"]);
    expect(partialJson.code).toBe(0);
    const partialDto = JSON.parse(
      partialJson.stdout,
    ) as DependencyIntelligenceDTO;
    expect(
      partialDto.manifests.map((manifest) => ({
        path: manifest.path,
        status: manifest.analysisStatus,
        reason: manifest.statusReason,
      })),
    ).toEqual([
      { path: "package.json", status: "parsed", reason: null },
      {
        path: "services/api/requirements.txt",
        status: "unavailable",
        reason: "retrieval_failed",
      },
    ]);
    expect(partialDto.summary).toMatchObject({
      parsedManifests: 1,
      unavailableManifests: 1,
      observedDeclarations: 2,
    });

    const unavailableMock = scenarioMock({
      defaultBranch: null,
      entries: [],
    });
    const unavailableApp = dependencyApp(unavailableMock);
    const unavailableHuman = await runViaServer(unavailableApp);
    expect(unavailableHuman.code).toBe(0);
    expect(unavailableHuman.stderr).toBe("");
    const output = unavailableHuman.stdout;
    expect(output).toContain("Status: unavailable");
    expect(output).toContain("Manifests discovered: N/A");
    expect(output).toContain("Package roots: N/A");
    expect(output).toContain("Ecosystems: N/A");
    expect(output).toContain("Parsed manifests: N/A");
    expect(output).toContain("Observed declarations: N/A");
    expect(output).toContain("Manifests: N/A (inventory unavailable)");
    expect(output).toContain(
      "Unavailable counts are shown as N/A, not zero.",
    );
    expect(output).not.toContain("Manifests discovered: 0");
    expect(output).not.toContain("Observed declarations: 0");

    const unavailableJson = await runViaServer(unavailableApp, ["--json"]);
    expect(unavailableJson.code).toBe(0);
    const unavailableDto = JSON.parse(
      unavailableJson.stdout,
    ) as DependencyIntelligenceDTO;
    expect(unavailableDto.inventory).toEqual({
      status: "unavailable",
      treeTruncated: false,
      treeTruncatedReason: null,
      packageRootCount: null,
      manifestCount: null,
      ecosystems: [],
      isLowerBound: false,
    });
    expect(unavailableDto.manifests).toEqual([]);
    expect(unavailableDto.summary).toEqual({
      parsedManifests: null,
      partialManifests: null,
      unsupportedManifests: null,
      unavailableManifests: null,
      tooLargeManifests: null,
      invalidManifests: null,
      notAnalyzedManifests: null,
      observedDeclarations: null,
    });
    expect(unavailableMock.calls).toHaveLength(2);
    expect(
      unavailableMock.calls.every(
        (call) => call.url.pathname === API_PREFIX,
      ),
    ).toBe(true);
    expect(blobCalls(unavailableMock)).toEqual([]);
  });

  test("CLI rejects malformed cross-field DTOs delivered by the server", async () => {
    const variants: DependencyIntelligenceDTO[] = [];

    const truncatedWithoutLowerBound = makeValidDTO();
    truncatedWithoutLowerBound.inventory.treeTruncated = true;
    truncatedWithoutLowerBound.inventory.treeTruncatedReason = "github";
    truncatedWithoutLowerBound.inventory.isLowerBound = false;
    variants.push(truncatedWithoutLowerBound);

    const inventoryCountMismatch = makeValidDTO();
    inventoryCountMismatch.inventory.manifestCount = 2;
    variants.push(inventoryCountMismatch);

    const ecosystemMismatch = makeValidDTO();
    ecosystemMismatch.inventory.ecosystems = [];
    variants.push(ecosystemMismatch);

    const summaryMismatch = makeValidDTO();
    summaryMismatch.summary.parsedManifests = 0;
    variants.push(summaryMismatch);

    const observedMismatch = makeValidDTO();
    observedMismatch.summary.observedDeclarations = 0;
    variants.push(observedMismatch);

    const declarationEcosystemMismatch = makeValidDTO();
    const firstDeclaration =
      declarationEcosystemMismatch.manifests[0]?.declarations[0];
    if (firstDeclaration === undefined) {
      throw new Error("fixture declaration missing");
    }
    firstDeclaration.ecosystem = "python";
    variants.push(declarationEcosystemMismatch);

    const declarationPathMismatch = makeValidDTO();
    const secondDeclaration =
      declarationPathMismatch.manifests[0]?.declarations[0];
    if (secondDeclaration === undefined) {
      throw new Error("fixture declaration missing");
    }
    secondDeclaration.manifestPath = "other/package.json";
    variants.push(declarationPathMismatch);

    const declarationRootMismatch = makeValidDTO();
    const thirdDeclaration =
      declarationRootMismatch.manifests[0]?.declarations[0];
    if (thirdDeclaration === undefined) {
      throw new Error("fixture declaration missing");
    }
    thirdDeclaration.packageRoot = "packages/other";
    variants.push(declarationRootMismatch);

    const unavailableMixedNull = makeValidDTO();
    unavailableMixedNull.inventory = {
      status: "unavailable",
      treeTruncated: false,
      treeTruncatedReason: null,
      packageRootCount: null,
      manifestCount: null,
      ecosystems: [],
      isLowerBound: false,
    };
    unavailableMixedNull.manifests = [];
    unavailableMixedNull.summary = {
      parsedManifests: 0,
      partialManifests: null,
      unsupportedManifests: null,
      unavailableManifests: null,
      tooLargeManifests: null,
      invalidManifests: null,
      notAnalyzedManifests: null,
      observedDeclarations: null,
    };
    variants.push(unavailableMixedNull);

    const missingWithManifest = makeValidDTO();
    missingWithManifest.inventory = {
      status: "missing",
      treeTruncated: false,
      treeTruncatedReason: null,
      packageRootCount: 1,
      manifestCount: 1,
      ecosystems: [{ id: "nodejs", packageRootCount: 1 }],
      isLowerBound: false,
    };
    variants.push(missingWithManifest);

    for (const dto of variants) {
      const service: DependencyService = {
        collect: async () => dto,
      };
      const app = createApp({ dependencyService: service });
      const result = await runViaServer(app, ["--json"]);
      expect(result.code).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain(
        "invalid Dependency Intelligence response",
      );
    }
  });

  test("accepts a large valid DTO end-to-end without truncating JSON output", async () => {
    const manifestCount = 220;
    const declarationsPerManifest = 20;
    const manifests: DependencyManifestDTO[] = [];
    for (let index = 0; index < manifestCount; index += 1) {
      const root = `pkg-${String(index).padStart(3, "0")}`;
      const path = `${root}/package.json`;
      const declarations: DependencyDeclarationDTO[] = Array.from(
        { length: declarationsPerManifest },
        (_, declarationIndex) => ({
          name: `dep-${String(declarationIndex).padStart(2, "0")}`,
          ecosystem: "nodejs" as const,
          manifestPath: path,
          packageRoot: root,
          group: "runtime" as const,
          constraint: "^1.0.0",
        }),
      );
      manifests.push({
        detection: "detected",
        path,
        packageRoot: root,
        ecosystem: "nodejs",
        format: "package-json",
        blobSha: index.toString(16).padStart(40, "0"),
        sizeBytes: 2_048,
        analysisStatus: "parsed",
        statusReason: null,
        declarations,
        diagnostics: [],
      });
    }
    const totalDeclarations = manifestCount * declarationsPerManifest;
    const large: DependencyIntelligenceDTO = {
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
        packageRootCount: manifestCount,
        manifestCount,
        ecosystems: [{ id: "nodejs", packageRootCount: manifestCount }],
        isLowerBound: false,
      },
      manifests,
      summary: {
        parsedManifests: manifestCount,
        partialManifests: 0,
        unsupportedManifests: 0,
        unavailableManifests: 0,
        tooLargeManifests: 0,
        invalidManifests: 0,
        notAnalyzedManifests: 0,
        observedDeclarations: totalDeclarations,
      },
      warnings: [],
      limitations: [...DEPENDENCY_INTELLIGENCE_LIMITATIONS],
    };
    const app = createApp({
      dependencyService: { collect: async () => large },
    });

    const result = await runViaServer(app, ["--json"]);

    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout.length).toBeGreaterThan(500_000);
    const dto = JSON.parse(result.stdout) as DependencyIntelligenceDTO;
    expect(dto.manifests).toHaveLength(manifestCount);
    expect(
      dto.manifests.reduce(
        (total, manifest) => total + manifest.declarations.length,
        0,
      ),
    ).toBe(totalDeclarations);
    expect(dto.summary.observedDeclarations).toBe(totalDeclarations);
  });

  test("authentication failures never leak tokens or upstream payloads through server and CLI", async () => {
    const mock = mockGitHub({
      repo: () =>
        jsonResponse(
          {
            message: `Bad credentials for ${SECRET} RAW_UPSTREAM_MARKER`,
          },
          { status: 401 },
        ),
    });
    const app = dependencyApp(mock);

    const result = await runViaServer(app, [], { GITHUB_TOKEN: SECRET });

    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("HTTP 502");
    expect(result.stderr).not.toContain(SECRET);
    expect(result.stderr).not.toContain("RAW_UPSTREAM_MARKER");
    expect(result.stderr).not.toContain("Bad credentials");
    expect(result.stderr).not.toContain("ghp_");
    expect(result.bridgeCalls).toHaveLength(1);
    expect(result.bridgeCalls[0]?.headers.has("authorization")).toBe(false);
    expect(result.bridgeCalls[0]?.body).not.toContain(SECRET);
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0]?.headers.get("authorization")).toBe(
      `Bearer ${SECRET}`,
    );
  });

  test("manifest, ecosystem, and declaration ordering is deterministic and canonical", async () => {
    const forwardMock = scenarioMock({
      entries: MANIFEST_FIXTURES,
      treeOrder: [0, 1, 2, 3],
    });
    const reverseMock = scenarioMock({
      entries: MANIFEST_FIXTURES,
      treeOrder: [3, 2, 1, 0],
    });

    const forward = await runViaServer(dependencyApp(forwardMock), ["--json"]);
    const reverse = await runViaServer(dependencyApp(reverseMock), ["--json"]);
    expect(forward.code).toBe(0);
    expect(reverse.code).toBe(0);
    expect(forward.stderr).toBe("");
    expect(reverse.stderr).toBe("");

    const forwardDto = JSON.parse(forward.stdout) as DependencyIntelligenceDTO;
    const reverseDto = JSON.parse(reverse.stdout) as DependencyIntelligenceDTO;
    const comparableForward = structuredClone(
      forwardDto,
    ) as Partial<DependencyIntelligenceDTO>;
    const comparableReverse = structuredClone(
      reverseDto,
    ) as Partial<DependencyIntelligenceDTO>;
    delete comparableForward.generatedAt;
    delete comparableReverse.generatedAt;
    expect(comparableReverse).toEqual(comparableForward);

    expect(forwardDto.manifests.map((manifest) => manifest.path)).toEqual([
      "backend/composer.json",
      "package.json",
      "services/api/go.mod",
      "services/api/requirements.txt",
    ]);
    expect(forwardDto.inventory.ecosystems.map((entry) => entry.id)).toEqual([
      "nodejs",
      "python",
      "go",
      "php",
    ]);
    expect(
      forwardDto.manifests.map((manifest) =>
        manifest.declarations.map((declaration) => declaration.name),
      ),
    ).toEqual([
      ["monolog/monolog", "php", "phpunit/phpunit"],
      ["react", "typescript"],
      ["example.com/direct", "example.com/indirect"],
      ["flask", "requests"],
    ]);
  });

  test("existing health and CLI help behavior remains intact", async () => {
    const app = createApp({
      dependencyService: {
        collect: async () => {
          throw new Error("health route must not collect dependencies");
        },
      },
    });
    const health = await app.fetch(localRequest("http://localhost/health"));
    expect(health.status).toBe(200);
    const healthBody = (await health.json()) as {
      name?: string;
      status?: string;
    };
    expect(healthBody.name).toBe("RepoPulse");
    expect(healthBody.status).toBe("ok");

    const { io, stdout, stderr } = createIO();
    const code = await runCli(["help"], io);
    expect(code).toBe(0);
    expect(stderr).toHaveLength(0);
    expect(stdout.join("")).toContain("dependencies <owner/repository>");
    expect(stdout.join("")).toContain("analyze <owner/repository>");
  });
});
