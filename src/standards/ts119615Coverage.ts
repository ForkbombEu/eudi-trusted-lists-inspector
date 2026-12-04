import type { CheckResult } from "../types.js";

/**
 * Edition-pinned consumption coverage for ETSI TS 119 615 V1.4.1.
 *
 * This is a bounded evidence evaluator, not a complete TS 119 615
 * implementation or a credential verifier. It keeps the source-defined
 * LOTL/TL Status/Sub-Status separate from the Aptitude pilot runtime
 * acceptance policy, and keeps the 4.12 attestation-content gate separate
 * from list authentication and caller-supplied credential assertions.
 */

export type Ts119615CoverageStatus = "implemented" | "partial" | "missing_input" | "not_implemented";
export type Ts119615EvidenceScope = "local" | "contextual" | "mixed";
export type Ts119615AxisOutcome = "pass" | "fail" | "warn" | "not_checked" | "unsupported" | "inconclusive" | "not_applicable";

export const TS119615_STANDARD = Object.freeze({
  document: "ETSI TS 119 615",
  version: "V1.4.1",
  edition: "01.04.01",
  publicationDate: "2026-05",
  url: "https://www.etsi.org/deliver/etsi_ts/119600_119699/119615/01.04.01_60/ts_119615v010401p.pdf",
  sourceBasis:
    "Pinned Aptitude PR #135 selects TS 119 615 V1.4.1 for pilot LOTL/TL authentication and QEAA qualification. Clause-level coverage below is limited to the bounded inputs this module consumes. Clause and PRO requirement numbers were checked against the published V1.4.1 PDF at the url above on 2026-12-04.",
});

export const WE_BUILD_TS119615_CONTRACT = Object.freeze({
  document: "WE BUILD TS 119 615 selected contract",
  version: "V1.3.1",
  note: "A separately selected WE BUILD contract. It is retained as its own edition identity and is not silently substituted for, or merged into, the ETSI V1.4.1 edition.",
});

export interface Ts119615RequirementDefinition {
  id: string;
  clause: string;
  procedure: string;
  title: string;
  evidenceScope: Ts119615EvidenceScope;
  implementation: Exclude<Ts119615CoverageStatus, "missing_input">;
  testPointers: readonly string[];
  note: string;
}

