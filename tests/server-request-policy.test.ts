import { describe, expect, test } from "bun:test";
import { createApp, type ScoreService } from "@repopulse/server";
import { makeReport } from "./helpers/reports";
import { localRequest } from "./helpers/local-request";

function jsonRequest(
  path: string,
  body: string,
  extraHeaders: Record<string, string> = {},
): Request {
  return localRequest(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...extraHeaders },
    body,
  });
}

const reports = {
  "acme/one": makeReport("acme/one", { overallScore: 70, coverage: 90 }),
  "acme/two": makeReport("acme/two", { overallScore: 80, coverage: 90 }),
};

const service: ScoreService = {
  score: async (ref) => {
    const report = reports[ref.fullName.toLowerCase() as keyof typeof reports];
    if (report === undefined) throw new Error("missing fixture");
    return report;
  },
};

const scoreApp = createApp({ scoreService: service });

async function scoreResponse(
  headers: Record<string, string>,
  body = JSON.stringify({ repository: "acme/one" }),
): Promise<Response> {
  return scoreApp.fetch(jsonRequest("/api/score", body, headers));
}

function errorCode(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  return (body as { error?: string }).error;
}

describe("POST content-type enforcement", () => {
  test("rejects text/plain with 415", async () => {
    const response = await scoreResponse({ "content-type": "text/plain" });
    expect(response.status).toBe(415);
    expect(errorCode(await response.json())).toBe("unsupported_media_type");
  });

  test("rejects a missing content-type with 415", async () => {
    const request = localRequest("http://localhost/api/score", {
      method: "POST",
      body: JSON.stringify({ repository: "acme/one" }),
    });
    const response = await scoreApp.fetch(request);
    expect(response.status).toBe(415);
  });

  test("accepts application/json", async () => {
    const response = await scoreResponse({ "content-type": "application/json" });
    expect(response.status).toBe(200);
  });

  test("accepts application/json with a charset parameter", async () => {
    const response = await scoreResponse({
      "content-type": "application/json; charset=utf-8",
    });
    expect(response.status).toBe(200);
  });

  test("malformed JSON still returns the existing controlled 400", async () => {
    const response = await scoreResponse(
      { "content-type": "application/json" },
      "{not json",
    );
    expect(response.status).toBe(400);
    expect(errorCode(await response.json())).toBe("invalid_json");
  });

  test("compare also rejects text/plain with 415", async () => {
    const response = await scoreApp.fetch(
      jsonRequest(
        "/api/compare",
        JSON.stringify({ repositories: ["acme/one", "acme/two"] }),
        { "content-type": "text/plain" },
      ),
    );
    expect(response.status).toBe(415);
  });

  test("the 16 KiB body limit is still enforced", async () => {
    const limited = createApp({ scoreService: service, maxBodyBytes: 16 });
    const response = await limited.fetch(
      jsonRequest(
        "/api/score",
        JSON.stringify({ repository: "acme/one", padding: "x".repeat(100) }),
      ),
    );
    expect(response.status).toBe(413);
  });
});

