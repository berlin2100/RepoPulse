import type { CommitActorDTO, CommitDTO } from "@repopulse/shared";
import type { GitHubClient } from "./http";
import type { RepositoryRef } from "./ref";
import { GitHubInvalidDataError } from "./errors";
import {
  asRecord,
  isoDateOrNull,
  nonEmptyStringOrNull,
  stringOrNull,
} from "./normalize-utils";

export interface CommitCollection {
  commits: CommitDTO[];
  truncated: boolean;
}

function actor(
  record: Record<string, unknown> | null,
  user: Record<string, unknown> | null,
): CommitActorDTO {
  return {
    name: stringOrNull(record?.name),
    email: stringOrNull(record?.email),
    login: nonEmptyStringOrNull(user?.login),
    avatarUrl: nonEmptyStringOrNull(user?.avatar_url),
  };
}

/** Normalize a list of GitHub commit payloads, skipping malformed entries. */
export function normalizeCommits(raw: unknown): CommitDTO[] {
  if (!Array.isArray(raw)) {
    throw new GitHubInvalidDataError("commits payload is not an array");
  }

  const commits: CommitDTO[] = [];

  for (const item of raw) {
    const record = asRecord(item);
    if (record === null) continue;

    const sha = nonEmptyStringOrNull(record.sha);
    if (sha === null) continue;

    const commit = asRecord(record.commit);
    const author = asRecord(commit?.author);
    const committer = asRecord(commit?.committer);
    const user = asRecord(record.author);
    const committerUser = asRecord(record.committer);

    commits.push({
      sha,
      message: stringOrNull(commit?.message) ?? "",
      author: actor(author, user),
      committer: actor(committer, committerUser),
      date:
        isoDateOrNull(committer?.date) ??
        isoDateOrNull(author?.date),
      url: nonEmptyStringOrNull(record.url),
      htmlUrl: nonEmptyStringOrNull(record.html_url),
    });
  }

  return commits;
}

export async function fetchRecentCommits(
  client: GitHubClient,
  ref: RepositoryRef,
  options: { limit: number; maxPages: number },
): Promise<CommitCollection> {
  const result = await client.paginate<unknown>(
    `/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.name)}/commits`,
    {},
    {
      limit: options.limit,
      maxPages: options.maxPages,
      perPage: Math.min(100, options.limit),
    },
  );

  return {
    commits: normalizeCommits(result.items),
    truncated: result.truncated,
  };
}
