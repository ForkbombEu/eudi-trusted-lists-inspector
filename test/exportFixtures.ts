import { readFile } from "node:fs/promises";
import { assessArtifactContent } from "../src/audit.js";
import { buildAuditReport } from "../src/report/jsonReport.js";
import { createAuditProvenance, createBuildInfo, loadAppliedStandardsProvenance } from "../src/provenance.js";
import type { AptitudeProfileAssessment, AuditReport, CheckResult, TrustedListAuditResult } from "../src/types.js";
import type { AptitudeTrustContextAssessment } from "../src/profiles/aptitudeTrustContext.js";
import type { AptitudeRuntimeAssessment } from "../src/profiles/aptitudeRuntime.js";
import type { Ts119615CoverageAssessment } from "../src/standards/ts119615Coverage.js";
import { TS119615_STANDARD, WE_BUILD_TS119615_CONTRACT } from "../src/standards/ts119615Coverage.js";

const assessmentTime = "2026-12-02T12:00:00.000Z";
const longSource =
  "https://example.test/lists/" +
  "very-long-path-segment-".repeat(6) +
  `tl.xml?alpha=one&beta=two&gamma=${"x".repeat(80)}`;

function withFetch(result: TrustedListAuditResult, id: string, index: number, source: string): TrustedListAuditResult {
  return {
    ...result,
    id,
    index,
    source,
    location: source,
    fetch: {
      ...result.fetch,
      attempted: true,
      ok: true,
      status: 200,
      statusText: "OK",
      finalUrl: source,
      durationMs: 7,
    },
  };
}

function axisProfile(): AptitudeProfileAssessment {
  const checks: CheckResult[] = [
    {
      id: "aptitude.pilot.pass",
      category: "profile",
      status: "pass",
      severity: "info",
      message: "The pilot LoTE passed the selected APTITUDE profile checks.",
    },
    {
      id: "aptitude.pilot.departure",
      category: "profile",
      status: "warn",
      severity: "warning",
      message: "The pilot explicitly departs from the strict self-pointer arrangement.",
    },
  ];
  return {
    profileId: "aptitude-pr135-1941b7f",
    profileRevision: {
      prUrl: "https://github.com/APTITUDE-Consortium/wp2-trust-specifications/pull/135",
      headSha: "1941b7f7bae424ca99fb7365ab771ef8eff367f7",
      baseSha: "361a6705533b0b4b69cefd32e7da87c938db7fb3",
      state: "open_draft",
      reviewedAt: "2026-12-02",
    },
    requestedLoteType: "http://uri.etsi.org/19602/LoTEType/EUPIDProvidersList",
    selection: "explicit",
    status: "PROCESS_PASSED",
    checks,
    certificates: [
      {
        source: "json_signature",
        subject: "CN=Aptitude pilot signer, O=Example",
        issuer: "CN=Test CA, O=Example",
        serialNumber: "01",
        notBefore: "2026-01-01T00:00:00Z",
        notAfter: "2027-01-01T00:00:00Z",
        validAtAssessmentTime: true,
        fingerprintSha256: "f".repeat(64),
      },
    ],
    signerResolution: {
      outcome: "resolved",
      detail: "One certificate matched the protected x5t#S256 reference.",
      matchedBy: "x5t#S256_exact_der",
      signerFingerprintSha256: "e".repeat(64),
      candidateCount: 1,
    },
    bootstrap: {
      assumption: "unsigned_oja_discovery",
      signerMaterialSource: "https://oja.aptitude.example/publications/pid-providers",
      signerMaterialOrigin: "local test OJA capture",
      independentlyAuthenticated: false,
    },
    payload: {
      verified: true,
      sha256: "d".repeat(64),
      loTEType: "http://uri.etsi.org/19602/LoTEType/EUPIDProvidersList",
    },
    deviations: ["Self-pointer and archive arrangements are omitted by the pilot specification."],
    limitations: ["No caller certificate-path validation or official EU qualification is asserted."],
    standards: [
      {
        standard: "ETSI TS 119 602",
        edition: "V1.1.1",
        status: "published",
        mapping: "Pilot payload matrix builds on the published LoTE data model.",
      },
      {
        standard: "ETSI TS 119 605",
        edition: "V0.0.3",
        status: "draft",
        mapping: "Referenced as a draft; no clause-level coverage is asserted.",
      },
    ],
  };
}