export const TS119615_REQUIREMENTS: readonly Ts119615RequirementDefinition[] = Object.freeze([
  {
    id: "ts119615.authentication.lotl",
    clause: "4.1",
    procedure: "Authenticating the EC compiled list of trusted lists (PRO-4.1.4)",
    title: "Authenticate the LOTL and preserve its source-defined status",
    evidenceScope: "mixed",
    implementation: "partial",
    testPointers: [
      "test/ts119615Coverage.test.ts#keeps authentication and runtime acceptance on separate axes",
      "test/ts119615Coverage.test.ts#does not let any TL status string count as authentication success",
    ],
    note: "The caller-supplied LOTL Status/Sub-Status is consumed and preserved. The audited list's own TS 119 612 pointer/signature findings are not yet reused, and a complete 615 LOTL procedure, including every source status transition, is not implemented.",
  },
  {
    id: "ts119615.authentication.tl",
    clause: "4.2",
    procedure: "Authenticating an EUMS trusted list (PRO-4.2.4)",
    title: "Authenticate the trusted list and preserve EUTL Status/Sub-Status",
    evidenceScope: "mixed",
    implementation: "partial",
    testPointers: [
      "test/ts119615Coverage.test.ts#keeps authentication and runtime acceptance on separate axes",
      "test/ts119612Context.test.ts#rejects a target whose verified signer is absent from the declaring pointer",
    ],
    note: "Authentication output and warnings are preserved verbatim. A valid authentication result is not a runtime-acceptance result.",
  },
  {
    id: "ts119615.service.certificate_matching",
    clause: "4.3",
    procedure: "Obtaining listed services matching a certificate: direct identity or certification path (PRO-4.3.4-03)",
    title: "Match a certificate or identity to the evaluated service",
    evidenceScope: "contextual",
    implementation: "partial",
    testPointers: [
      "test/ts119615Coverage.test.ts#keeps direct identity matching separate from an issuing-CA path",
      "test/ts119615Coverage.test.ts#does not match through an invalid or unchecked issuing-CA path, an unrelated CA, or several matching entries",
      "test/aptitudeTrustContext.test.ts#actor identity matching",
    ],
    note: "Direct service-identity matching and issuing-CA path evidence are distinct inputs. A CA-path match counts only with a valid issuing-CA path; several matching entries of one type stay inconclusive. No CA anchor rule is imposed on a direct list signer or non-CA identity.",
  },
  {
    id: "ts119615.service.type_status",
    clause: "4.3",
    procedure: "Service information at Date-time (PRO-4.3.4-03 b)",
    title: "Evaluate service type and current status at the supplied evaluation time",
    evidenceScope: "local",
    implementation: "implemented",
    testPointers: [
      "test/ts119615Coverage.test.ts#rejects a withdrawn service at the evaluation time",
      "test/ts119615Coverage.test.ts#compares date-times numerically and honours StatusStartingTime",
    ],
    note: "Evaluation uses the caller-supplied evaluation time; no wall clock or remote state is consulted.",
  },
  {
    id: "ts119615.qeaa.service_type",
    clause: "4.12",
    procedure: "QEAA determination: TLS-Sti set to EAA/Q (PRO-4.12.4-01), qualification through clause 4.6 (PRO-4.12.4-04)",
    title: "Require an exact EAA/Q service rather than a generic EAA or self-declared URI",
    evidenceScope: "local",
    implementation: "implemented",
    testPointers: [
      "test/ts119615Coverage.test.ts#does not qualify an EAA service merely because its path is valid",
      "test/aptitudeTrustContext.test.ts#requires real EAA/Q service evidence for a WE BUILD mixed index, not EUgeneric",
      "test/ts119615Coverage.test.ts#does not qualify an EAA/Q service whose current status is not granted (PRO-4.6.4-09)",
    ],
    note: "The exact http://uri.etsi.org/TrstSvc/Svctype/EAA/Q identifier is required. EAA is not EAA/Q and a filename or self-declared label cannot establish the role. Only a granted status at the evaluation time is Qualified (PRO-4.6.4-09).",
  },
  {
    id: "ts119615.qeaa.attestation_content",
    clause: "4.12",
    procedure: "Qualified-type indication urn:etsi:esi:eaa:eu:qualified in the EAA content (PRO-4.12.4-03)",
    title: "Assess the attestation's required qualified-type indication",
    evidenceScope: "contextual",
    implementation: "partial",
    testPointers: [
      "test/ts119615Coverage.test.ts#reports the 4.12 gate as not assessed for list-only input",
      "test/ts119615Coverage.test.ts#rejects a valid attestation without the required qualified-type indication",
    ],
    note: "The evaluator consumes typed attestation evidence. It does not parse or verify attestation content itself, and a list-only input never simulates an attestation.",
  },
  {
    id: "ts119615.credential.validity",
    clause: "4.12",
    procedure: "EAA validity precondition of the 4.12 determination (4.12.1) and its signing certificate (PRO-4.12.4-02)",
    title: "Consume externally supplied credential validation without relabelling it as Inspector cryptography",
    evidenceScope: "contextual",
    implementation: "partial",
    testPointers: [
      "test/ts119615Coverage.test.ts#keeps a fully supported positive flow distinct from unsupported steps and labels caller evidence",
      "test/fixtures/ts119615-credential-boundary.json",
    ],
    note: "The expected external credential-verifier input/output contract is documented. Inspector does not perform the full 4.12 credential signature/path verification.",
  },
  {
    id: "ts119615.history.withdrawal",
    clause: "4.3",
    procedure: "Service history instance selected at Date-time (PRO-4.3.4-03 b, PRO-4.3.4-03A)",
    title: "Separate a withdrawn current service from authenticated historical entitlement",
    evidenceScope: "contextual",
    implementation: "partial",
    testPointers: [
      "test/ts119615Coverage.test.ts#qualifies a withdrawn service only with authenticated history",
    ],
    note: "Missing predecessor/history evidence is reported as missing input; it never establishes historical entitlement by default.",
  },
  {
    id: "ts119615.runtime.separation",
    clause: "4.2",
    procedure: "EUTL next-update warning (PRO-4.2.4-10) versus pilot runtime acceptance",
    title: "Preserve source authentication while refusing an overdue or not-yet-valid current list at runtime",
    evidenceScope: "mixed",
    implementation: "implemented",
    testPointers: [
      "test/ts119615Coverage.test.ts#keeps authentication and runtime acceptance on separate axes",
      "test/aptitudeTrustContext.test.ts#preserves a source authentication result while pilot runtime refuses an overdue list",
      "test/aptitudeRuntime.test.ts#feeds its own runtime decision into the TS 119 615 runtime axis when the 615 evidence has none",
    ],
    note: "EUTL_VERIFICATION_PASSED and WARNING_EUTL_NEXTUPDATE_PASSED may coexist with a pilot runtime refusal without rewriting the source result. Without supplied runtime evidence, the Inspector's own runtime decision for the same list is used.",
  },
]);

export interface Ts119615SourceStatus {
  status?: string;
  subStatus?: string;
  nextUpdate?: string;
  warnings?: string[];
}

export interface Ts119615AuthenticationEvidence {
  lotl?: Ts119615SourceStatus;
  tl?: Ts119615SourceStatus;
  runtime?: {
    outcome: "accepted" | "refused" | "not_checked";
    reason?: string;
    currentAtEvaluation?: boolean;
    notYetValid?: boolean;
    overdue?: boolean;
  };
  callerPath?: {
    outcome: "valid" | "invalid" | "not_checked";
    source: "caller_supplied";
    detail?: string;
  };
}

export type Ts119615ServiceMatchMode = "direct_identity" | "issuing_ca_path" | "none";

export interface Ts119615ServiceEvidence {
  serviceTypeIdentifier: string;
  serviceStatus?: string;
  statusStartingTime?: string;
  evaluationTime?: string;
  currentAtEvaluation?: boolean;
  withdrawnAt?: string;
  matching?: {
    outcome: "matched" | "unmatched" | "ambiguous" | "not_checked";
    mode: Ts119615ServiceMatchMode;
    subjectMatched?: boolean;
    keyMatched?: boolean;
    conflictingEntries?: number;
    detail?: string;
  };
  issuingCaPath?: {
    outcome: "valid" | "invalid" | "not_checked";
    source: "caller_supplied";
    detail?: string;
  };
  history?: {
    authenticated: boolean;
    statuses: string[];
    source?: string;
  };
}

export interface Ts119615CredentialAssertion {
  source: "caller_supplied";
  outcome: "valid" | "invalid" | "not_checked";
  signatureValid?: boolean;
  pathValid?: boolean;
  qualifiedTypeIndication?: boolean;
  detail?: string;
}

export interface Ts119615AttestationEvidence {
  assessed: boolean;
  typeIndication?: string;
  requiredQualifiedTypeIndication?: boolean;
  hasRequiredQualifiedTypeIndication?: boolean;
  credential?: Ts119615CredentialAssertion;
  source?: string;
}

