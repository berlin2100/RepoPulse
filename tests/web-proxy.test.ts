import { afterEach, describe, expect, test } from "bun:test";
import { proxyApiRequest } from "../apps/web/src/dev";

type BunServer = ReturnType<typeof Bun.serve>;

const servers: BunServer[] = [];

afterEach(() => {
  while (servers.length > 0) {
    servers.pop()?.stop(true);
  }
});

function serve(fetch: (request: Request) => Response | Promise<Response>): {
  baseUrl: string;
} {
  const server = Bun.serve({ port: 0, fetch });
  servers.push(server);
  return { baseUrl: `http://127.0.0.1:${server.port}` };
}

function apiRequest(
  path: string,
  init: RequestInit = {},
): Request {
  return new Request(`http://localhost:3001${path}`, init);
}

describe("development API proxy", () => {
  test("proxies a successful request and forwards only safe headers", async () => {
    let seen: { contentType: string | null; accept: string | null; cookie: string | null; authorization: string | null; body: string } | null = null;
    const { baseUrl } = serve(async (request) => {
      seen = {
        contentType: request.headers.get("content-type"),
        accept: request.headers.get("accept"),
        cookie: request.headers.get("cookie"),
        authorization: request.headers.get("authorization"),
        body: await request.text(),
      };
      return Response.json({ available: true }, { headers: { "content-type": "application/json" } });
    });

    const response = await proxyApiRequest(
      apiRequest("/api/score", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          cookie: "session=secret",
          authorization: "Bearer secret",
        },
        body: JSON.stringify({ repository: "octocat/Hello-World" }),
      }),
      { apiBase: baseUrl },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ available: true });
    expect(seen).not.toBeNull();
    expect(seen!.contentType).toBe("application/json");
    expect(seen!.accept).toBe("application/json");
    expect(seen!.cookie).toBeNull();
    expect(seen!.authorization).toBeNull();
    expect(seen!.body).toBe('{"repository":"octocat/Hello-World"}');
  });

  test("proxies /health successfully", async () => {
    const { baseUrl } = serve(() =>
      Response.json({ name: "RepoPulse", version: "0.5.0", phase: 4, status: "ok" }),
    );

    const response = await proxyApiRequest(apiRequest("/health"), { apiBase: baseUrl });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ok" });
  });

  test("returns structured JSON when the API is unavailable", async () => {
    const probe = Bun.serve({ port: 0, fetch: () => new Response("") });
    const port = probe.port;
    probe.stop(true);

    const response = await proxyApiRequest(apiRequest("/api/score"), {
      apiBase: `http://127.0.0.1:${port}`,
    });

    expect(response.status).toBe(502);
    expect(response.headers.get("content-type")).toContain("application/json");
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("upstream_unavailable");
  });

  test("returns a JSON timeout error", async () => {
    const { baseUrl } = serve(async () => {
      await Bun.sleep(200);
      return Response.json({ ok: true });
    });

    const response = await proxyApiRequest(apiRequest("/api/score"), {
      apiBase: baseUrl,
      timeoutMs: 25,
    });

    expect(response.status).toBe(504);
    expect(response.headers.get("content-type")).toContain("application/json");
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("upstream_timeout");
  });

  test("converts an upstream HTML error into structured JSON", async () => {
    const { baseUrl } = serve(
      () =>
        new Response("<html><body>Internal Server Error</body></html>", {
          status: 500,
          headers: { "content-type": "text/html" },
        }),
    );

    const response = await proxyApiRequest(apiRequest("/api/score"), { apiBase: baseUrl });

    expect(response.status).toBe(502);
    expect(response.headers.get("content-type")).toContain("application/json");
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("upstream_invalid_response");
  });

  test("preserves an unknown API route and its JSON 404", async () => {
    const { baseUrl } = serve(() =>
      Response.json(
        { error: "not_found", message: "No route" },
        { status: 404 },
      ),
    );

    const response = await proxyApiRequest(apiRequest("/api/nope"), { apiBase: baseUrl });

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toMatchObject({ error: "not_found" });
  });

  test("preserves Retry-After and upstream status", async () => {
    const { baseUrl } = serve(() =>
      Response.json(
        { error: "github_rate_limited", message: "rate limited" },
        { status: 429, headers: { "retry-after": "42" } },
      ),
    );

    const response = await proxyApiRequest(apiRequest("/api/score"), { apiBase: baseUrl });

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("42");
    expect(response.headers.get("content-type")).toContain("application/json");
  });
});
