import { writeFile as fsWriteFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  DEPENDENCY_ECOSYSTEM_ORDER,
  DEPENDENCY_GROUP_ORDER,
  DEPENDENCY_INTELLIGENCE_SCHEMA_VERSION,
  DEPENDENCY_INVENTORY_STATUSES,
  DEPENDENCY_MANIFEST_ANALYSIS_STATUSES,
  DEPENDENCY_MAX_BLOB_SHA_LENGTH,
  DEPENDENCY_MAX_CONSTRAINT_LENGTH,
  DEPENDENCY_MAX_DECLARATIONS_PER_MANIFEST,
  DEPENDENCY_MAX_DIAGNOSTIC_CODE_LENGTH,
  DEPENDENCY_MAX_DIAGNOSTIC_MESSAGE_LENGTH,
  DEPENDENCY_MAX_DIAGNOSTICS_PER_MANIFEST,
  DEPENDENCY_MAX_ECOSYSTEMS,
  DEPENDENCY_MAX_FORMAT_LENGTH,
  DEPENDENCY_MAX_LIMITATION_LENGTH,
  DEPENDENCY_MAX_LIMITATIONS,
  DEPENDENCY_MAX_MANIFESTS,
  DEPENDENCY_MAX_NAME_LENGTH,
  DEPENDENCY_MAX_PACKAGE_ROOT_LENGTH,
  DEPENDENCY_MAX_PATH_LENGTH,
  DEPENDENCY_MAX_REASON_LENGTH,
  DEPENDENCY_MAX_TOTAL_DECLARATIONS,
  DEPENDENCY_MAX_WARNINGS,
  HISTORY_MAX_LIMIT,
  PROJECT_NAME,
  PROJECT_VERSION,
  parseBoundedInt,
  redactSecrets,
  type DependencyDeclarationDTO,
  type DependencyDiagnosticDTO,
  type DependencyEcosystemSummaryDTO,
  type DependencyIntelligenceDTO,
  type DependencyManifestDTO,
  type RepositoryComparisonDTO,
  type RepositoryHistoryQueryDTO,
  type RepositoryHistoryResponseDTO,
  type RepositoryIntelligenceReportDTO,
  type RepositorySnapshotDTO,
  type ScoreRecommendationDTO,
} from "@repopulse/shared";
import {
  createGitHubIngestionFromEnv,
  parseRepositoryInput,
  RepositoryInputError,
  type RepositoryRef,
} from "@repopulse/github";
import {
  scoreRepository,
  scoringOptionsFromEnv,
} from "@repopulse/scoring";
import {
  compareRepositories,
  validateComparisonRepositories,
} from "@repopulse/comparison";
import { computeRepositoryTrends, createHistoryStore, defaultHistoryDirectory } from "@repopulse/history";

export type CliIO = {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
};

export type WriteFlag = "wx" | "w";

export type CliFetch = (
  input: string,
  init: RequestInit,
) => Promise<Response>;

export interface CliDependencies {
  analyze?: (ref: RepositoryRef) => Promise<RepositorySnapshotDTO>;
  score?: (ref: RepositoryRef) => Promise<RepositoryIntelligenceReportDTO>;
  compare?: (repositories: readonly string[]) => Promise<RepositoryComparisonDTO>;
  history?: (
    fullName: string,
    query: RepositoryHistoryQueryDTO,
  ) => Promise<RepositoryHistoryResponseDTO>;
  dependencies?: (ref: RepositoryRef) => Promise<DependencyIntelligenceDTO>;
  fetch?: CliFetch;
  writeFile?: (path: string, content: string, flag: WriteFlag) => Promise<void>;
  cwd?: string;
  env?: Readonly<Record<string, string | undefined>>;
}

type EnvRecord = Readonly<Record<string, string | undefined>>;

const DEFAULT_API_BASE_URL = "http://localhost:8787";
const DEFAULT_API_TIMEOUT_MS = 30_000;
const MIN_API_TIMEOUT_MS = 100;
const MAX_API_TIMEOUT_MS = 120_000;
const DEPENDENCY_RESPONSE_MAX_BYTES = 16 * 1024 * 1024;
const DEPENDENCY_DISPLAY_MAX_MANIFESTS = 200;
const DEPENDENCY_DISPLAY_MAX_DECLARATIONS_PER_MANIFEST = 20;
const DEPENDENCY_DISPLAY_MAX_DIAGNOSTICS_PER_MANIFEST = 10;

const USAGE = `Usage: repopulse <command> [options]

Commands:
  analyze <owner/repository>   Collect and print a repository snapshot
  score <owner/repository>     Score repository health and print a report
  compare <owner/repo> <owner/repo> [...]
                               Compare 2-5 repositories with the same model
  history <owner/repository>   Show stored score history for a repository
  trends <owner/repository>    Show derived historical trends from stored history
  dependencies <owner/repository>
                               Inspect declared dependency manifests via the API
  help                         Show this help text
  version                      Print the RepoPulse version

Analyze and score options:
  --json                       Print the result as JSON
  --output <path>              Save the JSON report (refuses to overwrite)
  --force                      Allow overwriting an existing output file
  -h, --help                   Show this help text

Dependencies options:
  --json                       Print the Dependency Intelligence result as JSON
  --output <path>              Save the JSON result (refuses to overwrite)
  --force                      Allow overwriting an existing output file
  -h, --help                   Show this help text

Compare options:
  --json                       Print the comparison as JSON
  --output <path>              Save the JSON comparison (refuses to overwrite)
  --force                      Allow overwriting an existing output file
  -h, --help                   Show this help text

History options:
  --json                       Print the history response as JSON
  --limit <n>                  Maximum records to return (1-${HISTORY_MAX_LIMIT})
  --from <ISO date>            Only records captured at or after this time
  --to <ISO date>              Only records captured at or before this time
  --output <path>              Save the JSON history (refuses to overwrite)
  --force                      Allow overwriting an existing output file
  -h, --help                   Show this help text

Trends options:
  --json                       Print the trends JSON
  --output <path>              Save the trends JSON (refuses to overwrite)
  --force                      Allow overwriting an existing output file
  -h, --help                   Show this help text

Examples:
  repopulse analyze owner/repository
  repopulse analyze https://github.com/owner/repository --json
  repopulse score owner/repository
  repopulse score owner/repository --output report.json
  repopulse compare colinhacks/zod facebook/react
  repopulse history colinhacks/zod --limit 20
  repopulse trends colinhacks/zod --json
  repopulse dependencies colinhacks/zod
  repopulse dependencies https://github.com/colinhacks/zod --json
`;

const ANALYZE_USAGE =
  "Usage: repopulse analyze <owner/repository> [--json] [--output <path>] [--force]";

const SCORE_USAGE =
  "Usage: repopulse score <owner/repository> [--json] [--output <path>] [--force]";

const COMPARE_USAGE =
  "Usage: repopulse compare <owner/repository> <owner/repository> [more...] [--json] [--output <path>] [--force]";

const HISTORY_USAGE =
  "Usage: repopulse history <owner/repository> [--json] [--limit <n>] [--from <ISO date>] [--to <ISO date>] [--output <path>] [--force]";

const TRENDS_USAGE =
  "Usage: repopulse trends <owner/repository> [--json] [--output <path>] [--force]";

const DEPENDENCIES_USAGE =
  "Usage: repopulse dependencies <owner/repository> [--json] [--output <path>] [--force]";

interface AnalyzeCommandOptions {
  identifier: string | null;
  json: boolean;
  output: string | null;
  force: boolean;
}

type ParseResult =
  | { ok: true; options: AnalyzeCommandOptions }
  | { ok: false; message: string };

const defaultWriteFile = (
  path: string,
  content: string,
  flag: WriteFlag,
): Promise<void> => fsWriteFile(path, content, { encoding: "utf8", flag });

function createDefaultAnalyze(
  env: EnvRecord,
): (ref: RepositoryRef) => Promise<RepositorySnapshotDTO> {
  const ingestion = createGitHubIngestionFromEnv(env);
  return (ref) => ingestion.analyze(ref);
}

function createDefaultScore(
  env: EnvRecord,
): (ref: RepositoryRef) => Promise<RepositoryIntelligenceReportDTO> {
  const ingestion = createGitHubIngestionFromEnv(env);
  const scoringOptions = scoringOptionsFromEnv(env);
  return async (ref) =>
    scoreRepository(await ingestion.analyze(ref), scoringOptions);
}

