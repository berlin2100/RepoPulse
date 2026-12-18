/**
 * Dashboard state management.
 */

import type { RepositoryIntelligenceReportDTO, RepositoryTrendsDTO } from "@repopulse/shared";
import { ApiClient, createApiClient } from "../api/client";
import { isRepositoryTrendsDTO } from "../api/validate";
import { validateRepositoryInput } from "../utils/helpers";

export type DashboardState =
  | { status: "initial" }
  | { status: "loading"; query: string }
  | { status: "success"; report: RepositoryIntelligenceReportDTO; trends: RepositoryTrendsDTO | null; query: string }
  | { status: "error"; error: string; query: string; errorCode?: string | undefined; retryAfter?: number | undefined };

export interface DashboardStateCallbacks {
  onStateChange: (state: DashboardState) => void;
}

export class DashboardController {
  private state: DashboardState = { status: "initial" };
  private apiClient: ApiClient;
  private callbacks: DashboardStateCallbacks;
  private inFlight: Promise<void> | null = null;
  private inFlightQuery: string | null = null;
  /**
   * Monotonic request generation. Every newly accepted search increments it,
   * and a response may only mutate state while its own generation is current.
   * This prevents out-of-order (stale) responses from overwriting a newer
   * repository selection.
   */
  private generation = 0;

  constructor(callbacks: DashboardStateCallbacks, apiClient?: ApiClient) {
    this.callbacks = callbacks;
    this.apiClient = apiClient ?? createApiClient();
  }

  getState(): DashboardState {
    return this.state;
  }

  async search(repository: string): Promise<void> {
    // Same-repository duplicate protection: two immediate calls for the same
    // repository share the in-flight promise and produce exactly one request.
    if (this.inFlight !== null && this.inFlightQuery === repository) {
      return this.inFlight;
    }

    const validation = validateRepositoryInput(repository);
    if (!validation.valid) {
      // Invalid input supersedes any pending request so a late response cannot
      // replace the validation error with stale results.
      this.generation += 1;
      this.inFlight = null;
      this.inFlightQuery = null;
      this.apiClient.abort();
      this.setState({
        status: "error",
        error: "Invalid repository format",
        query: repository,
        errorCode: "invalid_repository",
        retryAfter: undefined,
      });
      return;
    }

    // A different repository supersedes any in-flight request. Bumping the
    // generation makes the older response a no-op when it settles, so a stale
    // repository/trends response can never overwrite the current selection.
    const generation = ++this.generation;
    if (this.inFlight !== null) {
      this.apiClient.abort();
    }

    const run = this.runSearch(repository, generation);
    this.inFlight = run;
    this.inFlightQuery = repository;
    try {
      await run;
    } finally {
      // Only clear the shared in-flight slot if no newer search replaced it.
      if (this.generation === generation) {
        this.inFlight = null;
        this.inFlightQuery = null;
      }
    }
  }

  retry(): void {
    if (this.state.status === "error") {
      void this.search(this.state.query);
    }
  }

  reset(): void {
    this.generation += 1;
    this.inFlight = null;
    this.inFlightQuery = null;
    this.apiClient.abort();
    this.setState({ status: "initial" });
  }

  dispose(): void {
    this.generation += 1;
    this.apiClient.abort();
    this.inFlight = null;
    this.inFlightQuery = null;
  }

  private isCurrent(generation: number): boolean {
    return generation === this.generation;
  }

  private async runSearch(repository: string, generation: number): Promise<void> {
    if (!this.isCurrent(generation)) return;

    this.setState({ status: "loading", query: repository });

    const validation = validateRepositoryInput(repository);
    if (!validation.valid || !validation.owner || !validation.name) {
      this.setState({
        status: "error",
        error: "Invalid repository format",
        query: repository,
        errorCode: "invalid_repository",
        retryAfter: undefined,
      });
      return;
    }

    // Trends are additive. A missing/failing trends capability must never
    // break the primary report, so the call is guarded and settled separately.
    let trendsPromise: Promise<unknown>;
    try {
      trendsPromise =
        typeof this.apiClient.trends === "function"
          ? this.apiClient.trends(validation.owner, validation.name)
          : Promise.resolve({ data: null, error: null });
    } catch {
      trendsPromise = Promise.resolve({ data: null, error: null });
    }

    const [scoreResponse, trendsResponse] = await Promise.allSettled([
      this.apiClient.score(repository),
      trendsPromise,
    ]);

    // A newer search superseded this one while requests were in flight.
    // Discard the result instead of overwriting the current selection.
    if (!this.isCurrent(generation)) return;

    // Handle score response (primary)
    if (scoreResponse.status === "rejected" || scoreResponse.value.error) {
      const error = scoreResponse.status === "rejected"
        ? scoreResponse.reason
        : scoreResponse.value.error;
      this.setState({
        status: "error",
        error: error?.message ?? "Score request failed",
        query: repository,
        errorCode: error?.code,
        retryAfter: error?.retryAfterSeconds,
      });
      return;
    }

    if (!scoreResponse.value.data) {
      this.setState({
        status: "error",
        error: "No data received from server",
        query: repository,
        errorCode: "empty_response",
        retryAfter: undefined,
      });
      return;
    }

    // Handle trends response (secondary — failure must not break main report)
    let trends: RepositoryTrendsDTO | null = null;
    if (trendsResponse.status === "fulfilled") {
      const raw = trendsResponse.value;
      if (
        raw !== null &&
        typeof raw === "object" &&
        "data" in raw &&
        "error" in raw
      ) {
        const candidate = raw as { data: RepositoryTrendsDTO | null; error: unknown };
        if (
          candidate.error === null &&
          candidate.data !== null &&
          isRepositoryTrendsDTO(candidate.data)
        ) {
          trends = candidate.data;
        }
      }
    }
    // Trends failure is intentionally silent — main report remains functional

    this.setState({ status: "success", report: scoreResponse.value.data, trends, query: repository });
  }

  private setState(newState: DashboardState): void {
    this.state = newState;
    this.callbacks.onStateChange(newState);
  }
}
