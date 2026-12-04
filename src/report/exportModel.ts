import { createHash } from "node:crypto";
import { appliedStandardsFor } from "../provenance.js";
import type { AppliedStandardProvenance, ApplicationProfileProvenance, BuildInfo } from "../provenance.js";
import type {
  AuditReport,
  CertificateSummary,
  CheckResult,
  TrustedListAuditResult,
  Ts119602Classification,
} from "../types.js";
import { createReportFixtureGroups, createResultAxisBlocks, findingPresentation } from "./findingPresentation.js";
import type { FindingExplanation, FindingLike, ReportFixtureGroup, ResultAxisDetail } from "./findingPresentation.js";

export const EXPORT_MODEL_VERSION = 1 as const;
export const INLINE_EVIDENCE_LIMIT = 400;
export const MAX_EXPORT_REQUEST_BYTES = 32 * 1024 * 1024;

export type ExportFormat = "json" | "markdown" | "pdf";
export type ExportScopeKind = "full" | "list" | "artifact";

export interface ExportScope {
  kind: ExportScopeKind;
  /** Required for a list scope; matches TrustedListAuditResult.id, including the index assessment. */
  resultId?: string;
}

export interface ExportSnapshot {
  report?: AuditReport;
  result?: TrustedListAuditResult;
}

export type ExportErrorCode =
  | "invalid_snapshot"
  | "invalid_scope"
  | "too_large"
  | "timeout"
  | "render_failed";

export class ExportError extends Error {
  readonly code: ExportErrorCode;
  readonly statusCode: number;

  constructor(code: ExportErrorCode, message: string, statusCode?: number) {
    super(message);
    this.name = "ExportError";
    this.code = code;
    this.statusCode = statusCode ?? (code === "too_large" ? 413 : code === "timeout" ? 504 : 400);
  }
}

export interface ExportCounts {
  total: number;
  byStatus: Record<string, number>;
  statuses: Array<{
    status: string;
    label: string;
    count: number;
    unresolved: boolean;
    known: boolean;
  }>;
  unresolved: number;
  notApplicable: number;
  unresolvedDefinition: string;
}

export interface ExportCheck {
  check: CheckResult;
  explanation: FindingExplanation;
  /** Whether the explanation text applies: unresolved, not-applicable and unknown statuses only, as on screen. */
  explained: boolean;
  /** Evidence appendix entry for bulky evidence that is not rendered in Markdown/PDF. */
  evidenceRef?: string;
}

export interface ExportAxisBlock {
  axis: string;
  label: string;
  title: string;
  statement: string;
  status: string;
  details: ResultAxisDetail[];
  limitations: string[];
  counts: ExportCounts;
  checks: ExportCheck[];
}

/** Report-level fixture-readiness, FCAF or negative-scenario group, as shown on screen. */
export interface ExportFixtureGroup {
  kind: ReportFixtureGroup["kind"];
  title: string;
  description: string;
  counts: ExportCounts;
  checks: ExportCheck[];
}

export interface ExportVerdicts {
  ts119612: {
    applicable: boolean;
    conformanceLevel: string;
    score: number | null;
  };
  ts119602: {
    applicable: boolean;
    conformanceLevel: string;
    score: number | null;
  };
  referenceProfiles: Array<{
    id: "eudiRiTs119612" | "weBuildTs119612";
    label: string;
    applicability: string;
    recognized: boolean;
  }>;
  aptitudeProfile?: {
    profileId: string;
    /** Pinned specification head of the selected profile; distinct from the tool build revision. */
    profileRevision: string;
    status: string;
    subStatus?: string;
  };
}

export type ExportArtifactRole = "index" | "child" | "standalone";

/**
 * Where a list's display name comes from. Observed names are read from the
 * saved artifact itself; they are not declared by a parent pointer and are
 * not authenticated identities.
 */
export type ExportIdentityBasis =
  | "observed_scheme_name"
  | "observed_lotl_scheme_name"
  | "observed_scheme_operator"
  | "declared_scheme_operator"
  | "source";

export interface ExportIdentity {
  name: string;
  basis: ExportIdentityBasis;
  /** Human statement of the basis, for example "scheme name observed in the list (not authenticated)". */
  basisLabel: string;
}

export interface ExportArtifact {
  id: string;
  index: number;
  role: ExportArtifactRole;
  /** The artifact's own display identity; never its parent's name. */
  identity: ExportIdentity;
  source: string;
  location: string;
  declared: TrustedListAuditResult["declared"];
  detected: TrustedListAuditResult["detected"];
  fetch: TrustedListAuditResult["fetch"];
  inputSha256?: string;
  applicability: TrustedListAuditResult["standardApplicability"];
  /** Available standard bundles whose checks applied to this artifact. */
  appliedStandards: AppliedStandardProvenance[];
  classification: Ts119602Classification;
  verdicts: ExportVerdicts;
  counts: ExportCounts;
  checks: ExportCheck[];
  axisBlocks: ExportAxisBlock[];
  certificates: CertificateSummary[];
  coverage: {
    ts119612?: {
      ledger: TrustedListAuditResult["ts119612Coverage"] extends infer T
        ? T extends { ledger: infer L }
          ? L
          : never
        : never;
      completeVerdictEligible?: boolean;
    };
    ts119602?: {
      ledger: TrustedListAuditResult["ts119602Coverage"] extends infer T
        ? T extends { ledger: infer L }
          ? L
          : never
        : never;
      completeVerdictEligible?: boolean;
    };
  };
  limitations: string[];
}

export interface ExportEvidenceEntry {
  id: string;
  artifactId: string;
  artifactIndex: number;
  checkId: string;
  sha256: string;
  bytes: number;
  rendering: "json_only" | "certificate_summary";
  note: string;
}

