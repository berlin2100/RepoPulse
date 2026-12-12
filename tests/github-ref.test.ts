import { describe, expect, test } from "bun:test";
import {
  parseRepositoryInput,
  RepositoryInputError,
  type RepositoryInputErrorCode,
} from "@repopulse/github";

function expectCode(input: unknown, code: RepositoryInputErrorCode): void {
  try {
    parseRepositoryInput(input);
  } catch (error) {
    expect(error).toBeInstanceOf(RepositoryInputError);
    expect((error as RepositoryInputError).code).toBe(code);
    return;
  }
  throw new Error(`Expected parseRepositoryInput(${String(input)}) to fail.`);
}

describe("parseRepositoryInput — valid identifiers", () => {
  test("accepts owner/repository", () => {
    const ref = parseRepositoryInput("acme/demo");
    expect(ref).toEqual({
      owner: "acme",
      name: "demo",
      fullName: "acme/demo",
      canonicalUrl: "https://github.com/acme/demo",
    });
  });

  test("trims surrounding whitespace", () => {
    expect(parseRepositoryInput("  acme/demo  ").fullName).toBe("acme/demo");
  });

  test("accepts a https://github.com URL", () => {
    const ref = parseRepositoryInput("https://github.com/berlin2100/RepoPulse");
    expect(ref.fullName).toBe("berlin2100/RepoPulse");
    expect(ref.canonicalUrl).toBe("https://github.com/berlin2100/RepoPulse");
  });

  test("accepts one trailing slash on an owner/name identifier", () => {
    expect(parseRepositoryInput("acme/demo/").fullName).toBe("acme/demo");
  });

  test("accepts one trailing slash on a URL", () => {
    expect(
      parseRepositoryInput("https://github.com/acme/demo/").fullName,
    ).toBe("acme/demo");
  });

  test("normalizes host casing in URLs", () => {
    expect(
      parseRepositoryInput("https://GitHub.com/acme/demo").fullName,
    ).toBe("acme/demo");
  });

  test("accepts dots, underscores, and hyphens in repository names", () => {
    expect(parseRepositoryInput("acme/my_repo.js-2").name).toBe(
      "my_repo.js-2",
    );
  });

  test("accepts owners with single internal hyphens", () => {
    expect(parseRepositoryInput("my-org/repo").owner).toBe("my-org");
  });
});

describe("parseRepositoryInput — invalid input", () => {
  test("rejects non-strings", () => {
    expectCode(42, "invalid_type");
    expectCode(null, "invalid_type");
    expectCode({}, "invalid_type");
  });

  test("rejects empty input", () => {
    expectCode("", "empty_input");
    expectCode("   ", "empty_input");
  });

  test("rejects missing repository names", () => {
    expectCode("acme", "missing_name");
    expectCode("https://github.com/acme", "missing_name");
  });

  test("rejects extra path segments", () => {
    expectCode("acme/demo/issues", "extra_segments");
    expectCode("https://github.com/acme/demo/tree/main", "extra_segments");
  });

  test("rejects filesystem paths", () => {
    expectCode("/etc/passwd", "invalid_format");
    expectCode("~/RepoPulse", "invalid_format");
    expectCode("./acme/demo", "invalid_format");
    expectCode("acme\\demo", "invalid_format");
    expectCode("C:\\repos\\demo", "invalid_format");
  });

  test("rejects non-https and unsupported hosts", () => {
    expectCode("http://github.com/acme/demo", "insecure_protocol");
    expectCode("https://example.com/acme/demo", "unsupported_host");
    expectCode("https://api.github.com/acme/demo", "unsupported_host");
    expectCode("ftp://github.com/acme/demo", "insecure_protocol");
  });

  test("rejects credentials and ports", () => {
    expectCode(
      "https://user:pass@github.com/acme/demo",
      "invalid_format",
    );
    expectCode("https://github.com:8443/acme/demo", "invalid_format");
  });

  test("rejects query strings and fragments", () => {
    expectCode("https://github.com/acme/demo?tab=readme", "query_or_fragment");
    expectCode("https://github.com/acme/demo#readme", "query_or_fragment");
    expectCode("acme/demo?tab=readme", "query_or_fragment");
    expectCode("acme/demo#readme", "query_or_fragment");
  });

  test("rejects invalid owners", () => {
    expectCode("-acme/demo", "invalid_owner");
    expectCode("acme-/demo", "invalid_owner");
    expectCode("ac--me/demo", "invalid_owner");
    expectCode("ac me/demo", "invalid_owner");
    expectCode(`${"a".repeat(40)}/demo`, "invalid_owner");
  });

  test("rejects invalid repository names", () => {
    expectCode("acme/", "missing_name");
    expectCode("acme/.", "invalid_repository");
    expectCode("acme/..", "invalid_repository");
    expectCode("acme/demo.git", "invalid_repository");
    expectCode("acme/de mo", "invalid_repository");
    expectCode("acme/de/mo", "extra_segments");
    expectCode(`acme/${"a".repeat(101)}`, "invalid_repository");
  });

  test("rejects encoded path separators in URLs", () => {
    expectCode(
      "https://github.com/acme%2Fevil/demo",
      "invalid_format",
    );
  });

  test("rejects malformed URLs", () => {
    expectCode("https://", "invalid_format");
  });

  test("rejects double trailing slashes", () => {
    expectCode("acme/demo//", "extra_segments");
  });
});
