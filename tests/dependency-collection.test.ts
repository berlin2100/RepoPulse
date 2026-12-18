import { describe, expect, test } from "bun:test";
import {
  DEPENDENCY_COLLECTION_MAX_DISCOVERED_MANIFESTS,
  DEPENDENCY_COLLECTION_MAX_FETCHED_MANIFESTS,
  DEPENDENCY_COLLECTION_MAX_MANIFEST_BYTES,
  DEPENDENCY_COLLECTION_MAX_TOTAL_BYTES,
  DEPENDENCY_COLLECTION_MAX_TOTAL_DECLARATIONS,
  collectDependencyManifests,
  createGitHubBlobTextFetcher,
  discoverDependencyManifests,
  type DependencyBlobFetchOptions,
  type DependencyBlobTextFetcher,
  type DependencyCollectionInput,
} from "@repopulse/dependencies";
import {
  GitHubClient,
  GitHubRateLimitError,
  parseRepositoryInput,
  type GitBlobTextFailureReason,
  type GitBlobTextResult,
} from "@repopulse/github";
import {
  DEPENDENCY_INTELLIGENCE_LIMITATIONS,
  type DependencyIntelligenceDTO,
  type FileTreeEntryDTO,
  type RepositoryRecordIdentityDTO,
} from "@repopulse/shared";

import { createFetchMock, jsonResponse } from "./helpers/github";

const REPOSITORY: RepositoryRecordIdentityDTO = {
  id: 424242,
  name: "demo",
  fullName: "acme/demo",
  htmlUrl: "https://github.com/acme/demo",
};

const GENERATED_AT = "2026-12-16T00:00:00.000Z";

function shaFor(value: number): string {
  return value.toString(16).padStart(40, "0");
}

function entry(
  path: string,
  sha: string,
  overrides: Partial<FileTreeEntryDTO> = {},
): FileTreeEntryDTO {
  return {
    path,
    type: "blob",
    size: null,
    sha,
    url: null,
    ...overrides,
  };
}

function okResult(text: string): GitBlobTextResult {
  return {
    ok: true,
    sha: shaFor(9_999),
    text,
    byteLength: new TextEncoder().encode(text).byteLength,
  };
}

function failResult(reason: GitBlobTextFailureReason): GitBlobTextResult {
  return { ok: false, reason, message: `failure:${reason}` };
}

type Handler = GitBlobTextResult | (() => Promise<GitBlobTextResult>);

interface FetchCall {
  sha: string;
  options: DependencyBlobFetchOptions;
}

function makeFetcher(handlers: Record<string, Handler>): {
  fetcher: DependencyBlobTextFetcher;
  calls: FetchCall[];
} {
  const calls: FetchCall[] = [];
  const fetcher: DependencyBlobTextFetcher = async (sha, options) => {
    calls.push({ sha, options });
    const handler = handlers[sha];
    if (handler === undefined) {
      throw new Error(`unexpected blob retrieval: ${sha}`);
    }
    return typeof handler === "function" ? await handler() : handler;
  };
  return { fetcher, calls };
}

async function runCollection(
  entries: FileTreeEntryDTO[],
  handlers: Record<string, Handler>,
  overrides: Partial<DependencyCollectionInput> = {},
): Promise<{ result: DependencyIntelligenceDTO; calls: FetchCall[] }> {
  const { fetcher, calls } = makeFetcher(handlers);
  const result = await collectDependencyManifests({
    entries,
    repository: REPOSITORY,
    fetchBlobText: fetcher,
    generatedAt: GENERATED_AT,
    ...overrides,
  });
  return { result, calls };
}

function handlersFor(
  entries: readonly FileTreeEntryDTO[],
  textByPath: Record<string, string>,
): Record<string, GitBlobTextResult> {
  const handlers: Record<string, GitBlobTextResult> = {};
  for (const item of entries) {
    const text = textByPath[item.path];
    if (text !== undefined) handlers[item.sha] = okResult(text);
  }
  return handlers;
}

function declarationTriples(
  result: DependencyIntelligenceDTO,
): Array<[string, string, string | null]> {
  return result.manifests.flatMap((manifest) =>
    manifest.declarations.map(
      (declaration): [string, string, string | null] => [
        declaration.name,
        declaration.group,
        declaration.constraint,
      ],
    ),
  );
}

