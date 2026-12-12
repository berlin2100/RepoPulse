import type {
  FactorScoreDTO,
  ScoreEvidenceStatus,
} from "@repopulse/shared";
import type {
  DocumentationMetrics,
  RepositoryMetrics,
  TestingMetrics,
} from "@repopulse/core";
import { roundTwo } from "@repopulse/core";
import {
  buildFactor,
  combineComponents,
  decayScore,
  makeEvidence,
  scoreValue,
  TRUNCATED_DATA_CONFIDENCE,
  type ScoredComponent,
} from "./model";

const ACTIVITY_RECENCY_POINTS = [
  [30, 100],
  [90, 60],
  [365, 20],
  [730, 0],
] as const;

const ACTIVITY_TARGET_RECENT_COMMITS = 8;

const MAINTENANCE_PUSH_POINTS = [
  [30, 100],
  [90, 80],
  [180, 55],
  [365, 25],
  [730, 0],
] as const;

const MAINTENANCE_UPDATE_POINTS = [
  [30, 100],
  [90, 85],
  [180, 65],
  [365, 35],
  [730, 0],
] as const;

const COMMUNITY_TARGET_CONTRIBUTORS = 10;
const COMMUNITY_TARGET_ACTIVE_CONTRIBUTORS = 3;
const POPULARITY_STAR_TARGET = 10_000;
const POPULARITY_FORK_TARGET = 1_000;

function evidenceStatus(
  score: number | null,
  missing: ScoreEvidenceStatus = "unavailable",
): ScoreEvidenceStatus {
  return score === null ? missing : "present";
}

export function scoreDevelopmentActivity(
  metrics: RepositoryMetrics,
): FactorScoreDTO {
  const { commit, window } = metrics;

  const recency = decayScore(
    commit.newestCommitAgeDays,
    ACTIVITY_RECENCY_POINTS,
  );
  const frequency =
    commit.datedCommitCount === 0
      ? null
      : scoreValue(
          (commit.recentCommitCount / ACTIVITY_TARGET_RECENT_COMMITS) * 100,
        );
  const consistency =
    commit.consistencyWindowWeeks === 0
      ? null
      : scoreValue(
          (commit.activeWeeks / commit.consistencyWindowWeeks) * 100,
        );

  const components: ScoredComponent[] = [
    {
      weight: 40,
      score: recency,
      evidence: makeEvidence({
        id: "activity.commit-recency",
        label: "Commit recency",
        source: "snapshot.commits[].date",
        status: evidenceStatus(recency),
        weight: 40,
        value: commit.newestCommitAgeDays,
        explanation:
          "Piecewise decay applied to the age of the newest observed commit: 30 days = 100, 90 days = 60, 365 days = 20, 730+ days = 0.",
      }),
    },
    {
      weight: 35,
      score: frequency,
      evidence: makeEvidence({
        id: "activity.recent-frequency",
        label: "Recent commit frequency",
        source: `snapshot.commits[].date (last ${window.recentWindowDays} days)`,
        status: evidenceStatus(frequency),
        weight: 35,
        value: commit.recentCommitCount,
        explanation: `Commit count inside the ${window.recentWindowDays}-day window, scaled against a documented target of ${ACTIVITY_TARGET_RECENT_COMMITS} and capped at 100.`,
      }),
    },
    {
      weight: 25,
      score: consistency,
      evidence: makeEvidence({
        id: "activity.consistency",
        label: "Commit consistency",
        source: `snapshot.commits[].date (last ${window.consistencyWindowDays} days)`,
        status: evidenceStatus(consistency),
        weight: 25,
        value: commit.activeWeeks,
        explanation: `Distinct active weeks in the last ${window.consistencyWindowDays} days divided by ${commit.consistencyWindowWeeks} available weeks.`,
      }),
    },
  ];

  const combined = combineComponents(components);
  const historyCoverage = commit.truncated
    ? TRUNCATED_DATA_CONFIDENCE
    : commit.datedCommitCount >= 2
      ? 1
      : 0.8;
  const confidence =
    combined.availability * historyCoverage * 100;

  const strengths: string[] = [];
  const weaknesses: string[] = [];

  if (commit.hasCommitData) {
    if (
      commit.newestCommitAgeDays !== null &&
      commit.newestCommitAgeDays <= window.recentWindowDays
    ) {
      strengths.push(
        `A commit was observed ${commit.newestCommitAgeDays} days before analysis.`,
      );
    }
    if (commit.activeWeeks >= Math.ceil(commit.consistencyWindowWeeks / 2)) {
      strengths.push(
        `Activity appeared in ${commit.activeWeeks} of the last ${commit.consistencyWindowWeeks} weeks.`,
      );
    }
    if (commit.recentCommitCount === 0) {
      weaknesses.push(
        `No commits were observed in the last ${window.recentWindowDays} days.`,
      );
    }
    if (
      commit.newestCommitAgeDays !== null &&
      commit.newestCommitAgeDays > window.midWindowDays
    ) {
      weaknesses.push(
        `The newest commit is ${commit.newestCommitAgeDays} days old.`,
      );
    }
    if (commit.activeWeeks === 1 && commit.datedCommitCount > 1) {
      weaknesses.push(
        "Observed activity is concentrated in a single week within the consistency window.",
      );
    }
    if (commit.truncated) {
      weaknesses.push(
        "The collected commit history is truncated, so confidence is reduced.",
      );
    }
  }

  const explanation = commit.hasCommitData
    ? `Scores the available commit set from recency (40%), recent frequency (35%), and consistency (25%). History coverage adjusts confidence only, never awarded points. ${commit.datedCommitCount} dated commit(s) were available.`
    : "No usable commit dates were collected, so development activity is marked unavailable rather than scored as zero.";

  return buildFactor({
    id: "developmentActivity",
    components,
    confidence,
    strengths,
    weaknesses,
    explanation,
  });
}