function trustContext(): AptitudeTrustContextAssessment {
  return {
    profileId: "aptitude-pr135-1941b7f",
    target: {
      profileId: "aptitude-pr135-1941b7f",
      requestedLoteType: "http://uri.etsi.org/19602/LoTEType/EUPIDProvidersList",
      territory: "EL",
      source: longSource,
    },
    discovery: "direct",
    axes: {
      signatureIntegrity: { outcome: "pass", detail: "The compact JWS signature verified over the payload octets.", authority: "pilot_bootstrap_only" },
      signerAuthorisation: { outcome: "warn", detail: "The signer matched the caller-supplied OJA-derived set.", authority: "caller_authenticated_set" },
      pointerConsistency: { outcome: "not_applicable", detail: "This is a direct artifact scope, not an index child.", authority: "not_applicable" },
      runtimeAcceptance: { outcome: "fail", detail: "Runtime evidence refused the overdue list while authentication passed.", authority: "caller_policy" },
      serviceEligibility: { outcome: "not_checked", detail: "Service membership evidence was not supplied.", authority: "not_established" },
      institutionalAuthority: { outcome: "inconclusive", detail: "No official EU qualification is asserted.", authority: "not_established" },
    },
    roles: {
      listSigner: { role: "list_signer", subject: "CN=Aptitude pilot signer, O=Example", certificateFingerprintSha256: "e".repeat(64) },
    },
    bootstrap: {
      ojaAuthenticated: false,
      conclusion: "pilot_bootstrap_only",
      detail: "The unsigned OJA discovery page and its certificate set are an accepted pilot assumption, not an authenticated root of trust.",
      publication: { outcome: "not_supplied", detail: "Neither a pinned OJA publication hash nor a capture was supplied, so a change to OJA cannot be detected." },
    },
    processResult: { status: "PROCESS_PASSED", subStatus: "EUTL_VERIFICATION_PASSED" },
    pathResult: { outcome: "not_checked", source: "inspector_not_implemented", detail: "The caller did not supply certificate-path evidence." },
    credentialValidity: { outcome: "not_checked", source: "inspector_not_implemented", detail: "The caller did not supply credential-status evidence." },
    routing: {
      eaaType: "eu_provider_list",
      pivots: { lotePivots: "disabled", lotlArchivedPivots: "enabled", archivedCanSubstituteCurrent: false, lotePivotRequested: false, archivedUsedAsCurrent: false },
    },
    identity: {},
    pilotAuthority: "not_established",
    checks: [
      { id: "aptitude.trust_context.oja_bootstrap", category: "profile", status: "not_checked", severity: "warning", message: "OJA discovery is unsigned and not independently authenticated." },
      { id: "aptitude.trust_context.runtime_refusal", category: "profile", status: "fail", severity: "error", message: "The caller-supplied runtime evidence refused the list." },
    ],
    limitations: ["The pilot authority remains not established; caller path and credential evidence are separate."],
  };
}

function ts119615(): Ts119615CoverageAssessment {
  return {
    standard: TS119615_STANDARD,
    editionPins: { selectedEdition: TS119615_STANDARD.version, weBuildContract: WE_BUILD_TS119615_CONTRACT, substitution: "none" },
    input: { listOnly: false, serviceCount: 2, callerCredentialEvidence: false, attestationPresent: false, evaluationTime: assessmentTime },
    ledger: { total: 20, implemented: 11, partial: 3, missingInput: 4, notImplemented: 2 },
    requirements: [
      {
        requirementId: "ts119615.authentication.lotl",
        clause: "4.2",
        procedure: "LOTL authentication",
        title: "Authenticate the LOTL before trusting a TL",
        status: "missing_input",
        evidenceScope: "contextual",
        testPointers: ["ts119615.authentication.lotl_status"],
        observedFindingIds: ["ts119615.authentication.lotl_status"],
        note: "Caller path evidence is missing.",
      },
    ],
    axes: {
      authentication: {
        lotl: { status: "http://uri.etsi.org/TrstSvc/TrustedList/Status/granted", warnings: ["overdue"] },
        tl: { status: "http://uri.etsi.org/TrstSvc/TrustedList/Status/granted" },
        outcome: "warn",
        warnings: ["LOTL is overdue for update"],
        callerPath: { outcome: "not_checked", source: "caller_supplied", detail: "No caller certificate path was supplied." },
      },
      runtimeAcceptance: { outcome: "fail", detail: "Runtime acceptance refused the list.", source: "source_defined", usableTrustContext: false },
      serviceMatching: { outcome: "pass", detail: "Service type matched exactly.", mode: "direct_identity", directIdentitySeparateFromCaPath: true },
      serviceEligibility: { outcome: "not_checked", detail: "Service membership evidence is missing.", source: "not_available" },
      qeaaDetermination: { outcome: "inconclusive", detail: "Pilot-only QEAA determination without attestation evidence.", pilotOnly: true, historicalEntitlement: false },
      credentialValidity: { outcome: "not_checked", detail: "Caller credential validation was not supplied.", source: "caller_supplied" },
      pilotAuthority: "not_established",
    },
    checks: [
      { id: "ts119615.authentication.runtime_separation", category: "profile", status: "pass", severity: "info", message: "Authentication and runtime acceptance are reported separately." },
      { id: "ts119615.qeaa.attestation", category: "profile", status: "not_checked", severity: "warning", message: "No attestation evidence was supplied." },
    ],
    externalCredentialVerifierContract: {
      input: ["attestation bytes", "caller trust anchors"],
      output: ["credential validity", "qualification result"],
      boundaryFixture: "test/fixtures/ts119615-boundary.json",
      note: "The external verifier contract remains outside this Inspector instance.",
    },
    limitations: ["TS 119 615 clause coverage is bounded to the supplied caller evidence."],
  };
}

