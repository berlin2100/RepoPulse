/**
 * Versioned, file-backed history storage.
 *
 * Design constraints:
 * - One JSON file per repository, under `data/history/repository-history-v1/`.
 * - Atomic writes (temp file + rename) so a crash cannot leave a half file.
 * - Per-file async queue so concurrent writes cannot lose records.
 * - Every record is validated on read; invalid records are ignored.
 * - Corrupt/unsupported files are preserved with a backup suffix, never
 *   silently deleted.
 * - Records are bounded per repository and never recalculated.
 */

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  HISTORY_DEFAULT_LIMIT,
  HISTORY_MAX_LIMIT,
  HISTORY_MAX_RECORDS,
  HISTORY_RECORD_SCHEMA_VERSION,
  HISTORY_SCHEMA_VERSION,
  type RepositoryHistoryFileDTO,
  type RepositoryHistoryQueryDTO,
  type RepositoryHistoryRecordDTO,
  type RepositoryHistoryResponseDTO,
  type RepositoryIntelligenceReportDTO,
  type RepositoryRecordIdentityDTO,
} from "@repopulse/shared";
import { isRepositoryHistoryFile, isRepositoryHistoryRecord } from "./validate";

const REPOSITORY_SEGMENT = /^[A-Za-z0-9._-]+$/;

export class HistoryIdentifierError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HistoryIdentifierError";
  }
}

export class HistoryQueryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HistoryQueryError";
  }
}

export class HistoryStorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HistoryStorageError";
  }
}

export interface HistoryStoreOptions {
  /** Directory holding the versioned per-repository files. */
  directory?: string;
  maxRecords?: number;
  now?: () => Date;
}

interface LoadedFile {
  file: RepositoryHistoryFileDTO | null;
  warnings: string[];
}

interface NormalizedQuery {
  limit: number;
  from: string | null;
  to: string | null;
}

function isErrno(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === code
  );
}

/**
 * Resolve the canonical file path for a repository.
 *
 * Throws for malformed identifiers so URL parameters can never escape the
 * storage directory.
 */
export function repositoryFilePath(
  directory: string,
  fullName: string,
): string {
  const parts = fullName.split("/");
  if (parts.length !== 2) {
    throw new HistoryIdentifierError(
      "Repository must use the owner/name form.",
    );
  }
  const [owner, name] = parts;
  if (
    owner === undefined ||
    name === undefined ||
    owner === "." ||
    owner === ".." ||
    name === "." ||
    name === ".." ||
    !REPOSITORY_SEGMENT.test(owner) ||
    !REPOSITORY_SEGMENT.test(name)
  ) {
    throw new HistoryIdentifierError("Repository identifier is invalid.");
  }
  return join(directory, owner.toLowerCase(), `${name.toLowerCase()}.json`);
}

/**
 * Default storage directory: `<data root>/history/repository-history-v1`.
 *
 * `REPOPULSE_DATA_DIR` overrides the data root; by default it is `./data`
 * relative to the process working directory.
 */
export function defaultHistoryDirectory(
  env: Readonly<Record<string, string | undefined>> = process.env,
  cwd: string = process.cwd(),
): string {
  const configured = env.REPOPULSE_DATA_DIR;
  const root =
    configured !== undefined && configured.trim() !== ""
      ? resolve(cwd, configured)
      : join(cwd, "data");
  return join(root, "history", HISTORY_SCHEMA_VERSION);
}

function normalizeQuery(query: RepositoryHistoryQueryDTO): NormalizedQuery {
  let limit = HISTORY_DEFAULT_LIMIT;
  if (query.limit !== undefined) {
    if (!Number.isInteger(query.limit) || query.limit < 1) {
      throw new HistoryQueryError("limit must be a positive integer.");
    }
    limit = Math.min(query.limit, HISTORY_MAX_LIMIT);
  }

  let from: string | null = null;
  let to: string | null = null;
  if (query.from !== undefined) {
    if (!Number.isFinite(Date.parse(query.from))) {
      throw new HistoryQueryError("from must be a valid ISO date.");
    }
    from = query.from;
  }
  if (query.to !== undefined) {
    if (!Number.isFinite(Date.parse(query.to))) {
      throw new HistoryQueryError("to must be a valid ISO date.");
    }
    to = query.to;
  }
  if (from !== null && to !== null && Date.parse(from) > Date.parse(to)) {
    throw new HistoryQueryError("from must be earlier than to.");
  }

  return { limit, from, to };
}