export function scoreMaintenance(
  metrics: RepositoryMetrics,
): FactorScoreDTO {
  const { maintenance, window } = metrics;

  const pushRecency = maintenance.archived
    ? null
    : decayScore(maintenance.pushedAgeDays, MAINTENANCE_PUSH_POINTS);
  const updateRecency = maintenance.archived
    ? null
    : decayScore(maintenance.updatedAgeDays, MAINTENANCE_UPDATE_POINTS);
  const branchScore = maintenance.hasDefaultBranch ? 100 : 0;
  const disabledScore =
    maintenance.disabled === null ? null : maintenance.disabled ? 0 : 100;

  const components: ScoredComponent[] = [
    {
      weight: 40,
      score: pushRecency,
      evidence: makeEvidence({
        id: "maintenance.push-recency",
        label: "Last push recency",
        source: "snapshot.repository.pushedAt",
        status: maintenance.archived
          ? "informational"
          : evidenceStatus(pushRecency),
        weight: 40,
        value: maintenance.pushedAgeDays,
        explanation: maintenance.archived
          ? "Skipped for archived repositories because inactivity is treated as intentional."
          : "Decay applied to the last push date: 30 days = 100, 90 = 80, 180 = 55, 365 = 25, 730+ = 0.",
      }),
    },
    {
      weight: 20,
      score: updateRecency,
      evidence: makeEvidence({
        id: "maintenance.update-recency",
        label: "Last update recency",
        source: "snapshot.repository.updatedAt",
        status: maintenance.archived
          ? "informational"
          : evidenceStatus(updateRecency),
        weight: 20,
        value: maintenance.updatedAgeDays,
        explanation: maintenance.archived
          ? "Skipped for archived repositories because inactivity is treated as intentional."
          : "Decay applied to the last metadata update: 30 days = 100, 90 = 85, 180 = 65, 365 = 35, 730+ = 0.",
      }),
    },
    {
      weight: 20,
      score: branchScore,
      evidence: makeEvidence({
        id: "maintenance.default-branch",
        label: "Default branch available",
        source: "snapshot.repository.defaultBranch",
        status: maintenance.hasDefaultBranch ? "present" : "missing",
        weight: 20,
        value: maintenance.hasDefaultBranch,
        explanation:
          "A default branch is structural evidence that the repository is usable.",
      }),
    },
    {
      weight: 20,
      score: disabledScore,
      evidence: makeEvidence({
        id: "maintenance.disabled-status",
        label: "Disabled status",
        source: "snapshot.repository.disabled",
        status:
          maintenance.disabled === null
            ? "unavailable"
            : maintenance.disabled
              ? "missing"
              : "present",
        weight: 20,
        value: maintenance.disabled,
        explanation:
          "A disabled repository cannot be considered maintainable. Unknown status is left unavailable.",
      }),
    },
  ];

  const combined = combineComponents(components);
  const confidence = maintenance.archived
    ? maintenance.hasDefaultBranch && maintenance.disabled !== null
      ? 100
      : 60
    : combined.availability * 100;

  const strengths: string[] = [];
  const weaknesses: string[] = [];

  if (maintenance.archived) {
    strengths.push(
      "The repository is archived; inactivity is treated as an intentional freeze rather than abandonment.",
    );
  } else if (
    maintenance.pushedAgeDays !== null &&
    maintenance.pushedAgeDays <= window.recentWindowDays
  ) {
    strengths.push(
      `The repository was pushed ${maintenance.pushedAgeDays} days before analysis.`,
    );
  }

  if (maintenance.hasDefaultBranch) {
    strengths.push("A default branch is present.");
  } else {
    weaknesses.push("No default branch was reported.");
  }

  if (maintenance.disabled === true) {
    weaknesses.push("The repository is marked disabled.");
  } else if (maintenance.disabled === null) {
    weaknesses.push("The disabled status is unknown.");
  }

  if (maintenance.stale && maintenance.pushedAgeDays !== null) {
    weaknesses.push(
      `No push was observed for ${maintenance.pushedAgeDays} days (stale after ${window.staleAfterDays}).`,
    );
  }

  const explanation = maintenance.archived
    ? "The repository is archived, so recency components are skipped and maintenance is scored from structural status only. An archived repository is not automatically defective."
    : "Scores last push recency (40%), last update recency (20%), default branch availability (20%), and enabled status (20%). Missing timestamps lower confidence instead of awarding points.";

  return buildFactor({
    id: "maintenance",
    components,
    confidence,
    strengths,
    weaknesses,
    explanation,
  });
}

