import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  DEPENDENCY_INTELLIGENCE_LIMITATIONS,
  type DependencyIntelligenceDTO,
} from "@repopulse/shared";
import {
  ApiClient,
  type ApiResponse,
} from "../apps/web/src/api/client";
import { isDependencyIntelligenceDTO } from "../apps/web/src/api/validate";
import {
  DependencySection,
  dependencyResultHtml,
  type DependencySectionElement,
} from "../apps/web/src/components/DependencySection";
import {
  enTranslations,
  faTranslations,
  getTranslations,
} from "../apps/web/src/i18n/translations";
import {
  makeDependencyDTO,
  makeEmptyDependencyDTO,
  makeMixedDependencyDTO,
} from "./helpers/dependencies";

type BunServer = ReturnType<typeof Bun.serve>;
const servers: BunServer[] = [];

afterEach(() => {
  while (servers.length > 0) {
    servers.pop()?.stop(true);
  }
});

function serve(
  fetch: (request: Request) => Response | Promise<Response>,
): { baseUrl: string } {
  const server = Bun.serve({ port: 0, fetch });
  servers.push(server);
  return { baseUrl: `http://127.0.0.1:${server.port}` };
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

describe("isDependencyIntelligenceDTO", () => {
  test("accepts valid present, mixed, missing, and unavailable DTOs", () => {
    expect(isDependencyIntelligenceDTO(makeDependencyDTO())).toBe(true);
    expect(isDependencyIntelligenceDTO(makeMixedDependencyDTO())).toBe(true);
    expect(isDependencyIntelligenceDTO(makeEmptyDependencyDTO("missing"))).toBe(true);
    expect(isDependencyIntelligenceDTO(makeEmptyDependencyDTO("unavailable"))).toBe(true);
  });

  test("accepts schema-supported non-parsed statuses with null counts and empty declarations", () => {
    const statuses = [
      ["unsupported", "unsupportedManifests"],
      ["unavailable", "unavailableManifests"],
      ["too_large", "tooLargeManifests"],
      ["invalid", "invalidManifests"],
      ["not_analyzed", "notAnalyzedManifests"],
    ] as const;
    for (const [status, summaryField] of statuses) {
      const dto = makeDependencyDTO();
      const manifest = dto.manifests[0]!;
      manifest.analysisStatus = status;
      manifest.declarations = [];
      manifest.statusReason = status === "too_large" ? "manifest_too_large" : status;
      dto.summary.parsedManifests = 0;
      dto.summary[summaryField] = 1;
      dto.summary.observedDeclarations = 0;
      expect(isDependencyIntelligenceDTO(dto)).toBe(true);
    }
  });

  test("rejects malformed top-level payloads", () => {
    expect(isDependencyIntelligenceDTO(null)).toBe(false);
    expect(isDependencyIntelligenceDTO([])).toBe(false);
    expect(isDependencyIntelligenceDTO({})).toBe(false);
    expect(
      isDependencyIntelligenceDTO({ ...makeDependencyDTO(), schemaVersion: "2.0" }),
    ).toBe(false);
    expect(
      isDependencyIntelligenceDTO({
        ...makeDependencyDTO(),
        generatedAt: "x".repeat(129),
      }),
    ).toBe(false);
    expect(
      isDependencyIntelligenceDTO({
        ...makeDependencyDTO(),
        repository: { ...makeDependencyDTO().repository, htmlUrl: "" },
      }),
    ).toBe(false);
    expect(
      isDependencyIntelligenceDTO({
        ...makeDependencyDTO(),
        limitations: ["x".repeat(1_001)],
      }),
    ).toBe(false);
    expect(
      isDependencyIntelligenceDTO({
        ...makeDependencyDTO(),
        limitations: Array.from({ length: 33 }, () => "limit"),
      }),
    ).toBe(false);
    expect(
      isDependencyIntelligenceDTO({
        ...makeDependencyDTO(),
        warnings: Array.from({ length: 101 }, () => ({
          code: "warn",
          message: "message",
          manifestPath: null,
        })),
      }),
    ).toBe(false);
  });

  test("rejects invalid inventory truncation and status invariants", () => {
    const truncatedNoReason = makeDependencyDTO();
    truncatedNoReason.inventory.treeTruncated = true;
    truncatedNoReason.inventory.isLowerBound = true;
    expect(isDependencyIntelligenceDTO(truncatedNoReason)).toBe(false);

    const truncatedNotLowerBound = makeDependencyDTO();
    truncatedNotLowerBound.inventory.treeTruncated = true;
    truncatedNotLowerBound.inventory.treeTruncatedReason = "github";
    expect(isDependencyIntelligenceDTO(truncatedNotLowerBound)).toBe(false);

    const reasonWithoutTruncation = makeDependencyDTO();
    reasonWithoutTruncation.inventory.treeTruncatedReason = "entry_limit";
    expect(isDependencyIntelligenceDTO(reasonWithoutTruncation)).toBe(false);

    const unavailableWithCounts = makeEmptyDependencyDTO("unavailable");
    unavailableWithCounts.inventory.manifestCount = 0;
    expect(isDependencyIntelligenceDTO(unavailableWithCounts)).toBe(false);

    const unavailableWithSummaryNumbers = makeEmptyDependencyDTO("unavailable");
    unavailableWithSummaryNumbers.summary.parsedManifests = 0;
    expect(isDependencyIntelligenceDTO(unavailableWithSummaryNumbers)).toBe(false);

    const unavailableWithManifest = makeEmptyDependencyDTO("unavailable");
    unavailableWithManifest.manifests = makeDependencyDTO().manifests;
    expect(isDependencyIntelligenceDTO(unavailableWithManifest)).toBe(false);

    const presentEmpty = makeDependencyDTO();
    presentEmpty.manifests = [];
    presentEmpty.inventory.manifestCount = 0;
    presentEmpty.inventory.packageRootCount = 0;
    presentEmpty.inventory.ecosystems = [];
    presentEmpty.summary.parsedManifests = 0;
    presentEmpty.summary.observedDeclarations = 0;
    expect(isDependencyIntelligenceDTO(presentEmpty)).toBe(false);

    const missingWithManifest = makeEmptyDependencyDTO("missing");
    missingWithManifest.manifests = makeDependencyDTO().manifests;
    expect(isDependencyIntelligenceDTO(missingWithManifest)).toBe(false);

    const duplicateEcosystem = makeDependencyDTO();
    duplicateEcosystem.inventory.ecosystems = [
      { id: "nodejs", packageRootCount: 1 },
      { id: "nodejs", packageRootCount: 1 },
    ];
    expect(isDependencyIntelligenceDTO(duplicateEcosystem)).toBe(false);
  });

  test("rejects cross-field inventory, ecosystem, and summary mismatches", () => {
    const countMismatch = makeDependencyDTO();
    countMismatch.inventory.manifestCount = 2;
    expect(isDependencyIntelligenceDTO(countMismatch)).toBe(false);

    const rootMismatch = makeDependencyDTO();
    rootMismatch.inventory.packageRootCount = 2;
    expect(isDependencyIntelligenceDTO(rootMismatch)).toBe(false);

    const ecosystemMismatch = makeDependencyDTO();
    ecosystemMismatch.inventory.ecosystems = [
      { id: "nodejs", packageRootCount: 2 },
    ];
    expect(isDependencyIntelligenceDTO(ecosystemMismatch)).toBe(false);

    const ecosystemCountMismatch = makeDependencyDTO();
    ecosystemCountMismatch.inventory.ecosystems = [];
    expect(isDependencyIntelligenceDTO(ecosystemCountMismatch)).toBe(false);

    const summaryCountMismatch = makeDependencyDTO();
    summaryCountMismatch.summary.parsedManifests = 0;
    expect(isDependencyIntelligenceDTO(summaryCountMismatch)).toBe(false);

    const observedMismatch = makeDependencyDTO();
    observedMismatch.summary.observedDeclarations = 0;
    expect(isDependencyIntelligenceDTO(observedMismatch)).toBe(false);

    const negativeSummary = makeDependencyDTO();
    negativeSummary.summary.parsedManifests = -1;
    expect(isDependencyIntelligenceDTO(negativeSummary)).toBe(false);
  });

  test("rejects malformed manifest, declaration, diagnostic, and bounds violations", () => {
    const wrongDetection = makeDependencyDTO();
    (wrongDetection.manifests[0] as { detection: string }).detection = "guess";
    expect(isDependencyIntelligenceDTO(wrongDetection)).toBe(false);

    const emptyPath = makeDependencyDTO();
    emptyPath.manifests[0]!.path = "";
    expect(isDependencyIntelligenceDTO(emptyPath)).toBe(false);

    const longPath = makeDependencyDTO();
    longPath.manifests[0]!.path = "x".repeat(1_025);
    expect(isDependencyIntelligenceDTO(longPath)).toBe(false);

    const negativeSize = makeDependencyDTO();
    negativeSize.manifests[0]!.sizeBytes = -1;
    expect(isDependencyIntelligenceDTO(negativeSize)).toBe(false);

    const badStatus = makeDependencyDTO();
    (badStatus.manifests[0] as { analysisStatus: string }).analysisStatus =
      "installed";
    expect(isDependencyIntelligenceDTO(badStatus)).toBe(false);

    const declarationOnUnsupported = makeDependencyDTO();
    declarationOnUnsupported.manifests[0]!.analysisStatus = "unsupported";
    expect(isDependencyIntelligenceDTO(declarationOnUnsupported)).toBe(false);

    const declarationPathMismatch = makeDependencyDTO();
    declarationPathMismatch.manifests[0]!.declarations[0]!.manifestPath =
      "other/package.json";
    expect(isDependencyIntelligenceDTO(declarationPathMismatch)).toBe(false);

    const declarationEcosystemMismatch = makeDependencyDTO();
    declarationEcosystemMismatch.manifests[0]!.declarations[0]!.ecosystem =
      "python";
    expect(isDependencyIntelligenceDTO(declarationEcosystemMismatch)).toBe(false);

    const declarationRootMismatch = makeDependencyDTO();
    declarationRootMismatch.manifests[0]!.declarations[0]!.packageRoot = "sub";
    expect(isDependencyIntelligenceDTO(declarationRootMismatch)).toBe(false);

    const declarationBadGroup = makeDependencyDTO();
    (declarationBadGroup.manifests[0]!.declarations[0] as { group: string }).group =
      "production";
    expect(isDependencyIntelligenceDTO(declarationBadGroup)).toBe(false);

    const longName = makeDependencyDTO();
    longName.manifests[0]!.declarations[0]!.name = "x".repeat(257);
    expect(isDependencyIntelligenceDTO(longName)).toBe(false);

    const longConstraint = makeDependencyDTO();
    longConstraint.manifests[0]!.declarations[0]!.constraint = "x".repeat(513);
    expect(isDependencyIntelligenceDTO(longConstraint)).toBe(false);

    const tooManyDiagnostics = makeDependencyDTO();
    tooManyDiagnostics.manifests[0]!.diagnostics = Array.from(
      { length: 51 },
      () => ({ code: "diag", message: "message", manifestPath: "package.json" }),
    );
    expect(isDependencyIntelligenceDTO(tooManyDiagnostics)).toBe(false);

    const badDiagnostic = makeDependencyDTO();
    badDiagnostic.warnings = [
      { code: "", message: "message", manifestPath: null },
    ];
    expect(isDependencyIntelligenceDTO(badDiagnostic)).toBe(false);
  });
});

describe("ApiClient.dependencies", () => {
  test("POSTs the repository to /api/dependencies and returns validated DTO data", async () => {
    const seen: {
      method: string;
      path: string;
      contentType: string | null;
      body: unknown;
    }[] = [];
    const { baseUrl } = serve(async (request) => {
      seen.push({
        method: request.method,
        path: new URL(request.url).pathname,
        contentType: request.headers.get("content-type"),
        body: JSON.parse(await request.text()),
      });
      return json(makeDependencyDTO());
    });

    const response = await new ApiClient({ baseUrl }).dependencies("acme/demo");

    expect(response.error).toBeNull();
    expect(response.data?.inventory.status).toBe("present");
    expect(response.data?.manifests[0]?.declarations[0]?.name).toBe("react");
    expect(seen).toEqual([
      {
        method: "POST",
        path: "/api/dependencies",
        contentType: "application/json",
        body: { repository: "acme/demo" },
      },
    ]);
  });

  test("rejects an invalid Dependency Intelligence payload at runtime", async () => {
    const invalid = makeDependencyDTO();
    invalid.inventory.manifestCount = 99;
    const { baseUrl } = serve(() => json(invalid));

    const response = await new ApiClient({ baseUrl }).dependencies("acme/demo");

    expect(response.data).toBeNull();
    expect(response.error?.code).toBe("invalid_response");
    expect(response.error?.status).toBe(502);
  });

  test("preserves structured upstream error codes", async () => {
    const { baseUrl } = serve(() =>
      json(
        { error: "github_rate_limited", message: "rate limited" },
        { status: 429, headers: { "retry-after": "30" } },
      ),
    );

    const response = await new ApiClient({ baseUrl }).dependencies("acme/demo");

    expect(response.data).toBeNull();
    expect(response.error?.code).toBe("github_rate_limited");
    expect(response.error?.status).toBe(429);
    expect(response.error?.retryAfterSeconds).toBe(30);
  });
});

describe("dependencyResultHtml presentation", () => {
  test("renders inventory, manifests, declarations, notices, and localization", () => {
    const en = dependencyResultHtml(makeMixedDependencyDTO(), "en");
    expect(en).toContain("acme/demo");
    expect(en).toContain("Present");
    expect(en).toContain("Manifests discovered");
    expect(en).toContain("Package roots");
    expect(en).toContain("Truncation reason");
    expect(en).toContain("Collection entry limit");
    expect(en).toContain("Observed counts are a lower bound");
    expect(en).toContain("Ecosystems (package roots)");
    expect(en).toContain("nodejs");
    expect(en).toContain("python");
    expect(en).toContain("Manifest analysis summary");
    expect(en).toContain("Parsed manifests");
    expect(en).toContain("Partial manifests");
    expect(en).toContain("Observed declarations");
    expect(en).toContain("Detected manifests");
    expect(en).toContain("package.json");
    expect(en).toContain("services/api/requirements.txt");
    expect(en).toContain("react");
    expect(en).toContain("^18.2.0");
    expect(en).toContain("typescript");
    expect(en).toContain("Development");
    expect(en).toContain("Unsupported requirement syntax was not interpreted.");
    expect(en).toContain("Dependency declarations");
    expect(en).toContain("Diagnostics");
    expect(en).toContain("Warnings");
    expect(en).toContain("The collected repository tree was truncated by the entry limit.");
    expect(en).toContain("Limitations");
    expect(en).toContain(DEPENDENCY_INTELLIGENCE_LIMITATIONS[0]);
    expect(en).not.toMatch(/#[0-9a-fA-F]{3,8}/);

    const fa = dependencyResultHtml(makeMixedDependencyDTO(), "fa");
    expect(fa).toContain("موجود");
    expect(fa).toContain("مانیفست‌های کشف‌شده");
    expect(fa).toContain("ریشه‌های بسته");
    expect(fa).toContain("هشدارها");
    expect(fa).toContain("محدودیت‌ها");
    expect(fa).toContain("package.json");
  });

  test("renders missing inventory as an explicit non-absence empty state", () => {
    const html = dependencyResultHtml(makeEmptyDependencyDTO("missing"), "en");
    expect(html).toContain("Not detected");
    expect(html).toContain("No supported manifest was detected");
    expect(html).toContain("does not establish that the repository has no dependencies");
    expect(html).toContain('class="dependency-empty"');
    expect(html).not.toContain('class="dependency-manifest"');
  });

  test("renders unavailable inventory with N/A values instead of fabricated zeros", () => {
    const html = dependencyResultHtml(makeEmptyDependencyDTO("unavailable"), "en");
    expect(html).toContain("Unavailable");
    expect(html).toContain("shown as N/A instead of zero");
    expect(html).toContain("No ecosystems detected");
    expect(html).toContain('class="dependency-empty"');
    expect(html).not.toContain('<dd class="bidi-isolate" dir="ltr">0</dd>');
    expect(html).toContain('<dd class="bidi-isolate" dir="ltr">N/A</dd>');
  });

  test("escapes hostile values and refuses unsafe repository links", () => {
    const hostile = makeDependencyDTO();
    hostile.repository.htmlUrl = "javascript:alert(1)";
    hostile.repository.fullName = '<img src=x onerror="alert(2)">';
    hostile.manifests[0]!.path = "<script>alert(3)</script>";
    hostile.manifests[0]!.declarations[0]!.name = '<b onmouseover="alert(4)">';
    hostile.manifests[0]!.declarations[0]!.constraint = '"><svg onload="alert(5)">';
    hostile.warnings = [
      {
        code: "<em>warn</em>",
        message: "<script>alert(6)</script>",
        manifestPath: null,
      },
    ];

    const html = dependencyResultHtml(hostile, "en");

    expect(html).not.toContain("<script>");
    expect(html).not.toMatch(/<img[\s>]/i);
    expect(html).not.toMatch(/<svg[\s>]/i);
    expect(html).not.toMatch(/<[^>]+\son\w+\s*=/i);
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("<a ");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(2)&quot;&gt;");
  });

  test("exposes localized section strings in both languages", () => {
    expect(getTranslations("en").dependency.title).toBe("Dependency Intelligence");
    expect(getTranslations("fa").dependency.title).toBe("هوشمندی وابستگی‌ها");
    expect(enTranslations.dependency.inventoryNote.missing).toContain("does not establish");
    expect(faTranslations.dependency.inventoryNote.unavailable).toContain("نامشخص");
  });
});

class StubElement {
  className = "";
  innerHTML = "";
  textContent = "";
  hidden = false;
  disabled = false;
  value = "";
  placeholder = "";
  focused = false;
  attributes = new Map<string, string>();
  listeners = new Map<string, Array<(event: unknown) => void>>();

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const existing = this.listeners.get(type) ?? [];
    existing.push(listener);
    this.listeners.set(type, existing);
  }

  dispatch(type: string, event: unknown = {}): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }

  focus(): void {
    this.focused = true;
  }

  replaceChildren(): void {
    this.innerHTML = "";
  }

  querySelector(_selector: string): StubElement | null {
    return null;
  }
}

