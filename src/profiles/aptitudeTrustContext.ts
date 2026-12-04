import { sha256Hex } from "../certs.js";
import type { AptitudePr135ProfileId, CheckResult } from "../types.js";
import {
  APTITUDE_PR135_PROFILE_ID,
  aptitudeLoteTypeProfileFor,
  isAptitudePr135ProfileId,
} from "./aptitudePr135.js";

/**
 * Scoped trust-source context for the pinned APTITUDE PR #135 pilot.
 *
 * The module separates axes that a single "passed" flag cannot express:
 * signature integrity, signer authorisation under the supplied bootstrap
 * evidence, pointer consistency, runtime acceptance, service eligibility and
 * institutional authority. The OJA discovery input is unsigned and is never
 * reported as independently authenticated, even when a configured certificate
 * matches a valid list signature.
 */

export type TrustDiscovery = "direct" | "index_child";
export type TrustSignerRole = "root_signer" | "list_signer" | "service_identity" | "pointer_parent" | "archived_pivot";
export type TrustAxisOutcome =
  | "pass"
  | "fail"
  | "warn"
  | "not_checked"
  | "unsupported"
  | "inconclusive"
  | "not_applicable";

export interface ArtifactScope {
  profileId: AptitudePr135ProfileId;
  requestedLoteType: string;
  territory: string;
  /** Publication or artifact identity within the scoped source. */
  source: string;
}

export interface SignerIdentity {
  role: TrustSignerRole;
  /** Exact textual X.509 subject DN; no fuzzy or multilingual-name matching. */
  subject: string;
  certificateFingerprintSha256?: string;
  publicKeySha256?: string;
}

export interface SignatureAxes {
  integrity: "valid" | "invalid" | "missing" | "not_checked";
  signer?: SignerIdentity;
  algorithm?: string;
  /** Where the integrity result came from; only inspector results are independently verified here. */
  source?: "inspector" | "caller_supplied";
  /** SHA-256 of the exact signed content octets (JWS payload or validated XML reference). */
  signedContentSha256?: string;
}

export interface OjaBootstrapEvidence {
  assumption: "unsigned_oja_discovery";
  source: string;
  origin: string;
  /** Always false for the pinned pilot input; present so a caller cannot accidentally flip the label. */
  independentlyAuthenticated: boolean;
  /** Pinned SHA-256 of the OJA publication the caller accepted. */
  publicationSha256?: string;
  /** The OJA publication as captured now, base64-encoded; the Inspector hashes it and does not echo it. */
  publicationBase64?: string;
}

export interface AuthorisedSignerSet {
  scope: ArtifactScope;
  role: TrustSignerRole;
  signers: SignerIdentity[];
  materialSource: string;
  /** True only when the certificate set itself was authenticated outside the OJA page. */
  materialIndependentlyAuthenticated: boolean;
  origin: string;
  /** SHA-256 of the OJA publication this set was taken from. */
  publicationSha256?: string;
}

export interface PointerContextEvidence {
  discovery: TrustDiscovery;
  parentSource?: string;
  parentSignature?: SignatureAxes;
  parentAuthorisedSignerSet?: AuthorisedSignerSet;
  /** The fetched child location equals the pointer target; a redirect or rewrite fails consistency. */
  locationMatchesParent?: boolean;
  declaredScope?: Partial<ArtifactScope>;
  parentTypeMatchesRequest?: boolean;
}

export interface ServiceEligibilityEvidence {
  serviceTypeIdentifier: string;
  serviceTypeRole: "eaa" | "eaa_q" | "other";
  status?: string;
  statusStartingTime?: string;
  withdrawnAt?: string;
  evaluatedAt?: string;
  directIdentityMatched?: boolean;
  certificatePathDomain?: "issuing_ca" | "direct_list_signer" | "none";
  sourceReference?: string;
}

export interface RuntimeAcceptanceEvidence {
  outcome: "accepted" | "refused" | "not_checked";
  reason?: string;
  sourceStatus?: {
    lotlStatus?: string;
    lotlSubStatus?: string;
    tlStatus?: string;
    tlSubStatus?: string;
    warnings?: string[];
  };
}

export interface CallerEvidenceAssertion {
  outcome: "valid" | "invalid" | "not_checked";
  source: "caller_supplied";
  detail?: string;
}

export interface InstitutionalAuthorityEvidence {
  outcome: "not_established" | "caller_supplied_reference";
  source?: string;
  detail?: string;
}

export interface AptitudeTrustContextEvidence {
  target: ArtifactScope;
  discovery: TrustDiscovery;
  signature: SignatureAxes;
  oja: OjaBootstrapEvidence;
  authorisedSigners: AuthorisedSignerSet[];
  pointer?: PointerContextEvidence;
  runtime?: RuntimeAcceptanceEvidence;
  service?: ServiceEligibilityEvidence;
  pathValidation?: CallerEvidenceAssertion;
  credentialValidation?: CallerEvidenceAssertion;
  institutionalAuthority?: InstitutionalAuthorityEvidence;
  processResult?: {
    status: "PROCESS_PASSED" | "PROCESS_FAILED" | "not_checked";
    subStatus?: string;
  };
  /** Pivot use around the assessed list; the Inspector sets `lotePivotRequested` from the pilot LoTE itself. */
  pivots?: {
    lotePivotRequested?: boolean;
    lotlArchivedPivotRequested?: boolean;
    archivedUsedAsCurrent?: boolean;
  };
  /** Requested QEAA dispatch over a trust index. */
  qeaaRoute?: QeaaRouteRequest;
  /** A presented actor certificate and the registered list entity it claims to be. */
  actorIdentity?: {
    certificate: TrustActorCertificate;
    entity: RegisteredEntityIdentity;
  };
  /** Purported equivalent anchors for the assessed scope. */
  anchors?: TrustActorCertificate[];
}

export interface QeaaRouteRequest {
  indexKind: QeaaDispatchInput["indexKind"];
  requestedTerritory: string;
  /** Index entries; when omitted the Inspector derives APTITUDE entries from the audited index pointers. */
  entries?: TrustIndexEntry[];
  /** Set by the Inspector when it derived `entries` from the audited index. */
  entriesSource?: "inspector";
}

export interface QeaaRouteResult {
  indexKind: QeaaDispatchInput["indexKind"];
  requestedTerritory: string;
  entriesSource: "inspector" | "caller_supplied" | "not_available";
  route: QeaaDispatchAssessment["route"];
  selectedLocation?: string;
  signerScope?: ArtifactScope;
  loteFallback: QeaaDispatchAssessment["loteFallback"];
  qeaaEstablished: boolean;
}

export interface TrustAxis {
  outcome: TrustAxisOutcome;
  detail: string;
  /** Provenance of the evidence behind this axis. */
  source?: "inspector" | "caller_supplied" | "not_available";
  /** Authority actually established by this axis, never conflated with OJA authentication. */
  authority:
    | "pilot_bootstrap_only"
    | "caller_authenticated_parent"
    | "caller_authenticated_set"
    | "caller_policy"
    | "not_established"
    | "not_applicable";
  evidence?: Record<string, unknown>;
}