function cliErrorCode(error: unknown): string {
  if (error instanceof RepositoryInputError) return "invalid_repository";
  const name = error instanceof Error ? error.name : "";
  switch (name) {
    case "GitHubNotFoundError":
      return "repository_not_found";
    case "GitHubRateLimitError":
      return "github_rate_limited";
    case "GitHubTimeoutError":
      return "github_timeout";
    case "GitHubNetworkError":
      return "github_unreachable";
    default:
      return "analysis_failed";
  }
}

function createDefaultCompare(
  env: EnvRecord,
): (repositories: readonly string[]) => Promise<RepositoryComparisonDTO> {
  const score = createDefaultScore(env);
  return (repositories) =>
    compareRepositories(repositories, {
      score,
      mapError: (error) => ({
        code: cliErrorCode(error),
        message: safeMessage(error, env),
      }),
      now: () => new Date(),
    });
}

function createDefaultHistory(
  env: EnvRecord,
): (
  fullName: string,
  query: RepositoryHistoryQueryDTO,
) => Promise<RepositoryHistoryResponseDTO> {
  const store = createHistoryStore({
    directory: defaultHistoryDirectory(env),
  });
  return (fullName, query) => store.list(fullName, query);
}

function safeMessage(error: unknown, env: EnvRecord): string {
  const raw =
    error instanceof Error && error.message.length > 0
      ? error.message
      : "Unknown error.";
  return redactSecrets(raw, [env.GITHUB_TOKEN])
    .replace(
      /\b(?:gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,})\b/g,
      "[REDACTED]",
    )
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]")
    .replace(
      /\b((?:Proxy-)?Authorization["']?\s*[:=]\s*)[^\r\n]+/gi,
      "$1[REDACTED]",
    );
}

function isErrno(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === code
  );
}

type SaveResult =
  | { ok: true; savedPath: string | null }
  | { ok: false };

async function saveJsonOutput(
  options: { output: string | null; force: boolean; jsonText: string },
  io: CliIO,
  deps: CliDependencies,
  env: EnvRecord,
): Promise<SaveResult> {
  if (options.output === null) {
    return { ok: true, savedPath: null };
  }

  if (options.output.includes("\u0000")) {
    io.stderr("Invalid output path.\n");
    return { ok: false };
  }

  const target = resolve(deps.cwd ?? process.cwd(), options.output);
  const write = deps.writeFile ?? defaultWriteFile;

  try {
    await write(target, options.jsonText, options.force ? "w" : "wx");
    return { ok: true, savedPath: target };
  } catch (error) {
    if (isErrno(error, "EEXIST")) {
      io.stderr(
        `Refusing to overwrite existing file: ${target}\nUse --force to overwrite explicitly.\n`,
      );
    } else if (isErrno(error, "EISDIR")) {
      io.stderr(`Output path is a directory: ${target}\n`);
    } else if (isErrno(error, "ENOENT")) {
      io.stderr(`Output directory does not exist: ${target}\n`);
    } else {
      io.stderr(`Could not write report: ${safeMessage(error, env)}\n`);
    }
    return { ok: false };
  }
}

function parseAnalyzeArgs(args: readonly string[]): ParseResult {
  let identifier: string | null = null;
  let output: string | null = null;
  let json = false;
  let force = false;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === undefined) continue;

    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--force") {
      force = true;
      continue;
    }
    if (arg === "--output") {
      const value = args[index + 1];
      if (value === undefined || value.trim().length === 0) {
        return { ok: false, message: "--output requires a file path." };
      }
      output = value;
      index += 1;
      continue;
    }
    if (arg.startsWith("--output=")) {
      const value = arg.slice("--output=".length);
      if (value.trim().length === 0) {
        return { ok: false, message: "--output requires a file path." };
      }
      output = value;
      continue;
    }
    if (arg.startsWith("-")) {
      return { ok: false, message: `Unknown option: ${arg}` };
    }
    if (identifier !== null) {
      return {
        ok: false,
        message: "Only one repository identifier may be provided.",
      };
    }
    identifier = arg;
  }

  return { ok: true, options: { identifier, json, output, force } };
}

function formatCount(value: number | null): string {
  return value === null ? "unknown" : String(value);
}

function formatSummary(snapshot: RepositorySnapshotDTO): string {
  const repository = snapshot.repository;
  const description =
    repository.description === null
      ? "(no description)"
      : repository.description.replace(/\s+/g, " ").trim();

  const lines = [
    `Repository: ${repository.fullName}`,
    `Description: ${description}`,
    `URL: ${repository.htmlUrl}`,
    `Stars: ${formatCount(repository.stargazersCount)} | Forks: ${formatCount(repository.forksCount)} | Open issues: ${formatCount(repository.openIssuesCount)}`,
    `Main language: ${snapshot.languages.mainLanguage ?? "unknown"}`,
    `Commits collected: ${snapshot.commits.length}`,
    `Contributors collected: ${snapshot.contributors.length}`,
    `File tree entries: ${snapshot.fileTree.count}`,
  ];

  if (snapshot.collectionWarnings.length === 0) {
    lines.push("Warnings: none");
  } else {
    lines.push(`Warnings (${snapshot.collectionWarnings.length}):`);
    for (const warning of snapshot.collectionWarnings) {
      lines.push(`- ${warning.code}: ${warning.message}`);
    }
  }

  lines.push(`Snapshot schema: ${snapshot.schemaVersion}`);
  lines.push(`Analyzed at: ${snapshot.analyzedAt}`);
  return `${lines.join("\n")}\n`;
}

async function runAnalyze(
  args: readonly string[],
  io: CliIO,
  deps: CliDependencies,
): Promise<number> {
  if (args.includes("-h") || args.includes("--help")) {
    io.stdout(USAGE);
    return 0;
  }

  const parsed = parseAnalyzeArgs(args);
  if (!parsed.ok) {
    io.stderr(`${parsed.message}\n${ANALYZE_USAGE}\n`);
    return 1;
  }

  const options = parsed.options;
  if (options.identifier === null) {
    io.stderr(`A repository identifier is required.\n${ANALYZE_USAGE}\n`);
    return 1;
  }

  let ref: RepositoryRef;
  try {
    ref = parseRepositoryInput(options.identifier);
  } catch (error) {
    if (error instanceof RepositoryInputError) {
      io.stderr(`Invalid repository (${error.code}): ${error.message}\n`);
    } else {
      io.stderr("Invalid repository identifier.\n");
    }
    return 1;
  }

  const env = deps.env ?? process.env;
  const analyze = deps.analyze ?? createDefaultAnalyze(env);

  let snapshot: RepositorySnapshotDTO;
  try {
    snapshot = await analyze(ref);
  } catch (error) {
    io.stderr(`Analysis failed: ${safeMessage(error, env)}\n`);
    return 1;
  }

  const jsonText = `${JSON.stringify(snapshot, null, 2)}\n`;
  const saved = await saveJsonOutput(
    { output: options.output, force: options.force, jsonText },
    io,
    deps,
    env,
  );
  if (!saved.ok) return 1;

  if (options.json) {
    io.stdout(jsonText);
  } else {
    io.stdout(formatSummary(snapshot));
    if (saved.savedPath !== null) {
      io.stdout(`Saved JSON report to: ${saved.savedPath}\n`);
    }
  }

  return 0;
}