interface DependencySectionHarness {
  section: DependencySectionElement;
  elements: {
    headingTitle: StubElement;
    headingSubtitle: StubElement;
    form: StubElement;
    label: StubElement;
    input: StubElement;
    submitButton: StubElement;
    error: StubElement;
    status: StubElement;
    results: StubElement;
  };
}

function createHarness(apiClient: ApiClient, locale: "fa" | "en" = "en"): DependencySectionHarness {
  const elements = {
    headingTitle: new StubElement(),
    headingSubtitle: new StubElement(),
    form: new StubElement(),
    label: new StubElement(),
    input: new StubElement(),
    submitButton: new StubElement(),
    error: new StubElement(),
    status: new StubElement(),
    results: new StubElement(),
  };
  elements.error.hidden = true;

  const sectionStub = new StubElement();
  sectionStub.querySelector = (selector: string): StubElement | null => {
    switch (selector) {
      case "#dependency-title":
        return elements.headingTitle;
      case ".section-subtitle":
        return elements.headingSubtitle;
      case "form":
        return elements.form;
      case "label":
        return elements.label;
      case ".dependency-input":
        return elements.input;
      case ".dependency-submit":
        return elements.submitButton;
      case ".dependency-error":
        return elements.error;
      case ".dependency-status":
        return elements.status;
      case ".dependency-results":
        return elements.results;
      default:
        return null;
    }
  };

  const globalRecord = globalThis as unknown as Record<string, unknown>;
  const previousDocument = globalRecord.document;
  globalRecord.document = {
    createElement: () => sectionStub,
  };
  let section: DependencySectionElement;
  try {
    section = DependencySection({ locale, apiClient });
  } finally {
    if (previousDocument === undefined) {
      delete globalRecord.document;
    } else {
      globalRecord.document = previousDocument;
    }
  }

  return { section, elements };
}

