import type {
  FileTreeEntryDTO,
  ProjectIndicatorsDTO,
} from "@repopulse/shared";

/**
 * Configuration files that are useful evidence about a repository's tooling.
 * This is a fixed, documented allow-list; it is not a quality judgment.
 */
export const CONFIG_FILE_NAMES: ReadonlySet<string> = new Set([
  ".editorconfig",
  ".eslintrc",
  ".eslintrc.js",
  ".eslintrc.cjs",
  ".eslintrc.json",
  ".eslintrc.yml",
  ".eslintrc.yaml",
  ".nvmrc",
  ".prettierrc",
  ".prettierrc.json",
  ".prettierrc.js",
  ".prettierrc.cjs",
  ".prettierrc.yml",
  ".prettierrc.yaml",
  ".tool-versions",
  "Cargo.toml",
  "Dockerfile",
  "Gemfile",
  "Makefile",
  "build.gradle",
  "bunfig.toml",
  "composer.json",
  "docker-compose.yml",
  "docker-compose.yaml",
  "eslint.config.cjs",
  "eslint.config.js",
  "eslint.config.mjs",
  "eslint.config.ts",
  "go.mod",
  "jest.config.cjs",
  "jest.config.js",
  "jest.config.mjs",
  "jest.config.ts",
  "package-lock.json",
  "pom.xml",
  "prettier.config.cjs",
  "prettier.config.js",
  "prettier.config.mjs",
  "prettier.config.ts",
  "pyproject.toml",
  "renovate.json",
  "requirements.txt",
  "tsconfig.json",
  "vite.config.js",
  "vite.config.ts",
  "vitest.config.js",
  "vitest.config.mjs",
  "vitest.config.ts",
  "yarn.lock",
]);

/** Files in `.github/` that are configuration indicators. */
const GITHUB_CONFIG_PATHS: ReadonlySet<string> = new Set([
  ".github/dependabot.yml",
  ".github/dependabot.yaml",
]);

const TEST_DIRECTORY_NAMES: ReadonlySet<string> = new Set([
  "__tests__",
  "spec",
  "test",
  "tests",
]);

const README_PATTERN = /^readme(?:\.[a-z0-9]+)?$/i;
const LICENSE_PATTERN = /^(?:license|licence|copying)(?:\.[a-z0-9]+)?$/i;
const TSCONFIG_PATTERN = /^tsconfig(?:\.[a-z0-9-]+)*\.json$/i;
const WORKFLOW_PATTERN = /^\.github\/workflows\/[^/]+\.ya?ml$/i;

function rootFiles(entries: readonly FileTreeEntryDTO[]): string[] {
  return entries
    .filter((entry) => entry.type === "blob" && !entry.path.includes("/"))
    .map((entry) => entry.path);
}

function uniqueSorted(values: Iterable<string>): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

/**
 * Derive evidence-based project indicators from tree paths.
 *
 * - README/LICENSE/package.json/tsconfig are detected at the repository root.
 * - Test directories are detected by common directory segment names.
 * - Workflows must live under `.github/workflows/`.
 * - Config files come from the documented allow-list.
 */
export function computeProjectIndicators(
  entries: readonly FileTreeEntryDTO[],
): ProjectIndicatorsDTO {
  const root = rootFiles(entries);
  const readmeFiles = uniqueSorted(
    root.filter((path) => README_PATTERN.test(path)),
  );
  const licenseFiles = uniqueSorted(
    root.filter((path) => LICENSE_PATTERN.test(path)),
  );

  const testDirectories = new Set<string>();
  for (const entry of entries) {
    if (entry.path.startsWith("node_modules/")) continue;
    const segments = entry.path.split("/");
    if (segments.includes("node_modules")) continue;

    for (let index = 0; index < segments.length; index += 1) {
      const segment = segments[index];
      if (segment === undefined) continue;
      if (TEST_DIRECTORY_NAMES.has(segment.toLowerCase())) {
        testDirectories.add(segments.slice(0, index + 1).join("/"));
        break;
      }
    }
  }

  const workflowFiles = uniqueSorted(
    entries
      .filter(
        (entry) =>
          entry.type === "blob" && WORKFLOW_PATTERN.test(entry.path),
      )
      .map((entry) => entry.path),
  );

  const configFiles = new Set<string>();
  for (const path of root) {
    if (CONFIG_FILE_NAMES.has(path)) configFiles.add(path);
  }
  for (const entry of entries) {
    if (entry.type !== "blob") continue;
    if (GITHUB_CONFIG_PATHS.has(entry.path)) configFiles.add(entry.path);
  }

  return {
    readme: {
      present: readmeFiles.length > 0,
      files: readmeFiles,
    },
    license: {
      present: licenseFiles.length > 0,
      files: licenseFiles,
    },
    packageJson: root.some(
      (path) => path.toLowerCase() === "package.json",
    ),
    tsconfig: root.some((path) => TSCONFIG_PATTERN.test(path)),
    testDirectories: uniqueSorted(testDirectories),
    githubActions: {
      present: workflowFiles.length > 0,
      files: workflowFiles,
      workflowFiles,
    },
    configFiles: uniqueSorted(configFiles),
  };
}
