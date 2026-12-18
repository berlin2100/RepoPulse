import {
  fetchGitBlobText,
  type GitHubClient,
  type RepositoryRef,
} from "@repopulse/github";

import type { DependencyBlobTextFetcher } from "./types";

export { collectDependencyManifests } from "./collect";
export { discoverDependencyManifests } from "./discovery";
export {
  DEPENDENCY_COLLECTION_MAX_DISCOVERED_MANIFESTS,
  DEPENDENCY_COLLECTION_MAX_FETCHED_MANIFESTS,
  DEPENDENCY_COLLECTION_MAX_MANIFEST_BYTES,
  DEPENDENCY_COLLECTION_MAX_TOTAL_BYTES,
  DEPENDENCY_COLLECTION_MAX_TOTAL_DECLARATIONS,
} from "./limits";
export type {
  DependencyBlobFetchOptions,
  DependencyBlobTextFetcher,
  DependencyCollectionInput,
  DependencyDiscoveryResult,
  DiscoveredDependencyManifest,
} from "./types";

/**
 * Adapt the existing secure Git blob text API to the collection pipeline's
 * injectable fetcher contract. No new HTTP client or retrieval logic is added.
 */
export function createGitHubBlobTextFetcher(
  client: GitHubClient,
  ref: RepositoryRef,
): DependencyBlobTextFetcher {
  return (blobSha, options) =>
    fetchGitBlobText(client, ref, blobSha, {
      maxBytes: options.maxBytes,
      expectedSizeBytes: options.expectedSizeBytes,
    });
}
