import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { TS119612_SOURCE } from "./standards/ts119612Requirements.js";
import { loadTs119612SchemaManifest, TS119612_SCHEMA_BUNDLE_DIRECTORY } from "./standards/ts119612Schemas.js";
import { TS119602_PROFILES, TS119602_SOURCE } from "./standards/ts119602Requirements.js";
import { loadTs119602SchemaManifest, TS119602_SCHEMA_BUNDLE_DIRECTORY } from "./standards/ts119602Schemas.js";
import { APTITUDE_PR135_PROFILE } from "./profiles/aptitudePr135.js";
import type { StandardApplicability } from "./types.js";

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
  /**
   * Repository-relative directory of the pinned schema bundle (for example
   * `schemas/etsi-ts-119-612/v2.4.1`), so a source-repository URL at the build
   * revision locates the exact schemas this build validates against.
   */
  bundlePath: string;
  /** Profile identifiers this release can select or report for the standard. */
  profiles: string[];
  schemas: SchemaProvenance[];
}

/**
 * An opt-in application profile installed in this build. Its source revision
 * is the pinned specification revision, independent of the tool's own build
 * revision; a report applies it only when a request explicitly selects it.
 */
export interface ApplicationProfileProvenance {
  id: string;
  label: string;
  sourceState: "open_draft";
  sourceUrl: string;
  sourceRevision: string;
  /** The specification files at `sourceRevision`. */
  sourceRevisionUrl: string;
  baseRevision: string;
  selection: "explicit_opt_in";
  standards: Array<{ standard: string; edition: string; status: "published" | "draft"; mapping: string }>;
  declaredDeviations: string[];
  limitations: string[];
}

export interface AuditProvenance {
  tool: BuildInfo;
  assessmentTime: string;
  /** Standard bundles available in this build; each result's standardApplicability records which were applied. */
  standards: AppliedStandardProvenance[];
  /** Opt-in application profiles available in this build; each result records whether one was selected. */
  applicationProfiles: ApplicationProfileProvenance[];
}

/** Application profiles this build can apply on explicit request. */
export const INSTALLED_APPLICATION_PROFILES: readonly ApplicationProfileProvenance[] = Object.freeze([
  {
    id: APTITUDE_PR135_PROFILE.id,
    label: APTITUDE_PR135_PROFILE.label,
    sourceState: APTITUDE_PR135_PROFILE.state,
    sourceUrl: APTITUDE_PR135_PROFILE.prUrl,
    sourceRevision: APTITUDE_PR135_PROFILE.headSha,
    sourceRevisionUrl: APTITUDE_PR135_PROFILE.revisionUrl,
    baseRevision: APTITUDE_PR135_PROFILE.baseSha,
    selection: "explicit_opt_in" as const,
    standards: APTITUDE_PR135_PROFILE.standards.map((reference) => ({ ...reference })),
    declaredDeviations: [...APTITUDE_PR135_PROFILE.declaredDeviations],
    limitations: [...APTITUDE_PR135_PROFILE.limitations],
  },
]);

/**
 * The subset of available standard bundles whose checks applied to one result.
 * A bundle the build ships but the artifact did not trigger is not reported as applied.
 */
export function appliedStandardsFor(
  applicability: StandardApplicability,
  available: readonly AppliedStandardProvenance[],
): AppliedStandardProvenance[] {
  return available.filter((standard) =>
    standard.id === "etsi_ts_119_612" ? applicability.ts119612 === "applicable" : applicability.ts119602 === "applicable",
  );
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
    applicationProfiles: [...INSTALLED_APPLICATION_PROFILES],
  };
}

/** Build and pinned-source identities shared verbatim by /health and every report. */
export interface DeployedIdentity extends BuildInfo {
  standards: Array<
    Pick<AppliedStandardProvenance, "id" | "version"> & {
      schemas: Array<Pick<SchemaProvenance, "binding" | "sourcePath" | "sha256">>;
    }
  >;
  applicationProfiles: Array<Pick<ApplicationProfileProvenance, "id" | "sourceState" | "sourceRevision">>;
}

export function deployedIdentity(build: BuildInfo, standards: readonly AppliedStandardProvenance[]): DeployedIdentity {
  return {
    ...build,
    standards: standards.map((standard) => ({
      id: standard.id,
      version: standard.version,
      schemas: standard.schemas.map(({ binding, sourcePath, sha256 }) => ({ binding, sourcePath, sha256 })),
    })),
    applicationProfiles: INSTALLED_APPLICATION_PROFILES.map(({ id, sourceState, sourceRevision }) => ({
      id,
      sourceState,
      sourceRevision,
    })),
  };
}

let standardsPromise: Promise<AppliedStandardProvenance[]> | undefined;

/** `src/` and `dist/` both sit directly under the repository root, beside `schemas/`. */
const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));

/** The bundle directory as a repository-relative POSIX path, the form a repository URL takes. */
function repositoryPath(directory: string): string {
  return relative(repositoryRoot, directory).split(sep).join("/");
}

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
    bundlePath: repositoryPath(TS119612_SCHEMA_BUNDLE_DIRECTORY),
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
    bundlePath: repositoryPath(TS119602_SCHEMA_BUNDLE_DIRECTORY),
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