export interface ExportParentContext {
  input: AuditReport["input"];
  lotl: AuditReport["lotl"];
  index?: {
    id: string;
    source: string;
    inputSha256?: string;
    fetchOutcome: string;
    verdicts: ExportVerdicts;
  };
  pointerDeclaration: TrustedListAuditResult["declared"];
  trustScope: string;
}

export interface ExportAxisSummary {
  axis: string;
  label: string;
  title: string;
  status: string;
  statement: string;
  counts: ExportCounts;
  artifactIds: string[];
}

export interface ExportModel {
  exportVersion: typeof EXPORT_MODEL_VERSION;
  sourceKind: "report" | "result";
  scope: {
    kind: ExportScopeKind;
    title: string;
    statement: string;
    /** The assessed list (list and artifact scopes) or the root LoTL (full scope). */
    identity: ExportIdentity;
    resultIds: string[];
    resultId?: string;
    role?: ExportArtifactRole;
  };
  assessmentTime: string;
  tool: BuildInfo;
  /** Standard bundles available in the build that produced the snapshot. */
  standards: AppliedStandardProvenance[];
  /** Opt-in application profiles available in that build; empty when the snapshot predates them. */
  applicationProfiles: ApplicationProfileProvenance[];
  input: {
    source: string;
    kind?: string;
    sha256?: string;
  };
  parentContext?: ExportParentContext;
  artifacts: ExportArtifact[];
  /** Full scope only: the report-level groups the screen lists beside the artifacts. */
  fixtureGroups: ExportFixtureGroup[];
  /** Every check in scope except the separate result axes, matching the screen totals. */
  counts: ExportCounts;
  axes: ExportAxisSummary[];
  evidenceAppendix: ExportEvidenceEntry[];
  limitations: string[];
  nonRenderedRawMaterial: string[];
  fileStem: string;
}

export function countFindings(checks: readonly FindingLike[]): ExportCounts {
  const summary = findingPresentation.summarize(checks);
  return {
    total: summary.total,
    byStatus: summary.byStatus,
    statuses: summary.statuses.map((status) => ({
      status: status.status,
      label: status.label,
      count: summary.byStatus[status.status] ?? 0,
      unresolved: status.unresolved,
      known: status.known,
    })),
    unresolved: summary.unresolved,
    notApplicable: summary.byStatus.not_applicable ?? 0,
    unresolvedDefinition: summary.unresolvedDefinition,
  };
}

