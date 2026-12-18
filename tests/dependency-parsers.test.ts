import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  DEPENDENCIES_PACKAGE_NAME,
  DEPENDENCIES_STATUS,
  DEPENDENCY_PARSER_FORMATS,
  DEPENDENCY_PARSER_MAX_CONSTRAINT_LENGTH,
  DEPENDENCY_PARSER_MAX_DECLARATIONS,
  DEPENDENCY_PARSER_MAX_DIAGNOSTICS,
  DEPENDENCY_PARSER_MAX_INPUT_BYTES,
  DEPENDENCY_PARSER_MAX_LINE_LENGTH,
  DEPENDENCY_PARSER_MAX_LINES,
  DEPENDENCY_PARSER_MAX_NAME_LENGTH,
  DEPENDENCY_PARSER_MAX_TOKENS,
  parseComposerJson,
  parseGoMod,
  parsePackageJson,
  parseRequirementsTxt,
  type DependencyParser,
  type DependencyParserMetadata,
} from "@repopulse/dependencies";
import type { DependencyManifestDTO } from "@repopulse/shared";

const PACKAGE_META: DependencyParserMetadata = {
  path: "package.json",
  packageRoot: "",
  blobSha: "a".repeat(40),
  sizeBytes: 512,
};

const COMPOSER_META: DependencyParserMetadata = {
  path: "composer.json",
  packageRoot: "backend",
  blobSha: "b".repeat(40),
  sizeBytes: 256,
};

const GO_META: DependencyParserMetadata = {
  path: "go.mod",
  packageRoot: "",
  blobSha: "c".repeat(40),
  sizeBytes: 128,
};

const REQUIREMENTS_META: DependencyParserMetadata = {
  path: "requirements.txt",
  packageRoot: "service",
  blobSha: "d".repeat(40),
  sizeBytes: 64,
};

function fixtureText(name: string): string {
  return readFileSync(
    new URL(`./fixtures/dependencies/${name}`, import.meta.url),
    "utf8",
  );
}

function triple(
  result: DependencyManifestDTO,
): Array<[string, string, string | null]> {
  return result.declarations.map((entry) => [
    entry.name,
    entry.group,
    entry.constraint,
  ]);
}

function diagnosticCodes(result: DependencyManifestDTO): string[] {
  return result.diagnostics.map((entry) => entry.code);
}

import type { DependencyEcosystemId } from "@repopulse/shared";

const JSON_PARSERS: ReadonlyArray<{
  label: string;
  parse: DependencyParser;
  metadata: DependencyParserMetadata;
  group: string;
  format: string;
  ecosystem: DependencyEcosystemId;
}> = [
  {
    label: "package.json",
    parse: parsePackageJson,
    metadata: PACKAGE_META,
    group: "dependencies",
    format: DEPENDENCY_PARSER_FORMATS.packageJson,
    ecosystem: "nodejs",
  },
  {
    label: "composer.json",
    parse: parseComposerJson,
    metadata: COMPOSER_META,
    group: "require",
    format: DEPENDENCY_PARSER_FORMATS.composerJson,
    ecosystem: "php",
  },
];

describe("dependency parser package and shared limits", () => {
  test("exports package metadata and fixed documented limits", () => {
    expect(DEPENDENCIES_PACKAGE_NAME).toBe("@repopulse/dependencies");
    expect(DEPENDENCIES_STATUS).toBe("implemented");
    expect(DEPENDENCY_PARSER_FORMATS).toEqual({
      packageJson: "package-json",
      composerJson: "composer-json",
      goMod: "go-mod",
      requirementsTxt: "requirements-txt",
    });
    expect(DEPENDENCY_PARSER_MAX_INPUT_BYTES).toBe(256 * 1024);
    expect(DEPENDENCY_PARSER_MAX_LINES).toBe(10_000);
    expect(DEPENDENCY_PARSER_MAX_LINE_LENGTH).toBe(2_048);
    expect(DEPENDENCY_PARSER_MAX_TOKENS).toBe(20_000);
    expect(DEPENDENCY_PARSER_MAX_NAME_LENGTH).toBe(256);
    expect(DEPENDENCY_PARSER_MAX_CONSTRAINT_LENGTH).toBe(512);
    expect(DEPENDENCY_PARSER_MAX_DECLARATIONS).toBe(2_000);
    expect(DEPENDENCY_PARSER_MAX_DIAGNOSTICS).toBe(50);
  });
});

