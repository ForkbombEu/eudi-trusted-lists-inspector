import { sha256Hex } from "../certs.js";
import { isRecord } from "../lotl.js";
import type {
  AptitudeProfileAssessment,
  AptitudeProfileSelection,
  CheckResult,
} from "../types.js";
import {
  APTITUDE_PR135_DECLARED_DEVIATIONS,
  APTITUDE_PR135_LIMITATIONS,
  APTITUDE_PR135_PROFILE,
  APTITUDE_PR135_STANDARDS,
  aptitudeLoteTypeProfileFor,
} from "./aptitudePr135.js";
import { buildAptitudeLoteChecks } from "./aptitudePr135Checks.js";
import type { AptitudeJwsParseResult, SignerMaterialResolution } from "./aptitudePr135Jws.js";
import {
  parseAptitudeCompactJws,
  resolveAptitudeSignerMaterial,
  verifyAptitudeSignature,
} from "./aptitudePr135Jws.js";

export interface AssessAptitudeProfileInput {
  compactJades?: string;
  contentType?: string;
  selection: AptitudeProfileSelection;
  assessmentDate?: Date;
}

interface ResultInput {
  checks: CheckResult[];
  resolution: SignerMaterialResolution;
  signerFingerprint?: string;
  selection: AptitudeProfileSelection;
  parsed: AptitudeJwsParseResult;
  signatureVerified: boolean;
}

/**
 * Assess one artifact under the explicitly selected APTITUDE PR #135 pilot
 * profile. The result is a separate block; callers keep strict ETSI/base
 * findings untouched for the same bytes.
 */
