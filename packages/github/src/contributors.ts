import type { ContributorDTO } from "@repopulse/shared";
import type { GitHubClient } from "./http";
import type { RepositoryRef } from "./ref";
import { GitHubInvalidDataError } from "./errors";
import {
  asRecord,
  finiteNumberOrNull,
  nonEmptyStringOrNull,
  stringOrNull,
} from "./normalize-utils";

export interface ContributorCollection {
  contributors: ContributorDTO[];
  truncated: boolean;
}

/** Normalize GitHub contributor payloads, skipping entries without a login. */
export function normalizeContributors(raw: unknown): ContributorDTO[] {
  if (!Array.isArray(raw)) {
    throw new GitHubInvalidDataError("contributors payload is not an array");
  }

  const contributors: ContributorDTO[] = [];

  for (const item of raw) {
    const record = asRecord(item);
    if (record === null) continue;

    const username = nonEmptyStringOrNull(record.login);
    if (username === null) continue;

    contributors.push({
      username,
      profileUrl: nonEmptyStringOrNull(record.html_url),
      contributions: finiteNumberOrNull(record.contributions) ?? 0,
      avatarUrl: nonEmptyStringOrNull(record.avatar_url),
      type: stringOrNull(record.type),
    });
  }

  return contributors;
}

export async function fetchContributors(
  client: GitHubClient,
  ref: RepositoryRef,
  options: { limit: number },
): Promise<ContributorCollection> {
  const result = await client.paginate<unknown>(
    `/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.name)}/contributors`,
    {},
    {
      limit: options.limit,
      maxPages: 1,
      perPage: Math.min(100, options.limit),
    },
  );

  return {
    contributors: normalizeContributors(result.items),
    truncated: result.truncated,
  };
}
