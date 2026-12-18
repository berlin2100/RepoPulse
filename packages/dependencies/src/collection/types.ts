import type { GitBlobTextResult } from "@repopulse/github";
import type {
  DependencyEcosystemId,
  FileTreeEntryDTO,
  RepositoryRecordIdentityDTO,
} from "@repopulse/shared";

import type { DependencyParserFormat } from "../types";

/** Bounded options forwarded to the secure Git blob text retrieval API. */
export interface DependencyBlobFetchOptions {
  /** Maximum decoded blob byte size for this request. */
  maxBytes: number;
  /** Size reported by the collected tree entry, when available. */
  expectedSizeBytes: number | null;
}

/**
 * Injectable Git blob text retrieval dependency. Production callers adapt the
 * existing `@repopulse/github` client with `createGitHubBlobTextFetcher`;
 * offline tests supply a deterministic double.
 */
export type DependencyBlobTextFetcher = (
  blobSha: string,
  options: DependencyBlobFetchOptions,
) => Promise<GitBlobTextResult>;

/** A supported manifest discovered from collected tree entries. */
export interface DiscoveredDependencyManifest {
  path: string;
  packageRoot: string;
  ecosystem: DependencyEcosystemId;
  format: DependencyParserFormat;
  blobSha: string;
  sizeBytes: number | null;
}

/** Deterministic discovery output for supported manifest paths. */
export interface DependencyDiscoveryResult {
  /** Discovered manifests sorted by codepoint path order. */
  manifests: DiscoveredDependencyManifest[];
  /** Bounded discovery diagnostics (invalid entries, duplicates, caps). */
  diagnostics: import("@repopulse/shared").DependencyDiagnosticDTO[];
  /** True when the discovered-record bound prevented a complete inventory. */
  truncated: boolean;
}

/** Input accepted by the bounded collection pipeline. */
export interface DependencyCollectionInput {
  /** Already collected repository tree entries. Never fetched here. */
  entries: readonly FileTreeEntryDTO[];
  /** Repository identity recorded on the resulting DTO. */
  repository: RepositoryRecordIdentityDTO;
  /** Injected secure Git blob text retrieval dependency. */
  fetchBlobText: DependencyBlobTextFetcher;
  /** Tree truncation flag from the collected tree, when known. */
  treeTruncated?: boolean;
  /** Tree truncation reason from the collected tree, when known. */
  treeTruncatedReason?: "github" | "entry_limit" | null;
  /** ISO timestamp for the DTO; defaults to the current time. */
  generatedAt?: string;
}