function formatNumber(value: number | null): string {
  if (value === null) return "unknown";
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function formatScore(report: RepositoryIntelligenceReportDTO): string {
  if (!report.available || report.overallScore === null) {
    return "insufficient (no reliable score)";
  }
  if (report.scoreLabel === "insufficient") {
    return `${formatNumber(report.overallScore)} / 100 (provisional; coverage below 40%)`;
  }
  return `${formatNumber(report.overallScore)} / 100 (${report.scoreLabel})`;
}

function formatRecommendation(recommendation: ScoreRecommendationDTO): string[] {
  const lines = [
    `- [${recommendation.priority}] ${recommendation.title} (${recommendation.category})`,
    `  ${recommendation.description}`,
    `  Reason: ${recommendation.reason}`,
  ];
  if (recommendation.evidence.length > 0) {
    lines.push(`  Evidence: ${recommendation.evidence.join("; ")}`);
  }
  return lines;
}

function formatReport(report: RepositoryIntelligenceReportDTO): string {
  const lines = [
    `Repository: ${report.repository.fullName}`,
    `URL: ${report.repository.htmlUrl}`,
    `Main language: ${report.repository.mainLanguage ?? "unknown"}`,
    `Overall health score: ${formatScore(report)}`,
    `Score coverage: ${formatNumber(report.coverage)}%`,
    `Confidence: ${formatNumber(report.confidence)}%`,
    `Scoring model: ${report.metadata.modelName} v${report.scoringModelVersion}`,
    `Analyzed at: ${report.analyzedAt}`,
    "",
    "Factors:",
  ];

  for (const factor of report.factors) {
    const weight = `${formatNumber(factor.weight * 100)}%`;
    if (factor.available) {
      lines.push(
        `- ${factor.name}: ${formatNumber(factor.score)} / 100 (weight ${weight}, confidence ${formatNumber(factor.confidence)}%)`,
      );
    } else {
      lines.push(
        `- ${factor.name}: N/A (unavailable, weight ${weight}, confidence ${formatNumber(factor.confidence)}%)`,
      );
    }
  }

  lines.push("");
  if (report.strengths.length === 0) {
    lines.push("Main strengths: none observed");
  } else {
    lines.push("Main strengths:");
    for (const strength of report.strengths) lines.push(`- ${strength}`);
  }

  lines.push("");
  if (report.weaknesses.length === 0) {
    lines.push("Main weaknesses: none observed");
  } else {
    lines.push("Main weaknesses:");
    for (const weakness of report.weaknesses) lines.push(`- ${weakness}`);
  }

  lines.push("");
  if (report.recommendations.length === 0) {
    lines.push("Recommendations: none");
  } else {
    lines.push(`Recommendations (${report.recommendations.length}):`);
    for (const recommendation of report.recommendations) {
      lines.push(...formatRecommendation(recommendation));
    }
  }

  lines.push("", "Data limitations:");
  for (const limitation of report.limitations) {
    lines.push(`- ${limitation}`);
  }

  return `${lines.join("\n")}\n`;
}

async function runScore(
  args: readonly string[],
  io: CliIO,
  deps: CliDependencies,
): Promise<number> {
  if (args.includes("-h") || args.includes("--help")) {
    io.stdout(USAGE);
    return 0;
  }

  const parsed = parseAnalyzeArgs(args);
  if (!parsed.ok) {
    io.stderr(`${parsed.message}\n${SCORE_USAGE}\n`);
    return 1;
  }

  const options = parsed.options;
  if (options.identifier === null) {
    io.stderr(`A repository identifier is required.\n${SCORE_USAGE}\n`);
    return 1;
  }

  let ref: RepositoryRef;
  try {
    ref = parseRepositoryInput(options.identifier);
  } catch (error) {
    if (error instanceof RepositoryInputError) {
      io.stderr(`Invalid repository (${error.code}): ${error.message}\n`);
    } else {
      io.stderr("Invalid repository identifier.\n");
    }
    return 1;
  }

  const env = deps.env ?? process.env;
  const score = deps.score ?? createDefaultScore(env);

  let report: RepositoryIntelligenceReportDTO;
  try {
    report = await score(ref);
  } catch (error) {
    io.stderr(`Scoring failed: ${safeMessage(error, env)}\n`);
    return 1;
  }

  const jsonText = `${JSON.stringify(report, null, 2)}\n`;
  const saved = await saveJsonOutput(
    { output: options.output, force: options.force, jsonText },
    io,
    deps,
    env,
  );
  if (!saved.ok) return 1;

  if (options.json) {
    io.stdout(jsonText);
  } else {
    io.stdout(formatReport(report));
    if (saved.savedPath !== null) {
      io.stdout(`Saved JSON report to: ${saved.savedPath}\n`);
    }
  }

  return 0;
}

interface CompareCommandOptions {
  identifiers: string[];
  json: boolean;
  output: string | null;
  force: boolean;
}

type CompareParseResult =
  | { ok: true; options: CompareCommandOptions }
  | { ok: false; message: string };

function parseCompareArgs(args: readonly string[]): CompareParseResult {
  const identifiers: string[] = [];
  let output: string | null = null;
  let json = false;
  let force = false;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === undefined) continue;

    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--force") {
      force = true;
      continue;
    }
    if (arg === "--output") {
      const value = args[index + 1];
      if (value === undefined || value.trim().length === 0) {
        return { ok: false, message: "--output requires a file path." };
      }
      output = value;
      index += 1;
      continue;
    }
    if (arg.startsWith("--output=")) {
      const value = arg.slice("--output=".length);
      if (value.trim().length === 0) {
        return { ok: false, message: "--output requires a file path." };
      }
      output = value;
      continue;
    }
    if (arg.startsWith("-")) {
      return { ok: false, message: `Unknown option: ${arg}` };
    }
    identifiers.push(arg);
  }

  return { ok: true, options: { identifiers, json, output, force } };
}

function formatComparison(comparison: RepositoryComparisonDTO): string {
  const lines: string[] = [
    `Comparison time: ${comparison.comparisonAt}`,
    `Repositories: ${comparison.items.length}`,
    `Scoring model version(s): ${comparison.scoringModelVersions.join(", ") || "unknown"}`,
    `Comparable: ${comparison.comparable ? "yes" : "no"}`,
  ];

  if (comparison.incompatibilityReason !== null) {
    lines.push(`Incompatibility: ${comparison.incompatibilityReason}`);
  }

  lines.push("", "Results:");
  for (const item of comparison.items) {
    if (item.status === "error" || item.error !== null) {
      const code = item.error?.code ?? "error";
      const message = item.error?.message ?? "could not be analyzed";
      lines.push(`- ${item.requested}: FAILED (${code}) ${message}`);
      continue;
    }

    const repository = item.repository?.fullName ?? item.requested;
    const score =
      item.overallScore === null
        ? "insufficient (no reliable score)"
        : `${formatNumber(item.overallScore)} / 100 (${item.scoreLabel ?? "unknown"})`;
    const rank = item.rank === null ? "" : ` [rank ${item.rank}]`;
    lines.push(`- ${repository}: ${score}${rank}`);
    lines.push(
      `  Coverage: ${formatNumber(item.coverage ?? 0)}% | Confidence: ${formatNumber(item.confidence ?? 0)}% | Model: ${item.scoringModelVersion ?? "unknown"}`,
    );

    for (const factor of item.factors) {
      const weight = `${formatNumber(factor.weight * 100)}%`;
      const value = factor.available
        ? `${formatNumber(factor.score)} / 100`
        : "N/A";
      lines.push(
        `  * ${factor.name}: ${value} (weight ${weight}, confidence ${formatNumber(factor.confidence)}%)`,
      );
    }

    if (item.warnings.length > 0) {
      lines.push(`  Warnings: ${item.warnings.join(" ")}`);
    }
    if (item.limitations.length > 0) {
      lines.push("  Limitations:");
      for (const limitation of item.limitations) {
        lines.push(`    - ${limitation}`);
      }
    }
  }

  lines.push("");
  if (comparison.ranking.length === 0) {
    lines.push("Ranking: not available (scores are not comparable).");
  } else {
    lines.push("Ranking:");
    for (const entry of comparison.ranking) {
      lines.push(
        `${entry.rank}. ${entry.fullName} — ${formatNumber(entry.overallScore)} / 100`,
      );
    }
  }

  if (comparison.warnings.length > 0) {
    lines.push("", "Comparison warnings:");
    for (const warning of comparison.warnings) {
      lines.push(`- ${warning}`);
    }
  }

  return `${lines.join("\n")}\n`;
}

async function runCompare(
  args: readonly string[],
  io: CliIO,
  deps: CliDependencies,
): Promise<number> {
  if (args.includes("-h") || args.includes("--help")) {
    io.stdout(USAGE);
    return 0;
  }

  const parsed = parseCompareArgs(args);
  if (!parsed.ok) {
    io.stderr(`${parsed.message}\n${COMPARE_USAGE}\n`);
    return 1;
  }

  const options = parsed.options;
  const validation = validateComparisonRepositories(options.identifiers);
  if (!validation.ok || validation.error !== null) {
    const error = validation.error;
    const details =
      error?.details !== undefined
        ? ` (${JSON.stringify(error.details)})`
        : "";
    io.stderr(
      `${error?.message ?? "Invalid comparison request."}${details}\n${COMPARE_USAGE}\n`,
    );
    return 1;
  }

  const env = deps.env ?? process.env;
  const compare = deps.compare ?? createDefaultCompare(env);

  let comparison: RepositoryComparisonDTO;
  try {
    comparison = await compare(options.identifiers);
  } catch (error) {
    io.stderr(`Comparison failed: ${safeMessage(error, env)}\n`);
    return 1;
  }

  const jsonText = `${JSON.stringify(comparison, null, 2)}\n`;
  const saved = await saveJsonOutput(
    { output: options.output, force: options.force, jsonText },
    io,
    deps,
    env,
  );
  if (!saved.ok) return 1;

  if (options.json) {
    io.stdout(jsonText);
  } else {
    io.stdout(formatComparison(comparison));
    if (saved.savedPath !== null) {
      io.stdout(`Saved JSON comparison to: ${saved.savedPath}\n`);
    }
  }

  const failures = comparison.items.filter(
    (item) => item.status === "error",
  ).length;
  if (failures === comparison.items.length) {
    io.stderr("No repositories could be compared.\n");
    return 1;
  }
  if (failures > 0) {
    io.stderr(
      `Warning: ${failures} of ${comparison.items.length} repositories failed.\n`,
    );
  }

  return 0;
}

