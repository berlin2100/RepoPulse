import { describe, expect, test } from "bun:test";
import { createApp } from "@repopulse/server";
import { scoreRepository } from "@repopulse/scoring";
import { buildSnapshot } from "./helpers/github";
import { localRequest } from "./helpers/local-request";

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

const app = createApp({
  scoreService: { score: async () => scoreRepository(buildSnapshot()) },
});

describe("API baseline security headers", () => {
  test("successful /health response carries baseline headers", async () => {
    const response = await app.fetch(localRequest("http://localhost/health"));
    expect(response.status).toBe(200);
    expectSecurityHeaders(response);
    // Existing semantics are preserved.
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).toContain("application/json");
  });

  test("validation-error response carries baseline headers", async () => {
    const response = await app.fetch(
      localRequest("http://localhost/api/score", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: "not json",
      }),
    );
    expect(response.status).toBe(415);
    expectSecurityHeaders(response);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  test("not-found response carries baseline headers", async () => {
    const response = await app.fetch(
      localRequest("http://localhost/not-a-route"),
    );
    expect(response.status).toBe(404);
    expectSecurityHeaders(response);
    expect(response.headers.get("content-type")).toContain("application/json");
  });

  test("no Content-Security-Policy is introduced in this phase", async () => {
    const response = await app.fetch(localRequest("http://localhost/health"));
    expect(response.headers.get("content-security-policy")).toBeNull();
  });
});
