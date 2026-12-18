import type {
  FactorScoreDTO,
  RecommendationPriority,
  RecommendationSeverity,
  ScoreRecommendationDTO,
} from "@repopulse/shared";
import type { RepositoryMetrics } from "@repopulse/core";
import { MIN_SCORE_COVERAGE } from "./model";

const PRIORITY_RANK: Readonly<Record<RecommendationPriority, number>> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  informational: 4,
};

function severityFromPriority(priority: RecommendationPriority): RecommendationSeverity {
  if (priority === "critical" || priority === "high") return "high";
  if (priority === "medium") return "medium";
  if (priority === "low") return "low";
  return "info";
}

interface RecommendationInput {
  id: string;
  priority: RecommendationPriority;
  category: string;
  title: string;
  description: string;
  reason: string;
  evidence: readonly string[];
}

function makeRecommendation(
  input: RecommendationInput,
): ScoreRecommendationDTO {
  const evidence = [...input.evidence];
  return {
    id: input.id,
    priority: input.priority,
    category: input.category,
    title: input.title,
    description: input.description,
    reason: input.reason,
    evidence,
    severity: severityFromPriority(input.priority),
    priorityRank: PRIORITY_RANK[input.priority],
    evidenceIds: evidence.map((_, i) => `${input.id}.evidence.${i + 1}`),
  };
}

function factorAvailability(
  factors: readonly FactorScoreDTO[],
  id: FactorScoreDTO["id"],
): boolean {
  return factors.find((factor) => factor.id === id)?.available ?? false;
}

function factorScore(
  factors: readonly FactorScoreDTO[],
  id: FactorScoreDTO["id"],
): number | null {
  const factor = factors.find((entry) => entry.id === id);
  if (factor === undefined || !factor.available) return null;
  return factor.score;
}

function unavailableFactorNames(factors: readonly FactorScoreDTO[]): string[] {
  return factors
    .filter((factor) => !factor.available)
    .map((factor) => factor.name);
}

/**
 * Build deterministic, evidence-backed recommendations from observed metrics.
 *
 * File-based recommendations are only produced when the file tree was
 * collected, so the engine never claims that a file is missing when presence
 * could not be checked.
 */