interface HistoryCommandOptions {
  identifier: string | null;
  json: boolean;
  output: string | null;
  force: boolean;
  limit: number | null;
  from: string | null;
  to: string | null;
}

type HistoryParseResult =
  | { ok: true; options: HistoryCommandOptions }
  | { ok: false; message: string };

function parseHistoryArgs(args: readonly string[]): HistoryParseResult {
  let identifier: string | null = null;
  let output: string | null = null;
  let limit: number | null = null;
  let from: string | null = null;
  let to: string | null = null;
  let json = false;
  let force = false;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === undefined) continue;

    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--force") {
      force = true;
      continue;
    }

    const takeValue = (
      flag: string,
    ): { ok: true; value: string } | { ok: false; message: string } => {
      const value = args[index + 1];
      if (value === undefined || value.trim().length === 0) {
        return { ok: false, message: `${flag} requires a value.` };
      }
      index += 1;
      return { ok: true, value };
    };

    if (arg === "--output") {
      const taken = takeValue("--output");
      if (!taken.ok) return taken;
      output = taken.value;
      continue;
    }
    if (arg.startsWith("--output=")) {
      const value = arg.slice("--output=".length);
      if (value.trim().length === 0) {
        return { ok: false, message: "--output requires a file path." };
      }
      output = value;
      continue;
    }
    if (arg === "--limit") {
      const taken = takeValue("--limit");
      if (!taken.ok) return taken;
      if (!/^\d+$/.test(taken.value)) {
        return { ok: false, message: "--limit must be a positive integer." };
      }
      const parsedLimit = Number(taken.value);
      if (
        !Number.isInteger(parsedLimit) ||
        parsedLimit < 1 ||
        parsedLimit > HISTORY_MAX_LIMIT
      ) {
        return {
          ok: false,
          message: `--limit must be between 1 and ${HISTORY_MAX_LIMIT}.`,
        };
      }
      limit = parsedLimit;
      continue;
    }
    if (arg === "--from") {
      const taken = takeValue("--from");
      if (!taken.ok) return taken;
      if (!Number.isFinite(Date.parse(taken.value))) {
        return { ok: false, message: "--from must be a valid ISO date." };
      }
      from = taken.value;
      continue;
    }
    if (arg === "--to") {
      const taken = takeValue("--to");
      if (!taken.ok) return taken;
      if (!Number.isFinite(Date.parse(taken.value))) {
        return { ok: false, message: "--to must be a valid ISO date." };
      }
      to = taken.value;
      continue;
    }
    if (arg.startsWith("-")) {
      return { ok: false, message: `Unknown option: ${arg}` };
    }
    if (identifier !== null) {
      return {
        ok: false,
        message: "Only one repository identifier may be provided.",
      };
    }
    identifier = arg;
  }

  if (from !== null && to !== null && Date.parse(from) > Date.parse(to)) {
    return { ok: false, message: "--from must be earlier than --to." };
  }

  return {
    ok: true,
    options: { identifier, json, output, force, limit, from, to },
  };
}

function formatHistory(response: RepositoryHistoryResponseDTO): string {
  const lines: string[] = [
    `Repository: ${response.repository.fullName}`,
    `Records: ${response.records.length} shown of ${response.total} (limit ${response.limit})`,
    `Range: ${response.from ?? "any"} — ${response.to ?? "now"}`,
  ];

  if (response.warnings.length > 0) {
    lines.push("Warnings:");
    for (const warning of response.warnings) lines.push(`- ${warning}`);
  }

  if (response.records.length === 0) {
    lines.push("", "No history records were found for this repository.");
    return `${lines.join("\n")}\n`;
  }

  const numeric = response.records.filter(
    (record) => record.overallScore !== null,
  );
  if (numeric.length > 0) {
    const current = numeric[numeric.length - 1];
    if (current !== undefined) {
      lines.push(
        "",
        `Current: ${formatNumber(current.overallScore)} / 100 (${current.scoreLabel}) at ${current.capturedAt}`,
      );
      const previous = numeric[numeric.length - 2];
      if (previous !== undefined) {
        const delta =
          (current.overallScore ?? 0) - (previous.overallScore ?? 0);
        lines.push(
          `Previous: ${formatNumber(previous.overallScore)} / 100 (${previous.scoreLabel}) at ${previous.capturedAt}`,
          `Change: ${delta > 0 ? "+" : ""}${formatNumber(delta)}`,
        );
      }
    }
  }

  lines.push("", "History (oldest first):");
  for (const record of response.records) {
    const score =
      record.overallScore === null
        ? "insufficient"
        : `${formatNumber(record.overallScore)} / 100 (${record.scoreLabel})`;
    lines.push(
      `- ${record.capturedAt}: ${score}, coverage ${formatNumber(record.coverage)}%, confidence ${formatNumber(record.confidence)}%, model v${record.scoringModelVersion}`,
    );
  }

  const models = [...new Set(response.records.map((record) => record.scoringModelVersion))];
  if (models.length > 1) {
    lines.push(
      "",
      `Warning: records span multiple scoring model versions (${models.join(", ")}); scores are not directly comparable.`,
    );
  }

  return `${lines.join("\n")}\n`;
}

async function runHistory(
  args: readonly string[],
  io: CliIO,
  deps: CliDependencies,
): Promise<number> {
  if (args.includes("-h") || args.includes("--help")) {
    io.stdout(USAGE);
    return 0;
  }

  const parsed = parseHistoryArgs(args);
  if (!parsed.ok) {
    io.stderr(`${parsed.message}\n${HISTORY_USAGE}\n`);
    return 1;
  }

  const options = parsed.options;
  if (options.identifier === null) {
    io.stderr(`A repository identifier is required.\n${HISTORY_USAGE}\n`);
    return 1;
  }

  let ref: RepositoryRef;
  try {
    ref = parseRepositoryInput(options.identifier);
  } catch (error) {
    if (error instanceof RepositoryInputError) {
      io.stderr(`Invalid repository (${error.code}): ${error.message}\n`);
    } else {
      io.stderr("Invalid repository identifier.\n");
    }
    return 1;
  }

  const query: RepositoryHistoryQueryDTO = {};
  if (options.limit !== null) query.limit = options.limit;
  if (options.from !== null) query.from = options.from;
  if (options.to !== null) query.to = options.to;

  const env = deps.env ?? process.env;
  const history = deps.history ?? createDefaultHistory(env);

  let response: RepositoryHistoryResponseDTO;
  try {
    response = await history(ref.fullName, query);
  } catch (error) {
    io.stderr(`History lookup failed: ${safeMessage(error, env)}\n`);
    return 1;
  }

  const jsonText = `${JSON.stringify(response, null, 2)}\n`;
  const saved = await saveJsonOutput(
    { output: options.output, force: options.force, jsonText },
    io,
    deps,
    env,
  );
  if (!saved.ok) return 1;

  if (options.json) {
    io.stdout(jsonText);
  } else {
    io.stdout(formatHistory(response));
    if (saved.savedPath !== null) {
      io.stdout(`Saved JSON history to: ${saved.savedPath}\n`);
    }
  }

  return 0;
}

function parseTrendsArgs(args: readonly string[]): {
  ok: true;
  options: { identifier: string | null; json: boolean; output: string | null; force: boolean };
} | {
  ok: false;
  message: string;
} {
  let identifier: string | null = null;
  let json = false;
  let output: string | null = null;
  let force = false;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === undefined) continue;
    if (arg === "--json") { json = true; continue; }
    if (arg === "--force") { force = true; continue; }
    if (arg === "--output") {
      const next = args[i + 1];
      if (next === undefined || next.startsWith("--")) return { ok: false, message: "--output requires a file path." };
      output = next;
      i += 1;
      continue;
    }
    if (arg.startsWith("-")) return { ok: false, message: `Unknown option: ${arg}` };
    if (identifier !== null) return { ok: false, message: "Only one repository identifier may be provided." };
    identifier = arg;
  }
  return { ok: true, options: { identifier, json, output, force } };
}

