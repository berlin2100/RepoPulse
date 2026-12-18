/**
 * Build a Request with a realistic `Host` header derived from its URL.
 *
 * Direct handler/unit tests otherwise have no `Host` header, unlike real Bun
 * network requests. An explicit `host` header supplied by the caller wins.
 */
export function localRequest(url: string, init: RequestInit = {}): Request {
  const parsed = new URL(url);
  const headers = new Headers(init.headers);
  if (!headers.has("host")) headers.set("host", parsed.host);
  return new Request(url, { ...init, headers });
}