export interface AptitudeTrustContextAssessment {
  profileId: AptitudePr135ProfileId;
  target: ArtifactScope;
  discovery: TrustDiscovery;
  axes: {
    signatureIntegrity: TrustAxis;
    signerAuthorisation: TrustAxis;
    pointerConsistency: TrustAxis;
    runtimeAcceptance: TrustAxis;
    serviceEligibility: TrustAxis;
    institutionalAuthority: TrustAxis;
  };
  roles: {
    rootSigner?: SignerIdentity;
    listSigner?: SignerIdentity;
    serviceIdentity?: SignerIdentity;
  };
  bootstrap: {
    ojaAuthenticated: false;
    conclusion: "pilot_bootstrap_only";
    detail: string;
    /** Change detection only: a matching hash never authenticates OJA. */
    publication: OjaPublicationComparison;
  };
  processResult: {
    status: "PROCESS_PASSED" | "PROCESS_FAILED" | "not_checked";
    subStatus?: string;
  };
  pathResult: {
    outcome: "valid" | "invalid" | "not_checked";
    source: "caller_supplied" | "inspector_not_implemented";
    detail: string;
  };
  credentialValidity: {
    outcome: "valid" | "invalid" | "not_checked";
    source: "caller_supplied" | "inspector_not_implemented";
    detail: string;
  };
  /** Route decisions made by the Inspector from the scope and supplied evidence. */
  routing: {
    eaaType: EaaTypeRoute;
    pivots: Omit<PivotPolicyAssessment, "checks"> & { lotePivotRequested: boolean; archivedUsedAsCurrent: boolean };
    /** Present only when the evidence requests QEAA dispatch. */
    qeaa?: QeaaRouteResult;
  };
  /** Present only for the actor-identity and anchor evidence the caller supplied. */
  identity: {
    actor?: ActorIdentityMatch;
    anchors?: AnchorEquivalence;
  };
  pilotAuthority: "not_established";
  checks: CheckResult[];
  limitations: string[];
}

export interface TrustActorCertificate {
  role: "relying_party" | "access_ca_provider" | "list_operator" | "service_provider";
  /** Exact textual X.509 subject DN. */
  subject: string;
  publicKeySha256?: string;
  certificateFingerprintSha256?: string;
  issuerSubject?: string;
}

export interface RegisteredEntityIdentity {
  role: TrustActorCertificate["role"];
  names: string[];
  subjects?: string[];
  publicKeySha256?: string;
  registrationIdentifiers?: string[];
}

export interface ActorIdentityMatch {
  outcome: "matched" | "unresolved" | "conflict";
  matchedBy?: "subject_exact" | "public_key_exact";
  sourceGap?: string;
  detail: string;
  certificateRole: TrustActorCertificate["role"];
  entityRole: RegisteredEntityIdentity["role"];
}

export interface AnchorEquivalence {
  outcome: "equivalent" | "conflict" | "not_checked";
  detail: string;
  anchorCount: number;
  subjects: string[];
  publicKeySha256: string[];
}

export interface TrustIndexEntry {
  location: string;
  territory?: string;
  mimeType?: string;
  declaredLoteType?: string;
  declaredEuGeneric?: boolean;
  signers?: SignerIdentity[];
  services?: ServiceEligibilityEvidence[];
  authenticatedParent?: boolean;
}

export interface QeaaDispatchInput {
  profileId: AptitudePr135ProfileId;
  indexKind: "aptitude" | "we_build";
  requestedTerritory: string;
  entries: readonly TrustIndexEntry[];
}

export interface QeaaDispatchAssessment {
  route: "aptitude_lotl_tl" | "we_build_service_evidence" | "none";
  selected?: TrustIndexEntry;
  signerScope?: ArtifactScope;
  loteFallback: "not_attempted" | "refused";
  qeaaEstablished: boolean;
  checks: CheckResult[];
}

/** How the requested LoTEType routes: the APTITUDE EAA type is never a QEAA route. */
export type EaaTypeRoute = "aptitude_eaa_non_qualified" | "eu_provider_list" | "unknown";

export interface PivotPolicyAssessment {
  lotePivots: "disabled";
  lotlArchivedPivots: "enabled";
  archivedCanSubstituteCurrent: false;
  checks: CheckResult[];
}

export const ALLOWED_CURRENT_SERVICE_STATUS = /(?:^|\/)(?:granted|notified)$/i;

export const APTITUDE_EAA_LOTE_TYPE = "http://aptitude-consortium.github.io/LoTEType/EAAProvidersList";
export const EU_REGISTERED_LOTE_TYPE_PREFIX = "http://uri.etsi.org/19602/LoTEType/";
export const EAA_SERVICE_TYPE = "http://uri.etsi.org/TrstSvc/Svctype/EAA";
export const QEAA_SERVICE_TYPE = "http://uri.etsi.org/TrstSvc/Svctype/EAA/Q";
const XML_MIME_TYPES: Record<string, true> = {
  "application/vnd.etsi.tsl+xml": true,
  "application/xml": true,
  "text/xml": true,
};