async function runTrends(
  args: readonly string[],
  io: CliIO,
  deps: CliDependencies,
): Promise<number> {
  if (args.includes("-h") || args.includes("--help")) {
    io.stdout(USAGE);
    return 0;
  }
  const parsed = parseTrendsArgs(args);
  if (!parsed.ok) {
    io.stderr(`${parsed.message}\n${TRENDS_USAGE}\n`);
    return 1;
  }
  const options = parsed.options;
  if (options.identifier === null) {
    io.stderr(`A repository identifier is required.\n${TRENDS_USAGE}\n`);
    return 1;
  }
  let ref: RepositoryRef;
  try {
    ref = parseRepositoryInput(options.identifier);
  } catch (error) {
    if (error instanceof RepositoryInputError) {
      io.stderr(`Invalid repository (${error.code}): ${error.message}\n`);
    } else {
      io.stderr("Invalid repository identifier.\n");
    }
    return 1;
  }
  const env = deps.env ?? process.env;
  const store = createHistoryStore({ directory: defaultHistoryDirectory(env) });
  try {
    const history = await store.list(ref.fullName, { limit: HISTORY_MAX_LIMIT });
    const trends = computeRepositoryTrends(
      history.repository.fullName,
      history.repository.htmlUrl,
      history.records,
      new Date().toISOString(),
      history.warnings,
    );
    const jsonText = `${JSON.stringify(trends, null, 2)}\n`;
    const saved = await saveJsonOutput(
      { output: options.output, force: options.force, jsonText },
      io,
      deps,
      env,
    );
    if (!saved.ok) return 1;
    if (options.json || options.output !== null) {
      io.stdout(jsonText);
    } else {
      io.stdout(`Repository: ${trends.repository.fullName}\n`);
      io.stdout(`Overall trend: ${trends.overall.direction} (latest: ${trends.overall.latestScore ?? "n/a"}, prev: ${trends.overall.previousScore ?? "n/a"}, change: ${trends.overall.absoluteChange ?? "n/a"})\n`);
      io.stdout(`Factors analyzed: ${trends.factors.length}\n`);
      io.stdout(`Risks: ${trends.risks.status}\n`);
      io.stdout(`Code quality: ${trends.codeQuality.status}\n`);
      if (trends.warnings.length > 0) {
        io.stdout(`Warnings: ${trends.warnings.length}\n`);
      }
    }
    if (saved.savedPath !== null) {
      io.stdout(`Saved JSON trends to: ${saved.savedPath}\n`);
    }
    return 0;
  } catch (error) {
    io.stderr(`Trends lookup failed: ${safeMessage(error, env)}\n`);
    return 1;
  }
}

type JsonRecord = Record<string, unknown>;

const DEPENDENCY_ECOSYSTEM_SET: ReadonlySet<string> = new Set(
  DEPENDENCY_ECOSYSTEM_ORDER,
);
const DEPENDENCY_GROUP_SET: ReadonlySet<string> = new Set(
  DEPENDENCY_GROUP_ORDER,
);
const DEPENDENCY_INVENTORY_STATUS_SET: ReadonlySet<string> = new Set(
  DEPENDENCY_INVENTORY_STATUSES,
);
const DEPENDENCY_ANALYSIS_STATUS_SET: ReadonlySet<string> = new Set(
  DEPENDENCY_MANIFEST_ANALYSIS_STATUSES,
);
const DEPENDENCY_TRUNCATION_REASONS: ReadonlySet<string> = new Set([
  "github",
  "entry_limit",
]);

const INVALID_DEPENDENCY_DTO_MESSAGE =
  "The server returned an invalid Dependency Intelligence response.";

class DependencyRequestError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "DependencyRequestError";
    this.code = code;
  }
}

function isJsonRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0
  );
}

function isNullableNonNegativeInteger(value: unknown): value is number | null {
  return value === null || isNonNegativeInteger(value);
}

function isBoundedString(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.length <= maxLength;
}

function isNonEmptyBoundedString(
  value: unknown,
  maxLength: number,
): value is string {
  return isBoundedString(value, maxLength) && value.length > 0;
}

function isNullableBoundedString(
  value: unknown,
  maxLength: number,
): value is string | null {
  return value === null || isBoundedString(value, maxLength);
}

function isDependencyEcosystemId(value: unknown): boolean {
  return typeof value === "string" && DEPENDENCY_ECOSYSTEM_SET.has(value);
}

function isDependencyDiagnostic(value: unknown): value is DependencyDiagnosticDTO {
  if (!isJsonRecord(value)) return false;
  return (
    isNonEmptyBoundedString(value.code, DEPENDENCY_MAX_DIAGNOSTIC_CODE_LENGTH) &&
    isBoundedString(value.message, DEPENDENCY_MAX_DIAGNOSTIC_MESSAGE_LENGTH) &&
    (value.manifestPath === null ||
      isBoundedString(value.manifestPath, DEPENDENCY_MAX_PATH_LENGTH))
  );
}

function isDependencyDeclaration(value: unknown): boolean {
  if (!isJsonRecord(value)) return false;
  return (
    isNonEmptyBoundedString(value.name, DEPENDENCY_MAX_NAME_LENGTH) &&
    isDependencyEcosystemId(value.ecosystem) &&
    isNonEmptyBoundedString(value.manifestPath, DEPENDENCY_MAX_PATH_LENGTH) &&
    isBoundedString(value.packageRoot, DEPENDENCY_MAX_PACKAGE_ROOT_LENGTH) &&
    typeof value.group === "string" &&
    DEPENDENCY_GROUP_SET.has(value.group) &&
    isNullableBoundedString(value.constraint, DEPENDENCY_MAX_CONSTRAINT_LENGTH)
  );
}

function isDependencyManifest(value: unknown): value is DependencyManifestDTO {
  if (!isJsonRecord(value)) return false;
  if (value.detection !== "detected") return false;
  if (!isNonEmptyBoundedString(value.path, DEPENDENCY_MAX_PATH_LENGTH)) {
    return false;
  }
  if (!isBoundedString(value.packageRoot, DEPENDENCY_MAX_PACKAGE_ROOT_LENGTH)) {
    return false;
  }
  if (!isDependencyEcosystemId(value.ecosystem)) return false;
  if (
    value.format !== null &&
    !isNonEmptyBoundedString(value.format, DEPENDENCY_MAX_FORMAT_LENGTH)
  ) {
    return false;
  }
  if (!isNonEmptyBoundedString(value.blobSha, DEPENDENCY_MAX_BLOB_SHA_LENGTH)) {
    return false;
  }
  if (value.sizeBytes !== null && !isNonNegativeInteger(value.sizeBytes)) {
    return false;
  }
  if (
    typeof value.analysisStatus !== "string" ||
    !DEPENDENCY_ANALYSIS_STATUS_SET.has(value.analysisStatus)
  ) {
    return false;
  }
  if (
    value.statusReason !== null &&
    !isBoundedString(value.statusReason, DEPENDENCY_MAX_REASON_LENGTH)
  ) {
    return false;
  }
  if (
    !Array.isArray(value.declarations) ||
    value.declarations.length > DEPENDENCY_MAX_DECLARATIONS_PER_MANIFEST ||
    !value.declarations.every(isDependencyDeclaration)
  ) {
    return false;
  }
  const manifestPath = value.path as string;
  const packageRoot = value.packageRoot as string;
  const ecosystem = value.ecosystem as string;
  for (const declaration of value.declarations as readonly DependencyDeclarationDTO[]) {
    if (
      declaration.manifestPath !== manifestPath ||
      declaration.packageRoot !== packageRoot ||
      declaration.ecosystem !== ecosystem
    ) {
      return false;
    }
  }
  if (
    value.analysisStatus !== "parsed" &&
    value.analysisStatus !== "partial" &&
    value.declarations.length > 0
  ) {
    return false;
  }
  if (
    !Array.isArray(value.diagnostics) ||
    value.diagnostics.length > DEPENDENCY_MAX_DIAGNOSTICS_PER_MANIFEST ||
    !value.diagnostics.every(isDependencyDiagnostic)
  ) {
    return false;
  }
  return true;
}

function isDependencyEcosystemSummary(value: unknown): boolean {
  if (!isJsonRecord(value)) return false;
  return (
    isDependencyEcosystemId(value.id) &&
    isNonNegativeInteger(value.packageRootCount)
  );
}

