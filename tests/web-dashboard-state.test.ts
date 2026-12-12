import { describe, expect, test } from "bun:test";
import type { RepositoryIntelligenceReportDTO } from "@repopulse/shared";
import { scoreRepository } from "@repopulse/scoring";
import { DashboardController } from "../apps/web/src/state/dashboard";
import type { ApiClient, ApiResponse } from "../apps/web/src/api/client";
import { getSearchValidationError } from "../apps/web/src/components/Search";
import { buildSnapshot } from "./helpers/github";

function report(): RepositoryIntelligenceReportDTO {
  return scoreRepository(buildSnapshot());
}

function fakeClient(
  responder: () => Promise<ApiResponse<RepositoryIntelligenceReportDTO>>,
): { client: ApiClient; calls: () => number } {
  let calls = 0;
  const client = {
    async score(): Promise<ApiResponse<RepositoryIntelligenceReportDTO>> {
      calls += 1;
      return responder();
    },
    abort(): void {},
  } as unknown as ApiClient;
  return { client, calls: () => calls };
}

describe("DashboardController concurrency", () => {
  test("two immediate searches create only one API request", async () => {
    const states: string[] = [];
    const { client, calls } = fakeClient(async () => {
      await Bun.sleep(20);
      return { data: report(), error: null };
    });
    const controller = new DashboardController(
      { onStateChange: (state) => states.push(state.status) },
      client,
    );

    const first = controller.search("octocat/Hello-World");
    const second = controller.search("octocat/Hello-World");
    await Promise.all([first, second]);

    expect(calls()).toBe(1);
    expect(states).toEqual(["loading", "success"]);
  });

  test("preserves the query across loading and success", async () => {
    const queries: string[] = [];
    const { client } = fakeClient(async () => {
      await Bun.sleep(5);
      return { data: report(), error: null };
    });
    const controller = new DashboardController(
      {
        onStateChange: (state) => {
          if ("query" in state) queries.push(state.query);
        },
      },
      client,
    );

    await controller.search("octocat/Hello-World");

    expect(queries).toEqual([
      "octocat/Hello-World",
      "octocat/Hello-World",
    ]);
    expect(controller.getState().status).toBe("success");
  });

  test("reports a structured error and keeps the query for retry", async () => {
    const states: Array<{ status: string; query?: string | undefined; code?: string | undefined }> = [];
    const { client, calls } = fakeClient(async () => ({
      data: null,
      error: { code: "network_error", message: "unreachable", status: 503 },
    }));
    const controller = new DashboardController(
      {
        onStateChange: (state) =>
          states.push({
            status: state.status,
            ...("query" in state ? { query: state.query } : {}),
            ...(state.status === "error" ? { code: state.errorCode } : {}),
          }),
      },
      client,
    );

    await controller.search("octocat/Hello-World");

    expect(calls()).toBe(1);
    expect(states[states.length - 1]).toEqual({
      status: "error",
      query: "octocat/Hello-World",
      code: "network_error",
    });

    controller.retry();
    await Bun.sleep(5);
    expect(calls()).toBe(2);
  });

  test("rejects invalid input without calling the API", async () => {
    const { client, calls } = fakeClient(async () => ({
      data: report(),
      error: null,
    }));
    const controller = new DashboardController({ onStateChange: () => {} }, client);

    await controller.search("not a repository");

    expect(calls()).toBe(0);
    const state = controller.getState();
    expect(state.status).toBe("error");
    if (state.status === "error") {
      expect(state.errorCode).toBe("invalid_repository");
      expect(state.query).toBe("not a repository");
    }
  });
});

describe("Search validation feedback", () => {
  test("returns a localized message for invalid input", () => {
    const message = getSearchValidationError("not a repository", "fa");
    expect(message).not.toBeNull();
    expect(message).toContain("owner/repository");
  });

  test("returns the English message for the English locale", () => {
    expect(getSearchValidationError("nope", "en")).toContain("Invalid format");
  });

  test("returns null for valid input", () => {
    expect(getSearchValidationError("octocat/Hello-World")).toBeNull();
    expect(getSearchValidationError("https://github.com/octocat/Hello-World")).toBeNull();
  });
});