export function assessAptitudeProfile(input: AssessAptitudeProfileInput): AptitudeProfileAssessment {
  const assessmentDate = input.assessmentDate ?? new Date();
  const selection = input.selection;
  const typeProfile = aptitudeLoteTypeProfileFor(selection.requestedLoteType);
  const checks: CheckResult[] = [];
  const add = (id: string, status: CheckResult["status"], severity: CheckResult["severity"], message: string, evidence?: unknown) => {
    checks.push({ id, category: categoryFor(id), status, severity, message, evidence });
  };

  add(
    "aptitude.pr135.profile.selection",
    "pass",
    "info",
    "The APTITUDE pilot profile was selected explicitly; it is never inferred from hostname, media type or an embedded EU LoTEType.",
    {
      profileId: APTITUDE_PR135_PROFILE.id,
      requestedLoteType: selection.requestedLoteType,
      headSha: APTITUDE_PR135_PROFILE.headSha,
      bootstrapAssumption: APTITUDE_PR135_PROFILE.bootstrapAssumption,
    },
  );

  const parsed = parseAptitudeCompactJws(input.compactJades);
  const emptyResolution: SignerMaterialResolution = { outcome: "invalid_reference_encoding", detail: "No signer material resolution was attempted.", candidateCount: 0, candidates: [] };
  if (!typeProfile) {
    add(
      "aptitude.pr135.profile.requested_type",
      "fail",
      "critical",
      "The requested LoTE type is not one of the seven types declared by the pinned pilot profile.",
      { requestedLoteType: selection.requestedLoteType, supported: APTITUDE_PR135_PROFILE.loteTypes.map((profile) => profile.loteType) },
    );
    return makeResult({ checks, resolution: emptyResolution, selection, parsed, signatureVerified: false });
  }
  add(
    "aptitude.pr135.profile.requested_type",
    "pass",
    "info",
    `The requested ${typeProfile.label} LoTE type is declared by the pinned pilot profile.`,
    { requestedLoteType: selection.requestedLoteType, profileId: typeProfile.id },
  );

  add(
    "aptitude.pr135.signature.compact_serialization",
    parsed.valid ? "pass" : "fail",
    parsed.valid ? "info" : "critical",
    parsed.valid
      ? "The compact JWS is canonical Base64url, attached and free of duplicate JSON members in the protected header and JWT claims."
      : "The compact JWS does not satisfy the pilot's strict canonical, attached and duplicate-free serialization rules.",
    { errors: parsed.errors },
  );
  const headerErrors = parsed.errors.filter((error) => ![
    "duplicate_payload_member",
    "invalid_payload_json",
    "missing_lote_claim",
    "detached_payload",
  ].includes(error.code));
  const headerValid = parsed.protectedHeader !== undefined && headerErrors.length === 0;
  add(
    "aptitude.pr135.signature.protected_header",
    headerValid ? "pass" : "fail",
    headerValid ? "info" : "critical",
    headerValid
      ? "The protected header satisfies the pilot alg=ES256, integer iat, x5t#S256 and forbidden-binding rules."
      : "The protected header violates one or more pilot alg/iat/x5t#S256/forbidden-binding/critical-header rules.",
    { header: parsed.protectedHeader, errors: headerErrors },
  );

  checkMediaType(add, input.contentType);

  const materialResolution = resolveAptitudeSignerMaterial(selection, parsed.thumbprintSha256, assessmentDate);
  const resolution = materialResolution;
  const materialResolved = resolution.outcome === "resolved" && resolution.signer !== undefined;
  add(
    "aptitude.pr135.signature.signer_material",
    materialResolved ? "pass" : "fail",
    materialResolved ? "info" : "critical",
    materialResolved
      ? "The external signer material is scoped to this profile, requested type and source, and resolves the declared x5t#S256 digest unambiguously."
      : resolution.detail,
    {
      outcome: resolution.outcome,
      candidateCount: resolution.candidateCount,
      materialSource: selection.signerMaterial?.source,
      materialOrigin: selection.signerMaterial?.origin,
      independentlyAuthenticated: selection.signerMaterial?.independentlyAuthenticated,
    },
  );

  let signatureVerified = false;
  let signerFingerprint: string | undefined;
  if (materialResolved && resolution.signer) {
    signerFingerprint = resolution.signer.summary.fingerprintSha256;
    add(
      "aptitude.pr135.signature.signer_reference",
      "pass",
      "info",
      "Exactly one scoped candidate certificate has the DER SHA-256 digest declared by x5t#S256; fingerprints alone were not treated as keys.",
      { matchedBy: "x5t#S256_exact_der", signerFingerprintSha256: signerFingerprint, candidateCount: resolution.candidateCount },
    );
    const verification = verifyAptitudeSignature(parsed, resolution.signer, assessmentDate);
    add(
      "aptitude.pr135.signature.signer_validity",
      verification.validAtAssessmentTime ? "pass" : "fail",
      verification.validAtAssessmentTime ? "info" : "error",
      verification.validAtAssessmentTime
        ? "The selected signer certificate is valid at the assessment time. The protected iat remains a claimed signing time, not a trusted timestamp."
        : "The selected signer certificate is not valid at the assessment time.",
      {
        validAtAssessmentTime: verification.validAtAssessmentTime,
        notBefore: resolution.signer.summary.notBefore,
        notAfter: resolution.signer.summary.notAfter,
        claimedIat: parsed.protectedHeader?.iat,
        subStatus: "LOTE_SIGNER_CERT_NOT_VALID",
      },
    );
    add(
      "aptitude.pr135.signature.algorithm_key",
      verification.p256 ? "pass" : verification.validAtAssessmentTime ? "fail" : "not_checked",
      verification.p256 ? "info" : verification.validAtAssessmentTime ? "error" : "warning",
      verification.p256
        ? "The selected signer certificate carries an EC P-256 public key for ES256."
        : verification.validAtAssessmentTime
          ? "The selected signer certificate does not carry the EC P-256 public key required by ES256."
          : "P-256 key suitability was not checked because the signer certificate is not valid at the assessment time.",
      { p256: verification.p256, asymmetricKeyType: resolution.signer.certificate.publicKey.asymmetricKeyType },
    );
    add(
      "aptitude.pr135.signature.verification",
      verification.outcome === "resolved" ? "pass" : verification.outcome === "invalid_signature" ? "fail" : "not_checked",
      verification.outcome === "resolved" ? "info" : verification.outcome === "invalid_signature" ? "critical" : "warning",
      verification.detail,
      {
        outcome: verification.outcome,
        signatureBytes: verification.signatureBytes,
        signingInputBytes: parsed.signingInput?.length,
        payloadSha256: parsed.payloadBytes ? sha256Hex(parsed.payloadBytes) : undefined,
      },
    );
    signatureVerified = verification.outcome === "resolved";
    if (!signatureVerified) {
      resolution.outcome = verification.outcome;
      resolution.detail = verification.detail;
    }
  } else {
    add("aptitude.pr135.signature.signer_reference", "not_checked", "info", "The signer certificate reference was not resolved because usable scoped material is unavailable.", { outcome: resolution.outcome });
    add("aptitude.pr135.signature.signer_validity", "not_checked", "info", "Signer validity was not checked because no scoped signer certificate was resolved.");
    add("aptitude.pr135.signature.algorithm_key", "not_checked", "info", "The ES256 P-256 key was not checked because no scoped signer certificate was resolved.");
    add("aptitude.pr135.signature.verification", "not_checked", "info", "Signature verification was not attempted because no scoped signer certificate was resolved.", { outcome: resolution.outcome });
  }

  const claimsValid = isRecord(parsed.claims) && isRecord(parsed.loTE);
  if (signatureVerified && claimsValid && parsed.loTE) {
    add(
      "aptitude.pr135.payload.verified",
      "pass",
      "info",
      "The JWT claims and private LoTE claim were used only after ES256 verification over the original protected.payload bytes.",
      {
        payloadSha256: parsed.payloadBytes ? sha256Hex(parsed.payloadBytes) : undefined,
        loTEType: isRecord(parsed.loTE.ListAndSchemeInformation) ? parsed.loTE.ListAndSchemeInformation.LoTEType : undefined,
      },
    );
    checks.push(...buildAptitudeLoteChecks({
      loTE: parsed.loTE,
      typeProfile,
      source: selection.signerMaterial?.source ?? "",
      assessmentDate,
    }));
  } else {
    add(
      "aptitude.pr135.payload.verified",
      "not_checked",
      "warning",
      "Pilot data/profile checks were not run on unverified payload data.",
      { signatureVerified, claimsValid },
    );
  }

  return makeResult({ checks, resolution, signerFingerprint, selection, parsed, signatureVerified });
}