function isDependencyInventory(value: unknown): boolean {
  if (!isJsonRecord(value)) return false;
  if (
    typeof value.status !== "string" ||
    !DEPENDENCY_INVENTORY_STATUS_SET.has(value.status)
  ) {
    return false;
  }
  if (typeof value.treeTruncated !== "boolean") return false;
  if (
    value.treeTruncatedReason !== null &&
    (typeof value.treeTruncatedReason !== "string" ||
      !DEPENDENCY_TRUNCATION_REASONS.has(value.treeTruncatedReason))
  ) {
    return false;
  }
  if (
    !Array.isArray(value.ecosystems) ||
    value.ecosystems.length > DEPENDENCY_MAX_ECOSYSTEMS ||
    !value.ecosystems.every(isDependencyEcosystemSummary)
  ) {
    return false;
  }
  if (typeof value.isLowerBound !== "boolean") return false;

  if (value.treeTruncated) {
    if (
      value.treeTruncatedReason === null ||
      value.isLowerBound !== true
    ) {
      return false;
    }
  } else if (value.treeTruncatedReason !== null) {
    return false;
  }

  if (value.status === "unavailable") {
    return (
      value.packageRootCount === null &&
      value.manifestCount === null &&
      value.ecosystems.length === 0
    );
  }
  if (
    !isNonNegativeInteger(value.packageRootCount) ||
    !isNonNegativeInteger(value.manifestCount)
  ) {
    return false;
  }

  const seenEcosystems = new Set<string>();
  for (const ecosystem of value.ecosystems) {
    if (!isJsonRecord(ecosystem)) return false;
    const id = ecosystem.id as string;
    if (seenEcosystems.has(id)) return false;
    seenEcosystems.add(id);
  }
  return true;
}

const DEPENDENCY_SUMMARY_COUNT_FIELDS = [
  "parsedManifests",
  "partialManifests",
  "unsupportedManifests",
  "unavailableManifests",
  "tooLargeManifests",
  "invalidManifests",
  "notAnalyzedManifests",
  "observedDeclarations",
] as const;

function isDependencySummary(value: unknown): boolean {
  if (!isJsonRecord(value)) return false;
  return DEPENDENCY_SUMMARY_COUNT_FIELDS.every((field) =>
    isNullableNonNegativeInteger(value[field]),
  );
}

function isDependencySummaryUnavailable(value: unknown): boolean {
  if (!isJsonRecord(value)) return false;
  return DEPENDENCY_SUMMARY_COUNT_FIELDS.every(
    (field) => value[field] === null,
  );
}

function isRepositoryRecordIdentity(value: unknown): boolean {
  if (!isJsonRecord(value)) return false;
  return (
    typeof value.id === "number" &&
    Number.isFinite(value.id) &&
    isNonEmptyBoundedString(value.name, 256) &&
    isNonEmptyBoundedString(value.fullName, 512) &&
    isNonEmptyBoundedString(value.htmlUrl, 2_048)
  );
}

function isDependencyIntelligenceDTO(
  value: unknown,
): value is DependencyIntelligenceDTO {
  if (!isJsonRecord(value)) return false;
  if (value.schemaVersion !== DEPENDENCY_INTELLIGENCE_SCHEMA_VERSION) {
    return false;
  }
  if (
    typeof value.generatedAt !== "string" ||
    value.generatedAt.length === 0 ||
    value.generatedAt.length > 128
  ) {
    return false;
  }
  if (!isRepositoryRecordIdentity(value.repository)) return false;
  if (!isDependencyInventory(value.inventory)) return false;
  if (!Array.isArray(value.manifests)) return false;
  if (value.manifests.length > DEPENDENCY_MAX_MANIFESTS) return false;
  if (!value.manifests.every(isDependencyManifest)) return false;
  let totalDeclarations = 0;
  for (const manifest of value.manifests as readonly DependencyManifestDTO[]) {
    totalDeclarations += manifest.declarations.length;
    if (totalDeclarations > DEPENDENCY_MAX_TOTAL_DECLARATIONS) return false;
  }
  if (!isDependencySummary(value.summary)) return false;
  const inventory = value.inventory as JsonRecord;
  const manifests = value.manifests as readonly DependencyManifestDTO[];
  const summary = value.summary as Record<string, number | null>;
  if (inventory.status === "unavailable") {
    if (
      !isDependencySummaryUnavailable(value.summary) ||
      manifests.length !== 0
    ) {
      return false;
    }
  } else {
    const inventoryStatus = inventory.status as string;
    if (inventoryStatus === "present" && manifests.length === 0) {
      return false;
    }
    if (inventoryStatus === "missing" && manifests.length !== 0) {
      return false;
    }

    const packageRoots = new Set<string>();
    const rootsByEcosystem = new Map<string, Set<string>>();
    const statusCounts: Record<string, number> = {
      parsed: 0,
      partial: 0,
      unsupported: 0,
      unavailable: 0,
      too_large: 0,
      invalid: 0,
      not_analyzed: 0,
    };
    let observedDeclarations = 0;
    for (const manifest of manifests) {
      packageRoots.add(manifest.packageRoot);
      let ecosystemRoots = rootsByEcosystem.get(manifest.ecosystem);
      if (ecosystemRoots === undefined) {
        ecosystemRoots = new Set<string>();
        rootsByEcosystem.set(manifest.ecosystem, ecosystemRoots);
      }
      ecosystemRoots.add(manifest.packageRoot);
      statusCounts[manifest.analysisStatus] =
        (statusCounts[manifest.analysisStatus] ?? 0) + 1;
      observedDeclarations += manifest.declarations.length;
    }

    if (
      inventory.manifestCount !== manifests.length ||
      inventory.packageRootCount !== packageRoots.size
    ) {
      return false;
    }
    const ecosystems = inventory.ecosystems as ReadonlyArray<
      DependencyEcosystemSummaryDTO
    >;
    if (ecosystems.length !== rootsByEcosystem.size) return false;
    for (const ecosystem of ecosystems) {
      const expectedRoots = rootsByEcosystem.get(ecosystem.id);
      if (
        expectedRoots === undefined ||
        expectedRoots.size !== ecosystem.packageRootCount
      ) {
        return false;
      }
    }
    if (
      summary.parsedManifests !== statusCounts.parsed ||
      summary.partialManifests !== statusCounts.partial ||
      summary.unsupportedManifests !== statusCounts.unsupported ||
      summary.unavailableManifests !== statusCounts.unavailable ||
      summary.tooLargeManifests !== statusCounts.too_large ||
      summary.invalidManifests !== statusCounts.invalid ||
      summary.notAnalyzedManifests !== statusCounts.not_analyzed ||
      summary.observedDeclarations !== observedDeclarations
    ) {
      return false;
    }
  }
  if (
    !Array.isArray(value.warnings) ||
    value.warnings.length > DEPENDENCY_MAX_WARNINGS ||
    !value.warnings.every(isDependencyDiagnostic)
  ) {
    return false;
  }
  if (
    !Array.isArray(value.limitations) ||
    value.limitations.length > DEPENDENCY_MAX_LIMITATIONS ||
    !value.limitations.every((entry) =>
      isBoundedString(entry, DEPENDENCY_MAX_LIMITATION_LENGTH),
    )
  ) {
    return false;
  }
  return true;
}

function resolveApiBaseUrl(env: EnvRecord): string {
  const configured = env.API_BASE_URL?.trim();
  const raw =
    configured !== undefined && configured.length > 0
      ? configured
      : DEFAULT_API_BASE_URL;
  const normalized = raw.replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new DependencyRequestError(
      "invalid_configuration",
      "Invalid API_BASE_URL configuration. It must be an http(s) URL without credentials, query, or fragment.",
    );
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username.length > 0 ||
    parsed.password.length > 0 ||
    parsed.search.length > 0 ||
    parsed.hash.length > 0
  ) {
    throw new DependencyRequestError(
      "invalid_configuration",
      "Invalid API_BASE_URL configuration. It must be an http(s) URL without credentials, query, or fragment.",
    );
  }
  return normalized;
}

function parseRetryAfterSeconds(headers: Headers): number | null {
  const raw = headers.get("Retry-After");
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isSafeInteger(seconds) && seconds >= 0 ? seconds : null;
  }
  const timestamp = Date.parse(trimmed);
  if (!Number.isFinite(timestamp)) return null;
  return Math.max(0, Math.ceil((timestamp - Date.now()) / 1_000));
}