export interface Ts119615HistoryEvidence {
  required: boolean;
  supplied: boolean;
  authenticated: boolean;
  establishesWithdrawalEntitlement?: boolean;
  source?: string;
}

export interface Ts119615ConsumptionEvidence {
  /** The audited artifact (source, location or final URL) the evidence describes; required by API and CLI. */
  target?: { source: string };
  listOnly?: boolean;
  evaluationTime?: string;
  requestedServiceType?: "EAA" | "EAA/Q";
  authentication?: Ts119615AuthenticationEvidence;
  services?: Ts119615ServiceEvidence[];
  history?: Ts119615HistoryEvidence;
  attestation?: Ts119615AttestationEvidence;
  /** Evidence that the source is authorised to list this service; required for a technical Qualified result. */
  serviceAuthorisation?: {
    present: boolean;
    source: string;
    detail?: string;
  };
}

export interface Ts119615RequirementCoverage {
  requirementId: string;
  clause: string;
  procedure: string;
  title: string;
  status: Ts119615CoverageStatus;
  evidenceScope: Ts119615EvidenceScope;
  testPointers: string[];
  observedFindingIds: string[];
  note: string;
}

export interface Ts119615Axis<T> {
  outcome: Ts119615AxisOutcome;
  detail: string;
  source?: "source_defined" | "caller_supplied" | "inspector" | "not_available";
  value?: T;
}

export interface Ts119615CoverageAssessment {
  standard: typeof TS119615_STANDARD;
  editionPins: {
    selectedEdition: string;
    weBuildContract: typeof WE_BUILD_TS119615_CONTRACT;
    substitution: "none";
  };
  input: {
    listOnly: boolean;
    serviceCount: number;
    callerCredentialEvidence: boolean;
    attestationPresent: boolean;
    evaluationTime?: string;
  };
  ledger: {
    total: number;
    implemented: number;
    partial: number;
    missingInput: number;
    notImplemented: number;
  };
  requirements: Ts119615RequirementCoverage[];
  axes: {
    authentication: {
      lotl: Ts119615SourceStatus;
      tl: Ts119615SourceStatus;
      outcome: Ts119615AxisOutcome;
      warnings: string[];
      callerPath: Ts119615Axis<string>;
    };
    runtimeAcceptance: Ts119615Axis<string> & { usableTrustContext: boolean };
    serviceMatching: Ts119615Axis<string> & {
      mode: Ts119615ServiceMatchMode;
      directIdentitySeparateFromCaPath: true;
    };
    serviceEligibility: Ts119615Axis<string>;
    qeaaDetermination: Ts119615Axis<string> & {
      pilotOnly: true;
      historicalEntitlement: boolean;
      reason?: string;
    };
    credentialValidity: Ts119615Axis<string>;
    pilotAuthority: "not_established";
  };
  checks: CheckResult[];
  externalCredentialVerifierContract: {
    input: string[];
    output: string[];
    boundaryFixture: string;
    note: string;
  };
  limitations: string[];
}

const REQUIREMENT_EXTRA_CHECK_IDS: Record<string, readonly string[]> = {
  "ts119615.runtime.separation": ["ts119615.authentication.runtime_separation"],
};

const EAA_SERVICE = "http://uri.etsi.org/TrstSvc/Svctype/EAA";
const ALLOWED_CURRENT_SERVICE_STATUS = /(?:^|\/)(?:granted|notified)$/i;
const GRANTED_SERVICE_STATUS = /(?:^|\/)granted$/i;
const STATUS_PASSED = /(?:passed|granted|notified)/i;
const STATUS_FAILED = /(?:failed|failure|withdrawn|revoked|expired|invalid|terminated)/i;
const EAA_Q_SERVICE = "http://uri.etsi.org/TrstSvc/Svctype/EAA/Q";
const WITHDRAWN = /withdraw|revok|expired|invalid|terminated/i;

export const TS119615_EXTERNAL_CREDENTIAL_VERIFIER_CONTRACT = Object.freeze({
  input: [
    "attestation bytes or a detached payload with its encoding identified",
    "issuer chain and any trust anchors supplied by the authenticated pilot TL context",
    "evaluation time and requested qualified type (EAA/Q)",
    "revocation evidence with its own provenance and freshness",
  ],
  output: [
    "signatureIntegrity (verified|invalid|not_checked) with algorithm and signed bytes",
    "pathResult (valid|invalid|not_checked) and the anchor actually used",
    "credentialValidity (valid|invalid|not_checked) with validity interval",
    "qualifiedTypeIndication observed in the attestation content",
    "revocationEvidence with source and checkedAt",
    "provenance identifying caller-supplied versus independently observed evidence",
  ],
  boundaryFixture: "test/fixtures/ts119615-credential-boundary.json",
  note: "Inspector does not perform this verification itself. Caller-supplied assertions are labelled as supplied evidence, never as Inspector-verified cryptography.",
});

/**
 * Evaluate the bounded TS 119 615 consumption evidence and emit the ledger + separate axes.
 * `inspectorRuntime` is the Inspector's own runtime-transition result for the same list; it
 * fills the runtime axis only when the 615 evidence carries no runtime evidence of its own.
 */