export function buildExportModel(snapshot: ExportSnapshot, scope: ExportScope): ExportModel {
  if (!["full", "list", "artifact"].includes(scope.kind)) {
    throw new ExportError("invalid_scope", "The export scope must be full, list or artifact.");
  }
  const report = snapshot.report;
  const standalone = snapshot.result;
  if (!report && !standalone) {
    throw new ExportError("invalid_snapshot", "Provide the saved AuditReport or standalone TrustedListAuditResult to export.");
  }
  if (scope.kind === "full" && !report) {
    throw new ExportError("invalid_scope", "A full-analysis export requires the saved LoTL AuditReport.");
  }
  if (scope.kind === "artifact" && !standalone) {
    throw new ExportError("invalid_scope", "A standalone artifact export requires the saved TrustedListAuditResult.");
  }

  const provenance = report?.provenance ?? standalone?.provenance;
  const assessmentTime = provenance?.assessmentTime ?? report?.generatedAt ?? "not recorded";
  const tool: BuildInfo = provenance?.tool ?? {
    name: report?.tool?.name ?? "we-build-tl-audit",
    version: report?.tool?.version ?? "unknown",
    revision: null,
    revisionSource: "unavailable",
  };
  const standards = provenance?.standards ?? [];
  const applicationProfiles = provenance?.applicationProfiles ?? [];
  const evidenceAppendix: ExportEvidenceEntry[] = [];

  let selected: Array<{ result: TrustedListAuditResult; role: ExportArtifactRole }> = [];
  let role: ExportArtifactRole | undefined;
  let resultId: string | undefined;
  let parentContext: ExportParentContext | undefined;
  let scopeTitle = "";
  let scopeStatement = "";
  let scopeIdentity: ExportIdentity = sourceIdentity(report?.input.source ?? standalone?.source ?? "not recorded");
  let input: ExportModel["input"] = { source: report?.input.source ?? standalone?.source ?? "not recorded" };

  if (scope.kind === "full" && report) {
    selected = [
      ...(report.lotlAssessment ? [{ result: report.lotlAssessment, role: "index" as const }] : []),
      ...report.results.map((result) => ({ result, role: "child" as const })),
    ];
    input = { source: report.input.source, kind: report.input.kind, sha256: report.input.sha256 };
    scopeIdentity = reportIdentity(report);
    scopeTitle = `Full trusted-list analysis — ${scopeIdentity.name}`;
    scopeStatement =
      "Full analysis of the saved inspection snapshot. It includes the index assessment, every pointed list including failed fetches, and all recorded findings. No sibling is omitted from this scope.";
  } else if (scope.kind === "list" && report) {
    if (!scope.resultId) {
      throw new ExportError("invalid_scope", "A per-list export requires the resultId of the saved list assessment.");
    }
    const index = report.lotlAssessment?.id === scope.resultId ? report.lotlAssessment : undefined;
    const child = report.results.find((result) => result.id === scope.resultId);
    const found = index ?? child;
    if (!found) {
      throw new ExportError("invalid_scope", `No saved list assessment has resultId ${scope.resultId}.`);
    }
    role = index ? "index" : "child";
    resultId = found.id;
    selected = [{ result: found, role }];
    input = { source: report.input.source, kind: report.input.kind, sha256: report.input.sha256 };
    parentContext = {
      input: report.input,
      lotl: report.lotl,
      index:
        role === "child" && report.lotlAssessment
          ? {
              id: report.lotlAssessment.id,
              source: report.lotlAssessment.source,
              inputSha256: report.lotlAssessment.fetch.sha256,
              fetchOutcome: describeFetch(report.lotlAssessment),
              verdicts: verdictsFor(report.lotlAssessment),
            }
          : undefined,
      pointerDeclaration: found.declared,
      trustScope:
        "Only this list's own declared type, territory and signer context is assessed. The parent LoTL and index are context, and their trust is not inherited by, or transferred to, this list.",
    };
    scopeIdentity = identityOf(found, role, report);
    scopeTitle = `List assessment (${role === "index" ? "index/root" : "pointed list"}) — ${scopeIdentity.name}`;
    scopeStatement =
      "Per-list export of the saved inspection snapshot. It includes only this list's assessment, its own declared type/territory/signer context and the necessary parent/declaration context. Sibling lists are excluded and no other card's trust is inherited.";
  } else if (scope.kind === "artifact" && standalone) {
    role = "standalone";
    selected = [{ result: standalone, role }];
    input = { source: standalone.source, kind: "artifact", sha256: standalone.fetch.sha256 };
    scopeIdentity = identityOf(standalone, role, undefined);
    scopeTitle = `Standalone artifact assessment — ${scopeIdentity.name}`;
    scopeStatement =
      "Standalone artifact export of the saved inspection snapshot. It includes only this artifact's assessment. No parent LoTL, sibling list or inherited trust is present.";
  }

  const artifacts = selected.map(({ result, role: artifactRole }, index) =>
    buildArtifact(result, artifactRole, index + 1, identityOf(result, artifactRole, report), evidenceAppendix, standards),
  );
  const fixtureGroups: ExportFixtureGroup[] = scope.kind === "full" && report
    ? createReportFixtureGroups()(report).map((group) => ({
      kind: group.kind,
      title: group.title,
      description: group.description,
      counts: countFindings(group.checks),
      checks: buildChecksFrom(group.checks, group.kind, evidenceAppendix, "fixture", `report:${group.kind}`, 0),
    }))
    : [];
  const checks = [...artifacts, ...fixtureGroups].flatMap((entry) => entry.checks.map((item) => item.check));
  const counts = countFindings(checks);

  const axisMap = new Map<string, ExportAxisSummary>();
  for (const artifact of artifacts) {
    for (const block of artifact.axisBlocks) {
      const existing = axisMap.get(block.axis);
      if (existing) {
        existing.artifactIds.push(artifact.id);
        continue;
      }
      axisMap.set(block.axis, {
        axis: block.axis,
        label: block.label,
        title: block.title,
        status: block.status,
        statement: block.statement,
        counts: block.counts,
        artifactIds: [artifact.id],
      });
    }
  }

  const artifactLimitations = unique(artifacts.flatMap((artifact) => artifact.limitations));
  const axisLimitations = unique(artifacts.flatMap((artifact) => artifact.axisBlocks.flatMap((block) => block.limitations)));
  const limitations = unique([
    "This export is a technical inspection of the saved snapshot, not legal certification, an official EU qualification, or a production trust decision.",
    "The export is built from the saved inspection snapshot. It does not fetch, re-audit or authenticate any source, including the Aptitude OJA.",
    ...(report?.fixtureReadiness?.caveats ?? []),
    ...artifactLimitations,
    ...axisLimitations,
  ]);

  return {
    exportVersion: EXPORT_MODEL_VERSION,
    sourceKind: report ? "report" : "result",
    scope: {
      kind: scope.kind,
      title: scopeTitle,
      statement: scopeStatement,
      identity: scopeIdentity,
      resultIds: selected.map(({ result }) => result.id),
      resultId,
      role,
    },
    assessmentTime,
    tool,
    standards,
    applicationProfiles,
    input,
    parentContext,
    artifacts,
    fixtureGroups,
    counts,
    axes: [...axisMap.values()],
    evidenceAppendix,
    limitations,
    nonRenderedRawMaterial: [
      "Bulky check evidence (more than 400 characters, or certificate-like base64) is identified in the evidence appendix by stable ID, SHA-256 and byte size. Its complete value is preserved only in the JSON export.",
      "Raw fetched artifact bodies are not stored in the saved inspection snapshot and are therefore not reproduced in any export format. The snapshot records the source URL, byte count and SHA-256; CLI runs may save raw files separately under the audit output directory.",
      "Embedded X.509 certificate material is represented by parsed subject, issuer and SHA-256 summaries. Raw DER/base64 certificate values are not reproduced in Markdown or PDF.",
    ],
    fileStem: fileStemFor(scope.kind, role, scope.kind === "full" ? undefined : selected[0]?.result, scopeIdentity, assessmentTime),
  };
}