function describeDependencyHttpError(
  status: number,
  retryAfterSeconds: number | null,
): string {
  if (status === 429) {
    const suffix =
      retryAfterSeconds === null
        ? " Try again later."
        : ` Retry after ${retryAfterSeconds} second${
            retryAfterSeconds === 1 ? "" : "s"
          }.`;
    return `Rate limit reached (HTTP 429).${suffix}`;
  }
  switch (status) {
    case 400:
      return "Request rejected (HTTP 400). The repository identifier was not accepted by the API server.";
    case 401:
      return "Authentication failed (HTTP 401). The server rejected the request; check server configuration.";
    case 403:
      return "Access denied (HTTP 403). The server refused this request.";
    case 404:
      return "Repository or API endpoint not found (HTTP 404). Verify the repository exists and is public.";
    case 413:
      return "Request payload too large (HTTP 413).";
    case 415:
      return "Unsupported media type (HTTP 415). The API server expected a JSON request.";
    case 422:
      return "Repository request could not be processed (HTTP 422). Check the repository identifier.";
    case 500:
      return "API server error (HTTP 500). The RepoPulse API could not complete the request.";
    case 502:
      return "Upstream failure (HTTP 502). The RepoPulse API could not process repository data from GitHub.";
    case 503:
      return "API server unavailable (HTTP 503). Try again later.";
    case 504:
      return "Upstream timeout (HTTP 504). The RepoPulse API timed out while collecting repository data.";
    default:
      return `Dependency request failed (HTTP ${status}).`;
  }
}

function isAbortError(error: unknown): boolean {
  return (
    (typeof DOMException !== "undefined" &&
      error instanceof DOMException &&
      error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

function isJsonResponseContentType(value: string | null): boolean {
  if (value === null) return false;
  const mediaType = value.split(";")[0]?.trim().toLowerCase() ?? "";
  return mediaType === "application/json";
}

async function cancelResponseBody(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined);
}

async function readDependencyResponseText(
  response: Response,
): Promise<string> {
  const contentLength = response.headers.get("content-length");
  if (contentLength !== null) {
    const declared = Number(contentLength);
    if (
      Number.isFinite(declared) &&
      declared > DEPENDENCY_RESPONSE_MAX_BYTES
    ) {
      await cancelResponseBody(response);
      throw new DependencyRequestError(
        "response_too_large",
        `The server response exceeded the ${DEPENDENCY_RESPONSE_MAX_BYTES} byte safety limit.`,
      );
    }
  }
  if (response.body === null) return "";

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value === undefined) continue;
      total += value.byteLength;
      if (total > DEPENDENCY_RESPONSE_MAX_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new DependencyRequestError(
          "response_too_large",
          `The server response exceeded the ${DEPENDENCY_RESPONSE_MAX_BYTES} byte safety limit.`,
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(combined);
}

function createDefaultDependencies(
  env: EnvRecord,
  fetchOverride: CliFetch | undefined,
): (ref: RepositoryRef) => Promise<DependencyIntelligenceDTO> {
  const baseUrl = resolveApiBaseUrl(env);
  const timeoutMs = parseBoundedInt(
    env.API_PROXY_TIMEOUT_MS,
    DEFAULT_API_TIMEOUT_MS,
    MIN_API_TIMEOUT_MS,
    MAX_API_TIMEOUT_MS,
  );
  const fetchImpl: CliFetch =
    fetchOverride ?? ((input, init) => fetch(input, init));

  return async (ref) => {
    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      let response: Response;
      try {
        response = await fetchImpl(`${baseUrl}/api/dependencies`, {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ repository: ref.fullName }),
          signal: controller.signal,
        });
      } catch (error) {
        if (error instanceof DependencyRequestError) throw error;
        if (timedOut || isAbortError(error)) {
          throw new DependencyRequestError(
            "timeout",
            `Dependency request timed out after ${timeoutMs} ms.`,
          );
        }
        throw new DependencyRequestError(
          "network_error",
          "Could not reach the RepoPulse API server. Make sure it is running (bun run dev:server).",
        );
      }

      if (!response.ok) {
        void response.body?.cancel().catch(() => undefined);
        const retryAfterSeconds = parseRetryAfterSeconds(response.headers);
        throw new DependencyRequestError(
          "http_error",
          describeDependencyHttpError(response.status, retryAfterSeconds),
        );
      }

      if (!isJsonResponseContentType(response.headers.get("content-type"))) {
        await cancelResponseBody(response);
        throw new DependencyRequestError(
          "invalid_response",
          "The server returned a non-JSON response.",
        );
      }

      let text: string;
      try {
        text = await readDependencyResponseText(response);
      } catch (error) {
        if (error instanceof DependencyRequestError) throw error;
        if (timedOut || isAbortError(error)) {
          throw new DependencyRequestError(
            "timeout",
            `Dependency request timed out after ${timeoutMs} ms.`,
          );
        }
        throw new DependencyRequestError(
          "network_error",
          "Could not read the response from the RepoPulse API server.",
        );
      }

      if (text.trim().length === 0) {
        throw new DependencyRequestError(
          "empty_response",
          "The server returned an empty response.",
        );
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new DependencyRequestError(
          "invalid_json",
          "The server returned malformed JSON.",
        );
      }

      if (!isDependencyIntelligenceDTO(parsed)) {
        throw new DependencyRequestError(
          "invalid_dto",
          INVALID_DEPENDENCY_DTO_MESSAGE,
        );
      }
      return parsed;
    } finally {
      clearTimeout(timeoutId);
    }
  };
}

function dependencyErrorMessage(error: unknown, env: EnvRecord): string {
  if (error instanceof DependencyRequestError) return error.message;
  return safeMessage(error, env);
}

function formatDependencyCount(value: number | null): string {
  return value === null ? "N/A" : String(value);
}

function formatDependencyEcosystems(
  dto: DependencyIntelligenceDTO,
): string {
  if (dto.inventory.status === "unavailable") return "N/A";
  if (dto.inventory.ecosystems.length === 0) return "none detected";
  return dto.inventory.ecosystems
    .map(
      (ecosystem) =>
        `${ecosystem.id} (${ecosystem.packageRootCount} package root${
          ecosystem.packageRootCount === 1 ? "" : "s"
        })`,
    )
    .join(", ");
}

function formatDependencyDiagnostic(
  diagnostic: DependencyDiagnosticDTO,
): string {
  const pathPart =
    diagnostic.manifestPath === null
      ? ""
      : ` [${diagnostic.manifestPath}]`;
  return `[${diagnostic.code}] ${diagnostic.message}${pathPart}`;
}

function formatDependencyManifest(
  manifest: DependencyManifestDTO,
): string[] {
  const lines = [
    `- path: ${manifest.path}`,
    `  ecosystem: ${manifest.ecosystem}`,
    `  package root: ${
      manifest.packageRoot === ""
        ? "(repository root)"
        : manifest.packageRoot
    }`,
    `  format: ${manifest.format ?? "N/A"}`,
    `  parser status: ${manifest.analysisStatus}${
      manifest.statusReason === null ? "" : ` (${manifest.statusReason})`
    }`,
    `  size: ${
      manifest.sizeBytes === null ? "N/A" : `${manifest.sizeBytes} bytes`
    }`,
  ];

  const analyzed =
    manifest.analysisStatus === "parsed" ||
    manifest.analysisStatus === "partial";
  if (!analyzed) {
    lines.push(
      `  declarations observed: N/A (${manifest.analysisStatus})`,
      "  groups: N/A",
    );
  } else {
    lines.push(`  declarations observed: ${manifest.declarations.length}`);
    const groupCounts = new Map<string, number>();
    for (const declaration of manifest.declarations) {
      groupCounts.set(
        declaration.group,
        (groupCounts.get(declaration.group) ?? 0) + 1,
      );
    }
    const groups = DEPENDENCY_GROUP_ORDER.filter(
      (group) => (groupCounts.get(group) ?? 0) > 0,
    ).map((group) => `${group}=${groupCounts.get(group)}`);
    lines.push(`  groups: ${groups.length === 0 ? "none" : groups.join(", ")}`);

    if (manifest.declarations.length === 0) {
      lines.push("  declared constraints: none observed");
    } else {
      lines.push("  declared constraints:");
      const shown = manifest.declarations.slice(
        0,
        DEPENDENCY_DISPLAY_MAX_DECLARATIONS_PER_MANIFEST,
      );
      for (const declaration of shown) {
        lines.push(
          `    - ${declaration.name} [${declaration.group}]: ${
            declaration.constraint === null
              ? "none"
              : declaration.constraint
          }`,
        );
      }
      const omitted =
        manifest.declarations.length -
        DEPENDENCY_DISPLAY_MAX_DECLARATIONS_PER_MANIFEST;
      if (omitted > 0) {
        lines.push(
          `    ... and ${omitted} more declarations omitted (use --json for complete data).`,
        );
      }
    }
  }

  if (manifest.diagnostics.length > 0) {
    lines.push(`  diagnostics (${manifest.diagnostics.length}):`);
    const shownDiagnostics = manifest.diagnostics.slice(
      0,
      DEPENDENCY_DISPLAY_MAX_DIAGNOSTICS_PER_MANIFEST,
    );
    for (const diagnostic of shownDiagnostics) {
      lines.push(`    - [${diagnostic.code}] ${diagnostic.message}`);
    }
    const omittedDiagnostics =
      manifest.diagnostics.length -
      DEPENDENCY_DISPLAY_MAX_DIAGNOSTICS_PER_MANIFEST;
    if (omittedDiagnostics > 0) {
      lines.push(
        `    ... and ${omittedDiagnostics} more diagnostics omitted (use --json for complete data).`,
      );
    }
  }

  return lines;
}

