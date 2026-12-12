import { writeFile as fsWriteFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  HISTORY_MAX_LIMIT,
  PROJECT_NAME,
  PROJECT_VERSION,
  redactSecrets,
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
import { createHistoryStore, defaultHistoryDirectory } from "@repopulse/history";

export type CliIO = {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
};

export type WriteFlag = "wx" | "w";

export interface CliDependencies {
  analyze?: (ref: RepositoryRef) => Promise<RepositorySnapshotDTO>;
  score?: (ref: RepositoryRef) => Promise<RepositoryIntelligenceReportDTO>;
  compare?: (repositories: readonly string[]) => Promise<RepositoryComparisonDTO>;
  history?: (
    fullName: string,
    query: RepositoryHistoryQueryDTO,
  ) => Promise<RepositoryHistoryResponseDTO>;
  writeFile?: (path: string, content: string, flag: WriteFlag) => Promise<void>;
  cwd?: string;
  env?: Readonly<Record<string, string | undefined>>;
}

type EnvRecord = Readonly<Record<string, string | undefined>>;

const USAGE = `Usage: repopulse <command> [options]

Commands:
  analyze <owner/repository>   Collect and print a repository snapshot
  score <owner/repository>     Score repository health and print a report
  compare <owner/repo> <owner/repo> [...]
                               Compare 2-5 repositories with the same model
  history <owner/repository>   Show stored score history for a repository
  help                         Show this help text
  version                      Print the RepoPulse version

Analyze and score options:
  --json                       Print the result as JSON
  --output <path>              Save the JSON report (refuses to overwrite)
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

Examples:
  repopulse analyze owner/repository
  repopulse analyze https://github.com/owner/repository --json
  repopulse score owner/repository
  repopulse score owner/repository --output report.json
  repopulse compare colinhacks/zod facebook/react
  repopulse history colinhacks/zod --limit 20
`;

const ANALYZE_USAGE =
  "Usage: repopulse analyze <owner/repository> [--json] [--output <path>] [--force]";

const SCORE_USAGE =
  "Usage: repopulse score <owner/repository> [--json] [--output <path>] [--force]";

const COMPARE_USAGE =
  "Usage: repopulse compare <owner/repository> <owner/repository> [more...] [--json] [--output <path>] [--force]";

const HISTORY_USAGE =
  "Usage: repopulse history <owner/repository> [--json] [--limit <n>] [--from <ISO date>] [--to <ISO date>] [--output <path>] [--force]";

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
  return redactSecrets(raw, [env.GITHUB_TOKEN]);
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

  io.stderr(`Unknown command: ${command}\n\n`);
  io.stderr(USAGE);
  return 1;
}