function buildArtifact(
  result: TrustedListAuditResult,
  role: ExportArtifactRole,
  index: number,
  artifactIdentity: ExportIdentity,
  evidenceAppendix: ExportEvidenceEntry[],
  standards: AppliedStandardProvenance[],
): ExportArtifact {
  const artifactHash = createHash("sha256").update(result.id).digest("hex").slice(0, 8);
  const checks = buildChecks(result, artifactHash, evidenceAppendix, result.id, index);
  const axisBlocks: ExportAxisBlock[] = createResultAxisBlocks()(result as unknown as Record<string, unknown>).map((block) => {
    const axisChecks = buildChecksFrom(block.checks as CheckResult[], artifactHash, evidenceAppendix, "axis", result.id, index);
    return {
      axis: block.axis,
      label: block.label,
      title: block.title,
      statement: block.statement,
      status: block.status,
      details: block.details,
      limitations: block.limitations,
      counts: countFindings(block.checks),
      checks: axisChecks,
    };
  });
  const certificates = [...(result.extracted?.certificates ?? []), ...(result.aptitudeProfile?.certificates ?? [])];
  certificates.forEach((certificate, certificateIndex) => {
    const text = JSON.stringify(certificate);
    evidenceAppendix.push({
      id: `CERT-${artifactHash}-${certificateIndex + 1}`,
      artifactId: result.id,
      artifactIndex: index,
      checkId: "certificate_summary",
      sha256: certificate.fingerprintSha256 ?? createHash("sha256").update(text).digest("hex"),
      bytes: Buffer.byteLength(text),
      rendering: "certificate_summary",
      note: "Parsed certificate summary is rendered; raw DER/base64 material is not reproduced here.",
    });
  });

  return {
    id: result.id,
    index: result.index,
    role,
    identity: artifactIdentity,
    source: result.source,
    location: result.location,
    declared: result.declared,
    detected: result.detected,
    fetch: result.fetch,
    inputSha256: result.fetch.sha256,
    applicability: result.standardApplicability,
    appliedStandards: appliedStandardsFor(result.standardApplicability, standards),
    classification: result.ts119602Classification,
    verdicts: verdictsFor(result),
    counts: countFindings(checks.map((entry) => entry.check)),
    checks,
    axisBlocks,
    certificates,
    coverage: {
      ts119612: result.ts119612Coverage
        ? { ledger: result.ts119612Coverage.ledger, completeVerdictEligible: result.ts119612Coverage.completeVerdictEligible }
        : undefined,
      ts119602: result.ts119602Coverage
        ? { ledger: result.ts119602Coverage.ledger, completeVerdictEligible: result.ts119602Coverage.completeVerdictEligible }
        : undefined,
    },
    limitations: artifactLimitations(result),
  };
}

function buildChecks(
  result: TrustedListAuditResult,
  artifactHash: string,
  evidenceAppendix: ExportEvidenceEntry[],
  artifactId: string,
  artifactIndex: number,
): ExportCheck[] {
  const checks: CheckResult[] = [
    fetchCheck(result),
    ...result.ts119612.checks,
    ...result.ts119602.checks,
    ...result.referenceProfiles.eudiRiTs119612.checks,
    ...result.referenceProfiles.weBuildTs119612.checks,
  ];
  return buildChecksFrom(checks, artifactHash, evidenceAppendix, "strict", artifactId, artifactIndex);
}

function buildChecksFrom(
  checks: CheckResult[],
  artifactHash: string,
  evidenceAppendix: ExportEvidenceEntry[],
  prefix: "strict" | "axis" | "fixture",
  artifactId: string,
  artifactIndex: number,
): ExportCheck[] {
  return checks.map((check, index) => {
    const explanation = findingPresentation.explain(check);
    let evidenceRef: string | undefined;
    if (check.evidence !== undefined) {
      const text = evidenceText(check.evidence);
      if (isBulkyEvidence(text)) {
        evidenceRef = `EV-${artifactHash}-${prefix.charAt(0)}-${index + 1}`;
        evidenceAppendix.push({
          id: evidenceRef,
          artifactId,
          artifactIndex,
          checkId: check.id,
          sha256: createHash("sha256").update(text).digest("hex"),
          bytes: Buffer.byteLength(text),
          rendering: "json_only",
          note: "Complete value is in the JSON export; it is not reproduced in Markdown or PDF.",
        });
      }
    }
    return { check, explanation, explained: findingPresentation.explains(check), ...(evidenceRef ? { evidenceRef } : {}) };
  });
}

function fetchCheck(result: TrustedListAuditResult): CheckResult {
  const url = result.fetch.finalUrl ?? result.source ?? result.location;
  if (!result.fetch.attempted) {
    return {
      id: "fetch.not_attempted",
      category: "fetch",
      status: "not_checked",
      severity: "info",
      message: "This TrustedList was not fetched.",
      evidence: url,
    };
  }
  return {
    id: "fetch.url",
    category: "fetch",
    status: result.fetch.ok ? "pass" : "fail",
    severity: result.fetch.ok ? "info" : "error",
    message: result.fetch.ok
      ? `Fetched from ${url}.`
      : `Fetch failed for ${url}${result.fetch.error ? `: ${result.fetch.error}` : "."}`,
    evidence: url,
  };
}

function verdictsFor(result: TrustedListAuditResult): ExportVerdicts {
  return {
    ts119612: {
      applicable: result.ts119612.applicable,
      conformanceLevel: result.ts119612.conformanceLevel,
      score: result.ts119612.score,
    },
    ts119602: {
      applicable: result.ts119602.applicable,
      conformanceLevel: result.ts119602.conformanceLevel,
      score: result.ts119602.score,
    },
    referenceProfiles: [
      result.referenceProfiles.eudiRiTs119612,
      result.referenceProfiles.weBuildTs119612,
    ].map((profile, index) => ({
      id: index === 0 ? ("eudiRiTs119612" as const) : ("weBuildTs119612" as const),
      label: index === 0 ? "EUDI RI TS 119 612" : "WE BUILD TS 119 612",
      applicability: profile.applicability,
      recognized: profile.recognized,
    })),
    ...(result.aptitudeProfile
      ? {
          aptitudeProfile: {
            profileId: result.aptitudeProfile.profileId,
            profileRevision: result.aptitudeProfile.profileRevision.headSha,
            status: result.aptitudeProfile.status,
            subStatus: result.aptitudeProfile.subStatus,
          },
        }
      : {}),
  };
}