/** Assess the six independent trust axes for one direct or index-child artifact. */
export function assessAptitudeTrustContext(evidence: AptitudeTrustContextEvidence): AptitudeTrustContextAssessment {
  const checks: CheckResult[] = [];
  const add = (
    id: string,
    outcome: TrustAxisOutcome,
    severity: CheckResult["severity"],
    message: string,
    detailEvidence?: Record<string, unknown>,
  ) => checks.push({ id, category: "profile", status: outcome, severity, message, evidence: detailEvidence });

  if (!isAptitudePr135ProfileId(evidence.target.profileId) || evidence.oja.assumption !== "unsigned_oja_discovery") {
    add("aptitude.trust.scope", "fail", "critical", "Trust context must use the pinned APTITUDE profile and its unsigned-OJA discovery assumption.", {
      targetProfileId: evidence.target.profileId,
      assumption: evidence.oja.assumption,
    });
  }

  const typeProfile = aptitudeLoteTypeProfileFor(evidence.target.requestedLoteType);
  const ojaLabelValid = evidence.oja.independentlyAuthenticated === false;
  if (!ojaLabelValid) {
    add(
      "aptitude.trust.oja.claimed_authentication",
      "fail",
      "critical",
      "The OJA input cannot be marked independently authenticated. A configured certificate match or valid list signature does not authenticate the unsigned OJA publication.",
      { independentlyAuthenticated: evidence.oja.independentlyAuthenticated },
    );
  }
  const scopeValid = Boolean(typeProfile && evidence.target.territory) && ojaLabelValid;
  add(
    "aptitude.trust.scope",
    scopeValid ? "pass" : "fail",
    scopeValid ? "info" : "critical",
    scopeValid
      ? `Trust scope is isolated to profile=${APTITUDE_PR135_PROFILE_ID}, type=${evidence.target.requestedLoteType}, territory=${evidence.target.territory}, source=${evidence.target.source}.`
      : "The requested LoTE type or territory is missing from the scoped trust source.",
    { scope: evidence.target, typeDeclaredByProfile: Boolean(typeProfile) },
  );

  const signatureIntegrity: TrustAxis = {
    source: evidence.signature.source === "inspector" ? "inspector" : "caller_supplied",
    outcome: evidence.signature.integrity === "valid"
      ? "pass"
      : evidence.signature.integrity === "invalid"
        ? "fail"
        : evidence.signature.integrity === "missing"
          ? "fail"
          : "not_checked",
    detail: signatureIntegrityDetail(evidence.signature),
    authority: "not_applicable",
    evidence: {
      algorithm: evidence.signature.algorithm,
      signedContentSha256: evidence.signature.signedContentSha256,
      signerRole: evidence.signature.signer?.role,
      source: evidence.signature.source ?? "caller_supplied",
    },
  };
  add(
    "aptitude.trust.signature.integrity",
    signatureIntegrity.outcome,
    signatureIntegrity.outcome === "fail" ? "critical" : "info",
    signatureIntegrity.detail,
    signatureIntegrity.evidence,
  );

  const ojaPublication = compareOjaPublication(evidence.oja);
  add(
    "aptitude.trust.oja.publication",
    ojaPublication.outcome === "match" ? "pass" : ojaPublication.outcome === "mismatch" ? "fail" : "not_checked",
    ojaPublication.outcome === "match" ? "info" : ojaPublication.outcome === "mismatch" ? "error" : "warning",
    ojaPublication.detail,
    { ...ojaPublication },
  );
  const authorisation = assessSignerAuthorisation(evidence, checks, ojaPublication);
  const pointer = assessPointerConsistency(evidence, checks);

  const runtime = assessRuntimeAcceptance(evidence.runtime);
  add("aptitude.trust.runtime.acceptance", runtime.outcome, runtime.outcome === "fail" ? "error" : "info", runtime.detail, runtime.evidence);

  const eaaType = classifyEaaTypeRoute(evidence.target.requestedLoteType);
  const qualifiedClaimed = evidence.service?.serviceTypeRole === "eaa_q" || evidence.service?.serviceTypeIdentifier === QEAA_SERVICE_TYPE;
  const nonQualifiedList = eaaType === "aptitude_eaa_non_qualified";
  add(
    "aptitude.trust.route.eaa_type",
    nonQualifiedList && qualifiedClaimed ? "fail" : eaaType === "unknown" ? "not_checked" : "pass",
    nonQualifiedList && qualifiedClaimed ? "error" : eaaType === "unknown" ? "warning" : "info",
    nonQualifiedList
      ? qualifiedClaimed
        ? "The APTITUDE EAA LoTEType is a non-qualified pilot list type and not a QEAA route, so a qualified EAA/Q service cannot be established from it."
        : "The APTITUDE EAA LoTEType is a non-qualified pilot list type: it is not an EU registered provider-list type and not a QEAA route."
      : eaaType === "eu_provider_list"
        ? "The requested LoTEType is an EU registered provider-list type."
        : "The requested LoTEType is neither the APTITUDE EAA type nor an EU registered provider-list type.",
    { requestedLoteType: evidence.target.requestedLoteType, route: eaaType, qualifiedServiceClaimed: qualifiedClaimed },
  );

  const assessedService = assessServiceEligibility(evidence.service);
  const service: TrustAxis = nonQualifiedList && assessedService.outcome === "pass"
    ? {
      ...assessedService,
      outcome: "fail",
      detail: "EAA/Q service evidence was supplied for the APTITUDE EAA LoTEType, which is a non-qualified list type and not a QEAA route.",
      authority: "not_established",
    }
    : assessedService;
  add("aptitude.trust.service.eligibility", service.outcome, service.outcome === "fail" ? "error" : "info", service.detail, service.evidence);

  const pivotPolicy = assessPivotPolicy(evidence.pivots);
  checks.push(...pivotPolicy.checks);
  const qeaa = evidence.qeaaRoute ? routeQeaa(evidence.target.profileId, evidence.qeaaRoute, checks) : undefined;

  const actor = evidence.actorIdentity ? matchActorIdentity(evidence.actorIdentity.certificate, evidence.actorIdentity.entity) : undefined;
  if (actor) {
    add(
      "aptitude.trust.actor_identity",
      actor.outcome === "matched" ? "pass" : actor.outcome === "conflict" ? "fail" : "inconclusive",
      actor.outcome === "matched" ? "info" : actor.outcome === "conflict" ? "error" : "warning",
      actor.detail,
      { ...actor, certificateSubject: evidence.actorIdentity?.certificate.subject },
    );
  }
  const anchors = evidence.anchors ? assessAnchorEquivalence(evidence.anchors) : undefined;
  if (anchors) {
    add(
      "aptitude.trust.anchor_equivalence",
      anchors.outcome === "equivalent" ? "pass" : anchors.outcome === "conflict" ? "fail" : "not_checked",
      anchors.outcome === "equivalent" ? "info" : anchors.outcome === "conflict" ? "error" : "warning",
      anchors.detail,
      { ...anchors },
    );
  }

  const institutional: TrustAxis = evidence.institutionalAuthority?.outcome === "caller_supplied_reference"
    ? {
      outcome: "not_checked",
      detail: `A caller supplied an institutional-authority reference (${evidence.institutionalAuthority.source ?? "unspecified source"}); the Inspector has not verified a Member State or Commission qualification.`,
      authority: "not_established",
      evidence: { supplied: evidence.institutionalAuthority },
    }
    : {
      outcome: "not_checked",
      detail: "Institutional EU authority is not established for the pilot; a pilot PROCESS_PASSED is not a Member State or Commission qualification.",
      authority: "not_established",
    };
  add("aptitude.trust.institutional.authority", institutional.outcome, "warning", institutional.detail, institutional.evidence);

  add(
    "aptitude.trust.oja.authentication",
    "not_checked",
    "warning",
    "The OJA publication is unsigned and not independently authenticated. A matching configured certificate or a valid list signature does not authenticate OJA; locations and signer sets are accepted only under the explicit pilot bootstrap assumption.",
    {
      assumption: evidence.oja.assumption,
      source: evidence.oja.source,
      origin: evidence.oja.origin,
      independentlyAuthenticated: evidence.oja.independentlyAuthenticated,
      publicationSha256: evidence.oja.publicationSha256,
      ojaAuthenticated: false,
    },
  );

  const listSigner = evidence.signature.signer?.role === "list_signer" ? evidence.signature.signer : undefined;
  const serviceIdentity = evidence.signature.signer?.role === "service_identity" ? evidence.signature.signer : undefined;
  const roleSeparation = assessRoleSeparation(evidence, listSigner, serviceIdentity);
  add("aptitude.trust.role.separation", roleSeparation.outcome, roleSeparation.outcome === "fail" ? "critical" : "info", roleSeparation.detail, roleSeparation.evidence);

  const pathResult = callerAssertion(evidence.pathValidation, "certificate path validation");
  add("aptitude.trust.path.result", assertionOutcome(pathResult.outcome), pathResult.outcome === "invalid" ? "error" : "info", pathResult.detail, { source: pathResult.source });
  const credentialValidity = callerAssertion(evidence.credentialValidation, "credential validity");
  add("aptitude.trust.credential.validity", assertionOutcome(credentialValidity.outcome), credentialValidity.outcome === "invalid" ? "error" : "info", credentialValidity.detail, { source: credentialValidity.source });

  const processResult = evidence.processResult ?? { status: "not_checked" as const };
  add(
    "aptitude.trust.process.result",
    processResult.status === "PROCESS_PASSED" ? "pass" : processResult.status === "PROCESS_FAILED" ? "fail" : "not_checked",
    processResult.status === "PROCESS_FAILED" ? "error" : "info",
    processResult.status === "PROCESS_PASSED"
      ? "The scoped pilot procedure returned PROCESS_PASSED. This is a pilot-path result, not a certificate-path or credential-validity result."
      : processResult.status === "PROCESS_FAILED"
        ? "The scoped pilot procedure returned PROCESS_FAILED."
        : "No scoped pilot procedure result was supplied.",
    { status: processResult.status, subStatus: processResult.subStatus },
  );

  return {
    profileId: APTITUDE_PR135_PROFILE_ID,
    target: { ...evidence.target },
    discovery: evidence.discovery,
    axes: {
      signatureIntegrity,
      signerAuthorisation: authorisation,
      pointerConsistency: pointer,
      runtimeAcceptance: runtime,
      serviceEligibility: service,
      institutionalAuthority: institutional,
    },
    roles: {
      rootSigner: evidence.signature.signer?.role === "root_signer" ? evidence.signature.signer : undefined,
      listSigner,
      serviceIdentity,
    },
    bootstrap: {
      ojaAuthenticated: false,
      conclusion: "pilot_bootstrap_only",
      detail: "Locations and signer certificate sets come from an unsigned OJA publication accepted under the explicit pilot assumption. They are not an authenticated Commission or Member State trust root.",
      publication: ojaPublication,
    },
    processResult: { ...processResult },
    pathResult,
    credentialValidity,
    routing: {
      eaaType,
      pivots: {
        lotePivots: pivotPolicy.lotePivots,
        lotlArchivedPivots: pivotPolicy.lotlArchivedPivots,
        archivedCanSubstituteCurrent: pivotPolicy.archivedCanSubstituteCurrent,
        lotePivotRequested: Boolean(evidence.pivots?.lotePivotRequested),
        archivedUsedAsCurrent: Boolean(evidence.pivots?.archivedUsedAsCurrent),
      },
      qeaa,
    },
    identity: { actor, anchors },
    pilotAuthority: "not_established",
    checks,
    limitations: [
      "The OJA bootstrap input is unsigned and not independently authenticated; the Inspector does not turn an HTTPS fetch into an authenticated trust root.",
      "A pilot PROCESS_PASSED is not a certificate-path validation, a credential-verification result, or an institutional qualification.",
      "Direct service-identity matching is reported separately from issuing-CA path rules; no CA anchor rule is imposed on a direct list signer or non-CA identity.",
    ],
  };
}

