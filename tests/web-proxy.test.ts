import { afterEach, describe, expect, test } from "bun:test";
import { createWebFetchHandler, proxyApiRequest } from "../apps/web/src/dev";
import { localRequest } from "./helpers/local-request";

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
  return localRequest(`http://localhost:3001${path}`, init);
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

  test("returns a controlled 500 with baseline headers for an invalid API base", async () => {
    const response = await proxyApiRequest(apiRequest("/health"), {
      apiBase: "not a valid url",
    });

    expect(response.status).toBe(500);
    expectSecurityHeaders(response);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("internal_error");
  });
});

/* -------------------------------------------------------------------------- */
/* Phase 5.5.1 / R4 — baseline security headers on the dev server              */
/* -------------------------------------------------------------------------- */

const EXPECTED_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};

function expectSecurityHeaders(response: Response): void {
  for (const [name, value] of Object.entries(EXPECTED_HEADERS)) {
    expect(response.headers.get(name)).toBe(value);
  }
}

function handler(baseUrl: string) {
  return createWebFetchHandler({ apiBase: baseUrl });
}

describe("dev server baseline security headers", () => {
  test("static index.html responses carry baseline headers", async () => {
    const { baseUrl } = serve(() => Response.json({}));
    const response = await handler(baseUrl)(localRequest("http://localhost:3000/"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type") ?? "").toMatch(/text\/html/);
    expectSecurityHeaders(response);
  });

  test("static not-found responses carry baseline headers", async () => {
    const { baseUrl } = serve(() => Response.json({}));
    const response = await handler(baseUrl)(
      localRequest("http://localhost:3000/no-such-file.txt"),
    );
    expect(response.status).toBe(404);
    expectSecurityHeaders(response);
  });

  test("proxied responses carry baseline headers and preserve content semantics", async () => {
    const { baseUrl } = serve(() =>
      Response.json(
        { available: true },
        { headers: { "content-type": "application/json" } },
      ),
    );
    const response = await handler(baseUrl)(
      localRequest("http://localhost:3000/api/score", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ repository: "acme/demo" }),
      }),
    );
    expect(response.status).toBe(200);
    expectSecurityHeaders(response);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).toContain("application/json");
  });
});

describe("dev server origin validation", () => {
  test("rejects a cross-origin mutating proxy request", async () => {
    const { baseUrl } = serve(() => Response.json({ available: true }));
    const response = await handler(baseUrl)(
      localRequest("http://localhost:3000/api/score", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://evil.example",
        },
        body: JSON.stringify({ repository: "acme/demo" }),
      }),
    );
    expect(response.status).toBe(403);
    expectSecurityHeaders(response);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("cross_origin_rejected");
  });

  test("accepts a same-origin mutating proxy request", async () => {
    const { baseUrl } = serve(() => Response.json({ available: true }));
    const response = await handler(baseUrl)(
      localRequest("http://localhost:3000/api/score", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ repository: "acme/demo" }),
      }),
    );
    expect(response.status).toBe(200);
  });

  test("does not reject GET /health without an Origin", async () => {
    const { baseUrl } = serve(() => Response.json({ status: "ok" }));
    const response = await handler(baseUrl)(
      localRequest("http://localhost:3000/health"),
    );
    expect(response.status).toBe(200);
  });
});

/* -------------------------------------------------------------------------- */
/* Phase 5.5.2 / R1 & R4 — Host validation at the dev boundary                 */
/* -------------------------------------------------------------------------- */

function countingUpstream(): { baseUrl: string; hits: () => number } {
  let hits = 0;
  const { baseUrl } = serve(() => {
    hits += 1;
    return Response.json({ available: true });
  });
  return { baseUrl, hits: () => hits };
}

function proxyScore(baseUrl: string, url: string, init: RequestInit = {}) {
  return handler(baseUrl)(
    localRequest(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ repository: "acme/demo" }),
      ...init,
    }),
  );
}

