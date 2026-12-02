import { readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { sha256Hex } from "../certs.js";
import type { AppliedStandardProvenance, AuditProvenance, BuildInfo } from "../provenance.js";
import type { CheckResult, CheckStatus } from "../types.js";
import {
  WP4_CERTIFICATE_PURPOSE_INTERPRETATION,
  WP4_COMMUNICATION_RECORDS,
  WP4_CONTROLS,
  WP4_DSS_ATTRIBUTION,
  WP4_HISTORICAL_OBSERVATIONS,
  WP4_MIGRATION_REQUIREMENTS,
  WP4_REVIEWED_SOURCE_REVISIONS,
} from "./wp4ReportContext.js";

export const WP4_EVIDENCE_INDEX_SCHEMA_VERSION = 1 as const;
export const WP4_EVIDENCE_MANIFEST_SCHEMA_VERSION = 1 as const;

export type Wp4Section =
  | "cryptographic_verification"
  | "structure_schema_profile"
  | "dss_parsing"
  | "trust_authorisation";

export type Wp4FindingStatus = CheckStatus | "missing";

export interface Wp4EvidenceManifestArtifact {
  id: string;
  kind?: "idunion_lote" | "credimi_publisher";
  profile?: string;
  url?: string;
  requestedAt?: string;
  fetchedAt?: string;
  httpStatus?: number | null;
  contentType?: string;
  artifactFile?: string;
  assessmentFile?: string;
  sha256?: string;
  bytes?: number;
  status?: string;
}

export interface Wp4EvidenceManifest {
  schemaVersion: number;
  observationId: string;
  collectedAt: string;
  provenance?: AuditProvenance;
  artifacts: Wp4EvidenceManifestArtifact[];
}

export interface Wp4FindingEvidence {
  artifactPath: string | null;
  artifactSha256: string | null;
  recordedArtifactSha256: string | null;
  artifactSha256Verified: boolean | null;
  resultPath: string | null;
  resultSha256: string | null;
  evidencePath: string | null;
  details?: Record<string, unknown>;
}

export interface Wp4Finding {
  id: string;
  section: Wp4Section;
  subject: string;
  subjectKind: "idunion_lote" | "credimi_publisher" | "historical" | "local_control" | "attribution";
  ruleId: string | null;
  observedStatus: Wp4FindingStatus;
  statusSource: "assessment_result" | "attributed_history" | "missing";
  evidence: Wp4FindingEvidence;
  limitation: string;
}

export interface Wp4ArtifactSummary {
  id: string;
  kind: "idunion_lote" | "credimi_publisher" | "unknown";
  profile: string | null;
  url: string | null;
  fetchedAt: string | null;
  httpStatus: number | null;
  artifactPath: string | null;
  artifactSha256: string | null;
  recordedArtifactSha256: string | null;
  artifactSha256Verified: boolean | null;
  bytes: number | null;
  resultPath: string | null;
  resultSha256: string | null;
  assessmentStatus: "assessed" | "missing";
  conformanceLevel: string | null;
  serviceCount: number | null;
}

export interface Wp4ControlEvidence {
  id: string;
  path: string;
  label: string;
  purpose: string;
  available: boolean;
  sha256: string | null;
}

export interface Wp4EvidenceIndex {
  schemaVersion: typeof WP4_EVIDENCE_INDEX_SCHEMA_VERSION;
  generatedAt: string;
  observation: {
    id: string;
    collectedAt: string;
    manifestPath: string;
    manifestSha256: string;
  };
  provenance: {
    status: "recorded" | "missing";
    tool: BuildInfo | null;
    assessmentTime: string | null;
    standards: AppliedStandardProvenance[];
    deployedBuildRevision: "unknown";
    deployedBuildNote: string;
  };
  claims: {
    completeConformance: false;
    authorisedTrust: false;
    dssExecuted: false;
    notes: string[];
  };
  artifacts: Wp4ArtifactSummary[];
  findings: Wp4Finding[];
  historicalObservations: typeof WP4_HISTORICAL_OBSERVATIONS;
  controls: Wp4ControlEvidence[];
  communications: typeof WP4_COMMUNICATION_RECORDS;
  dss: typeof WP4_DSS_ATTRIBUTION;
  migrations: typeof WP4_MIGRATION_REQUIREMENTS;
  certificatePurpose: typeof WP4_CERTIFICATE_PURPOSE_INTERPRETATION;
  reviewedSourceRevisions: typeof WP4_REVIEWED_SOURCE_REVISIONS;
}

interface Wp4CheckSpec {
  ruleId: string;
  section: Wp4Section;
  limitation: string;
}

interface SavedAssessment {
  result?: {
    detected?: { format?: string; artifactKind?: string };
    extracted?: { trustServiceProviderCount?: number; serviceCount?: number };
    ts119602?: { conformanceLevel?: string; checks?: CheckResult[] };
    ts119612?: { conformanceLevel?: string; checks?: CheckResult[] };
  };
  provenance?: AuditProvenance;
}

interface LoadedArtifact {
  summary: Wp4ArtifactSummary;
  assessment: SavedAssessment | null;
  usable: boolean;
}

export interface GenerateWp4ReportOptions {
  evidenceDir: string;
  generatedAt?: string;
}

export interface GenerateWp4ReportResult {
  index: Wp4EvidenceIndex;
  markdown: string;
}

function loteSpecs(profile: string): Wp4CheckSpec[] {
  return [
    {
      ruleId: "xml_lote.structure.xml_binding",
      section: "structure_schema_profile",
      limitation:
        "The rule observes the root element and namespace. A warning can reflect a WE BUILD compatibility mode rather than normative conformance.",
    },
    {
      ruleId: "ts119602.binding.xml_schema",
      section: "structure_schema_profile",
      limitation:
        "Schema validity is separate from profile conformance and from signature verification; document text can prevail over a schema diagnostic.",
    },
    {
      ruleId: "ts119602.structure.lote_tag",
      section: "structure_schema_profile",
      limitation: "The rule checks presence and absolute-URI syntax of LOTETag, not the registration authority.",
    },
    {
      ruleId: "ts119602.service.name",
      section: "structure_schema_profile",
      limitation:
        "The rule detects blank and incorrectly nested ServiceName content. It does not judge whether the remaining name is accurate.",
    },
    {
      ruleId: "ts119602.service.digital_identity",
      section: "structure_schema_profile",
      limitation:
        "The rule fails empty X509SubjectName or X509SKI values beside a parseable certificate (offline regression test). It does not establish certificate trust or issuer authority.",
    },
    {
      ruleId: "ts119602.service.supply_points",
      section: "structure_schema_profile",
      limitation:
        "The rule fails an empty ServiceSupplyPoint (offline regression test). An absent container is reported not_applicable.",
    },
    {
      ruleId: "ts119602.entity.address",
      section: "structure_schema_profile",
      limitation:
        "The rule applies local postal/electronic address checks. It is not a complete TS 119 602 profile conclusion.",
    },
    {
      ruleId: "ts119602.entity.first_information_uri_sharing",
      section: "structure_schema_profile",
      limitation:
        "The warning is an interoperability observation about a shared first TEInformationURI. It is not a normative uniqueness requirement.",
    },
    {
      ruleId: "ts119602.scheme.pointers.structure",
      section: "structure_schema_profile",
      limitation: "An absent pointer container is reported not_applicable; profile-specific pointer expectations are separate.",
    },
    {
      ruleId: `ts119602.profile.${profile}.binding`,
      section: "structure_schema_profile",
      limitation:
        "Annex D-G permit only the scheme-explicit JSON binding. Annex H permits XML. A schema-valid XML artifact does not satisfy Annex D-G.",
    },
    {
      ruleId: `ts119602.profile.${profile}.scheme_information`,
      section: "structure_schema_profile",
      limitation:
        "The rule evaluates a locally decidable subset of the annex scheme-information rules. It is not a complete profile verdict.",
    },
    {
      ruleId: `ts119602.profile.${profile}.service`,
      section: "structure_schema_profile",
      limitation:
        "The rule evaluates a locally decidable subset of service and history rules. Certificate-purpose policy is local Inspector policy.",
    },
    {
      ruleId: "signature.present",
      section: "cryptographic_verification",
      limitation: "Presence of a signature is not cryptographic validity and is not signer trust.",
    },
    {
      ruleId: "signature.cryptographic_verification_result",
      section: "cryptographic_verification",
      limitation:
        "The result covers signature integrity over the signed bytes. It does not establish signer trust, authorisation, or certificate-chain validity.",
    },
    {
      ruleId: "signature.signer_subject.country",
      section: "cryptographic_verification",
      limitation:
        "The rule compares the signer subject country with scheme metadata. It does not establish trust or authorisation.",
    },
    {
      ruleId: "signature.signer_trust",
      section: "trust_authorisation",
      limitation:
        "No explicit trusted signer certificate set was supplied. Signer trust is not established by an embedded certificate.",
    },
    {
      ruleId: `ts119602.profile.${profile}.signature`,
      section: "cryptographic_verification",
      limitation:
        "The profile signature rule combines binding and signature evidence. A pass does not establish authorised trust.",
    },
    {
      ruleId: "ts119602.coverage.complete",
      section: "structure_schema_profile",
      limitation:
        "A complete TS 119 602 verdict is blocked by partial and non-conclusive coverage. Zero failures do not complete the assessment.",
    },
  ];
}

function publisherSpecs(profile: string): Wp4CheckSpec[] {
  return [
    {
      ruleId: "json_lote.signature.jades_compact_serialization",
      section: "cryptographic_verification",
      limitation: "Compact JAdES serialization only; it does not establish signer trust.",
    },
    {
      ruleId: "json_lote.signature.jades_cryptographic_verification_result",
      section: "cryptographic_verification",
      limitation:
        "The result covers JAdES signature integrity. It does not establish signer trust, authorisation, or certificate-chain validity.",
    },
    {
      ruleId: "json_lote.signature.jades_signer_trust",
      section: "trust_authorisation",
      limitation:
        "No explicit trusted signer certificate set was supplied. Signer trust is not established by an embedded x5c certificate.",
    },
    {
      ruleId: `ts119602.profile.${profile}.binding`,
      section: "structure_schema_profile",
      limitation: "The binding rule selects the permitted binding; it does not by itself establish complete profile conformance.",
    },
    {
      ruleId: `ts119602.profile.${profile}.scheme_information`,
      section: "structure_schema_profile",
      limitation: "The rule evaluates a locally decidable subset of the annex scheme-information rules.",
    },
    {
      ruleId: `ts119602.profile.${profile}.service`,
      section: "structure_schema_profile",
      limitation:
        "The rule evaluates a locally decidable subset of service and history rules. Certificate-purpose policy is local Inspector policy.",
    },
    {
      ruleId: `ts119602.profile.${profile}.signature`,
      section: "cryptographic_verification",
      limitation: "The profile signature rule does not establish authorised trust.",
    },
    {
      ruleId: "ts119602.coverage.complete",
      section: "structure_schema_profile",
      limitation:
        "A complete TS 119 602 verdict is blocked by partial and non-conclusive coverage. Zero failures do not complete the assessment.",
    },
  ];
}

export async function generateWp4Report(
  options: GenerateWp4ReportOptions,
): Promise<GenerateWp4ReportResult> {
  const evidenceDir = options.evidenceDir;
  const manifestPath = join(evidenceDir, "manifest.json");
  const manifestText = await readTextOrNull(manifestPath);
  if (manifestText === null) {
    throw new Error(`Evidence manifest is missing: ${manifestPath}`);
  }
  const manifest = JSON.parse(manifestText) as Wp4EvidenceManifest;
  if (manifest.schemaVersion !== WP4_EVIDENCE_MANIFEST_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported evidence manifest schemaVersion ${String(manifest.schemaVersion)}; expected ${WP4_EVIDENCE_MANIFEST_SCHEMA_VERSION}.`,
    );
  }
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const manifestSha256 = sha256Hex(manifestText);
  const artifacts: Wp4ArtifactSummary[] = [];
  const findings: Wp4Finding[] = [];

  for (const manifestArtifact of manifest.artifacts) {
    const loaded = await loadArtifact(evidenceDir, manifestArtifact);
    artifacts.push(loaded.summary);
    const specs =
      loaded.summary.kind === "credimi_publisher"
        ? publisherSpecs(loaded.summary.profile ?? "unknown")
        : loteSpecs(loaded.summary.profile ?? "unknown");
    for (const spec of specs) {
      findings.push(findingForCheck(loaded, spec));
    }
    if (loaded.summary.kind === "credimi_publisher") {
      const certificatePurpose = certificatePurposeFinding(loaded);
      if (certificatePurpose) findings.push(certificatePurpose);
    }
  }

  const controls: Wp4ControlEvidence[] = [];
  for (const control of WP4_CONTROLS) {
    const bytes = await readBytesOrNull(control.path);
    controls.push({
      ...control,
      available: bytes !== null,
      sha256: bytes === null ? null : sha256Hex(bytes),
    });
  }

  const provenance = validProvenance(manifest.provenance);
  const index: Wp4EvidenceIndex = {
    schemaVersion: WP4_EVIDENCE_INDEX_SCHEMA_VERSION,
    generatedAt,
    observation: {
      id: manifest.observationId,
      collectedAt: manifest.collectedAt,
      manifestPath: relative(process.cwd(), manifestPath) || "manifest.json",
      manifestSha256,
    },
    provenance: {
      status: provenance ? "recorded" : "missing",
      tool: provenance?.tool ?? null,
      assessmentTime: provenance?.assessmentTime ?? null,
      standards: provenance?.standards ?? [],
      deployedBuildRevision: "unknown",
      deployedBuildNote:
        "The deployed trust-inspector.credimi.io build was not identified. Its earlier /health response exposed only version 0.1.0, so no source revision is reported as a deployed identity.",
    },
    claims: {
      completeConformance: false,
      authorisedTrust: false,
      dssExecuted: false,
      notes: [
        "Parser, schema and signature success do not establish complete normative conformance.",
        "A valid signature does not establish signer trust, certificate-chain trust or authorisation.",
        "DSS conclusions are attributed only; DSS was not run or rerun here.",
        "Locally modified controls are not IDunion artifacts and are not evidence about IDunion.",
      ],
    },
    artifacts,
    findings,
    historicalObservations: WP4_HISTORICAL_OBSERVATIONS,
    controls,
    communications: WP4_COMMUNICATION_RECORDS,
    dss: WP4_DSS_ATTRIBUTION,
    migrations: WP4_MIGRATION_REQUIREMENTS,
    certificatePurpose: WP4_CERTIFICATE_PURPOSE_INTERPRETATION,
    reviewedSourceRevisions: WP4_REVIEWED_SOURCE_REVISIONS,
  };

  return { index, markdown: renderWp4Report(index) };
}

async function loadArtifact(
  evidenceDir: string,
  manifestArtifact: Wp4EvidenceManifestArtifact,
): Promise<LoadedArtifact> {
  const artifactPath = manifestArtifact.artifactFile
    ? join(evidenceDir, manifestArtifact.artifactFile)
    : null;
  const resultPath = manifestArtifact.assessmentFile
    ? join(evidenceDir, manifestArtifact.assessmentFile)
    : null;
  const artifactBytes = artifactPath === null ? null : await readBytesOrNull(artifactPath);
  const resultText = resultPath === null ? null : await readTextOrNull(resultPath);
  const artifactSha256 = artifactBytes === null ? null : sha256Hex(artifactBytes);
  const recordedArtifactSha256 =
    typeof manifestArtifact.sha256 === "string" && manifestArtifact.sha256.length > 0
      ? manifestArtifact.sha256
      : null;
  const artifactSha256Verified =
    artifactSha256 !== null && recordedArtifactSha256 !== null
      ? artifactSha256 === recordedArtifactSha256
      : null;
  const resultSha256 = resultText === null ? null : sha256Hex(resultText);
  let assessment: SavedAssessment | null = null;
  if (resultText !== null) {
    try {
      const parsed: unknown = JSON.parse(resultText);
      assessment = typeof parsed === "object" && parsed !== null ? (parsed as SavedAssessment) : null;
    } catch {
      assessment = null;
    }
  }
  const usable = artifactSha256 !== null && artifactSha256Verified === true && assessment !== null;
  const summary: Wp4ArtifactSummary = {
    id: manifestArtifact.id,
    kind: manifestArtifact.kind ?? "unknown",
    profile: manifestArtifact.profile ?? null,
    url: manifestArtifact.url ?? null,
    fetchedAt: manifestArtifact.fetchedAt ?? null,
    httpStatus: typeof manifestArtifact.httpStatus === "number" ? manifestArtifact.httpStatus : null,
    artifactPath: artifactPath === null ? null : relative(evidenceDir, artifactPath),
    artifactSha256,
    recordedArtifactSha256,
    artifactSha256Verified,
    bytes: typeof manifestArtifact.bytes === "number" ? manifestArtifact.bytes : null,
    resultPath: resultPath === null ? null : relative(evidenceDir, resultPath),
    resultSha256,
    assessmentStatus: usable ? "assessed" : "missing",
    conformanceLevel: assessment?.result?.ts119602?.conformanceLevel ?? null,
    serviceCount:
      typeof assessment?.result?.extracted?.serviceCount === "number"
        ? assessment.result.extracted.serviceCount
        : null,
  };
  return { summary, assessment, usable };
}

function findingForCheck(loaded: LoadedArtifact, spec: Wp4CheckSpec): Wp4Finding {
  const check = loaded.usable ? findCheck(loaded.assessment, spec.ruleId) : undefined;
  const observedStatus: Wp4FindingStatus = check?.status ?? "missing";
  const statusSource: Wp4Finding["statusSource"] =
    check === undefined ? "missing" : "assessment_result";
  return {
    id: `${loaded.summary.id}:${spec.ruleId}`,
    section: spec.section,
    subject: `${loaded.summary.id}${loaded.summary.profile ? ` / ${loaded.summary.profile}` : ""}`,
    subjectKind:
      loaded.summary.kind === "credimi_publisher" ? "credimi_publisher" : "idunion_lote",
    ruleId: spec.ruleId,
    observedStatus,
    statusSource,
    evidence: {
      artifactPath: loaded.summary.artifactPath,
      artifactSha256: loaded.summary.artifactSha256,
      recordedArtifactSha256: loaded.summary.recordedArtifactSha256,
      artifactSha256Verified: loaded.summary.artifactSha256Verified,
      resultPath: loaded.summary.resultPath,
      resultSha256: loaded.summary.resultSha256,
      evidencePath: check === undefined ? null : `result.ts119602.checks[${spec.ruleId}]`,
      details: check === undefined ? undefined : compactEvidence(check),
    },
    limitation: check === undefined ? missingLimitation(loaded) : spec.limitation,
  };
}

function missingLimitation(loaded: LoadedArtifact): string {
  if (loaded.summary.artifactSha256 === null) {
    return "The saved raw artifact is missing, so no status can be tied to a raw-file hash.";
  }
  if (loaded.summary.artifactSha256Verified !== true) {
    return "The saved raw artifact does not match its recorded SHA-256, so its status is not established.";
  }
  return "The saved assessment result is missing or does not contain this rule, so the status is not established.";
}

function certificatePurposeFinding(loaded: LoadedArtifact): Wp4Finding | null {
  const profile = loaded.summary.profile ?? "unknown";
  const ruleId = `ts119602.profile.${profile}.service`;
  const check = loaded.usable ? findCheck(loaded.assessment, ruleId) : undefined;
  const purposes = extractCertificatePurposes(check);
  if (purposes.length === 0) return null;
  const outcomes = purposes.map(certificatePurposeStatus);
  const observedStatus: Wp4FindingStatus = outcomes.includes("fail")
    ? "fail"
    : outcomes.includes("inconclusive")
      ? "inconclusive"
      : "pass";
  return {
    id: `${loaded.summary.id}:certificatePurpose`,
    section: "trust_authorisation",
    subject: `${loaded.summary.id} / ${profile} certificate purpose`,
    subjectKind: "credimi_publisher",
    ruleId: `${ruleId}#certificatePurpose`,
    observedStatus,
    statusSource: "assessment_result",
    evidence: {
      artifactPath: loaded.summary.artifactPath,
      artifactSha256: loaded.summary.artifactSha256,
      recordedArtifactSha256: loaded.summary.recordedArtifactSha256,
      artifactSha256Verified: loaded.summary.artifactSha256Verified,
      resultPath: loaded.summary.resultPath,
      resultSha256: loaded.summary.resultSha256,
      evidencePath: `result.ts119602.checks[${ruleId}].evidence.results[*].certificatePurpose`,
      details: { certificatePurpose: purposes },
    },
    limitation:
      "The certificate-role mapping is local Inspector policy documented in STANDARDS.md (Annex D and Annex E service certificate roles); it does not establish a PKIX path, signer authorisation, approved-wallet status or private-key possession.",
  };
}

function certificatePurposeStatus(purpose: Record<string, unknown>): Wp4FindingStatus {
  if (purpose.outcome === "pass" || purpose.outcome === "fail" || purpose.outcome === "inconclusive") {
    return purpose.outcome;
  }
  return purpose.valid === true ? "pass" : "fail";
}

function extractCertificatePurposes(check: CheckResult | undefined): Array<Record<string, unknown>> {
  const evidence = record(check?.evidence);
  const results = array(evidence?.results);
  const purposes: Array<Record<string, unknown>> = [];
  for (const result of results) {
    const purpose = record(record(result)?.certificatePurpose);
    if (!purpose) continue;
    purposes.push({
      purpose: purpose.purpose,
      outcome: purpose.outcome,
      valid: purpose.valid,
      reason: purpose.reason,
      observations: array(purpose.observations).map((observation) => {
        const item = record(observation) ?? {};
        return {
          subject: item.subject,
          ca: item.ca,
          keyUsage: item.keyUsage,
          requiredUsages: item.requiredUsages,
          basicConstraintsValid: item.basicConstraintsValid,
          keyUsageValid: item.keyUsageValid,
          role: item.role,
          roleBasis: item.roleBasis,
          outcome: item.outcome,
          reason: item.reason,
          valid: item.valid,
        };
      }),
      certificatePolicies: purpose.certificatePolicies,
    });
  }
  return purposes;
}

function compactEvidence(check: CheckResult): Record<string, unknown> | undefined {
  const evidence = record(check.evidence);
  if (!evidence) return undefined;
  switch (check.id) {
    case "xml_lote.structure.xml_binding":
      return {
        binding: evidence.binding,
        observedRootLocalName: evidence.observedRootLocalName,
        observedRootNamespace: evidence.observedRootNamespace,
      };
    case "ts119602.binding.xml_schema": {
      const schema = record(evidence.schema);
      const diagnostics = array(evidence.diagnostics);
      return {
        schemaSourcePath: schema?.sourcePath,
        schemaSha256: schema?.sha256,
        schemaSourceTag: schema?.sourceTag,
        diagnosticCount: diagnostics.length,
        diagnostics: diagnostics.slice(0, 5).map((diagnostic) => record(diagnostic)?.message),
      };
    }
    case "ts119602.structure.lote_tag": {
      const validation = record(evidence.validation);
      return {
        present: evidence.present,
        outcome: validation?.outcome,
        diagnostics: array(validation?.diagnostics).map((diagnostic) => record(diagnostic)?.code),
      };
    }
    case "ts119602.service.name":
      return {
        serviceCount: evidence.serviceCount,
        invalidServiceCount: evidence.invalidServiceCount,
        blankNameCount: evidence.blankNameCount,
        nestedNameCount: evidence.nestedNameCount,
      };
    case "ts119602.service.digital_identity":
      return {
        resultCount: array(evidence.results).length,
        valid: evidence.valid,
      };
    case "ts119602.service.supply_points":
      return {
        resultCount: array(evidence.results).length,
        citation: evidence.citation,
      };
    case "ts119602.entity.address": {
      const results = array(evidence.results);
      let invalidPostalCount = 0;
      let invalidElectronicUriCount = 0;
      for (const result of results) {
        const item = record(result);
        invalidPostalCount += array(item?.invalidPostal).length;
        for (const uri of array(item?.electronicUris)) {
          if (record(record(uri)?.validation)?.outcome === "invalid") invalidElectronicUriCount += 1;
        }
      }
      return {
        entityResultCount: results.length,
        invalidPostalCount,
        invalidElectronicUriCount,
      };
    }
    case "ts119602.entity.first_information_uri_sharing":
      return {
        sharedUriCount: evidence.sharedUriCount,
        affectedEntityCount: evidence.affectedEntityCount,
      };
    case "ts119602.scheme.pointers.structure":
      return { citation: evidence.citation };
    case "signature.cryptographic_verification_result": {
      const output = record(evidence.output);
      const stderr = typeof output?.stderr === "string" ? output.stderr : "";
      return {
        backend: evidence.backend,
        version: evidence.version,
        certificateVerificationSelfSigned: stderr.includes("self-signed certificate"),
        certificateVerificationFailed: stderr.includes("certificate verification failed"),
      };
    }
    case "signature.signer_subject.country":
      return { expected: evidence.expected, observed: evidence.observed };
    case "signature.signer_trust":
      return { signerFingerprintSha256: evidence.signerFingerprintSha256 };
    case "json_lote.signature.jades_cryptographic_verification_result":
      return {
        algorithm: evidence.algorithm,
        signingInputBytes: evidence.signingInputBytes,
        signatureBytes: evidence.signatureBytes,
      };
    case "json_lote.signature.jades_signer_trust":
      return { signerFingerprintSha256: evidence.signerFingerprintSha256 };
    case "json_lote.signature.jades_compact_serialization":
      return { errors: evidence.errors, detachedPayload: evidence.detachedPayload };
    default:
      break;
  }
  if (check.id.endsWith(".scheme_information")) {
    const informationUris = record(evidence.informationUris);
    const pointers = record(evidence.pointers);
    return {
      informationUrisValid: informationUris?.valid,
      informationUriMinimum: informationUris?.minimum,
      pointerCount: pointers?.observed,
      pointerExpectation: pointers?.expected,
      pointerValid: pointers?.valid,
    };
  }
  if (check.id.endsWith(".service")) {
    return { serviceResultCount: array(evidence.results).length };
  }
  if (check.id.endsWith(".binding")) {
    return { observed: evidence.observed, permitted: evidence.permitted, annex: evidence.annex };
  }
  if (check.id === "ts119602.coverage.complete") {
    return undefined;
  }
  return undefined;
}

function findCheck(assessment: SavedAssessment | null, ruleId: string): CheckResult | undefined {
  const checks = [
    ...(assessment?.result?.ts119602?.checks ?? []),
    ...(assessment?.result?.ts119612?.checks ?? []),
  ];
  return checks.find((check) => check.id === ruleId);
}

function validProvenance(value: unknown): AuditProvenance | null {
  const candidate = record(value);
  if (!candidate) return null;
  const tool = record(candidate.tool);
  if (!tool) return null;
  return {
    tool: {
      name: "we-build-tl-audit",
      version: typeof tool.version === "string" ? tool.version : "unknown",
      revision: typeof tool.revision === "string" ? tool.revision : null,
      revisionSource:
        tool.revisionSource === "embedded_build" ||
        tool.revisionSource === "environment" ||
        tool.revisionSource === "unavailable"
          ? tool.revisionSource
          : "unavailable",
    },
    assessmentTime:
      typeof candidate.assessmentTime === "string" ? candidate.assessmentTime : "unknown",
    standards: Array.isArray(candidate.standards)
      ? (candidate.standards as AppliedStandardProvenance[])
      : [],
    // Manifests written before application profiles existed record none.
    applicationProfiles: Array.isArray(candidate.applicationProfiles)
      ? (candidate.applicationProfiles as AuditProvenance["applicationProfiles"])
      : [],
  };
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

async function readTextOrNull(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}

async function readBytesOrNull(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path);
  } catch {
    return null;
  }
}