function signatureIntegrityDetail(signature: SignatureAxes): string {
  if (signature.source !== "inspector") {
    return "Signature integrity is caller-supplied evidence, not an Inspector-verified cryptographic result.";
  }
  switch (signature.integrity) {
    case "valid":
      return "The supplied signature over the exact signed content is cryptographically valid within the selected pilot profile.";
    case "invalid":
      return "The supplied signature is cryptographically invalid or fails the selected pilot profile.";
    case "missing":
      return "No signature evidence was supplied for the target artifact.";
    default:
      return "Signature integrity was not checked because verification evidence is unavailable.";
  }
}

function assessSignerAuthorisation(
  evidence: AptitudeTrustContextEvidence,
  checks: CheckResult[],
  ojaPublication: OjaPublicationComparison,
): TrustAxis {
  if (evidence.oja.independentlyAuthenticated !== false) {
    return {
      outcome: "fail",
      detail: "Signer authorisation is refused because the OJA bootstrap input is mislabelled as independently authenticated.",
      authority: "not_established",
      evidence: { independentlyAuthenticated: evidence.oja.independentlyAuthenticated },
    };
  }
  const signer = evidence.signature.signer;
  if (!signer) {
    return {
      outcome: "not_checked",
      detail: "Signer authorisation was not checked because no signer identity was supplied.",
      authority: "not_established",
      evidence: { missingInput: "signer identity" },
    };
  }
  if (signer.role === "service_identity") {
    checks.push({
      id: "aptitude.trust.signer.role_substitution",
      category: "profile",
      status: "fail",
      severity: "critical",
      message: "A service identity cannot authorise a list signature; root signer, list signer and service identity are different roles.",
      evidence: { role: signer.role, subject: signer.subject },
    });
    return { outcome: "fail", detail: "The supplied signer is a service identity, not a list signer.", authority: "not_established" };
  }
  if (signer.role === "root_signer" && evidence.discovery === "index_child") {
    checks.push({
      id: "aptitude.trust.signer.role_substitution",
      category: "profile",
      status: "fail",
      severity: "critical",
      message: "A root signer cannot authorise an index child as if it were the child list signer.",
      evidence: { role: signer.role, subject: signer.subject },
    });
    return { outcome: "fail", detail: "Root signer and list signer roles were substituted.", authority: "not_established" };
  }

  if (evidence.discovery === "index_child") {
    const pointer = evidence.pointer;
    const declared = pointer?.declaredScope ?? {};
    const inconsistent = !pointer
      || pointer.locationMatchesParent !== true
      || pointer.parentTypeMatchesRequest === false
      || (declared.profileId !== undefined && declared.profileId !== evidence.target.profileId)
      || (declared.requestedLoteType !== undefined && declared.requestedLoteType !== evidence.target.requestedLoteType)
      || (declared.territory !== undefined && declared.territory !== evidence.target.territory);
    if (inconsistent) {
      return {
        outcome: "fail",
        detail: "The child signer is not authorised because the parent pointer is missing, modified or scoped to a different type/territory.",
        authority: "not_established",
        evidence: { pointer: pointer ?? null },
      };
    }
  }
  const scoped = evidence.authorisedSigners.filter((set) => (
    set.role === "list_signer" && scopeMatches(set.scope, evidence.target)
  ));
  if (scoped.length === 0) {
    return {
      outcome: "not_checked",
      detail: "No signer certificate set is scoped to this exact profile, requested type, territory and source.",
      authority: "not_established",
      evidence: { suppliedSets: evidence.authorisedSigners.length, target: evidence.target },
    };
  }
  const matching = scoped.filter((set) => set.signers.some((candidate) => signerIdentitiesEqual(candidate, signer)));
  if (matching.length === 0) {
    return {
      outcome: "fail",
      detail: "The list signer does not match any certificate scoped to this profile, requested type, territory and source.",
      authority: "not_established",
      evidence: { signer, scopedSets: scoped.map((set) => ({ scope: set.scope, origin: set.origin })) },
    };
  }
  if (matching.length > 1) {
    const distinct = new Set(matching.map((set) => set.materialSource));
    if (distinct.size > 1) {
      return {
        outcome: "inconclusive",
        detail: "More than one distinct scoped signer set claims the same signer; the authorisation source is ambiguous.",
        authority: "not_established",
        evidence: { matchingSources: [...distinct] },
      };
    }
  }

  const set = matching[0];
  const parentAuthenticated = evidence.discovery === "index_child"
    && evidence.pointer?.parentSignature?.integrity === "valid"
    && pointerParentSignerAuthorised(evidence.pointer, evidence.target);
  const callerPolicy = evidence.pointer?.parentAuthorisedSignerSet?.materialIndependentlyAuthenticated === true;
  if (evidence.discovery === "index_child" && !parentAuthenticated && !callerPolicy) {
    checks.push({
      id: "aptitude.trust.signer.untrusted_parent",
      category: "profile",
      status: "fail",
      severity: "critical",
      message: "An index child signer is not authorised through an unauthenticated parent pointer and no explicit caller policy was supplied.",
      evidence: { parentSource: evidence.pointer?.parentSource, parentSignature: evidence.pointer?.parentSignature?.integrity },
    });
    return {
      outcome: "fail",
      detail: "The child signer set is not trusted delegation because the parent pointer is not authenticated.",
      authority: "not_established",
      evidence: { signer, materialSource: set.materialSource },
    };
  }
  const authority = parentAuthenticated
    ? "caller_authenticated_parent" as const
    : set.materialIndependentlyAuthenticated
      ? (evidence.discovery === "index_child" ? "caller_policy" as const : "caller_authenticated_set" as const)
      : "pilot_bootstrap_only" as const;
  if (authority === "pilot_bootstrap_only" && ojaPublication.outcome === "mismatch") {
    return {
      outcome: "fail",
      detail: "The signer matches the OJA signer set, but the captured OJA publication no longer matches the pinned hash; changed OJA data is not accepted until it is reviewed and re-pinned.",
      authority: "not_established",
      evidence: { signer, materialSource: set.materialSource, ojaPublication },
    };
  }
  const ojaSha256 = ojaPublication.observedSha256 ?? ojaPublication.pinnedSha256;
  const setSha256 = set.publicationSha256?.toLowerCase();
  const setMatchesOja = setSha256 && ojaSha256 ? setSha256 === ojaSha256 : null;
  if (authority === "pilot_bootstrap_only" && setMatchesOja === false) {
    return {
      outcome: "fail",
      detail: "The signer matches an OJA signer set, but that set was taken from a different OJA publication than the one assessed; a set from another OJA version is not accepted.",
      authority: "not_established",
      evidence: { signer, materialSource: set.materialSource, setPublicationSha256: setSha256, ojaPublicationSha256: ojaSha256 },
    };
  }
  if (authority === "pilot_bootstrap_only") {
    checks.push({
      id: "aptitude.trust.signer.bootstrap_only",
      category: "profile",
      status: "pass",
      severity: "warning",
      message: "The signer matches the configured OJA signer set. This authorises the list under the pilot bootstrap assumption only; it does not authenticate OJA.",
      evidence: { signer, materialSource: set.materialSource, origin: set.origin, setPublicationSha256: setSha256 ?? null, ojaPublicationSha256: ojaSha256 ?? null, setMatchesOja },
    });
  }
  return {
    outcome: "pass",
    detail: authority === "pilot_bootstrap_only"
      ? "The list signer matches the configured scoped OJA set, accepted only under the unsigned-OJA pilot assumption."
      : authority === "caller_authenticated_parent"
        ? "The list signer matches a set delegated through an authenticated parent pointer."
        : authority === "caller_policy"
          ? "The list signer matches a set explicitly authorised by the caller for this child."
          : "The list signer matches an explicitly caller-authenticated scoped set.",
    authority,
    evidence: {
      signer,
      materialSource: set.materialSource,
      origin: set.origin,
      materialIndependentlyAuthenticated: set.materialIndependentlyAuthenticated,
      parentAuthenticated,
      ojaAuthenticated: false,
    },
  };
}