interface DocumentationSignal {
  id: string;
  label: string;
  weight: number;
  present: boolean;
  path: string | null;
  source: string;
}

function documentationSignals(
  documentation: DocumentationMetrics,
): DocumentationSignal[] {
  const first = (values: readonly string[]): string | null =>
    values.length > 0 ? (values[0] ?? null) : null;

  return [
    {
      id: "documentation.readme",
      label: "README",
      weight: 25,
      present: documentation.readmePresent,
      path: first(documentation.readmeFiles),
      source: "snapshot.indicators.readme",
    },
    {
      id: "documentation.license",
      label: "License",
      weight: 20,
      present: documentation.licensePresent,
      path: first(documentation.licenseFiles),
      source: "snapshot.indicators.license",
    },
    {
      id: "documentation.contributing",
      label: "Contribution guide",
      weight: 10,
      present: documentation.contributionGuides.length > 0,
      path: first(documentation.contributionGuides),
      source: "snapshot.fileTree",
    },
    {
      id: "documentation.changelog",
      label: "Changelog",
      weight: 10,
      present: documentation.changelogs.length > 0,
      path: first(documentation.changelogs),
      source: "snapshot.fileTree",
    },
    {
      id: "documentation.security",
      label: "Security policy",
      weight: 5,
      present: documentation.securityPolicies.length > 0,
      path: first(documentation.securityPolicies),
      source: "snapshot.fileTree",
    },
    {
      id: "documentation.code-of-conduct",
      label: "Code of conduct",
      weight: 5,
      present: documentation.codeOfConducts.length > 0,
      path: first(documentation.codeOfConducts),
      source: "snapshot.fileTree",
    },
    {
      id: "documentation.directory",
      label: "Documentation directory",
      weight: 10,
      present: documentation.documentationDirectories.length > 0,
      path: first(documentation.documentationDirectories),
      source: "snapshot.fileTree",
    },
    {
      id: "documentation.description",
      label: "Repository description",
      weight: 10,
      present: documentation.descriptionPresent,
      path: null,
      source: "snapshot.repository.description",
    },
    {
      id: "documentation.homepage",
      label: "Homepage",
      weight: 5,
      present: documentation.homepagePresent,
      path: null,
      source: "snapshot.repository.homepage",
    },
  ];
}

