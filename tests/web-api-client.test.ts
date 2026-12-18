import { afterEach, describe, expect, test } from "bun:test";
import { ApiClient } from "../apps/web/src/api/client";
import { scoreRepository } from "@repopulse/scoring";
import { buildSnapshot } from "./helpers/github";

type BunServer = ReturnType<typeof Bun.serve>;

const servers: BunServer[] = [];

afterEach(() => {
  while (servers.length > 0) {
    servers.pop()?.stop(true);
  }
});

function serve(fetch: (request: Request) => Response | Promise<Response>): {
  baseUrl: string;
  server: BunServer;
} {
  const server = Bun.serve({ port: 0, fetch });
  servers.push(server);
  return { baseUrl: `http://127.0.0.1:${server.port}`, server };
}

function validReport() {
  return scoreRepository(buildSnapshot());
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

describe("ApiClient runtime response validation", () => {
  test("accepts a valid intelligence report", async () => {
    const report = validReport();
    const { baseUrl } = serve(() => json(report));
    const client = new ApiClient({ baseUrl });

    const response = await client.score("octocat/Hello-World");

    expect(response.error).toBeNull();
    expect(response.data?.overallScore).toBe(report.overallScore);
    expect(response.data?.scoreLabel).toBe(report.scoreLabel);
    expect(response.data?.factors).toHaveLength(5);
  });

  test("rejects an empty JSON object", async () => {
    const { baseUrl } = serve(() => json({}));
    const response = await new ApiClient({ baseUrl }).score("a/b");

    expect(response.data).toBeNull();
    expect(response.error?.code).toBe("invalid_response");
    expect(response.error?.status).toBe(502);
  });

  test("rejects an unexpected object", async () => {
    const { baseUrl } = serve(() => json({ unexpected: true }));
    const response = await new ApiClient({ baseUrl }).score("a/b");

    expect(response.data).toBeNull();
    expect(response.error?.code).toBe("invalid_response");
  });

  test("rejects a report with missing required properties", async () => {
    const { metadata: _metadata, ...withoutMetadata } = validReport();
    const { baseUrl } = serve(() => json(withoutMetadata));
    const response = await new ApiClient({ baseUrl }).score("a/b");

    expect(response.data).toBeNull();
    expect(response.error?.code).toBe("invalid_response");
  });

  test("rejects a report with a malformed nested risks payload", async () => {
    const { baseUrl } = serve(() =>
      json({ ...validReport(), risks: "not-an-object" }),
    );
    const response = await new ApiClient({ baseUrl }).score("a/b");

    expect(response.data).toBeNull();
    expect(response.error?.code).toBe("invalid_response");
  });

  test("rejects a report with a malformed nested codeQuality payload", async () => {
    const { baseUrl } = serve(() =>
      json({ ...validReport(), codeQuality: { summary: 1 } }),
    );
    const response = await new ApiClient({ baseUrl }).score("a/b");

    expect(response.data).toBeNull();
    expect(response.error?.code).toBe("invalid_response");
  });

  test("rejects invalid JSON", async () => {
    const { baseUrl } = serve(
      () =>
        new Response("not json", {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    const response = await new ApiClient({ baseUrl }).score("a/b");

    expect(response.data).toBeNull();
    expect(response.error?.code).toBe("invalid_response");
  });

  test("rejects an empty body", async () => {
    const { baseUrl } = serve(
      () => new Response("", { status: 200, headers: { "content-type": "application/json" } }),
    );
    const response = await new ApiClient({ baseUrl }).score("a/b");

    expect(response.data).toBeNull();
    expect(response.error?.code).toBe("empty_response");
  });

  test("rejects an unexpected content type", async () => {
    const { baseUrl } = serve(
      () =>
        new Response("<html>Internal Server Error</html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
    );
    const response = await new ApiClient({ baseUrl }).score("a/b");

    expect(response.data).toBeNull();
    expect(response.error?.code).toBe("invalid_response");
  });

  test("maps an unreachable API to network_error", async () => {
    const probe = Bun.serve({ port: 0, fetch: () => new Response("") });
    const port = probe.port;
    probe.stop(true);
    const client = new ApiClient({ baseUrl: `http://127.0.0.1:${port}`, timeoutMs: 1000 });

    const response = await client.score("a/b");

    expect(response.data).toBeNull();
    expect(response.error?.code).toBe("network_error");
    expect(response.error?.status).toBe(503);
  });

  test("maps a slow API to a timeout", async () => {
    const { baseUrl } = serve(async () => {
      await Bun.sleep(200);
      return json(validReport());
    });
    const client = new ApiClient({ baseUrl, timeoutMs: 25 });

    const response = await client.score("a/b");

    expect(response.data).toBeNull();
    expect(response.error?.code).toBe("timeout");
    expect(response.error?.status).toBe(504);
  });

  test("preserves a structured server failure", async () => {
    const { baseUrl } = serve(() =>
      json({ error: "internal_error", message: "An unexpected server error occurred." }, { status: 500 }),
    );
    const response = await new ApiClient({ baseUrl }).score("a/b");

    expect(response.data).toBeNull();
    expect(response.error?.code).toBe("internal_error");
    expect(response.error?.status).toBe(500);
    expect(response.error?.message).toContain("unexpected");
  });

  test("maps rate limits and Retry-After", async () => {
    const { baseUrl } = serve(() =>
      json(
        { error: "github_rate_limited", message: "GitHub rate limit reached." },
        { status: 429, headers: { "retry-after": "30" } },
      ),
    );
    const response = await new ApiClient({ baseUrl }).score("a/b");

    expect(response.error?.code).toBe("github_rate_limited");
    expect(response.error?.status).toBe(429);
    expect(response.error?.retryAfterSeconds).toBe(30);
  });

  test("accepts a valid health response", async () => {
    const { baseUrl } = serve(() =>
      json({ name: "RepoPulse", version: "0.5.0", phase: 4, status: "ok" }),
    );
    const response = await new ApiClient({ baseUrl }).health();

    expect(response.error).toBeNull();
    expect(response.data?.status).toBe("ok");
  });

  test("rejects a malformed health response", async () => {
    const { baseUrl } = serve(() => json({ status: "ok" }));
    const response = await new ApiClient({ baseUrl }).health();

    expect(response.data).toBeNull();
    expect(response.error?.code).toBe("invalid_response");
  });
});