export interface OjaPublicationComparison {
  outcome: "match" | "mismatch" | "no_capture" | "no_pin" | "not_supplied";
  pinnedSha256?: string;
  observedSha256?: string;
  detail: string;
}

/**
 * Detect a change to the unsigned OJA publication: the hash of the publication
 * captured now against the hash the caller pinned. A match shows the input is
 * unchanged; it does not authenticate OJA.
 */
function compareOjaPublication(oja: OjaBootstrapEvidence): OjaPublicationComparison {
  const pinnedSha256 = oja.publicationSha256?.toLowerCase();
  const observedSha256 = oja.publicationBase64 === undefined ? undefined : sha256Hex(Buffer.from(oja.publicationBase64, "base64"));
  if (pinnedSha256 && observedSha256) {
    return pinnedSha256 === observedSha256
      ? { outcome: "match", pinnedSha256, observedSha256, detail: "The captured OJA publication matches the pinned hash, so it is unchanged since it was pinned. This detects change only; it does not authenticate OJA." }
      : { outcome: "mismatch", pinnedSha256, observedSha256, detail: "The captured OJA publication does not match the pinned hash: OJA changed since it was pinned, and its locations and signer sets are not accepted silently." };
  }
  if (pinnedSha256) {
    return { outcome: "no_capture", pinnedSha256, detail: "A pinned OJA publication hash was supplied without a current capture, so a change to OJA cannot be detected." };
  }
  if (observedSha256) {
    return { outcome: "no_pin", observedSha256, detail: "An OJA publication capture was supplied without a pinned hash, so a change to OJA cannot be detected; its hash is recorded." };
  }
  return { outcome: "not_supplied", detail: "Neither a pinned OJA publication hash nor a capture was supplied, so a change to OJA cannot be detected." };
}