const PACKAGE_JSON = JSON.stringify({
  name: "demo",
  dependencies: { react: "^18.2.0" },
  devDependencies: { typescript: "^5.9.0" },
  peerDependencies: { react: ">=18" },
  optionalDependencies: { fsevents: "^2.3.3" },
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

describe("dependency manifest discovery", () => {
  test("discovers all four supported types with paths, roots, formats, and sizes", () => {
    const entries = [
      entry("package.json", shaFor(1), { size: 10 }),
      entry("backend/composer.json", shaFor(2), { size: 20 }),
      entry("services/api/go.mod", shaFor(3), { size: 30 }),
      entry("services/api/requirements.txt", shaFor(4), { size: 40 }),
      entry("nested/app/package.json", shaFor(5), { size: 50 }),
      entry("README.md", shaFor(6)),
      entry("package-lock.json", shaFor(7)),
      entry("go.sum", shaFor(8)),
      entry("requirements-dev.txt", shaFor(9)),
      entry("docs/package.json.md", shaFor(10)),
      entry("notpackage.json", shaFor(11)),
    ];

    const result = discoverDependencyManifests(entries);

    expect(result.truncated).toBe(false);
    expect(result.diagnostics).toEqual([]);
    expect(result.manifests).toEqual([
      {
        path: "backend/composer.json",
        packageRoot: "backend",
        ecosystem: "php",
        format: "composer-json",
        blobSha: shaFor(2),
        sizeBytes: 20,
      },
      {
        path: "nested/app/package.json",
        packageRoot: "nested/app",
        ecosystem: "nodejs",
        format: "package-json",
        blobSha: shaFor(5),
        sizeBytes: 50,
      },
      {
        path: "package.json",
        packageRoot: "",
        ecosystem: "nodejs",
        format: "package-json",
        blobSha: shaFor(1),
        sizeBytes: 10,
      },
      {
        path: "services/api/go.mod",
        packageRoot: "services/api",
        ecosystem: "go",
        format: "go-mod",
        blobSha: shaFor(3),
        sizeBytes: 30,
      },
      {
        path: "services/api/requirements.txt",
        packageRoot: "services/api",
        ecosystem: "python",
        format: "requirements-txt",
        blobSha: shaFor(4),
        sizeBytes: 40,
      },
    ]);
  });

  test("ignores excluded dependency/build directories and unsupported files", () => {
    const entries = [
      entry("node_modules/x/package.json", shaFor(1)),
      entry("vendor/pkg/composer.json", shaFor(2)),
      entry("dist/package.json", shaFor(3)),
      entry("build/go.mod", shaFor(4)),
      entry("third_party/requirements.txt", shaFor(5)),
      entry(".git/package.json", shaFor(6)),
      entry("README.md", shaFor(7)),
    ];

    const result = discoverDependencyManifests(entries);
    expect(result.manifests).toEqual([]);
    expect(result.diagnostics).toEqual([]);
    expect(result.truncated).toBe(false);
  });

  test("reports unsupported entries and malformed SHAs", () => {
    const entries = [
      entry("pkg/package.json", shaFor(1), { type: "tree" }),
      entry("a/package.json", ""),
      entry("b/package.json", "A".repeat(40)),
      entry("c/package.json", "abc"),
    ];

    const result = discoverDependencyManifests(entries);
    expect(result.manifests).toEqual([]);

    const codes = result.diagnostics.map((diagnostic) => diagnostic.code);
    expect(codes).toContain("unsupported_tree_entry");
    expect(codes).toContain("invalid_blob_sha");
    expect(
      result.diagnostics.find(
        (diagnostic) => diagnostic.code === "unsupported_tree_entry",
      )?.manifestPath,
    ).toBe("pkg/package.json");
    expect(
      result.diagnostics
        .filter((diagnostic) => diagnostic.code === "invalid_blob_sha")
        .map((diagnostic) => diagnostic.manifestPath),
    ).toEqual(["a/package.json", "b/package.json", "c/package.json"]);
  });

  test("rejects unsafe manifest paths individually", () => {
    const unsafePaths = [
      "../package.json",
      "/abs/package.json",
      "a//package.json",
      "a/./package.json",
      "a/../package.json",
      "a\\b/package.json",
      "a/\u0000/package.json",
      "~user/package.json",
      `a/${"x".repeat(1_024)}/package.json`,
    ];

    for (const path of unsafePaths) {
      const result = discoverDependencyManifests([entry(path, shaFor(1))]);
      expect(result.manifests).toEqual([]);
      expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
        "invalid_manifest_path",
      ]);
      expect(result.diagnostics[0]?.manifestPath).toBeNull();
    }
  });

  test("deduplicates identical paths and reports duplicate or conflicting entries", () => {
    const duplicateSameSha = discoverDependencyManifests([
      entry("package.json", shaFor(1)),
      entry("package.json", shaFor(1)),
      entry("package.json", shaFor(2)),
    ]);

    expect(duplicateSameSha.manifests).toHaveLength(1);
    expect(duplicateSameSha.manifests[0]?.blobSha).toBe(shaFor(1));
    const codes = duplicateSameSha.diagnostics.map(
      (diagnostic) => diagnostic.code,
    );
    expect(codes).toContain("duplicate_manifest_path");
    expect(codes).toContain("conflicting_manifest_entry");
  });

  test("is deterministic independent of tree entry order", () => {
    const entries = [
      entry("package.json", shaFor(1)),
      entry("backend/composer.json", shaFor(2)),
      entry("services/go.mod", shaFor(3)),
      entry("services/requirements.txt", shaFor(4)),
    ];

    const forward = discoverDependencyManifests(entries);
    const reverse = discoverDependencyManifests([...entries].reverse());
    expect(forward).toEqual(reverse);
  });

  test("caps discovered manifest records at the shared DTO bound", () => {
    const entries = Array.from(
      { length: DEPENDENCY_COLLECTION_MAX_DISCOVERED_MANIFESTS + 1 },
      (_, index) =>
        entry(
          `pkg-${String(index).padStart(4, "0")}/package.json`,
          shaFor(index + 1),
        ),
    );

    const result = discoverDependencyManifests(entries);
    expect(result.manifests).toHaveLength(
      DEPENDENCY_COLLECTION_MAX_DISCOVERED_MANIFESTS,
    );
    expect(result.manifests[0]?.path).toBe("pkg-0000/package.json");
    expect(result.manifests.at(-1)?.path).toBe("pkg-0999/package.json");
    expect(result.truncated).toBe(true);
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toContain(
      "manifest_dto_limit_reached",
    );
  });
});

