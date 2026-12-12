import { describe, expect, test } from "bun:test";
import { HealthMonitor, type HealthClient } from "../apps/web/src/state/health";
import type { ApiResponse } from "../apps/web/src/api/client";

type HealthData = { name: string; version: string; phase: number; status: string };

function fakeHealth(
  responder: () => Promise<ApiResponse<HealthData>>,
): { client: HealthClient; calls: () => number } {
  let calls = 0;
  return {
    client: {
      async health() {
        calls += 1;
        return responder();
      },
    },
    calls: () => calls,
  };
}

const healthy: ApiResponse<HealthData> = {
  data: { name: "RepoPulse", version: "0.5.0", phase: 4, status: "ok" },
  error: null,
};

describe("HealthMonitor", () => {
  test("starts in checking and reports connected after a successful check", async () => {
    const statuses: string[] = [];
    const { client } = fakeHealth(async () => healthy);
    const monitor = new HealthMonitor({
      client,
      onStatusChange: (status) => statuses.push(status),
    });

    expect(monitor.getStatus()).toBe("checking");
    const status = await monitor.checkNow();

    expect(status).toBe("connected");
    expect(monitor.getStatus()).toBe("connected");
    expect(statuses).toEqual(["connected"]);
    monitor.dispose();
  });

  test("reports disconnected on an API error", async () => {
    const { client } = fakeHealth(async () => ({
      data: null,
      error: { code: "network_error", message: "unreachable", status: 503 },
    }));
    const monitor = new HealthMonitor({ client });

    expect(await monitor.checkNow()).toBe("disconnected");
    expect(monitor.getStatus()).toBe("disconnected");
    monitor.dispose();
  });

  test("reports disconnected when the health call throws", async () => {
    const { client } = fakeHealth(async () => {
      throw new Error("boom");
    });
    const monitor = new HealthMonitor({ client });

    expect(await monitor.checkNow()).toBe("disconnected");
    monitor.dispose();
  });

  test("treats a non-ok health payload as disconnected", async () => {
    const { client } = fakeHealth(async () => ({
      data: { name: "RepoPulse", version: "0.5.0", phase: 4, status: "degraded" },
      error: null,
    }));
    const monitor = new HealthMonitor({ client });

    expect(await monitor.checkNow()).toBe("disconnected");
    monitor.dispose();
  });

  test("de-duplicates overlapping checks", async () => {
    const { client, calls } = fakeHealth(async () => {
      await Bun.sleep(20);
      return healthy;
    });
    const monitor = new HealthMonitor({ client });

    const first = monitor.checkNow();
    const second = monitor.checkNow();
    await Promise.all([first, second]);

    expect(calls()).toBe(1);
    monitor.dispose();
  });

  test("dispose stops further checks", async () => {
    const { client, calls } = fakeHealth(async () => healthy);
    const monitor = new HealthMonitor({ client, intervalMs: 5000 });

    monitor.start();
    monitor.dispose();
    await monitor.checkNow();

    expect(calls()).toBe(0);
    expect(monitor.getStatus()).toBe("checking");
  });
});
