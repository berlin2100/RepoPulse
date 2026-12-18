import type { FileTreeEntryDTO } from "@repopulse/shared";

/**
 * Evidence detectors for documentation, testing, CI, lint, and type-check
 * signals. Detectors only inspect collected tree paths. They never read file
 * contents and never claim that a tool passed.
 */

function basename(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? path : path.slice(index + 1);
}

function uniqueSorted(values: Iterable<string>): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

function blobs(entries: readonly FileTreeEntryDTO[]): FileTreeEntryDTO[] {
  return entries.filter((entry) => entry.type === "blob");
}

function matchesBasename(
  entry: FileTreeEntryDTO,
  predicate: (lowerBasename: string) => boolean,
): boolean {
  return predicate(basename(entry.path).toLowerCase());
}

function matchesAnyPrefix(
  lowerBasename: string,
  prefixes: readonly string[],
): boolean {
  return prefixes.some((prefix) => lowerBasename.startsWith(prefix));
}

const CONTRIBUTING_BASENAMES = new Set([
  "contributing",
  "contributing.md",
  "contributing.rst",
  "contributing.txt",
]);

const CHANGELOG_BASENAMES = new Set([
  "changelog",
  "changelog.md",
  "changelog.rst",
  "changelog.txt",
  "changes.md",
  "history",
  "history.md",
  "news.md",
  "releases.md",
]);

const SECURITY_BASENAMES = new Set([
  "security",
  "security.md",
  "security.rst",
  "security.txt",
]);

const CONDUCT_BASENAMES = new Set([
  "code_of_conduct",
  "code_of_conduct.md",
  "code_of_conduct.rst",
  "code-of-conduct.md",
  "codeofconduct.md",
  "conduct.md",
]);

const TEST_CONFIG_EXACT = new Set([
  "mocha.opts",
  "noxfile.py",
  "phpunit.xml",
  "phpunit.xml.dist",
  "pytest.ini",
  "tox.ini",
]);

const TEST_CONFIG_PREFIXES = [
  ".mocharc",
  "cypress.config.",
  "jest.config.",
  "karma.conf.",
  "playwright.config.",
  "vitest.config.",
];

const COVERAGE_EXACT = new Set([
  ".coveragerc",
  ".coveralls.yml",
  ".codecov.yml",
  ".nycrc",
  ".nycrc.json",
  ".nycrc.yaml",
  ".nycrc.yml",
  "codecov.yml",
  "coveralls.yml",
  "nyc.config.cjs",
  "nyc.config.js",
  "nyc.config.mjs",
  "tarpaulin.toml",
]);

const LINT_EXACT = new Set([
  ".flake8",
  ".golangci.yaml",
  ".golangci.yml",
  ".pylintrc",
  ".rubocop.yml",
  ".rubocop.yaml",
  "biome.json",
  "biome.jsonc",
  "pylintrc",
  "ruff.toml",
]);

const LINT_PREFIXES = [
  ".eslintrc",
  ".stylelintrc",
  "eslint.config.",
  "stylelint.config.",
];

const TYPECHECK_EXACT = new Set([
  ".flowconfig",
  ".mypy.ini",
  "jsconfig.json",
  "mypy.ini",
  "pyrightconfig.json",
]);

const OTHER_CI_PATHS = new Set([
  ".appveyor.yml",
  ".buildkite/pipeline.yml",
  ".circleci/config.yml",
  ".drone.yml",
  ".gitlab-ci.yml",
  ".travis.yml",
  "appveyor.yml",
  "azure-pipelines.yml",
  "bitbucket-pipelines.yml",
  "circle.yml",
  "jenkinsfile",
]);

const GITHUB_WORKFLOW_PATTERN = /^\.github\/workflows\/[^/]+\.ya?ml$/i;

const JS_TEST_PATTERN = /(?:\.test|\.spec)\.(?:[cm]?[jt]sx?)$/i;
const GO_TEST_PATTERN = /_test\.go$/i;
const PYTHON_TEST_PATTERN = /^(?:test_.*|.*_test)\.py$/i;
const RUBY_TEST_PATTERN = /_spec\.rb$/i;
const JVM_TEST_PATTERN = /(?:test|tests)\.(?:java|kt|kts|scala)$/i;
const DOTNET_TEST_PATTERN = /tests?\.cs$/i;
const PHP_TEST_PATTERN = /test\.php$/i;

