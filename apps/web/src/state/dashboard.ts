/**
 * Dashboard state management.
 */

import type { RepositoryIntelligenceReportDTO } from "@repopulse/shared";
import { ApiClient, createApiClient } from "../api/client";
import { validateRepositoryInput } from "../utils/helpers";

export type DashboardState =
  | { status: "initial" }
  | { status: "loading"; query: string }
  | { status: "success"; report: RepositoryIntelligenceReportDTO; query: string }
  | { status: "error"; error: string; query: string; errorCode?: string | undefined; retryAfter?: number | undefined };

export interface DashboardStateCallbacks {
  onStateChange: (state: DashboardState) => void;
}

export class DashboardController {
  private state: DashboardState = { status: "initial" };
  private apiClient: ApiClient;
  private callbacks: DashboardStateCallbacks;
  private inFlight: Promise<void> | null = null;

  constructor(callbacks: DashboardStateCallbacks, apiClient?: ApiClient) {
    this.callbacks = callbacks;
    this.apiClient = apiClient ?? createApiClient();
  }

  getState(): DashboardState {
    return this.state;
  }

  async search(repository: string): Promise<void> {
    // Controller-level duplicate protection: two immediate calls share the
    // same in-flight promise and produce exactly one API request.
    if (this.inFlight !== null) {
      return this.inFlight;
    }

    const validation = validateRepositoryInput(repository);
    if (!validation.valid) {
      this.setState({
        status: "error",
        error: "Invalid repository format",
        query: repository,
        errorCode: "invalid_repository",
        retryAfter: undefined,
      });
      return;
    }

    this.inFlight = this.runSearch(repository).finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  retry(): void {
    if (this.state.status === "error") {
      void this.search(this.state.query);
    }
  }

  reset(): void {
    this.setState({ status: "initial" });
    this.apiClient.abort();
  }

  dispose(): void {
    this.apiClient.abort();
    this.inFlight = null;
  }

  private async runSearch(repository: string): Promise<void> {
    this.setState({ status: "loading", query: repository });

    const response = await this.apiClient.score(repository);

    if (response.error) {
      this.setState({
        status: "error",
        error: response.error.message,
        query: repository,
        errorCode: response.error.code,
        retryAfter: response.error.retryAfterSeconds,
      });
      return;
    }

    if (!response.data) {
      this.setState({
        status: "error",
        error: "No data received from server",
        query: repository,
        errorCode: "empty_response",
        retryAfter: undefined,
      });
      return;
    }

    this.setState({ status: "success", report: response.data, query: repository });
  }

  private setState(newState: DashboardState): void {
    this.state = newState;
    this.callbacks.onStateChange(newState);
  }
}
