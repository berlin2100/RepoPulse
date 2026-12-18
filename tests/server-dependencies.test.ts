import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DEPENDENCY_COLLECTION_MAX_FETCHED_MANIFESTS,
  DEPENDENCY_COLLECTION_MAX_MANIFEST_BYTES,
} from "@repopulse/dependencies";
import {
  GitHubClient,
  type RepositoryRef,
} from "@repopulse/github";
import type {
  DependencyIntelligenceDTO,
  RepositorySnapshotDTO,
} from "@repopulse/shared";
import { scoreRepository } from "@repopulse/scoring";
import {
  createApp,
  createGitHubDependencyService,
  createGitHubDependencyServiceFromEnv,
  type AnalyzeService,
  type DependencyService,
  type ScoreService,
} from "@repopulse/server";
import {
  buildSnapshot,
  createFetchMock,
  jsonResponse,
  type FetchMock,
  type RecordedRequest,
} from "./helpers/github";
import { localRequest } from "./helpers/local-request";

const SECRET = "ghp_phase_5614_server_secret";
const API_PREFIX = "/repos/acme/demo";
const BLOB_PREFIX = `${API_PREFIX}/git/blobs/`;

const PACKAGE_JSON = JSON.stringify({
  name: "demo",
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

const EXPECTED_SECURITY_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};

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

interface MockGitHubOptions {
  repo?: (request: RecordedRequest) => Response | Promise<Response>;
  tree?: (request: RecordedRequest) => Response | Promise<Response>;
  blobs?: Record<
    string,
    (request: RecordedRequest) => Response | Promise<Response>
  >;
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

function dependencyApp(
  mock: FetchMock,
  options: {
    env?: Record<string, string | undefined>;
    maxTreeEntries?: number;
  } = {},
) {
  const env: Record<string, string | undefined> = {
    GITHUB_TOKEN: SECRET,
    GITHUB_MAX_RETRIES: "0",
    GITHUB_CACHE_TTL_MS: "0",
    ...options.env,
  };
  const dependencyService = createGitHubDependencyServiceFromEnv(env, {
    fetch: mock.fetch,
    ...(options.maxTreeEntries !== undefined
      ? { maxTreeEntries: options.maxTreeEntries }
      : {}),
  });
  return createApp({ env, dependencyService });
}

function dependencyRequest(
  body?: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
  } = {},
): Request {
  const method = options.method ?? "POST";
  const headers: Record<string, string> = {
    ...(method === "GET" ? {} : { "content-type": "application/json" }),
    ...options.headers,
  };
  return localRequest("http://localhost/api/dependencies", {
    method,
    headers,
    ...(method !== "GET" && body !== undefined ? { body } : {}),
  });
}

function repositoryRequest(repository: string): Request {
  return dependencyRequest(JSON.stringify({ repository }));
}

function expectSecurityHeaders(response: Response): void {
  for (const [name, value] of Object.entries(EXPECTED_SECURITY_HEADERS)) {
    expect(response.headers.get(name)).toBe(value);
  }
}

async function expectSafeError(
  response: Response,
  status: number,
  code: string,
): Promise<{
  error: string;
  message: string;
  details?: Record<string, unknown>;
}> {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expectSecurityHeaders(response);
  const body = (await response.json()) as {
    error: string;
    message: string;
    details?: Record<string, unknown>;
  };
  expect(body.error).toBe(code);
  expect(typeof body.message).toBe("string");
  expect(body.message.length).toBeGreaterThan(0);
  return body;
}

function blobCalls(mock: FetchMock): string[] {
  return mock.calls
    .filter((call) => call.url.pathname.startsWith(BLOB_PREFIX))
    .map((call) => call.url.pathname.slice(BLOB_PREFIX.length));
}

function diagnosticCodes(dto: DependencyIntelligenceDTO): string[] {
  return dto.warnings.map((warning) => warning.code);
}

describe("POST /api/dependencies — success", () => {
  test("collects multiple supported manifest types and returns the shared DTO", async () => {
    const manifests = [
      { path: "package.json", sha: shaFor(1), content: PACKAGE_JSON },
      {
        path: "backend/composer.json",
        sha: shaFor(2),
        content: COMPOSER_JSON,
      },
      { path: "services/api/go.mod", sha: shaFor(3), content: GO_MOD },
      {
        path: "services/api/requirements.txt",
        sha: shaFor(4),
        content: REQUIREMENTS,
      },
    ];
    const blobs: NonNullable<MockGitHubOptions["blobs"]> = {};
    for (const manifest of manifests) {
      blobs[manifest.sha] = () =>
        jsonResponse(blobPayload(manifest.sha, manifest.content));
    }
    const mock = mockGitHub({
      tree: () =>
        jsonResponse(
          treePayload(
            manifests.map((manifest) =>
              treeEntryPayload(manifest.path, manifest.sha, manifest.content),
            ),
          ),
        ),
      blobs,
    });
    const app = dependencyApp(mock);

    const response = await app.fetch(
      repositoryRequest("acme/demo"),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expectSecurityHeaders(response);

    const text = await response.text();
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain("ghp_");
    const dto = JSON.parse(text) as DependencyIntelligenceDTO;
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
    expect(
      dto.manifests.map((manifest) => manifest.analysisStatus),
    ).toEqual(["parsed", "parsed", "parsed", "parsed"]);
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
    expect(dto.manifests.flatMap((manifest) => manifest.declarations)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "react",
          ecosystem: "nodejs",
          group: "runtime",
          constraint: "^18.2.0",
        }),
        expect.objectContaining({
          name: "requests",
          ecosystem: "python",
          group: "runtime",
          constraint: ">=2.31,<3",
        }),
        expect.objectContaining({
          name: "example.com/direct",
          ecosystem: "go",
          group: "runtime",
          constraint: "v1.2.3",
        }),
        expect.objectContaining({
          name: "monolog/monolog",
          ecosystem: "php",
          group: "runtime",
          constraint: "^3.0",
        }),
      ]),
    );
    expect(dto.warnings).toEqual([]);
    expect(dto.limitations.length).toBeGreaterThanOrEqual(3);
    expect(dto.limitations.join(" ")).toContain(
      "not installed or resolved package versions",
    );

    expect(mock.calls).toHaveLength(6);
    expect(
      mock.calls.filter((call) => call.url.pathname === API_PREFIX),
    ).toHaveLength(1);
    const treeCalls = mock.calls.filter(
      (call) => call.url.pathname === `${API_PREFIX}/git/trees/main`,
    );
    expect(treeCalls).toHaveLength(1);
    expect(treeCalls[0]?.url.searchParams.get("recursive")).toBe("1");
    expect(blobCalls(mock)).toEqual([
      shaFor(2),
      shaFor(1),
      shaFor(3),
      shaFor(4),
    ]);
    for (const call of mock.calls) {
      expect(call.headers.get("authorization")).toBe(`Bearer ${SECRET}`);
      expect(call.url.toString()).not.toContain(SECRET);
    }
  });

  test("accepts the canonical GitHub URL repository input form", async () => {
    const mock = mockGitHub({
      tree: () =>
        jsonResponse(
          treePayload([
            treeEntryPayload("package.json", shaFor(1), PACKAGE_JSON),
          ]),
        ),
      blobs: {
        [shaFor(1)]: () =>
          jsonResponse(blobPayload(shaFor(1), PACKAGE_JSON)),
      },
    });
    const app = dependencyApp(mock);

    const response = await app.fetch(
      repositoryRequest("https://github.com/acme/demo/"),
    );

    expect(response.status).toBe(200);
    const dto = (await response.json()) as DependencyIntelligenceDTO;
    expect(dto.repository.fullName).toBe("acme/demo");
    expect(dto.inventory.status).toBe("present");
    expect(dto.summary.parsedManifests).toBe(1);
  });

  test("returns missing inventory when no supported manifests exist", async () => {
    const mock = mockGitHub({
      tree: () =>
        jsonResponse(
          treePayload([
            {
              path: "README.md",
              mode: "100644",
              type: "blob",
              sha: shaFor(99),
              size: 10,
              url: null,
            },
          ]),
        ),
    });
    const app = dependencyApp(mock);

    const response = await app.fetch(repositoryRequest("acme/demo"));

    expect(response.status).toBe(200);
    const dto = (await response.json()) as DependencyIntelligenceDTO;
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
    expect(diagnosticCodes(dto)).toContain("no_supported_manifests");
    expect(dto.manifests).toEqual([]);
    expect(mock.calls).toHaveLength(2);
    expect(blobCalls(mock)).toEqual([]);
  });

  test("reports unavailable inventory when the default branch is unknown", async () => {
    const mock = mockGitHub({
      repo: () =>
        jsonResponse(repositoryPayload({ default_branch: null })),
      tree: () => {
        throw new Error("tree must not be fetched without a default branch");
      },
    });
    const app = dependencyApp(mock);

    const response = await app.fetch(repositoryRequest("acme/demo"));

    expect(response.status).toBe(200);
    const dto = (await response.json()) as DependencyIntelligenceDTO;
    expect(dto.repository.fullName).toBe("acme/demo");
    expect(dto.inventory).toEqual({
      status: "unavailable",
      treeTruncated: false,
      treeTruncatedReason: null,
      packageRootCount: null,
      manifestCount: null,
      ecosystems: [],
      isLowerBound: false,
    });
    expect(dto.manifests).toEqual([]);
    expect(dto.summary).toEqual({
      parsedManifests: null,
      partialManifests: null,
      unsupportedManifests: null,
      unavailableManifests: null,
      tooLargeManifests: null,
      invalidManifests: null,
      notAnalyzedManifests: null,
      observedDeclarations: null,
    });
    expect(diagnosticCodes(dto)).toContain("tree_unavailable");
    expect(dto.limitations.join(" ")).toContain(
      "dependency evidence is unavailable rather than empty",
    );
    expect(mock.calls).toHaveLength(1);
    expect(blobCalls(mock)).toEqual([]);
  });

  test("preserves truncated GitHub tree evidence as a lower bound", async () => {
    const mock = mockGitHub({
      tree: () =>
        jsonResponse(
          treePayload(
            [
              treeEntryPayload(
                "package.json",
                shaFor(1),
                PACKAGE_JSON,
              ),
            ],
            true,
          ),
        ),
      blobs: {
        [shaFor(1)]: () =>
          jsonResponse(blobPayload(shaFor(1), PACKAGE_JSON)),
      },
    });
    const app = dependencyApp(mock);

    const response = await app.fetch(repositoryRequest("acme/demo"));

    expect(response.status).toBe(200);
    const dto = (await response.json()) as DependencyIntelligenceDTO;
    expect(dto.inventory).toMatchObject({
      status: "present",
      treeTruncated: true,
      treeTruncatedReason: "github",
      manifestCount: 1,
      isLowerBound: true,
    });
    expect(dto.manifests[0]?.analysisStatus).toBe("parsed");
    expect(diagnosticCodes(dto)).toContain("tree_truncated");
    expect(dto.limitations.join(" ")).toContain(
      "collected repository tree was truncated",
    );
  });

  test("preserves local entry-limit truncation evidence and reason", async () => {
    const mock = mockGitHub({
      tree: () =>
        jsonResponse(
          treePayload([
            treeEntryPayload("package.json", shaFor(1), PACKAGE_JSON),
            {
              path: "README.md",
              mode: "100644",
              type: "blob",
              sha: shaFor(99),
              size: 10,
              url: null,
            },
          ]),
        ),
      blobs: {
        [shaFor(1)]: () =>
          jsonResponse(blobPayload(shaFor(1), PACKAGE_JSON)),
      },
    });
    const app = dependencyApp(mock, { maxTreeEntries: 1 });

    const response = await app.fetch(repositoryRequest("acme/demo"));

    expect(response.status).toBe(200);
    const dto = (await response.json()) as DependencyIntelligenceDTO;
    expect(dto.inventory).toMatchObject({
      status: "present",
      treeTruncated: true,
      treeTruncatedReason: "entry_limit",
      manifestCount: 1,
      isLowerBound: true,
    });
    expect(diagnosticCodes(dto)).toContain("tree_truncated");
    expect(dto.limitations.join(" ")).toContain(
      "collected repository tree was truncated",
    );
  });

  test("preserves partial collection results when a manifest blob retrieval fails", async () => {
    const mock = mockGitHub({
      tree: () =>
        jsonResponse(
          treePayload([
            treeEntryPayload("package.json", shaFor(1), PACKAGE_JSON),
            treeEntryPayload(
              "requirements.txt",
              shaFor(2),
              REQUIREMENTS,
            ),
          ]),
        ),
      blobs: {
        [shaFor(1)]: () =>
          jsonResponse(blobPayload(shaFor(1), PACKAGE_JSON)),
        [shaFor(2)]: () =>
          jsonResponse(
            { message: "raw-blob-failure-marker" },
            { status: 404 },
          ),
      },
    });
    const app = dependencyApp(mock);

    const response = await app.fetch(repositoryRequest("acme/demo"));

    expect(response.status).toBe(200);
    const serialized = await response.text();
    expect(serialized).not.toContain("raw-blob-failure-marker");
    expect(serialized).not.toContain(SECRET);
    const dto = JSON.parse(serialized) as DependencyIntelligenceDTO;
    expect(dto.inventory).toMatchObject({
      status: "present",
      manifestCount: 2,
      isLowerBound: false,
    });
    expect(
      dto.manifests.map((manifest) => ({
        path: manifest.path,
        status: manifest.analysisStatus,
        reason: manifest.statusReason,
      })),
    ).toEqual([
      {
        path: "package.json",
        status: "parsed",
        reason: null,
      },
      {
        path: "requirements.txt",
        status: "unavailable",
        reason: "retrieval_failed",
      },
    ]);
    expect(dto.summary).toMatchObject({
      parsedManifests: 1,
      unavailableManifests: 1,
      observedDeclarations: 2,
    });
    expect(dto.warnings).toContainEqual(
      expect.objectContaining({
        code: "blob_retrieval_failed",
        manifestPath: "requirements.txt",
      }),
    );
    expect(blobCalls(mock)).toEqual([shaFor(1), shaFor(2)]);
  });

  test("marks malformed blob content invalid without leaking raw content", async () => {
    const rawBlobContent = "raw-invalid-base64-marker!!!";
    const mock = mockGitHub({
      tree: () =>
        jsonResponse(
          treePayload([
            treeEntryPayload("package.json", shaFor(1), PACKAGE_JSON),
          ]),
        ),
      blobs: {
        [shaFor(1)]: () =>
          jsonResponse({
            sha: shaFor(1),
            size: 16,
            encoding: "base64",
            content: rawBlobContent,
          }),
      },
    });
    const app = dependencyApp(mock);

    const response = await app.fetch(repositoryRequest("acme/demo"));

    expect(response.status).toBe(200);
    const serialized = await response.text();
    expect(serialized).not.toContain(rawBlobContent);
    const dto = JSON.parse(serialized) as DependencyIntelligenceDTO;
    expect(dto.manifests[0]).toMatchObject({
      path: "package.json",
      analysisStatus: "invalid",
      statusReason: "invalid_blob_content",
      declarations: [],
    });
    expect(dto.summary).toMatchObject({
      invalidManifests: 1,
      observedDeclarations: 0,
    });
    expect(diagnosticCodes(dto)).toContain("invalid_blob_content");
    expect(blobCalls(mock)).toEqual([shaFor(1)]);
  });

  test("stops further manifest retrieval after a blob rate limit while returning diagnostics", async () => {
    const mock = mockGitHub({
      tree: () =>
        jsonResponse(
          treePayload([
            treeEntryPayload("package.json", shaFor(1), PACKAGE_JSON),
            treeEntryPayload(
              "requirements.txt",
              shaFor(2),
              REQUIREMENTS,
            ),
          ]),
        ),
      blobs: {
        [shaFor(1)]: () =>
          jsonResponse(
            { message: "raw-blob-rate-limit-marker" },
            {
              status: 429,
              headers: { "retry-after": "60" },
            },
          ),
        [shaFor(2)]: () =>
          jsonResponse(blobPayload(shaFor(2), REQUIREMENTS)),
      },
    });
    const app = dependencyApp(mock);

    const response = await app.fetch(repositoryRequest("acme/demo"));

    expect(response.status).toBe(200);
    const serialized = await response.text();
    expect(serialized).not.toContain("raw-blob-rate-limit-marker");
    const dto = JSON.parse(serialized) as DependencyIntelligenceDTO;
    expect(
      dto.manifests.map((manifest) => ({
        path: manifest.path,
        status: manifest.analysisStatus,
        reason: manifest.statusReason,
      })),
    ).toEqual([
      {
        path: "package.json",
        status: "unavailable",
        reason: "rate_limited",
      },
      {
        path: "requirements.txt",
        status: "not_analyzed",
        reason: "rate_limited",
      },
    ]);
    expect(dto.summary).toMatchObject({
      unavailableManifests: 1,
      notAnalyzedManifests: 1,
      observedDeclarations: 0,
    });
    expect(diagnosticCodes(dto)).toContain("rate_limited");
    expect(dto.limitations.join(" ")).toContain(
      "GitHub rate limiting stopped remaining manifest retrieval",
    );
    expect(blobCalls(mock)).toEqual([shaFor(1)]);
  });
});

