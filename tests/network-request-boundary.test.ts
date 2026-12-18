import { afterEach, describe, expect, test } from "bun:test";
import { connect } from "node:net";
import { createApp, type ScoreService } from "@repopulse/server";
import { createWebFetchHandler } from "../apps/web/src/dev";
import { makeReport } from "./helpers/reports";

/**
 * Phase 5.5.2 / R4 — real HTTP network-level boundary tests.
 *
 * These tests speak raw HTTP over a TCP socket to a real Bun.serve instance so
 * that Bun's own request parsing is exercised, not just direct handler calls.
 */

type BunServer = ReturnType<typeof Bun.serve>;

const servers: BunServer[] = [];

afterEach(() => {
  while (servers.length > 0) {
    servers.pop()?.stop(true);
  }
});

function rawRequest(port: number, payload: string): Promise<string> {
  return new Promise((resolve) => {
    const socket = connect({ host: "127.0.0.1", port });
    let data = "";
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(data);
    };
    socket.setTimeout(3000, finish);
    socket.on("data", (chunk) => {
      data += chunk.toString("latin1");
    });
    socket.on("close", finish);
    socket.on("error", finish);
    socket.write(payload);
  });
}

function statusCode(raw: string): number {
  const firstLine = raw.split("\r\n")[0] ?? "";
  return Number(firstLine.split(" ")[1]);
}

function headerBlock(raw: string): string {
  return raw.split("\r\n\r\n")[0] ?? "";
}

function hasHeader(raw: string, name: string, value: string): boolean {
  const pattern = new RegExp(`^${name}:\\s*${value}\\s*$`, "im");
  return pattern.test(headerBlock(raw));
}

function expectBaselineHeaders(raw: string): void {
  expect(hasHeader(raw, "x-content-type-options", "nosniff")).toBe(true);
  expect(hasHeader(raw, "x-frame-options", "DENY")).toBe(true);
  expect(hasHeader(raw, "referrer-policy", "no-referrer")).toBe(true);
  expect(hasHeader(raw, "permissions-policy", "camera=\\(\\), microphone=\\(\\), geolocation=\\(\\)")).toBe(true);
}

function expectNoPathDisclosure(raw: string): void {
  expect(raw).not.toContain("/data/data");
  expect(raw).not.toContain("apps/server/src");
  expect(raw).not.toContain("apps/web/src");
  expect(raw).not.toContain(" at ");
}

/* -------------------------------------------------------------------------- */
/* API server boundary                                                         */
/* -------------------------------------------------------------------------- */

const scoreService: ScoreService = {
  score: async () => makeReport("acme/demo", { overallScore: 80, coverage: 90 }),
};

function startApi(): { port: number } {
  const app = createApp({ scoreService });
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: app.fetch,
  });
  servers.push(server);
  if (server.port === undefined) throw new Error("API server did not bind a port");
  return { port: server.port };
}

describe("API network boundary — Host and controlled errors", () => {
  test("a normal loopback request still works over the network", async () => {
    const { port } = startApi();
    const raw = await rawRequest(
      port,
      "GET /health HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n",
    );
    expect(statusCode(raw)).toBe(200);
    expect(raw).toContain('"status":"ok"');
  });

  test("HTTP/1.1 requests without Host are rejected before the handler", async () => {
    // Bun's HTTP/1.1 parser rejects a missing Host itself. This documents the
    // runtime boundary; the application never sees the request.
    const { port } = startApi();
    const raw = await rawRequest(
      port,
      "GET /health HTTP/1.1\r\nConnection: close\r\n\r\n",
    );
    expect(statusCode(raw)).toBe(400);
    expectNoPathDisclosure(raw);
  });

  test("HTTP/1.0 requests without Host reach the handler and get a controlled 400", async () => {
    const { port } = startApi();
    const raw = await rawRequest(port, "GET /health HTTP/1.0\r\n\r\n");
    expect(statusCode(raw)).toBe(400);
    expect(raw).toContain('"error":"invalid_host"');
    expectBaselineHeaders(raw);
    expectNoPathDisclosure(raw);
  });

  test("empty, malformed, and duplicate Host values get a controlled 400", async () => {
    const { port } = startApi();
    const hosts = [
      "",
      "bad host",
      "evil.example:notaport",
      "localhost:99999",
      "http://localhost",
      "[::1",
      "localhost, evil.example",
    ];
    for (const host of hosts) {
      const raw = await rawRequest(
        port,
        `GET /health HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`,
      );
      expect(statusCode(raw)).toBe(400);
      expect(raw).toContain('"error":"invalid_host"');
      expectBaselineHeaders(raw);
      expectNoPathDisclosure(raw);
    }
  });

  test("a syntactically valid but disallowed Host gets a controlled 403", async () => {
    const { port } = startApi();
    const raw = await rawRequest(
      port,
      "GET /health HTTP/1.1\r\nHost: attacker.example\r\nConnection: close\r\n\r\n",
    );
    expect(statusCode(raw)).toBe(403);
    expect(raw).toContain('"error":"host_not_allowed"');
    expectBaselineHeaders(raw);
    expectNoPathDisclosure(raw);
  });

  test("cross-site and scheme-mismatched requests are rejected over the network", async () => {
    const { port } = startApi();
    const crossSite = await rawRequest(
      port,
      "GET /health HTTP/1.1\r\nHost: localhost\r\nSec-Fetch-Site: cross-site\r\nConnection: close\r\n\r\n",
    );
    expect(statusCode(crossSite)).toBe(403);
    expect(crossSite).toContain('"error":"cross_origin_rejected"');
    expectBaselineHeaders(crossSite);
    expectNoPathDisclosure(crossSite);

    const schemeMismatch = await rawRequest(
      port,
      "GET /health HTTP/1.1\r\nHost: localhost\r\nOrigin: https://localhost\r\nConnection: close\r\n\r\n",
    );
    expect(statusCode(schemeMismatch)).toBe(403);
    expect(schemeMismatch).toContain('"error":"cross_origin_rejected"');

    const userinfo = await rawRequest(
      port,
      "GET /health HTTP/1.1\r\nHost: localhost\r\nOrigin: http://user@localhost\r\nConnection: close\r\n\r\n",
    );
    expect(statusCode(userinfo)).toBe(403);
  });

  test("a same-origin GET /health and a no-Origin GET still work", async () => {
    const { port } = startApi();
    const sameOrigin = await rawRequest(
      port,
      "GET /health HTTP/1.1\r\nHost: localhost\r\nOrigin: http://localhost\r\nConnection: close\r\n\r\n",
    );
    expect(statusCode(sameOrigin)).toBe(200);
    expect(sameOrigin).toContain('"status":"ok"');

    const noOrigin = await rawRequest(
      port,
      "GET /health HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n",
    );
    expect(statusCode(noOrigin)).toBe(200);
  });
});