export function assessTs119615Consumption(
  input: Ts119615ConsumptionEvidence = {},
  inspectorRuntime?: Ts119615AuthenticationEvidence["runtime"],
): Ts119615CoverageAssessment {
  const services = input.services ?? [];
  const listOnly = input.listOnly ?? input.attestation === undefined;
  const evaluationTime = input.evaluationTime;
  const primary = selectPrimaryService(services, input.requestedServiceType);
  const checks: CheckResult[] = [];
  const add = (
    id: string,
    outcome: Ts119615AxisOutcome,
    severity: CheckResult["severity"],
    message: string,
    evidence?: unknown,
  ) => checks.push({ id, category: "profile", status: outcome, severity, message, evidence });

  const authentication = input.authentication ?? {};
  const lotl = authentication.lotl ?? {};
  const tl = authentication.tl ?? {};
  const warnings = [...(lotl.warnings ?? []), ...(tl.warnings ?? [])];
  const lotlOutcome = classifySourceStatus(authentication.lotl);
  const tlOutcome = classifySourceStatus(authentication.tl);
  const authenticationOutcome = combineAuthenticationStatus(lotlOutcome, tlOutcome);
  add(
    "ts119615.authentication.lotl",
    lotlOutcome,
    lotlOutcome === "fail" ? "error" : "info",
    authentication.lotl?.subStatus
      ? `Source-defined LOTL Sub-Status is preserved: ${authentication.lotl.subStatus}.`
      : authentication.lotl?.status
        ? `Source-defined LOTL Status is preserved: ${authentication.lotl.status}.`
        : "No source-defined LOTL status evidence was supplied.",
    { lotl, classifiedOutcome: lotlOutcome },
  );
  add(
    "ts119615.authentication.tl",
    tlOutcome,
    tlOutcome === "fail" ? "error" : "info",
    authentication.tl?.subStatus || authentication.tl?.status
      ? `Source-defined TL status is preserved: ${authentication.tl.subStatus ?? authentication.tl.status}; warnings: ${warnings.join(", ") || "none"}.`
      : "No source-defined TL status evidence was supplied.",
    { tl, warnings, classifiedOutcome: tlOutcome },
  );
  const callerPath: Ts119615Axis<string> = authentication.callerPath
    ? {
      outcome: authentication.callerPath.outcome === "valid" ? "pass" : authentication.callerPath.outcome === "invalid" ? "fail" : "not_checked",
      detail: `Caller-supplied path evidence: ${authentication.callerPath.outcome}${authentication.callerPath.detail ? ` (${authentication.callerPath.detail})` : ""}.`,
      source: "caller_supplied",
      value: authentication.callerPath.outcome,
    }
    : {
      outcome: "not_checked",
      detail: "No caller-supplied certificate-path evidence was provided.",
      source: "not_available",
    };

  const runtimeEvidence = authentication.runtime ?? inspectorRuntime;
  const runtimeSource = authentication.runtime ? "caller_supplied" : "inspector";
  const runtimeOrigin = authentication.runtime ? "The supplied pilot runtime evidence" : "The Inspector's runtime assessment of this list (aptitudeRuntime)";
  const runtimeAcceptance: Ts119615CoverageAssessment["axes"]["runtimeAcceptance"] = runtimeEvidence?.outcome === "accepted"
    ? {
      outcome: "pass",
      detail: `${runtimeOrigin} accepts a current list. This is separate from source authentication.`,
      source: runtimeSource,
      usableTrustContext: true,
      value: "accepted",
    }
    : runtimeEvidence?.outcome === "refused"
      ? {
        outcome: "fail",
        detail: `${runtimeOrigin} refuses pilot runtime use${runtimeEvidence.reason ? `: ${runtimeEvidence.reason}` : "."} Source authentication output is preserved and not rewritten.`,
        source: runtimeSource,
        usableTrustContext: false,
        value: "refused",
      }
      : {
        outcome: "not_checked",
        detail: "No pilot runtime acceptance evidence was supplied.",
        source: "not_available",
        usableTrustContext: false,
      };
  add(
    "ts119615.authentication.runtime_separation",
    runtimeAcceptance.outcome,
    runtimeAcceptance.outcome === "fail" ? "error" : "info",
    runtimeAcceptance.detail,
    {
      authenticationOutcome,
      tlStatus: tl.status,
      tlSubStatus: tl.subStatus,
      warnings,
      runtime: runtimeEvidence,
    },
  );

  const matching = assessMatching(primary, services);
  add(
    "ts119615.service.certificate_matching",
    matching.outcome,
    matching.outcome === "fail" ? "error" : matching.outcome === "warn" ? "warning" : "info",
    matching.detail,
    { mode: matching.mode, matching: primary?.matching, issuingCaPath: primary?.issuingCaPath },
  );

  const authorisation = input.serviceAuthorisation;
  const authorisationOutcome: Ts119615AxisOutcome = !authorisation ? "not_checked" : authorisation.present ? "pass" : "fail";
  add(
    "ts119615.service.authorisation",
    authorisationOutcome,
    authorisationOutcome === "fail" ? "error" : authorisationOutcome === "not_checked" ? "warning" : "info",
    !authorisation
      ? "No source-authorisation evidence was supplied, so the source is not shown to be authorised to list this service."
      : authorisation.present
        ? `Caller-supplied source-authorisation evidence is present (${authorisation.source}).`
        : `Caller-supplied evidence states that source authorisation is missing (${authorisation.source}${authorisation.detail ? `: ${authorisation.detail}` : ""}).`,
    { serviceAuthorisation: authorisation ?? null },
  );

  const eligibility = assessServiceEligibility(primary, evaluationTime);
  add("ts119615.service.type_status", eligibility.outcome, eligibility.outcome === "fail" ? "error" : "info", eligibility.detail, {
    serviceTypeIdentifier: primary?.serviceTypeIdentifier,
    serviceStatus: primary?.serviceStatus,
    evaluationTime,
  });

  const qeaa = assessQeaa({
    input,
    primary,
    listOnly,
    eligibility: eligibility.outcome,
    matching,
    authorisationOutcome,
    authenticationOutcome,
    runtimeAcceptance,
  });
  add("ts119615.qeaa.service_type", qeaa.serviceTypeOutcome, qeaa.serviceTypeOutcome === "fail" ? "error" : "info", qeaa.serviceTypeDetail, {
    serviceTypeIdentifier: primary?.serviceTypeIdentifier,
    requestedServiceType: input.requestedServiceType,
  });
  add(
    "ts119615.qeaa.attestation_content",
    qeaa.attestationOutcome,
    qeaa.attestationOutcome === "fail" ? "error" : qeaa.attestationOutcome === "not_checked" ? "warning" : "info",
    qeaa.attestationDetail,
    { listOnly, attestation: input.attestation },
  );
  add(
    "ts119615.qeaa.determination",
    qeaa.outcome,
    qeaa.outcome === "fail" ? "error" : qeaa.outcome === "pass" ? "info" : "warning",
    qeaa.detail,
    { reason: qeaa.reason, historicalEntitlement: qeaa.historicalEntitlement, pilotOnly: true },
  );

  const credential = assessCredential(input.attestation?.credential);
  add("ts119615.credential.validity", credential.outcome, credential.outcome === "fail" ? "error" : "info", credential.detail, {
    source: credential.source,
  });

  const history = assessHistory(input.history);
  add("ts119615.history.withdrawal", history.outcome, history.outcome === "fail" ? "error" : "info", history.detail, {
    history: input.history,
    historicalEntitlement: qeaa.historicalEntitlement,
  });
  add(
    "ts119615.pilot.authority",
    "not_checked",
    "warning",
    "A technical Qualified result under the pilot is not a Member State or Commission qualification.",
    { pilotAuthority: "not_established" },
  );

  const requirements = TS119615_REQUIREMENTS.map((definition) => requirementCoverage(definition, checks, input));
  const ledger = {
    total: requirements.length,
    implemented: requirements.filter((entry) => entry.status === "implemented").length,
    partial: requirements.filter((entry) => entry.status === "partial").length,
    missingInput: requirements.filter((entry) => entry.status === "missing_input").length,
    notImplemented: requirements.filter((entry) => entry.status === "not_implemented").length,
  };

  return {
    standard: TS119615_STANDARD,
    editionPins: {
      selectedEdition: `${TS119615_STANDARD.document} ${TS119615_STANDARD.version} (${TS119615_STANDARD.edition})`,
      weBuildContract: WE_BUILD_TS119615_CONTRACT,
      substitution: "none",
    },
    input: {
      listOnly,
      serviceCount: services.length,
      callerCredentialEvidence: Boolean(input.attestation?.credential),
      attestationPresent: input.attestation !== undefined,
      evaluationTime,
    },
    ledger,
    requirements,
    axes: {
      authentication: { lotl, tl, outcome: authenticationOutcome, warnings, callerPath },
      runtimeAcceptance,
      serviceMatching: matching,
      serviceEligibility: eligibility,
      qeaaDetermination: {
        outcome: qeaa.outcome,
        reason: qeaa.reason,
        detail: qeaa.detail,
        source: "caller_supplied",
        value: qeaa.reason ?? qeaa.outcome,
        pilotOnly: true,
        historicalEntitlement: qeaa.historicalEntitlement,
      },
      credentialValidity: credential,
      pilotAuthority: "not_established",
    },
    checks,
    externalCredentialVerifierContract: TS119615_EXTERNAL_CREDENTIAL_VERIFIER_CONTRACT,
    limitations: [
      "TS 119 615 V1.4.1 coverage is bounded to the typed inputs in this module; it is not a complete implementation or certification.",
      "The 4.12 attestation-content gate is not assessed for a list-only request; no attestation input is simulated.",
      "Credential signature/path validation is caller-supplied evidence and is not performed by Inspector.",
      "The WE BUILD V1.3.1 contract is retained as a separate edition identity and is not substituted for the ETSI V1.4.1 edition.",
    ],
  };
}