describe("POST /api/dependencies — request validation and policy", () => {
  function trackingApp() {
    let calls = 0;
    const service: DependencyService = {
      collect: async () => {
        calls += 1;
        throw new Error("validation should prevent dependency collection");
      },
    };
    return {
      app: createApp({ dependencyService: service }),
      calls: () => calls,
    };
  }

  test("rejects missing bodies, malformed JSON, and malformed request fields", async () => {
    const tracker = trackingApp();

    const missingBody = await tracker.app.fetch(dependencyRequest());
    expect((await expectSafeError(missingBody, 400, "invalid_json")).error).toBe(
      "invalid_json",
    );

    const malformed = await tracker.app.fetch(dependencyRequest("{not json"));
    expect((await expectSafeError(malformed, 400, "invalid_json")).error).toBe(
      "invalid_json",
    );

    for (const body of [
      "{}",
      JSON.stringify({ repository: 42 }),
      JSON.stringify({ repository: null }),
      JSON.stringify({ repository: ["acme/demo"] }),
      "[]",
      "null",
    ]) {
      const response = await tracker.app.fetch(dependencyRequest(body));
      await expectSafeError(response, 400, "invalid_request");
    }

    expect(tracker.calls()).toBe(0);
  });

  test("rejects invalid repository identifiers and invalid references", async () => {
    const tracker = trackingApp();
    const cases: Array<{ repository: string; reason: string }> = [
      { repository: "   ", reason: "empty_input" },
      { repository: "-acme/demo", reason: "invalid_owner" },
      { repository: "acme/demo.git", reason: "invalid_repository" },
      { repository: "acme/demo/subpath", reason: "extra_segments" },
      { repository: "acme/demo?tab=readme", reason: "query_or_fragment" },
      {
        repository: "https://github.com/acme/demo/issues",
        reason: "extra_segments",
      },
      {
        repository: "https://github.com/acme/demo?tab=readme",
        reason: "query_or_fragment",
      },
      {
        repository: "https://github.com/acme/demo#readme",
        reason: "query_or_fragment",
      },
      {
        repository: "http://github.com/acme/demo",
        reason: "insecure_protocol",
      },
      {
        repository: "https://example.com/acme/demo",
        reason: "unsupported_host",
      },
      {
        repository: "https://user:pass@github.com/acme/demo",
        reason: "invalid_format",
      },
    ];

    for (const entry of cases) {
      const response = await tracker.app.fetch(
        repositoryRequest(entry.repository),
      );
      const body = await expectSafeError(
        response,
        400,
        "invalid_repository",
      );
      expect(body.details).toEqual({ reason: entry.reason });
    }

    expect(tracker.calls()).toBe(0);
  });

  test("enforces method, media type, and body-size policy", async () => {
    const tracker = trackingApp();

    const method = await tracker.app.fetch(dependencyRequest(undefined, {
      method: "GET",
    }));
    await expectSafeError(method, 405, "method_not_allowed");
    expect(method.headers.get("allow")).toBe("POST");

    const mediaType = await tracker.app.fetch(
      dependencyRequest(JSON.stringify({ repository: "acme/demo" }), {
        headers: { "content-type": "text/plain" },
      }),
    );
    await expectSafeError(mediaType, 415, "unsupported_media_type");

    const limited = createApp({
      dependencyService: {
        collect: async () => {
          throw new Error("body limit should prevent collection");
        },
      },
      maxBodyBytes: 16,
    });
    const oversized = await limited.fetch(
      repositoryRequest("acme/demo"),
    );
    await expectSafeError(oversized, 413, "payload_too_large");
    expect(tracker.calls()).toBe(0);
  });

  test("reuses Host and cross-origin request policy for the new route", async () => {
    const tracker = trackingApp();

    const badHost = await tracker.app.fetch(
      dependencyRequest(JSON.stringify({ repository: "acme/demo" }), {
        headers: { host: "evil.example" },
      }),
    );
    await expectSafeError(badHost, 403, "host_not_allowed");

    const crossOrigin = await tracker.app.fetch(
      dependencyRequest(JSON.stringify({ repository: "acme/demo" }), {
        headers: { origin: "https://evil.example" },
      }),
    );
    await expectSafeError(crossOrigin, 403, "cross_origin_rejected");

    const crossSite = await tracker.app.fetch(
      dependencyRequest(JSON.stringify({ repository: "acme/demo" }), {
        headers: { "sec-fetch-site": "cross-site" },
      }),
    );
    await expectSafeError(crossSite, 403, "cross_origin_rejected");
    expect(tracker.calls()).toBe(0);
  });
});