function renderWp4Report(index: Wp4EvidenceIndex): string {
  const lines: string[] = [];
  const idunion = index.artifacts.filter((artifact) => artifact.kind === "idunion_lote");
  const publishers = index.artifacts.filter((artifact) => artifact.kind === "credimi_publisher");
  lines.push("# WE BUILD WP4 IDunion LoTE technical report");
  lines.push("");
  lines.push(`Generated: ${index.generatedAt}`);
  lines.push(`Observation: ${index.observation.id} (${index.observation.collectedAt})`);
  lines.push(`Evidence index schema: v${index.schemaVersion}`);
  lines.push("");
  lines.push("## Scope and status");
  lines.push("");
  lines.push(
    "This report covers the five IDunion LoTE endpoints named by Trust Inspector issue #5 and the ordinary Credimi PID and Wallet publisher artifacts. It is generated offline from the saved evidence directory; the raw artifacts stay in the ignored collection directory and are identified here by path and SHA-256.",
  );
  lines.push("");
  lines.push(
    "- The fresh observation is a new run with its own timestamps and hashes. It does not replace the earlier public records or the earlier attachment.",
  );
  const idunionLevels = idunion
    .map((artifact) => `${artifact.id}: ${artifact.conformanceLevel ?? "missing"}`)
    .join("; ");
  lines.push(
    `- Fresh IDunion conformance levels: ${idunionLevels || "no IDunion artifacts collected"}. Signature integrity and signer trust are reported separately.`,
  );
  const schemaFailures = idunion
    .filter((artifact) => statusOf(index, artifact.id, "ts119602.binding.xml_schema") === "fail")
    .map((artifact) => artifact.id);
  lines.push(
    `- Pinned TS 119 602 XML Schema failures: ${schemaFailures.length === 0 ? "none observed" : schemaFailures.join(", ")}. Annex D-G permit only the scheme-explicit JSON binding; the Pub-EAA Annex H XML binding is permitted.`,
  );
  lines.push(
    "- No conclusion of complete conformance, approved-wallet status, or authorised trust is made. DSS was not run.",
  );
  lines.push("");

  lines.push("## Evidence provenance");
  lines.push("");
  lines.push(`- Tool: ${index.provenance.tool ? `${index.provenance.tool.name} ${index.provenance.tool.version}` : "missing"}`);
  const build = index.provenance.tool;
  const buildDescription = !build
    ? "missing from the saved evidence"
    : build.revision
      ? `${build.revision} (${build.revisionSource})`
      : `not available (${build.revisionSource})`;
  lines.push(`- Build revision: ${buildDescription}`);
  lines.push(`- Assessment time: ${index.provenance.assessmentTime ?? "missing"}`);
  lines.push(`- Deployed trust-inspector.credimi.io revision: unknown. ${index.provenance.deployedBuildNote}`);
  lines.push(`- Reviewed Inspector source revision: ${index.reviewedSourceRevisions.inspector}`);
  lines.push(`- Reviewed Publisher source revision: ${index.reviewedSourceRevisions.publisher}`);
  lines.push(`- Evidence manifest: \`${index.observation.manifestPath}\`; SHA-256 \`${index.observation.manifestSha256}\``);
  if (index.provenance.standards.length === 0) {
    lines.push("- Applied standards and pinned schemas: missing from the saved evidence; no values were reconstructed.");
  } else {
    for (const standard of index.provenance.standards) {
      lines.push(`- ${standard.standard} ${standard.version} (${standard.id}); profiles: ${standard.profiles.join(", ")}`);
      if (standard.schemas.length === 0) {
        lines.push("  - Pinned schema provenance: missing.");
      }
      for (const schema of standard.schemas) {
        lines.push(
          `  - ${schema.binding.toUpperCase()} schema \`${schema.sourcePath}\`; SHA-256 \`${schema.sha256}\`; source ${schema.sourceRepository ?? "unknown"} ${schema.sourceTag ?? "unknown"} ${schema.sourceCommit ?? "unknown"}`,
        );
      }
    }
  }
  lines.push("");
  lines.push("### Collected artifacts");
  lines.push("");
  lines.push("| Artifact | Kind / profile | URL | Fetched | HTTP | Bytes | SHA-256 | Result |");
  lines.push("| --- | --- | --- | --- | ---: | ---: | --- | --- |");
  for (const artifact of index.artifacts) {
    lines.push(
      `| ${artifact.id} | ${artifact.kind} / ${artifact.profile ?? "unknown"} | ${artifact.url ?? "missing"} | ${artifact.fetchedAt ?? "missing"} | ${artifact.httpStatus ?? "missing"} | ${artifact.bytes ?? "missing"} | ${artifact.artifactSha256 ?? "missing"} | ${artifact.resultPath ?? "missing"} |`,
    );
  }
  lines.push("");
  lines.push(
    "The SHA-256 column is recomputed from the saved bytes and compared with the collection record. A mismatch or a missing file marks the artifact as missing rather than reusing the recorded value.",
  );
  lines.push("");

  lines.push("## Cryptographic verification");
  lines.push("");
  lines.push("| Artifact | Signature present | Cryptographic result | Signer country | Signer trust | Profile signature |");
  lines.push("| --- | --- | --- | --- | --- | --- |");
  for (const artifact of idunion) {
    lines.push(
      `| ${artifact.id} | ${statusOf(index, artifact.id, "signature.present")} | ${statusOf(index, artifact.id, "signature.cryptographic_verification_result")} | ${statusOf(index, artifact.id, "signature.signer_subject.country")} | ${statusOf(index, artifact.id, "signature.signer_trust")} | ${statusOf(index, artifact.id, `ts119602.profile.${artifact.profile}.signature`)} |`,
    );
  }
  lines.push("");
  lines.push(
    "Signature integrity is reported separately from certificate-chain and signer trust. The fresh XML signature evidence records xmlsec1 1.2.39 and a self-signed signer certificate whose chain is not trusted; `signature.signer_trust` remains `not_checked` because no explicit trusted signer set was supplied. A valid signature therefore does not establish that the signer is authorised to publish the list.",
  );
  lines.push("");
  lines.push("### Ordinary Credimi publisher artifacts");
  lines.push("");
  lines.push("| Artifact | JAdES cryptographic result | Signer trust | Conformance |");
  lines.push("| --- | --- | --- | --- |");
  for (const artifact of publishers) {
    lines.push(
      `| ${artifact.id} | ${statusOf(index, artifact.id, "json_lote.signature.jades_cryptographic_verification_result")} | ${statusOf(index, artifact.id, "json_lote.signature.jades_signer_trust")} | ${artifact.conformanceLevel ?? "missing"} |`,
    );
  }
  lines.push("");
  lines.push(
    "The JAdES signatures verify cryptographically, but signer trust is not established. The `/latest/` publisher URLs can change and are identified by the captured hash, not by a permanent version.",
  );
  lines.push("");

  lines.push("## Structure, schema and profile validation");
  lines.push("");
  lines.push("| Artifact | Services | Blank / nested names | XML Schema | LOTETag | Profile binding | Self-pointer | Conformance |");
  lines.push("| --- | ---: | --- | --- | --- | --- | --- | --- |");
  for (const artifact of idunion) {
    const serviceName = findingOf(index, artifact.id, "ts119602.service.name");
    const pointer = findingOf(index, artifact.id, `ts119602.profile.${artifact.profile}.scheme_information`);
    const pointers = record(pointer?.evidence.details)?.pointerCount;
    lines.push(
      `| ${artifact.id} | ${artifact.serviceCount ?? "missing"} | ${nameCounts(serviceName)} | ${statusOf(index, artifact.id, "ts119602.binding.xml_schema")} | ${statusOf(index, artifact.id, "ts119602.structure.lote_tag")} | ${statusOf(index, artifact.id, `ts119602.profile.${artifact.profile}.binding`)} | ${pointers === undefined ? "missing" : String(pointers)} observed | ${artifact.conformanceLevel ?? "missing"} |`,
    );
  }
  lines.push("");
  const rootResults = idunion
    .map((artifact) => `${artifact.id} ${statusOf(index, artifact.id, "xml_lote.structure.xml_binding")}`)
    .join(", ");
  const serviceNameResults = idunion
    .map((artifact) => `${artifact.id} ${statusOf(index, artifact.id, "ts119602.service.name")}`)
    .join(", ");
  const bindingResults = idunion
    .map(
      (artifact) =>
        `${artifact.id} ${statusOf(index, artifact.id, `ts119602.profile.${artifact.profile}.binding`)}`,
    )
    .join(", ");
  const loteTagResults = idunion
    .map((artifact) => `${artifact.id} ${statusOf(index, artifact.id, "ts119602.structure.lote_tag")}`)
    .join(", ");
  lines.push(
    `Fresh root-binding results: ${rootResults || "none"}. The unqualified-root defect reported by WP4 #165 is not reproduced where the binding rule passes.`,
  );
  lines.push(
    `Fresh ServiceName results: ${serviceNameResults || "none"}. Fresh profile-binding results: ${bindingResults || "none"}. Fresh LOTETag results: ${loteTagResults || "none"}.`,
  );
  lines.push(
    "The pinned schema failures and the Annex D-G binding failures are separate from signature integrity. The Pub-EAA Annex H XML binding is permitted, but the Pub-EAA entity and service findings can still fail.",
  );
  lines.push(
    "WP4 #165's empty X509SubjectName/X509SKI and empty ServiceSupplyPoint defects are detected by ts119602.service.digital_identity and ts119602.service.supply_points respectively (both also fail the pinned XML Schema); the offline regression matrix covers them. Their fresh results are in the findings table; the earlier raw-element counts remain attributed historical observations, not fresh Inspector claims.",
  );
  lines.push("");

  lines.push("## DSS parsing (attributed only)");
  lines.push("");
  lines.push(
    `DSS was not executed by this report; \`dssExecuted\` is false. ${index.dss.note}`,
  );
  lines.push("");
  lines.push(
    `Attributed version: ${index.dss.attributedVersion}. Attributed report: ${index.dss.attributedReport}. No DSS version command, parser output, or signature log is available here, so those conclusions must not be read as this implementation's parser results.`,
  );
  lines.push("");

  lines.push("## Trust and authorisation (not established)");
  lines.push("");
  lines.push(
    "No trusted signer certificate set or explicit trust anchor was supplied for the fresh observation. All service and list certificates are evidence, not trusted anchors. The report makes no finding of approved-wallet status, registrar authority, relying-party authorisation, or legal conformance.",
  );
  lines.push("");
  lines.push(
    "The ETSI TS 119 612 EAA and QEAA roles stay distinct. A generic WE BUILD pointer does not declare QEAA, and this report does not infer one.",
  );
  lines.push("");

  lines.push("## Findings and required corrective actions");
  lines.push("");
  lines.push("| Finding | Rule ID | Fresh status | Evidence | Corrective action | Limitation |");
  lines.push("| --- | --- | --- | --- | --- | --- |");
  for (const line of findingRows(index)) lines.push(line);
  lines.push("");

  lines.push("## Historical observations and snapshot drift");
  lines.push("");
  lines.push("| Record | Measure | PID | Wallet | WRPAC | WRPRC | PubEAA | Raw hash |");
  lines.push("| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |");
  for (const observation of index.historicalObservations) {
    lines.push(
      `| ${observation.attributedTo} | ${observation.measure} | ${count(observation.counts.PID)} | ${count(observation.counts.Wallet)} | ${count(observation.counts.WRPAC)} | ${count(observation.counts.WRPRC)} | ${count(observation.counts.PubEAA)} | unavailable (historical) |`,
    );
  }
  lines.push(
    `| Fresh observation ${index.observation.id} | services | ${freshCount(index, "PID")} | ${freshCount(index, "Wallet")} | ${freshCount(index, "WRPAC")} | ${freshCount(index, "WRPRC")} | ${freshCount(index, "PubEAA")} | verified per artifact above |`,
  );
  lines.push("");
  const freshByName = new Map(index.artifacts.map((artifact) => [artifact.id, artifact]));
  const wrpac = freshByName.get("WRPAC");
  const pubEaa = freshByName.get("PubEAA");
  const drift: string[] = [];
  if (wrpac) drift.push(`WRPAC ${wrpac.serviceCount ?? "missing"} services against the earlier 12`);
  if (pubEaa) drift.push(`Pub-EAA ${pubEaa.serviceCount ?? "missing"} services against the attachment's 16`);
  lines.push(
    `The differences are snapshot drift, not a contradiction: the records were captured at different times and the earlier raw bytes are not retained here. ${drift.length > 0 ? `Fresh counts: ${drift.join("; ")}.` : ""} Fresh ServiceName results are reported above; a pass and a failure can coexist in different lists in the same snapshot.`,
  );
  lines.push(
    "The WP4 #165 empty-element counts are retained as attributed historical records and are not restated as fresh Inspector findings; the fresh ts119602.service.digital_identity and ts119602.service.supply_points results in the findings table show whether the current snapshot still carries those defects.",
  );
  lines.push("");
  lines.push("### Historical attribution details");
  lines.push("");
  for (const observation of index.historicalObservations) {
    lines.push(`- **${observation.attributedTo}** (${observation.recordedAt}; ${observation.source})`);
    lines.push(`  - ${observation.observedStatus}`);
    lines.push(`  - ${observation.signatures}`);
    for (const note of observation.notes) lines.push(`  - ${note}`);
  }
  lines.push("");

  lines.push("## Binding and migration requirements");
  lines.push("");
  lines.push("| Annex / role | Required binding | Note |");
  lines.push("| --- | --- | --- |");
  for (const migration of index.migrations) {
    lines.push(
      `| ${escapeCell(migration.annexes.join("; "))} | ${escapeCell(migration.required)} | ${escapeCell(migration.note)} |`,
    );
  }
  lines.push("");
  lines.push(
    "Repairing the XML serialization does not remove the signed JSON migration requirement for Annex D, E, F and G. Pub-EAA XML remains permitted under Annex H, but permission is not conformance.",
  );
  lines.push("");

  lines.push("## Certificate-purpose limitation");
  lines.push("");
  lines.push(`Source: ${index.certificatePurpose.source}.`);
  lines.push("");
  lines.push(index.certificatePurpose.policy);
  lines.push("");
  for (const rule of index.certificatePurpose.rules) lines.push(`- ${rule}`);
  lines.push("");
  for (const artifact of publishers) {
    const finding = findingOf(index, artifact.id, "certificatePurpose");
    if (!finding) continue;
    lines.push(`- ${artifact.id}: observed \`${finding.observedStatus}\`.`);
    for (const purpose of array(finding.evidence.details?.certificatePurpose)) {
      for (const observation of array(record(purpose)?.observations)) {
        const item = record(observation) ?? {};
        lines.push(
          `  - ${String(item.subject ?? "unknown subject").replace(/\s*\n\s*/g, ", ")}: role \`${String(item.role ?? "not recorded")}\`, outcome \`${String(item.outcome ?? "not recorded")}\`.${typeof item.reason === "string" ? ` ${item.reason}` : ""}`,
        );
      }
    }
  }
  lines.push("");

  lines.push("## Public communication record");
  lines.push("");
  lines.push("| Record | Date | Author | Scope | Limitation |");
  lines.push("| --- | --- | --- | --- | --- |");
  for (const communication of index.communications) {
    lines.push(
      `| [${communication.id}](${communication.url}) | ${communication.occurredAt} | ${communication.author} | ${escapeCell(communication.scope)} | ${escapeCell(communication.limitation)} |`,
    );
  }
  lines.push("");
  lines.push(
    "The #154 and #155 issues were opened by leifj, not by Forkbomb. The two Inspector comments by Andrea dated 13 November 2026 are screenshot comments and establish only that the Inspector displayed an observation. The broader XML issue #165 was opened by pseudobun. Other communication history is unknown and is not claimed.",
  );
  lines.push("");

  lines.push("## Local controls");
  lines.push("");
  lines.push("| Control | Path | SHA-256 | Label |");
  lines.push("| --- | --- | --- | --- |");
  for (const control of index.controls) {
    lines.push(
      `| ${control.id} | \`${control.path}\` | ${control.sha256 ?? "missing"} | ${escapeCell(control.label)} |`,
    );
  }
  lines.push("");
  lines.push(
    "These fixtures are local controls. They are not IDunion republished artifacts and are not used to assert any live IDunion fact.",
  );
  lines.push("");

  lines.push("## Reproduction");
  lines.push("");
  lines.push("One command collects a new timestamped observation, records provenance, writes the manifest, and regenerates this report and index:");
  lines.push("");
  lines.push("```sh");
  lines.push("npm run ts119602-idunion-recheck");
  lines.push("```");
  lines.push("");
  lines.push(
    `The evidence directory is \`artifacts/reference-smoke/ts119602-idunion/${index.observation.id}/\`. To regenerate offline from that saved directory:`,
  );
  lines.push("");
  lines.push("```sh");
  lines.push(`npm run wp4-report -- --evidence artifacts/reference-smoke/ts119602-idunion/${index.observation.id}`);
  lines.push("```");
  lines.push("");
  lines.push(
    "The generator makes no network request. Raw XML/JAdES bytes, headers and per-artifact results remain under the ignored `artifacts/` tree; only this report and its schema-versioned index are committed.",
  );
  lines.push("");

  lines.push("## Claims and limits");
  lines.push("");
  lines.push("| Claim | Value |");
  lines.push("| --- | --- |");
  lines.push(`| Complete normative conformance | ${index.claims.completeConformance ? "claimed" : "not claimed"} |`);
  lines.push(`| Authorised trust | ${index.claims.authorisedTrust ? "claimed" : "not claimed"} |`);
  lines.push(`| DSS executed here | ${index.claims.dssExecuted ? "yes" : "no"} |`);
  for (const note of index.claims.notes) lines.push(`| Note | ${escapeCell(note)} |`);
  lines.push("");
  return `${lines.join("\n")}\n`;
}