export function scoreDocumentation(
  metrics: RepositoryMetrics,
): FactorScoreDTO {
  const { documentation } = metrics;
  const signals = documentationSignals(documentation);

  const components: ScoredComponent[] = signals.map((signal) => {
    // File-based signals require a collected tree. Description and homepage
    // come from repository metadata and remain available without a tree.
    const treeBacked = !signal.id.startsWith("documentation.description") &&
      !signal.id.startsWith("documentation.homepage");
    const score =
      treeBacked && !documentation.treeAvailable
        ? null
        : signal.present
          ? 100
          : 0;
    const status: ScoreEvidenceStatus =
      score === null
        ? "unavailable"
        : signal.present
          ? "present"
          : "missing";

    return {
      weight: signal.weight,
      score,
      evidence: makeEvidence({
        id: signal.id,
        label: signal.label,
        source: signal.source,
        status,
        weight: signal.weight,
        value: signal.path ?? signal.present,
        explanation:
          score === null
            ? "The file tree was unavailable, so this signal could not be observed."
            : signal.present
              ? `${signal.label} evidence was found in the collected data.`
              : `${signal.label} evidence was not found in the collected data. A missing path is not proof that it does not exist elsewhere.`,
      }),
    };
  });

  const combined = combineComponents(components);
  const confidence =
    combined.availability *
    (documentation.treeTruncated ? TRUNCATED_DATA_CONFIDENCE : 1) *
    100;

  const strengths: string[] = [];
  const weaknesses: string[] = [];
  const present = signals.filter((signal) => signal.present);
  const missing = signals.filter(
    (signal) =>
      !signal.present &&
      (documentation.treeAvailable ||
        signal.id === "documentation.description" ||
        signal.id === "documentation.homepage"),
  );

  for (const signal of present) {
    strengths.push(
      signal.path === null
        ? `${signal.label} is present.`
        : `${signal.label} evidence found: ${signal.path}.`,
    );
  }
  for (const signal of missing) {
    weaknesses.push(`${signal.label} evidence was not found.`);
  }
  if (!documentation.treeAvailable) {
    weaknesses.push(
      "The file tree was unavailable, so file-based documentation signals could not be evaluated.",
    );
  }
  if (documentation.treeTruncated) {
    weaknesses.push(
      "The file tree was truncated, so some documentation paths may be missing from the evidence.",
    );
  }

  const explanation = documentation.treeAvailable
    ? "Documentation is scored from observed root files, documentation directories, and repository metadata. Missing paths mean evidence was not found, not that the files cannot exist elsewhere."
    : "The file tree was unavailable, so file-based documentation evidence is missing. Only repository description and homepage could be observed, which is below the availability threshold.";

  return buildFactor({
    id: "documentation",
    components,
    confidence,
    strengths,
    weaknesses,
    explanation,
  });
}

interface TestingSignal {
  id: string;
  label: string;
  weight: number;
  score: number | null;
  status: ScoreEvidenceStatus;
  value: string | number | boolean | null;
  explanation: string;
}