function runtime(): AptitudeRuntimeAssessment {
  return {
    status: "refused",
    subStatus: "LOTE_OVERDUE",
    checks: [
      { id: "aptitude.runtime.overdue", category: "profile", status: "fail", severity: "error", message: "The list is overdue for update." },
      { id: "aptitude.runtime.authentication_preserved", category: "profile", status: "not_checked", severity: "info", message: "Authentication is preserved from caller evidence, not independently observed." },
    ],
    refresh: { required: true, reasons: ["next_update_passed"], attempted: false, outcome: "not_attempted", nextDueAt: "2027-02-01T10:00:00Z", detail: "No refresh was attempted in the supplied trace." },
    freshness: { evaluationTime: assessmentTime, candidateCurrentAtEvaluation: false, overdue: true, notYetValid: false, listIssueDateTime: "2026-11-01T10:00:00Z", nextUpdate: "2027-02-01T10:00:00Z" },
    signedContentDigest: { source: "caller_supplied", digest: { source: "jws_payload_octets", algorithm: "sha256", value: "b".repeat(64) } },
    rollback: { outcome: "new_sequence", detail: "Candidate sequence is newer.", acceptedSequence: 11, candidateSequence: 12, candidateDigest: "b".repeat(64), acceptedDigest: "a".repeat(64) },
    stateCommit: { outcome: "not_attempted", acceptedStateUpdated: false, detail: "Refused state is not committed.", acceptedSequence: 11 },
    membership: { state: "current", historicalEligibility: false, detail: "Current membership only." },
    authentication: { preservedOutcome: "EUTL_VERIFICATION_PASSED", source: "caller_supplied", independent: false },
    scope: {
      logicalListId: "pid-providers",
      profileId: "aptitude-pr135-1941b7f",
      listType: "http://uri.etsi.org/19602/LoTEType/EUPIDProvidersList",
      territory: "EL",
      requestedType: "http://uri.etsi.org/19602/LoTEType/EUPIDProvidersList",
    },
    scopeKey: "aptitude-pr135-1941b7f\0pid\0EL\0direct",
    operational: false,
    ambiguities: [{ code: "FUTURE_LIST_PRECEDENCE", detail: "The draft first rejects a future issue date then offers a not-yet-valid status." }],
    limitations: ["Runtime evidence is caller-supplied and is not independent authentication."],
    evidenceProvenance: { source: "local runtime trace", origin: "deterministic test fixture", observedBy: "caller_supplied", observedAt: assessmentTime },
  };
}

export interface ExportFixtureOptions {
  empty?: boolean;
  includeAptitude?: boolean;
  includeFailedFetch?: boolean;
  /**
   * Records and URLs taken from the reviewed saved run of 04/12/2026: the
   * IDunion DblnEVuf and TwJYLuh0 sources (List 9 keeps its number), two
   * inconclusive certificate-role records of an EAA/Q list (provider 5 has no
   * recorded name, provider 6 has one), and the run's eight FCAF scenarios.
   */
  capturedExamples?: boolean;
}

const DBLNEVUF = "https://tl-api.dev.idunion.info/api/v1/DblnEVuf/etsi/tl.xml";
const TWJYLUH0 = "https://tl-api.dev.idunion.info/api/v1/TwJYLuh0/etsi/tl.xml";