describe("Host validation", () => {
  test("rejects an unexpected Host header", async () => {
    const response = await scoreResponse({ host: "evil.example" });
    expect(response.status).toBe(403);
    expect(errorCode(await response.json())).toBe("host_not_allowed");
  });

  test("accepts a loopback Host header with a port", async () => {
    const response = await scoreResponse({ host: "localhost:8787" });
    expect(response.status).toBe(200);
  });

  test("accepts the 127.0.0.1 loopback alias", async () => {
    const response = await scoreResponse({ host: "127.0.0.1:8787" });
    expect(response.status).toBe(200);
  });

  test("accepts the bracketed ::1 loopback host", async () => {
    const response = await scoreResponse({ host: "[::1]:8787" });
    expect(response.status).toBe(200);
  });

  test("accepts an extra host configured via REPOPULSE_ALLOWED_HOSTS", async () => {
    const configured = createApp({
      scoreService: service,
      env: { REPOPULSE_ALLOWED_HOSTS: "repopulse.internal" },
    });
    const response = await configured.fetch(
      jsonRequest(
        "/api/score",
        JSON.stringify({ repository: "acme/one" }),
        { host: "repopulse.internal:8787" },
      ),
    );
    expect(response.status).toBe(200);
  });

  test("a missing Host header is rejected with a controlled 400", async () => {
    // A synthetic Request has no Host header. Real Bun network requests carry
    // one; this asserts the handler fails safe rather than throwing.
    const request = new Request("http://localhost/api/score", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ repository: "acme/one" }),
    });
    const response = await scoreApp.fetch(request);
    expect(response.status).toBe(400);
    expect(errorCode(await response.json())).toBe("invalid_host");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  test("an empty Host header is rejected with a controlled 400", async () => {
    const response = await scoreResponse({ host: "" });
    expect(response.status).toBe(400);
    expect(errorCode(await response.json())).toBe("invalid_host");
  });

  test("a malformed Host header is rejected with a controlled 400", async () => {
    for (const host of [
      "bad host",
      "evil.example:notaport",
      "http://localhost",
      "localhost:99999",
      "[::1",
    ]) {
      const response = await scoreResponse({ host });
      expect(response.status).toBe(400);
      expect(errorCode(await response.json())).toBe("invalid_host");
    }
  });

  test("a duplicate Host header is rejected with a controlled 400", async () => {
    // Bun joins duplicate Host headers into a comma-separated value.
    const response = await scoreResponse({ host: "localhost, evil.example" });
    expect(response.status).toBe(400);
    expect(errorCode(await response.json())).toBe("invalid_host");
  });

  test("a Host rejection does not expose request paths or stack traces", async () => {
    const response = await scoreResponse({ host: "evil.example" });
    const text = await response.text();
    expect(text).not.toContain("/data/data");
    expect(text).not.toContain("at ");
    expect(text).not.toContain(".ts:");
  });
});

describe("Origin validation on mutating endpoints", () => {
  test("accepts a same-origin browser request", async () => {
    const request = localRequest("http://localhost/api/score", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost",
      },
      body: JSON.stringify({ repository: "acme/one" }),
    });
    const response = await scoreApp.fetch(request);
    expect(response.status).toBe(200);
  });

  test("rejects an explicitly cross-origin browser request", async () => {
    const response = await scoreResponse({ origin: "http://evil.example" });
    expect(response.status).toBe(403);
    expect(errorCode(await response.json())).toBe("cross_origin_rejected");
  });

  test("rejects a cross-site Sec-Fetch-Site request", async () => {
    const response = await scoreResponse({ "sec-fetch-site": "cross-site" });
    expect(response.status).toBe(403);
  });

  test("allows a non-browser caller with no Origin header", async () => {
    const response = await scoreResponse({});
    expect(response.status).toBe(200);
  });

  test("allows a loopback alias Origin at the same port", async () => {
    const request = localRequest("http://127.0.0.1:8787/api/score", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:8787",
      },
      body: JSON.stringify({ repository: "acme/one" }),
    });
    const response = await scoreApp.fetch(request);
    expect(response.status).toBe(200);
  });

  test("compare rejects a cross-origin request", async () => {
    const response = await scoreApp.fetch(
      jsonRequest(
        "/api/compare",
        JSON.stringify({ repositories: ["acme/one", "acme/two"] }),
        { origin: "http://evil.example" },
      ),
    );
    expect(response.status).toBe(403);
  });

  test("analyze rejects a cross-origin request before reading the body", async () => {
    const analyzeApp = createApp({
      service: {
        analyze: async () => {
          throw new Error("should not be called");
        },
      },
    });
    const response = await analyzeApp.fetch(
      jsonRequest(
        "/api/analyze",
        JSON.stringify({ repository: "acme/one" }),
        { origin: "http://evil.example" },
      ),
    );
    expect(response.status).toBe(403);
  });

  test("rejects a scheme-mismatched Origin (https Origin on an http request)", async () => {
    const response = await scoreResponse({ origin: "https://localhost" });
    expect(response.status).toBe(403);
    expect(errorCode(await response.json())).toBe("cross_origin_rejected");
  });

  test("rejects a loopback alias with a mismatched scheme", async () => {
    const request = localRequest("http://127.0.0.1:8787/api/score", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://localhost:8787",
      },
      body: JSON.stringify({ repository: "acme/one" }),
    });
    const response = await scoreApp.fetch(request);
    expect(response.status).toBe(403);
  });

  test("rejects Origin values with user information", async () => {
    for (const origin of [
      "http://user@localhost",
      "http://user:pass@localhost",
    ]) {
      const response = await scoreResponse({ origin });
      expect(response.status).toBe(403);
      expect(errorCode(await response.json())).toBe("cross_origin_rejected");
    }
  });

  test("rejects Origin values with a path, query, or fragment", async () => {
    for (const origin of [
      "http://localhost/path",
      "http://localhost/?q=1",
      "http://localhost/#frag",
    ]) {
      const response = await scoreResponse({ origin });
      expect(response.status).toBe(403);
      expect(errorCode(await response.json())).toBe("cross_origin_rejected");
    }
  });

  test("rejects non-http(s) and unparseable Origin values", async () => {
    for (const origin of ["null", "file://localhost", "not a url"]) {
      const response = await scoreResponse({ origin });
      expect(response.status).toBe(403);
    }
  });

  test("accepts a same-origin Origin with a trailing slash", async () => {
    const response = await scoreResponse({ origin: "http://localhost/" });
    expect(response.status).toBe(200);
  });

  test("rejects cross-site Fetch Metadata on a GET request", async () => {
    const response = await scoreApp.fetch(
      localRequest("http://localhost/health", {
        headers: { "sec-fetch-site": "cross-site" },
      }),
    );
    expect(response.status).toBe(403);
    expect(errorCode(await response.json())).toBe("cross_origin_rejected");
  });

  test("rejects a scheme-mismatched Origin on a GET request", async () => {
    const response = await scoreApp.fetch(
      localRequest("http://localhost/health", {
        headers: { origin: "https://localhost" },
      }),
    );
    expect(response.status).toBe(403);
  });

  test("allows a same-origin GET health request", async () => {
    const response = await scoreApp.fetch(
      localRequest("http://localhost/health", {
        headers: { origin: "http://localhost" },
      }),
    );
    expect(response.status).toBe(200);
  });

  test("allows a GET health request without an Origin", async () => {
    const response = await scoreApp.fetch(
      localRequest("http://localhost/health"),
    );
    expect(response.status).toBe(200);
  });
});

