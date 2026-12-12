import type {
  RepositoryDTO,
  RepositoryLicenseDTO,
} from "@repopulse/shared";
import type { RepositoryRef } from "./ref";
import type { GitHubClient } from "./http";
import { GitHubInvalidDataError } from "./errors";
import {
  asRecord,
  booleanOrNull,
  finiteNumberOrNull,
  isoDateOrNull,
  nonEmptyStringOrNull,
  stringArray,
  stringOrNull,
} from "./normalize-utils";

function requiredString(value: unknown, field: string): string {
  const result = nonEmptyStringOrNull(value);
  if (result === null) {
    throw new GitHubInvalidDataError(`repository.${field} is missing`);
  }
  return result;
}

function normalizeLicense(value: unknown): RepositoryLicenseDTO | null {
  if (value === null || value === undefined) return null;
  const record = asRecord(value);
  if (record === null) return null;

  return {
    key: stringOrNull(record.key) ?? "",
    name: stringOrNull(record.name) ?? "",
    spdxId: stringOrNull(record.spdx_id),
    url: stringOrNull(record.url),
  };
}

/**
 * Normalize a GitHub repository payload. Only identity fields are required;
 * optional or nullable fields are preserved as `null`.
 */
export function normalizeRepository(raw: unknown): RepositoryDTO {
  const record = asRecord(raw);
  if (record === null) {
    throw new GitHubInvalidDataError("repository payload is not an object");
  }

  const id = finiteNumberOrNull(record.id);
  if (id === null) {
    throw new GitHubInvalidDataError("repository.id is missing");
  }

  return {
    id,
    name: requiredString(record.name, "name"),
    fullName: requiredString(record.full_name, "full_name"),
    description: stringOrNull(record.description),
    htmlUrl: requiredString(record.html_url, "html_url"),
    homepage: stringOrNull(record.homepage),
    createdAt: isoDateOrNull(record.created_at),
    updatedAt: isoDateOrNull(record.updated_at),
    pushedAt: isoDateOrNull(record.pushed_at),
    defaultBranch: nonEmptyStringOrNull(record.default_branch),
    stargazersCount: finiteNumberOrNull(record.stargazers_count),
    watchersCount: finiteNumberOrNull(record.watchers_count),
    forksCount: finiteNumberOrNull(record.forks_count),
    openIssuesCount: finiteNumberOrNull(record.open_issues_count),
    sizeKb: finiteNumberOrNull(record.size),
    visibility: stringOrNull(record.visibility),
    archived: booleanOrNull(record.archived),
    disabled: booleanOrNull(record.disabled),
    license: normalizeLicense(record.license),
    topics: [...new Set(stringArray(record.topics))],
  };
}

export async function fetchRepository(
  client: GitHubClient,
  ref: RepositoryRef,
): Promise<RepositoryDTO> {
  const raw = await client.requestJson<unknown>(
    `/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.name)}`,
  );
  return normalizeRepository(raw);
}