function formatDependencyReport(dto: DependencyIntelligenceDTO): string {
  const inventory = dto.inventory;
  const truncation = inventory.treeTruncated
    ? `yes (${
        inventory.treeTruncatedReason ?? "reason not provided"
      })`
    : "no";
  const completeness = inventory.isLowerBound
    ? "LOWER BOUND (incomplete; some evidence may be missing)"
    : inventory.status === "unavailable"
      ? "unavailable"
      : "complete";

  const lines: string[] = [
    `Repository: ${dto.repository.fullName}`,
    `URL: ${dto.repository.htmlUrl}`,
    `Generated at: ${dto.generatedAt}`,
    `Schema version: ${dto.schemaVersion}`,
    "",
    "Inventory:",
    `  Status: ${inventory.status}`,
    `  Tree truncated: ${truncation}`,
    `  Lower bound: ${inventory.isLowerBound ? "yes" : "no"}`,
    `  Completeness: ${completeness}`,
    `  Manifests discovered: ${formatDependencyCount(inventory.manifestCount)}`,
    `  Package roots: ${formatDependencyCount(inventory.packageRootCount)}`,
    `  Ecosystems: ${formatDependencyEcosystems(dto)}`,
  ];

  if (inventory.status === "missing") {
    lines.push(
      "",
      "No supported dependency manifest was detected in the available repository tree. This does not establish that dependencies are absent.",
    );
  } else if (inventory.status === "unavailable") {
    lines.push(
      "",
      "Dependency inventory is unavailable because the repository tree could not be reliably collected. Unavailable counts are shown as N/A, not zero.",
    );
  }
  if (inventory.treeTruncated || inventory.isLowerBound) {
    lines.push(
      "",
      "Results are incomplete and represent a lower bound; additional manifests or declarations may exist but were not observed.",
    );
  }

  lines.push(
    "",
    "Summary:",
    `  Parsed manifests: ${formatDependencyCount(dto.summary.parsedManifests)}`,
    `  Partial manifests: ${formatDependencyCount(dto.summary.partialManifests)}`,
    `  Unsupported manifests: ${formatDependencyCount(dto.summary.unsupportedManifests)}`,
    `  Unavailable manifests: ${formatDependencyCount(dto.summary.unavailableManifests)}`,
    `  Too-large manifests: ${formatDependencyCount(dto.summary.tooLargeManifests)}`,
    `  Invalid manifests: ${formatDependencyCount(dto.summary.invalidManifests)}`,
    `  Not-analyzed manifests: ${formatDependencyCount(dto.summary.notAnalyzedManifests)}`,
    `  Observed declarations: ${formatDependencyCount(dto.summary.observedDeclarations)}`,
    "",
  );

  if (dto.manifests.length === 0) {
    if (inventory.status === "unavailable") {
      lines.push("Manifests: N/A (inventory unavailable)");
    } else {
      lines.push("Manifests: none detected");
    }
  } else {
    lines.push(`Manifests (${dto.manifests.length}):`);
    const shownManifests = dto.manifests.slice(
      0,
      DEPENDENCY_DISPLAY_MAX_MANIFESTS,
    );
    for (const manifest of shownManifests) {
      lines.push(...formatDependencyManifest(manifest));
    }
    const omittedManifests =
      dto.manifests.length - DEPENDENCY_DISPLAY_MAX_MANIFESTS;
    if (omittedManifests > 0) {
      lines.push(
        `... and ${omittedManifests} more manifests omitted (use --json for complete data).`,
      );
    }
  }

  lines.push("");
  if (dto.warnings.length === 0) {
    lines.push("Warnings: none");
  } else {
    lines.push(`Warnings (${dto.warnings.length}):`);
    for (const warning of dto.warnings) {
      lines.push(`- ${formatDependencyDiagnostic(warning)}`);
    }
  }

  lines.push("");
  if (dto.limitations.length === 0) {
    lines.push("Limitations: none reported");
  } else {
    lines.push("Limitations:");
    for (const limitation of dto.limitations) {
      lines.push(`- ${limitation}`);
    }
  }

  return `${lines.join("\n")}\n`;
}

async function runDependencies(
  args: readonly string[],
  io: CliIO,
  deps: CliDependencies,
): Promise<number> {
  if (args.includes("-h") || args.includes("--help")) {
    io.stdout(USAGE);
    return 0;
  }

  const parsed = parseAnalyzeArgs(args);
  if (!parsed.ok) {
    io.stderr(`${parsed.message}\n${DEPENDENCIES_USAGE}\n`);
    return 1;
  }

  const options = parsed.options;
  if (options.identifier === null) {
    io.stderr(`A repository identifier is required.\n${DEPENDENCIES_USAGE}\n`);
    return 1;
  }

  let ref: RepositoryRef;
  try {
    ref = parseRepositoryInput(options.identifier);
  } catch (error) {
    if (error instanceof RepositoryInputError) {
      io.stderr(`Invalid repository (${error.code}): ${error.message}\n`);
    } else {
      io.stderr("Invalid repository identifier.\n");
    }
    return 1;
  }

  const env = deps.env ?? process.env;
  let dependencies: (ref: RepositoryRef) => Promise<DependencyIntelligenceDTO>;
  try {
    dependencies =
      deps.dependencies ?? createDefaultDependencies(env, deps.fetch);
  } catch (error) {
    io.stderr(
      `Dependency request failed: ${dependencyErrorMessage(error, env)}\n`,
    );
    return 1;
  }

  let result: DependencyIntelligenceDTO;
  try {
    result = await dependencies(ref);
  } catch (error) {
    io.stderr(
      `Dependency request failed: ${dependencyErrorMessage(error, env)}\n`,
    );
    return 1;
  }

  if (!isDependencyIntelligenceDTO(result)) {
    io.stderr(
      `Dependency request failed: ${INVALID_DEPENDENCY_DTO_MESSAGE}\n`,
    );
    return 1;
  }

  const jsonText = `${JSON.stringify(result, null, 2)}\n`;
  const saved = await saveJsonOutput(
    { output: options.output, force: options.force, jsonText },
    io,
    deps,
    env,
  );
  if (!saved.ok) return 1;

  if (options.json) {
    io.stdout(jsonText);
  } else {
    io.stdout(formatDependencyReport(result));
    if (saved.savedPath !== null) {
      io.stdout(`Saved JSON report to: ${saved.savedPath}\n`);
    }
  }

  return 0;
}

/**
 * Run the CLI without touching process globals, so it can be unit tested.
 * Returns a process exit code.
 */
export async function runCli(
  argv: readonly string[],
  io: CliIO,
  deps: CliDependencies = {},
): Promise<number> {
  const [command, ...rest] = argv;

  if (
    command === undefined ||
    command === "help" ||
    command === "-h" ||
    command === "--help"
  ) {
    io.stdout(USAGE);
    return 0;
  }

  if (command === "version" || command === "-v" || command === "--version") {
    io.stdout(`${PROJECT_NAME} ${PROJECT_VERSION}\n`);
    return 0;
  }

  if (command === "analyze") {
    return runAnalyze(rest, io, deps);
  }

  if (command === "score") {
    return runScore(rest, io, deps);
  }

  if (command === "compare") {
    return runCompare(rest, io, deps);
  }

  if (command === "history") {
    return runHistory(rest, io, deps);
  }

  if (command === "trends") {
    return runTrends(rest, io, deps);
  }

  if (command === "dependencies") {
    return runDependencies(rest, io, deps);
  }

  io.stderr(`Unknown command: ${command}\n\n`);
  io.stderr(USAGE);
  return 1;
}