function assessPointerConsistency(
  evidence: AptitudeTrustContextEvidence,
  checks: CheckResult[],
): TrustAxis {
  if (evidence.discovery === "direct") {
    return {
      outcome: "not_applicable",
      detail: "Pointer consistency is not applicable to a directly supplied artifact; no parent index row exists.",
      authority: "not_applicable",
    };
  }
  const pointer = evidence.pointer;
  if (!pointer || pointer.discovery !== "index_child") {
    return {
      outcome: "fail",
      detail: "The artifact was discovered as an index child, but no parent pointer evidence was supplied.",
      authority: "not_established",
      evidence: { missingInput: "parent index pointer" },
    };
  }
  const declared = pointer.declaredScope ?? {};
  const mismatches: string[] = [];
  if (pointer.locationMatchesParent !== true) mismatches.push("pointer location/redirect consistency");
  if (pointer.parentTypeMatchesRequest === false) mismatches.push("pointer type qualifier");
  if (declared.profileId !== undefined && declared.profileId !== evidence.target.profileId) mismatches.push("pointer profile");
  if (declared.requestedLoteType !== undefined && declared.requestedLoteType !== evidence.target.requestedLoteType) mismatches.push("pointer requested type");
  if (declared.territory !== undefined && declared.territory !== evidence.target.territory) mismatches.push("pointer territory");
  const parentSignatureValid = pointer.parentSignature?.integrity === "valid"
    && pointerParentSignerAuthorised(pointer, evidence.target);
  if (!parentSignatureValid) checks.push({
    id: "aptitude.trust.pointer.parent_signature",
    category: "signature",
    status: pointer.parentSignature?.integrity === "invalid" ? "fail" : "not_checked",
    severity: pointer.parentSignature?.integrity === "invalid" ? "critical" : "warning",
    message: "The parent index pointer is not backed by a valid signature in the supplied evidence.",
    evidence: { parentSource: pointer.parentSource, integrity: pointer.parentSignature?.integrity ?? "missing" },
  });
  if (mismatches.length > 0) {
    return {
      outcome: "fail",
      detail: `Pointer consistency fails for: ${mismatches.join(", ")}.`,
      authority: "not_established",
      evidence: { mismatches, parentSource: pointer.parentSource },
    };
  }
  if (!parentSignatureValid) {
    return {
      outcome: "fail",
      detail: "The child pointer is internally consistent, but an untrusted parent is not trusted delegation.",
      authority: "not_established",
      evidence: { parentSignature: pointer.parentSignature?.integrity ?? "missing", parentSource: pointer.parentSource },
    };
  }
  return {
    outcome: "pass",
    detail: "The child location, type and territory match the authenticated parent pointer.",
    authority: "caller_authenticated_parent",
    evidence: { parentSource: pointer.parentSource, declaredScope: declared },
  };
}

function assessRuntimeAcceptance(runtime: RuntimeAcceptanceEvidence | undefined): TrustAxis {
  if (!runtime || runtime.outcome === "not_checked") {
    return {
      outcome: "not_checked",
      detail: "Runtime freshness/acceptance was not evaluated; no runtime evidence was supplied.",
      authority: "not_established",
      evidence: runtime ? { runtime, sourceStatus: runtime.sourceStatus } : undefined,
    };
  }
  if (runtime.outcome === "refused") {
    return {
      outcome: "fail",
      detail: `Pilot runtime use was refused${runtime.reason ? `: ${runtime.reason}` : "."} Source-defined authentication status remains separately reported and is not rewritten by this refusal.`,
      authority: "not_established",
      evidence: { runtime, sourceStatus: runtime.sourceStatus },
    };
  }
  return {
    outcome: "pass",
    detail: "The supplied runtime evidence accepts the current list under the pilot policy. Authentication status remains a separate axis.",
    authority: "pilot_bootstrap_only",
    evidence: { runtime, sourceStatus: runtime.sourceStatus },
  };
}

function assessServiceEligibility(service: ServiceEligibilityEvidence | undefined): TrustAxis {
  if (!service) {
    return {
      outcome: "not_checked",
      detail: "Service eligibility was not evaluated; no exact service evidence was supplied.",
      authority: "not_established",
      evidence: { missingInput: "service type/status evidence" },
    };
  }
  const evaluated = service.evaluatedAt ? Date.parse(service.evaluatedAt) : Number.NaN;
  if (!Number.isFinite(evaluated)) {
    return {
      outcome: "not_checked",
      detail: "Service eligibility requires a valid evaluatedAt time before status, StatusStartingTime or withdrawal can be judged.",
      authority: "not_established",
      evidence: { service, missingInput: "service.evaluatedAt" },
    };
  }
  if (service.status === undefined) {
    return {
      outcome: "not_checked",
      detail: "The service status is absent; current eligibility is not assumed.",
      authority: "not_established",
      evidence: { service },
    };
  }
  if (!ALLOWED_CURRENT_SERVICE_STATUS.test(service.status.trim())) {
    return {
      outcome: "fail",
      detail: `The service status is not an allowed current status at evaluation time (${service.status}).`,
      authority: "not_established",
      evidence: { service },
    };
  }
  const starting = service.statusStartingTime ? Date.parse(service.statusStartingTime) : undefined;
  if (service.statusStartingTime !== undefined && (!starting || Number.isNaN(starting))) {
    return {
      outcome: "fail",
      detail: `The service StatusStartingTime is unparseable (${service.statusStartingTime}).`,
      authority: "not_established",
      evidence: { service },
    };
  }
  if (starting !== undefined && starting > evaluated) {
    return {
      outcome: "fail",
      detail: `The service status starts at ${service.statusStartingTime}, after the evaluation time ${service.evaluatedAt}.`,
      authority: "not_established",
      evidence: { service },
    };
  }
  const withdrawn = service.withdrawnAt ? Date.parse(service.withdrawnAt) : undefined;
  if (service.withdrawnAt !== undefined && (!withdrawn || Number.isNaN(withdrawn))) {
    return {
      outcome: "fail",
      detail: `The service withdrawal time is unparseable (${service.withdrawnAt}).`,
      authority: "not_established",
      evidence: { service },
    };
  }
  if (withdrawn !== undefined && evaluated >= withdrawn) {
    return {
      outcome: "fail",
      detail: `The service was withdrawn at ${service.withdrawnAt}, at or before the evaluation time ${service.evaluatedAt}.`,
      authority: "not_established",
      evidence: { service },
    };
  }
  if (service.serviceTypeRole === "eaa") {
    return {
      outcome: "fail",
      detail: "The service is EAA, not EAA/Q. A generic EAA service does not establish a QEAA role.",
      authority: "not_established",
      evidence: { service, caPathImposedOnDirectIdentity: false },
    };
  }
  if (service.serviceTypeRole === "eaa_q") {
    return {
      outcome: "pass",
      detail: "The exact service evidence is EAA/Q and current at evaluation time; qualification still requires the credential and institutional axes.",
      authority: "pilot_bootstrap_only",
      evidence: { service, directIdentityMatched: service.directIdentityMatched ?? null },
    };
  }
  return {
    outcome: "warn",
    detail: "The supplied service type is neither EAA nor EAA/Q; no QEAA eligibility is inferred.",
    authority: "not_established",
    evidence: { service },
  };
}

function assessRoleSeparation(
  evidence: AptitudeTrustContextEvidence,
  listSigner: SignerIdentity | undefined,
  serviceIdentity: SignerIdentity | undefined,
): TrustAxis {
  if (listSigner && serviceIdentity && signerIdentitiesEqual(listSigner, serviceIdentity)) {
    return {
      outcome: "fail",
      detail: "The same identity was supplied as both list signer and service identity; those roles must not be collapsed.",
      authority: "not_established",
      evidence: { subject: listSigner.subject },
    };
  }
  if (evidence.service?.certificatePathDomain === "issuing_ca" && !evidence.service.directIdentityMatched) {
    return {
      outcome: "warn",
      detail: "Issuing-CA path evidence is present without a direct service-identity match; the two matching modes stay separate.",
      authority: "not_established",
      evidence: { service: evidence.service },
    };
  }
  return {
    outcome: "pass",
    detail: "Root signer, list signer and service identity evidence remain distinct in the supplied context.",
    authority: "not_applicable",
  };
}

