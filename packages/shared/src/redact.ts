/**
 * Remove known secret values from a string before it is logged, returned to a
 * client, or written to a report.
 *
 * Uses literal replacement rather than regular expressions so token characters
 * cannot alter the pattern. Empty values are ignored.
 */
export function redactSecrets(
  text: string,
  secrets: ReadonlyArray<string | null | undefined>,
): string {
  let result = text;

  for (const secret of secrets) {
    if (typeof secret !== "string") continue;
    const value = secret.trim();
    if (value.length === 0) continue;
    result = result.split(value).join("[REDACTED]");
  }

  return result;
}
