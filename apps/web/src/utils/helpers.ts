/**
 * Utility functions for the dashboard.
 */

export function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

/** Escape user- or server-provided text before inserting it as HTML. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Return the normalized absolute URL only when it uses a safe navigable
 * scheme (`http:`/`https:`). Returns `null` for `javascript:`, `data:`,
 * relative, or otherwise malformed values so callers can fall back to plain
 * text instead of emitting a dangerous `href`.
 */
export function safeHttpUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

export function formatDate(isoString: string, locale: "fa" | "en" = "fa"): string {
  try {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return isoString;
    return date.toLocaleString(locale === "fa" ? "fa-IR" : "en-GB", {
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return isoString;
  }
}

export function formatShortDate(
  isoString: string,
  locale: "fa" | "en" = "fa",
): string {
  try {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return isoString;
    return date.toLocaleDateString(locale === "fa" ? "fa-IR" : "en-GB", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return isoString;
  }
}

export interface ValidationResult {
  valid: boolean;
  owner?: string | undefined;
  name?: string | undefined;
}

export function validateRepositoryInput(input: string): ValidationResult {
  const trimmed = input.trim();

  // GitHub URL pattern
  const urlMatch = trimmed.match(/^https?:\/\/github\.com\/([^\/]+)\/([^\/\s]+)\/?$/);
  if (urlMatch) {
    const owner = urlMatch[1];
    const name = urlMatch[2] ? urlMatch[2].replace(/\.git$/, "") : "";
    return { valid: true, owner, name };
  }

  // owner/repository pattern
  const repoMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (repoMatch) {
    const owner = repoMatch[1];
    const name = repoMatch[2];
    return { valid: true, owner, name };
  }

  return { valid: false };
}

export function getPriorityColor(priority: string): string {
  switch (priority) {
    case "critical": return "#ff4444";
    case "high": return "#ff8800";
    case "medium": return "#ffcc00";
    case "low": return "#4dd4ac";
    case "informational": return "#88aaff";
    default: return "#9fb0cc";
  }
}

export function getPriorityLabel(priority: string, t: Record<string, string>): string {
  return t[priority] ?? priority;
}

/**
 * Map the server-provided overall `scoreLabel` to a presentation tone.
 * The server owns label derivation; the browser only maps labels to colors.
 */
export function getScoreTone(label: string): "positive" | "neutral" | "caution" | "insufficient" {
  switch (label) {
    case "excellent":
    case "good":
      return "positive";
    case "fair":
      return "neutral";
    case "needs-improvement":
    case "at-risk":
      return "caution";
    default:
      return "insufficient";
  }
}

/**
 * Presentation-only tone for an individual factor.
 *
 * The report DTO does not include a per-factor label, so this visual helper
 * mirrors the model's numeric bands. It is used only for color selection and
 * never feeds scoring, weighting, or availability decisions.
 */
export function getFactorTone(
  score: number,
  available: boolean,
): "positive" | "neutral" | "caution" | "insufficient" {
  if (!available) return "insufficient";
  if (score >= 70) return "positive";
  if (score >= 55) return "neutral";
  return "caution";
}

export function getToneColor(tone: "positive" | "neutral" | "caution" | "insufficient"): string {
  switch (tone) {
    case "positive": return "#4dd4ac";
    case "neutral": return "#ffcc00";
    case "caution": return "#ff8800";
    case "insufficient": return "#9fb0cc";
  }
}

/** Theme-aware CSS custom property for a presentation tone. */
export function getToneColorVar(
  tone: "positive" | "neutral" | "caution" | "insufficient",
): string {
  switch (tone) {
    case "positive": return "var(--accent)";
    case "neutral": return "var(--warning)";
    case "caution": return "var(--caution)";
    case "insufficient": return "var(--text-dim)";
  }
}

/** Theme-aware CSS custom property for a recommendation priority. */
export function getPriorityColorVar(priority: string): string {
  switch (priority) {
    case "critical": return "var(--danger)";
    case "high": return "var(--caution)";
    case "medium": return "var(--warning)";
    case "low": return "var(--accent)";
    case "informational": return "var(--info)";
    default: return "var(--text-dim)";
  }
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function roundTwo(value: number): number {
  return Math.round(value * 100) / 100;
}

export function debounce<T extends (...args: unknown[]) => void>(
  fn: T,
  delay: number,
): (...args: Parameters<T>) => void {
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  return (...args: Parameters<T>) => {
    if (timeoutId) clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn(...args), delay);
  };
}