/** Documentation files and directories found in the collected tree. */
export interface DocumentationTreeEvidence {
  contributionGuides: string[];
  changelogs: string[];
  securityPolicies: string[];
  codeOfConducts: string[];
  documentationDirectories: string[];
}

export function detectDocumentationEvidence(
  entries: readonly FileTreeEntryDTO[],
): DocumentationTreeEvidence {
  const contributionGuides: string[] = [];
  const changelogs: string[] = [];
  const securityPolicies: string[] = [];
  const codeOfConducts: string[] = [];
  const documentationDirectories = new Set<string>();

  for (const entry of blobs(entries)) {
    const lowerBase = basename(entry.path).toLowerCase();
    if (CONTRIBUTING_BASENAMES.has(lowerBase)) {
      contributionGuides.push(entry.path);
    }
    if (CHANGELOG_BASENAMES.has(lowerBase)) {
      changelogs.push(entry.path);
    }
    if (SECURITY_BASENAMES.has(lowerBase)) {
      securityPolicies.push(entry.path);
    }
    if (CONDUCT_BASENAMES.has(lowerBase)) {
      codeOfConducts.push(entry.path);
    }
  }

  for (const entry of entries) {
    const first = entry.path.split("/")[0];
    if (first === undefined) continue;
    const lower = first.toLowerCase();
    if (lower === "docs" || lower === "doc" || lower === "documentation") {
      documentationDirectories.add(first);
    }
  }

  return {
    contributionGuides: uniqueSorted(contributionGuides),
    changelogs: uniqueSorted(changelogs),
    securityPolicies: uniqueSorted(securityPolicies),
    codeOfConducts: uniqueSorted(codeOfConducts),
    documentationDirectories: uniqueSorted(documentationDirectories),
  };
}

/** Test file paths detected with common, language-aware naming patterns. */
export function detectTestFiles(
  entries: readonly FileTreeEntryDTO[],
): string[] {
  const files: string[] = [];

  for (const entry of blobs(entries)) {
    const lowerBase = basename(entry.path).toLowerCase();
    if (
      JS_TEST_PATTERN.test(lowerBase) ||
      GO_TEST_PATTERN.test(lowerBase) ||
      PYTHON_TEST_PATTERN.test(lowerBase) ||
      RUBY_TEST_PATTERN.test(lowerBase) ||
      JVM_TEST_PATTERN.test(lowerBase) ||
      DOTNET_TEST_PATTERN.test(lowerBase) ||
      PHP_TEST_PATTERN.test(lowerBase)
    ) {
      files.push(entry.path);
    }
  }

  return uniqueSorted(files);
}

export function detectTestConfigFiles(
  entries: readonly FileTreeEntryDTO[],
): string[] {
  const files = blobs(entries)
    .filter((entry) => {
      const lowerBase = basename(entry.path).toLowerCase();
      return (
        TEST_CONFIG_EXACT.has(lowerBase) ||
        matchesAnyPrefix(lowerBase, TEST_CONFIG_PREFIXES)
      );
    })
    .map((entry) => entry.path);
  return uniqueSorted(files);
}

export function detectCoverageConfigFiles(
  entries: readonly FileTreeEntryDTO[],
): string[] {
  const files = blobs(entries)
    .filter((entry) => COVERAGE_EXACT.has(basename(entry.path).toLowerCase()))
    .map((entry) => entry.path);
  return uniqueSorted(files);
}

export function detectLintConfigFiles(
  entries: readonly FileTreeEntryDTO[],
): string[] {
  const files = blobs(entries)
    .filter((entry) => {
      const lowerBase = basename(entry.path).toLowerCase();
      return (
        LINT_EXACT.has(lowerBase) ||
        matchesAnyPrefix(lowerBase, LINT_PREFIXES)
      );
    })
    .map((entry) => entry.path);
  return uniqueSorted(files);
}

export function detectTypecheckConfigFiles(
  entries: readonly FileTreeEntryDTO[],
): string[] {
  const files = blobs(entries)
    .filter((entry) => {
      const lowerBase = basename(entry.path).toLowerCase();
      return (
        TYPECHECK_EXACT.has(lowerBase) ||
        /^tsconfig(?:\.[a-z0-9-]+)*\.json$/i.test(lowerBase)
      );
    })
    .map((entry) => entry.path);
  return uniqueSorted(files);
}

