import { sha256Hex } from "../certs.js";
import { parseCompactJades } from "../json/jades.js";
import type { AptitudePr135ProfileId, CheckResult } from "../types.js";
import { parseXml } from "../xml/parse.js";

/**
 * Bounded runtime freshness/rollback evidence for the APTITUDE pilot.
 *
 * The Inspector does not become a persistent trust cache. A caller supplies
 * the evaluation time, its prior accepted state and this transition's refresh
 * and state-commit outcome. `assessAptitudeRuntimeTransition` is pure and uses
 * no module-global state; `applyAptitudeRuntimeTransition` is the optional
 * persistence seam and commits through a caller-owned store only.
 */

export type RuntimeDigestSource = "jws_payload_octets" | "validated_xml_reference" | "unsupported";

export interface RuntimeDigest {
  source: RuntimeDigestSource;
  algorithm: "sha256";
  /** Lowercase hexadecimal digest of the exact signed content octets when available. */
  value?: string;
  limitation?: string;
  reference?: {
    uri?: string;
    transforms: string[];
    canonicalization?: string;
    digestAlgorithm?: string;
    cryptographicallyValidated: boolean;
  };
}

export interface RuntimeListIdentity {
  /** Logical list identity, preserved across authenticated location updates. */
  logicalListId: string;
  profileId?: AptitudePr135ProfileId;
  listType: string;
  territory?: string;
  requestedType?: string;
}

export interface RuntimeEvidenceProvenance {
  source: string;
  origin: string;
  observedBy: "caller_supplied" | "integration_harness";
  observedAt: string;
}

export interface RuntimeAcceptedState {
  identity: RuntimeListIdentity;
  sequence: number;
  signedContentDigest: RuntimeDigest;
  acceptedAt: string;
  location: string;
  nextUpdate?: string;
  stateVersion?: number;
}

export interface AptitudeRuntimeCandidate {
  artifactLocation: string;
  artifactSha256?: string;
  identity: RuntimeListIdentity;
  role: "current_lote" | "current_lotl" | "current_tl" | "archived_lotl_pivot";
  sequence: number;
  signedContentDigest?: RuntimeDigest;
  listIssueDateTime?: string;
  nextUpdate?: string;
  authenticationOutcome?: string;
  membership?: "current" | "removed" | "withdrawn";
  historyEntitlement?: {
    authenticated: boolean;
    establishesEligibility: boolean;
    source?: string;
  };
  provenance: RuntimeEvidenceProvenance;
}

export interface RuntimeRefreshEvidence {
  attempted: boolean;
  outcome: "success" | "failure" | "not_attempted";
  completedAt?: string;
  detail?: string;
}

export interface RuntimeStateCommitEvidence {
  attempted: boolean;
  outcome: "committed" | "failed" | "not_attempted";
  detail?: string;
  acceptedState?: RuntimeAcceptedState;
}

export interface AptitudeRuntimeEvidence {
  evaluationTime: string;
  lastSuccessfulRetrieval?: string;
  accepted?: RuntimeAcceptedState;
  candidate: AptitudeRuntimeCandidate;
  refresh: RuntimeRefreshEvidence;
  stateCommit?: RuntimeStateCommitEvidence;
  provenance: RuntimeEvidenceProvenance;
  pivotPolicy?: {
    lotePivots: "disabled";
    lotlArchivedPivots: "enabled";
  };
}

export type RuntimeTransitionStatus = "accepted" | "refused" | "not_checked" | "not_applicable";
export type RollbackOutcome =
  | "no_prior_state"
  | "new_sequence"
  | "unchanged_same_sequence"
  | "rejected_lower_sequence"
  | "rejected_same_sequence_different_content"
  | "rejected_scope_mismatch"
  | "comparison_unsupported";

export interface AptitudeRuntimeAssessment {
  status: RuntimeTransitionStatus;
  subStatus?: string;
  checks: CheckResult[];
  refresh: {
    required: boolean;
    reasons: string[];
    attempted: boolean;
    outcome: RuntimeRefreshEvidence["outcome"];
    nextDueAt?: string;
    detail: string;
  };
  freshness: {
    evaluationTime: string;
    candidateCurrentAtEvaluation: boolean;
    overdue: boolean;
    notYetValid: boolean;
    listIssueDateTime?: string;
    nextUpdate?: string;
  };
  rollback: {
    outcome: RollbackOutcome;
    detail: string;
    acceptedSequence?: number;
    candidateSequence: number;
    candidateDigest?: string;
    acceptedDigest?: string;
  };
  stateCommit: {
    outcome: "committed" | "failed" | "not_attempted" | "not_required";
    acceptedStateUpdated: boolean;
    detail: string;
    acceptedSequence?: number;
    acceptedDigest?: string;
  };
  membership: {
    state: "current" | "removed" | "withdrawn";
    historicalEligibility: boolean;
    detail: string;
  };
  authentication: {
    preservedOutcome?: string;
    source: "caller_supplied";
    independent: false;
  };
  scope: RuntimeListIdentity;
  scopeKey: string;
  operational: boolean;
  ambiguities: Array<{ code: string; detail: string }>;
  limitations: string[];
  evidenceProvenance: RuntimeEvidenceProvenance;
}