function submitEvent(): { preventDefault(): void } {
  return { preventDefault() {} };
}

describe("DependencySection state handling", () => {
  test("shows loading then success, preserves input across locale updates, and disposes", async () => {
    let resolveResponse!: (value: ApiResponse<DependencyIntelligenceDTO>) => void;
    const pending = new Promise<ApiResponse<DependencyIntelligenceDTO>>(
      (resolve) => {
        resolveResponse = resolve;
      },
    );
    const requested: string[] = [];
    let aborted = false;
    const client = {
      dependencies(repository: string): Promise<ApiResponse<DependencyIntelligenceDTO>> {
        requested.push(repository);
        return pending;
      },
      abort(): void {
        aborted = true;
      },
    } as unknown as ApiClient;

    const { section, elements } = createHarness(client, "en");
    elements.input.value = "  acme/demo  ";
    elements.form.dispatch("submit", submitEvent());

    expect(requested).toEqual(["acme/demo"]);
    expect(elements.input.disabled).toBe(true);
    expect(elements.submitButton.disabled).toBe(true);
    expect(elements.submitButton.getAttribute("aria-busy")).toBe("true");
    expect(elements.results.getAttribute("aria-busy")).toBe("true");
    expect(elements.status.innerHTML).toContain("Inspecting dependency manifests");
    expect(elements.status.innerHTML).toContain("spinner");

    resolveResponse({ data: makeDependencyDTO(), error: null });
    await pending;
    await Promise.resolve();

    expect(elements.input.disabled).toBe(false);
    expect(elements.submitButton.disabled).toBe(false);
    expect(elements.results.innerHTML).toContain("package.json");
    expect(elements.results.innerHTML).toContain("react");
    expect(elements.status.innerHTML).toBe("");
    expect(elements.error.hidden).toBe(true);

    section.setLocale("fa");
    expect(elements.input.value).toBe("  acme/demo  ");
    expect(elements.headingTitle.textContent).toBe("هوشمندی وابستگی‌ها");
    expect(elements.submitButton.textContent).toBe("بررسی وابستگی‌ها");
    expect(elements.results.innerHTML).toContain("مانیفست‌های شناسایی‌شده");

    section.dispose();
    expect(aborted).toBe(true);
  });

  test("validates input locally and returns to the valid state on edit", () => {
    let called = 0;
    const client = {
      async dependencies(): Promise<ApiResponse<DependencyIntelligenceDTO>> {
        called += 1;
        return { data: makeDependencyDTO(), error: null };
      },
      abort(): void {},
    } as unknown as ApiClient;

    const { elements } = createHarness(client, "en");
    elements.input.value = "not a repository";
    elements.form.dispatch("submit", submitEvent());

    expect(called).toBe(0);
    expect(elements.error.hidden).toBe(false);
    expect(elements.error.textContent).toBe("Invalid repository identifier");
    expect(elements.input.getAttribute("aria-invalid")).toBe("true");
    expect(elements.input.focused).toBe(true);

    elements.input.value = "acme/demo";
    elements.input.dispatch("input");
    expect(elements.error.hidden).toBe(true);
    expect(elements.input.getAttribute("aria-invalid")).toBeNull();
  });

  test("renders structured server errors and thrown failures without stale results", async () => {
    let next: () => Promise<ApiResponse<DependencyIntelligenceDTO>> = async () => ({
      data: null,
      error: { code: "github_rate_limited", message: "slow down", status: 429 },
    });
    const client = {
      dependencies(): Promise<ApiResponse<DependencyIntelligenceDTO>> {
        return next();
      },
      abort(): void {},
    } as unknown as ApiClient;

    const { elements } = createHarness(client, "en");
    elements.input.value = "acme/demo";
    elements.form.dispatch("submit", submitEvent());
    await Promise.resolve();
    await Promise.resolve();

    expect(elements.error.hidden).toBe(false);
    expect(elements.error.textContent).toContain("rate limit");
    expect(elements.results.innerHTML).toBe("");
    expect(elements.input.getAttribute("aria-invalid")).toBeNull();

    next = async () => {
      throw new Error("network down");
    };
    elements.form.dispatch("submit", submitEvent());
    await Promise.resolve();
    await Promise.resolve();

    expect(elements.error.textContent).toBe("Dependency Intelligence could not be loaded");
    expect(elements.input.disabled).toBe(false);
  });

  test("renders the missing-inventory empty state as a successful response", async () => {
    const client = {
      async dependencies(): Promise<ApiResponse<DependencyIntelligenceDTO>> {
        return { data: makeEmptyDependencyDTO("missing"), error: null };
      },
      abort(): void {},
    } as unknown as ApiClient;

    const { elements } = createHarness(client, "en");
    elements.input.value = "acme/empty";
    elements.form.dispatch("submit", submitEvent());
    await Promise.resolve();
    await Promise.resolve();

    expect(elements.error.hidden).toBe(true);
    expect(elements.results.innerHTML).toContain('class="dependency-empty"');
    expect(elements.results.innerHTML).toContain("does not establish");
  });
});

