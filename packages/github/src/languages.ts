import type { LanguageStatsDTO } from "@repopulse/shared";
import type { GitHubClient } from "./http";
import type { RepositoryRef } from "./ref";
import { GitHubInvalidDataError } from "./errors";
import { asRecord, finiteNumberOrNull } from "./normalize-utils";

function roundTwo(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Normalize GitHub's language byte map into a sorted, percentage-bearing list.
 * Invalid entries are ignored; an empty map is a valid result for empty repos.
 */
export function normalizeLanguages(raw: unknown): LanguageStatsDTO {
  const record = asRecord(raw);
  if (record === null) {
    throw new GitHubInvalidDataError("languages payload is not an object");
  }

  const entries: Array<{ name: string; bytes: number }> = [];
  for (const [name, value] of Object.entries(record)) {
    const bytes = finiteNumberOrNull(value);
    if (name.length === 0 || bytes === null || bytes < 0) continue;
    entries.push({ name, bytes });
  }

  const totalBytes = entries.reduce((sum, entry) => sum + entry.bytes, 0);
  const languages = entries
    .map((entry) => ({
      name: entry.name,
      bytes: entry.bytes,
      percentage:
        totalBytes > 0 ? roundTwo((entry.bytes / totalBytes) * 100) : 0,
    }))
    .sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));

  return {
    totalBytes,
    mainLanguage: languages[0]?.name ?? null,
    languages,
  };
}

export async function fetchLanguages(
  client: GitHubClient,
  ref: RepositoryRef,
): Promise<LanguageStatsDTO> {
  const raw = await client.requestJson<unknown>(
    `/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.name)}/languages`,
  );
  return normalizeLanguages(raw);
}