export function detectOtherCiFiles(
  entries: readonly FileTreeEntryDTO[],
): string[] {
  const files = blobs(entries)
    .filter((entry) =>
      OTHER_CI_PATHS.has(entry.path.toLowerCase()),
    )
    .map((entry) => entry.path);
  return uniqueSorted(files);
}

export function detectGithubWorkflows(
  entries: readonly FileTreeEntryDTO[],
): string[] {
  const files = blobs(entries)
    .filter((entry) => GITHUB_WORKFLOW_PATTERN.test(entry.path))
    .map((entry) => entry.path);
  return uniqueSorted(files);
}

/* -------------------------------------------------------------------------- */
/* Project manifest / package-root inventory (Phase 5.4.1)                     */
/* -------------------------------------------------------------------------- */

/**
 * Structural inventory of project and package manifests found in the collected
 * file tree.
 *
 * IMPORTANT: a manifest's presence is structural evidence only. It does not
 * prove that dependencies are valid, current, or secure, and it does not prove
 * that a build succeeds. Some recognized files are package metadata or build
 * configuration rather than strict dependency declarations.
 *
 * The detector reads only path names. It never reads file contents.
 */

export type PackageEcosystemId =
  | "nodejs"
  | "python"
  | "go"
  | "rust"
  | "jvm"
  | "dotnet"
  | "ruby"
  | "php"
  | "swift"
  | "dart"
  | "elixir"
  | "cpp"
  | "scala"
  | "clojure"
  | "r"
  | "julia"
  | "haskell";

/** Fixed output order for ecosystem counts. */
export const PACKAGE_ECOSYSTEM_ORDER: readonly PackageEcosystemId[] = [
  "nodejs",
  "python",
  "go",
  "rust",
  "jvm",
  "dotnet",
  "ruby",
  "php",
  "swift",
  "dart",
  "elixir",
  "cpp",
  "scala",
  "clojure",
  "r",
  "julia",
  "haskell",
];

export const PACKAGE_ECOSYSTEM_LABELS: Readonly<
  Record<PackageEcosystemId, string>
> = {
  nodejs: "Node.js",
  python: "Python",
  go: "Go",
  rust: "Rust",
  jvm: "JVM",
  dotnet: ".NET",
  ruby: "Ruby",
  php: "PHP",
  swift: "Swift",
  dart: "Dart",
  elixir: "Elixir",
  cpp: "C/C++",
  scala: "Scala",
  clojure: "Clojure",
  r: "R",
  julia: "Julia",
  haskell: "Haskell",
};

export interface DependencyManifestEvidence {
  /** Recognized manifest paths, sorted by codepoint. */
  manifestPaths: string[];
  /** Directories containing manifests; `""` denotes the repository root. */
  packageRoots: string[];
  /** Distinct package-root counts per ecosystem, in fixed documented order. */
  ecosystems: Array<{ id: PackageEcosystemId; packageRootCount: number }>;
  /** Total recognized manifest files (not package roots). */
  totalManifests: number;
}

/**
 * Lockfiles, solution files, and similarly ambiguous files are deliberately
 * absent: they are resolution or aggregation artifacts, not package manifests.
 */
const PACKAGE_MANIFEST_FILES: ReadonlyMap<string, PackageEcosystemId> = new Map([
  ["package.json", "nodejs"],
  ["pyproject.toml", "python"],
  ["setup.py", "python"],
  ["setup.cfg", "python"],
  ["pipfile", "python"],
  ["requirements.txt", "python"],
  ["go.mod", "go"],
  ["cargo.toml", "rust"],
  ["pom.xml", "jvm"],
  ["build.gradle", "jvm"],
  ["build.gradle.kts", "jvm"],
  ["settings.gradle", "jvm"],
  ["settings.gradle.kts", "jvm"],
  ["gemfile", "ruby"],
  ["composer.json", "php"],
  ["package.swift", "swift"],
  ["pubspec.yaml", "dart"],
  ["mix.exs", "elixir"],
  ["cmakelists.txt", "cpp"],
  ["conanfile.txt", "cpp"],
  ["conanfile.py", "cpp"],
  ["vcpkg.json", "cpp"],
  ["build.sbt", "scala"],
  ["deps.edn", "clojure"],
  ["project.clj", "clojure"],
  ["description", "r"],
  ["project.toml", "julia"],
  ["stack.yaml", "haskell"],
]);