function factorSignature(record: RepositoryHistoryRecordDTO): string {
  return JSON.stringify(
    record.factors.map((factor) => [
      factor.id,
      factor.score,
      factor.weight,
      factor.available,
      factor.confidence,
    ]),
  );
}

function sameRecordContent(
  a: RepositoryHistoryRecordDTO,
  b: RepositoryHistoryRecordDTO,
): boolean {
  return (
    a.overallScore === b.overallScore &&
    a.scoreLabel === b.scoreLabel &&
    a.coverage === b.coverage &&
    a.confidence === b.confidence &&
    a.scoringModelVersion === b.scoringModelVersion &&
    a.reportSchemaVersion === b.reportSchemaVersion &&
    factorSignature(a) === factorSignature(b)
  );
}

function identityOf(
  repository: RepositoryIntelligenceReportDTO["repository"],
): RepositoryRecordIdentityDTO {
  return {
    id: repository.id,
    name: repository.name,
    fullName: repository.fullName,
    htmlUrl: repository.htmlUrl,
  };
}

export class HistoryStore {
  readonly directory: string;
  private readonly maxRecords: number;
  private readonly now: () => Date;
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(options: HistoryStoreOptions = {}) {
    this.directory = options.directory ?? defaultHistoryDirectory();
    this.maxRecords = options.maxRecords ?? HISTORY_MAX_RECORDS;
    this.now = options.now ?? (() => new Date());
  }

  /** Build a record from a report without persisting it. */
  recordFromReport(
    report: RepositoryIntelligenceReportDTO,
  ): RepositoryHistoryRecordDTO {
    if (!Number.isFinite(Date.parse(report.analyzedAt))) {
      throw new HistoryStorageError(
        "Report analyzedAt is not a valid ISO timestamp.",
      );
    }
    repositoryFilePath(this.directory, report.repository.fullName);

    return {
      recordSchemaVersion: HISTORY_RECORD_SCHEMA_VERSION,
      id: randomUUID(),
      repository: identityOf(report.repository),
      capturedAt: report.analyzedAt,
      overallScore: report.overallScore,
      scoreLabel: report.scoreLabel,
      coverage: report.coverage,
      confidence: report.confidence,
      factors: report.factors.map((factor) => ({
        id: factor.id,
        score: factor.score,
        weight: factor.weight,
        available: factor.available,
        confidence: factor.confidence,
      })),
      scoringModelVersion: report.scoringModelVersion,
      reportSchemaVersion: report.schemaVersion,
    };
  }

  /**
   * Persist a report. Returns the new record, or `null` when the latest stored
   * record is content-identical (repeated identical requests are not appended).
   */
  async saveReport(
    report: RepositoryIntelligenceReportDTO,
  ): Promise<RepositoryHistoryRecordDTO | null> {
    const record = this.recordFromReport(report);
    return this.append(record);
  }

  /** Append a pre-built record (used by tests and imports). */
  async append(
    record: RepositoryHistoryRecordDTO,
  ): Promise<RepositoryHistoryRecordDTO | null> {
    const fullName = record.repository.fullName;
    const path = repositoryFilePath(this.directory, fullName);

    return this.withLock(path, async () => {
      const loaded = await this.load(fullName);
      const existing = loaded.file?.records ?? [];
      const latest = existing[existing.length - 1];
      if (latest !== undefined && sameRecordContent(latest, record)) {
        return null;
      }

      let records = [...existing, record];
      records.sort(
        (a, b) => Date.parse(a.capturedAt) - Date.parse(b.capturedAt),
      );
      if (records.length > this.maxRecords) {
        records = records.slice(records.length - this.maxRecords);
      }

      const file: RepositoryHistoryFileDTO = {
        schemaVersion: HISTORY_SCHEMA_VERSION,
        repository: { ...record.repository },
        updatedAt: this.now().toISOString(),
        records,
      };

      await this.writeAtomic(path, file);
      return record;
    });
  }

