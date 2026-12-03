import { createHash, randomBytes } from "node:crypto";
import { access, appendFile, constants, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import type { ExportCounts } from "../report/exportModel.js";
import type { AptitudeProfileSelection, AuditReport, TrustedListAuditResult } from "../types.js";

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

/** Bumped only with a migration; every stored run keeps rendering after a deployment. */
export const RUN_FORMAT_VERSION = 1;

/** 128 random bits, base64url: unguessable, so a link is the only way to a run. */
const RUN_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;

export type RunTarget = "lotl" | "artifact";

export interface RunOptions {
  concurrency?: number;
  timeoutMs?: number;
  strict?: boolean;
  includeJsonLoteChecks?: boolean;
  fetch?: boolean;
}

/** What was audited and how; enough to run the same audit again. */
export interface RunRequest {
  target: RunTarget;
  url?: string;
  fileName?: string;
  contentType?: string;
  options?: RunOptions;
  profile?: AptitudeProfileSelection;
}

export type RunResponse = { report: AuditReport; markdown: string } | { result: TrustedListAuditResult };

/** One history entry: who ran what, with which build, and what it found. */
export interface RunSummary {
  id: string;
  createdAt: string;
  target: RunTarget;
  source: { kind: "url"; url: string } | { kind: "content"; fileName?: string; contentType?: string };
  /** SHA-256 of the audited bytes: the fetched document for a URL run, the upload otherwise. */
  contentSha256?: string;
  /** Size in bytes of the stored upload; absent for URL runs. */
  contentBytes?: number;
  tool: { version: string; revision: string | null };
  counts: Pick<ExportCounts, "total" | "byStatus" | "unresolved">;
}

export interface StoredRun extends RunSummary {
  formatVersion: typeof RUN_FORMAT_VERSION;
  request: RunRequest;
  response: RunResponse;
}

interface RunRecord extends RunSummary {
  formatVersion: typeof RUN_FORMAT_VERSION;
  request: RunRequest;
  sourceKeys: string[];
}

export interface NewRun {
  createdAt: string;
  request: RunRequest;
  response: RunResponse;
  /** The uploaded document; stored so the run can be downloaded and run again. */
  content?: string;
  contentSha256?: string;
  tool: RunSummary["tool"];
  counts: RunSummary["counts"];
}

export class RunTooLargeError extends Error {
  readonly statusCode = 413;
  readonly code = "run_too_large";

  constructor(readonly bytes: number, readonly limit: number) {
    super(`The run is ${bytes} bytes, more than the ${limit}-byte storage limit (RUN_MAX_BYTES).`);
  }
}

/**
 * Audit runs on the local file system, one directory per run:
 * `runs/<id>/run.json` (summary and request, written last), `report.json.gz`
 * and, for uploads, `content.gz`. `sources/<hash>.jsonl` lists the runs of one
 * source (URL or content SHA-256) so a run can show its history.
 */
export class RunStore {
  readonly directory: string;

  constructor(directory: string, private readonly maxBytes: number) {
    this.directory = resolve(directory);
  }

  /** Fails at startup, not on the first audit, when DATA_DIR cannot hold runs. */
  async ensureWritable(): Promise<void> {
    await mkdir(join(this.directory, "runs"), { recursive: true });
    await access(this.directory, constants.W_OK);
  }

  async save(run: NewRun): Promise<StoredRun> {
    const reportJson = JSON.stringify(run.response);
    const bytes = Buffer.byteLength(reportJson) + (run.content === undefined ? 0 : Buffer.byteLength(run.content));
    if (bytes > this.maxBytes) throw new RunTooLargeError(bytes, this.maxBytes);

    const id = randomBytes(16).toString("base64url");
    const runDirectory = this.runDirectory(id);
    await mkdir(runDirectory, { recursive: true });
    await writeFile(join(runDirectory, "report.json.gz"), await gzipAsync(reportJson));
    if (run.content !== undefined) await writeFile(join(runDirectory, "content.gz"), await gzipAsync(run.content));

    const { request } = run;
    const summary: RunSummary = {
      id,
      createdAt: run.createdAt,
      target: request.target,
      source:
        request.url !== undefined
          ? { kind: "url", url: request.url }
          : { kind: "content", fileName: request.fileName, contentType: request.contentType },
      contentSha256: run.contentSha256,
      contentBytes: run.content === undefined ? undefined : Buffer.byteLength(run.content),
      tool: run.tool,
      counts: run.counts,
    };
    const sourceKeys = [
      ...(request.url !== undefined ? [`url:${request.url}`] : []),
      ...(run.contentSha256 ? [`sha256:${run.contentSha256}`] : []),
    ];
    const record: RunRecord = { formatVersion: RUN_FORMAT_VERSION, ...summary, request, sourceKeys };
    // run.json is the commit marker: a run without it was never saved.
    await writeFile(join(runDirectory, "run.json.tmp"), JSON.stringify(record));
    await rename(join(runDirectory, "run.json.tmp"), join(runDirectory, "run.json"));

    await mkdir(join(this.directory, "sources"), { recursive: true });
    const line = `${JSON.stringify(summary)}\n`;
    for (const key of sourceKeys) await appendFile(this.sourceIndex(key), line);
    return { formatVersion: RUN_FORMAT_VERSION, ...summary, request, response: run.response };
  }

  async exists(id: string): Promise<boolean> {
    return (await this.record(id)) !== null;
  }

  async get(id: string): Promise<StoredRun | null> {
    const record = await this.record(id);
    if (!record) return null;
    const { sourceKeys: _sourceKeys, ...run } = record;
    const response = JSON.parse((await gunzipAsync(await readFile(join(this.runDirectory(id), "report.json.gz")))).toString("utf8")) as RunResponse;
    return { ...run, response };
  }

  /** The uploaded document of a content run, or null for URL runs and unknown IDs. */
  async content(id: string): Promise<{ content: string; fileName?: string; contentType?: string } | null> {
    const record = await this.record(id);
    if (!record || record.source.kind !== "content") return null;
    const content = (await gunzipAsync(await readFile(join(this.runDirectory(id), "content.gz")))).toString("utf8");
    return { content, fileName: record.source.fileName, contentType: record.source.contentType };
  }

  /** Every run sharing a URL or a content SHA-256 with this run, newest first, this run included. */
  async history(id: string): Promise<RunSummary[] | null> {
    const record = await this.record(id);
    if (!record) return null;
    const runs = new Map<string, RunSummary>();
    for (const key of record.sourceKeys) {
      const lines = await readFile(this.sourceIndex(key), "utf8").catch(missingAs(""));
      for (const line of lines.split("\n")) {
        if (!line) continue;
        const summary = JSON.parse(line) as RunSummary;
        runs.set(summary.id, summary);
      }
    }
    return [...runs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  }

  /** The request and upload needed to run the same audit again. */
  async rerunInput(id: string): Promise<{ request: RunRequest; content?: string } | null> {
    const record = await this.record(id);
    if (!record) return null;
    if (record.source.kind === "url") return { request: record.request };
    const stored = await this.content(id);
    return stored && { request: record.request, content: stored.content };
  }

  private async record(id: string): Promise<RunRecord | null> {
    if (!RUN_ID_PATTERN.test(id)) return null;
    const text = await readFile(join(this.runDirectory(id), "run.json"), "utf8").catch(missingAs(null));
    return text === null ? null : (JSON.parse(text) as RunRecord);
  }

  private runDirectory(id: string): string {
    return join(this.directory, "runs", id);
  }

  private sourceIndex(key: string): string {
    return join(this.directory, "sources", `${createHash("sha256").update(key).digest("hex")}.jsonl`);
  }
}

function missingAs<T>(value: T): (error: NodeJS.ErrnoException) => T {
  return (error) => {
    if (error.code === "ENOENT") return value;
    throw error;
  };
}