function selectPrimaryService(
  services: readonly Ts119615ServiceEvidence[],
  requested: "EAA" | "EAA/Q" | undefined,
): Ts119615ServiceEvidence | undefined {
  if (requested === "EAA/Q") return services.find((service) => service.serviceTypeIdentifier === EAA_Q_SERVICE) ?? services[0];
  if (requested === "EAA") return services.find((service) => service.serviceTypeIdentifier === EAA_SERVICE) ?? services[0];
  return services.find((service) => service.serviceTypeIdentifier === EAA_Q_SERVICE) ?? services[0];
}

function assessMatching(
  service: Ts119615ServiceEvidence | undefined,
  services: readonly Ts119615ServiceEvidence[],
): Ts119615CoverageAssessment["axes"]["serviceMatching"] {
  if (!service?.matching || service.matching.outcome === "not_checked") {
    return {
      outcome: "not_checked",
      detail: "No certificate-to-service matching evidence was supplied.",
      source: "not_available",
      mode: service?.matching?.mode ?? "none",
      directIdentitySeparateFromCaPath: true,
    };
  }
  const mode = service.matching.mode;
  const matchedEntries = services.filter((entry) => (
    entry.serviceTypeIdentifier === service.serviceTypeIdentifier && entry.matching?.outcome === "matched"
  )).length;
  if (service.matching.outcome === "ambiguous" || (service.matching.conflictingEntries ?? 0) > 1 || matchedEntries > 1) {
    return {
      outcome: "inconclusive",
      detail: matchedEntries > 1
        ? `${matchedEntries} supplied service entries of this type match the certificate; no single certificate-to-service match is asserted.`
        : "Conflicting or multiple matching service entries were supplied; no single certificate-to-service match is asserted.",
      source: "caller_supplied",
      mode,
      directIdentitySeparateFromCaPath: true,
    };
  }
  if (service.matching.outcome === "unmatched") {
    return {
      outcome: "fail",
      detail: `The certificate/identity does not match the service (${mode}${service.matching.detail ? `: ${service.matching.detail}` : ""}).`,
      source: "caller_supplied",
      mode,
      directIdentitySeparateFromCaPath: true,
    };
  }
  if (mode === "issuing_ca_path") {
    const path = service.issuingCaPath?.outcome;
    return path === "valid"
      ? {
        outcome: "pass",
        detail: "The certificate matches the service through a valid issuing-CA path. This is a CA-path result, not a direct service-identity match.",
        source: "caller_supplied",
        mode,
        directIdentitySeparateFromCaPath: true,
      }
      : {
        outcome: path === "invalid" ? "fail" : "inconclusive",
        detail: path === "invalid"
          ? "The match relies on an issuing-CA path that the caller reports as invalid, so the certificate is not matched to the service."
          : "The match relies on an issuing-CA path whose validity was not supplied, so no certificate-to-service match is asserted.",
        source: "caller_supplied",
        mode,
        directIdentitySeparateFromCaPath: true,
      };
  }
  return {
    outcome: "pass",
    detail: "The direct service identity matches exactly. No issuing-CA anchor rule was imposed on this direct identity.",
    source: "caller_supplied",
    mode,
    directIdentitySeparateFromCaPath: true,
  };
}

