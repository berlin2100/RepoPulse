/**
 * Typed errors raised by the GitHub ingestion layer.
 *
 * Messages are generated locally and never include authorization headers or
 * tokens. Callers (API/CLI) map these to safe user-facing responses.
 */

export class GitHubError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

export class GitHubNetworkError extends GitHubError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("github_network_error", message);
    if (options && "cause" in options) {
      this.cause = options.cause;
    }
  }
}

export class GitHubTimeoutError extends GitHubError {
  readonly timeoutMs: number;

  constructor(timeoutMs: number) {
    super(
      "github_timeout",
      `GitHub request exceeded the ${timeoutMs} ms timeout.`,
    );
    this.timeoutMs = timeoutMs;
  }
}

export class GitHubAuthError extends GitHubError {
  readonly status = 401;

  constructor() {
    super(
      "github_auth_error",
      "GitHub rejected the credentials (HTTP 401). Check the server-side token.",
    );
  }
}

export class GitHubForbiddenError extends GitHubError {
  readonly status = 403;

  constructor() {
    super(
      "github_forbidden",
      "GitHub refused access to this resource (HTTP 403).",
    );
  }
}

export class GitHubNotFoundError extends GitHubError {
  readonly status = 404;
  readonly resource: string;

  constructor(resource: string) {
    super("github_not_found", `GitHub resource not found: ${resource}`);
    this.resource = resource;
  }
}

export class GitHubUnprocessableError extends GitHubError {
  readonly status = 422;

  constructor() {
    super(
      "github_unprocessable",
      "GitHub could not process the request (HTTP 422).",
    );
  }
}

export class GitHubRateLimitError extends GitHubError {
  readonly status: 403 | 429;
  readonly retryAfterSeconds: number | null;
  readonly resetAt: string | null;

  constructor(options: {
    status: 403 | 429;
    retryAfterSeconds: number | null;
    resetAt: string | null;
  }) {
    const suffix =
      options.retryAfterSeconds !== null
        ? ` Retry after ${options.retryAfterSeconds} seconds.`
        : options.resetAt !== null
          ? ` Rate limit resets at ${options.resetAt}.`
          : "";
    super("github_rate_limited", `GitHub rate limit reached.${suffix}`);
    this.status = options.status;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.resetAt = options.resetAt;
  }
}

export class GitHubServerError extends GitHubError {
  readonly status: number;

  constructor(status: number) {
    super(
      "github_server_error",
      `GitHub returned a server error (HTTP ${status}).`,
    );
    this.status = status;
  }
}

export class GitHubHttpError extends GitHubError {
  readonly status: number;

  constructor(status: number) {
    super("github_http_error", `GitHub returned HTTP ${status}.`);
    this.status = status;
  }
}

export class GitHubResponseTooLargeError extends GitHubError {
  constructor(maxBytes: number) {
    super(
      "github_response_too_large",
      `GitHub response exceeded the ${maxBytes} byte safety limit.`,
    );
  }
}

export class GitHubInvalidResponseError extends GitHubError {
  constructor(detail: string) {
    super(
      "github_invalid_response",
      `GitHub returned an unusable response: ${detail}`,
    );
  }
}

export class GitHubInvalidDataError extends GitHubError {
  constructor(detail: string) {
    super(
      "github_invalid_data",
      `GitHub returned unexpected data: ${detail}`,
    );
  }
}