describe("bounded dependency collection", () => {
  test("collects all four manifest types with parser selection and deterministic aggregation", async () => {
    const entries = [
      entry("services/api/requirements.txt", shaFor(4), { size: 40 }),
      entry("package.json", shaFor(1), { size: 10 }),
      entry("services/api/go.mod", shaFor(3), { size: 30 }),
      entry("backend/composer.json", shaFor(2), { size: 20 }),
    ];
    const handlers = handlersFor(entries, {
      "package.json": PACKAGE_JSON,
      "backend/composer.json": COMPOSER_JSON,
      "services/api/go.mod": GO_MOD,
      "services/api/requirements.txt": REQUIREMENTS,
    });

    const { result, calls } = await runCollection(entries, handlers);

    expect(result.schemaVersion).toBe("1.0");
    expect(result.generatedAt).toBe(GENERATED_AT);
    expect(result.repository).toEqual(REPOSITORY);
    expect(result.inventory).toEqual({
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

    expect(result.manifests.map((manifest) => manifest.path)).toEqual([
      "backend/composer.json",
      "package.json",
      "services/api/go.mod",
      "services/api/requirements.txt",
    ]);
    expect(result.manifests.map((manifest) => manifest.format)).toEqual([
      "composer-json",
      "package-json",
      "go-mod",
      "requirements-txt",
    ]);
    expect(result.manifests.map((manifest) => manifest.ecosystem)).toEqual([
      "php",
      "nodejs",
      "go",
      "python",
    ]);
    expect(
      result.manifests.every(
        (manifest) => manifest.analysisStatus === "parsed",
      ),
    ).toBe(true);
    expect(result.manifests.every((manifest) => manifest.diagnostics.length === 0)).toBe(
      true,
    );

    expect(declarationTriples(result)).toEqual([
      ["monolog/monolog", "runtime", "^3.0"],
      ["php", "runtime", "^8.2"],
      ["phpunit/phpunit", "development", "^11.0"],
      ["react", "runtime", "^18.2.0"],
      ["typescript", "development", "^5.9.0"],
      ["react", "peer", ">=18"],
      ["fsevents", "optional", "^2.3.3"],
      ["example.com/direct", "runtime", "v1.2.3"],
      ["example.com/indirect", "indirect", "v1.0.0"],
      ["flask", "runtime", null],
      ["requests", "runtime", ">=2.31,<3"],
    ]);

    expect(result.summary).toEqual({
      parsedManifests: 4,
      partialManifests: 0,
      unsupportedManifests: 0,
      unavailableManifests: 0,
      tooLargeManifests: 0,
      invalidManifests: 0,
      notAnalyzedManifests: 0,
      observedDeclarations: 11,
    });
    expect(result.warnings).toEqual([]);
    expect(result.limitations).toEqual([...DEPENDENCY_INTELLIGENCE_LIMITATIONS]);

    expect(calls).toHaveLength(4);
    expect(calls.map((call) => call.sha)).toEqual([
      shaFor(2),
      shaFor(1),
      shaFor(3),
      shaFor(4),
    ]);
    expect(calls[0]?.options.maxBytes).toBe(
      DEPENDENCY_COLLECTION_MAX_MANIFEST_BYTES,
    );
    expect(calls[0]?.options.expectedSizeBytes).toBe(20);
  });

  test("returns missing inventory with zero counts when no supported manifests exist", async () => {
    const entries = [entry("README.md", shaFor(1))];
    const { result, calls } = await runCollection(entries, {});

    expect(result.inventory).toEqual({
      status: "missing",
      treeTruncated: false,
      treeTruncatedReason: null,
      packageRootCount: 0,
      manifestCount: 0,
      ecosystems: [],
      isLowerBound: false,
    });
    expect(result.manifests).toEqual([]);
    expect(result.summary).toEqual({
      parsedManifests: 0,
      partialManifests: 0,
      unsupportedManifests: 0,
      unavailableManifests: 0,
      tooLargeManifests: 0,
      invalidManifests: 0,
      notAnalyzedManifests: 0,
      observedDeclarations: 0,
    });
    expect(result.warnings.map((warning) => warning.code)).toContain(
      "no_supported_manifests",
    );
    expect(calls).toHaveLength(0);
  });

  test("returns unavailable inventory with null counts for an empty tree", async () => {
    const { result, calls } = await runCollection([], {});

    expect(result.inventory).toEqual({
      status: "unavailable",
      treeTruncated: false,
      treeTruncatedReason: null,
      packageRootCount: null,
      manifestCount: null,
      ecosystems: [],
      isLowerBound: false,
    });
    expect(result.manifests).toEqual([]);
    expect(result.summary).toEqual({
      parsedManifests: null,
      partialManifests: null,
      unsupportedManifests: null,
      unavailableManifests: null,
      tooLargeManifests: null,
      invalidManifests: null,
      notAnalyzedManifests: null,
      observedDeclarations: null,
    });
    expect(result.warnings.map((warning) => warning.code)).toContain(
      "tree_unavailable",
    );
    expect(result.limitations).toHaveLength(
      DEPENDENCY_INTELLIGENCE_LIMITATIONS.length + 1,
    );
    expect(calls).toHaveLength(0);
  });

  test("marks tree-reported oversized manifests too_large without retrieval", async () => {
    const entries = [
      entry("package.json", shaFor(1), {
        size: DEPENDENCY_COLLECTION_MAX_MANIFEST_BYTES + 1,
      }),
    ];
    const { result, calls } = await runCollection(entries, {});

    expect(calls).toHaveLength(0);
    expect(result.manifests).toHaveLength(1);
    expect(result.manifests[0]?.analysisStatus).toBe("too_large");
    expect(result.manifests[0]?.statusReason).toBe("manifest_too_large");
    expect(result.manifests[0]?.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      "manifest_too_large",
    ]);
    expect(result.summary.tooLargeManifests).toBe(1);
    expect(result.warnings.map((warning) => warning.code)).toContain(
      "manifest_too_large",
    );
  });

  test("maps blob failures to stable statuses and preserves successful manifests", async () => {
    const entries = [
      entry("a/package.json", shaFor(1)),
      entry("b/package.json", shaFor(2)),
      entry("c/package.json", shaFor(3)),
      entry("d/package.json", shaFor(4)),
      entry("e/package.json", shaFor(5)),
      entry("f/package.json", shaFor(6)),
      entry("g/package.json", shaFor(7)),
    ];
    const handlers: Record<string, Handler> = {
      [shaFor(1)]: okResult("{}"),
      [shaFor(2)]: failResult("invalid_content"),
      [shaFor(3)]: failResult("invalid_response"),
      [shaFor(4)]: failResult("too_large"),
      [shaFor(5)]: async () => {
        throw new Error("network failure");
      },
      [shaFor(6)]: failResult("invalid_base64"),
      [shaFor(7)]: {
        ok: true,
        sha: shaFor(7),
        text: "{}",
        byteLength: DEPENDENCY_COLLECTION_MAX_MANIFEST_BYTES + 1,
      },
    };

    const { result, calls } = await runCollection(entries, handlers);

    expect(calls).toHaveLength(7);
    const byPath = new Map(
      result.manifests.map((manifest) => [manifest.path, manifest]),
    );
    expect(byPath.get("a/package.json")?.analysisStatus).toBe("parsed");
    expect(byPath.get("b/package.json")?.analysisStatus).toBe("invalid");
    expect(byPath.get("b/package.json")?.statusReason).toBe(
      "invalid_blob_content",
    );
    expect(byPath.get("c/package.json")?.analysisStatus).toBe("unavailable");
    expect(byPath.get("c/package.json")?.statusReason).toBe(
      "invalid_blob_response",
    );
    expect(byPath.get("d/package.json")?.analysisStatus).toBe("too_large");
    expect(byPath.get("d/package.json")?.statusReason).toBe(
      "manifest_too_large",
    );
    expect(byPath.get("e/package.json")?.analysisStatus).toBe("unavailable");
    expect(byPath.get("e/package.json")?.statusReason).toBe("retrieval_failed");
    expect(byPath.get("f/package.json")?.analysisStatus).toBe("invalid");
    expect(byPath.get("g/package.json")?.analysisStatus).toBe("unavailable");
    expect(byPath.get("g/package.json")?.statusReason).toBe(
      "invalid_blob_response",
    );

    expect(result.summary).toEqual({
      parsedManifests: 1,
      partialManifests: 0,
      unsupportedManifests: 0,
      unavailableManifests: 3,
      tooLargeManifests: 1,
      invalidManifests: 2,
      notAnalyzedManifests: 0,
      observedDeclarations: 0,
    });
    const warningCodes = result.warnings.map((warning) => warning.code);
    expect(warningCodes).toContain("invalid_blob_content");
    expect(warningCodes).toContain("invalid_blob_response");
    expect(warningCodes).toContain("manifest_too_large");
    expect(warningCodes).toContain("blob_retrieval_failed");
  });

  test("stops retrieval on GitHub rate limit and marks remaining manifests not_analyzed", async () => {
    const entries = [
      entry("a/package.json", shaFor(1)),
      entry("b/package.json", shaFor(2)),
      entry("c/package.json", shaFor(3)),
    ];
    const handlers: Record<string, Handler> = {
      [shaFor(1)]: okResult("{}"),
      [shaFor(2)]: async () => {
        throw new GitHubRateLimitError({
          status: 403,
          retryAfterSeconds: null,
          resetAt: null,
        });
      },
      [shaFor(3)]: async () => {
        throw new Error("retrieval must stop after rate limit");
      },
    };

    const { result, calls } = await runCollection(entries, handlers);

    expect(calls).toHaveLength(2);
    const byPath = new Map(
      result.manifests.map((manifest) => [manifest.path, manifest]),
    );
    expect(byPath.get("a/package.json")?.analysisStatus).toBe("parsed");
    expect(byPath.get("b/package.json")?.analysisStatus).toBe("unavailable");
    expect(byPath.get("b/package.json")?.statusReason).toBe("rate_limited");
    expect(byPath.get("c/package.json")?.analysisStatus).toBe("not_analyzed");
    expect(byPath.get("c/package.json")?.statusReason).toBe("rate_limited");
    expect(result.summary).toEqual({
      parsedManifests: 1,
      partialManifests: 0,
      unsupportedManifests: 0,
      unavailableManifests: 1,
      tooLargeManifests: 0,
      invalidManifests: 0,
      notAnalyzedManifests: 1,
      observedDeclarations: 0,
    });
    expect(result.warnings.map((warning) => warning.code)).toContain(
      "rate_limited",
    );
    expect(
      result.limitations.some((limitation) =>
        limitation.includes("rate limiting"),
      ),
    ).toBe(true);
  });

  test("retrieves no more than the manifest selection limit", async () => {
    const entries = Array.from(
      { length: DEPENDENCY_COLLECTION_MAX_FETCHED_MANIFESTS + 1 },
      (_, index) =>
        entry(
          `pkg-${String(index).padStart(2, "0")}/package.json`,
          shaFor(index + 1),
        ),
    );
    const handlers: Record<string, Handler> = {};
    for (let index = 0; index < DEPENDENCY_COLLECTION_MAX_FETCHED_MANIFESTS; index += 1) {
      handlers[shaFor(index + 1)] = okResult("{}");
    }
    handlers[shaFor(DEPENDENCY_COLLECTION_MAX_FETCHED_MANIFESTS + 1)] = async () => {
      throw new Error("must not fetch beyond the selection limit");
    };

    const { result, calls } = await runCollection(entries, handlers);

    expect(calls).toHaveLength(DEPENDENCY_COLLECTION_MAX_FETCHED_MANIFESTS);
    expect(result.manifests).toHaveLength(
      DEPENDENCY_COLLECTION_MAX_FETCHED_MANIFESTS + 1,
    );
    expect(result.manifests[0]?.analysisStatus).toBe("parsed");
    expect(result.manifests.at(-1)?.analysisStatus).toBe("not_analyzed");
    expect(result.manifests.at(-1)?.statusReason).toBe("manifest_limit_reached");
    expect(result.summary.parsedManifests).toBe(
      DEPENDENCY_COLLECTION_MAX_FETCHED_MANIFESTS,
    );
    expect(result.summary.notAnalyzedManifests).toBe(1);
    expect(result.warnings.map((warning) => warning.code)).toContain(
      "manifest_limit_reached",
    );
  });

  test("enforces the combined decoded byte budget", async () => {
    const chunk = "x".repeat(DEPENDENCY_COLLECTION_MAX_MANIFEST_BYTES);
    const entries = Array.from(
      {
        length:
          Math.ceil(
            DEPENDENCY_COLLECTION_MAX_TOTAL_BYTES /
              DEPENDENCY_COLLECTION_MAX_MANIFEST_BYTES,
          ) + 1,
      },
      (_, index) =>
        entry(
          `pkg-${String(index).padStart(2, "0")}/package.json`,
          shaFor(index + 1),
        ),
    );
    const handlers: Record<string, Handler> = {};
    for (let index = 0; index < entries.length - 1; index += 1) {
      handlers[shaFor(index + 1)] = okResult(chunk);
    }
    handlers[shaFor(entries.length)] = async () => {
      throw new Error("must not fetch beyond the byte budget");
    };

    const { result, calls } = await runCollection(entries, handlers);

    expect(calls).toHaveLength(entries.length - 1);
    expect(result.manifests.at(-1)?.analysisStatus).toBe("not_analyzed");
    expect(result.manifests.at(-1)?.statusReason).toBe(
      "total_byte_budget_exhausted",
    );
    expect(result.summary.notAnalyzedManifests).toBe(1);
    expect(result.warnings.map((warning) => warning.code)).toContain(
      "total_byte_budget_exhausted",
    );
    expect(
      result.limitations.some((limitation) =>
        limitation.includes("byte budget"),
      ),
    ).toBe(true);
  });

  test("bounds total declarations across manifests", async () => {
    function packageWithDependencies(prefix: string): string {
      const dependencies = Object.fromEntries(
        Array.from({ length: 2_000 }, (_, index) => [
          `${prefix}-${String(index).padStart(4, "0")}`,
          "1.0.0",
        ]),
      );
      return JSON.stringify({ dependencies });
    }

    const entries = [
      entry("a/package.json", shaFor(1)),
      entry("b/package.json", shaFor(2)),
      entry("c/package.json", shaFor(3)),
    ];
    const handlers = handlersFor(entries, {
      "a/package.json": packageWithDependencies("a"),
      "b/package.json": packageWithDependencies("b"),
      "c/package.json": packageWithDependencies("c"),
    });

    const { result } = await runCollection(entries, handlers);

    const totalDeclarations = result.manifests.reduce(
      (sum, manifest) => sum + manifest.declarations.length,
      0,
    );
    expect(totalDeclarations).toBe(
      DEPENDENCY_COLLECTION_MAX_TOTAL_DECLARATIONS,
    );
    expect(result.manifests[0]?.analysisStatus).toBe("parsed");
    expect(result.manifests[1]?.analysisStatus).toBe("parsed");
    expect(result.manifests[2]?.analysisStatus).toBe("partial");
    expect(result.manifests[2]?.statusReason).toBe(
      "total_declaration_limit_reached",
    );
    expect(result.manifests[2]?.declarations).toHaveLength(
      DEPENDENCY_COLLECTION_MAX_TOTAL_DECLARATIONS - 4_000,
    );
    expect(
      result.manifests[2]?.diagnostics.map((diagnostic) => diagnostic.code),
    ).toContain("total_declaration_limit_reached");
    expect(result.summary).toEqual({
      parsedManifests: 2,
      partialManifests: 1,
      unsupportedManifests: 0,
      unavailableManifests: 0,
      tooLargeManifests: 0,
      invalidManifests: 0,
      notAnalyzedManifests: 0,
      observedDeclarations: DEPENDENCY_COLLECTION_MAX_TOTAL_DECLARATIONS,
    });
    expect(result.warnings.map((warning) => warning.code)).toContain(
      "total_declaration_limit_reached",
    );
  });

  test("retains parser diagnostics and partial results while other manifests succeed", async () => {
    const entries = [
      entry("package.json", shaFor(1)),
      entry("backend/composer.json", shaFor(2)),
      entry("service/go.mod", shaFor(3)),
      entry("service/requirements.txt", shaFor(4)),
    ];
    const handlers = handlersFor(entries, {
      "package.json": JSON.stringify({
        dependencies: { good: "^1.0.0", bad: 123 },
      }),
      "backend/composer.json": JSON.stringify({
        require: { "vendor/pkg": "^1.0" },
      }),
      "service/go.mod": [
        "require example.com/ok v1.0.0",
        "require example.com/missing",
        "unknown directive value",
      ].join("\n"),
      "service/requirements.txt": [
        "requests==2.31",
        "https://example.com/pkg.whl",
      ].join("\n"),
    });

    const { result } = await runCollection(entries, handlers);

    const byPath = new Map(
      result.manifests.map((manifest) => [manifest.path, manifest]),
    );
    expect(byPath.get("package.json")?.analysisStatus).toBe("partial");
    expect(
      byPath.get("package.json")?.diagnostics.map((diagnostic) => diagnostic.code),
    ).toContain("invalid_constraint_type");
    expect(byPath.get("backend/composer.json")?.analysisStatus).toBe("parsed");
    expect(byPath.get("service/go.mod")?.analysisStatus).toBe("partial");
    expect(
      byPath.get("service/go.mod")?.diagnostics.map((diagnostic) => diagnostic.code),
    ).toContain("missing_version");
    expect(byPath.get("service/requirements.txt")?.analysisStatus).toBe(
      "partial",
    );
    expect(
      byPath
        .get("service/requirements.txt")
        ?.diagnostics.map((diagnostic) => diagnostic.code),
    ).toContain("direct_url_unsupported");

    expect(byPath.get("service/go.mod")?.declarations).toEqual([
      {
        name: "example.com/ok",
        ecosystem: "go",
        manifestPath: "service/go.mod",
        packageRoot: "service",
        group: "runtime",
        constraint: "v1.0.0",
      },
    ]);
    expect(byPath.get("service/requirements.txt")?.declarations).toEqual([
      {
        name: "requests",
        ecosystem: "python",
        manifestPath: "service/requirements.txt",
        packageRoot: "service",
        group: "runtime",
        constraint: "==2.31",
      },
    ]);
    expect(result.summary.parsedManifests).toBe(1);
    expect(result.summary.partialManifests).toBe(3);
  });

  test("retrieves duplicate manifest paths only once", async () => {
    const entries = [
      entry("package.json", shaFor(1)),
      entry("package.json", shaFor(1)),
      entry("backend/composer.json", shaFor(2)),
    ];
    const handlers = handlersFor(entries, {
      "package.json": PACKAGE_JSON,
      "backend/composer.json": COMPOSER_JSON,
    });

    const { result, calls } = await runCollection(entries, handlers);

    expect(calls).toHaveLength(2);
    expect(result.inventory.manifestCount).toBe(2);
    expect(result.manifests.map((manifest) => manifest.path)).toEqual([
      "backend/composer.json",
      "package.json",
    ]);
    expect(result.warnings.map((warning) => warning.code)).toContain(
      "duplicate_manifest_path",
    );
  });

  test("is deterministic across repeated runs and input order", async () => {
    const entries = [
      entry("package.json", shaFor(1)),
      entry("backend/composer.json", shaFor(2)),
      entry("service/go.mod", shaFor(3)),
      entry("service/requirements.txt", shaFor(4)),
    ];
    const handlers = handlersFor(entries, {
      "package.json": PACKAGE_JSON,
      "backend/composer.json": COMPOSER_JSON,
      "service/go.mod": GO_MOD,
      "service/requirements.txt": REQUIREMENTS,
    });

    const first = await runCollection(entries, handlers);
    const second = await runCollection([...entries].reverse(), handlers);
    expect(first.result).toEqual(second.result);
    expect(first.calls.map((call) => call.sha)).toEqual(
      second.calls.map((call) => call.sha),
    );
  });

  test("propagates truncated tree evidence and marks inventory as a lower bound", async () => {
    const entries = [entry("package.json", shaFor(1))];
    const handlers = handlersFor(entries, { "package.json": PACKAGE_JSON });

    const { result } = await runCollection(entries, handlers, {
      treeTruncated: true,
      treeTruncatedReason: "github",
    });

    expect(result.inventory.treeTruncated).toBe(true);
    expect(result.inventory.treeTruncatedReason).toBe("github");
    expect(result.inventory.isLowerBound).toBe(true);
    expect(result.warnings.map((warning) => warning.code)).toContain(
      "tree_truncated",
    );
    expect(
      result.limitations.some((limitation) =>
        limitation.includes("truncated"),
      ),
    ).toBe(true);
  });

  test("bounds warnings for hostile discovery input", async () => {
    const entries = Array.from({ length: 120 }, (_, index) =>
      entry(`pkg-${String(index).padStart(3, "0")}/package.json`, shaFor(index + 1), {
        type: "tree",
      }),
    );

    const { result, calls } = await runCollection(entries, {});

    expect(calls).toHaveLength(0);
    expect(result.inventory.status).toBe("missing");
    expect(result.warnings).toHaveLength(100);
    expect(result.warnings.map((warning) => warning.code)).toContain(
      "warning_limit_reached",
    );
  });

  test("adapts the existing secure Git blob text API without new retrieval logic", async () => {
    const sha = shaFor(1);
    const text = "{}";
    const mock = createFetchMock(() =>
      jsonResponse({
        sha,
        size: text.length,
        encoding: "base64",
        content: Buffer.from(text).toString("base64"),
      }),
    );
    const client = new GitHubClient({
      fetch: mock.fetch,
      maxRetries: 0,
      retryBaseDelayMs: 0,
      sleep: async () => {},
    });
    const fetcher = createGitHubBlobTextFetcher(
      client,
      parseRepositoryInput("acme/demo"),
    );

    const result = await fetcher(sha, {
      maxBytes: 10,
      expectedSizeBytes: 2,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.text).toBe(text);
      expect(result.byteLength).toBe(2);
    }
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0]?.url.pathname).toBe(
      `/repos/acme/demo/git/blobs/${sha}`,
    );
  });
});
