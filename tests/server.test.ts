import { describe, expect, test } from "bun:test";
import { createApp } from "@repopulse/server";
import { localRequest } from "./helpers/local-request";

describe("API scaffold", () => {
  const app = createApp();

  test("GET /health reports phase 5 and ok", async () => {
    const response = await app.fetch(
      localRequest("http://localhost/health"),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain(
      "application/json",
    );
    expect(response.headers.get("cache-control")).toBe("no-store");

    const body = (await response.json()) as {
      name: string;
      version: string;
      phase: number;
      status: string;
    };

    expect(body).toEqual({
      name: "RepoPulse",
      version: "0.6.0",
      phase: 5,
      status: "ok",
    });
  });

  test("unknown routes return a structured 404", async () => {
    const response = await app.fetch(
      localRequest("http://localhost/not-a-route", { method: "POST" }),
    );
    expect(response.status).toBe(404);

    const body = (await response.json()) as { error: string; message: string };
    expect(body.error).toBe("not_found");
    expect(body.message).toContain("POST /not-a-route");
  });
});