function classifySourceStatus(source: Ts119615SourceStatus | undefined): Ts119615AxisOutcome {
  if (!source) return "not_checked";
  const values = [source.status, source.subStatus].filter((value): value is string => Boolean(value && value.trim()));
  if (values.length === 0) return "not_checked";
  if (values.some((value) => STATUS_FAILED.test(value))) return "fail";
  if (values.some((value) => STATUS_PASSED.test(value))) return "pass";
  return "inconclusive";
}

function combineAuthenticationStatus(lotl: Ts119615AxisOutcome, tl: Ts119615AxisOutcome): Ts119615AxisOutcome {
  const outcomes = [lotl, tl].filter((outcome) => outcome !== "not_checked");
  if (outcomes.length === 0) return "not_checked";
  if (outcomes.includes("fail")) return "fail";
  if (outcomes.includes("inconclusive")) return "inconclusive";
  return "pass";
}

function assessServiceEligibility(
  service: Ts119615ServiceEvidence | undefined,
  evaluationTime: string | undefined,
): Ts119615Axis<string> {
  if (!service) {
    return { outcome: "not_checked", detail: "No service evidence was supplied.", source: "not_available" };
  }
  const evaluation = evaluationTime ? Date.parse(evaluationTime) : Number.NaN;
  if (!Number.isFinite(evaluation)) {
    return {
      outcome: "not_checked",
      detail: "A valid evaluation time is required before service status, StatusStartingTime or withdrawal can be evaluated.",
      source: "not_available",
      value: "missing_evaluation_time",
    };
  }
  if (service.serviceStatus === undefined) {
    return {
      outcome: "not_checked",
      detail: "The service status is absent; current eligibility is not assumed.",
      source: "caller_supplied",
      value: "missing_service_status",
    };
  }
  if (!ALLOWED_CURRENT_SERVICE_STATUS.test(service.serviceStatus.trim())) {
    return {
      outcome: "fail",
      detail: `The service status is not an allowed current status at evaluation time (${service.serviceStatus}).`,
      source: "caller_supplied",
      value: service.serviceStatus,
    };
  }
  if (service.currentAtEvaluation === false) {
    return {
      outcome: "fail",
      detail: "The service is not current at the supplied evaluation time.",
      source: "caller_supplied",
      value: "not_current",
    };
  }
  const starting = service.statusStartingTime ? Date.parse(service.statusStartingTime) : undefined;
  if (service.statusStartingTime !== undefined && (!starting || Number.isNaN(starting))) {
    return {
      outcome: "fail",
      detail: `The service StatusStartingTime is unparseable (${service.statusStartingTime}).`,
      source: "caller_supplied",
      value: "invalid_status_starting_time",
    };
  }
  if (starting !== undefined && starting > evaluation) {
    return {
      outcome: "fail",
      detail: `The service status starts at ${service.statusStartingTime}, after the evaluation time ${evaluationTime}.`,
      source: "source_defined",
      value: "not_yet_valid",
    };
  }
  const withdrawn = service.withdrawnAt ? Date.parse(service.withdrawnAt) : undefined;
  if (service.withdrawnAt !== undefined && (!withdrawn || Number.isNaN(withdrawn))) {
    return {
      outcome: "fail",
      detail: `The service withdrawal time is unparseable (${service.withdrawnAt}).`,
      source: "caller_supplied",
      value: "invalid_withdrawn_at",
    };
  }
  if (withdrawn !== undefined && evaluation >= withdrawn) {
    return {
      outcome: "fail",
      detail: `The service was withdrawn at ${service.withdrawnAt}, at or before the evaluation time ${evaluationTime}.`,
      source: "source_defined",
      value: "withdrawn",
    };
  }
  return {
    outcome: "pass",
    detail: "The service type and status are current at the supplied evaluation time.",
    source: "caller_supplied",
    value: service.serviceTypeIdentifier,
  };
}