  /**
   * Read a repository's history, filtered by an optional date range and bounded
   * by `limit`. The returned records are chronological (oldest first).
   */
  async list(
    fullName: string,
    query: RepositoryHistoryQueryDTO = {},
  ): Promise<RepositoryHistoryResponseDTO> {
    repositoryFilePath(this.directory, fullName);
    const { limit, from, to } = normalizeQuery(query);

    const loaded = await this.load(fullName);
    const records = loaded.file?.records ?? [];
    const fromMs = from === null ? null : Date.parse(from);
    const toMs = to === null ? null : Date.parse(to);

    const filtered = records.filter((record) => {
      const time = Date.parse(record.capturedAt);
      if (fromMs !== null && time < fromMs) return false;
      if (toMs !== null && time > toMs) return false;
      return true;
    });

    const total = filtered.length;
    const bounded = filtered.slice(Math.max(0, total - limit));

    return {
      schemaVersion: HISTORY_SCHEMA_VERSION,
      repository: {
        fullName: loaded.file?.repository.fullName ?? fullName,
        htmlUrl: loaded.file?.repository.htmlUrl ?? null,
      },
      records: bounded,
      total,
      limit,
      from,
      to,
      warnings: loaded.warnings,
    };
  }

  /** Number of valid records currently stored for a repository. */
  async count(fullName: string): Promise<number> {
    repositoryFilePath(this.directory, fullName);
    const loaded = await this.load(fullName);
    return loaded.file?.records.length ?? 0;
  }

  private withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(key) ?? Promise.resolve();
    const run = previous.then(fn, fn);
    // Keep the queue tail settled so one failure cannot block later writes.
    this.queues.set(
      key,
      run.then(
        () => undefined,
        () => undefined,
      ),
    );
    return run;
  }

  private async load(fullName: string): Promise<LoadedFile> {
    const path = repositoryFilePath(this.directory, fullName);

    let text: string;
    try {
      text = await readFile(path, "utf8");
    } catch (error) {
      if (isErrno(error, "ENOENT")) {
        return { file: null, warnings: [] };
      }
      throw new HistoryStorageError("Could not read history storage.");
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      await this.backup(path, "corrupt");
      return {
        file: null,
        warnings: [
          "History file was corrupted and has been preserved as a backup.",
        ],
      };
    }

    if (
      !isRepositoryHistoryFile(parsed) ||
      parsed.schemaVersion !== HISTORY_SCHEMA_VERSION
    ) {
      await this.backup(path, "unsupported");
      return {
        file: null,
        warnings: [
          "History file used an unsupported schema and has been preserved as a backup.",
        ],
      };
    }

    const validRecords = parsed.records.filter(isRepositoryHistoryRecord);
    const dropped = parsed.records.length - validRecords.length;

    return {
      file: { ...parsed, records: validRecords },
      warnings:
        dropped > 0
          ? [`${dropped} invalid history record(s) were ignored.`]
          : [],
    };
  }

  private async backup(path: string, label: string): Promise<void> {
    try {
      await rename(path, `${path}.${label}-${Date.now()}`);
    } catch {
      // Best effort: if the file vanished, there is nothing to preserve.
    }
  }

  private async writeAtomic(
    path: string,
    file: RepositoryHistoryFileDTO,
  ): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    const temp = `${path}.tmp-${process.pid}-${randomUUID()}`;
    try {
      await writeFile(temp, `${JSON.stringify(file, null, 2)}\n`, {
        encoding: "utf8",
        mode: 0o600,
      });
      await rename(temp, path);
    } catch {
      await unlink(temp).catch(() => undefined);
      throw new HistoryStorageError("Could not write history storage.");
    }
  }
}

export function createHistoryStore(
  options: HistoryStoreOptions = {},
): HistoryStore {
  return new HistoryStore(options);
}