describe("POST /api/dependencies — GitHub failure mapping", () => {
  test("maps authentication failure to a safe 502 without leaking tokens or upstream bodies", async () => {
    const rawUpstreamMarker = "raw-auth-upstream-marker";
    const mock = mockGitHub({
      repo: () =>
        jsonResponse(
          {
            message: `Bad credentials for ${SECRET} ${rawUpstreamMarker}`,
            documentation_url: "https://docs.example/raw-auth-upstream-marker",
          },
          { status: 401 },
        ),
    });
    const app = dependencyApp(mock);

    const response = await app.fetch(repositoryRequest("acme/demo"));

    const body = await expectSafeError(
      response,
      502,
      "github_authentication_failed",
    );
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain(SECRET);
    expect(serialized).not.toContain(rawUpstreamMarker);
    expect(serialized).not.toContain("docs.example");
    expect(mock.calls[0]?.headers.get("authorization")).toBe(
      `Bearer ${SECRET}`,
    );
    expect(mock.calls[0]?.url.toString()).not.toContain(SECRET);
  });

  test("maps not-found and forbidden responses using existing server conventions", async () => {
    const notFoundMock = mockGitHub({
      repo: () =>
        jsonResponse(
          { message: "raw-not-found-marker" },
          { status: 404 },
        ),
    });
    const notFoundApp = dependencyApp(notFoundMock);
    const notFound = await notFoundApp.fetch(repositoryRequest("acme/demo"));
    const notFoundBody = await expectSafeError(
      notFound,
      404,
      "repository_not_found",
    );
    expect(JSON.stringify(notFoundBody)).not.toContain("raw-not-found-marker");

    const forbiddenMock = mockGitHub({
      repo: () =>
        jsonResponse(
          { message: "raw-forbidden-marker" },
          { status: 403 },
        ),
    });
    const forbiddenApp = dependencyApp(forbiddenMock);
    const forbidden = await forbiddenApp.fetch(
      repositoryRequest("acme/demo"),
    );
    const forbiddenBody = await expectSafeError(
      forbidden,
      502,
      "github_forbidden",
    );
    expect(JSON.stringify(forbiddenBody)).not.toContain(
      "raw-forbidden-marker",
    );
  });

  test("maps endpoint-level rate limits to 429 with retry metadata", async () => {
    const rawRateLimitMarker = "raw-rate-limit-marker";
    const resetSeconds = Math.floor(Date.now() / 1000) + 30;
    const mock = mockGitHub({
      repo: () =>
        jsonResponse(
          { message: rawRateLimitMarker },
          {
            status: 429,
            headers: {
              "retry-after": "30",
              "x-ratelimit-remaining": "0",
              "x-ratelimit-reset": String(resetSeconds),
            },
          },
        ),
    });
    const app = dependencyApp(mock);

    const response = await app.fetch(repositoryRequest("acme/demo"));

    expect(response.headers.get("retry-after")).toBe("30");
    const body = await expectSafeError(response, 429, "github_rate_limited");
    expect(body.details).toEqual({
      retryAfterSeconds: 30,
      resetAt: new Date(resetSeconds * 1000).toISOString(),
    });
    expect(JSON.stringify(body)).not.toContain(rawRateLimitMarker);
    expect(JSON.stringify(body)).not.toContain(SECRET);
  });

  test("maps network failures without exposing raw error text or token material", async () => {
    const rawNetworkMarker = "raw-network-marker";
    const mock = mockGitHub({
      repo: () => {
        throw new Error(
          `socket failure ${SECRET} ${rawNetworkMarker}`,
        );
      },
    });
    const app = dependencyApp(mock);

    const response = await app.fetch(repositoryRequest("acme/demo"));

    const body = await expectSafeError(response, 502, "github_unreachable");
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain(SECRET);
    expect(serialized).not.toContain(rawNetworkMarker);
    expect(serialized).not.toContain("socket failure");
  });

  test("maps upstream server failures to a safe 502", async () => {
    const rawServerMarker = "raw-server-marker";
    const mock = mockGitHub({
      repo: () =>
        jsonResponse(
          { message: rawServerMarker },
          { status: 500 },
        ),
    });
    const app = dependencyApp(mock);

    const response = await app.fetch(repositoryRequest("acme/demo"));

    const body = await expectSafeError(response, 502, "github_upstream_error");
    expect(JSON.stringify(body)).not.toContain(rawServerMarker);
  });

  test("maps client timeouts to 504", async () => {
    const mock = createFetchMock(
      () => new Promise<Response>(() => {}),
    );
    const client = new GitHubClient({
      fetch: mock.fetch,
      maxRetries: 0,
      requestTimeoutMs: 15,
      cacheTtlMs: 0,
    });
    const app = createApp({
      dependencyService: createGitHubDependencyService({ client }),
    });

    const response = await app.fetch(repositoryRequest("acme/demo"));

    await expectSafeError(response, 504, "github_timeout");
  });

  test("maps malformed or incomplete tree responses to a safe 502", async () => {
    const treeResponses: Array<() => Response> = [
      () =>
        jsonResponse({
          sha: "f".repeat(40),
          tree: "not-an-array",
          truncated: false,
        }),
      () =>
        jsonResponse({
          sha: "f".repeat(40),
          truncated: false,
        }),
      () => jsonResponse("not-an-object"),
      () => jsonResponse(null),
    ];

    for (const treeResponse of treeResponses) {
      const mock = mockGitHub({ tree: treeResponse });
      const app = dependencyApp(mock);
      const response = await app.fetch(repositoryRequest("acme/demo"));
      await expectSafeError(response, 502, "github_invalid_response");
      expect(mock.calls).toHaveLength(2);
      expect(blobCalls(mock)).toEqual([]);
    }
  });

  test("maps unexpected internal errors to a safe 500 without stack traces", async () => {
    const app = createApp({
      dependencyService: {
        collect: async () => {
          throw new Error("secret internal dependency failure");
        },
      },
    });

    const response = await app.fetch(repositoryRequest("acme/demo"));

    expect(response.status).toBe(500);
    const serialized = await response.text();
    expect(serialized).not.toContain("secret internal dependency failure");
    expect(serialized).not.toContain("stack");
    expect(serialized).not.toContain(".ts:");
    const body = JSON.parse(serialized) as { error: string; message: string };
    expect(body.error).toBe("internal_error");
    expect(body.message).toBe("An unexpected server error occurred.");
  });
});