function assessQeaa(args: {
  input: Ts119615ConsumptionEvidence;
  primary: Ts119615ServiceEvidence | undefined;
  listOnly: boolean;
  eligibility: Ts119615AxisOutcome;
  authorisationOutcome: Ts119615AxisOutcome;
  matching: Ts119615CoverageAssessment["axes"]["serviceMatching"];
  authenticationOutcome: Ts119615AxisOutcome;
  runtimeAcceptance: Ts119615CoverageAssessment["axes"]["runtimeAcceptance"];
}): {
  outcome: Ts119615AxisOutcome;
  reason?: string;
  detail: string;
  serviceTypeOutcome: Ts119615AxisOutcome;
  serviceTypeDetail: string;
  attestationOutcome: Ts119615AxisOutcome;
  attestationDetail: string;
  historicalEntitlement: boolean;
} {
  const exactEaaQ = args.primary?.serviceTypeIdentifier === EAA_Q_SERVICE;
  const serviceTypeOutcome: Ts119615AxisOutcome = !args.primary
    ? "not_checked"
    : exactEaaQ
      ? "pass"
      : "fail";
  const serviceTypeDetail = !args.primary
    ? "No EAA/EAA-Q service evidence was supplied."
    : exactEaaQ
      ? "The service carries the exact EAA/Q identifier."
      : args.primary.serviceTypeIdentifier === EAA_SERVICE
        ? "The service is EAA, not EAA/Q; a valid certificate path or a self-declared name cannot establish QEAA."
        : `The service type ${args.primary.serviceTypeIdentifier} is not EAA/Q.`;

  const attestation = args.input.attestation;
  const attestationOutcome: Ts119615AxisOutcome = args.listOnly || !attestation
    ? "not_checked"
    : !attestation.assessed
      ? "not_checked"
      : attestation.requiredQualifiedTypeIndication === false
        ? "not_applicable"
        : attestation.hasRequiredQualifiedTypeIndication === true
          ? "pass"
          : "fail";
  const attestationDetail = args.listOnly
    ? "The TS 119 615 4.12 attestation-content gate is not assessed for a list-only input; no attestation was supplied or simulated."
    : !attestation
      ? "No attestation evidence was supplied, so the 4.12 gate is not assessed."
      : !attestation.assessed
        ? "The supplied evidence states that the 4.12 attestation content was not assessed."
        : attestation.requiredQualifiedTypeIndication === false
          ? "No qualified-type indication is required by the selected procedure."
          : attestation.hasRequiredQualifiedTypeIndication === true
            ? "The attestation contains the required qualified-type indication."
            : "The attestation lacks the required qualified-type indication or does not establish it.";

  const history = args.input.history;
  const historicalEntitlement = Boolean(
    history?.required && history.supplied && history.authenticated && history.establishesWithdrawalEntitlement,
  );
  const credentialValid = attestation?.credential?.outcome === "valid";
  if (args.listOnly) {
    return {
      outcome: "not_checked",
      reason: "list_only_4_12_not_assessed",
      detail: "A list-only input cannot yield a QEAA determination; the 4.12 attestation-content gate is not assessed.",
      serviceTypeOutcome,
      serviceTypeDetail,
      attestationOutcome,
      attestationDetail,
      historicalEntitlement,
    };
  }
  if (!exactEaaQ) {
    return {
      outcome: "fail",
      reason: "service_type_not_eaa_q",
      detail: serviceTypeDetail,
      serviceTypeOutcome,
      serviceTypeDetail,
      attestationOutcome,
      attestationDetail,
      historicalEntitlement,
    };
  }
  if (args.authenticationOutcome === "fail") {
    return {
      outcome: "fail",
      reason: "authentication_failed",
      detail: "The source-defined LOTL/TL authentication result is a failure, so no technical Qualified result is asserted.",
      serviceTypeOutcome,
      serviceTypeDetail,
      attestationOutcome,
      attestationDetail,
      historicalEntitlement,
    };
  }
  if (args.authenticationOutcome !== "pass") {
    return {
      outcome: "not_checked",
      reason: "authentication_not_established",
      detail: "LOTL/TL authentication is absent or inconclusive, so no technical Qualified result is asserted.",
      serviceTypeOutcome,
      serviceTypeDetail,
      attestationOutcome,
      attestationDetail,
      historicalEntitlement,
    };
  }
  if (args.authorisationOutcome !== "pass") {
    return {
      outcome: args.authorisationOutcome === "fail" ? "fail" : "not_checked",
      reason: args.authorisationOutcome === "fail" ? "service_authorisation_missing" : "service_authorisation_not_established",
      detail: args.authorisationOutcome === "fail"
        ? "The supplied evidence states that the source is not authorised to list this service, so no technical Qualified result is asserted."
        : "No source-authorisation evidence was supplied, so no technical Qualified result is asserted.",
      serviceTypeOutcome,
      serviceTypeDetail,
      attestationOutcome,
      attestationDetail,
      historicalEntitlement,
    };
  }
  if (args.runtimeAcceptance.outcome !== "pass" || !args.runtimeAcceptance.usableTrustContext) {
    return {
      outcome: "fail",
      reason: "runtime_not_accepted",
      detail: "Pilot runtime acceptance is unavailable or refused; authentication success alone does not authorise runtime use.",
      serviceTypeOutcome,
      serviceTypeDetail,
      attestationOutcome,
      attestationDetail,
      historicalEntitlement,
    };
  }
  if (args.matching.outcome !== "pass") {
    return {
      outcome: args.matching.outcome === "fail" ? "fail" : "not_checked",
      reason: args.matching.outcome === "fail" ? "service_matching_failed" : "service_matching_not_established",
      detail: args.matching.detail,
      serviceTypeOutcome,
      serviceTypeDetail,
      attestationOutcome,
      attestationDetail,
      historicalEntitlement,
    };
  }
  if (attestationOutcome === "fail") {
    return {
      outcome: "fail",
      reason: "qualified_type_indication_missing",
      detail: attestationDetail,
      serviceTypeOutcome,
      serviceTypeDetail,
      attestationOutcome,
      attestationDetail,
      historicalEntitlement,
    };
  }
  if (args.eligibility !== "pass") {
    return {
      outcome: args.eligibility === "fail" ? "fail" : "not_checked",
      reason: "service_eligibility_not_established",
      detail: historicalEntitlement
        ? "The current service is withdrawn, but authenticated history establishes an earlier entitlement; current QEAA status is still not asserted."
        : "The service is withdrawn or not current at the evaluation time, and no authenticated historical entitlement was established.",
      serviceTypeOutcome,
      serviceTypeDetail,
      attestationOutcome,
      attestationDetail,
      historicalEntitlement,
    };
  }
  // PRO-4.6.4-09: only a granted status at Date-time is Qualified; any other current status is Not_Qualified.
  if (!GRANTED_SERVICE_STATUS.test(args.primary?.serviceStatus?.trim() ?? "")) {
    return {
      outcome: "fail",
      reason: "service_status_not_granted",
      detail: `The EAA/Q service status at the evaluation time is ${args.primary?.serviceStatus}, not granted; TS 119 615 V1.4.1 PRO-4.6.4-09 makes that Not_Qualified.`,
      serviceTypeOutcome,
      serviceTypeDetail,
      attestationOutcome,
      attestationDetail,
      historicalEntitlement,
    };
  }
  if (attestationOutcome !== "pass" && attestationOutcome !== "not_applicable") {
    return {
      outcome: "not_checked",
      reason: "attestation_4_12_not_assessed",
      detail: attestationDetail,
      serviceTypeOutcome,
      serviceTypeDetail,
      attestationOutcome,
      attestationDetail,
      historicalEntitlement,
    };
  }
  if (!credentialValid) {
    return {
      outcome: "inconclusive",
      reason: "credential_validity_not_established",
      detail: attestation?.credential
        ? `Credential validation is ${attestation.credential.outcome} as caller-supplied evidence.`
        : "The 4.12 credential signature/path result is not available; no qualification is asserted.",
      serviceTypeOutcome,
      serviceTypeDetail,
      attestationOutcome,
      attestationDetail,
      historicalEntitlement,
    };
  }
  return {
    outcome: "pass",
    reason: "pilot_qualified",
    detail: "The supplied evidence yields a technical Qualified result under the pilot: exact EAA/Q, current service, required qualified-type indication and caller-supplied credential validity. It remains a pilot result, not institutional EU qualification.",
    serviceTypeOutcome,
    serviceTypeDetail,
    attestationOutcome,
    attestationDetail,
    historicalEntitlement,
  };
}

