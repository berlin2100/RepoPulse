import { afterEach, describe, expect, test } from "bun:test";
import { ApiClient } from "../apps/web/src/api/client";
import { compareRepositories } from "@repopulse/comparison";
import { createHistoryStore } from "@repopulse/history";
import type {
  RepositoryComparisonDTO,
  RepositoryHistoryResponseDTO,
} from "@repopulse/shared";
import { makeReport } from "./helpers/reports";

type BunServer = ReturnType<typeof Bun.serve>;

const servers: BunServer[] = [];

afterEach(() => {
  while (servers.length > 0) {
    servers.pop()?.stop(true);
  }
});

function serve(fetch: (request: Request) => Response | Promise<Response>): string {
  const server = Bun.serve({ port: 0, fetch });
  servers.push(server);
  return `http://127.0.0.1:${server.port}`;
}

function json(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
}

const REPORTS = {
  "acme/high": makeReport("acme/high", { overallScore: 90, coverage: 95 }),
  "acme/low": makeReport("acme/low", { overallScore: 60, coverage: 85 }),
};

async function validComparison(): Promise<RepositoryComparisonDTO> {
  return compareRepositories(["acme/high", "acme/low"], {
    score: async (ref) => {
      const report = REPORTS[ref.fullName as keyof typeof REPORTS];
      if (report === undefined) throw new Error("missing fixture");
      return report;
    },
    now: () => new Date("2026-12-10T00:00:00.000Z"),
  });
}

const unusedStore = createHistoryStore({ directory: "/tmp/repopulse-api-unused" });

function validHistory(): RepositoryHistoryResponseDTO {
  const record = unusedStore.recordFromReport(
    makeReport("acme/demo", {
      overallScore: 80,
      coverage: 90,
      analyzedAt: "2026-12-09T00:00:00.000Z",
    }),
  );
  return {
    schemaVersion: "repository-history-v1",
    repository: { fullName: "acme/demo", htmlUrl: "https://github.com/acme/demo" },
    records: [record],
    total: 1,
    limit: 50,
    from: null,
    to: null,
    warnings: [],
  };
}

describe("ApiClient.compare", () => {
  test("posts the repository array and accepts a valid comparison", async () => {
    const comparison = await validComparison();
    let receivedMethod = "";
    let receivedBody: unknown = null;
    const baseUrl = serve(async (request) => {
      receivedMethod = request.method;
      receivedBody = await request.json();
      return json(comparison);
    });

    const response = await new ApiClient({ baseUrl }).compare([
      "acme/high",
      "acme/low",
    ]);

    expect(response.error).toBeNull();
    expect(response.data?.schemaVersion).toBe("1.0");
    expect(response.data?.items).toHaveLength(2);
    expect(response.data?.ranking[0]?.fullName).toBe("acme/high");
    expect(receivedMethod).toBe("POST");
    expect(receivedBody).toEqual({
      repositories: ["acme/high", "acme/low"],
    });
  });

  test("rejects a malformed comparison payload", async () => {
    const baseUrl = serve(() => json({ schemaVersion: "1.0" }));
    const response = await new ApiClient({ baseUrl }).compare(["a/b", "c/d"]);

    expect(response.data).toBeNull();
    expect(response.error?.code).toBe("invalid_response");
    expect(response.error?.status).toBe(502);
  });

  test("rejects comparison items with unknown factor ids", async () => {
    const comparison = await validComparison();
    const broken = structuredClone(comparison) as unknown as {
      items: { factors: { id: string }[] }[];
    };
    const item = broken.items[0];
    if (item !== undefined && item.factors[0] !== undefined) {
      item.factors[0].id = "notAFactor";
    }
    const baseUrl = serve(() => json(broken));
    const response = await new ApiClient({ baseUrl }).compare(["a/b", "c/d"]);

    expect(response.data).toBeNull();
    expect(response.error?.code).toBe("invalid_response");
  });

  test("preserves a structured comparison validation error", async () => {
    const baseUrl = serve(() =>
      json(
        { error: "duplicate_repository", message: "Duplicate repository: a/b." },
        { status: 400 },
      ),
    );
    const response = await new ApiClient({ baseUrl }).compare(["a/b", "a/b"]);

    expect(response.data).toBeNull();
    expect(response.error?.code).toBe("duplicate_repository");
    expect(response.error?.status).toBe(400);
    expect(response.error?.message).toContain("Duplicate");
  });
});

describe("ApiClient.history", () => {
  test("encodes the repository path and accepts a valid history response", async () => {
    const history = validHistory();
    let receivedUrl: URL | null = null;
    const baseUrl = serve((request) => {
      receivedUrl = new URL(request.url);
      return json(history);
    });

    const response = await new ApiClient({ baseUrl }).history(
      "acme",
      "demo",
      { limit: 5, from: "2026-12-01T00:00:00.000Z" },
    );

    expect(response.error).toBeNull();
    expect(response.data?.records).toHaveLength(1);
    expect(response.data?.records[0]?.overallScore).toBe(80);

    const url = receivedUrl as URL | null;
    expect(url?.pathname).toBe("/api/history/acme/demo");
    expect(url?.searchParams.get("limit")).toBe("5");
    expect(url?.searchParams.get("from")).toBe("2026-12-01T00:00:00.000Z");
    expect(url?.searchParams.has("to")).toBe(false);
  });

  test("encodes unusual owner/repository characters", async () => {
    let receivedUrl: URL | null = null;
    const baseUrl = serve((request) => {
      receivedUrl = new URL(request.url);
      return json(validHistory());
    });

    await new ApiClient({ baseUrl }).history("owner name", "repo/name");

    const url = receivedUrl as URL | null;
    expect(url?.pathname).toBe("/api/history/owner%20name/repo%2Fname");
  });

  test("rejects a malformed history payload", async () => {
    const baseUrl = serve(() => json({ schemaVersion: "repository-history-v1" }));
    const response = await new ApiClient({ baseUrl }).history("acme", "demo");

    expect(response.data).toBeNull();
    expect(response.error?.code).toBe("invalid_response");
  });

  test("rejects history records with invalid labels", async () => {
    const history = validHistory();
    const broken = structuredClone(history) as unknown as {
      records: { scoreLabel: string }[];
    };
    const first = broken.records[0];
    if (first !== undefined) first.scoreLabel = "perfect";
    const baseUrl = serve(() => json(broken));
    const response = await new ApiClient({ baseUrl }).history("acme", "demo");

    expect(response.data).toBeNull();
    expect(response.error?.code).toBe("invalid_response");
  });

  test("preserves a structured query error", async () => {
    const baseUrl = serve(() =>
      json({ error: "invalid_query", message: "limit must be between 1 and 200." }, { status: 400 }),
    );
    const response = await new ApiClient({ baseUrl }).history("acme", "demo", {
      limit: 500,
    });

    expect(response.data).toBeNull();
    expect(response.error?.code).toBe("invalid_query");
    expect(response.error?.status).toBe(400);
  });
});
