import { describe, expect, test } from "bun:test";
import {
  detectDependencyManifests,
  extractCodeQualityObservations,
  extractRepositoryMetrics,
  type DependencyManifestEvidence,
} from "@repopulse/core";
import { scoreRepository } from "@repopulse/scoring";
import type { CodeQualityObservationsDTO } from "@repopulse/shared";
import { codeQualitySectionHtml } from "../apps/web/src/components/CodeQualitySection";
import { buildSnapshot } from "./helpers/github";
import { entries, entry, PERFECT_TREE } from "./helpers/scoring";

function snapshotWith(
  paths: readonly string[],
  fileTree: {
    truncated?: boolean;
    truncatedReason?: "github" | "entry_limit" | null;
  } = {},
) {
  return buildSnapshot({
    fileTree: {
      entries: entries(paths),
      count: paths.length,
      truncated: fileTree.truncated ?? false,
      truncatedReason: fileTree.truncatedReason ?? null,
    },
  });
}

function codeQualityFor(paths: readonly string[]): CodeQualityObservationsDTO {
  const snapshot = snapshotWith(paths);
  return extractCodeQualityObservations(
    snapshot,
    extractRepositoryMetrics(snapshot),
  );
}

function packageRootsObservation(paths: readonly string[]) {
  const observation = codeQualityFor(paths).structure.find(
    (item) => item.id === "structure.packageRoots",
  );
  if (observation === undefined) {
    throw new Error("structure.packageRoots observation is missing");
  }
  return observation;
}

function manifestEvidence(
  paths: readonly string[],
): DependencyManifestEvidence {
  return detectDependencyManifests(entries(paths));
}

describe("detectDependencyManifests", () => {
  test("detects a root manifest and represents the root as an empty string", () => {
    const evidence = manifestEvidence(["package.json", "src/index.ts"]);
    expect(evidence.packageRoots).toEqual([""]);
    expect(evidence.manifestPaths).toEqual(["package.json"]);
    expect(evidence.totalManifests).toBe(1);
    expect(evidence.ecosystems).toEqual([
      { id: "nodejs", packageRootCount: 1 },
    ]);
  });

  test("detects multiple nested package roots", () => {
    const evidence = manifestEvidence([
      "package.json",
      "apps/web/package.json",
      "packages/core/package.json",
      "src/index.ts",
    ]);
    expect(evidence.packageRoots).toEqual([
      "",
      "apps/web",
      "packages/core",
    ]);
    expect(evidence.totalManifests).toBe(3);
    expect(evidence.ecosystems).toEqual([
      { id: "nodejs", packageRootCount: 3 },
    ]);
  });

  test("detects multiple ecosystems in one repository in fixed order", () => {
    const evidence = manifestEvidence([
      "package.json",
      "ml/pyproject.toml",
      "services/api/go.mod",
      "native/Cargo.toml",
    ]);
    expect(evidence.ecosystems).toEqual([
      { id: "nodejs", packageRootCount: 1 },
      { id: "python", packageRootCount: 1 },
      { id: "go", packageRootCount: 1 },
      { id: "rust", packageRootCount: 1 },
    ]);
  });

  test("multiple manifests in one root count as one package root", () => {
    const evidence = manifestEvidence([
      "package.json",
      "requirements.txt",
      "pyproject.toml",
    ]);
    expect(evidence.packageRoots).toEqual([""]);
    expect(evidence.totalManifests).toBe(3);
    expect(evidence.ecosystems).toEqual([
      { id: "nodejs", packageRootCount: 1 },
      { id: "python", packageRootCount: 1 },
    ]);
  });

  test("per-ecosystem counts are distinct package roots, not manifest files", () => {
    const evidence = manifestEvidence([
      "package.json",
      "a/package.json",
      "b/package.json",
      "a/requirements.txt",
      "b/setup.py",
    ]);
    expect(evidence.totalManifests).toBe(5);
    expect(evidence.ecosystems).toEqual([
      { id: "nodejs", packageRootCount: 3 },
      { id: "python", packageRootCount: 2 },
    ]);
  });

  test("matches manifest basenames case-insensitively", () => {
    const evidence = manifestEvidence([
      "PACKAGE.JSON",
      "deep/CARGO.TOML",
      "deep/CMakeLists.TXT",
      "pkg/Foo.CSPROJ",
      "pkg/Bar.GEMSPEC",
    ]);
    expect(evidence.packageRoots).toEqual(["", "deep", "pkg"]);
    expect(evidence.totalManifests).toBe(5);
    expect(evidence.ecosystems).toEqual([
      { id: "nodejs", packageRootCount: 1 },
      { id: "rust", packageRootCount: 1 },
      { id: "dotnet", packageRootCount: 1 },
      { id: "ruby", packageRootCount: 1 },
      { id: "cpp", packageRootCount: 1 },
    ]);
  });

  test("handles deeply nested paths and spaces", () => {
    const evidence = manifestEvidence([
      "packages/my app/src/requirements.txt",
    ]);
    expect(evidence.packageRoots).toEqual(["packages/my app/src"]);
    expect(evidence.totalManifests).toBe(1);
  });

  test("excludes lockfiles and ambiguous solution files", () => {
    const evidence = manifestEvidence([
      "package.json",
      "package-lock.json",
      "yarn.lock",
      "pnpm-lock.yaml",
      "Cargo.lock",
      "composer.lock",
      "Gemfile.lock",
      "App.sln",
      "Legacy.sln",
    ]);
    expect(evidence.packageRoots).toEqual([""]);
    expect(evidence.manifestPaths).toEqual(["package.json"]);
    expect(evidence.totalManifests).toBe(1);
  });

  test("excludes exact directory segments without substring matching", () => {
    const evidence = manifestEvidence([
      "package.json",
      "apps/web/package.json",
      "apps/web/node_modules/package.json",
      "vendor/Cargo.toml",
      "dist/package.json",
      "src/build/package.json",
      "target/package.json",
      ".venv/pyproject.toml",
      "__pycache__/setup.py",
      ".cache/package.json",
      "build-tools/package.json",
      "targeting/package.json",
    ]);
    expect(evidence.packageRoots).toEqual([
      "",
      "apps/web",
      "build-tools",
      "targeting",
    ]);
    expect(evidence.totalManifests).toBe(4);
  });

  test("output is independent of input order", () => {
    const paths = [
      "package.json",
      "apps/web/package.json",
      "services/api/go.mod",
      "ml/pyproject.toml",
      "native/Cargo.toml",
      "packages/core/setup.py",
    ];
    const forward = manifestEvidence(paths);
    const reversed = manifestEvidence([...paths].reverse());
    const rotated = manifestEvidence([...paths.slice(3), ...paths.slice(0, 3)]);
    expect(reversed).toEqual(forward);
    expect(rotated).toEqual(forward);
  });

  test("scales to a synthetic tree at the configured maximum entry count", () => {
    const paths: string[] = [];
    for (let index = 0; index < 19_999; index += 1) {
      paths.push(`src/generated/file-${index}.ts`);
    }
    paths.push("package.json");

    const evidence = manifestEvidence(paths);
    expect(paths).toHaveLength(20_000);
    expect(evidence.totalManifests).toBe(1);
    expect(evidence.packageRoots).toEqual([""]);
  });
});