function capturedCertificateChecks(): CheckResult[] {
  const role = (service: string, subject: string, issuer: string, fingerprint: string): CheckResult => ({
    id: `ts119612.service.${service}.certificate_role`,
    category: "certificates",
    status: "inconclusive",
    severity: "warning",
    message: "Certificate evidence was extracted, but this service type has no locally asserted certificate-purpose rule.",
    evidence: {
      serviceType: "http://uri.etsi.org/TrstSvc/Svctype/EAA/Q",
      certificates: [{ subject, issuer, serialNumber: "0E9A6984671084182AECD957A913D880", notBefore: "2026-07-14T16:26:36.000Z", notAfter: "2027-07-14T16:26:35.000Z", fingerprintSha256: fingerprint, keyUsage: ["digitalSignature"], isCertificateAuthority: false }],
      chainValidationChecked: false,
      revocationChecked: false,
    },
  });
  return [
    role("5.1", "C=IT\nST=Rome\nL=Rome\nO=InfoCamere\nCN=wall.infocamere.it", "C=NL\nO=WEBUILD - WP 4 - Group 5 - Trust Registry Infrastructure\nCN=https://webuild-consortium.github.io/", "16f9e0eb".repeat(8)),
    role("6.1", "CN=Digidentity B.V.\norganizationIdentifier=NTRNL-27322631\nO=Digidentity B.V.\nC=NL", "CN=TEST Digidentity Business Qualified CA\nO=Digidentity B.V.\nC=NL", "5ae5a344".repeat(8)),
    {
      id: "ts119612.service.6.1.certificate_subject_tsp_name",
      category: "certificates",
      status: "fail",
      severity: "error",
      message: "Certificate subject organization does not match TSPName and no SchemeServiceDefinitionURI fallback is present.",
      evidence: { organizations: ["Digidentity B.V."], tspNames: ["Digidentity B.V. (Spade)", "NTRNL-27322631"], hasSchemeDefinition: false, schemeDefinitionFetched: false },
    },
  ];
}

function capturedFcafScenarios(): AuditReport["fcafTrustedAuthorities"]["scenarios"] {
  const ready = ["aki_positive_match_possible", "aki_no_match_possible", "etsi_tl_positive_match_possible", "etsi_tl_no_match_possible", "etsi_tl_unreachable_negative_possible", "etsi_tl_invalid_signature_negative_possible", "etsi_tl_cascading_lotl_tl_possible"] as const;
  return [
    ...ready.map((id) => ({ id, status: "ready" as const, evidence: { pointerCertificatesParsed: 12 }, missingPrerequisites: [] })),
    { id: "rpac_chain_to_access_ca_possible", status: "not_checked", evidence: { accessCaOrWrpacProviderCount: 1, rpacChain: null }, missingPrerequisites: ["Supply an RPAC/WRPAC chain with --rpac-chain to assess chaining to an Access CA."] },
  ];
}