describe("unexpected error handling", () => {
  test("maps an unexpected service failure to a generic 500 with baseline headers", async () => {
    const failing = createApp({
      scoreService: {
        score: async () => {
          throw new Error("/data/data/secret/path token=abc123");
        },
      },
    });
    const request = localRequest("http://localhost/api/score", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ repository: "acme/one" }),
    });
    const response = await failing.fetch(request);
    expect(response.status).toBe(500);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const text = await response.text();
    expect(text).toContain('"internal_error"');
    expect(text).not.toContain("/data/data");
    expect(text).not.toContain("token=abc123");
  });

  test("an asynchronous dispatcher rejection is caught and sanitized", async () => {
    // A synthetic Request whose header access throws reaches the route
    // dispatcher and rejects. The outer try/catch must await route promises so
    // the rejection maps to the generic 500 instead of escaping app.fetch().
    const real = new Request("http://localhost/api/score", {
      method: "POST",
      headers: { host: "localhost", "content-type": "application/json" },
      body: JSON.stringify({ repository: "acme/one" }),
    });
    let headerReads = 0;
    const fake = {
      url: real.url,
      method: real.method,
      body: real.body,
      headers: {
        get(name: string) {
          if (name.toLowerCase() === "content-type") {
            headerReads += 1;
            throw new Error("/data/data/secret token=abc123");
          }
          return real.headers.get(name);
        },
      },
    } as unknown as Request;

    const originalError = console.error;
    console.error = () => {};
    try {
      const response = await scoreApp.fetch(fake);
      expect(response.status).toBe(500);
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("cache-control")).toBe("no-store");
      const text = await response.text();
      expect(text).toContain('"internal_error"');
      expect(text).not.toContain("/data/data");
      expect(text).not.toContain("token=abc123");
      expect(headerReads).toBeGreaterThan(0);
    } finally {
      console.error = originalError;
    }
  });
});