describe("structure.packageRoots observation", () => {
  test("reports present with root, ecosystem counts, and displayed path", () => {
    const observation = packageRootsObservation([
      "package.json",
      "apps/web/package.json",
      "services/api/go.mod",
    ]);
    expect(observation.status).toBe("present");
    expect(observation.value).toBe(3);
    expect(observation.label).toBe("Project manifest and package roots");
    expect(observation.explanation).toContain("3 distinct package roots");
    expect(observation.explanation).toContain("Node.js: 2");
    expect(observation.explanation).toContain("Go: 1");
    expect(observation.explanation).toContain("Roots: ., apps/web, services/api");
    expect(observation.explanation).toContain(
      "structural inventory evidence only",
    );
  });

  test("reports missing when a reliable tree has no manifests", () => {
    const observation = packageRootsObservation(["README.md", "src/index.ts"]);
    expect(observation.status).toBe("missing");
    expect(observation.value).toBe(0);
    expect(observation.explanation).toContain(
      "No supported project or package manifest",
    );
    expect(observation.explanation).toContain(
      "not proof that the repository has no dependencies",
    );
  });

  test("reports unavailable for an empty tree under existing semantics", () => {
    const snapshot = buildSnapshot({
      fileTree: { entries: [], count: 0, truncated: false },
    });
    const cq = extractCodeQualityObservations(
      snapshot,
      extractRepositoryMetrics(snapshot),
    );
    const observation = cq.structure.find(
      (item) => item.id === "structure.packageRoots",
    );
    expect(observation?.status).toBe("unavailable");
    expect(observation?.value).toBeNull();
    expect(observation?.explanation).toContain("unavailable or empty");
    expect(observation?.explanation).toContain(
      "not treated as proof that the repository has no manifests",
    );
  });

  test("reports unavailable when tree collection failed", () => {
    const snapshot = buildSnapshot({
      fileTree: { entries: [], count: 0, truncated: false },
      collectionWarnings: [
        { code: "tree_unavailable", message: "Tree unavailable" },
      ],
    });
    const cq = extractCodeQualityObservations(
      snapshot,
      extractRepositoryMetrics(snapshot),
    );
    expect(
      cq.structure.find((item) => item.id === "structure.packageRoots")
        ?.status,
    ).toBe("unavailable");
  });

  test("reports an observed lower bound for both truncation reasons", () => {
    for (const reason of ["github", "entry_limit"] as const) {
      const snapshot = snapshotWith(["package.json", "apps/web/go.mod"], {
        truncated: true,
        truncatedReason: reason,
      });
      const cq = extractCodeQualityObservations(
        snapshot,
        extractRepositoryMetrics(snapshot),
      );
      const observation = cq.structure.find(
        (item) => item.id === "structure.packageRoots",
      );
      expect(observation?.status).toBe("present");
      expect(observation?.explanation).toContain("observed lower bound");
      // Truncation must not create a second package-root observation.
      expect(
        cq.structure.filter((item) => item.id === "structure.packageRoots"),
      ).toHaveLength(1);
    }
  });

  test("caps displayed roots at ten and reports the remainder", () => {
    const paths = Array.from(
      { length: 12 },
      (_, index) => `pkg${String(index + 1).padStart(2, "0")}/package.json`,
    );
    const observation = packageRootsObservation(paths);
    expect(observation.value).toBe(12);
    expect(observation.explanation).toContain("pkg10");
    expect(observation.explanation).not.toContain("pkg11");
    expect(observation.explanation).toContain("(+2 more)");
  });

  test("contains no dependency, vulnerability, build, or security claims", () => {
    const present = packageRootsObservation(["package.json"]);
    expect(present.explanation).toContain("dependency health");
    expect(present.explanation).toContain("vulnerability status");
    expect(present.explanation).toContain("dependency freshness");
    expect(present.explanation).toContain("build success");
    expect(present.explanation).toContain("not evaluated");

    const missing = packageRootsObservation(PERFECT_TREE);
    expect(missing.explanation).toContain("not proof");
    expect(missing.explanation).toContain("not evaluated");
  });

  test("keeps existing observation IDs and order stable", () => {
    const cq = codeQualityFor(["README.md", "src/index.ts"]);
    expect(cq.structure.map((item) => item.id)).toEqual([
      "structure.tree",
      "structure.tree.truncated",
      "structure.packageRoots",
      "structure.src",
      "structure.testsDir",
      "structure.docsDir",
    ]);
  });
});

