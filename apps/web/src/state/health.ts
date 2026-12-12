/**
 * API health monitor for the dashboard header.
 *
 * Periodically calls `GET /health` and reports a real connectivity state.
 * The monitor de-duplicates overlapping checks and can be disposed when the
 * dashboard is unmounted.
 */

import { createApiClient, type ApiClient } from "../api/client";

export type ApiHealthStatus = "checking" | "connected" | "disconnected";

export type HealthClient = Pick<ApiClient, "health">;

export interface HealthMonitorOptions {
  client?: HealthClient;
  intervalMs?: number;
  onStatusChange?: (status: ApiHealthStatus) => void;
}

const DEFAULT_INTERVAL_MS = 30000;

export class HealthMonitor {
  private status: ApiHealthStatus = "checking";
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight = false;
  private disposed = false;
  private readonly client: HealthClient;
  private readonly intervalMs: number;
  private readonly onStatusChange: ((status: ApiHealthStatus) => void) | undefined;

  constructor(options: HealthMonitorOptions = {}) {
    this.client = options.client ?? createApiClient();
    this.intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
    this.onStatusChange = options.onStatusChange;
  }

  getStatus(): ApiHealthStatus {
    return this.status;
  }

  start(): void {
    if (this.disposed || this.timer !== null || this.inFlight) return;
    this.setStatus("checking");
    this.schedule(0);
  }

  /**
   * Run a check immediately. Overlapping calls share the in-flight result.
   */
  async checkNow(): Promise<ApiHealthStatus> {
    if (this.disposed) return this.status;
    if (this.inFlight) return this.status;

    this.inFlight = true;
    let next: ApiHealthStatus = "disconnected";
    try {
      const response = await this.client.health();
      next =
        response.error === null &&
        response.data !== null &&
        response.data.status === "ok"
          ? "connected"
          : "disconnected";
    } catch {
      next = "disconnected";
    } finally {
      this.inFlight = false;
    }

    if (!this.disposed) {
      this.setStatus(next);
    }
    return next;
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private schedule(delayMs: number): void {
    if (this.disposed) return;
    this.timer = setTimeout(async () => {
      this.timer = null;
      await this.checkNow();
      this.schedule(this.intervalMs);
    }, delayMs);
  }

  private setStatus(status: ApiHealthStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.onStatusChange?.(status);
  }
}