function artifactLimitations(result: TrustedListAuditResult): string[] {
  const limitations: string[] = [];
  if (result.fetch.attempted && !result.fetch.ok) {
    limitations.push("The source could not be fetched; content-dependent checks report the fetch failure instead of a verdict.");
  }
  if (result.ts119602Classification.binding === "ts119612_alternative_xml") {
    limitations.push("The TS 119 602 alternative XML binding assessment is retained in this scope.");
  }
  if (result.ts119602Classification.bindingStatus === "candidate") {
    limitations.push("The TS 119 602 binding was a candidate only, not a selected binding.");
  }
  if (result.aptitudeProfile) {
    limitations.push(
      ...result.aptitudeProfile.limitations.map((limitation) => `APTITUDE pilot profile: ${limitation}`),
    );
  }
  return unique(limitations);
}

function describeFetch(result: Pick<TrustedListAuditResult, "fetch">): string {
  if (!result.fetch.attempted) return "not attempted";
  if (!result.fetch.ok) return `failed (${result.fetch.error ?? "no detail"})`;
  return `ok (${result.fetch.status ?? "unknown status"})`;
}

const OBSERVED_LABELS: Record<ExportIdentityBasis, string> = {
  observed_scheme_name: "scheme name observed in the assessed list (not an authenticated identity)",
  observed_lotl_scheme_name: "scheme name observed in the assessed LoTL (not an authenticated identity)",
  observed_scheme_operator: "scheme operator observed in the assessed list, with its source (no usable scheme name was observed)",
  declared_scheme_operator: "scheme operator declared by the parent pointer, with the list source (the list's own name was not observed)",
  source: "source location (no usable scheme name or operator was recorded)",
};

function identity(name: string, basis: ExportIdentityBasis): ExportIdentity {
  return { name, basis, basisLabel: OBSERVED_LABELS[basis] };
}

function sourceIdentity(source: string): ExportIdentity {
  return identity(source, "source");
}

/**
 * A list's own display name. A child or standalone list is named by its own
 * observed scheme name, then by an operator together with its source, so two
 * lists of one operator (an EAA and a QEAA list) never share a name. A
 * territory alone, and the parent LoTL's name, never name a child list. Older
 * saved snapshots without extracted metadata fall back the same way.
 */
function identityOf(result: TrustedListAuditResult, role: ExportArtifactRole, report: AuditReport | undefined): ExportIdentity {
  const observedName = firstUsableName(result.extracted?.schemeName);
  if (observedName) return identity(observedName, "observed_scheme_name");
  if (role === "index") {
    const lotlName = firstUsableName([report?.lotl.schemeName]);
    if (lotlName) return identity(lotlName, "observed_lotl_scheme_name");
  }
  const observedOperator = firstUsableName(result.extracted?.schemeOperatorName);
  if (observedOperator) return identity(`${observedOperator} (${result.source})`, "observed_scheme_operator");
  const declaredOperator = firstUsableName([result.declared.schemeOperatorName]);
  if (declaredOperator) return identity(`${declaredOperator} (${result.source})`, "declared_scheme_operator");
  return sourceIdentity(result.source);
}

function reportIdentity(report: AuditReport): ExportIdentity {
  const observed = firstUsableName([report.lotl.schemeName, ...(report.lotlAssessment?.extracted?.schemeName ?? [])]);
  if (observed) return identity(observed, "observed_lotl_scheme_name");
  const operator = firstUsableName([report.lotl.schemeOperatorName]);
  if (operator) return identity(`${operator} (${report.input.source})`, "observed_scheme_operator");
  return sourceIdentity(report.input.source);
}

/** The first value that can name a list: not blank, and not a bare two-letter territory code. */
function firstUsableName(values: Array<string | undefined> | undefined): string | undefined {
  for (const value of values ?? []) {
    const text = String(value ?? "").replace(/\s+/g, " ").trim();
    if (text.length > 0 && !/^[A-Za-z]{2}$/.test(text)) return text;
  }
  return undefined;
}

function fileStemFor(
  kind: ExportScopeKind,
  role: ExportArtifactRole | undefined,
  result: TrustedListAuditResult | undefined,
  scopeIdentity: ExportIdentity,
  assessmentTime: string,
): string {
  const scopePart = kind === "full" ? "full-analysis" : kind === "artifact" ? "artifact" : `list-${role ?? "list"}`;
  let identitySlug = slug(scopeIdentity.name) || (result ? slug(result.id) : "") || "inspection";
  if (result && identitySlug === "inspection") identitySlug = slug(result.id) || "inspection";
  const resultPart = result ? `-${slug(result.id).slice(0, 24)}` : "";
  const timeSlug = assessmentTime === "not recorded" ? "time-not-recorded" : slug(assessmentTime.replace(/\.\d+Z$/, "Z")) || "time-not-recorded";
  const prefix = `we-build-tl-audit_${scopePart}_`;
  const suffix = `${resultPart}_${timeSlug}`;
  // Only the list identity is shortened, so scope, result and inspection time always survive the 110-character limit.
  const identityPart = identitySlug.slice(0, Math.max(1, 110 - prefix.length - suffix.length)).replace(/-+$/, "");
  return `${prefix}${identityPart}${suffix}`;
}

function slug(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[^\x00-\x7F]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function evidenceText(evidence: unknown): string {
  if (typeof evidence === "string") return evidence;
  try {
    return JSON.stringify(evidence) ?? String(evidence);
  } catch {
    return String(evidence);
  }
}

function isBulkyEvidence(text: string): boolean {
  return text.length > INLINE_EVIDENCE_LIMIT || /[A-Za-z0-9+/]{256,}={0,2}/.test(text);
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter((value) => value.trim().length > 0))];
}

export function exportFileName(model: ExportModel, format: ExportFormat): string {
  const extension = format === "markdown" ? "md" : format;
  return `${model.fileStem}.${extension}`;
}

export function exportContentType(format: ExportFormat): string {
  if (format === "json") return "application/json; charset=utf-8";
  if (format === "markdown") return "text/markdown; charset=utf-8";
  return "application/pdf";
}

