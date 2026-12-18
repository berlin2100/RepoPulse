/**
 * Repository risk assessment (Phase 5.1).
 *
 * Conservative, deterministic rules derived only from existing snapshot/metrics.
 * Missing/unavailable data yields cautious outcomes (often "unknown") rather
 * than inflated severity.
 */

import type {
  RepositoryRiskAssessmentDTO,
  RepositoryRiskItemDTO,
  ScoreEvidenceDTO,
} from "@repopulse/shared";
import type { RepositoryMetrics } from "@repopulse/core";

function ev(
  id: string,
  label: string,
  source: string,
  status: "present" | "missing" | "unavailable" | "informational",
  weight: number,
  value: string | number | boolean | null,
  explanation: string,
): ScoreEvidenceDTO {
  return { id, label, source, status, weight, value, explanation };
}

function clampConfidence(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n * 100) / 100));
}

export function buildRepositoryRiskAssessment(
  metrics: RepositoryMetrics,
  generatedAt: string,
): RepositoryRiskAssessmentDTO {
  const risks: RepositoryRiskItemDTO[] = [];
  const warnings: string[] = [];

  // --- maintenanceRisk ---
  {
    const m = metrics.maintenance;
    const evidence: ScoreEvidenceDTO[] = [];
    let level: "low" | "moderate" | "high" | "unknown" = "unknown";
    let inferred = false;
    let dataAvailability: "sufficient" | "partial" | "unavailable" = "partial";
    const rationale: string[] = [];

    evidence.push(
      ev(
        "risk.maintenance.archived",
        "Archived flag",
        "repository metadata",
        m.archived ? "present" : "informational",
        1,
        m.archived,
        m.archived
          ? "Repository is marked archived."
          : "Repository is not marked archived (or status not indicated as archived).",
      ),
    );
    evidence.push(
      ev(
        "risk.maintenance.disabled",
        "Disabled flag",
        "repository metadata",
        m.disabled === true ? "present" : "informational",
        1,
        m.disabled,
        m.disabled === true
          ? "Repository is marked disabled."
          : "Repository is not marked disabled (or status unknown).",
      ),
    );

    const stale = m.stale;
    if (stale) {
      level = "high";
      rationale.push(
        "Repository is considered stale based on configured thresholds and available timestamps.",
      );
    } else if (m.pushedAgeDays !== null && m.pushedAgeDays > 365) {
      level = "moderate";
      rationale.push(
        "Last push is older than one year; maintenance attention may be reduced (interpreted conservatively).",
      );
    } else if (m.pushedAgeDays !== null && m.pushedAgeDays <= 90) {
      level = "low";
      rationale.push("Recent push activity suggests lower apparent maintenance risk from recency alone.");
    } else {
      level = "unknown";
      rationale.push(
        "Push recency is not sufficient to classify maintenance risk confidently; marked unknown.",
      );
    }

    if (m.archived || m.disabled === true) {
      level = "high";
      rationale.push("Archived/disabled status elevates maintenance risk to high.");
    }

    if (m.pushedAgeDays === null && m.updatedAgeDays === null) {
      dataAvailability = "partial";
      inferred = true;
      rationale.push(
        "Key timestamp fields were missing; assessment relies on partial signals and is treated cautiously.",
      );
    } else {
      dataAvailability = "sufficient";
    }

    risks.push({
      id: "maintenanceRisk",
      category: "maintenanceRisk",
      level,
      title: "Maintenance risk",
      rationale,
      evidence,
      confidence: clampConfidence(dataAvailability === "partial" ? 55 : 75),
      dataAvailability,
      inferred,
    });
  }

  // --- activityRisk ---
  {
    const c = metrics.commit;
    const evidence: ScoreEvidenceDTO[] = [];
    let level: "low" | "moderate" | "high" | "unknown" = "unknown";
    let inferred = false;

    if (!c.hasCommitData) {
      evidence.push(
        ev(
          "risk.activity.available",
          "Commit activity data",
          "commit metrics",
          "unavailable",
          1,
          false,
          "Commit activity metrics are unavailable.",
        ),
      );
      risks.push({
        id: "activityRisk",
        category: "activityRisk",
        level: "unknown",
        title: "Development inactivity risk",
        rationale: [
          "Commit activity data is unavailable; inactivity risk cannot be determined and is set to unknown.",
        ],
        evidence,
        confidence: 20,
        dataAvailability: "unavailable",
        inferred: false,
      });
    } else {
      const recency = c.newestCommitAgeDays;
      evidence.push(
        ev(
          "risk.activity.recency",
          "Most recent commit age (days)",
          "commit metrics",
          "present",
          1,
          recency,
          "Age of the newest collected commit in the observation window context.",
        ),
      );
      if (recency === null) {
        level = "unknown";
      } else if (recency > 365) {
        level = "high";
      } else if (recency > 180) {
        level = "moderate";
      } else {
        level = "low";
      }
      const rationale: string[] = [];
      if (recency === null) {
        rationale.push("No commit timestamps available to assess recency.");
      } else if (recency > 365) {
        rationale.push("Most recent commit is over one year old (based on available commits).");
      } else if (recency > 180) {
        rationale.push("Most recent commit is over six months old.");
      } else {
        rationale.push("Recent commit activity is present within the observed window.");
      }

      if (c.truncated) {
        inferred = true;
        rationale.push(
          "Commit history may be truncated; inactivity assessment is cautious and may miss older activity outside collected data.",
        );
        warnings.push("Commit history truncation may affect activity risk accuracy.");
      }

      risks.push({
        id: "activityRisk",
        category: "activityRisk",
        level,
        title: "Development inactivity risk",
        rationale,
        evidence,
        confidence: clampConfidence(c.truncated ? 55 : 75),
        dataAvailability: c.truncated ? "partial" : "sufficient",
        inferred,
      });
    }
  }

  // --- testingCiRisk ---
  {
    const t = metrics.testing;
    const evidence: ScoreEvidenceDTO[] = [];
    const rationale: string[] = [];
    let level: "low" | "moderate" | "high" | "unknown" = "unknown";
    const inferred = true;

    if (!t.treeAvailable) {
      evidence.push(
        ev(
          "risk.testing.tree",
          "Tree evidence availability",
          "testing metrics",
          "unavailable",
          1,
          false,
          "File tree not available; testing/CI presence cannot be verified.",
        ),
      );
      risks.push({
        id: "testingCiRisk",
        category: "testingCiRisk",
        level: "unknown",
        title: "Testing and CI evidence risk",
        rationale: [
          "File tree evidence is unavailable; cannot reliably assess testing/CI indicators (risk unknown).",
        ],
        evidence,
        confidence: 20,
        dataAvailability: "unavailable",
        inferred: false,
      });
    } else {
      const hasTests = t.testFiles.length > 0 || t.testDirectories.length > 0 || t.testConfigFiles.length > 0;
      const hasCi = t.githubWorkflows.length > 0 || t.otherCiFiles.length > 0;
      evidence.push(
        ev("risk.testing.hasTests", "Test indicators present", "testing metrics", hasTests ? "present" : "missing", 1, hasTests, hasTests ? "Some test-related indicators were observed." : "No test-related indicators observed from tree evidence (not proof tests are absent)."),
      );
      evidence.push(
        ev("risk.testing.hasCi", "CI indicators present", "testing metrics", hasCi ? "present" : "missing", 1, hasCi, hasCi ? "Some CI-related indicators were observed." : "No CI-related indicators observed from tree evidence (not proof CI is absent)."),
      );

      if (!hasTests && !hasCi) {
        level = "high";
        rationale.push("No test or CI indicators were observed in the collected tree evidence (conservative signal).");
      } else if (!hasTests || !hasCi) {
        level = "moderate";
        rationale.push(
          !hasTests
            ? "CI indicators observed but no test indicators observed from tree evidence."
            : "Test indicators observed but no CI indicators observed from tree evidence.",
        );
      } else {
        level = "low";
        rationale.push("Both test and CI indicators were observed in tree evidence (presence only).");
      }

      rationale.push(
        "Tree-based indicators show presence of files/configs only; they do not prove tests pass or CI succeeds.",
      );
      if (t.treeTruncated) {
        rationale.push("Tree was truncated; some indicators may be missing.");
        warnings.push("Tree truncation may hide testing/CI evidence.");
      }

      risks.push({
        id: "testingCiRisk",
        category: "testingCiRisk",
        level,
        title: "Testing and CI evidence risk",
        rationale,
        evidence,
        confidence: clampConfidence(t.treeTruncated ? 45 : 60),
        dataAvailability: t.treeTruncated ? "partial" : "sufficient",
        inferred,
      });
    }
  }

  // --- documentationRisk ---
  {
    const d = metrics.documentation;
    const evidence: ScoreEvidenceDTO[] = [];
    const rationale: string[] = [];
    let level: "low" | "moderate" | "high" | "unknown" = "unknown";

    if (!d.treeAvailable) {
      evidence.push(
        ev("risk.docs.tree", "Tree evidence availability", "documentation metrics", "unavailable", 1, false, "File tree not available; documentation presence cannot be fully verified."),
      );
      risks.push({
        id: "documentationRisk",
        category: "documentationRisk",
        level: "unknown",
        title: "Documentation gap risk",
        rationale: ["File tree evidence is unavailable; documentation risk is unknown."],
        evidence,
        confidence: 20,
        dataAvailability: "unavailable",
        inferred: false,
      });
    } else {
      const hasReadme = d.readmePresent;
      evidence.push(
        ev("risk.docs.readme", "README present", "documentation metrics", hasReadme ? "present" : "missing", 1, hasReadme, hasReadme ? "README was detected." : "README was not detected in collected evidence."),
      );
      if (!hasReadme) {
        level = "moderate";
        rationale.push(
          "README is missing from observed evidence; documentation onboarding risk is elevated, but this alone does not imply overall high repository risk.",
        );
      } else {
        const hasExtra = d.licensePresent || d.contributionGuides.length > 0 || d.changelogs.length > 0 || d.documentationDirectories.length > 0;
        if (!hasExtra) {
          level = "moderate";
          rationale.push("README is present but other documentation signals are limited.");
        } else {
          level = "low";
          rationale.push("Core documentation signals (including README and additional docs artifacts) are present.");
        }
      }
      if (d.treeTruncated) {
        rationale.push("Tree truncation may hide some documentation files.");
        warnings.push("Tree truncation may affect documentation risk assessment.");
      }
      risks.push({
        id: "documentationRisk",
        category: "documentationRisk",
        level,
        title: "Documentation gap risk",
        rationale,
        evidence,
        confidence: clampConfidence(d.treeTruncated ? 50 : 70),
        dataAvailability: d.treeTruncated ? "partial" : "sufficient",
        inferred: false,
      });
    }
  }

  // --- communityBusFactorSignal ---
  {
    const comm = metrics.community;
    const evidence: ScoreEvidenceDTO[] = [];
    const rationale: string[] = [];
    let level: "low" | "moderate" | "high" | "unknown" = "unknown";
    const inferred = true;

    if (!comm.hasContributorData) {
      evidence.push(ev("risk.community.available", "Community metrics", "community metrics", "unavailable", 1, false, "Community metrics unavailable."));
      risks.push({
        id: "communityBusFactorSignal",
        category: "communityBusFactorSignal",
        title: "Contributor concentration signal (bus-factor indicator)",
        level: "unknown",
        rationale: ["Community/contributor metrics are unavailable; cannot assess concentration signal."],
        evidence,
        confidence: 20,
        dataAvailability: "unavailable",
        inferred: true,
      });
    } else {
      const total = comm.contributorCount;
      evidence.push(ev("risk.community.total", "Total contributors (observed)", "community metrics", "present", 1, total, "Observed contributor count from collected data (may be truncated by API limits)."));
      if (comm.truncated) {
        rationale.push("Contributor list may be truncated; concentration signal is unreliable.");
        warnings.push("Contributor truncation limits bus-factor signal reliability.");
      }
      if (total <= 1) {
        level = "high";
        rationale.push("Only one (or zero observed) contributor detected in collected data; this is an inferred concentration signal, not proof of bus-factor risk.");
      } else if (total <= 3) {
        level = "moderate";
        rationale.push("Few observed contributors; inferred concentration signal only (not definitive bus-factor proof).");
      } else {
        level = "low";
        rationale.push("Multiple observed contributors reduce this inferred concentration signal (still not a direct bus-factor measurement).");
      }
      rationale.push("This is an inferred signal only. True bus-factor requires knowledge of critical-path ownership and review practices not available here.");
      risks.push({
        id: "communityBusFactorSignal",
        category: "communityBusFactorSignal",
        title: "Contributor concentration signal (bus-factor indicator)",
        level,
        rationale,
        evidence,
        confidence: clampConfidence(comm.truncated ? 35 : 55),
        dataAvailability: comm.truncated ? "partial" : "sufficient",
        inferred,
      });
    }
  }

  const highCount = risks.filter((r) => r.level === "high").length;
  const moderateCount = risks.filter((r) => r.level === "moderate").length;
  const unknownCount = risks.filter((r) => r.level === "unknown").length;
  const summary = `Risk summary: ${highCount} high, ${moderateCount} moderate, ${unknownCount} unknown (conservative, evidence-based).`;

  return {
    version: "1.0",
    generatedAt,
    summary,
    risks,
    warnings,
  };
}
