import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { TS119612_SOURCE } from "./standards/ts119612Requirements.js";
import { loadTs119612SchemaManifest } from "./standards/ts119612Schemas.js";
import { TS119602_PROFILES, TS119602_SOURCE } from "./standards/ts119602Requirements.js";
import { loadTs119602SchemaManifest } from "./standards/ts119602Schemas.js";

const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { version?: unknown };

export const TOOL_NAME = "we-build-tl-audit" as const;
/** The only environment variable this application reads into report provenance. */
export const BUILD_REVISION_ENV = "BUILD_REVISION";

const packageVersion = typeof pkg.version === "string" && pkg.version.trim() ? pkg.version.trim() : "unknown";
const embeddedRevisionFile = new URL("./build-revision.json", import.meta.url);
const revisionPattern = /^[0-9a-f]{7,64}$/i;

export type BuildRevisionSource = "embedded_build" | "environment" | "unavailable";

/** The deployed build identity, kept separate from any source-checkout revision. */
export interface BuildInfo {
  name: typeof TOOL_NAME;
  version: string;
  revision: string | null;
  revisionSource: BuildRevisionSource;
}

export interface SchemaProvenance {
  binding: "xml" | "json";
  /** Manifest-relative entrypoint path of the validated schema. */
  sourcePath: string;
  sourceRepository: string | null;
  sourceTag: string | null;
  sourceCommit: string | null;
  sha256: string;
  bytes: number;
}

/** A standard bundle this release can assess, with its pinned schema provenance. */
export interface AppliedStandardProvenance {
  id: "etsi_ts_119_612" | "etsi_ts_119_602";
  standard: string;
  version: string;
  documentUrl: string;
  /** Profile identifiers this release can select or report for the standard. */
  profiles: string[];
  schemas: SchemaProvenance[];
}

export interface AuditProvenance {
  tool: BuildInfo;
  assessmentTime: string;
  standards: AppliedStandardProvenance[];
}

export function createBuildInfo(args: {
  version: string;
  /** Revision embedded into the build artifact; omit for a source-mode build. */
  embeddedRevision?: string | null;
  env?: NodeJS.ProcessEnv;
}): BuildInfo {
  const version = args.version.trim() || "unknown";
  if (typeof args.embeddedRevision === "string" && revisionPattern.test(args.embeddedRevision)) {
    return { name: TOOL_NAME, version, revision: args.embeddedRevision, revisionSource: "embedded_build" };
  }
  const configured = args.env?.[BUILD_REVISION_ENV];
  if (typeof configured === "string" && revisionPattern.test(configured)) {
    return { name: TOOL_NAME, version, revision: configured, revisionSource: "environment" };
  }
  return { name: TOOL_NAME, version, revision: null, revisionSource: "unavailable" };
}

/**
 * Resolve the deployed build identity once per process.
 *
 * The embedded revision is written into `dist/` by the container build. A local
 * source checkout can supply the same allow-listed value through
 * `BUILD_REVISION`. Nothing else from the environment is read, and no git
 * command or `.git` directory is required at runtime.
 */
export function loadBuildInfo(
  env: NodeJS.ProcessEnv = process.env,
  embeddedRevision: string | null = readEmbeddedRevision(),
): BuildInfo {
  return createBuildInfo({ version: packageVersion, embeddedRevision, env });
}

/** Accept a string or a pre-resolved identity; string callers report an unavailable revision. */
export function toBuildInfo(tool: string | BuildInfo): BuildInfo {
  return typeof tool === "string"
    ? { name: TOOL_NAME, version: tool, revision: null, revisionSource: "unavailable" }
    : tool;
}

export function describeRevisionSource(source: BuildRevisionSource): string {
  switch (source) {
    case "embedded_build":
      return "embedded in the build";
    case "environment":
      return `configured with ${BUILD_REVISION_ENV}`;
    case "unavailable":
      return "no embedded or configured build revision";
    default:
      return "source not recorded";
  }
}

export function describeBuildRevision(build: BuildInfo): string {
  if (build.revision) return `${build.revision} (${describeRevisionSource(build.revisionSource)})`;
  return `not available (${describeRevisionSource(build.revisionSource)})`;
}

export function createAuditProvenance(args: {
  tool: BuildInfo;
  assessmentTime: string;
  standards: AppliedStandardProvenance[];
}): AuditProvenance {
  return {
    tool: args.tool,
    assessmentTime: args.assessmentTime,
    standards: args.standards,
  };
}

let standardsPromise: Promise<AppliedStandardProvenance[]> | undefined;

/** Load the pinned schema provenance once per process. Missing bundles degrade to empty schema lists. */
export function loadAppliedStandardsProvenance(): Promise<AppliedStandardProvenance[]> {
  standardsPromise ??= Promise.all([ts119612Provenance(), ts119602Provenance()]);
  return standardsPromise;
}

async function ts119612Provenance(): Promise<AppliedStandardProvenance> {
  const base = {
    id: "etsi_ts_119_612" as const,
    standard: TS119612_SOURCE.document,
    documentUrl: TS119612_SOURCE.url,
    profiles: ["eudiRiTs119612", "weBuildTs119612"],
  };
  try {
    const manifest = await loadTs119612SchemaManifest();
    return {
      ...base,
      version: manifest.standardVersion,
      schemas: schemaEntries(manifest, "xml", [manifest.entrypoints.base]),
    };
  } catch {
    return { ...base, version: TS119612_SOURCE.version.replace(/^V/, ""), schemas: [] };
  }
}

async function ts119602Provenance(): Promise<AppliedStandardProvenance> {
  const base = {
    id: "etsi_ts_119_602" as const,
    standard: TS119602_SOURCE.document,
    documentUrl: TS119602_SOURCE.url,
    profiles: [...TS119602_PROFILES],
  };
  try {
    const manifest = await loadTs119602SchemaManifest();
    return {
      ...base,
      version: manifest.standardVersion,
      schemas: [
        ...schemaEntries(manifest, "json", [manifest.entrypoints.json.base]),
        ...schemaEntries(manifest, "xml", [manifest.entrypoints.xml.base]),
      ],
    };
  } catch {
    return { ...base, version: TS119602_SOURCE.version.replace(/^V/, ""), schemas: [] };
  }
}

function schemaEntries(
  manifest: {
    sources: { etsiForge: { repository?: string; tag?: string; commit?: string } };
    files: Array<{ path: string; sha256: string; bytes: number }>;
  },
  binding: SchemaProvenance["binding"],
  entrypoints: string[],
): SchemaProvenance[] {
  return entrypoints.flatMap((entrypoint) => {
    const file = manifest.files.find((candidate) => candidate.path === entrypoint);
    if (!file) return [];
    return [{
      binding,
      sourcePath: file.path,
      sourceRepository: manifest.sources.etsiForge.repository ?? null,
      sourceTag: manifest.sources.etsiForge.tag ?? null,
      sourceCommit: manifest.sources.etsiForge.commit ?? null,
      sha256: file.sha256,
      bytes: file.bytes,
    }];
  });
}

function readEmbeddedRevision(): string | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(embeddedRevisionFile, "utf8"));
    if (typeof parsed !== "object" || parsed === null) return null;
    const candidate = parsed as { revision?: unknown; source?: unknown };
    if (candidate.source !== "embedded_build") return null;
    return typeof candidate.revision === "string" ? candidate.revision : null;
  } catch {
    return null;
  }
}