export function toJsonExportDocument(model: ExportModel, snapshot: ExportSnapshot): unknown {
  const header = {
    exportVersion: model.exportVersion,
    scope: model.scope,
    assessmentTime: model.assessmentTime,
    tool: model.tool,
    standards: model.standards,
    applicationProfiles: model.applicationProfiles,
    input: model.input,
    counts: model.counts,
    axes: model.axes,
    evidenceAppendix: model.evidenceAppendix,
    limitations: model.limitations,
    nonRenderedRawMaterial: model.nonRenderedRawMaterial,
  };
  if (model.scope.kind === "full") {
    return { export: header, report: snapshot.report };
  }
  if (model.scope.kind === "list") {
    const result = [snapshot.report?.lotlAssessment, ...(snapshot.report?.results ?? [])].find(
      (item) => item?.id === model.scope.resultId,
    );
    return { export: header, result, parentContext: model.parentContext };
  }
  return { export: header, result: snapshot.result };
}

export function renderExportMarkdown(model: ExportModel): string {
  const lines: string[] = [];
  lines.push(`# WE BUILD Trusted List Audit — ${model.scope.title}`);
  lines.push("");
  lines.push(`_${model.scope.statement}_`);
  lines.push("");
  lines.push(`- Export scope: ${scopeLabel(model.scope.kind)}`);
  lines.push(`- ${model.scope.kind === "full" ? "Assessed LoTL" : "Assessed list"}: ${mdSafe(model.scope.identity.name)} (${model.scope.identity.basisLabel})`);
  lines.push(`- Result IDs in scope: ${model.scope.resultIds.join(", ") || "none"}`);
  lines.push(`- Assessment time: ${model.assessmentTime}`);
  lines.push(`- Tool: ${model.tool.name} ${model.tool.version}`);
  lines.push(`- Build revision: ${buildRevision(model.tool)}`);
  lines.push(`- ${model.scope.kind === "list" ? "Run input (parent LoTL)" : "Input"}: ${model.input.source}${model.input.kind ? ` (${model.input.kind})` : ""}`);
  lines.push(`- ${model.scope.kind === "list" ? "Run input SHA-256 (parent LoTL)" : "Input SHA-256"}: ${model.input.sha256 ?? "not recorded"}`);
  lines.push(`- Export model: v${model.exportVersion}`);
  lines.push("");
  lines.push("No source is fetched, re-audited or authenticated during this export. The export is built only from the saved inspection snapshot.");
  lines.push("");
  renderStandards(lines, model.standards, model.applicationProfiles);
  if (model.parentContext) renderParentContext(lines, model.parentContext);
  renderCounts(lines, "Status summary (all checks in scope; separate result axes excluded)", model.counts);
  lines.push("");
  lines.push("## Artifacts");
  lines.push("");
  if (model.artifacts.length === 0) lines.push("No artifacts were recorded in this scope.");
  for (const artifact of model.artifacts) renderArtifact(lines, artifact);
  if (model.fixtureGroups.length > 0) {
    lines.push("");
    lines.push("## Fixture readiness and test scenarios");
    lines.push("");
    lines.push("_Report-level groups that describe test inputs and scenarios. They are not production trust decisions._");
    for (const group of model.fixtureGroups) {
      lines.push("");
      lines.push(`### ${group.title}`);
      lines.push("");
      lines.push(`_${group.description}_`);
      renderCounts(lines, "Group status counts", group.counts);
      renderChecks(lines, group.checks);
    }
  }
  for (const axis of model.axes) {
    lines.push("");
    lines.push(`## Separate result axis: ${axis.title}`);
    lines.push("");
    lines.push(`_${axis.statement}_`);
    lines.push("");
    lines.push(`- Axis: ${axis.axis}`);
    lines.push(`- Artifacts: ${axis.artifactIds.join(", ")}`);
    renderCounts(lines, "Axis status counts", axis.counts);
  }
  renderEvidenceAppendix(lines, model.evidenceAppendix);
  lines.push("");
  lines.push("## Limitations");
  lines.push("");
  for (const limitation of model.limitations) lines.push(`- ${limitation}`);
  lines.push("");
  lines.push("## Non-rendered raw material");
  lines.push("");
  for (const item of model.nonRenderedRawMaterial) lines.push(`- ${item}`);
  lines.push("");
  return `${lines.join("\n")}\n`;
}