function testingSignals(testing: TestingMetrics): TestingSignal[] {
  const gated = testing.treeAvailable;
  const binary = (
    present: boolean,
  ): { score: number | null; status: ScoreEvidenceStatus } =>
    gated
      ? { score: present ? 100 : 0, status: present ? "present" : "missing" }
      : { score: null, status: "unavailable" };

  const testEvidence: TestingSignal = gated
    ? testing.testFiles.length > 0
      ? {
          id: "testing.test-files",
          label: "Test files or directories",
          weight: 30,
          score: 100,
          status: "present",
          value: testing.testFiles[0] ?? null,
          explanation: `${testing.testFiles.length} test file(s) matched documented naming patterns. Evidence of tests is not evidence that they pass.`,
        }
      : testing.testDirectories.length > 0
        ? {
            id: "testing.test-files",
            label: "Test files or directories",
            weight: 30,
            score: 60,
            status: "partial",
            value: testing.testDirectories[0] ?? null,
            explanation:
              "Test directories were reported but no test files matched the naming patterns. Partial credit reflects incomplete evidence.",
          }
        : {
            id: "testing.test-files",
            label: "Test files or directories",
            weight: 30,
            score: 0,
            status: "missing",
            value: null,
            explanation:
              "No test files or test directories were observed in the collected data.",
          }
    : {
        id: "testing.test-files",
        label: "Test files or directories",
        weight: 30,
        score: null,
        status: "unavailable",
        value: null,
        explanation: "The file tree was unavailable, so test evidence could not be observed.",
      };

  const testConfig = binary(testing.testConfigFiles.length > 0);
  const githubActions = binary(testing.githubWorkflows.length > 0);
  const otherCi = binary(testing.otherCiFiles.length > 0);
  const coverage = binary(testing.coverageConfigFiles.length > 0);
  const lint = binary(testing.lintConfigFiles.length > 0);
  const typecheck = binary(testing.typecheckConfigFiles.length > 0);

  return [
    testEvidence,
    {
      id: "testing.test-config",
      label: "Test configuration",
      weight: 10,
      score: testConfig.score,
      status: testConfig.status,
      value: testing.testConfigFiles[0] ?? null,
      explanation: "Recognised test configuration files were checked in the collected tree.",
    },
    {
      id: "testing.github-actions",
      label: "GitHub Actions workflow",
      weight: 25,
      score: githubActions.score,
      status: githubActions.status,
      value: testing.githubWorkflows[0] ?? null,
      explanation: "Workflow presence is evidence of CI configuration, not proof that CI passes.",
    },
    {
      id: "testing.other-ci",
      label: "Other CI configuration",
      weight: 10,
      score: otherCi.score,
      status: otherCi.status,
      value: testing.otherCiFiles[0] ?? null,
      explanation:
        "Common non-GitHub CI configuration files (GitLab, CircleCI, Travis, and similar).",
    },
    {
      id: "testing.coverage",
      label: "Coverage configuration",
      weight: 10,
      score: coverage.score,
      status: coverage.status,
      value: testing.coverageConfigFiles[0] ?? null,
      explanation:
        "Coverage tooling configuration was checked. It does not prove coverage thresholds are met.",
    },
    {
      id: "testing.lint",
      label: "Lint configuration",
      weight: 8,
      score: lint.score,
      status: lint.status,
      value: testing.lintConfigFiles[0] ?? null,
      explanation: "A lint configuration file was checked in the collected tree.",
    },
    {
      id: "testing.typecheck",
      label: "Type-check configuration",
      weight: 7,
      score: typecheck.score,
      status: typecheck.status,
      value: testing.typecheckConfigFiles[0] ?? null,
      explanation:
        "A type-check configuration file (for example tsconfig or mypy) was checked in the collected tree.",
    },
  ];
}