const PACKAGE_MANIFEST_EXTENSIONS: ReadonlyMap<string, PackageEcosystemId> =
  new Map([
    [".csproj", "dotnet"],
    [".fsproj", "dotnet"],
    [".vbproj", "dotnet"],
    [".gemspec", "ruby"],
    [".cabal", "haskell"],
  ]);

/**
 * Complete directory segments that are excluded from first-party inventory.
 * Matching is case-insensitive but never a substring match: `build-tools/`
 * and `targeting/` are not excluded.
 */
const EXCLUDED_PACKAGE_ROOT_SEGMENTS: ReadonlySet<string> = new Set([
  "node_modules",
  ".git",
  "vendor",
  "third_party",
  "bower_components",
  ".venv",
  "venv",
  "__pycache__",
  ".tox",
  "dist",
  "build",
  "out",
  "target",
  ".next",
  ".nuxt",
  ".cache",
]);

function compareCodepoints(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function hasExcludedSegment(path: string): boolean {
  for (const segment of path.split("/")) {
    if (EXCLUDED_PACKAGE_ROOT_SEGMENTS.has(segment.toLowerCase())) {
      return true;
    }
  }
  return false;
}

function packageRootOf(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? "" : path.slice(0, index);
}

function manifestEcosystem(lowerBasename: string): PackageEcosystemId | null {
  const exact = PACKAGE_MANIFEST_FILES.get(lowerBasename);
  if (exact !== undefined) return exact;

  const dot = lowerBasename.lastIndexOf(".");
  if (dot === -1) return null;
  return PACKAGE_MANIFEST_EXTENSIONS.get(lowerBasename.slice(dot)) ?? null;
}

/**
 * Detect project/package manifests at any depth and group them by package root.
 *
 * Determinism: paths are sorted with codepoint comparison, ecosystem output
 * uses `PACKAGE_ECOSYSTEM_ORDER`, and the result is independent of input order.
 */
export function detectDependencyManifests(
  entries: readonly FileTreeEntryDTO[],
): DependencyManifestEvidence {
  const manifestPaths = new Set<string>();
  const ecosystemsByRoot = new Map<string, Set<PackageEcosystemId>>();

  for (const entry of blobs(entries)) {
    const path = entry.path;
    if (path.length === 0) continue;
    if (hasExcludedSegment(path)) continue;

    const ecosystem = manifestEcosystem(basename(path).toLowerCase());
    if (ecosystem === null) continue;

    manifestPaths.add(path);
    const root = packageRootOf(path);
    let rootEcosystems = ecosystemsByRoot.get(root);
    if (rootEcosystems === undefined) {
      rootEcosystems = new Set<PackageEcosystemId>();
      ecosystemsByRoot.set(root, rootEcosystems);
    }
    rootEcosystems.add(ecosystem);
  }

  const packageRoots = [...ecosystemsByRoot.keys()].sort(compareCodepoints);

  const counts = new Map<PackageEcosystemId, number>();
  for (const root of packageRoots) {
    const rootEcosystems = ecosystemsByRoot.get(root);
    if (rootEcosystems === undefined) continue;
    for (const id of rootEcosystems) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }

  const ecosystems = PACKAGE_ECOSYSTEM_ORDER.filter((id) => counts.has(id)).map(
    (id) => ({ id, packageRootCount: counts.get(id) ?? 0 }),
  );

  return {
    manifestPaths: [...manifestPaths].sort(compareCodepoints),
    packageRoots,
    ecosystems,
    totalManifests: manifestPaths.size,
  };
}

/** Convenience re-export for callers that only need evidence from a tree. */
export function matchesRootFile(
  entry: FileTreeEntryDTO,
  predicate: (lowerBasename: string) => boolean,
): boolean {
  if (entry.type !== "blob" || entry.path.includes("/")) return false;
  return matchesBasename(entry, predicate);
}