function renderArtifact(lines: string[], artifact: ExportArtifact): void {
  lines.push("");
  lines.push(`### ${artifact.index}. ${mdSafe(artifact.source)}`);
  lines.push("");
  lines.push(`- Artifact ID: ${artifact.id}`);
  lines.push(`- Name: ${mdSafe(artifact.identity.name)} (${artifact.identity.basisLabel})`);
  lines.push(`- Scope role: ${artifact.role}`);
  lines.push(`- Declared LoTE type: ${artifact.declared.loteType ?? "not available"}`);
  lines.push(`- Declared MIME type: ${artifact.declared.mimeType ?? "not available"}`);
  lines.push(`- Declared scheme operator: ${mdSafe(artifact.declared.schemeOperatorName ?? "not available")}`);
  lines.push(`- Declared scheme territory: ${mdSafe(artifact.declared.schemeTerritory ?? "not available")}`);
  lines.push(`- Fetch outcome: ${describeFetch(artifact)}`);
  lines.push(`- Fetched bytes: ${artifact.fetch.bytes ?? "not recorded"}`);
  lines.push(`- Input SHA-256: ${artifact.inputSha256 ?? "not recorded"}`);
  lines.push(`- Detected artifact: ${artifact.detected.artifactKind} (${artifact.detected.format})`);
  lines.push(`- TS 119 602 classification: ${artifact.classification.dataModel}; binding ${artifact.classification.binding} (${artifact.classification.bindingStatus}); profile ${artifact.classification.profile} (${artifact.classification.profileStatus})`);
  lines.push(`- Applicability: TS 119 612=${artifact.applicability.ts119612}; TS 119 602=${artifact.applicability.ts119602}; WE BUILD=${artifact.applicability.weBuildProfile}; EUDI trust role=${artifact.applicability.eudiTrustRole}`);
  lines.push(`- Verdicts: TS 119 612=${artifact.verdicts.ts119612.conformanceLevel}; TS 119 602=${artifact.verdicts.ts119602.conformanceLevel}`);
  for (const profile of artifact.verdicts.referenceProfiles) {
    lines.push(`- ${profile.label} reference profile: applicability=${profile.applicability}; recognized=${profile.recognized ? "yes" : "no"}`);
  }
  if (artifact.verdicts.aptitudeProfile) {
    lines.push(`- APTITUDE pilot profile ${artifact.verdicts.aptitudeProfile.profileId} at source revision ${artifact.verdicts.aptitudeProfile.profileRevision}: ${artifact.verdicts.aptitudeProfile.status}${artifact.verdicts.aptitudeProfile.subStatus ? ` (${artifact.verdicts.aptitudeProfile.subStatus})` : ""} — separate axis, not an official EU qualification`);
  }
  if (artifact.coverage.ts119612) {
    const ledger = artifact.coverage.ts119612.ledger;
    lines.push(`- TS 119 612 coverage: ${ledger.total} families; applicable ${ledger.applicable}; not applicable ${ledger.notApplicable}; implemented ${ledger.implemented}; partial ${ledger.partial}; not implemented ${ledger.notImplemented}; complete-verdict eligible ${artifact.coverage.ts119612.completeVerdictEligible ? "yes" : "no"}`);
  }
  if (artifact.coverage.ts119602) {
    const ledger = artifact.coverage.ts119602.ledger;
    lines.push(`- TS 119 602 coverage: ${ledger.total} families; applicable ${ledger.applicable}; not applicable ${ledger.notApplicable}; implemented ${ledger.implemented}; partial ${ledger.partial}; not implemented ${ledger.notImplemented}; complete-verdict eligible ${artifact.coverage.ts119602.completeVerdictEligible ? "yes" : "no"}`);
  }
  lines.push(`- Applied standards and schema identifiers: ${appliedStandardsLabel(artifact.appliedStandards)}`);
  lines.push(`- Applied application profile: ${artifact.verdicts.aptitudeProfile ? artifact.verdicts.aptitudeProfile.profileId : "none selected"}`);
  if (artifact.limitations.length > 0) lines.push(`- Artifact limitations: ${artifact.limitations.join("; ")}`);
  renderCounts(lines, "Status counts (strict findings, includes the synthetic fetch finding)", artifact.counts);
  lines.push("");
  lines.push("#### Strict ETSI and reference-profile check inventory");
  lines.push("");
  renderChecks(lines, artifact.checks);
  for (const axis of artifact.axisBlocks) {
    lines.push("");
    lines.push(`#### ${axis.title} — separate result axis`);
    lines.push("");
    lines.push(`_${axis.statement}_`);
    lines.push("");
    lines.push(`- Axis status: ${axis.status}`);
    lines.push(`- Axis: ${axis.axis}`);
    for (const detail of axis.details) lines.push(`- ${detail.label}: ${detail.value}`);
    renderCounts(lines, "Axis status counts", axis.counts);
    lines.push("");
    renderChecks(lines, axis.checks);
  }
}

function renderChecks(lines: string[], checks: ExportCheck[]): void {
  if (checks.length === 0) {
    lines.push("- No checks were recorded in this scope.");
    return;
  }
  for (const { check, explanation, explained, evidenceRef } of checks) {
    const severity = check.severity ? `; ${check.severity}` : "";
    lines.push(`- **${check.id}** (${check.status}${severity}): ${mdSafe(check.message)}`);
    if (explained) {
      lines.push(`  - Tests: ${mdSafe(explanation.whatItTests)}`);
      lines.push(`  - Why: ${mdSafe(explanation.why)}`);
      lines.push(`  - Action or evidence needed: ${mdSafe(explanation.action)}`);
      lines.push(`  - Source: ${mdSafe(explanation.source)}`);
      lines.push(`  - Implementation: ${implementationLabel(explanation)}`);
      if (explanation.implementationNote) lines.push(`  - Note: ${explanation.implementationNote}`);
    }
    for (const axis of explanation.axes) {
      lines.push(`  - Result axis ${axis.axis}: ${mdSafe(axis.label)}${axis.detail ? ` — ${mdSafe(axis.detail)}` : ""}`);
    }
    if (check.evidence !== undefined) {
      if (evidenceRef) {
        lines.push(`  - Evidence: ${evidenceRef}; complete value and SHA-256 are listed in the evidence appendix and preserved in the JSON export.`);
      } else {
        lines.push(`  - Evidence: \`${evidenceText(check.evidence).replaceAll("`", "\\`").replace(/\n/g, " ")}\``);
      }
    }
  }
}

function renderCounts(lines: string[], title: string, counts: ExportCounts): void {
  lines.push("");
  lines.push(`**${title}:** ${counts.total} check record(s).`);
  lines.push("");
  lines.push("| Status | Count | Unresolved | Definition scope |");
  lines.push("|---|---:|---|---|");
  for (const status of counts.statuses) {
    lines.push(`| ${status.label} | ${status.count} | ${status.unresolved ? "yes" : "no"} | ${status.known ? "known machine status" : "unrecognised status kept visible"} |`);
  }
  lines.push(`| Unresolved aggregate | ${counts.unresolved} | — | ${counts.unresolvedDefinition} |`);
  lines.push(`| Not applicable (separate completed decision) | ${counts.notApplicable} | no | Excluded from Unresolved. |`);
  lines.push("");
}