describe("POST /api/dependencies — resource limits and security boundaries", () => {
  test("enforces the per-manifest byte limit without retrieving oversized content", async () => {
    const oversizedSha = shaFor(1);
    const validSha = shaFor(2);
    const mock = mockGitHub({
      tree: () =>
        jsonResponse(
          treePayload([
            treeEntryPayload("package.json", oversizedSha, PACKAGE_JSON, {
              size: DEPENDENCY_COLLECTION_MAX_MANIFEST_BYTES + 1,
            }),
            treeEntryPayload(
              "requirements.txt",
              validSha,
              REQUIREMENTS,
            ),
          ]),
        ),
      blobs: {
        [oversizedSha]: () =>
          jsonResponse(
            { message: "oversized blob must not be requested" },
            { status: 500 },
          ),
        [validSha]: () =>
          jsonResponse(blobPayload(validSha, REQUIREMENTS)),
      },
    });
    const app = dependencyApp(mock);

    const response = await app.fetch(repositoryRequest("acme/demo"));

    expect(response.status).toBe(200);
    const dto = (await response.json()) as DependencyIntelligenceDTO;
    expect(dto.manifests[0]).toMatchObject({
      path: "package.json",
      analysisStatus: "too_large",
      statusReason: "manifest_too_large",
      declarations: [],
    });
    expect(dto.manifests[1]).toMatchObject({
      path: "requirements.txt",
      analysisStatus: "parsed",
    });
    expect(dto.summary).toMatchObject({
      tooLargeManifests: 1,
      parsedManifests: 1,
    });
    expect(dto.warnings).toContainEqual(
      expect.objectContaining({
        code: "manifest_too_large",
        manifestPath: "package.json",
      }),
    );
    expect(blobCalls(mock)).toEqual([validSha]);
  });

  test("enforces the supported-manifest retrieval count limit without duplicate requests", async () => {
    const manifestCount =
      DEPENDENCY_COLLECTION_MAX_FETCHED_MANIFESTS + 2;
    const manifests = Array.from({ length: manifestCount }, (_, index) => {
      const content = JSON.stringify({
        name: `pkg-${index}`,
        dependencies: { [`dep-${index}`]: "1.0.0" },
      });
      return {
        path: `pkg-${String(index).padStart(2, "0")}/package.json`,
        sha: shaFor(index + 1),
        content,
      };
    });
    const blobs: NonNullable<MockGitHubOptions["blobs"]> = {};
    for (const manifest of manifests) {
      blobs[manifest.sha] = () =>
        jsonResponse(blobPayload(manifest.sha, manifest.content));
    }
    const mock = mockGitHub({
      tree: () =>
        jsonResponse(
          treePayload(
            manifests.map((manifest) =>
              treeEntryPayload(manifest.path, manifest.sha, manifest.content),
            ),
          ),
        ),
      blobs,
    });
    const app = dependencyApp(mock);

    const response = await app.fetch(repositoryRequest("acme/demo"));

    expect(response.status).toBe(200);
    const dto = (await response.json()) as DependencyIntelligenceDTO;
    expect(dto.manifests).toHaveLength(manifestCount);
    expect(dto.summary).toMatchObject({
      parsedManifests: DEPENDENCY_COLLECTION_MAX_FETCHED_MANIFESTS,
      notAnalyzedManifests: 2,
      observedDeclarations: DEPENDENCY_COLLECTION_MAX_FETCHED_MANIFESTS,
    });
    const skipped = dto.manifests.slice(
      DEPENDENCY_COLLECTION_MAX_FETCHED_MANIFESTS,
    );
    expect(
      skipped.map((manifest) => ({
        status: manifest.analysisStatus,
        reason: manifest.statusReason,
      })),
    ).toEqual([
      { status: "not_analyzed", reason: "manifest_limit_reached" },
      { status: "not_analyzed", reason: "manifest_limit_reached" },
    ]);
    expect(diagnosticCodes(dto)).toContain("manifest_limit_reached");
    expect(dto.limitations.join(" ")).toContain(
      "Only the first supported manifests in codepoint path order were selected",
    );
    const requested = blobCalls(mock);
    expect(requested).toHaveLength(
      DEPENDENCY_COLLECTION_MAX_FETCHED_MANIFESTS,
    );
    expect(new Set(requested).size).toBe(requested.length);
  });

  test("enforces the combined decoded byte budget without retrieving over-budget manifests", async () => {
    const chunkBytes = 240 * 1024;
    const prefix = '{"name":"budget","description":"';
    const suffix = '","dependencies":{}}';
    const content =
      prefix +
      "x".repeat(chunkBytes - prefix.length - suffix.length) +
      suffix;
    expect(byteLength(content)).toBe(chunkBytes);
    const encodedContent = Buffer.from(content, "utf8").toString("base64");
    const manifests = Array.from({ length: 9 }, (_, index) => ({
      path: `budget-${index}/package.json`,
      sha: shaFor(index + 1),
    }));
    const blobs: NonNullable<MockGitHubOptions["blobs"]> = {};
    for (const manifest of manifests) {
      blobs[manifest.sha] = () =>
        jsonResponse({
          sha: manifest.sha,
          size: chunkBytes,
          encoding: "base64",
          content: encodedContent,
        });
    }
    const mock = mockGitHub({
      tree: () =>
        jsonResponse(
          treePayload(
            manifests.map((manifest) => ({
              path: manifest.path,
              mode: "100644",
              type: "blob",
              sha: manifest.sha,
              size: chunkBytes,
              url: `https://api.github.com${BLOB_PREFIX}${manifest.sha}`,
            })),
          ),
        ),
      blobs,
    });
    const app = dependencyApp(mock);

    const response = await app.fetch(repositoryRequest("acme/demo"));

    expect(response.status).toBe(200);
    const dto = (await response.json()) as DependencyIntelligenceDTO;
    expect(dto.manifests).toHaveLength(9);
    expect(dto.manifests[8]).toMatchObject({
      analysisStatus: "not_analyzed",
      statusReason: "total_byte_budget_exhausted",
      declarations: [],
    });
    expect(diagnosticCodes(dto)).toContain("total_byte_budget_exhausted");
    expect(dto.limitations.join(" ")).toContain(
      "combined decoded manifest byte budget was exhausted",
    );
    const requested = blobCalls(mock);
    expect(requested).toHaveLength(8);
    expect(requested).toEqual(manifests.slice(0, 8).map((entry) => entry.sha));
    expect(requested).not.toContain(manifests[8]?.sha);
  });

  test("supports unauthenticated GitHub configuration without sending an authorization header", async () => {
    const mock = mockGitHub({
      tree: () =>
        jsonResponse(
          treePayload([
            treeEntryPayload("package.json", shaFor(1), PACKAGE_JSON),
          ]),
        ),
      blobs: {
        [shaFor(1)]: () =>
          jsonResponse(blobPayload(shaFor(1), PACKAGE_JSON)),
      },
    });
    const env: Record<string, string | undefined> = {
      GITHUB_MAX_RETRIES: "0",
      GITHUB_CACHE_TTL_MS: "0",
    };
    const app = createApp({
      env,
      dependencyService: createGitHubDependencyServiceFromEnv(env, {
        fetch: mock.fetch,
      }),
    });

    const response = await app.fetch(repositoryRequest("acme/demo"));

    expect(response.status).toBe(200);
    const dto = (await response.json()) as DependencyIntelligenceDTO;
    expect(dto.summary.parsedManifests).toBe(1);
    expect(mock.calls.length).toBeGreaterThan(0);
    for (const call of mock.calls) {
      expect(call.headers.get("authorization")).toBeNull();
    }
  });

  test("does not perform unexpected filesystem writes when a dependency service is injected", async () => {
    const dataDir = join(
      tmpdir(),
      `repopulse-dep-no-fs-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    );
    expect(existsSync(dataDir)).toBe(false);
    const mock = mockGitHub({
      tree: () =>
        jsonResponse(
          treePayload([
            treeEntryPayload("package.json", shaFor(1), PACKAGE_JSON),
          ]),
        ),
      blobs: {
        [shaFor(1)]: () =>
          jsonResponse(blobPayload(shaFor(1), PACKAGE_JSON)),
      },
    });
    const app = dependencyApp(mock, {
      env: { REPOPULSE_DATA_DIR: dataDir },
    });

    const response = await app.fetch(repositoryRequest("acme/demo"));

    expect(response.status).toBe(200);
    expect(existsSync(dataDir)).toBe(false);
  });
});

describe("POST /api/dependencies — regression boundaries", () => {
  test("leaves existing health, analyze, and score routes unchanged when dependency injection is present", async () => {
    const snapshot: RepositorySnapshotDTO = buildSnapshot();
    const report = scoreRepository(snapshot);
    const analyzeService: AnalyzeService = {
      analyze: async () => snapshot,
    };
    const scoreService: ScoreService = {
      score: async () => report,
    };
    const dto: DependencyIntelligenceDTO = {
      schemaVersion: "1.0",
      generatedAt: "2026-12-16T00:00:00.000Z",
      repository: {
        id: 424242,
        name: "demo",
        fullName: "acme/demo",
        htmlUrl: "https://github.com/acme/demo",
      },
      inventory: {
        status: "unavailable",
        treeTruncated: false,
        treeTruncatedReason: null,
        packageRootCount: null,
        manifestCount: null,
        ecosystems: [],
        isLowerBound: false,
      },
      manifests: [],
      summary: {
        parsedManifests: null,
        partialManifests: null,
        unsupportedManifests: null,
        unavailableManifests: null,
        tooLargeManifests: null,
        invalidManifests: null,
        notAnalyzedManifests: null,
        observedDeclarations: null,
      },
      warnings: [],
      limitations: [],
    };
    let collectRef: RepositoryRef | null = null;
    const dependencyService: DependencyService = {
      collect: async (ref) => {
        collectRef = ref;
        return dto;
      },
    };
    const app = createApp({
      service: analyzeService,
      scoreService,
      dependencyService,
    });

    const health = await app.fetch(localRequest("http://localhost/health"));
    expect(health.status).toBe(200);

    const analyze = await app.fetch(
      localRequest("http://localhost/api/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ repository: "acme/demo" }),
      }),
    );
    expect(analyze.status).toBe(200);
    expect(await analyze.json()).toEqual(snapshot);

    const score = await app.fetch(
      localRequest("http://localhost/api/score", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ repository: "acme/demo" }),
      }),
    );
    expect(score.status).toBe(200);
    expect(await score.json()).toEqual(report);

    const dependencies = await app.fetch(
      repositoryRequest("acme/demo"),
    );
    expect(dependencies.status).toBe(200);
    expect(await dependencies.json()).toEqual(dto);
    expect((collectRef as RepositoryRef | null)?.fullName).toBe("acme/demo");
  });
});