function assessCredential(credential: Ts119615CredentialAssertion | undefined): Ts119615Axis<string> {
  if (!credential) {
    return {
      outcome: "not_checked",
      detail: "No caller-supplied credential-validation assertion was provided; Inspector does not perform the full 4.12 credential verification.",
      source: "not_available",
    };
  }
  return {
    outcome: credential.outcome === "valid" ? "pass" : credential.outcome === "invalid" ? "fail" : "not_checked",
    detail: `Credential validation is ${credential.outcome} as caller-supplied evidence${credential.detail ? ` (${credential.detail})` : ""}. It is not Inspector-verified cryptography.`,
    source: "caller_supplied",
    value: credential.outcome,
  };
}

function assessHistory(history: Ts119615HistoryEvidence | undefined): Ts119615Axis<string> {
  if (!history?.required) {
    return { outcome: "not_applicable", detail: "No required historical entitlement applies to this input.", source: "not_available" };
  }
  if (!history.supplied) {
    return {
      outcome: "not_checked",
      detail: "Required history/predecessor evidence is missing; the absence does not establish historical entitlement.",
      source: "not_available",
      value: "missing_history",
    };
  }
  if (!history.authenticated) {
    return {
      outcome: "fail",
      detail: "Supplied history exists but is not authenticated, so it cannot establish historical entitlement.",
      source: "caller_supplied",
      value: "unauthenticated_history",
    };
  }
  return {
    outcome: history.establishesWithdrawalEntitlement ? "pass" : "warn",
    detail: history.establishesWithdrawalEntitlement
      ? `Authenticated history establishes a historical entitlement${history.source ? ` from ${history.source}` : ""}.`
      : "Authenticated history is present, but it does not establish entitlement after withdrawal.",
    source: "caller_supplied",
    value: history.establishesWithdrawalEntitlement ? "entitlement_established" : "entitlement_not_established",
  };
}

function requirementCoverage(
  definition: Ts119615RequirementDefinition,
  checks: readonly CheckResult[],
  input: Ts119615ConsumptionEvidence,
): Ts119615RequirementCoverage {
  const observed = checks.filter((entry) => (
    entry.id === definition.id || (REQUIREMENT_EXTRA_CHECK_IDS[definition.id] ?? []).includes(entry.id)
  ));
  let status: Ts119615CoverageStatus;
  if (definition.implementation === "not_implemented") {
    status = "not_implemented";
  } else if (observed.length === 0 || observed.every((entry) => entry.status === "not_checked" || entry.status === "unsupported")) {
    status = "missing_input";
  } else if (definition.implementation === "partial") {
    status = "partial";
  } else {
    status = "implemented";
  }
  if (definition.id === "ts119615.qeaa.attestation_content" && (input.listOnly ?? input.attestation === undefined)) {
    status = "missing_input";
  }
  return {
    requirementId: definition.id,
    clause: definition.clause,
    procedure: definition.procedure,
    title: definition.title,
    status,
    evidenceScope: definition.evidenceScope,
    testPointers: [...definition.testPointers],
    observedFindingIds: observed.map((entry) => entry.id),
    note: definition.note,
  };
}
