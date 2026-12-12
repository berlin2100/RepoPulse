import type {
  FileTreeDTO,
  FileTreeEntryDTO,
  FileTreeEntryType,
} from "@repopulse/shared";
import type { GitHubClient } from "./http";
import type { RepositoryRef } from "./ref";
import { GitHubInvalidDataError } from "./errors";
import {
  asRecord,
  finiteNumberOrNull,
  nonEmptyStringOrNull,
  stringOrNull,
} from "./normalize-utils";

function normalizeEntryType(value: unknown): FileTreeEntryType {
  switch (value) {
    case "blob":
    case "tree":
    case "commit":
      return value;
    default:
      return "unknown";
  }
}

/** Normalize a Git Trees API response and enforce a local entry cap. */
export function normalizeFileTree(
  raw: unknown,
  entryLimit: number,
): FileTreeDTO {
  const record = asRecord(raw);
  if (record === null) {
    throw new GitHubInvalidDataError("tree payload is not an object");
  }

  const rawEntries = record.tree;
  if (!Array.isArray(rawEntries)) {
    throw new GitHubInvalidDataError("tree payload is missing the tree array");
  }

  const entries: FileTreeEntryDTO[] = [];

  for (const item of rawEntries) {
    if (entries.length >= entryLimit) break;

    const entry = asRecord(item);
    if (entry === null) continue;

    const path = nonEmptyStringOrNull(entry.path);
    const sha = nonEmptyStringOrNull(entry.sha);
    if (path === null || sha === null) continue;

    const size = finiteNumberOrNull(entry.size);

    entries.push({
      path,
      type: normalizeEntryType(entry.type),
      size: size !== null && size >= 0 ? size : null,
      sha,
      url: stringOrNull(entry.url),
    });
  }

  const githubTruncated = record.truncated === true;
  const localTruncated = rawEntries.length > entryLimit;

  return {
    sha: nonEmptyStringOrNull(record.sha),
    entries,
    count: entries.length,
    truncated: githubTruncated || localTruncated,
    truncatedReason: githubTruncated
      ? "github"
      : localTruncated
        ? "entry_limit"
        : null,
  };
}

export async function fetchFileTree(
  client: GitHubClient,
  ref: RepositoryRef,
  branch: string,
  entryLimit: number,
): Promise<FileTreeDTO> {
  const raw = await client.requestJson<unknown>(
    `/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.name)}/git/trees/${encodeURIComponent(branch)}`,
    { recursive: 1 },
  );
  return normalizeFileTree(raw, entryLimit);
}