describe("scoring invariance", () => {
  test("adding package manifests does not change scoring, risks, or recommendations", () => {
    const base = buildSnapshot();
    const enriched = buildSnapshot({
      fileTree: {
        entries: [
          ...base.fileTree.entries,
          entry("packages/core/Cargo.toml"),
          entry("services/api/go.mod"),
        ],
        count: base.fileTree.count + 2,
      },
    });

    const before = scoreRepository(base);
    const after = scoreRepository(enriched);

    expect(after.overallScore).toBe(before.overallScore);
    expect(after.scoreLabel).toBe(before.scoreLabel);
    expect(after.coverage).toBe(before.coverage);
    expect(after.confidence).toBe(before.confidence);
    expect(after.scoringModelVersion).toBe(before.scoringModelVersion);
    expect(after.factors).toEqual(before.factors);
    expect(after.risks).toEqual(before.risks);
    expect(after.recommendations).toEqual(before.recommendations);

    // The enrichment itself is present and additive.
    expect(
      after.codeQuality?.structure.find(
        (item) => item.id === "structure.packageRoots",
      )?.status,
    ).toBe("present");
  });
});

describe("rendering safety", () => {
  test("hostile paths remain inert when rendered", async () => {
    const hostileRoot = `<img src=x onerror="window.__xss=1">`;
    const snapshot = snapshotWith([`${hostileRoot}/package.json`]);
    const cq = extractCodeQualityObservations(
      snapshot,
      extractRepositoryMetrics(snapshot),
    );
    const html = codeQualitySectionHtml(cq, "en");

    expect(html).toContain("&lt;img");
    expect(html).not.toContain('onerror="');

    const tags: string[] = [];
    const handlers: string[] = [];
    const dangerous: string[] = [];
    const rewriter = new HTMLRewriter().on("*", {
      element(element) {
        tags.push(element.tagName.toLowerCase());
        for (const [name, value] of element.attributes) {
          if (name.toLowerCase().startsWith("on")) {
            handlers.push(`${element.tagName}[${name}]`);
          }
          if (/^\s*(javascript|vbscript|data):/i.test(value)) {
            dangerous.push(`${element.tagName}[${name}=${value}]`);
          }
        }
      },
    });
    await rewriter.transform(new Response(html)).text();

    expect(tags).not.toContain("img");
    expect(handlers).toEqual([]);
    expect(dangerous).toEqual([]);
  });
});