export async function exportReport(options: ExportFixtureOptions = {}): Promise<AuditReport> {
  if (options.empty) {
    return buildAuditReport({
      generatedAt: assessmentTime,
      input: { source: "https://example.test/empty-lotl.json", kind: "url", sha256: "a".repeat(64) },
      lotl: { schemeName: "Empty fixture", schemeOperatorName: "WE BUILD", pointerCount: 0, uniqueLocationCount: 0, duplicateLocations: [] },
      weBuildProfile: minimalProfile(),
      fixtureReadiness: { usableForWalletTrustFixture: false, verdict: "not_checked", checks: [], caveats: ["No referenced artifact was assessed."] },
      fcafTrustedAuthorities: { scenarios: [] },
      negativeFixtureDescriptors: [],
      results: [],
      version: "0.0.0-test",
      provenance: await provenance(),
    });
  }

  const [lotlContent, jsonContent, xmlContent, alternativeContent] = await Promise.all([
    readFile("test/fixtures/lotl.json", "utf8"),
    readFile("test/fixtures/json-lote.json", "utf8"),
    readFile("test/fixtures/eudi-ri-ts119612-tl.xml", "utf8"),
    readFile("test/fixtures/ts119602-alternative-pub-eaa.xml", "utf8"),
  ]);
  const [lotl, json, xml, alternative] = await Promise.all([
    assessArtifactContent({ content: lotlContent, source: "https://example.test/lotl.json", contentType: "application/json", strict: false, includeJsonLoteChecks: true }),
    assessArtifactContent({ content: jsonContent, source: "https://example.test/lote.json", contentType: "application/json", strict: false, includeJsonLoteChecks: true }),
    assessArtifactContent({ content: xmlContent, source: "https://example.test/tl.xml", contentType: "application/xml", strict: false, includeJsonLoteChecks: true }),
    assessArtifactContent({ content: alternativeContent, source: "https://example.test/alternative.xml", contentType: "application/xml", strict: false, includeJsonLoteChecks: true }),
  ]);

  const first = withFetch(json, "artifact-001-alpha", 1, longSource);
  first.declared = {
    ...first.declared,
    schemeOperatorName: "Ελληνική Αρχή Πιστοποίησης — Национальный орган по сертификации",
    schemeTerritory: "EL",
  };
  first.ts119612 = {
    ...first.ts119612,
    checks: [
      {
        id: "export.locale_and_names",
        category: "profile",
        status: "warn",
        severity: "warning",
        message:
          "Ελληνικά ονόματα και кириллица: «Εθνική Αρχή» / «Национальный орган». <img src=x onerror=alert(1)> <script>alert('x')</script>",
        evidence: "https://example.test/evidence/" + "a".repeat(600),
      },
      ...first.ts119612.checks,
    ],
  };
  if (options.includeAptitude !== false) {
    first.aptitudeProfile = axisProfile();
    first.aptitudeTrustContext = trustContext();
    first.ts119615Coverage = ts119615();
    first.aptitudeRuntime = runtime();
  }

  const second = withFetch(xml, "artifact-002-beta", 2, options.capturedExamples ? DBLNEVUF : "https://example.test/xml/tl.xml");
  const third = withFetch(alternative, "artifact-003-gamma", options.capturedExamples ? 9 : 3, options.capturedExamples ? TWJYLUH0 : "https://example.test/alternative.xml");
  if (options.capturedExamples) {
    second.ts119612 = { ...second.ts119612, checks: [...second.ts119612.checks, ...capturedCertificateChecks()] };
    third.extracted = { ...third.extracted, schemeName: ["EU:EN_WEBUILD - SCA attestation issuers"] };
  }
  const results = [first, second, third];

  if (options.includeFailedFetch) {
    const failed: TrustedListAuditResult = {
      ...withFetch(json, "artifact-004-delta", 4, "https://example.test/unreachable.xml"),
      fetch: {
        attempted: true,
        ok: false,
        status: 503,
        statusText: "Service Unavailable",
        finalUrl: "https://example.test/unreachable.xml",
        contentType: "text/html",
        durationMs: 3,
        bytes: 12,
        error: "Service Unavailable",
      },
    };
    failed.declared = { ...failed.declared, schemeOperatorName: "Failed fetch list", schemeTerritory: "IT" };
    results.push(failed);
  }

  return buildAuditReport({
    generatedAt: assessmentTime,
    input: { source: "https://example.test/lotl.json", kind: "url", sha256: "a".repeat(64) },
    lotl: {
      schemeOperatorName: "WE BUILD",
      schemeName: "Export fixture LoTL",
      loteType: "http://uri.etsi.org/19602/LoTLType/EUListOfTrustedLists",
      sequenceNumber: 12,
      issueDateTime: "2026-11-01T00:00:00Z",
      nextUpdate: "2027-02-01T00:00:00Z",
      pointerCount: results.length,
      uniqueLocationCount: results.length,
      duplicateLocations: [],
    },
    lotlAssessment: withFetch(lotl, "index-assessment", 0, "https://example.test/lotl.json"),
    weBuildProfile: minimalProfile(),
    fixtureReadiness: {
      usableForWalletTrustFixture: false,
      verdict: "not_checked",
      checks: [],
      caveats: ["Fixture caveat: the saved fixture is not a production trust decision."],
    },
    fcafTrustedAuthorities: { scenarios: options.capturedExamples ? capturedFcafScenarios() : [] },
    negativeFixtureDescriptors: [],
    results,
    version: "0.0.0-test",
    provenance: await provenance(),
  });
}

function minimalProfile(): AuditReport["weBuildProfile"] {
  return {
    recognized: false,
    recognitionReasons: [],
    listTypeCounts: {},
    roleCounts: {},
    pointerConsistency: {
      declaredMimeMismatches: 0,
      duplicateLocations: 0,
      pointersMissingServiceDigitalIdentities: 0,
      pointersMissingQualifiers: 0,
      pointerCertificatesParsed: 0,
      pointerCertificatesInvalidAtAssessment: 0,
    },
  };
}

async function provenance() {
  return createAuditProvenance({
    tool: createBuildInfo({ version: "0.0.0-test", embeddedRevision: "d".repeat(40) }),
    assessmentTime,
    standards: await loadAppliedStandardsProvenance(),
  });
}