function makeResult(input: ResultInput): AptitudeProfileAssessment {
  const failed = input.checks.find((check) => check.status === "fail");
  const hasNonConclusive = input.checks.some((check) => check.status === "not_checked" || check.status === "unsupported" || check.status === "inconclusive");
  const status: AptitudeProfileAssessment["status"] = failed
    ? "PROCESS_FAILED"
    : hasNonConclusive
      ? "not_checked"
      : "PROCESS_PASSED";
  const explicitSubStatus = failed && isRecord(failed.evidence) && typeof failed.evidence.subStatus === "string"
    ? failed.evidence.subStatus
    : undefined;
  const information = input.parsed.loTE && isRecord(input.parsed.loTE.ListAndSchemeInformation)
    ? input.parsed.loTE.ListAndSchemeInformation
    : undefined;
  return {
    profileId: APTITUDE_PR135_PROFILE.id,
    profileRevision: {
      prUrl: APTITUDE_PR135_PROFILE.prUrl,
      headSha: APTITUDE_PR135_PROFILE.headSha,
      baseSha: APTITUDE_PR135_PROFILE.baseSha,
      state: "open_draft",
      reviewedAt: APTITUDE_PR135_PROFILE.reviewedAt,
    },
    requestedLoteType: input.selection.requestedLoteType,
    selection: "explicit",
    status,
    subStatus: failed ? explicitSubStatus ?? subStatusForCheck(failed.id) : undefined,
    checks: input.checks,
    certificates: input.resolution.signer ? [input.resolution.signer.summary] : [],
    signerResolution: {
      outcome: input.resolution.outcome,
      detail: input.resolution.detail,
      matchedBy: "x5t#S256_exact_der",
      signerFingerprintSha256: input.signerFingerprint,
      candidateCount: input.resolution.candidateCount,
    },
    bootstrap: {
      assumption: "unsigned_oja_discovery",
      signerMaterialSource: input.selection.signerMaterial?.source,
      signerMaterialOrigin: input.selection.signerMaterial?.origin,
      independentlyAuthenticated: input.selection.signerMaterial?.independentlyAuthenticated,
    },
    payload: {
      verified: input.signatureVerified,
      sha256: input.parsed.payloadBytes && input.signatureVerified ? sha256Hex(input.parsed.payloadBytes) : undefined,
      loTEType: input.signatureVerified && information && typeof information.LoTEType === "string" ? information.LoTEType : undefined,
    },
    deviations: [...APTITUDE_PR135_DECLARED_DEVIATIONS],
    limitations: [...APTITUDE_PR135_LIMITATIONS],
    standards: APTITUDE_PR135_STANDARDS.map((standard) => ({ ...standard })),
  };
}

function checkMediaType(
  add: (id: string, status: CheckResult["status"], severity: CheckResult["severity"], message: string, evidence?: unknown) => void,
  contentType: string | undefined,
): void {
  if (!contentType) {
    add("aptitude.pr135.media_type", "not_checked", "warning", "The supplied media type is unavailable; application/jwt could not be confirmed.", { expected: "application/jwt" });
    return;
  }
  const mediaType = contentType.split(";")[0].trim().toLowerCase();
  add(
    "aptitude.pr135.media_type",
    mediaType === "application/jwt" ? "pass" : "fail",
    mediaType === "application/jwt" ? "info" : "error",
    mediaType === "application/jwt" ? "The supplied media type is the pilot application/jwt value." : "The supplied media type is not the pilot application/jwt value.",
    { observed: contentType, expected: "application/jwt" },
  );
}

function subStatusForCheck(id: string): string {
  if (id.endsWith(".type") || id.includes("requested_type")) return "LOTE_TYPE_MISMATCH";
  if (id.includes("publication_uri")) return "LOTE_LOCATION_MISMATCH";
  if (id.includes("dates.freshness")) return "LOTE_PROFILE_VIOLATION";
  if (id.includes("service_extensions")) return "CRITICAL_EXTENSION_FAILURE";
  if (id.includes("signature.signer_material") || id.includes("signature.signer_reference")) return "LOTE_SIGNER_NOT_AUTHENTICATED";
  if (id.includes("signature.signer_validity")) return "LOTE_SIGNER_CERT_NOT_VALID";
  if (id.includes("signature.") || id.includes("media_type") || id.includes("payload.")) return "LOTE_SCHEMA_INVALID";
  return "LOTE_PROFILE_VIOLATION";
}

function categoryFor(id: string): CheckResult["category"] {
  if (id.includes(".signature.")) return "signature";
  if (id.includes(".entity.") || id.includes(".service.") || id.includes("current_operational")) return "services";
  if (id.includes(".dates.")) return "dates";
  return "profile";
}
