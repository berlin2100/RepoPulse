import { afterEach, describe, expect, test } from "bun:test";
import { createWebFetchHandler, isHtmlDocumentContentType } from "../apps/web/src/dev";
import { localRequest } from "./helpers/local-request";

type BunServer = ReturnType<typeof Bun.serve>;

/**
 * The policy is duplicated here deliberately so the test verifies the wire
 * value rather than trusting the implementation constant.
 */
const EXPECTED_POLICY =
  "default-src 'self'; script-src 'self'; script-src-attr 'none'; " +
  "style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'; " +
  "connect-src 'self'; worker-src 'none'; manifest-src 'self'; " +
  "frame-src 'none'; object-src 'none'; base-uri 'none'; " +
  "form-action 'self'; frame-ancestors 'none'";

const EXPECTED_BASELINE_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};

const servers: BunServer[] = [];

afterEach(() => {
  while (servers.length > 0) {
    servers.pop()?.stop(true);
  }
});

function serve(fetch: (request: Request) => Response | Promise<Response>): {
  baseUrl: string;
  hits: () => number;
} {
  let hits = 0;
  const server = Bun.serve({
    port: 0,
    fetch: (request) => {
      hits += 1;
      return fetch(request);
    },
  });
  servers.push(server);
  return { baseUrl: `http://127.0.0.1:${server.port}`, hits: () => hits };
}

function handler(apiBase: string) {
  return createWebFetchHandler({ apiBase });
}

/** Return every CSP Report-Only header value exactly as sent. */
function documentCspValues(response: Response): string[] {
  return [...response.headers]
    .filter(([name]) => name.toLowerCase() === "content-security-policy-report-only")
    .map(([, value]) => value);
}

function expectBaselineSecurityHeaders(response: Response): void {
  for (const [name, value] of Object.entries(EXPECTED_BASELINE_HEADERS)) {
    expect(response.headers.get(name)).toBe(value);
  }
}

function expectNoDocumentCsp(response: Response): void {
  expect(documentCspValues(response)).toEqual([]);
  expect(response.headers.has("content-security-policy")).toBe(false);
}

function expectDocumentCsp(response: Response): void {
  const values = documentCspValues(response);
  expect(values).toEqual([EXPECTED_POLICY]);
  expect(response.headers.has("content-security-policy")).toBe(false);
}