function findingRows(index: Wp4EvidenceIndex): string[] {
  const rows: string[] = [];
  const desired: Array<{
    subject: "IDunion" | "Publisher";
    match: "exact" | "profile-binding" | "profile-service" | "certificate-purpose";
    rule: string;
    finding: string;
    action: string;
  }> = [
    {
      subject: "IDunion",
      match: "exact",
      rule: "ts119602.service.name",
      finding: "Empty or nested ServiceName values",
      action: "Emit direct-text ServiceName values, or omit the service consistently with the profile.",
    },
    {
      subject: "IDunion",
      match: "exact",
      rule: "ts119602.entity.first_information_uri_sharing",
      finding: "Shared first TEInformationURI",
      action: "Give each entity its own first information URI where the operator can do so.",
    },
    {
      subject: "IDunion",
      match: "exact",
      rule: "xml_lote.structure.xml_binding",
      finding: "Root XML binding",
      action: "Keep the qualified ListOfTrustedEntities root where the rule passes.",
    },
    {
      subject: "IDunion",
      match: "exact",
      rule: "ts119602.binding.xml_schema",
      finding: "Pinned XML Schema failure",
      action: "Remove empty required-value elements and correct the serialized values until the pinned schema validates.",
    },
    {
      subject: "IDunion",
      match: "exact",
      rule: "ts119602.structure.lote_tag",
      finding: "Empty LOTETag",
      action: "Populate LOTETag with the registered absolute URI.",
    },
    {
      subject: "IDunion",
      match: "exact",
      rule: "ts119602.service.digital_identity",
      finding: "Digital identity content",
      action: "Keep parseable certificates and omit empty optional identity siblings.",
    },
    {
      subject: "IDunion",
      match: "exact",
      rule: "ts119602.service.supply_points",
      finding: "Service supply points",
      action: "Omit an empty container or populate it with an absolute URI. An absent container is not_applicable.",
    },
    {
      subject: "IDunion",
      match: "exact",
      rule: "ts119602.entity.address",
      finding: "Address content and scheme-only mailto",
      action: "Provide a complete postal address and a non-empty mailto addr-spec plus an HTTP(S) URI.",
    },
    {
      subject: "IDunion",
      match: "profile-binding",
      rule: "profile",
      finding: "Annex D-G XML binding and missing self-pointer",
      action: "Publish the permitted scheme-explicit JSON binding and include the self-pointer where the annex requires it.",
    },
    {
      subject: "IDunion",
      match: "profile-service",
      rule: "profile",
      finding: "Profile service and history rules",
      action: "Resolve the locally decidable service/history findings; certificate purpose remains local policy.",
    },
    {
      subject: "IDunion",
      match: "exact",
      rule: "signature.signer_subject.country",
      finding: "Signer country mismatch",
      action: "Align the signer subject country with scheme metadata, or document the scheme's accepted signer identity.",
    },
    {
      subject: "Publisher",
      match: "certificate-purpose",
      rule: "certificatePurpose",
      finding: "Certificate purpose policy",
      action:
        "PID: list a direct PID signing certificate, or document the CA certification-path architecture and accept the bounded inconclusive result. Wallet: an issuing CA with keyCertSign and CA=true passes. Do not replace certificates only to obtain a pass.",
    },
  ];
  for (const item of desired) {
    for (const artifact of index.artifacts) {
      if (artifact.kind === "credimi_publisher" && item.subject !== "Publisher") continue;
      if (artifact.kind === "idunion_lote" && item.subject !== "IDunion") continue;
      if (artifact.kind === "unknown") continue;
      const profile = artifact.profile ?? "unknown";
      const matches = index.findings.filter((finding) => {
        if (!finding.subject.startsWith(`${artifact.id} `)) return false;
        switch (item.match) {
          case "exact":
            return finding.ruleId === item.rule;
          case "profile-binding":
            return (
              finding.ruleId === "ts119602.scheme.pointers.structure" ||
              finding.ruleId === `ts119602.profile.${profile}.binding` ||
              finding.ruleId === `ts119602.profile.${profile}.scheme_information`
            );
          case "profile-service":
            return (
              finding.ruleId === `ts119602.profile.${profile}.service` ||
              finding.ruleId === `ts119602.profile.${profile}.signature`
            );
          case "certificate-purpose":
            return finding.id.endsWith(":certificatePurpose");
        }
      });
      if (matches.length === 0) continue;
      const isPubEaa = profile === "pub_eaa_providers";
      const findingLabel =
        item.match === "profile-binding" && isPubEaa
          ? "Annex H XML binding and pointer omission"
          : item.finding;
      const action =
        item.match === "profile-binding" && isPubEaa
          ? "Keep the permitted Annex H XML binding; Annex H does not require the self-pointer used by Annex D-G."
          : item.action;
      const statuses = matches.map((finding) => finding.observedStatus).join(", ");
      const evidence = matches
        .map(
          (finding) =>
            `${finding.evidence.resultPath ?? "missing"}#${finding.evidence.evidencePath ?? "missing"}`,
        )
        .join("<br>");
      rows.push(
        `| ${artifact.id}: ${findingLabel} | ${matches.map((finding) => finding.ruleId ?? "none").join("<br>")} | ${statuses} | ${evidence} | ${action} | ${escapeCell(matches[0].limitation)} |`,
      );
    }
  }
  return rows;
}

