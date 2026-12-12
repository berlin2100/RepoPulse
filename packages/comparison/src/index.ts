export const COMPARISON_PACKAGE_NAME = "@repopulse/comparison";
export const COMPARISON_STATUS = "implemented" as const;

export {
  ComparisonRequestError,
  buildComparison,
  compareRepositories,
  validateComparisonRepositories,
  type CompareRepositoriesDependencies,
  type ComparisonErrorDescriptor,
  type ComparisonRequestErrorCode,
  type ComparisonValidationError,
  type ComparisonValidationResult,
} from "./compare";