export function scoreTestingAndCi(
  metrics: RepositoryMetrics,
): FactorScoreDTO {
  const { testing } = metrics;
  const signals = testingSignals(testing);

  const components: ScoredComponent[] = signals.map((signal) => ({
    weight: signal.weight,
    score: signal.score,
    evidence: makeEvidence({
      id: signal.id,
      label: signal.label,
      source: "snapshot.fileTree / snapshot.indicators",
      status: signal.status,
      weight: signal.weight,
      value: signal.value,
      explanation: signal.explanation,
    }),
  }));

  const combined = combineComponents(components);
  const confidence =
    combined.availability *
    (testing.treeTruncated ? TRUNCATED_DATA_CONFIDENCE : 1) *
    100;

  const strengths: string[] = [];
  const weaknesses: string[] = [];

  if (testing.testFiles.length > 0) {
    strengths.push(
      `Test file evidence found (${testing.testFiles.length} matching file(s)).`,
    );
  } else if (testing.testDirectories.length > 0) {
    strengths.push(
      `Test directory evidence found (${testing.testDirectories.length}).`,
    );
  } else if (testing.treeAvailable) {
    weaknesses.push("No test file or test directory evidence was found.");
  }

  if (testing.githubWorkflows.length > 0) {
    strengths.push(
      `GitHub Actions workflow evidence found (${testing.githubWorkflows.length}).`,
    );
  } else if (testing.treeAvailable) {
    weaknesses.push("No GitHub Actions workflow was found.");
  }

  if (testing.otherCiFiles.length === 0 && testing.treeAvailable) {
    weaknesses.push("No alternative CI configuration was found.");
  }
  if (testing.coverageConfigFiles.length === 0 && testing.treeAvailable) {
    weaknesses.push("No coverage configuration was found.");
  }
  if (testing.lintConfigFiles.length === 0 && testing.treeAvailable) {
    weaknesses.push("No lint configuration was found.");
  }
  if (testing.typecheckConfigFiles.length === 0 && testing.treeAvailable) {
    weaknesses.push("No type-check configuration was found.");
  }
  if (!testing.treeAvailable) {
    weaknesses.push(
      "The file tree was unavailable, so testing and CI evidence could not be evaluated.",
    );
  }
  if (testing.treeTruncated) {
    weaknesses.push(
      "The file tree was truncated, so some testing or CI evidence may be absent.",
    );
  }

  const explanation = testing.treeAvailable
    ? "Scores observed test files or directories, test configuration, GitHub Actions, other CI, coverage, lint, and type-check evidence. It describes evidence availability only; it does not claim tests or CI succeed."
    : "The file tree was unavailable, so no testing or CI evidence could be observed and the factor is marked unavailable.";

  return buildFactor({
    id: "testingAndCi",
    components,
    confidence,
    strengths,
    weaknesses,
    explanation,
  });
}