export function buildRecommendations(
  metrics: RepositoryMetrics,
  factors: readonly FactorScoreDTO[],
  coverage: number,
  supportedWeight: number,
): ScoreRecommendationDTO[] {
  const recommendations: ScoreRecommendationDTO[] = [];
  const { documentation, testing, maintenance, community, commit, window } =
    metrics;
  const treeAvailable = documentation.treeAvailable;

  if (supportedWeight === 0) {
    recommendations.push(
      makeRecommendation({
        id: "model.insufficient-evidence",
        priority: "critical",
        category: "model",
        title: "Insufficient evidence for a reliable health score",
        description:
          "Collect commit history, the file tree, and contributor data before relying on a numeric health score.",
        reason:
          "No scored factor had enough usable evidence, so no overall score was produced.",
        evidence: [
          ...unavailableFactorNames(factors).map(
            (name) => `${name}: unavailable`,
          ),
          ...metrics.warningCodes.map((code) => `Collection warning: ${code}`),
        ],
      }),
    );
  } else if (coverage < MIN_SCORE_COVERAGE) {
    recommendations.push(
      makeRecommendation({
        id: "model.low-coverage",
        priority: "high",
        category: "model",
        title: "Health score coverage is too low to be reliable",
        description:
          "Treat the numeric score as provisional and collect the missing data before comparing this repository with others.",
        reason: `Only ${coverage}% of the model weight had sufficient evidence.`,
        evidence: [
          `Coverage: ${coverage}%`,
          ...unavailableFactorNames(factors).map(
            (name) => `${name}: unavailable`,
          ),
        ],
      }),
    );
  } else if (coverage < 100) {
    recommendations.push(
      makeRecommendation({
        id: "model.partial-coverage",
        priority: "low",
        category: "model",
        title: "Part of the model could not be evaluated",
        description:
          "Review the unavailable factors and the data limitations before treating the score as a complete assessment.",
        reason: `Coverage is ${coverage}%, so the overall score is re-normalized over the available factors.`,
        evidence: [
          `Coverage: ${coverage}%`,
          ...unavailableFactorNames(factors).map(
            (name) => `${name}: unavailable`,
          ),
        ],
      }),
    );
  }

  // Development activity.
  if (!factorAvailability(factors, "developmentActivity")) {
    recommendations.push(
      makeRecommendation({
        id: "activity.data-unavailable",
        priority: "high",
        category: "data",
        title: "Commit history is unavailable",
        description:
          "Development activity could not be scored. Improve collection coverage or retry analysis when commit data is reachable.",
        reason:
          "No usable commit dates were present in the snapshot, so awarding activity points would be unsupported.",
        evidence: metrics.warningCodes.includes("commits_unavailable")
          ? ["Collection warning: commits_unavailable"]
          : ["snapshot.commits contained no usable commit dates"],
      }),
    );
  } else {
    if (commit.recentCommitCount === 0) {
      recommendations.push(
        makeRecommendation({
          id: "activity.no-recent-commits",
          priority: "high",
          category: "activity",
          title: "No recent development activity observed",
          description:
            "Confirm whether the project is intentionally inactive or whether work happens outside the default branch.",
          reason: `No commits were observed in the last ${window.recentWindowDays} days.`,
          evidence: [
            `Newest commit: ${commit.newestCommitDate ?? "unknown"}`,
            `Recent commits (${window.recentWindowDays}d): ${commit.recentCommitCount}`,
            `Collected commits: ${commit.collectedCommitCount}`,
          ],
        }),
      );
    }
    if (commit.activeWeeks === 1 && commit.datedCommitCount > 1) {
      recommendations.push(
        makeRecommendation({
          id: "activity.sparse-consistency",
          priority: "low",
          category: "activity",
          title: "Development appears concentrated in a short period",
          description:
            "Consider documenting the release cadence if activity is intentionally bursty.",
          reason: `All commits inside the consistency window fall in ${commit.activeWeeks} active week(s) of the last ${commit.consistencyWindowWeeks}.`,
          evidence: [
            `Active weeks: ${commit.activeWeeks}/${commit.consistencyWindowWeeks}`,
            `Dated commits: ${commit.datedCommitCount}`,
          ],
        }),
      );
    }
  }

  // Maintenance.
  if (maintenance.disabled === true) {
    recommendations.push(
      makeRecommendation({
        id: "maintenance.disabled",
        priority: "critical",
        category: "maintenance",
        title: "Repository is disabled",
        description:
          "Disabled repositories cannot be used or maintained. Re-enable the repository or document that it is retired.",
        reason: "GitHub reports the repository as disabled.",
        evidence: ["snapshot.repository.disabled: true"],
      }),
    );
  } else if (maintenance.disabled === null) {
    recommendations.push(
      makeRecommendation({
        id: "maintenance.disabled-unknown",
        priority: "low",
        category: "maintenance",
        title: "Enabled status is unknown",
        description:
          "Re-run analysis when repository metadata is available to confirm the repository is enabled.",
        reason: "The snapshot did not include a disabled status.",
        evidence: ["snapshot.repository.disabled: null"],
      }),
    );
  }

  if (!maintenance.hasDefaultBranch) {
    recommendations.push(
      makeRecommendation({
        id: "maintenance.no-default-branch",
        priority: "high",
        category: "maintenance",
        title: "No default branch was reported",
        description:
          "Confirm that the repository has a default branch and that analysis can read it.",
        reason: "A default branch is structural evidence that the project is usable.",
        evidence: ["snapshot.repository.defaultBranch: null or empty"],
      }),
    );
  }

  if (maintenance.stale) {
    recommendations.push(
      makeRecommendation({
        id: "maintenance.stale",
        priority: "high",
        category: "maintenance",
        title: "Repository appears stale",
        description:
          "Either resume maintenance or mark the project as archived so users understand its status.",
        reason: `The last observed push is older than the ${window.staleAfterDays}-day stale threshold.`,
        evidence: [
          `Last push: ${maintenance.pushedAt ?? "unknown"}`,
          `Age: ${maintenance.pushedAgeDays ?? "unknown"} days`,
          `Stale threshold: ${window.staleAfterDays} days`,
        ],
      }),
    );
  }

  if (maintenance.archived) {
    recommendations.push(
      makeRecommendation({
        id: "maintenance.archived",
        priority: "informational",
        category: "maintenance",
        title: "Repository is archived",
        description:
          "Archived status is treated as an intentional freeze; no action is required unless the project is expected to be active.",
        reason: "GitHub reports the repository as archived.",
        evidence: ["snapshot.repository.archived: true"],
      }),
    );
  }

  // Documentation and testing depend on collected tree evidence.
  if (!treeAvailable) {
    recommendations.push(
      makeRecommendation({
        id: "data.tree-unavailable",
        priority: "high",
        category: "data",
        title: "File tree could not be collected",
        description:
          "Documentation and testing factors need file-tree evidence. Retry analysis when the default branch and tree are reachable.",
        reason:
          "Absence of file evidence cannot be interpreted when the tree itself is missing.",
        evidence: metrics.warningCodes.includes("tree_unavailable")
          ? ["Collection warning: tree_unavailable"]
          : ["snapshot.fileTree contained no entries"],
      }),
    );
  } else {
    if (!documentation.readmePresent) {
      recommendations.push(
        makeRecommendation({
          id: "documentation.readme-missing",
          priority: "high",
          category: "documentation",
          title: "README evidence was not found",
          description:
            "Add a root README that explains purpose, installation, and basic usage.",
          reason: "No README file was observed at the repository root.",
          evidence: ["snapshot.indicators.readme.present: false"],
        }),
      );
    }
    if (!documentation.licensePresent) {
      recommendations.push(
        makeRecommendation({
          id: "documentation.license-missing",
          priority: "medium",
          category: "documentation",
          title: "License evidence was not found",
          description:
            "Add a license file so users know the terms under which the project can be used.",
          reason: "No LICENSE or equivalent file was observed at the repository root.",
          evidence: ["snapshot.indicators.license.present: false"],
        }),
      );
    }
    if (documentation.contributionGuides.length === 0) {
      recommendations.push(
        makeRecommendation({
          id: "documentation.contributing-missing",
          priority: "low",
          category: "documentation",
          title: "No contribution guide was found",
          description:
            "Document how to report issues, propose changes, and run the project locally.",
          reason: "No CONTRIBUTING file was observed in the collected tree.",
          evidence: ["CONTRIBUTING*: not observed"],
        }),
      );
    }
    if (documentation.changelogs.length === 0) {
      recommendations.push(
        makeRecommendation({
          id: "documentation.changelog-missing",
          priority: "low",
          category: "documentation",
          title: "No changelog was found",
          description:
            "Record notable changes so users can judge upgrade impact.",
          reason: "No CHANGELOG, HISTORY, or NEWS file was observed.",
          evidence: ["CHANGELOG*/HISTORY*/NEWS*: not observed"],
        }),
      );
    }
    if (documentation.securityPolicies.length === 0) {
      recommendations.push(
        makeRecommendation({
          id: "documentation.security-missing",
          priority: "low",
          category: "documentation",
          title: "No security policy was found",
          description:
            "Add a SECURITY file describing how vulnerabilities should be reported.",
          reason: "No SECURITY file was observed in the collected tree.",
          evidence: ["SECURITY*: not observed"],
        }),
      );
    }
    if (documentation.codeOfConducts.length === 0) {
      recommendations.push(
        makeRecommendation({
          id: "documentation.code-of-conduct-missing",
          priority: "informational",
          category: "documentation",
          title: "No code of conduct was found",
          description:
            "Consider adopting a code of conduct for community participation.",
          reason: "No CODE_OF_CONDUCT file was observed in the collected tree.",
          evidence: ["CODE_OF_CONDUCT*: not observed"],
        }),
      );
    }
    if (documentation.documentationDirectories.length === 0) {
      recommendations.push(
        makeRecommendation({
          id: "documentation.directory-missing",
          priority: "informational",
          category: "documentation",
          title: "No documentation directory was found",
          description:
            "Consider a docs directory for guides that do not belong in the README.",
          reason: "No docs, doc, or documentation directory was observed.",
          evidence: ["docs/: not observed"],
        }),
      );
    }
    if (!documentation.descriptionPresent) {
      recommendations.push(
        makeRecommendation({
          id: "documentation.description-missing",
          priority: "low",
          category: "documentation",
          title: "Repository description is empty",
          description:
            "Set a short GitHub description so the project purpose is visible before opening it.",
          reason: "The snapshot did not contain a repository description.",
          evidence: ["snapshot.repository.description: null or empty"],
        }),
      );
    }
    if (!documentation.homepagePresent) {
      recommendations.push(
        makeRecommendation({
          id: "documentation.homepage-missing",
          priority: "informational",
          category: "documentation",
          title: "No project homepage is set",
          description:
            "Set a homepage when documentation or a demo site exists.",
          reason: "The snapshot did not contain a homepage URL.",
          evidence: ["snapshot.repository.homepage: null or empty"],
        }),
      );
    }

    // Testing and CI evidence.
    if (
      testing.testFiles.length === 0 &&
      testing.testDirectories.length === 0
    ) {
      recommendations.push(
        makeRecommendation({
          id: "testing.no-test-evidence",
          priority: "high",
          category: "testing",
          title: "No test evidence was found",
          description:
            "Add tests with recognisable naming patterns so test evidence can be detected.",
          reason:
            "No test files or test directories were observed in the collected tree.",
          evidence: ["Test files: 0", "Test directories: 0"],
        }),
      );
    } else if (
      testing.testFiles.length === 0 &&
      testing.testDirectories.length > 0
    ) {
      recommendations.push(
        makeRecommendation({
          id: "testing.unrecognized-test-files",
          priority: "medium",
          category: "testing",
          title: "Test files were not recognised inside test directories",
          description:
            "Use common test naming such as *.test.ts, *_test.go, or test_*.py so evidence is detected.",
          reason:
            "Test directories exist, but no file matched the documented test patterns.",
          evidence: testing.testDirectories.map(
            (directory) => `Test directory: ${directory}`,
          ),
        }),
      );
    }

    if (
      testing.githubWorkflows.length === 0 &&
      testing.otherCiFiles.length === 0
    ) {
      recommendations.push(
        makeRecommendation({
          id: "testing.no-ci-evidence",
          priority: "medium",
          category: "testing",
          title: "No CI configuration was detected",
          description:
            "Add a CI workflow that runs the test suite and type checks on each push.",
          reason:
            "No GitHub Actions workflow or common CI configuration file was observed.",
          evidence: ["CI workflows: 0", "Other CI configuration: 0"],
        }),
      );
    }
    if (testing.coverageConfigFiles.length === 0) {
      recommendations.push(
        makeRecommendation({
          id: "testing.no-coverage-config",
          priority: "low",
          category: "testing",
          title: "No coverage configuration was found",
          description:
            "Consider measuring coverage so regressions in tested code are visible.",
          reason:
            "No recognised coverage configuration file was observed in the collected tree.",
          evidence: ["Coverage configuration: 0"],
        }),
      );
    }
    if (testing.lintConfigFiles.length === 0) {
      recommendations.push(
        makeRecommendation({
          id: "testing.no-lint-config",
          priority: "low",
          category: "testing",
          title: "No lint configuration was found",
          description:
            "Add a lint configuration to make style and correctness checks repeatable.",
          reason:
            "No recognised lint configuration file was observed in the collected tree.",
          evidence: ["Lint configuration: 0"],
        }),
      );
    }
    if (testing.typecheckConfigFiles.length === 0) {
      recommendations.push(
        makeRecommendation({
          id: "testing.no-typecheck-config",
          priority: "informational",
          category: "testing",
          title: "No type-check configuration was found",
          description:
            "If the project uses a typed language, commit its type-check configuration.",
          reason:
            "No recognised type-check configuration file was observed in the collected tree.",
          evidence: ["Type-check configuration: 0"],
        }),
      );
    }
  }

  // Developer community.
  if (!community.hasContributorData) {
    recommendations.push(
      makeRecommendation({
        id: "community.data-unavailable",
        priority: "high",
        category: "data",
        title: "Contributor data is unavailable",
        description:
          "Developer community could not be scored. Retry analysis when contributor data is reachable.",
        reason:
          "Popularity fields alone are not enough to evaluate the developer community.",
        evidence: metrics.warningCodes.includes("contributors_unavailable")
          ? ["Collection warning: contributors_unavailable"]
          : ["snapshot.contributors was empty"],
      }),
    );
  } else {
    if (community.contributorCount < 3) {
      recommendations.push(
        makeRecommendation({
          id: "community.limited-contributors",
          priority: "medium",
          category: "community",
          title: "Limited contributor evidence",
          description:
            "Document how new contributors can participate and consider good-first-issue labels.",
          reason: `Only ${community.contributorCount} distinct contributor(s) were observed.`,
          evidence: [`Contributors observed: ${community.contributorCount}`],
        }),
      );
    }
    if (
      community.topContributorShare !== null &&
      community.topContributorShare > 0.7
    ) {
      recommendations.push(
        makeRecommendation({
          id: "community.concentration",
          priority: "low",
          category: "community",
          title: "Contribution is concentrated in one account",
          description:
            "Spread review and maintenance responsibilities to reduce key-person risk.",
          reason: `The top contributor accounts for ${Math.round(community.topContributorShare * 100)}% of collected contributions.`,
          evidence: [
            `Top contributor share: ${community.topContributorShare}`,
            `Contributors observed: ${community.contributorCount}`,
          ],
        }),
      );
    }
    if (community.truncated) {
      recommendations.push(
        makeRecommendation({
          id: "community.truncated",
          priority: "informational",
          category: "community",
          title: "Contributor data is truncated",
          description:
            "Contributor breadth and distribution are lower bounds because collection stopped at the configured limit.",
          reason: "The snapshot reports a contributors_truncated warning.",
          evidence: ["Collection warning: contributors_truncated"],
        }),
      );
    }
    const communityScore = factorScore(factors, "developerCommunity");
    if (
      community.stars !== null &&
      community.stars >= 1000 &&
      communityScore !== null &&
      communityScore < 60
    ) {
      recommendations.push(
        makeRecommendation({
          id: "community.popularity-not-quality",
          priority: "informational",
          category: "community",
          title: "Popularity does not replace community evidence",
          description:
            "High stars can coexist with a small or concentrated contributor base; review participation separately.",
          reason:
            "The popularity signal is high while the community factor remains weak.",
          evidence: [
            `Stars: ${community.stars}`,
            `Community factor score: ${communityScore}`,
          ],
        }),
      );
    }
  }

  return recommendations.sort((a, b) => {
    const priorityDelta =
      PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    if (priorityDelta !== 0) return priorityDelta;
    const catDelta = a.category.localeCompare(b.category);
    if (catDelta !== 0) return catDelta;
    return a.id.localeCompare(b.id);
  });
}