function renderStandards(
  lines: string[],
  standards: AppliedStandardProvenance[],
  applicationProfiles: ApplicationProfileProvenance[],
): void {
  lines.push("## Standard bundles and application profiles available in this build");
  lines.push("");
  lines.push("Availability is not application: each artifact below lists the standards and profile actually applied to it.");
  lines.push("");
  if (standards.length === 0) {
    lines.push("- Standard provenance was not recorded in this saved snapshot.");
  }
  for (const standard of standards) {
    lines.push(`- ${standard.standard} ${standard.version}: profiles ${standard.profiles.join(", ") || "none"}`);
    for (const schema of standard.schemas) {
      lines.push(`  - ${schema.binding.toUpperCase()} schema ${schema.sourcePath}; SHA-256 ${schema.sha256}; source ${schema.sourceRepository ?? "not recorded"} ${schema.sourceTag ?? ""} ${schema.sourceCommit ?? ""}`.trimEnd());
    }
  }
  for (const profile of applicationProfiles) {
    lines.push(`- Opt-in application profile ${profile.id}: ${profile.label}; source ${profile.sourceUrl} at ${profile.sourceRevision} (${profile.sourceState.replace("_", " ")}, not a released standard); applied only when explicitly selected`);
    for (const reference of profile.standards) {
      lines.push(`  - ${reference.standard} ${reference.edition} (${reference.status})`);
    }
    lines.push(`  - Declared deviations: ${profile.declaredDeviations.length}; see the profile result for each artifact that selected it`);
  }
}

function renderParentContext(lines: string[], parent: ExportParentContext): void {
  lines.push("");
  lines.push("## Parent and declaration context (context only, not inherited trust)");
  lines.push("");
  lines.push(`- Parent input: ${parent.input.source} (${parent.input.kind})`);
  lines.push(`- Parent input SHA-256: ${parent.input.sha256 ?? "not recorded"}`);
  lines.push(`- Parent scheme operator: ${mdSafe(parent.lotl.schemeOperatorName ?? "not available")}`);
  lines.push(`- Parent scheme name: ${mdSafe(parent.lotl.schemeName ?? "not available")}`);
  lines.push(`- Parent LoTE type: ${mdSafe(parent.lotl.loteType ?? "not available")}`);
  lines.push(`- Parent sequence number: ${parent.lotl.sequenceNumber ?? "not available"}`);
  lines.push(`- Parent issue/next-update: ${parent.lotl.issueDateTime ?? "not available"} / ${parent.lotl.nextUpdate ?? "not available"}`);
  if (parent.index) {
    lines.push(`- Index assessment: ${parent.index.id}; ${parent.index.source}; fetch ${parent.index.fetchOutcome}; input SHA-256 ${parent.index.inputSha256 ?? "not recorded"}; TS 119 612 ${parent.index.verdicts.ts119612.conformanceLevel}; TS 119 602 ${parent.index.verdicts.ts119602.conformanceLevel}`);
  }
  lines.push(`- Pointer declaration: type ${parent.pointerDeclaration.loteType ?? "not available"}; MIME ${parent.pointerDeclaration.mimeType ?? "not available"}; operator ${parent.pointerDeclaration.schemeOperatorName ?? "not available"}; territory ${parent.pointerDeclaration.schemeTerritory ?? "not available"}`);
  lines.push(`- Trust scope: ${parent.trustScope}`);
}

function renderEvidenceAppendix(lines: string[], entries: ExportEvidenceEntry[]): void {
  lines.push("");
  lines.push("## Evidence appendix");
  lines.push("");
  if (entries.length === 0) {
    lines.push("- No bulky or certificate evidence required an appendix entry.");
    return;
  }
  lines.push("Bulky check evidence and certificate material are identified by stable ID and SHA-256. The complete raw values are preserved in the JSON export.");
  lines.push("");
  lines.push("| ID | Artifact | Check or source | SHA-256 | Bytes | Rendering |");
  lines.push("|---|---|---|---|---:|---|");
  for (const entry of entries) {
    lines.push(`| ${entry.id} | ${entry.artifactId} | ${entry.checkId} | ${entry.sha256} | ${entry.bytes} | ${entry.rendering === "json_only" ? "JSON only; not reproduced here" : "Parsed summary rendered"} |`);
  }
}

function mdSafe(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function implementationLabel(explanation: FindingExplanation): string {
  if (explanation.implementationStatus === "not_implemented") return "Rule not implemented by the Inspector";
  if (explanation.implementationStatus === "implemented") return "Rule implemented";
  return "Implementation status not asserted";
}

function buildRevision(tool: BuildInfo): string {
  if (!tool.revision) return `not available (${tool.revisionSource})`;
  return `${tool.revision} (${tool.revisionSource})`;
}

function scopeLabel(kind: ExportScopeKind): string {
  if (kind === "full") return "full analysis (index, all children and failed fetches)";
  if (kind === "list") return "per-list (this list and parent context only)";
  return "standalone artifact";
}

/** The standards and schema identities applied to one artifact, or an explicit statement that none applied. */
export function appliedStandardsLabel(applied: AppliedStandardProvenance[]): string {
  if (applied.length === 0) return "none (no available standard bundle applied to this artifact)";
  return applied
    .map((standard) => {
      const schemas = standard.schemas.map((schema) => `${schema.binding.toUpperCase()} ${schema.sourcePath} SHA-256 ${schema.sha256}`);
      return `${standard.standard} ${standard.version} (${schemas.length > 0 ? schemas.join("; ") : "pinned schema provenance not recorded"})`;
    })
    .join("; ");
}