export function scoreDeveloperCommunity(
  metrics: RepositoryMetrics,
): FactorScoreDTO {
  const { community } = metrics;

  const breadthScore =
    community.contributorCount === 0
      ? null
      : scoreValue(
          (community.contributorCount / COMMUNITY_TARGET_CONTRIBUTORS) * 100,
        );
  const distributionScore =
    community.topContributorShare === null
      ? null
      : scoreValue(
          ((1 - community.topContributorShare) / 0.8) * 100,
        );
  const participationScore =
    community.contributorCount === 0
      ? null
      : scoreValue(
          (community.activeContributors /
            COMMUNITY_TARGET_ACTIVE_CONTRIBUTORS) *
            100,
        );

  const starScore =
    community.stars === null || community.stars < 0
      ? null
      : scoreValue(
          (Math.log10(community.stars + 1) /
            Math.log10(POPULARITY_STAR_TARGET + 1)) *
            100,
        );
  const forkScore =
    community.forks === null || community.forks < 0
      ? null
      : scoreValue(
          (Math.log10(community.forks + 1) /
            Math.log10(POPULARITY_FORK_TARGET + 1)) *
            100,
        );

  let popularityScore: number | null = null;
  if (starScore !== null && forkScore !== null) {
    popularityScore = roundTwo(starScore * 0.7 + forkScore * 0.3);
  } else if (starScore !== null) {
    popularityScore = starScore;
  } else if (forkScore !== null) {
    popularityScore = forkScore;
  }

  const components: ScoredComponent[] = [
    {
      weight: 35,
      score: breadthScore,
      evidence: makeEvidence({
        id: "community.contributor-breadth",
        label: "Contributor breadth",
        source: "snapshot.contributors",
        status: evidenceStatus(breadthScore),
        weight: 35,
        value: community.contributorCount,
        explanation: `Distinct contributors scaled against a documented target of ${COMMUNITY_TARGET_CONTRIBUTORS} and capped at 100.`,
      }),
    },
    {
      weight: 30,
      score: distributionScore,
      evidence: makeEvidence({
        id: "community.contributor-distribution",
        label: "Contributor distribution",
        source: "snapshot.contributors[].contributions",
        status: evidenceStatus(distributionScore),
        weight: 30,
        value: community.topContributorShare,
        explanation:
          "Measures concentration by the top contributor's share of collected contributions. A share of 20% or less scores 100; a single contributor scores 0.",
      }),
    },
    {
      weight: 15,
      score: participationScore,
      evidence: makeEvidence({
        id: "community.active-contributors",
        label: "Active contributors",
        source: "snapshot.contributors[].contributions",
        status: evidenceStatus(participationScore),
        weight: 15,
        value: community.activeContributors,
        explanation: `Contributors with at least 5 collected contributions, scaled against a target of ${COMMUNITY_TARGET_ACTIVE_CONTRIBUTORS}.`,
      }),
    },
    {
      weight: 20,
      score: popularityScore,
      evidence: makeEvidence({
        id: "community.popularity",
        label: "Popularity signal",
        source: "snapshot.repository.stargazersCount / forksCount",
        status: evidenceStatus(popularityScore),
        weight: 20,
        value: community.stars,
        explanation:
          "Log-scaled stars (70%) and forks (30%), capped at 20% of this factor and therefore 3% of the overall model. Popularity is reported but never treated as proof of quality.",
      }),
    },
  ];

  const combined = combineComponents(components);
  const confidence =
    combined.availability *
    (community.truncated ? TRUNCATED_DATA_CONFIDENCE : 1) *
    100;

  const strengths: string[] = [];
  const weaknesses: string[] = [];

  if (community.contributorCount >= 5) {
    strengths.push(
      `${community.contributorCount} distinct contributors were observed.`,
    );
  }
  if (
    community.topContributorShare !== null &&
    community.topContributorShare <= 0.5
  ) {
    strengths.push(
      "Contribution share is not dominated by a single account.",
    );
  }
  if (community.activeContributors >= 2) {
    strengths.push(
      `${community.activeContributors} contributors have repeated contributions.`,
    );
  }

  if (community.contributorCount === 0) {
    weaknesses.push(
      "No contributor records were collected, so community evidence is unavailable.",
    );
  } else if (community.contributorCount < 3) {
    weaknesses.push(
      `Only ${community.contributorCount} contributor(s) were observed.`,
    );
  }
  if (
    community.topContributorShare !== null &&
    community.topContributorShare > 0.7
  ) {
    weaknesses.push(
      "A single contributor accounts for more than 70% of collected contributions.",
    );
  }
  if (community.activeContributors === 0 && community.contributorCount > 0) {
    weaknesses.push(
      "No contributor has five or more collected contributions.",
    );
  }
  if (community.truncated) {
    weaknesses.push(
      "The contributor list is truncated, so breadth and distribution are lower bounds.",
    );
  }

  const explanation = community.hasContributorData
    ? "Scores contributor breadth (35%), distribution (30%), repeated participation (15%), and popularity (20%). Popularity contributes at most 20% of this factor (3% of the overall model) to keep reach separate from software quality."
    : "No contributor data was collected. Popularity alone is not sufficient evidence, so developer community is marked unavailable.";

  return buildFactor({
    id: "developerCommunity",
    components,
    confidence,
    strengths,
    weaknesses,
    explanation,
  });
}

/** Score all five factors in canonical order. */
export function scoreFactors(
  metrics: RepositoryMetrics,
): FactorScoreDTO[] {
  return [
    scoreDevelopmentActivity(metrics),
    scoreMaintenance(metrics),
    scoreDocumentation(metrics),
    scoreTestingAndCi(metrics),
    scoreDeveloperCommunity(metrics),
  ];
}