function assertionOutcome(outcome: "valid" | "invalid" | "not_checked"): TrustAxisOutcome {
  return outcome === "valid" ? "pass" : outcome === "invalid" ? "fail" : "not_checked";
}

function callerAssertion(
  assertion: CallerEvidenceAssertion | undefined,
  label: string,
): { outcome: "valid" | "invalid" | "not_checked"; source: "caller_supplied" | "inspector_not_implemented"; detail: string } {
  if (!assertion) {
    return {
      outcome: "not_checked",
      source: "inspector_not_implemented",
      detail: `Inspector-side ${label} is not implemented; no caller-supplied assertion was provided.`,
    };
  }
  return {
    outcome: assertion.outcome,
    source: "caller_supplied",
    detail: `Caller-supplied ${label} evidence: ${assertion.outcome}${assertion.detail ? ` (${assertion.detail})` : ""}. This is supplied evidence, not Inspector-verified cryptography.`,
  };
}

/** Exact match between two signer identities within the same evidence kind. */
export function signerIdentitiesEqual(left: SignerIdentity, right: SignerIdentity): boolean {
  if (left.role !== right.role) return false;
  if (left.certificateFingerprintSha256 || right.certificateFingerprintSha256) {
    return Boolean(left.certificateFingerprintSha256 && right.certificateFingerprintSha256
      && left.certificateFingerprintSha256.toLowerCase() === right.certificateFingerprintSha256.toLowerCase());
  }
  if (left.publicKeySha256 || right.publicKeySha256) {
    return Boolean(left.publicKeySha256 && right.publicKeySha256
      && left.publicKeySha256.toLowerCase() === right.publicKeySha256.toLowerCase());
  }
  return normalizeSubject(left.subject) === normalizeSubject(right.subject);
}

function pointerParentSignerAuthorised(
  pointer: PointerContextEvidence,
  target: ArtifactScope,
): boolean {
  const set = pointer.parentAuthorisedSignerSet;
  const signer = pointer.parentSignature?.signer;
  if (!set || set.role !== "pointer_parent" || !signer || signer.role !== "pointer_parent") return false;
  if (set.scope.profileId !== target.profileId
    || set.scope.requestedLoteType !== target.requestedLoteType
    || set.scope.territory !== target.territory) return false;
  return set.signers.some((candidate) => signerIdentitiesEqual(candidate, signer));
}

function scopeMatches(left: ArtifactScope, right: ArtifactScope): boolean {
  return left.profileId === right.profileId
    && left.requestedLoteType === right.requestedLoteType
    && left.territory === right.territory
    && left.source === right.source;
}

/**
 * Match a certificate actor to a registered entity using only an exact subject
 * DN or an exact public-key digest of the same actor role. Display names are
 * not compared fuzzily, and an issuer identity never stands in for an
 * end-entity identity.
 */
export function matchActorIdentity(
  certificate: TrustActorCertificate,
  entity: RegisteredEntityIdentity,
): ActorIdentityMatch {
  if (certificate.role !== entity.role) {
    return {
      outcome: "unresolved",
      certificateRole: certificate.role,
      entityRole: entity.role,
      sourceGap: "actor-role mapping is not defined by the pinned pilot text; a relying-party leaf cannot stand in for an access-certificate provider or list operator",
      detail: `The certificate identifies a ${certificate.role} while the list entity identifies a ${entity.role}.`,
    };
  }
  if (certificate.publicKeySha256 && entity.publicKeySha256
    && certificate.publicKeySha256.toLowerCase() === entity.publicKeySha256.toLowerCase()) {
    return {
      outcome: "matched",
      matchedBy: "public_key_exact",
      certificateRole: certificate.role,
      entityRole: entity.role,
      detail: "The certificate public-key digest exactly equals the registered entity's public-key digest for the same actor role.",
    };
  }
  const subjects = entity.subjects ?? [];
  if (subjects.some((subject) => normalizeSubject(subject) === normalizeSubject(certificate.subject))) {
    return {
      outcome: "matched",
      matchedBy: "subject_exact",
      certificateRole: certificate.role,
      entityRole: entity.role,
      detail: "The certificate subject DN exactly equals a registered subject DN for the same actor role.",
    };
  }
  return {
    outcome: "unresolved",
    certificateRole: certificate.role,
    entityRole: entity.role,
    sourceGap: "the pinned pilot text does not define a mapping from a full X.509 subject DN or qcStatements to a multilingual organization name",
    detail: "No exact subject-DN or public-key equality was established; a fuzzy name match was not attempted.",
  };
}

/**
 * Multiple anchors are equivalent only when every anchor has the same actor
 * role, exact subject DN and exact public-key digest. An SKI or name alone is
 * selection evidence, not proof of equivalence.
 */
export function assessAnchorEquivalence(anchors: readonly TrustActorCertificate[]): AnchorEquivalence {
  const subjects = [...new Set(anchors.map((anchor) => normalizeSubject(anchor.subject)))];
  const publicKeys = [...new Set(anchors.map((anchor) => anchor.publicKeySha256?.toLowerCase()).filter((value): value is string => Boolean(value)))];
  if (anchors.length === 0) {
    return { outcome: "not_checked", detail: "No anchor certificates were supplied.", anchorCount: 0, subjects, publicKeySha256: publicKeys };
  }
  if (anchors.some((anchor) => !anchor.publicKeySha256)) {
    return {
      outcome: "not_checked",
      detail: "At least one anchor lacks a public-key digest, so subject/key equivalence cannot be proven.",
      anchorCount: anchors.length,
      subjects,
      publicKeySha256: publicKeys,
    };
  }
  const roles = new Set(anchors.map((anchor) => anchor.role));
  if (roles.size > 1 || subjects.length > 1 || publicKeys.length > 1) {
    return {
      outcome: "conflict",
      detail: "Purported equivalent anchors differ by actor role, subject DN or public key; SKI/name similarity alone is not equivalence.",
      anchorCount: anchors.length,
      subjects,
      publicKeySha256: publicKeys,
    };
  }
  return {
    outcome: "equivalent",
    detail: "Every supplied anchor has the same actor role, exact subject DN and exact public-key digest.",
    anchorCount: anchors.length,
    subjects,
    publicKeySha256: publicKeys,
  };
}

function routeQeaa(profileId: AptitudePr135ProfileId, request: QeaaRouteRequest, checks: CheckResult[]): QeaaRouteResult {
  const { indexKind, requestedTerritory, entries } = request;
  if (!entries) {
    checks.push({
      id: indexKind === "aptitude" ? "aptitude.dispatch.qeaa.pointer" : "we_build.dispatch.qeaa.service_evidence",
      category: "profile",
      status: "not_checked",
      severity: "warning",
      message: indexKind === "aptitude"
        ? "QEAA dispatch was requested, but no index entries were supplied and the assessed artifact is not an index with pointers."
        : "QEAA dispatch over a WE BUILD mixed index needs caller-supplied entries with exact EAA/EAA-Q service evidence.",
      evidence: { requestedTerritory },
    });
    return { indexKind, requestedTerritory, entriesSource: "not_available", route: "none", loteFallback: "not_attempted", qeaaEstablished: false };
  }
  const dispatch = dispatchQeaaRoute({ profileId, indexKind, requestedTerritory, entries });
  checks.push(...dispatch.checks);
  return {
    indexKind,
    requestedTerritory,
    entriesSource: request.entriesSource ?? "caller_supplied",
    route: dispatch.route,
    selectedLocation: dispatch.selected?.location,
    signerScope: dispatch.signerScope,
    loteFallback: dispatch.loteFallback,
    qeaaEstablished: dispatch.qeaaEstablished,
  };
}