describe("CSP Report-Only on HTML documents", () => {
  test("GET / carries the exact Report-Only policy exactly once", async () => {
    const upstream = serve(() => Response.json({}));
    const response = await handler(upstream.baseUrl)(
      localRequest("http://localhost:3000/"),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type") ?? "").toMatch(/text\/html/);
    expectDocumentCsp(response);
    expectBaselineSecurityHeaders(response);
  });

  test("GET /index.html receives the same document policy", async () => {
    const upstream = serve(() => Response.json({}));
    const response = await handler(upstream.baseUrl)(
      localRequest("http://localhost:3000/index.html"),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type") ?? "").toMatch(/text\/html/);
    expectDocumentCsp(response);
    expectBaselineSecurityHeaders(response);
  });

  test("the policy grants no unapproved capabilities", async () => {
    const upstream = serve(() => Response.json({}));
    const response = await handler(upstream.baseUrl)(
      localRequest("http://localhost:3000/"),
    );

    const [policy] = documentCspValues(response);
    expect(policy).toBeDefined();
    expect(policy).not.toContain("unsafe-eval");
    expect(policy).not.toContain("*");
    expect(policy).not.toContain("http://");
    expect(policy).not.toContain("https://");
    expect(policy).not.toContain("data:");
    expect(policy).not.toContain("blob:");
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("base-uri 'none'");
    expect(policy).toContain("frame-ancestors 'none'");
  });
});

describe("CSP Report-Only does not leak into non-document responses", () => {
  test("static CSS, JavaScript, SVG, and manifest responses keep their behavior", async () => {
    const upstream = serve(() => Response.json({}));
    const fetchHandler = handler(upstream.baseUrl);

    for (const [path, expectedType] of [
      ["/styles.css", /text\/css/],
      ["/src/main.ts", /text\/javascript|application\/javascript/],
      ["/icon.svg", /image\/svg\+xml/],
      ["/manifest.webmanifest", /application\/manifest\+json/],
    ] as Array<[string, RegExp]>) {
      const response = await fetchHandler(localRequest(`http://localhost:3000${path}`));
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type") ?? "").toMatch(expectedType);
      expectBaselineSecurityHeaders(response);
      expectNoDocumentCsp(response);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  });

  test("JSON API responses do not receive a document CSP", async () => {
    const upstream = serve(() =>
      Response.json(
        { available: true },
        { headers: { "content-type": "application/json" } },
      ),
    );
    const response = await handler(upstream.baseUrl)(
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
    expect(response.headers.get("content-type")).toContain("application/json");
    expectBaselineSecurityHeaders(response);
    expectNoDocumentCsp(response);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(upstream.hits()).toBe(1);
  });

  test("/health keeps its existing behavior without a document CSP", async () => {
    const upstream = serve(() => Response.json({ status: "ok" }));
    const response = await handler(upstream.baseUrl)(
      localRequest("http://localhost:3000/health"),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ok" });
    expectBaselineSecurityHeaders(response);
    expectNoDocumentCsp(response);
    expect(upstream.hits()).toBe(1);
  });

  test("missing routes keep their existing behavior without a document CSP", async () => {
    const upstream = serve(() => Response.json({}));
    const response = await handler(upstream.baseUrl)(
      localRequest("http://localhost:3000/no-such-file.txt"),
    );

    expect(response.status).toBe(404);
    expectBaselineSecurityHeaders(response);
    expectNoDocumentCsp(response);
  });
});

describe("security protections remain intact alongside Report-Only CSP", () => {
  test("cross-site GET is still rejected and receives no document CSP", async () => {
    const upstream = serve(() => Response.json({ status: "ok" }));
    const response = await handler(upstream.baseUrl)(
      localRequest("http://localhost:3000/health", {
        headers: { "sec-fetch-site": "cross-site" },
      }),
    );

    expect(response.status).toBe(403);
    expect((await response.json()) as { error: string }).toMatchObject({
      error: "cross_origin_rejected",
    });
    expectBaselineSecurityHeaders(response);
    expectNoDocumentCsp(response);
    expect(upstream.hits()).toBe(0);
  });

  test("cross-site POST is still rejected and receives no document CSP", async () => {
    const upstream = serve(() => Response.json({ available: true }));
    const response = await handler(upstream.baseUrl)(
      localRequest("http://localhost:3000/api/score", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "sec-fetch-site": "cross-site",
        },
        body: JSON.stringify({ repository: "acme/demo" }),
      }),
    );

    expect(response.status).toBe(403);
    expect((await response.json()) as { error: string }).toMatchObject({
      error: "cross_origin_rejected",
    });
    expectBaselineSecurityHeaders(response);
    expectNoDocumentCsp(response);
    expect(upstream.hits()).toBe(0);
  });

  test("an attacker Host on the HTML route is still rejected without a document CSP", async () => {
    const upstream = serve(() => Response.json({}));
    const response = await handler(upstream.baseUrl)(
      localRequest("http://attacker.example:3000/", {
        headers: { host: "attacker.example:3000" },
      }),
    );

    expect(response.status).toBe(403);
    expect((await response.json()) as { error: string }).toMatchObject({
      error: "host_not_allowed",
    });
    expectBaselineSecurityHeaders(response);
    expectNoDocumentCsp(response);
    expect(upstream.hits()).toBe(0);
  });
});

describe("HTML MIME essence detection", () => {
  test("matches text/html with optional parameters and casing/whitespace", () => {
    for (const value of [
      "text/html",
      "text/html; charset=utf-8",
      "Text/HTML; charset=utf-8",
      " text/html ; charset=UTF-8",
      "text/html;",
    ]) {
      expect(isHtmlDocumentContentType(value)).toBe(true);
    }
  });

  test("rejects prefix lookalikes and non-document media types", () => {
    for (const value of [
      "text/html-malicious",
      "text/htmlsomething",
      "application/xhtml+xml",
      "application/json",
      "text/css",
      "text/javascript",
      "image/svg+xml",
      "application/manifest+json",
    ]) {
      expect(isHtmlDocumentContentType(value)).toBe(false);
    }
  });

  test("rejects a missing or empty Content-Type", () => {
    expect(isHtmlDocumentContentType(null)).toBe(false);
    expect(isHtmlDocumentContentType(undefined)).toBe(false);
    expect(isHtmlDocumentContentType("")).toBe(false);
    expect(isHtmlDocumentContentType("   ")).toBe(false);
    expect(isHtmlDocumentContentType("; charset=utf-8")).toBe(false);
  });
});
