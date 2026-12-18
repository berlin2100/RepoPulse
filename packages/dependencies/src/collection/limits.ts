import {
  DEPENDENCY_MAX_MANIFESTS,
  DEPENDENCY_MAX_TOTAL_DECLARATIONS,
} from "@repopulse/shared";

import { DEPENDENCY_PARSER_MAX_INPUT_BYTES } from "../limits";

/**
 * Maximum number of supported manifests selected for content retrieval in one
 * collection run. Deterministic selection uses the codepoint-sorted manifest
 * path order; manifests beyond this bound are retained as `not_analyzed`.
 *
 * This is deliberately smaller than the shared DTO array bound
 * (`DEPENDENCY_MAX_MANIFESTS`) because each selected manifest costs one GitHub
 * API request. The shared constant remains the absolute DTO array bound.
 */
export const DEPENDENCY_COLLECTION_MAX_FETCHED_MANIFESTS = 20;

/** Absolute number of discovered manifest records retained in the DTO. */
export const DEPENDENCY_COLLECTION_MAX_DISCOVERED_MANIFESTS =
  DEPENDENCY_MAX_MANIFESTS;

/** Per-manifest decoded byte cap: 256 KiB. */
export const DEPENDENCY_COLLECTION_MAX_MANIFEST_BYTES =
  DEPENDENCY_PARSER_MAX_INPUT_BYTES;

/** Combined decoded manifest byte budget per analysis: 2 MiB. */
export const DEPENDENCY_COLLECTION_MAX_TOTAL_BYTES = 2 * 1024 * 1024;

/** Combined emitted declaration cap per analysis: 5,000. */
export const DEPENDENCY_COLLECTION_MAX_TOTAL_DECLARATIONS =
  DEPENDENCY_MAX_TOTAL_DECLARATIONS;