/**
 * Select the QEAA trust route. APTITUDE uses only the XML LOTL/TL pointer
 * selected by emulated territory and XML MIME qualifier; there is no QEAA JSON
 * LoTE fallback. A WE BUILD EUgeneric declaration does not prove a QEAA role,
 * so the actual EAA/EAA-Q service evidence is required.
 */
export function dispatchQeaaRoute(input: QeaaDispatchInput): QeaaDispatchAssessment {
  const checks: CheckResult[] = [];
  if (input.indexKind === "aptitude") {
    const candidates = input.entries.filter((entry) => (
      entry.territory === input.requestedTerritory && isXmlMimeType(entry.mimeType)
    ));
    if (candidates.length === 0) {
      checks.push({
        id: "aptitude.dispatch.qeaa.pointer",
        category: "profile",
        status: "fail",
        severity: "error",
        message: "No XML LOTL/TL pointer matches the requested emulated territory and XML MIME qualifier. A JSON LoTE fallback is refused.",
        evidence: {
          requestedTerritory: input.requestedTerritory,
          entries: input.entries.map((entry) => ({ location: entry.location, territory: entry.territory ?? null, mimeType: entry.mimeType ?? null })),
        },
      });
      return { route: "none", loteFallback: "refused", qeaaEstablished: false, checks };
    }
    if (candidates.length > 1) {
      checks.push({
        id: "aptitude.dispatch.qeaa.pointer",
        category: "profile",
        status: "inconclusive",
        severity: "warning",
        message: "More than one XML TL pointer matches the requested territory and MIME qualifier.",
        evidence: { locations: candidates.map((entry) => entry.location) },
      });
      return { route: "none", loteFallback: "refused", qeaaEstablished: false, checks };
    }
    const selected = candidates[0];
    checks.push({
      id: "aptitude.dispatch.qeaa.pointer",
      category: "profile",
      status: selected.authenticatedParent ? "pass" : "not_checked",
      severity: selected.authenticatedParent ? "info" : "warning",
      message: selected.authenticatedParent
        ? "The QEAA route selects the XML TL pointer by emulated territory and XML MIME qualifier; its signer set is scoped to this route."
        : "The XML TL pointer matches the requested territory and MIME qualifier, but its parent index is not authenticated.",
      evidence: { location: selected.location, territory: selected.territory, mimeType: selected.mimeType, signerCount: selected.signers?.length ?? 0 },
    });
    return {
      route: "aptitude_lotl_tl",
      selected,
      signerScope: {
        profileId: input.profileId,
        requestedLoteType: QEAA_SERVICE_TYPE,
        territory: input.requestedTerritory,
        source: selected.location,
      },
      loteFallback: "refused",
      qeaaEstablished: false,
      checks,
    };
  }

  const qeaaServices = input.entries.flatMap((entry) => (entry.services ?? []).map((service) => ({ entry, service })));
  const eligible = qeaaServices.filter(({ service }) => service.serviceTypeRole === "eaa_q" && service.serviceTypeIdentifier === QEAA_SERVICE_TYPE);
  const genericOnly = input.entries.some((entry) => entry.declaredEuGeneric) && qeaaServices.length === 0;
  checks.push({
    id: "we_build.dispatch.qeaa.service_evidence",
    category: "profile",
    status: eligible.length > 0 ? "pass" : genericOnly ? "fail" : "not_checked",
    severity: eligible.length > 0 ? "info" : genericOnly ? "error" : "warning",
    message: eligible.length > 0
      ? "The WE BUILD mixed index exposes exact EAA/Q service evidence; the route uses that evidence, not the generic declaration."
      : genericOnly
        ? "A generic EUgeneric declaration alone does not prove a QEAA role; no EAA/Q service evidence was supplied."
        : "No exact EAA/Q service evidence was supplied for the WE BUILD mixed index.",
    evidence: {
      genericDeclarations: input.entries.filter((entry) => entry.declaredEuGeneric).map((entry) => entry.location),
      eaaServiceCount: qeaaServices.filter(({ service }) => service.serviceTypeRole === "eaa").length,
      eaaQServiceCount: eligible.length,
    },
  });
  return {
    route: eligible.length > 0 ? "we_build_service_evidence" : "none",
    selected: eligible[0]?.entry,
    loteFallback: "not_attempted",
    qeaaEstablished: eligible.length > 0,
    checks,
  };
}

export function assessPivotPolicy(input: {
  lotePivotRequested?: boolean;
  lotlArchivedPivotRequested?: boolean;
  archivedUsedAsCurrent?: boolean;
} = {}): PivotPolicyAssessment {
  const checks: CheckResult[] = [];
  checks.push({
    id: "aptitude.pivot.lote.disabled",
    category: "profile",
    status: input.lotePivotRequested ? "fail" : "pass",
    severity: input.lotePivotRequested ? "error" : "info",
    message: input.lotePivotRequested
      ? "LoTE pivot processing is disabled under the selected pilot profile."
      : "LoTE pivot processing is disabled and was not attempted.",
    evidence: { lotePivots: "disabled" },
  });
  checks.push({
    id: "aptitude.pivot.lotl.archived",
    category: "profile",
    status: input.archivedUsedAsCurrent ? "fail" : "pass",
    severity: input.archivedUsedAsCurrent ? "error" : "info",
    message: input.archivedUsedAsCurrent
      ? "An archived LOTL pivot cannot substitute for a runtime-current list or operational service."
      : "LOTL archived pivots remain available for signer/location continuity and stay outside current-list freshness checks.",
    evidence: { lotlArchivedPivots: "enabled", archivedCanSubstituteCurrent: false, requested: Boolean(input.lotlArchivedPivotRequested) },
  });
  return {
    lotePivots: "disabled",
    lotlArchivedPivots: "enabled",
    archivedCanSubstituteCurrent: false,
    checks,
  };
}

export function isEuRegisteredProviderListType(value: string | undefined): boolean {
  return typeof value === "string" && value.startsWith(EU_REGISTERED_LOTE_TYPE_PREFIX);
}

export function classifyEaaTypeRoute(value: string | undefined): EaaTypeRoute {
  if (value === APTITUDE_EAA_LOTE_TYPE) return "aptitude_eaa_non_qualified";
  if (isEuRegisteredProviderListType(value)) return "eu_provider_list";
  return "unknown";
}

function isXmlMimeType(value: string | undefined): boolean {
  if (!value) return false;
  return XML_MIME_TYPES[value.split(";")[0].trim().toLowerCase()] === true;
}

function normalizeSubject(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}