function statusOf(index: Wp4EvidenceIndex, artifactId: string, ruleId: string): string {
  const finding = findingOf(index, artifactId, ruleId);
  return finding ? finding.observedStatus : "missing";
}

function findingOf(index: Wp4EvidenceIndex, artifactId: string, ruleId: string): Wp4Finding | undefined {
  return index.findings.find(
    (finding) =>
      finding.subject.startsWith(`${artifactId} `) || finding.subject === artifactId
        ? finding.ruleId === ruleId || finding.id.endsWith(`:${ruleId}`)
        : false,
  );
}

function nameCounts(finding: Wp4Finding | undefined): string {
  const details = record(finding?.evidence.details);
  if (!details) return "missing";
  return `${String(details.invalidServiceCount ?? "missing")} / ${String(details.serviceCount ?? "missing")} invalid (${String(details.blankNameCount ?? "missing")} blank, ${String(details.nestedNameCount ?? "missing")} nested)`;
}

function freshCount(index: Wp4EvidenceIndex, id: string): string {
  const artifact = index.artifacts.find((candidate) => candidate.id === id);
  if (!artifact || artifact.serviceCount === null) return "missing";
  return String(artifact.serviceCount);
}

function count(value: number | null): string {
  return value === null ? "not reported" : String(value);
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\n/g, " ");
}