describe("Dependency Intelligence web integration guards", () => {
  const componentSource = readFileSync(
    new URL("../apps/web/src/components/DependencySection.ts", import.meta.url),
    "utf8",
  );
  const dashboardSource = readFileSync(
    new URL("../apps/web/src/components/Dashboard.ts", import.meta.url),
    "utf8",
  );
  const styles = readFileSync(
    new URL("../apps/web/styles.css", import.meta.url),
    "utf8",
  );

  test("dashboard wires the section into composition, locale updates, and disposal", () => {
    expect(dashboardSource).toContain("import { DependencySection");
    expect(dashboardSource).toContain("const dependencies: DependencySectionElement = DependencySection({");
    expect(dashboardSource).toContain("content.appendChild(dependencies)");
    expect(dashboardSource).toContain("dependencies.setLocale(currentLocale)");
    expect(dashboardSource).toContain("dependencies.dispose()");
    expect(componentSource).toContain("section.setLocale =");
    expect(componentSource).toContain("section.dispose =");
  });

  test("component uses accessible controls and localized token-based styles", () => {
    expect(componentSource).toContain(
      'setAttribute("aria-labelledby", "dependency-title")',
    );
    expect(componentSource).toContain('role="status"');
    expect(componentSource).toContain('aria-live="polite"');
    expect(componentSource).toContain('role="alert"');
    expect(componentSource).toContain('aria-busy');
    expect(componentSource).toContain('aria-invalid');
    expect(componentSource).toContain('<label for="dependency-repo-input"');
    expect(componentSource).toContain('type="submit"');
    expect(componentSource).not.toMatch(/[\u0600-\u06FF]/);
    expect(componentSource).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    expect(componentSource).not.toMatch(/rgba?\(/);
    expect(componentSource).not.toMatch(/localStorage|GITHUB_TOKEN|Authorization/i);

    expect(styles).toContain(".dependency-section");
    expect(styles).toContain(".dependency-badge");
    expect(styles).toContain(".dependency-table-wrapper");
    expect(styles).toMatch(
      /@media \(max-width: 640px\) \{[\s\S]*?\.dependency-inventory-grid,\s*\.dependency-manifest-meta,\s*\.dependency-summary-grid\s*\{[^}]*grid-template-columns:\s*1fr;/s,
    );
    const dependencyStyles = styles.slice(
      styles.indexOf("Dependency Intelligence section"),
    );
    expect(dependencyStyles).toContain("var(--bg)");
    expect(dependencyStyles).toContain("var(--surface-elevated)");
    expect(dependencyStyles).toContain("var(--border)");
    expect(dependencyStyles).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    expect(dependencyStyles).not.toMatch(/rgba?\(/);
  });
});