describe("dev server Host validation (DNS-rebinding protection)", () => {
  test("rejects an attacker Host with a matching attacker Origin", async () => {
    const upstream = countingUpstream();
    const response = await proxyScore(
      upstream.baseUrl,
      "http://attacker.example:3000/api/score",
      {
        headers: {
          "content-type": "application/json",
          host: "attacker.example:3000",
          origin: "http://attacker.example:3000",
        },
      },
    );
    expect(response.status).toBe(403);
    expectSecurityHeaders(response);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("host_not_allowed");
    expect(upstream.hits()).toBe(0);
  });

  test("a normal localhost same-origin request still works", async () => {
    const upstream = countingUpstream();
    const response = await proxyScore(
      upstream.baseUrl,
      "http://localhost:3000/api/score",
      {
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
      },
    );
    expect(response.status).toBe(200);
    expect(upstream.hits()).toBe(1);
  });

  test("the three permitted loopback hostnames work", async () => {
    for (const host of ["localhost:3000", "127.0.0.1:3000", "[::1]:3000"]) {
      const upstream = countingUpstream();
      const response = await proxyScore(
        upstream.baseUrl,
        "http://localhost:3000/api/score",
        { headers: { "content-type": "application/json", host } },
      );
      expect(response.status).toBe(200);
      expect(upstream.hits()).toBe(1);
    }
  });

  test("a wrong-port Origin is rejected", async () => {
    const upstream = countingUpstream();
    const response = await proxyScore(
      upstream.baseUrl,
      "http://localhost:3000/api/score",
      {
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:4000",
        },
      },
    );
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("cross_origin_rejected");
    expect(upstream.hits()).toBe(0);
  });

  test("an absent Origin is supported for non-browser callers", async () => {
    const upstream = countingUpstream();
    const response = await proxyScore(
      upstream.baseUrl,
      "http://localhost:3000/api/score",
    );
    expect(response.status).toBe(200);
    expect(upstream.hits()).toBe(1);
  });

  test("cross-site Fetch Metadata is rejected", async () => {
    const upstream = countingUpstream();
    const response = await proxyScore(
      upstream.baseUrl,
      "http://localhost:3000/api/score",
      { headers: { "content-type": "application/json", "sec-fetch-site": "cross-site" } },
    );
    expect(response.status).toBe(403);
    expect(upstream.hits()).toBe(0);
  });

  test("a missing Host header is rejected with a controlled 400", async () => {
    const upstream = countingUpstream();
    const response = await handler(upstream.baseUrl)(
      new Request("http://localhost:3000/api/score", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ repository: "acme/demo" }),
      }),
    );
    expect(response.status).toBe(400);
    expectSecurityHeaders(response);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("invalid_host");
    expect(upstream.hits()).toBe(0);
  });

  test("malformed and duplicate Host headers are rejected with 400", async () => {
    for (const host of [
      "bad host",
      "evil.example:notaport",
      "localhost, evil.example",
      "",
    ]) {
      const upstream = countingUpstream();
      const response = await proxyScore(
        upstream.baseUrl,
        "http://localhost:3000/api/score",
        { headers: { "content-type": "application/json", host } },
      );
      expect(response.status).toBe(400);
      const body = (await response.json()) as { error: string };
      expect(body.error).toBe("invalid_host");
      expect(upstream.hits()).toBe(0);
    }
  });

  test("Host rejection does not expose paths or stack traces", async () => {
    const upstream = countingUpstream();
    const response = await proxyScore(
      upstream.baseUrl,
      "http://attacker.example:3000/api/score",
    );
    const text = await response.text();
    expect(text).not.toContain("/data/data");
    expect(text).not.toContain(".ts:");
    expect(text).not.toContain("at ");
  });
});

/* -------------------------------------------------------------------------- */
/* Phase 5.5.2.2 / R1–R3 — Origin scheme, userinfo, and cross-site hardening    */
/* -------------------------------------------------------------------------- */

describe("dev server Origin hardening", () => {
  test("rejects a cross-site GET of /health without proxying", async () => {
    const upstream = countingUpstream();
    const response = await handler(upstream.baseUrl)(
      localRequest("http://localhost:3000/health", {
        headers: { "sec-fetch-site": "cross-site" },
      }),
    );
    expect(response.status).toBe(403);
    expectSecurityHeaders(response);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("cross_origin_rejected");
    expect(upstream.hits()).toBe(0);
  });

  test("accepts a same-origin GET of /health", async () => {
    const upstream = countingUpstream();
    const response = await handler(upstream.baseUrl)(
      localRequest("http://localhost:3000/health", {
        headers: { origin: "http://localhost:3000" },
      }),
    );
    expect(response.status).toBe(200);
    expect(upstream.hits()).toBe(1);
  });

  test("accepts a GET of /health without an Origin", async () => {
    const upstream = countingUpstream();
    const response = await handler(upstream.baseUrl)(
      localRequest("http://localhost:3000/health"),
    );
    expect(response.status).toBe(200);
    expect(upstream.hits()).toBe(1);
  });

  test("rejects a scheme-mismatched Origin", async () => {
    const upstream = countingUpstream();
    const response = await proxyScore(
      upstream.baseUrl,
      "http://localhost:3000/api/score",
      {
        headers: {
          "content-type": "application/json",
          origin: "https://localhost:3000",
        },
      },
    );
    expect(response.status).toBe(403);
    expect(upstream.hits()).toBe(0);
  });

  test("rejects Origin values with userinfo, path, query, or fragment", async () => {
    for (const origin of [
      "http://user@localhost:3000",
      "http://localhost:3000/path",
      "http://localhost:3000/?q=1",
      "http://localhost:3000/#frag",
    ]) {
      const upstream = countingUpstream();
      const response = await proxyScore(
        upstream.baseUrl,
        "http://localhost:3000/api/score",
        {
          headers: { "content-type": "application/json", origin },
        },
      );
      expect(response.status).toBe(403);
      expect(upstream.hits()).toBe(0);
    }
  });

  test("accepts a same-scheme loopback alias with the same port", async () => {
    const upstream = countingUpstream();
    const response = await proxyScore(
      upstream.baseUrl,
      "http://127.0.0.1:3000/api/score",
      {
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
      },
    );
    expect(response.status).toBe(200);
    expect(upstream.hits()).toBe(1);
  });

  test("rejects a loopback alias with a different scheme", async () => {
    const upstream = countingUpstream();
    const response = await proxyScore(
      upstream.baseUrl,
      "http://127.0.0.1:3000/api/score",
      {
        headers: {
          "content-type": "application/json",
          origin: "https://localhost:3000",
        },
      },
    );
    expect(response.status).toBe(403);
    expect(upstream.hits()).toBe(0);
  });
});