export interface RuntimeStateStore {
  read(scopeKey: string): Promise<{ accepted?: RuntimeAcceptedState; version: number }>;
  commit(
    scopeKey: string,
    next: RuntimeAcceptedState,
    expectedVersion: number,
  ): Promise<{ outcome: "committed" | "conflict" | "failed"; version?: number; detail?: string }>;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const ENVELOPED_TRANSFORM = "http://www.w3.org/2000/09/xmldsig#enveloped-signature";
const EXCLUSIVE_C14N = "http://www.w3.org/2001/10/xml-exc-c14n#";
const SHA256_ALGORITHMS: Record<string, true> = {
  "http://www.w3.org/2001/04/xmlenc#sha256": true,
  "http://www.w3.org/2001/04/xmldsig-more#sha256": true,
};

/** Stable scope key: logical list profile/type/territory/requested type, never the location. */
export function runtimeScopeKey(identity: RuntimeListIdentity): string {
  return [
    identity.profileId ?? "no-profile",
    identity.listType,
    identity.territory ?? "no-territory",
    identity.requestedType ?? "no-requested-type",
    identity.logicalListId,
  ].join("\u0000");
}

/**
 * SHA-256 of the exact JWS payload octets. The compact token and any
 * pretty-printed JSON representation are not hashed. A re-signature with an
 * identical payload therefore has the same digest.
 */
export function lotePayloadDigest(compactJws: string): RuntimeDigest {
  const parsed = parseCompactJades(compactJws);
  if (parsed.detachedPayload) {
    return { source: "unsupported", algorithm: "sha256", limitation: "A detached JWS payload has no supplied payload octets to hash." };
  }
  if (!parsed.payloadBytes) {
    return { source: "unsupported", algorithm: "sha256", limitation: "The compact JWS payload octets could not be recovered." };
  }
  return { source: "jws_payload_octets", algorithm: "sha256", value: sha256Hex(parsed.payloadBytes) };
}

/**
 * Read the signed-content digest from a xmldsig Reference only when that
 * reference uses the exact enveloped + exclusive-c14n transform sequence,
 * declares SHA-256, and the caller states that the reference was
 * cryptographically validated (for example by xmlsec1). This never strips
 * ds:Signature with string replacement and never hashes a separately
 * reserialized document.
 */
export function deriveXmlSignedContentDigest(
  xml: string,
  options: { referenceCryptographicallyValidated: boolean },
): RuntimeDigest {
  const parsed = parseXml(xml);
  const document = parsed.document;
  if (!document || parsed.errors.length > 0) {
    return { source: "unsupported", algorithm: "sha256", limitation: "The XML document could not be parsed for a signed-content reference." };
  }
  const signatures = Array.from(document.getElementsByTagNameNS("http://www.w3.org/2000/09/xmldsig#", "Signature"));
  const signature = signatures[0];
  if (!signature) {
    return { source: "unsupported", algorithm: "sha256", limitation: "No XMLDSig Signature is present." };
  }
  const signedInfo = directChild(signature, "SignedInfo");
  const rootId = document.documentElement.getAttribute("Id") ?? document.documentElement.getAttribute("ID") ?? document.documentElement.getAttribute("id");
  const reference = signedInfo
    ? directChildren(signedInfo, "Reference").find((candidate) => {
      const uri = candidate.getAttribute("URI") ?? "";
      return uri === "" || (rootId !== null && uri === `#${rootId}`);
    })
    : undefined;
  if (!reference) {
    return { source: "unsupported", algorithm: "sha256", limitation: "No whole-document XMLDSig Reference covers the assessed root." };
  }
  const transforms = reference.getElementsByTagNameNS("http://www.w3.org/2000/09/xmldsig#", "Transform");
  const transformAlgorithms = Array.from(transforms).map((transform) => transform.getAttribute("Algorithm") ?? "");
  const canonicalization = directChild(signedInfo!, "CanonicalizationMethod")?.getAttribute("Algorithm") ?? undefined;
  const digestMethod = directChild(reference, "DigestMethod")?.getAttribute("Algorithm") ?? undefined;
  const digestValue = directChild(reference, "DigestValue")?.textContent?.replace(/\s+/g, "") ?? undefined;
  const supportedTransforms = transformAlgorithms.length === 2
    && transformAlgorithms[0] === ENVELOPED_TRANSFORM
    && transformAlgorithms[1] === EXCLUSIVE_C14N;
  const referenceEvidence = {
    uri: reference.getAttribute("URI") ?? undefined,
    transforms: transformAlgorithms,
    canonicalization,
    digestAlgorithm: digestMethod,
    cryptographicallyValidated: options.referenceCryptographicallyValidated,
  };
  if (!supportedTransforms) {
    return {
      source: "unsupported",
      algorithm: "sha256",
      limitation: "The reference transforms are not the supported enveloped-signature + exclusive-c14n sequence; no substitute digest was invented.",
      reference: referenceEvidence,
    };
  }
  if (!digestMethod || SHA256_ALGORITHMS[digestMethod] !== true) {
    return {
      source: "unsupported",
      algorithm: "sha256",
      limitation: "The reference DigestMethod is not a supported SHA-256 identifier.",
      reference: referenceEvidence,
    };
  }
  if (!options.referenceCryptographicallyValidated) {
    return {
      source: "unsupported",
      algorithm: "sha256",
      limitation: "The reference digest is not cryptographically validated; a declared DigestValue is not treated as a trusted signed-content digest.",
      reference: referenceEvidence,
    };
  }
  if (!digestValue) {
    return {
      source: "unsupported",
      algorithm: "sha256",
      limitation: "The supported reference has no non-empty DigestValue.",
      reference: referenceEvidence,
    };
  }
  const bytes = Buffer.from(digestValue, "base64");
  return {
    source: "validated_xml_reference",
    algorithm: "sha256",
    value: bytes.toString("hex"),
    reference: referenceEvidence,
  };
}

/**
 * Pure deterministic transition assessment. `now` is the evaluation clock.
 * `audited` holds the hashes of the artifact this result is attached to; the
 * evidence is refused when its candidate names different bytes.
 */
export function assessAptitudeRuntimeTransition(
  evidence: AptitudeRuntimeEvidence,
  now: Date = new Date(evidence.evaluationTime),
  options: { deferStateCommit?: boolean; audited?: { sha256?: string; payloadSha256?: string } } = {},
): AptitudeRuntimeAssessment {
  const checks: CheckResult[] = [];
  const add = (id: string, status: CheckResult["status"], severity: CheckResult["severity"], message: string, detail?: unknown) => {
    checks.push({ id, category: "dates", status, severity, message, evidence: detail });
  };
  const scopeKey = runtimeScopeKey(evidence.candidate.identity);
  const evaluation = new Date(evidence.evaluationTime);
  if (Number.isNaN(evaluation.getTime()) || Number.isNaN(now.getTime())) {
    const result = baseAssessment(evidence, scopeKey, "refused", checks);
    result.subStatus = "RUNTIME_EVIDENCE_INVALID";
    add("aptitude.runtime.clock", "fail", "critical", "The evaluation time is not a valid date-time.", { evaluationTime: evidence.evaluationTime });
    return result;
  }
  const evaluationIso = evaluation.toISOString();

  const { audited } = options;
  if (audited) {
    const candidateSha = evidence.candidate.artifactSha256?.toLowerCase();
    const digest = evidence.candidate.signedContentDigest;
    const candidatePayload = digest?.source === "jws_payload_octets" ? digest.value?.toLowerCase() : undefined;
    const comparisons = [
      { field: "artifactSha256", evidence: candidateSha, audited: audited.sha256?.toLowerCase() },
      { field: "signedContentDigest", evidence: candidatePayload, audited: audited.payloadSha256?.toLowerCase() },
    ].filter((entry) => entry.evidence !== undefined && entry.audited !== undefined);
    const mismatches = comparisons.filter((entry) => entry.evidence !== entry.audited);
    if (mismatches.length > 0) {
      const result = baseAssessment(evidence, scopeKey, "refused", checks);
      result.subStatus = "RUNTIME_EVIDENCE_ARTIFACT_MISMATCH";
      add("aptitude.runtime.artifact_binding", "fail", "critical", "The runtime evidence names different bytes from the audited artifact, so it cannot accept them.", { mismatches });
      return result;
    }
    add(
      "aptitude.runtime.artifact_binding",
      comparisons.length > 0 ? "pass" : "not_checked",
      comparisons.length > 0 ? "info" : "warning",
      comparisons.length > 0
        ? "The runtime evidence names the audited bytes."
        : "The runtime evidence names the audited location but no artifact or payload digest, so it is bound by location only.",
      { matched: comparisons.map((entry) => entry.field) },
    );
  }

  if (evidence.candidate.role === "archived_lotl_pivot") {
    const result = baseAssessment(evidence, scopeKey, "not_applicable", checks);
    add(
      "aptitude.runtime.archived_pivot",
      "pass",
      "info",
      "An archived LOTL pivot is outside current-list freshness and high-water checks. It supports signer/location continuity and is not an operational current list.",
      { lotePivots: "disabled", lotlArchivedPivots: "enabled", archivedCanSubstituteCurrent: false },
    );
    return result;
  }

  const accepted = evidence.accepted;
  const refreshDecision = refreshDue(evidence, evaluation, accepted);
  add(
    "aptitude.runtime.refresh",
    refreshDecision.required
      ? evidence.refresh.outcome === "success" ? "pass" : evidence.refresh.outcome === "failure" ? "fail" : "not_checked"
      : "not_applicable",
    refreshDecision.required && evidence.refresh.outcome !== "success" ? "error" : "info",
    refreshDecision.detail,
    { reasons: refreshDecision.reasons, attempted: evidence.refresh.attempted, outcome: evidence.refresh.outcome, nextDueAt: refreshDecision.nextDueAt },
  );

  const result = baseAssessment(evidence, scopeKey, "refused", checks);
  result.refresh = {
    required: refreshDecision.required,
    reasons: refreshDecision.reasons,
    attempted: evidence.refresh.attempted,
    outcome: evidence.refresh.outcome,
    nextDueAt: refreshDecision.nextDueAt,
    detail: refreshDecision.detail,
  };

  if (refreshDecision.required && evidence.refresh.outcome !== "success") {
    result.subStatus = evidence.refresh.outcome === "failure" ? "REQUIRED_REFRESH_FAILED" : "REQUIRED_REFRESH_NOT_ATTEMPTED";
    add(
      "aptitude.runtime.refresh_required",
      "fail",
      "error",
      "Pilot runtime use is refused because a required refresh did not succeed, even if the cached signature was once valid.",
      { refresh: evidence.refresh, reasons: refreshDecision.reasons },
    );
    return result;
  }

  const issue = parseRuntimeDate(evidence.candidate.listIssueDateTime);
  const nextUpdate = parseRuntimeDate(evidence.candidate.nextUpdate);
  const missingOrInvalidDates = issue === undefined || nextUpdate === undefined;
  const notYetValid = Boolean(issue && issue.getTime() > evaluation.getTime());
  const overdue = Boolean(nextUpdate && nextUpdate.getTime() <= evaluation.getTime());
  result.freshness = {
    evaluationTime: evaluationIso,
    candidateCurrentAtEvaluation: !missingOrInvalidDates && !notYetValid && !overdue,
    overdue,
    notYetValid,
    listIssueDateTime: evidence.candidate.listIssueDateTime,
    nextUpdate: evidence.candidate.nextUpdate,
  };
  add(
    "aptitude.runtime.freshness",
    missingOrInvalidDates ? "not_checked" : notYetValid ? "fail" : overdue ? "fail" : "pass",
    missingOrInvalidDates || notYetValid || overdue ? "error" : "info",
    missingOrInvalidDates
      ? "The candidate ListIssueDateTime or NextUpdate is missing or unparseable, so freshness cannot be established and runtime use is refused."
      : notYetValid
        ? "The candidate list issue time is in the future relative to the evaluation time; the pilot rejects runtime use."
        : overdue
          ? "The candidate list is overdue relative to its NextUpdate; the pilot rejects runtime use."
          : "The candidate list is current at the evaluation time.",
    { evaluationTime: evaluationIso, listIssueDateTime: evidence.candidate.listIssueDateTime, nextUpdate: evidence.candidate.nextUpdate, notYetValid, overdue, missingOrInvalidDates },
  );
  if (missingOrInvalidDates) {
    result.subStatus = "LIST_DATETIME_MISSING_OR_INVALID";
    return result;
  }
  if (notYetValid) {
    result.subStatus = "LOTE_PROFILE_VIOLATION";
    result.ambiguities.push({
      code: "LOTE_PROFILE_VIOLATION_VS_LOTE_NOT_YET_VALID",
      detail: "The pinned draft rejects a future list issue time as LOTE_PROFILE_VIOLATION first and also lists LOTE_NOT_YET_VALID for the same condition. This implementation reports LOTE_PROFILE_VIOLATION as the primary sub-status and preserves notYetValid: true; LOTE_NOT_YET_VALID remains the documented alternate.",
    });
    result.checks.push({
      id: "aptitude.runtime.substatus_precedence",
      category: "dates",
      status: "inconclusive",
      severity: "warning",
      message: "The source draft offers two sub-statuses for the same future-issue condition; LOTE_PROFILE_VIOLATION is used here and the alternate is preserved in evidence.",
      evidence: { primary: "LOTE_PROFILE_VIOLATION", alternate: "LOTE_NOT_YET_VALID", cause: "future_list_issue_datetime" },
    });
    return result;
  }
  if (overdue) {
    result.subStatus = "LIST_OVERDUE";
    return result;
  }

  const membership = evidence.candidate.membership ?? "current";
  const historicalEligibility = Boolean(membership !== "current" && evidence.candidate.historyEntitlement?.authenticated && evidence.candidate.historyEntitlement.establishesEligibility);
  result.membership = {
    state: membership,
    historicalEligibility,
    detail: membership === "current"
      ? "The candidate is a current list."
      : historicalEligibility
        ? "The current membership was removed/withdrawn; authenticated history establishes an earlier eligibility, not a current operational list."
        : "The candidate was removed/withdrawn and no authenticated history establishes historical eligibility.",
  };
  add(
    "aptitude.runtime.membership",
    membership === "current" ? "pass" : historicalEligibility ? "warn" : "fail",
    membership === "current" ? "info" : historicalEligibility ? "warning" : "error",
    result.membership.detail,
    { membership, historyEntitlement: evidence.candidate.historyEntitlement },
  );
  if (membership !== "current") {
    result.subStatus = historicalEligibility ? "HISTORICAL_ENTITLEMENT_ONLY" : "LIST_WITHDRAWN";
    return result;
  }

  const rollback = assessRollback(evidence.candidate, accepted);
  result.rollback = rollback;
  add(
    "aptitude.runtime.rollback",
    rollback.outcome === "rejected_lower_sequence" || rollback.outcome === "rejected_same_sequence_different_content" || rollback.outcome === "comparison_unsupported"
      ? "fail"
      : "pass",
    rollback.outcome === "rejected_lower_sequence" || rollback.outcome === "rejected_same_sequence_different_content" ? "error" : rollback.outcome === "comparison_unsupported" ? "warning" : "info",
    rollback.detail,
    { acceptedSequence: rollback.acceptedSequence, candidateSequence: rollback.candidateSequence, candidateDigest: rollback.candidateDigest, acceptedDigest: rollback.acceptedDigest },
  );
  if (rollback.outcome === "rejected_scope_mismatch") {
    result.subStatus = "ACCEPTED_STATE_SCOPE_MISMATCH";
    return result;
  }
  if (rollback.outcome === "rejected_lower_sequence") {
    result.subStatus = "SEQUENCE_ROLLBACK";
    return result;
  }
  if (rollback.outcome === "rejected_same_sequence_different_content") {
    result.subStatus = "SEQUENCE_CONTENT_CONFLICT";
    return result;
  }
  if (rollback.outcome === "comparison_unsupported") {
    result.subStatus = "CONTENT_COMPARISON_UNSUPPORTED";
    return result;
  }

  if (options.deferStateCommit) {
    result.stateCommit = {
      outcome: "not_attempted",
      acceptedStateUpdated: false,
      detail: "Persistence is deferred to the caller-owned store and is committed before runtime success.",
    };
    result.status = "accepted";
    result.subStatus = rollback.outcome === "unchanged_same_sequence" ? "UNCHANGED_SAME_SEQUENCE" : "ACCEPTED";
    return result;
  }
  const commit = assessStateCommit(evidence.stateCommit, rollback.outcome, evidence.candidate);
  result.stateCommit = commit;
  add(
    "aptitude.runtime.state_commit",
    commit.outcome === "failed" ? "fail" : commit.outcome === "committed" ? "pass" : commit.outcome === "not_required" ? "not_applicable" : "not_checked",
    commit.outcome === "failed" ? "critical" : "info",
    commit.detail,
    { outcome: commit.outcome, acceptedStateUpdated: commit.acceptedStateUpdated, acceptedSequence: commit.acceptedSequence },
  );
  if (commit.outcome !== "committed" && commit.outcome !== "not_required") {
    result.subStatus = commit.outcome === "failed" ? "STATE_COMMIT_FAILED" : "STATE_COMMIT_NOT_REPORTED";
    return result;
  }

  result.status = "accepted";
  result.subStatus = rollback.outcome === "unchanged_same_sequence" ? "UNCHANGED_SAME_SEQUENCE" : "ACCEPTED";
  return result;
}

/**
 * Optional persistence seam. The caller owns the store; Inspector keeps no
 * module-global accepted state across requests. The accepted state is
 * committed only after the pure checks succeed and before runtime success.
 */
export async function applyAptitudeRuntimeTransition(input: {
  evidence: AptitudeRuntimeEvidence;
  store: RuntimeStateStore;
  now?: Date;
}): Promise<AptitudeRuntimeAssessment> {
  const scopeKey = runtimeScopeKey(input.evidence.candidate.identity);
  let stored: { accepted?: RuntimeAcceptedState; version: number };
  try {
    stored = await input.store.read(scopeKey);
  } catch (error) {
    const result = assessAptitudeRuntimeTransition(input.evidence, input.now);
    result.status = "refused";
    result.subStatus = "STATE_READ_FAILED";
    result.stateCommit = {
      outcome: "failed",
      acceptedStateUpdated: false,
      detail: `Runtime state could not be read: ${error instanceof Error ? error.message : String(error)}.`,
    };
    return result;
  }
  const accepted = stored.accepted ?? input.evidence.accepted;
  const result = assessAptitudeRuntimeTransition(
    { ...input.evidence, accepted, stateCommit: undefined },
    input.now,
    { deferStateCommit: true },
  );
  if (result.status !== "accepted") return result;
  if (result.rollback.outcome === "unchanged_same_sequence") {
    result.stateCommit = {
      outcome: "not_required",
      acceptedStateUpdated: false,
      detail: "The accepted high-water state is unchanged; no new state is required before runtime success.",
    };
    return result;
  }

  const next: RuntimeAcceptedState = {
    identity: input.evidence.candidate.identity,
    sequence: input.evidence.candidate.sequence,
    signedContentDigest: input.evidence.candidate.signedContentDigest ?? { source: "unsupported", algorithm: "sha256", limitation: "No candidate digest." },
    acceptedAt: (input.now ?? new Date(input.evidence.evaluationTime)).toISOString(),
    location: input.evidence.candidate.artifactLocation,
    nextUpdate: input.evidence.candidate.nextUpdate,
    stateVersion: stored.version + 1,
  };
  const committed = await input.store.commit(scopeKey, next, stored.version);
  result.stateCommit = {
    outcome: committed.outcome === "committed" ? "committed" : "failed",
    acceptedStateUpdated: committed.outcome === "committed",
    detail: committed.outcome === "committed"
      ? "The accepted high-water sequence/digest was persisted before runtime success."
      : committed.outcome === "conflict"
        ? "A concurrent transition committed first; this candidate was refused without updating accepted state."
        : `Persistence failed: ${committed.detail ?? "store commit failed"}.`,
    acceptedSequence: committed.outcome === "committed" ? next.sequence : accepted?.sequence,
    acceptedDigest: committed.outcome === "committed" ? next.signedContentDigest.value : accepted?.signedContentDigest.value,
  };
  if (committed.outcome !== "committed") {
    result.status = "refused";
    result.subStatus = committed.outcome === "conflict" ? "STATE_COMMIT_CONFLICT" : "STATE_COMMIT_FAILED";
  }
  return result;
}

function baseAssessment(
  evidence: AptitudeRuntimeEvidence,
  scopeKey: string,
  status: RuntimeTransitionStatus,
  checks: CheckResult[],
): AptitudeRuntimeAssessment {
  return {
    status,
    checks,
    refresh: {
      required: false,
      reasons: [],
      attempted: evidence.refresh.attempted,
      outcome: evidence.refresh.outcome,
      detail: "Refresh was not evaluated.",
    },
    freshness: {
      evaluationTime: evidence.evaluationTime,
      candidateCurrentAtEvaluation: false,
      overdue: false,
      notYetValid: false,
      listIssueDateTime: evidence.candidate.listIssueDateTime,
      nextUpdate: evidence.candidate.nextUpdate,
    },
    rollback: {
      outcome: "no_prior_state",
      detail: "Rollback was not evaluated.",
      candidateSequence: evidence.candidate.sequence,
    },
    stateCommit: {
      outcome: "not_attempted",
      acceptedStateUpdated: false,
      detail: "State commit was not evaluated.",
    },
    membership: {
      state: evidence.candidate.membership ?? "current",
      historicalEligibility: false,
      detail: "Membership was not evaluated.",
    },
    authentication: {
      preservedOutcome: evidence.candidate.authenticationOutcome,
      source: "caller_supplied",
      independent: false,
    },
    scope: evidence.candidate.identity,
    scopeKey,
    operational: false,
    ambiguities: [],
    limitations: [
      "Runtime evidence is supplied by the caller; it is not proof that a real wallet performed these operations.",
      "Inspector remains stateless across unrelated requests; any persistence is owned by the caller's store.",
      "A successful transition is not an institutional qualification or a complete TS 119 615 result.",
    ],
    evidenceProvenance: evidence.provenance,
  };
}

function refreshDue(
  evidence: AptitudeRuntimeEvidence,
  evaluation: Date,
  accepted: RuntimeAcceptedState | undefined,
): { required: boolean; reasons: string[]; nextDueAt?: string; detail: string } {
  const reasons: string[] = [];
  let nextDue: Date | undefined;
  if (!accepted) {
    reasons.push("no_accepted_cache");
  } else {
    if (!evidence.lastSuccessfulRetrieval) {
      reasons.push("last_successful_retrieval_missing");
    } else {
      const last = new Date(evidence.lastSuccessfulRetrieval);
      if (Number.isNaN(last.getTime())) {
        reasons.push("last_successful_retrieval_invalid");
      } else {
        const due = new Date(last.getTime() + DAY_MS);
        nextDue = due;
        if (evaluation.getTime() >= due.getTime()) reasons.push("24h_elapsed");
      }
    }
    if (accepted.nextUpdate) {
      const nextUpdate = new Date(accepted.nextUpdate);
      if (!Number.isNaN(nextUpdate.getTime())) {
        nextDue = nextDue && nextDue.getTime() < nextUpdate.getTime() ? nextDue : nextUpdate;
        if (evaluation.getTime() >= nextUpdate.getTime()) reasons.push("next_update_reached");
      }
    }
  }
  const required = reasons.length > 0;
  return {
    required,
    reasons,
    nextDueAt: nextDue?.toISOString(),
    detail: required
      ? `A required refresh is due (${reasons.join(", ")}). The transition attempts that refresh before judging the cached candidate.`
      : "No refresh is due: the accepted cache exists, 24 hours have not elapsed and NextUpdate has not been reached.",
  };
}

function assessRollback(
  candidate: AptitudeRuntimeCandidate,
  accepted: RuntimeAcceptedState | undefined,
): AptitudeRuntimeAssessment["rollback"] {
  const candidateDigest = candidate.signedContentDigest;
  if (!accepted) {
    return {
      outcome: "no_prior_state",
      detail: "No prior accepted state exists for this scope; the candidate is assessed as an initial acceptance.",
      candidateSequence: candidate.sequence,
      candidateDigest: candidateDigest?.value,
    };
  }
  if (runtimeScopeKey(candidate.identity) !== runtimeScopeKey(accepted.identity)) {
    return {
      outcome: "rejected_scope_mismatch",
      detail: `The accepted state belongs to a different runtime scope (${runtimeScopeKey(accepted.identity)}) than the candidate (${runtimeScopeKey(candidate.identity)}).`,
      acceptedSequence: accepted.sequence,
      candidateSequence: candidate.sequence,
      candidateDigest: candidateDigest?.value,
      acceptedDigest: accepted.signedContentDigest.value,
    };
  }
  if (candidate.sequence < accepted.sequence) {
    return {
      outcome: "rejected_lower_sequence",
      detail: `Candidate sequence ${candidate.sequence} is lower than the accepted high-water sequence ${accepted.sequence}.`,
      acceptedSequence: accepted.sequence,
      candidateSequence: candidate.sequence,
      candidateDigest: candidateDigest?.value,
      acceptedDigest: accepted.signedContentDigest.value,
    };
  }
  if (candidate.sequence > accepted.sequence) {
    return {
      outcome: "new_sequence",
      detail: `Candidate sequence ${candidate.sequence} is higher than the accepted sequence ${accepted.sequence}.`,
      acceptedSequence: accepted.sequence,
      candidateSequence: candidate.sequence,
      candidateDigest: candidateDigest?.value,
      acceptedDigest: accepted.signedContentDigest.value,
    };
  }
  if (!candidateDigest || candidateDigest.source === "unsupported" || accepted.signedContentDigest.source === "unsupported"
    || candidateDigest.value === undefined || accepted.signedContentDigest.value === undefined) {
    return {
      outcome: "comparison_unsupported",
      detail: "The same sequence was supplied, but a comparable signed-content digest is unavailable; acceptance is refused rather than assuming equality.",
      acceptedSequence: accepted.sequence,
      candidateSequence: candidate.sequence,
      candidateDigest: candidateDigest?.value,
      acceptedDigest: accepted.signedContentDigest.value,
    };
  }
  if (candidateDigest.source !== accepted.signedContentDigest.source || candidateDigest.algorithm !== accepted.signedContentDigest.algorithm) {
    return {
      outcome: "comparison_unsupported",
      detail: `The same sequence uses different digest sources/algorithms (${candidateDigest.source}/${candidateDigest.algorithm} versus ${accepted.signedContentDigest.source}/${accepted.signedContentDigest.algorithm}); no comparison is invented.`,
      acceptedSequence: accepted.sequence,
      candidateSequence: candidate.sequence,
      candidateDigest: candidateDigest.value,
      acceptedDigest: accepted.signedContentDigest.value,
    };
  }
  if (candidateDigest.value !== accepted.signedContentDigest.value) {
    return {
      outcome: "rejected_same_sequence_different_content",
      detail: "The candidate has the accepted sequence with different signed content; the conflict is rejected without updating accepted state.",
      acceptedSequence: accepted.sequence,
      candidateSequence: candidate.sequence,
      candidateDigest: candidateDigest.value,
      acceptedDigest: accepted.signedContentDigest.value,
    };
  }
  return {
    outcome: "unchanged_same_sequence",
    detail: "The candidate has the accepted sequence and identical signed content; it is accepted as an unchanged control.",
    acceptedSequence: accepted.sequence,
    candidateSequence: candidate.sequence,
    candidateDigest: candidateDigest.value,
    acceptedDigest: accepted.signedContentDigest.value,
  };
}

function assessStateCommit(
  evidence: RuntimeStateCommitEvidence | undefined,
  rollback: RollbackOutcome,
  candidate: AptitudeRuntimeCandidate,
): AptitudeRuntimeAssessment["stateCommit"] {
  if (rollback === "unchanged_same_sequence") {
    if (evidence?.outcome === "failed") {
      return {
        outcome: "failed",
        acceptedStateUpdated: false,
        detail: "An unchanged same-sequence candidate reported a failed state commit; runtime success is refused.",
      };
    }
    return {
      outcome: "not_required",
      acceptedStateUpdated: false,
      detail: "The accepted high-water state is unchanged; no new state is required before runtime success.",
    };
  }
  if (!evidence) {
    return {
      outcome: "not_attempted",
      acceptedStateUpdated: false,
      detail: "State persistence was not reported. Acceptance is not asserted because state must be persisted before runtime success.",
    };
  }
  if (evidence.outcome === "committed" && evidence.acceptedState
    && (evidence.acceptedState.sequence !== candidate.sequence
      || evidence.acceptedState.signedContentDigest.value !== candidate.signedContentDigest?.value)) {
    return {
      outcome: "failed",
      acceptedStateUpdated: false,
      detail: "The reported committed state does not equal the candidate sequence and signed-content digest.",
      acceptedSequence: evidence.acceptedState.sequence,
      acceptedDigest: evidence.acceptedState.signedContentDigest.value,
    };
  }
  if (evidence.outcome !== "committed") {
    return {
      outcome: evidence.outcome === "failed" ? "failed" : "not_attempted",
      acceptedStateUpdated: false,
      detail: evidence.outcome === "failed"
        ? `State commit failed${evidence.detail ? `: ${evidence.detail}` : ""}; accepted state was not updated and runtime use is refused.`
        : "State commit was not attempted; runtime use is refused.",
      acceptedSequence: evidence.acceptedState?.sequence,
      acceptedDigest: evidence.acceptedState?.signedContentDigest.value,
    };
  }
  return {
    outcome: "committed",
    acceptedStateUpdated: true,
    detail: "The accepted high-water sequence/digest was committed before runtime success.",
    acceptedSequence: evidence.acceptedState?.sequence,
    acceptedDigest: evidence.acceptedState?.signedContentDigest.value,
  };
}

function parseRuntimeDate(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

/** Bounded CLI input validation for caller-supplied runtime evidence. */
export function validateAptitudeRuntimeEvidence(value: unknown): string[] {
  const errors: string[] = [];
  if (!isRecord(value)) return ["runtime evidence must be a JSON object"];
  if (typeof value.evaluationTime !== "string" || !Number.isFinite(Date.parse(value.evaluationTime))) {
    errors.push("evaluationTime must be a valid date-time");
  }
  const candidate = value.candidate;
  if (!isRecord(candidate)) {
    errors.push("candidate must be an object");
  } else {
    if (typeof candidate.artifactLocation !== "string" || candidate.artifactLocation.length === 0) errors.push("candidate.artifactLocation is required");
    if (!isRecord(candidate.identity) || typeof candidate.identity.logicalListId !== "string" || typeof candidate.identity.listType !== "string") {
      errors.push("candidate.identity requires logicalListId and listType");
    }
    if (!["current_lote", "current_lotl", "current_tl", "archived_lotl_pivot"].includes(String(candidate.role))) errors.push("candidate.role is invalid");
    if (!Number.isInteger(candidate.sequence) || Number(candidate.sequence) < 0) errors.push("candidate.sequence must be a non-negative integer");
    for (const field of ["listIssueDateTime", "nextUpdate"] as const) {
      if (candidate[field] !== undefined && (typeof candidate[field] !== "string" || !Number.isFinite(Date.parse(candidate[field] as string)))) {
        errors.push(`candidate.${field} must be a valid date-time`);
      }
    }
    if (!isRecord(candidate.provenance)) errors.push("candidate.provenance is required");
  }
  const refresh = value.refresh;
  if (!isRecord(refresh) || typeof refresh.attempted !== "boolean" || !["success", "failure", "not_attempted"].includes(String(refresh.outcome))) {
    errors.push("refresh requires attempted and outcome");
  }
  if (!isRecord(value.provenance)
    || typeof value.provenance.source !== "string"
    || typeof value.provenance.origin !== "string"
    || !["caller_supplied", "integration_harness"].includes(String(value.provenance.observedBy))
    || typeof value.provenance.observedAt !== "string"
    || !Number.isFinite(Date.parse(value.provenance.observedAt))) {
    errors.push("provenance requires source, origin, observedBy and observedAt");
  }
  if (value.accepted !== undefined) {
    if (!isRecord(value.accepted) || !isRecord(value.accepted.identity) || typeof value.accepted.identity.logicalListId !== "string") {
      errors.push("accepted.identity is invalid");
    } else if (!Number.isInteger(value.accepted.sequence) || !isRecord(value.accepted.signedContentDigest)) {
      errors.push("accepted.sequence and accepted.signedContentDigest are required");
    }
  }
  return errors;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function directChild(parent: Element, localName: string): Element | undefined {
  return directChildren(parent, localName)[0];
}

function directChildren(parent: Element, localName: string): Element[] {
  return Array.from(parent.childNodes).filter((node): node is Element => {
    const element = node as Element;
    return element.nodeType === 1 && element.localName === localName && element.namespaceURI === "http://www.w3.org/2000/09/xmldsig#";
  });
}