describe("package.json parser", () => {
  test("parses a minimal manifest and propagates explicit metadata", () => {
    const result = parsePackageJson("{}", PACKAGE_META);
    expect(result).toEqual({
      detection: "detected",
      path: "package.json",
      packageRoot: "",
      ecosystem: "nodejs",
      format: "package-json",
      blobSha: PACKAGE_META.blobSha ?? "",
      sizeBytes: 512,
      analysisStatus: "parsed",
      statusReason: null,
      declarations: [],
      diagnostics: [],
    });
  });

  test("defaults optional metadata fields safely", () => {
    const result = parsePackageJson("{}", {
      path: "package.json",
      packageRoot: "packages/app",
    });
    expect(result.path).toBe("package.json");
    expect(result.packageRoot).toBe("packages/app");
    expect(result.blobSha).toBe("");
    expect(result.sizeBytes).toBeNull();
  });

  test("parses all supported groups and preserves duplicate names across groups", () => {
    const result = parsePackageJson(fixtureText("package.json"), PACKAGE_META);
    expect(result.analysisStatus).toBe("parsed");
    expect(result.statusReason).toBeNull();
    expect(result.format).toBe("package-json");
    expect(result.ecosystem).toBe("nodejs");
    expect(diagnosticCodes(result)).toEqual([]);
    expect(triple(result)).toEqual([
      ["@scope/pkg", "runtime", "~1.4.0"],
      ["react", "runtime", "^18.2.0"],
      ["typescript", "development", "^5.9.0"],
      ["react", "peer", ">=18"],
      ["fsevents", "optional", "^2.3.3"],
    ]);
    expect(result.declarations.every((entry) => entry.manifestPath === "package.json")).toBe(true);
    expect(result.declarations.every((entry) => entry.packageRoot === "")).toBe(true);
    expect(JSON.stringify(result)).not.toContain("ignored");
  });

  test("accepts empty and missing optional groups", () => {
    const empty = parsePackageJson(
      '{"dependencies":{},"devDependencies":{}}',
      PACKAGE_META,
    );
    expect(empty.analysisStatus).toBe("parsed");
    expect(empty.declarations).toEqual([]);

    const minimal = parsePackageJson(
      '{"dependencies":{"only":"1.0.0"}}',
      PACKAGE_META,
    );
    expect(minimal.analysisStatus).toBe("parsed");
    expect(triple(minimal)).toEqual([["only", "runtime", "1.0.0"]]);
  });

  test("rejects invalid JSON without exposing raw content", () => {
    const marker = "RAW_SECRET_MARKER";
    const result = parsePackageJson(
      `{"dependencies":{"a":"1"} ${marker}`,
      PACKAGE_META,
    );
    expect(result.analysisStatus).toBe("invalid");
    expect(result.statusReason).toBe("invalid_json");
    expect(result.declarations).toEqual([]);
    expect(diagnosticCodes(result)).toEqual(["invalid_json"]);
    expect(JSON.stringify(result)).not.toContain(marker);
  });

  test("rejects non-object roots", () => {
    for (const input of ["[]", "null", '"value"', "42", "true"]) {
      const result = parsePackageJson(input, PACKAGE_META);
      expect(result.analysisStatus).toBe("invalid");
      expect(result.statusReason).toBe("invalid_root");
      expect(result.declarations).toEqual([]);
      expect(diagnosticCodes(result)).toEqual(["invalid_root"]);
    }
  });

  test("skips non-string constraints and reports partial", () => {
    const result = parsePackageJson(
      JSON.stringify({
        dependencies: {
          good: "^1.0.0",
          number: 1,
          object: { version: "1" },
          boolean: true,
          nil: null,
          array: ["1"],
        },
      }),
      PACKAGE_META,
    );
    expect(result.analysisStatus).toBe("partial");
    expect(result.statusReason).toBe("partial_analysis");
    expect(triple(result)).toEqual([["good", "runtime", "^1.0.0"]]);
    expect(
      diagnosticCodes(result).filter((code) => code === "invalid_constraint_type"),
    ).toHaveLength(5);
  });

  test("reports malformed groups and still parses valid groups", () => {
    const result = parsePackageJson(
      '{"dependencies":["bad"],"devDependencies":"bad","peerDependencies":{"ok":"1.2.3"}}',
      PACKAGE_META,
    );
    expect(result.analysisStatus).toBe("partial");
    expect(triple(result)).toEqual([["ok", "peer", "1.2.3"]]);
    expect(
      diagnosticCodes(result).filter((code) => code === "invalid_group"),
    ).toHaveLength(2);
  });

  test("preserves conflicting duplicate JSON keys and emits diagnostics", () => {
    const conflicting = parsePackageJson(
      '{"dependencies":{"a":"1.0.0","a":"2.0.0"}}',
      PACKAGE_META,
    );
    expect(conflicting.analysisStatus).toBe("partial");
    expect(triple(conflicting)).toEqual([
      ["a", "runtime", "1.0.0"],
      ["a", "runtime", "2.0.0"],
    ]);
    expect(diagnosticCodes(conflicting)).toContain("conflicting_declaration");

    const duplicate = parsePackageJson(
      '{"dependencies":{"a":"1.0.0","a":"1.0.0"}}',
      PACKAGE_META,
    );
    expect(duplicate.analysisStatus).toBe("partial");
    expect(triple(duplicate)).toEqual([
      ["a", "runtime", "1.0.0"],
      ["a", "runtime", "1.0.0"],
    ]);
    expect(diagnosticCodes(duplicate)).toContain("duplicate_declaration");
  });

  test("handles hostile special property names without prototype mutation", () => {
    const input =
      '{"__proto__":{"polluted":true},"dependencies":{"__proto__":"1.0.0","constructor":"2.0.0","prototype":"3.0.0"}}';
    const result = parsePackageJson(input, PACKAGE_META);
    expect(result.analysisStatus).toBe("parsed");
    expect(triple(result)).toEqual([
      ["__proto__", "runtime", "1.0.0"],
      ["constructor", "runtime", "2.0.0"],
      ["prototype", "runtime", "3.0.0"],
    ]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect("polluted" in {}).toBe(false);
  });

  test("sanitizes control characters and bounds names and constraints", () => {
    const controlResult = parsePackageJson(
      JSON.stringify({ dependencies: { "bad\u0000name": "1\u0007.0" } }),
      PACKAGE_META,
    );
    expect(controlResult.analysisStatus).toBe("partial");
    expect(triple(controlResult)).toEqual([["badname", "runtime", "1.0"]]);
    expect(diagnosticCodes(controlResult)).toContain(
      "control_characters_sanitized",
    );
    expect(controlResult.declarations[0]?.name).not.toMatch(
      /[\u0000-\u001f\u007f-\u009f]/,
    );

    const longName = parsePackageJson(
      JSON.stringify({ dependencies: { ["n".repeat(300)]: "1.0.0" } }),
      PACKAGE_META,
    );
    expect(longName.analysisStatus).toBe("partial");
    expect(longName.declarations).toEqual([]);
    expect(diagnosticCodes(longName)).toContain("name_too_long");

    const longConstraint = parsePackageJson(
      JSON.stringify({
        dependencies: { pkg: `>=${"1".repeat(600)}` },
      }),
      PACKAGE_META,
    );
    expect(longConstraint.analysisStatus).toBe("partial");
    expect(longConstraint.declarations[0]?.constraint?.length).toBe(
      DEPENDENCY_PARSER_MAX_CONSTRAINT_LENGTH,
    );
    expect(diagnosticCodes(longConstraint)).toContain("constraint_truncated");
  });

  test("omits credential-bearing URI-like constraints without leaking secrets", () => {
    const secret = "SECRET_TOKEN_123";
    const result = parsePackageJson(
      JSON.stringify({
        dependencies: {
          userinfo: `git+https://user:${secret}@example.com/repo.git`,
          query: `https://example.com/pkg?token=${secret}`,
          normal: "^1.0.0",
        },
      }),
      PACKAGE_META,
    );
    expect(result.analysisStatus).toBe("partial");
    expect(triple(result)).toEqual([["normal", "runtime", "^1.0.0"]]);
    expect(diagnosticCodes(result)).toContain("credential_uri_omitted");
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  test("rejects oversized input and limits excessive declarations", () => {
    const oversized = parsePackageJson(
      JSON.stringify({
        dependencies: { a: "1.0.0" },
        padding: "x".repeat(DEPENDENCY_PARSER_MAX_INPUT_BYTES + 10),
      }),
      PACKAGE_META,
    );
    expect(oversized.analysisStatus).toBe("too_large");
    expect(oversized.statusReason).toBe("input_too_large");
    expect(oversized.declarations).toEqual([]);
    expect(diagnosticCodes(oversized)).toEqual(["input_too_large"]);

    const entries = Array.from(
      { length: DEPENDENCY_PARSER_MAX_DECLARATIONS + 1 },
      (_, index) => `"pkg-${String(index).padStart(4, "0")}":"1.0.0"`,
    ).join(",");
    const excessive = parsePackageJson(
      `{"dependencies":{${entries}}}`,
      PACKAGE_META,
    );
    expect(excessive.analysisStatus).toBe("partial");
    expect(excessive.declarations).toHaveLength(
      DEPENDENCY_PARSER_MAX_DECLARATIONS,
    );
    expect(diagnosticCodes(excessive)).toContain(
      "declaration_limit_reached",
    );
  });

  test("is deterministic and independent of JSON property order", () => {
    const first = parsePackageJson(
      '{"dependencies":{"b":"2.0.0","a":"1.0.0"},"devDependencies":{"z":"3.0.0"}}',
      PACKAGE_META,
    );
    const second = parsePackageJson(
      '{"devDependencies":{"z":"3.0.0"},"dependencies":{"a":"1.0.0","b":"2.0.0"}}',
      PACKAGE_META,
    );
    expect(first).toEqual(second);
    expect(parsePackageJson(fixtureText("package.json"), PACKAGE_META)).toEqual(
      parsePackageJson(fixtureText("package.json"), PACKAGE_META),
    );
  });
});

describe("composer.json parser", () => {
  test("parses supported groups and ignores unrelated sections and platform config", () => {
    const result = parseComposerJson(
      fixtureText("composer.json"),
      COMPOSER_META,
    );
    expect(result.analysisStatus).toBe("parsed");
    expect(result.statusReason).toBeNull();
    expect(result.format).toBe("composer-json");
    expect(result.ecosystem).toBe("php");
    expect(diagnosticCodes(result)).toEqual([]);
    expect(triple(result)).toEqual([
      ["ext-json", "runtime", "*"],
      ["monolog/monolog", "runtime", "^3.0"],
      ["php", "runtime", "^8.2"],
      ["phpunit/phpunit", "development", "^11.0"],
    ]);
    expect(result.declarations.every((entry) => entry.packageRoot === "backend")).toBe(true);
    expect(JSON.stringify(result)).not.toContain("8.2.0");
    expect(JSON.stringify(result)).not.toContain("example.invalid");
  });

  test("accepts empty and missing groups", () => {
    const empty = parseComposerJson(
      '{"require":{},"require-dev":{}}',
      COMPOSER_META,
    );
    expect(empty.analysisStatus).toBe("parsed");
    expect(empty.declarations).toEqual([]);

    const onlyDev = parseComposerJson(
      '{"require-dev":{"phpunit/phpunit":"^11"}}',
      COMPOSER_META,
    );
    expect(triple(onlyDev)).toEqual([
      ["phpunit/phpunit", "development", "^11"],
    ]);
  });

  test("creates declarations for platform requirement strings as constraints only", () => {
    const result = parseComposerJson(
      '{"require":{"php":"^8.2","ext-mbstring":"*"}}',
      COMPOSER_META,
    );
    expect(result.analysisStatus).toBe("parsed");
    expect(triple(result)).toEqual([
      ["ext-mbstring", "runtime", "*"],
      ["php", "runtime", "^8.2"],
    ]);
    expect(JSON.stringify(result)).not.toMatch(
      /installed|resolved|vulnerab|security|freshness|risk/i,
    );
  });

  test("rejects invalid JSON, non-object roots, malformed groups, and non-string constraints", () => {
    const invalidJson = parseComposerJson('{"require":', COMPOSER_META);
    expect(invalidJson.analysisStatus).toBe("invalid");
    expect(diagnosticCodes(invalidJson)).toEqual(["invalid_json"]);

    for (const root of ["[]", "null", '"x"', "1", "false"]) {
      const result = parseComposerJson(root, COMPOSER_META);
      expect(result.analysisStatus).toBe("invalid");
      expect(diagnosticCodes(result)).toEqual(["invalid_root"]);
    }

    const partial = parseComposerJson(
      JSON.stringify({
        require: ["bad"],
        "require-dev": "bad",
        other: { ignored: true },
      }),
      COMPOSER_META,
    );
    expect(partial.analysisStatus).toBe("partial");
    expect(diagnosticCodes(partial)).toEqual(["invalid_group", "invalid_group"]);

    const nonString = parseComposerJson(
      '{"require":{"ok":"^1","bad":123}}',
      COMPOSER_META,
    );
    expect(nonString.analysisStatus).toBe("partial");
    expect(triple(nonString)).toEqual([["ok", "runtime", "^1"]]);
    expect(diagnosticCodes(nonString)).toContain("invalid_constraint_type");
  });

  test("preserves duplicate names across groups and duplicate JSON keys", () => {
    const acrossGroups = parseComposerJson(
      '{"require":{"vendor/pkg":"^1"},"require-dev":{"vendor/pkg":"^2"}}',
      COMPOSER_META,
    );
    expect(acrossGroups.analysisStatus).toBe("parsed");
    expect(triple(acrossGroups)).toEqual([
      ["vendor/pkg", "runtime", "^1"],
      ["vendor/pkg", "development", "^2"],
    ]);

    const conflicting = parseComposerJson(
      '{"require":{"vendor/pkg":"^1","vendor/pkg":"^2"}}',
      COMPOSER_META,
    );
    expect(conflicting.analysisStatus).toBe("partial");
    expect(triple(conflicting)).toEqual([
      ["vendor/pkg", "runtime", "^1"],
      ["vendor/pkg", "runtime", "^2"],
    ]);
    expect(diagnosticCodes(conflicting)).toContain("conflicting_declaration");

    const duplicate = parseComposerJson(
      '{"require":{"vendor/pkg":"^1","vendor/pkg":"^1"}}',
      COMPOSER_META,
    );
    expect(duplicate.analysisStatus).toBe("partial");
    expect(diagnosticCodes(duplicate)).toContain("duplicate_declaration");
  });

  test("handles special names, control characters, credential URIs, oversized input, and excessive declarations", () => {
    const special = parseComposerJson(
      '{"require":{"__proto__":"1","constructor":"2","prototype":"3"}}',
      COMPOSER_META,
    );
    expect(special.analysisStatus).toBe("parsed");
    expect(triple(special).map((entry) => entry[0])).toEqual([
      "__proto__",
      "constructor",
      "prototype",
    ]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    const control = parseComposerJson(
      JSON.stringify({ require: { "ven\u0001dor/pkg": "^\u00002" } }),
      COMPOSER_META,
    );
    expect(control.analysisStatus).toBe("partial");
    expect(triple(control)).toEqual([["vendor/pkg", "runtime", "^2"]]);
    expect(diagnosticCodes(control)).toContain("control_characters_sanitized");

    const secret = "COMPOSER_SECRET_456";
    const credential = parseComposerJson(
      JSON.stringify({
        require: {
          bad: `https://user:${secret}@example.com/pkg?token=${secret}`,
          good: "^1",
        },
      }),
      COMPOSER_META,
    );
    expect(credential.analysisStatus).toBe("partial");
    expect(triple(credential)).toEqual([["good", "runtime", "^1"]]);
    expect(diagnosticCodes(credential)).toContain("credential_uri_omitted");
    expect(JSON.stringify(credential)).not.toContain(secret);

    const oversized = parseComposerJson(
      JSON.stringify({
        require: { a: "1" },
        padding: "x".repeat(DEPENDENCY_PARSER_MAX_INPUT_BYTES + 1),
      }),
      COMPOSER_META,
    );
    expect(oversized.analysisStatus).toBe("too_large");
    expect(oversized.statusReason).toBe("input_too_large");

    const entries = Array.from(
      { length: DEPENDENCY_PARSER_MAX_DECLARATIONS + 1 },
      (_, index) => `"vendor/pkg-${String(index).padStart(4, "0")}":"1"`,
    ).join(",");
    const excessive = parseComposerJson(
      `{"require":{${entries}}}`,
      COMPOSER_META,
    );
    expect(excessive.analysisStatus).toBe("partial");
    expect(excessive.declarations).toHaveLength(
      DEPENDENCY_PARSER_MAX_DECLARATIONS,
    );
    expect(diagnosticCodes(excessive)).toContain("declaration_limit_reached");
  });

  test("is deterministic and independent of JSON property order", () => {
    const first = parseComposerJson(
      '{"require":{"b":"^2","a":"^1"},"require-dev":{"z":"^3"}}',
      COMPOSER_META,
    );
    const second = parseComposerJson(
      '{"require-dev":{"z":"^3"},"require":{"a":"^1","b":"^2"}}',
      COMPOSER_META,
    );
    expect(first).toEqual(second);
  });
});

describe("shared strict JSON parser behavior", () => {
  test("rejects invalid JSON and non-object roots consistently", () => {
    for (const parser of JSON_PARSERS) {
      const invalid = parser.parse('{"dependencies":', parser.metadata);
      expect(invalid.analysisStatus).toBe("invalid");
      expect(diagnosticCodes(invalid)).toEqual(["invalid_json"]);
      expect(invalid.format).toBe(parser.format);
      expect(invalid.ecosystem).toBe(parser.ecosystem);

      for (const root of ["[]", "null", '"x"', "42", "true"]) {
        const result = parser.parse(root, parser.metadata);
        expect(result.analysisStatus).toBe("invalid");
        expect(result.statusReason).toBe("invalid_root");
      }
    }
  });

  test("never emits raw manifest content in invalid JSON diagnostics", () => {
    for (const parser of JSON_PARSERS) {
      const marker = `LEAK_MARKER_${parser.label}`;
      const result = parser.parse(`{"x": ${marker}`, parser.metadata);
      expect(JSON.stringify(result)).not.toContain(marker);
    }
  });

  test("bounds malformed/control/special inputs across both JSON parsers", () => {
    for (const parser of JSON_PARSERS) {
      const controlInput = JSON.stringify({
        [parser.group]: { "bad\u0000name": "1\u0007.0" },
      });
      const controlResult = parser.parse(controlInput, parser.metadata);
      expect(controlResult.analysisStatus).toBe("partial");
      expect(controlResult.declarations[0]?.name).toBe("badname");
      expect(controlResult.declarations[0]?.constraint).toBe("1.0");
      expect(diagnosticCodes(controlResult)).toContain(
        "control_characters_sanitized",
      );

      const specialResult = parser.parse(
        `{"${parser.group}":{"__proto__":"1","constructor":"2","prototype":"3"}}`,
        parser.metadata,
      );
      expect(specialResult.analysisStatus).toBe("parsed");
      expect(specialResult.declarations).toHaveLength(3);
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();

      const marker = "PARSER_RAW_MARKER";
      const malformed = parser.parse(
        `{"${parser.group}":{"ok":"1"} ${marker}`,
        parser.metadata,
      );
      expect(JSON.stringify(malformed)).not.toContain(marker);
    }
  });
});

describe("go.mod parser", () => {
  test("parses the valid fixture with direct, indirect, and ignored directives", () => {
    const result = parseGoMod(fixtureText("go.mod"), GO_META);
    expect(result.analysisStatus).toBe("parsed");
    expect(result.statusReason).toBeNull();
    expect(result.format).toBe("go-mod");
    expect(result.ecosystem).toBe("go");
    expect(diagnosticCodes(result)).toEqual([]);
    // Deterministic sort: group order (runtime before indirect), then name codepoint order
    expect(triple(result)).toEqual([
      ["github.com/pkg/errors", "runtime", "v0.9.1"],
      ["example.com/single", "indirect", "v1.2.3"],
      ["golang.org/x/text", "indirect", "v0.14.0"],
    ]);
    expect(JSON.stringify(result)).not.toContain("v1.0.0");
    expect(JSON.stringify(result)).not.toContain("example.com/new");
  });

  test("parses single-line require and parenthesized require blocks", () => {
    const single = parseGoMod(
      "require example.com/direct v1.2.3\n",
      GO_META,
    );
    expect(single.analysisStatus).toBe("parsed");
    expect(triple(single)).toEqual([
      ["example.com/direct", "runtime", "v1.2.3"],
    ]);

    const block = parseGoMod(
      [
        "require (",
        "  example.com/a v1.0.0",
        "  example.com/b v2.0.0 // indirect",
        ")",
        "require example.com/c v3.0.0",
      ].join("\n"),
      GO_META,
    );
    expect(block.analysisStatus).toBe("parsed");
    expect(triple(block)).toEqual([
      ["example.com/a", "runtime", "v1.0.0"],
      ["example.com/c", "runtime", "v3.0.0"],
      ["example.com/b", "indirect", "v2.0.0"],
    ]);
  });

  test("handles comments/blank lines and requires the exact trailing indirect marker", () => {
    const input = [
      "",
      "// require evil v9.9.9 // indirect",
      "require example.com/a v1.0.0 // require evil v8.8.8",
      "require example.com/b v1.0.0 // indirect",
      "require example.com/c v1.0.0 // indirect extra",
      "require example.com/d v1.0.0 //indirect",
      "require example.com/e v1.0.0 // indirect ",
    ].join("\r\n");
    const result = parseGoMod(input, GO_META);
    expect(result.analysisStatus).toBe("parsed");
    expect(triple(result)).toEqual([
      ["example.com/a", "runtime", "v1.0.0"],
      ["example.com/c", "runtime", "v1.0.0"],
      ["example.com/d", "runtime", "v1.0.0"],
      ["example.com/b", "indirect", "v1.0.0"],
      ["example.com/e", "indirect", "v1.0.0"],
    ]);
  });

  test("reports malformed require lines and unclosed blocks as partial", () => {
    const malformed = parseGoMod(
      [
        "require",
        "require example.com/missing",
        "require example.com/extra v1.0.0 trailing",
        "require example.com/ok v1.0.0",
        ")",
        "unknown directive value",
      ].join("\n"),
      GO_META,
    );
    expect(malformed.analysisStatus).toBe("partial");
    expect(malformed.statusReason).toBe("partial_analysis");
    expect(triple(malformed)).toEqual([
      ["example.com/ok", "runtime", "v1.0.0"],
    ]);
    const codes = diagnosticCodes(malformed);
    expect(codes).toContain("malformed_require");
    expect(codes).toContain("missing_version");
    expect(codes).toContain("unexpected_tokens");
    expect(codes).toContain("unexpected_closing_paren");
    expect(codes).toContain("unsupported_directive");

    const unclosed = parseGoMod(
      ["require (", "  example.com/missing"].join("\n"),
      GO_META,
    );
    expect(unclosed.analysisStatus).toBe("partial");
    expect(diagnosticCodes(unclosed)).toContain("missing_version");
    expect(diagnosticCodes(unclosed)).toContain("unclosed_require_block");

    const malformedBlockStart = parseGoMod(
      "require ( example.com/a v1.0.0 )",
      GO_META,
    );
    expect(malformedBlockStart.analysisStatus).toBe("partial");
    expect(diagnosticCodes(malformedBlockStart)).toContain(
      "malformed_require_block",
    );
  });

  test("ignores replace/exclude/retract/tool/go/toolchain directives and their blocks", () => {
    const input = [
      "module example.com/demo",
      "go 1.22",
      "toolchain go1.22.1",
      "require example.com/keep v1.0.0",
      "replace (",
      "  example.com/old => example.com/new v1.0.0",
      ")",
      "exclude example.com/bad v1.0.0",
      "retract (",
      "  v1.0.0 // indirect",
      ")",
      "tool (",
      "  example.com/tool v1.0.0",
      ")",
    ].join("\n");
    const result = parseGoMod(input, GO_META);
    expect(result.analysisStatus).toBe("parsed");
    expect(triple(result)).toEqual([
      ["example.com/keep", "runtime", "v1.0.0"],
    ]);
  });

  test("detects duplicate and conflicting module declarations", () => {
    const conflicting = parseGoMod(
      [
        "require example.com/mod v1.0.0",
        "require example.com/mod v1.1.0",
      ].join("\n"),
      GO_META,
    );
    expect(conflicting.analysisStatus).toBe("partial");
    expect(triple(conflicting)).toEqual([
      ["example.com/mod", "runtime", "v1.0.0"],
      ["example.com/mod", "runtime", "v1.1.0"],
    ]);
    expect(diagnosticCodes(conflicting)).toContain("conflicting_declaration");

    const duplicate = parseGoMod(
      [
        "require example.com/mod v1.0.0",
        "require example.com/mod v1.0.0",
      ].join("\n"),
      GO_META,
    );
    expect(duplicate.analysisStatus).toBe("partial");
    expect(triple(duplicate)).toEqual([
      ["example.com/mod", "runtime", "v1.0.0"],
      ["example.com/mod", "runtime", "v1.0.0"],
    ]);
    expect(diagnosticCodes(duplicate)).toContain("duplicate_declaration");

    const acrossGroups = parseGoMod(
      [
        "require example.com/mod v1.0.0",
        "require example.com/mod v1.0.0 // indirect",
      ].join("\n"),
      GO_META,
    );
    expect(acrossGroups.analysisStatus).toBe("parsed");
    expect(triple(acrossGroups)).toEqual([
      ["example.com/mod", "runtime", "v1.0.0"],
      ["example.com/mod", "indirect", "v1.0.0"],
    ]);
  });

  test("bounds input size, line length, line count, and token count", () => {
    const inputTooLarge = parseGoMod(
      "x".repeat(DEPENDENCY_PARSER_MAX_INPUT_BYTES + 1),
      GO_META,
    );
    expect(inputTooLarge.analysisStatus).toBe("too_large");
    expect(inputTooLarge.statusReason).toBe("input_too_large");

    const lineTooLong = parseGoMod(
      `require ${"a".repeat(DEPENDENCY_PARSER_MAX_LINE_LENGTH)}`,
      GO_META,
    );
    expect(lineTooLong.analysisStatus).toBe("too_large");
    expect(lineTooLong.statusReason).toBe("line_too_long");

    const tooManyLines = parseGoMod(
      "//\n".repeat(DEPENDENCY_PARSER_MAX_LINES + 1),
      GO_META,
    );
    expect(tooManyLines.analysisStatus).toBe("too_large");
    expect(tooManyLines.statusReason).toBe("too_many_lines");

    const manyTokens = parseGoMod(
      Array.from(
        { length: 7_000 },
        (_, index) => `require example.com/m${index} v1.0.0`,
      ).join("\n"),
      GO_META,
    );
    expect(manyTokens.analysisStatus).toBe("too_large");
    expect(manyTokens.statusReason).toBe("too_many_tokens");
    expect(manyTokens.declarations).toEqual([]);
    expect(DEPENDENCY_PARSER_MAX_TOKENS).toBeLessThan(7_000 * 3);
  });

  test("sanitizes control characters and omits credential-bearing URI-like tokens", () => {
    const control = parseGoMod(
      "require example.com/mod v1.0.0\u0007",
      GO_META,
    );
    expect(control.analysisStatus).toBe("partial");
    expect(triple(control)).toEqual([
      ["example.com/mod", "runtime", "v1.0.0"],
    ]);
    expect(diagnosticCodes(control)).toContain("control_characters_sanitized");

    const secret = "GO_SECRET_789";
    const credential = parseGoMod(
      `require https://user:${secret}@example.com/mod v1.0.0`,
      GO_META,
    );
    expect(credential.analysisStatus).toBe("partial");
    expect(credential.declarations).toEqual([]);
    expect(diagnosticCodes(credential)).toContain("credential_uri_omitted");
    expect(JSON.stringify(credential)).not.toContain(secret);
  });

  test("is deterministic and sorted independent of source order", () => {
    const first = parseGoMod(
      [
        "require example.com/b v2.0.0",
        "require example.com/a v1.0.0",
      ].join("\n"),
      GO_META,
    );
    const second = parseGoMod(
      [
        "require example.com/a v1.0.0",
        "require example.com/b v2.0.0",
      ].join("\n"),
      GO_META,
    );
    expect(first).toEqual(second);
    expect(triple(first)).toEqual([
      ["example.com/a", "runtime", "v1.0.0"],
      ["example.com/b", "runtime", "v2.0.0"],
    ]);
  });
});

describe("requirements.txt parser", () => {
  test("parses the valid fixture", () => {
    const result = parseRequirementsTxt(
      fixtureText("requirements.txt"),
      REQUIREMENTS_META,
    );
    expect(result.analysisStatus).toBe("parsed");
    expect(result.statusReason).toBeNull();
    expect(result.format).toBe("requirements-txt");
    expect(result.ecosystem).toBe("python");
    expect(diagnosticCodes(result)).toEqual([]);
    expect(triple(result)).toEqual([
      ["click", "runtime", "~=8.1"],
      ["django", "runtime", "==4.2.0"],
      ["flask", "runtime", null],
      ["idna", "runtime", "<=3.7"],
      ["requests", "runtime", ">=2.31,<3"],
      ["six", "runtime", null],
      ["typing-extensions", "runtime", ">=4.0"],
      ["urllib3", "runtime", "!=1.26.0"],
    ]);
    expect(result.declarations.every((entry) => entry.packageRoot === "service")).toBe(true);
  });

  test("supports plain names, extras, simple specifiers, and combined specifiers", () => {
    const plain = parseRequirementsTxt("requests\nflask", REQUIREMENTS_META);
    expect(plain.analysisStatus).toBe("parsed");
    expect(triple(plain)).toEqual([
      ["flask", "runtime", null],
      ["requests", "runtime", null],
    ]);

    const extras = parseRequirementsTxt(
      "requests[extra1,extra2]\nurllib3[socks,secure]>=2.0",
      REQUIREMENTS_META,
    );
    expect(extras.analysisStatus).toBe("parsed");
    expect(triple(extras)).toEqual([
      ["requests", "runtime", null],
      ["urllib3", "runtime", ">=2.0"],
    ]);

    const specifiers = parseRequirementsTxt(
      [
        "a>=1.2",
        "b==2.0",
        "c~=1.4",
        "d<3",
        "e>1",
        "f<=2.5",
        "g!=1.0.1",
        "combined>=1.2,<3.0",
        "spaced >= 1.2, < 2.0",
      ].join("\n"),
      REQUIREMENTS_META,
    );
    expect(specifiers.analysisStatus).toBe("parsed");
    expect(triple(specifiers)).toEqual([
      ["a", "runtime", ">=1.2"],
      ["b", "runtime", "==2.0"],
      ["c", "runtime", "~=1.4"],
      ["combined", "runtime", ">=1.2,<3.0"],
      ["d", "runtime", "<3"],
      ["e", "runtime", ">1"],
      ["f", "runtime", "<=2.5"],
      ["g", "runtime", "!=1.0.1"],
      ["spaced", "runtime", ">= 1.2, < 2.0"],
    ]);
  });

  test("ignores blank lines and comments, including inline comments", () => {
    const result = parseRequirementsTxt(
      [
        "",
        "   ",
        "# comment",
        "   # indented comment",
        "requests==2.31 # inline comment",
        "flask # another",
      ].join("\n"),
      REQUIREMENTS_META,
    );
    expect(result.analysisStatus).toBe("parsed");
    expect(triple(result)).toEqual([
      ["flask", "runtime", null],
      ["requests", "runtime", "==2.31"],
    ]);
  });

  test("rejects environment markers, URLs, VCS, and local paths with stable diagnostics", () => {
    const cases: Array<{ line: string; code: string }> = [
      {
        line: 'requests==2.31; python_version < "3.8"',
        code: "environment_marker_unsupported",
      },
      {
        line: "https://example.com/pkg.whl",
        code: "direct_url_unsupported",
      },
      {
        line: "pkg @ https://example.com/pkg.whl",
        code: "direct_url_unsupported",
      },
      {
        line: "git+https://github.com/org/repo.git",
        code: "vcs_requirement_unsupported",
      },
      {
        line: "git@github.com:org/repo.git",
        code: "vcs_requirement_unsupported",
      },
      { line: "./local/pkg", code: "local_path_unsupported" },
      { line: "../local/pkg", code: "local_path_unsupported" },
      { line: "/absolute/pkg", code: "local_path_unsupported" },
      { line: "~/cache/pkg", code: "local_path_unsupported" },
      { line: "C:\\local\\pkg", code: "local_path_unsupported" },
      { line: "file:./local/pkg", code: "local_path_unsupported" },
      { line: "pkg/sub", code: "local_path_unsupported" },
    ];
    for (const item of cases) {
      const result = parseRequirementsTxt(item.line, REQUIREMENTS_META);
      expect(result.analysisStatus).toBe("partial");
      expect(result.declarations).toEqual([]);
      expect(diagnosticCodes(result)).toEqual([item.code]);
      expect(JSON.stringify(result)).not.toContain(item.line);
    }
  });

  test("rejects editable requirements, include/constraint directives, hashes, and options", () => {
    const cases: Array<{ line: string; code: string }> = [
      { line: "-e .", code: "editable_requirement_unsupported" },
      { line: "--editable ./pkg", code: "editable_requirement_unsupported" },
      { line: "-r other.txt", code: "include_directive_unsupported" },
      {
        line: "--requirement=other.txt",
        code: "include_directive_unsupported",
      },
      { line: "-c constraints.txt", code: "constraint_directive_unsupported" },
      {
        line: "--constraint constraints.txt",
        code: "constraint_directive_unsupported",
      },
      {
        line: "requests==2.31 --hash=sha256:abcdef",
        code: "hash_option_unsupported",
      },
      {
        line: "--hash=sha256:abcdef",
        code: "hash_option_unsupported",
      },
      {
        line: "requests==2.31 --index-url https://example.com/simple",
        code: "inline_options_unsupported",
      },
      {
        line: "--index-url https://example.com/simple",
        code: "option_unsupported",
      },
    ];
    for (const item of cases) {
      const result = parseRequirementsTxt(item.line, REQUIREMENTS_META);
      expect(result.analysisStatus).toBe("partial");
      expect(result.declarations).toEqual([]);
      expect(diagnosticCodes(result)).toEqual([item.code]);
      expect(JSON.stringify(result)).not.toContain("example.com");
    }
  });

  test("rejects line continuations while preserving independent valid lines", () => {
    const result = parseRequirementsTxt(
      "requests==2.31 \\\nflask==2.0\n",
      REQUIREMENTS_META,
    );
    expect(result.analysisStatus).toBe("partial");
    expect(triple(result)).toEqual([["flask", "runtime", "==2.0"]]);
    expect(diagnosticCodes(result)).toContain("line_continuation_unsupported");
  });

  test("rejects malformed names, extras, and specifiers with partial status", () => {
    const malformedLines = [
      "bad$name==1",
      "requests[",
      "requests[]",
      "requests[extra,]",
      "requests>=1.0,",
      "requests>=abc",
      "requests>=1.0<2.0",
      "requests===1.0",
      "requests!1.0",
      "requests 1.0",
    ];
    const result = parseRequirementsTxt(
      ["flask==2.0", ...malformedLines].join("\n"),
      REQUIREMENTS_META,
    );
    expect(result.analysisStatus).toBe("partial");
    expect(triple(result)).toEqual([["flask", "runtime", "==2.0"]]);
    const codes = diagnosticCodes(result);
    expect(codes.length).toBeGreaterThanOrEqual(malformedLines.length);
    expect(codes).toContain("invalid_specifier");
    expect(codes).toContain("invalid_extras");
    expect(codes).toContain("invalid_requirement_name");
  });

  test("handles duplicate and conflicting requirements deterministically", () => {
    const conflicting = parseRequirementsTxt(
      "requests==2.31\nrequests==2.32",
      REQUIREMENTS_META,
    );
    expect(conflicting.analysisStatus).toBe("partial");
    expect(triple(conflicting)).toEqual([
      ["requests", "runtime", "==2.31"],
      ["requests", "runtime", "==2.32"],
    ]);
    expect(diagnosticCodes(conflicting)).toContain("conflicting_declaration");

    const duplicate = parseRequirementsTxt(
      "requests==2.31\nrequests==2.31",
      REQUIREMENTS_META,
    );
    expect(duplicate.analysisStatus).toBe("partial");
    expect(triple(duplicate)).toEqual([
      ["requests", "runtime", "==2.31"],
      ["requests", "runtime", "==2.31"],
    ]);
    expect(diagnosticCodes(duplicate)).toContain("duplicate_declaration");

    const caseInsensitive = parseRequirementsTxt(
      "Requests==2.31\nrequests==2.32",
      REQUIREMENTS_META,
    );
    expect(caseInsensitive.analysisStatus).toBe("partial");
    expect(diagnosticCodes(caseInsensitive)).toContain("conflicting_declaration");

    const reordered = parseRequirementsTxt(
      "requests==2.32\nrequests==2.31",
      REQUIREMENTS_META,
    );
    expect(conflicting).toEqual(reordered);
  });

  test("omits credential-bearing URIs without leaking secrets", () => {
    const secret = "REQ_SECRET_TOKEN";
    const result = parseRequirementsTxt(
      [
        `https://user:${secret}@example.com/pkg.whl`,
        `git+https://token:${secret}@github.com/org/repo.git`,
        "flask==2.0",
      ].join("\n"),
      REQUIREMENTS_META,
    );
    expect(result.analysisStatus).toBe("partial");
    expect(triple(result)).toEqual([["flask", "runtime", "==2.0"]]);
    expect(diagnosticCodes(result)).toContain("credential_uri_omitted");
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  test("enforces resource limits and declaration bounds", () => {
    const inputTooLarge = parseRequirementsTxt(
      "x".repeat(DEPENDENCY_PARSER_MAX_INPUT_BYTES + 1),
      REQUIREMENTS_META,
    );
    expect(inputTooLarge.analysisStatus).toBe("too_large");
    expect(inputTooLarge.statusReason).toBe("input_too_large");

    const lineTooLong = parseRequirementsTxt(
      `requests==${"1".repeat(DEPENDENCY_PARSER_MAX_LINE_LENGTH)}`,
      REQUIREMENTS_META,
    );
    expect(lineTooLong.analysisStatus).toBe("too_large");
    expect(lineTooLong.statusReason).toBe("line_too_long");

    const tooManyLines = parseRequirementsTxt(
      "\n".repeat(DEPENDENCY_PARSER_MAX_LINES + 1),
      REQUIREMENTS_META,
    );
    expect(tooManyLines.analysisStatus).toBe("too_large");
    expect(tooManyLines.statusReason).toBe("too_many_lines");

    const input = Array.from(
      { length: DEPENDENCY_PARSER_MAX_DECLARATIONS + 1 },
      (_, index) => `pkg${String(index).padStart(4, "0")}`,
    ).join("\n");
    const excessive = parseRequirementsTxt(input, REQUIREMENTS_META);
    expect(excessive.analysisStatus).toBe("partial");
    expect(excessive.declarations).toHaveLength(
      DEPENDENCY_PARSER_MAX_DECLARATIONS,
    );
    expect(diagnosticCodes(excessive)).toContain("declaration_limit_reached");
  });

  test("sanitizes/truncates bounded constraints and skips overlong names", () => {
    const longConstraint = parseRequirementsTxt(
      `requests>=1.${"1".repeat(600)}`,
      REQUIREMENTS_META,
    );
    expect(longConstraint.analysisStatus).toBe("partial");
    expect(longConstraint.declarations[0]?.constraint?.length).toBe(
      DEPENDENCY_PARSER_MAX_CONSTRAINT_LENGTH,
    );
    expect(diagnosticCodes(longConstraint)).toContain("constraint_truncated");

    const longName = parseRequirementsTxt(
      `${"a".repeat(300)}==1.0`,
      REQUIREMENTS_META,
    );
    expect(longName.analysisStatus).toBe("partial");
    expect(longName.declarations).toEqual([]);
    expect(diagnosticCodes(longName)).toContain("name_too_long");
  });

  test("is deterministic and sorted independent of valid line order", () => {
    const first = parseRequirementsTxt(
      "requests==2.31\nflask==2.0\n",
      REQUIREMENTS_META,
    );
    const second = parseRequirementsTxt(
      "flask==2.0\nrequests==2.31\n",
      REQUIREMENTS_META,
    );
    expect(first).toEqual(second);
    expect(triple(first)).toEqual([
      ["flask", "runtime", "==2.0"],
      ["requests", "runtime", "==2.31"],
    ]);
  });
});

describe("parser output boundaries across all four formats", () => {
  test("results never contain installed/resolved or security-risk claim field names", () => {
    const results = [
      parsePackageJson('{"dependencies":{"a":"^1"}}', PACKAGE_META),
      parseComposerJson('{"require":{"php":"^8.2"}}', COMPOSER_META),
      parseGoMod("require example.com/a v1.0.0", GO_META),
      parseRequirementsTxt("requests==2.31", REQUIREMENTS_META),
    ];
    const forbidden = /installed|resolved|vulnerab|freshness|severity|risk/i;
    for (const result of results) {
      const keys = [
        ...Object.keys(result),
        ...Object.keys(result.declarations[0] ?? {}),
        ...Object.keys(result.diagnostics[0] ?? {}),
      ];
      for (const key of keys) {
        expect(forbidden.test(key)).toBe(false);
      }
    }
  });

  test("diagnostic counts remain bounded for hostile declarations", () => {
    const entries = Object.fromEntries(
      Array.from({ length: 80 }, (_, index) => [
        `bad-${String(index).padStart(2, "0")}`,
        { bad: true },
      ]),
    );
    const result = parsePackageJson(
      JSON.stringify({ dependencies: entries }),
      PACKAGE_META,
    );
    expect(result.analysisStatus).toBe("partial");
    expect(result.declarations).toEqual([]);
    expect(result.diagnostics.length).toBeLessThanOrEqual(
      DEPENDENCY_PARSER_MAX_DIAGNOSTICS,
    );
    expect(diagnosticCodes(result)).toContain("diagnostic_limit_reached");
  });
});