/* -------------------------------------------------------------------------- */
/* Development server / proxy boundary                                         */
/* -------------------------------------------------------------------------- */

interface Upstream {
  baseUrl: string;
  hits: () => number;
  seenHeaders: () => Array<[string, string]>;
  seenBody: () => string;
}

function startUpstream(): Upstream {
  let hits = 0;
  let headers: Array<[string, string]> = [];
  let body = "";
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      hits += 1;
      headers = [...request.headers];
      body = await request.text();
      return Response.json({ available: true });
    },
  });
  servers.push(server);
  return {
    baseUrl: `http://127.0.0.1:${server.port}`,
    hits: () => hits,
    seenHeaders: () => headers,
    seenBody: () => body,
  };
}

function startDev(apiBase: string): { port: number } {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: createWebFetchHandler({ apiBase }),
  });
  servers.push(server);
  if (server.port === undefined) throw new Error("dev server did not bind a port");
  return { port: server.port };
}

function postScore(port: number, extraHeaders = ""): string {
  const body = JSON.stringify({ repository: "acme/demo" });
  return (
    `POST /api/score HTTP/1.1\r\n` +
    `Host: localhost:${port}\r\n` +
    `Origin: http://localhost:${port}\r\n` +
    `Content-Type: application/json\r\n` +
    `Content-Length: ${Buffer.byteLength(body)}\r\n` +
    extraHeaders +
    `Connection: close\r\n\r\n` +
    body
  );
}

describe("development server network boundary", () => {
  test("an attacker Host with a matching attacker Origin is rejected and never proxied", async () => {
    const upstream = startUpstream();
    const { port } = startDev(upstream.baseUrl);
    const raw = await rawRequest(
      port,
      `GET /health HTTP/1.1\r\nHost: attacker.example:${port}\r\nOrigin: http://attacker.example:${port}\r\nConnection: close\r\n\r\n`,
    );
    expect(statusCode(raw)).toBe(403);
    expect(raw).toContain('"error":"host_not_allowed"');
    expectBaselineHeaders(raw);
    expectNoPathDisclosure(raw);
    expect(upstream.hits()).toBe(0);
  });

  test("a normal localhost same-origin POST is proxied", async () => {
    const upstream = startUpstream();
    const { port } = startDev(upstream.baseUrl);
    const raw = await rawRequest(port, postScore(port));
    expect(statusCode(raw)).toBe(200);
    expect(upstream.hits()).toBe(1);
    expect(upstream.seenBody()).toContain("acme/demo");
  });

  test("the three permitted loopback Host values are accepted", async () => {
    for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
      const upstream = startUpstream();
      const { port } = startDev(upstream.baseUrl);
      const raw = await rawRequest(
        port,
        `GET /health HTTP/1.1\r\nHost: ${host}:${port}\r\nConnection: close\r\n\r\n`,
      );
      expect(statusCode(raw)).toBe(200);
      expect(upstream.hits()).toBe(1);
    }
  });

  test("a wrong-port Origin is rejected without proxying", async () => {
    const upstream = startUpstream();
    const { port } = startDev(upstream.baseUrl);
    const raw = await rawRequest(
      port,
      `POST /api/score HTTP/1.1\r\nHost: localhost:${port}\r\nOrigin: http://localhost:${port + 1}\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}`,
    );
    expect(statusCode(raw)).toBe(403);
    expect(raw).toContain("cross_origin_rejected");
    expect(upstream.hits()).toBe(0);
  });

  test("an absent Origin is supported for non-browser callers", async () => {
    const upstream = startUpstream();
    const { port } = startDev(upstream.baseUrl);
    const body = JSON.stringify({ repository: "acme/demo" });
    const raw = await rawRequest(
      port,
      `POST /api/score HTTP/1.1\r\nHost: localhost:${port}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`,
    );
    expect(statusCode(raw)).toBe(200);
    expect(upstream.hits()).toBe(1);
  });

  test("cross-site Fetch Metadata is rejected", async () => {
    const upstream = startUpstream();
    const { port } = startDev(upstream.baseUrl);
    const raw = await rawRequest(
      port,
      postScore(port, "Sec-Fetch-Site: cross-site\r\n"),
    );
    expect(statusCode(raw)).toBe(403);
    expect(upstream.hits()).toBe(0);
  });

  test("missing Host over HTTP/1.0 gets a controlled 400 and is not proxied", async () => {
    const upstream = startUpstream();
    const { port } = startDev(upstream.baseUrl);
    const raw = await rawRequest(port, "GET /health HTTP/1.0\r\n\r\n");
    expect(statusCode(raw)).toBe(400);
    expect(raw).toContain('"error":"invalid_host"');
    expectBaselineHeaders(raw);
    expect(upstream.hits()).toBe(0);
  });

  test("malformed and duplicate Host values get a controlled 400 and are not proxied", async () => {
    const upstream = startUpstream();
    const { port } = startDev(upstream.baseUrl);
    for (const host of ["bad host", "evil.example:notaport", "localhost, evil.example", ""]) {
      const raw = await rawRequest(
        port,
        `GET /health HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`,
      );
      expect(statusCode(raw)).toBe(400);
      expect(raw).toContain('"error":"invalid_host"');
      expectBaselineHeaders(raw);
      expect(upstream.hits()).toBe(0);
    }
  });

  test("the proxy does not forward cookies and authorization headers", async () => {
    const upstream = startUpstream();
    const { port } = startDev(upstream.baseUrl);
    const raw = await rawRequest(
      port,
      postScore(
        port,
        "Cookie: session=secret\r\nAuthorization: Bearer secret\r\n",
      ),
    );
    expect(statusCode(raw)).toBe(200);
    const names = upstream.seenHeaders().map(([name]) => name.toLowerCase());
    expect(names).not.toContain("cookie");
    expect(names).not.toContain("authorization");
    expect(JSON.stringify(upstream.seenHeaders())).not.toContain("secret");
  });

  test("cross-site GET requests are rejected before reaching upstream", async () => {
    const upstream = startUpstream();
    const { port } = startDev(upstream.baseUrl);
    const raw = await rawRequest(
      port,
      `GET /health HTTP/1.1\r\nHost: localhost:${port}\r\nSec-Fetch-Site: cross-site\r\nConnection: close\r\n\r\n`,
    );
    expect(statusCode(raw)).toBe(403);
    expect(raw).toContain("cross_origin_rejected");
    expectBaselineHeaders(raw);
    expectNoPathDisclosure(raw);
    expect(upstream.hits()).toBe(0);
  });

  test("a same-origin GET /health request is proxied", async () => {
    const upstream = startUpstream();
    const { port } = startDev(upstream.baseUrl);
    const raw = await rawRequest(
      port,
      `GET /health HTTP/1.1\r\nHost: localhost:${port}\r\nOrigin: http://localhost:${port}\r\nConnection: close\r\n\r\n`,
    );
    expect(statusCode(raw)).toBe(200);
    expect(upstream.hits()).toBe(1);
  });

  test("a scheme-mismatched Origin is rejected without proxying", async () => {
    const upstream = startUpstream();
    const { port } = startDev(upstream.baseUrl);
    const raw = await rawRequest(
      port,
      `POST /api/score HTTP/1.1\r\nHost: localhost:${port}\r\nOrigin: https://localhost:${port}\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}`,
    );
    expect(statusCode(raw)).toBe(403);
    expect(raw).toContain("cross_origin_rejected");
    expect(upstream.hits()).toBe(0);
  });

  test("Origin values with userinfo, path, query, or fragment are rejected", async () => {
    const upstream = startUpstream();
    const { port } = startDev(upstream.baseUrl);
    for (const origin of [
      `http://user@localhost:${port}`,
      `http://localhost:${port}/path`,
      `http://localhost:${port}/?q=1`,
      `http://localhost:${port}/#frag`,
    ]) {
      const raw = await rawRequest(
        port,
        `POST /api/score HTTP/1.1\r\nHost: localhost:${port}\r\nOrigin: ${origin}\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}`,
      );
      expect(statusCode(raw)).toBe(403);
      expect(raw).toContain("cross_origin_rejected");
    }
    expect(upstream.hits()).toBe(0);
  });
});
