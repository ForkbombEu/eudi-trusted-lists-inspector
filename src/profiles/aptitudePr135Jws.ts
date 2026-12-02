import { createHash, verify as verifySignature, X509Certificate } from "node:crypto";
import { normalizeBase64Certificate, sha256Hex } from "../certs.js";
import { isRecord } from "../lotl.js";
import type {
  AptitudeProfileSelection,
  AptitudeSignerResolutionOutcome,
  CertificateSummary,
  ExternalSignerCertificateSet,
} from "../types.js";

const MAX_SIGNER_CERTIFICATES = 64;
const MAX_CERTIFICATE_TEXT_LENGTH = 16_384;
const FORBIDDEN_BINDINGS = ["x5c", "kid", "x5u", "jku", "x5t", "x5t#o", "sigX5ts"] as const;
const SUPPORTED_CRITICAL_HEADERS: Record<string, true> = { b64: true };

export interface AptitudeJwsError {
  code:
    | "non_canonical_serialization"
    | "detached_payload"
    | "invalid_base64url"
    | "invalid_header_json"
    | "duplicate_header_member"
    | "forbidden_certificate_binding"
    | "unsupported_algorithm"
    | "invalid_iat"
    | "invalid_reference_encoding"
    | "invalid_critical_header"
    | "unsupported_critical_header"
    | "unencoded_payload"
    | "duplicate_payload_member"
    | "invalid_payload_json"
    | "missing_lote_claim";
  message: string;
  detail?: unknown;
}

export interface AptitudeJwsParseResult {
  valid: boolean;
  errors: AptitudeJwsError[];
  protectedSegment?: string;
  payloadSegment?: string;
  signatureSegment?: string;
  protectedHeader?: Record<string, unknown>;
  protectedBytes?: Buffer;
  payloadBytes?: Buffer;
  claims?: unknown;
  loTE?: Record<string, unknown>;
  signatureBytes?: Buffer;
  signingInput?: Buffer;
  thumbprintSha256?: Buffer;
}

interface CandidateCertificate {
  der: Buffer;
  value: string;
  certificate: X509Certificate;
  summary: CertificateSummary;
  digestSha256: Buffer;
  digestBase64Url: string;
  digestHex: string;
}

export interface SignerMaterialResolution {
  outcome: AptitudeSignerResolutionOutcome;
  detail: string;
  candidateCount: number;
  candidates: CandidateCertificate[];
  signer?: CandidateCertificate;
}

function decodeBase64Url(value: string): Buffer | undefined {
  if (!value || !/^[A-Za-z0-9_-]+$/.test(value)) return undefined;
  try {
    const decoded = Buffer.from(value, "base64url");
    return decoded.toString("base64url") === value ? decoded : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Parse the pilot's canonical compact JWS form. This is deliberately stricter
 * than the generic JAdES parser: it rejects duplicate JSON members, detached or
 * unencoded payloads, forbidden certificate bindings and unsupported critical
 * headers before any payload is used.
 */
export function parseAptitudeCompactJws(value: string | undefined): AptitudeJwsParseResult {
  const errors: AptitudeJwsError[] = [];
  if (!value || value.length === 0) {
    return { valid: false, errors: [{ code: "non_canonical_serialization", message: "No compact JWS serialization was supplied." }] };
  }
  if (value !== value.trim() || /\s/.test(value)) {
    errors.push({ code: "non_canonical_serialization", message: "The compact JWS contains surrounding or embedded whitespace." });
  }
  const segments = value.split(".");
  if (segments.length !== 3) {
    return {
      valid: false,
      errors: [{ code: "non_canonical_serialization", message: "JWS Compact Serialization requires exactly three dot-separated segments." }],
    };
  }
  const [protectedSegment, payloadSegment, signatureSegment] = segments;
  if (!protectedSegment) errors.push({ code: "non_canonical_serialization", message: "The protected-header segment is empty." });
  if (!signatureSegment) errors.push({ code: "non_canonical_serialization", message: "The signature-value segment is empty." });
  if (!payloadSegment) {
    errors.push({ code: "detached_payload", message: "The pilot requires an attached encoded JWS payload; detached payloads are rejected." });
  }
  const protectedBytes = decodeBase64Url(protectedSegment);
  const signatureBytes = decodeBase64Url(signatureSegment);
  if (!protectedBytes) errors.push({ code: "invalid_base64url", message: "The protected-header segment is not canonical base64url." });
  if (!signatureBytes) errors.push({ code: "invalid_base64url", message: "The signature-value segment is not canonical base64url." });

  let protectedHeader: Record<string, unknown> | undefined;
  if (protectedBytes) {
    const text = protectedBytes.toString("utf8");
    const duplicates = findDuplicateJsonMembers(text);
    if (duplicates.length > 0) {
      errors.push({ code: "duplicate_header_member", message: "The protected header contains duplicate JSON member names.", detail: duplicates });
    }
    try {
      const candidate = JSON.parse(text) as unknown;
      if (isRecord(candidate)) protectedHeader = candidate;
      else errors.push({ code: "invalid_header_json", message: "The decoded protected header is not a JSON object." });
    } catch {
      errors.push({ code: "invalid_header_json", message: "The decoded protected header is not valid JSON." });
    }
  }

  if (protectedHeader) {
    for (const name of FORBIDDEN_BINDINGS) {
      if (Object.hasOwn(protectedHeader, name)) {
        errors.push({
          code: "forbidden_certificate_binding",
          message: `The pilot forbids the ${name} certificate-binding header parameter.`,
          detail: { parameter: name },
        });
      }
    }
    if (protectedHeader.b64 === false) {
      errors.push({ code: "unencoded_payload", message: "The pilot rejects unencoded payloads (b64=false)." });
    }
    if (protectedHeader.alg !== "ES256") {
      errors.push({
        code: "unsupported_algorithm",
        message: "The pilot requires alg=ES256.",
        detail: { alg: protectedHeader.alg },
      });
    }
    if (!Number.isInteger(protectedHeader.iat)) {
      errors.push({ code: "invalid_iat", message: "The protected iat header must be an integer NumericDate.", detail: { iat: protectedHeader.iat } });
    }
    const thumbprint = protectedHeader["x5t#S256"];
    const thumbprintBytes = typeof thumbprint === "string" ? decodeBase64Url(thumbprint) : undefined;
    if (typeof thumbprint !== "string" || !thumbprintBytes || thumbprintBytes.length !== 32) {
      errors.push({
        code: "invalid_reference_encoding",
        message: "The protected x5t#S256 header must be a canonical Base64url SHA-256 digest (32 bytes).",
        detail: { x5tS256: thumbprint },
      });
    }
    const critErrors = validateCriticalHeaders(protectedHeader);
    errors.push(...critErrors);
  }

  let payloadBytes: Buffer | undefined;
  let claims: unknown;
  let loTE: Record<string, unknown> | undefined;
  if (payloadSegment) {
    if (protectedHeader?.b64 === false) {
      payloadBytes = Buffer.from(payloadSegment, "utf8");
    } else {
      payloadBytes = decodeBase64Url(payloadSegment);
      if (!payloadBytes) errors.push({ code: "invalid_base64url", message: "The payload segment is not canonical base64url." });
    }
    if (payloadBytes) {
      const text = payloadBytes.toString("utf8");
      const duplicates = findDuplicateJsonMembers(text);
      if (duplicates.length > 0) {
        errors.push({ code: "duplicate_payload_member", message: "The JWT claims contain duplicate JSON member names.", detail: duplicates });
      }
      try {
        claims = JSON.parse(text) as unknown;
        if (!isRecord(claims)) {
          errors.push({ code: "invalid_payload_json", message: "The JWT claims set is not a JSON object." });
        } else if (!isRecord(claims.LoTE)) {
          errors.push({ code: "missing_lote_claim", message: "The JWT claims set does not contain the private LoTE object claim." });
        } else {
          loTE = claims.LoTE;
        }
      } catch {
        errors.push({ code: "invalid_payload_json", message: "The recovered JWT claims are not valid JSON." });
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    protectedSegment,
    payloadSegment,
    signatureSegment,
    protectedHeader,
    protectedBytes,
    payloadBytes,
    claims,
    loTE,
    signatureBytes,
    signingInput: protectedSegment && payloadSegment !== undefined
      ? Buffer.from(`${protectedSegment}.${payloadSegment}`, "ascii")
      : undefined,
    thumbprintSha256: protectedHeader && typeof protectedHeader["x5t#S256"] === "string"
      ? (() => {
        const decoded = decodeBase64Url(protectedHeader["x5t#S256"] as string);
        return decoded?.length === 32 ? decoded : undefined;
      })()
      : undefined,
  };
}

function validateCriticalHeaders(header: Record<string, unknown>): AptitudeJwsError[] {
  if (!Object.hasOwn(header, "crit")) return [];
  const crit = header.crit;
  if (!Array.isArray(crit) || crit.length === 0 || !crit.every((entry) => typeof entry === "string") || new Set(crit).size !== crit.length) {
    return [{ code: "invalid_critical_header", message: "The protected crit header must be a non-empty array of unique strings." }];
  }
  const errors: AptitudeJwsError[] = [];
  for (const name of crit as string[]) {
    if (!Object.hasOwn(header, name)) {
      errors.push({ code: "invalid_critical_header", message: `The crit header names an absent protected parameter ${name}.`, detail: { parameter: name } });
      continue;
    }
    if (SUPPORTED_CRITICAL_HEADERS[name] !== true) {
      errors.push({ code: "unsupported_critical_header", message: `The pilot verifier does not understand the critical header ${name}.`, detail: { parameter: name } });
    }
  }
  if (crit.includes("b64") && header.b64 === false) {
    errors.push({ code: "unencoded_payload", message: "The pilot critical b64 parameter cannot declare an unencoded payload." });
  }
  return errors;
}

export function resolveAptitudeSignerMaterial(
  selection: AptitudeProfileSelection,
  headerThumbprint: Buffer | undefined,
  assessmentDate: Date,
): SignerMaterialResolution {
  const material = selection.signerMaterial;
  if (!material) {
    return { outcome: "missing_material", detail: "No external signer certificate material was supplied for the selected pilot profile.", candidateCount: 0, candidates: [] };
  }
  const scopeError = signerMaterialScopeError(selection, material);
  if (scopeError) return { outcome: "wrong_scope", detail: scopeError, candidateCount: 0, candidates: [] };
  if (!headerThumbprint) {
    return { outcome: "invalid_reference_encoding", detail: "No usable x5t#S256 value is available for signer resolution.", candidateCount: 0, candidates: [] };
  }

  const candidates: CandidateCertificate[] = [];
  for (const [index, value] of material.certificates.entries()) {
    if (typeof value !== "string" || value.length === 0 || value.length > MAX_CERTIFICATE_TEXT_LENGTH) {
      return {
        outcome: "invalid_material",
        detail: `Signer certificate material entry ${index} is not a bounded certificate string.`,
        candidateCount: material.certificates.length,
        candidates,
      };
    }
    const clean = normalizeBase64Certificate(value);
    try {
      const der = Buffer.from(clean, "base64");
      const certificate = new X509Certificate(der);
      const digestSha256 = createHash("sha256").update(der).digest();
      const notBefore = new Date(certificate.validFrom);
      const notAfter = new Date(certificate.validTo);
      candidates.push({
        der,
        value: clean,
        certificate,
        digestSha256,
        digestBase64Url: digestSha256.toString("base64url"),
        digestHex: digestSha256.toString("hex"),
        summary: {
          source: "json_signature",
          subject: certificate.subject,
          issuer: certificate.issuer,
          serialNumber: certificate.serialNumber,
          notBefore: notBefore.toISOString(),
          notAfter: notAfter.toISOString(),
          fingerprintSha256: sha256Hex(der),
          validAtAssessmentTime: assessmentDate >= notBefore && assessmentDate <= notAfter,
        },
      });
    } catch {
      return {
        outcome: "invalid_material",
        detail: `Signer certificate material entry ${index} is not a parseable X.509 certificate.`,
        candidateCount: material.certificates.length,
        candidates,
      };
    }
  }

  const matches = candidates.filter((candidate) => candidate.digestSha256.equals(headerThumbprint));
  if (matches.length === 0) {
    return {
      outcome: "non_authorised_signer",
      detail: "No scoped signer certificate has the DER SHA-256 digest declared by x5t#S256.",
      candidateCount: candidates.length,
      candidates,
    };
  }
  if (matches.length > 1) {
    return {
      outcome: "ambiguous_signer",
      detail: "More than one scoped signer certificate has the declared DER SHA-256 digest; the pilot requires an unambiguous match.",
      candidateCount: candidates.length,
      candidates,
    };
  }
  return {
    outcome: "resolved",
    detail: "Exactly one scoped signer certificate matches the declared DER SHA-256 digest.",
    candidateCount: candidates.length,
    candidates,
    signer: matches[0],
  };
}

export interface AptitudeSignatureVerification {
  outcome: Extract<AptitudeSignerResolutionOutcome, "resolved" | "expired_signer" | "key_mismatch" | "invalid_signature">;
  detail: string;
  validAtAssessmentTime: boolean;
  p256: boolean;
  signatureBytes: number;
}

export function verifyAptitudeSignature(
  parsed: AptitudeJwsParseResult,
  signer: CandidateCertificate,
  assessmentDate: Date,
): AptitudeSignatureVerification {
  const notBefore = new Date(signer.certificate.validFrom);
  const notAfter = new Date(signer.certificate.validTo);
  const validAtAssessmentTime = assessmentDate >= notBefore && assessmentDate <= notAfter;
  if (!validAtAssessmentTime) {
    return {
      outcome: "expired_signer",
      detail: "The selected signer certificate is not valid at the assessment time.",
      validAtAssessmentTime,
      p256: false,
      signatureBytes: parsed.signatureBytes?.length ?? 0,
    };
  }
  const details = signer.certificate.publicKey.asymmetricKeyDetails;
  const p256 = signer.certificate.publicKey.asymmetricKeyType === "ec"
    && (details?.namedCurve === "prime256v1" || details?.namedCurve === "secp256r1" || details?.namedCurve === "P-256");
  if (!p256) {
    return {
      outcome: "key_mismatch",
      detail: "The selected signer certificate does not carry an EC P-256 public key for ES256.",
      validAtAssessmentTime,
      p256,
      signatureBytes: parsed.signatureBytes?.length ?? 0,
    };
  }
  if (!parsed.signingInput || !parsed.signatureBytes || parsed.signatureBytes.length !== 64) {
    return {
      outcome: "invalid_signature",
      detail: "The compact JWS does not carry a usable 64-byte ES256 signature over the original protected.payload bytes.",
      validAtAssessmentTime,
      p256,
      signatureBytes: parsed.signatureBytes?.length ?? 0,
    };
  }
  let verified = false;
  try {
    verified = verifySignature("sha256", parsed.signingInput, { key: signer.certificate.publicKey, dsaEncoding: "ieee-p1363" }, parsed.signatureBytes);
  } catch {
    verified = false;
  }
  return {
    outcome: verified ? "resolved" : "invalid_signature",
    detail: verified
      ? "The ES256 signature verifies over the original protected.payload bytes with the selected P-256 certificate."
      : "The ES256 signature does not verify over the original protected.payload bytes with the selected P-256 certificate.",
    validAtAssessmentTime,
    p256,
    signatureBytes: parsed.signatureBytes.length,
  };
}

export function signerMaterialScopeError(
  selection: AptitudeProfileSelection,
  material: ExternalSignerCertificateSet,
): string | undefined {
  if (material.profileId !== selection.id) {
    return `Signer material is scoped to profile ${material.profileId}, not the selected profile ${selection.id}.`;
  }
  if (material.requestedLoteType !== selection.requestedLoteType) {
    return `Signer material is scoped to requested LoTE type ${material.requestedLoteType}, not ${selection.requestedLoteType}.`;
  }
  if (typeof material.source !== "string" || material.source.trim().length === 0) {
    return "Signer material does not record the publication source that supplied the certificate set.";
  }
  if (typeof material.origin !== "string" || material.origin.trim().length === 0) {
    return "Signer material does not record its origin.";
  }
  if (typeof material.independentlyAuthenticated !== "boolean") {
    return "Signer material must state whether the set is independently authenticated.";
  }
  if (!Array.isArray(material.certificates) || material.certificates.length === 0) {
    return "Signer material does not contain certificate material; fingerprints or empty sets cannot verify a signature.";
  }
  if (material.certificates.length > MAX_SIGNER_CERTIFICATES) {
    return `Signer material exceeds the bounded maximum of ${MAX_SIGNER_CERTIFICATES} certificates.`;
  }
  return undefined;
}

/**
 * Return the paths of duplicate object member names in a JSON text. The walk
 * is intentionally small and only needs to identify duplicates; JSON.parse
 * remains the syntax authority.
 */
export function findDuplicateJsonMembers(text: string): string[] {
  let index = 0;
  const duplicates: string[] = [];
  const skipWhitespace = () => {
    while (index < text.length && /\s/.test(text[index])) index += 1;
  };
  const parseString = (): string => {
    const start = index;
    index += 1;
    while (index < text.length) {
      const character = text[index];
      if (character === "\\") {
        index += 2;
        continue;
      }
      if (character === '"') {
        index += 1;
        return JSON.parse(text.slice(start, index)) as string;
      }
      index += 1;
    }
    throw new Error("Unterminated JSON string.");
  };
  const parseValue = (path: string): void => {
    skipWhitespace();
    const character = text[index];
    if (character === "{") {
      parseObject(path);
      return;
    }
    if (character === "[") {
      parseArray(path);
      return;
    }
    if (character === '"') {
      parseString();
      return;
    }
    while (index < text.length && !/[\s,\]}]/.test(text[index])) index += 1;
  };
  const parseObject = (path: string): void => {
    index += 1;
    const seen = new Set<string>();
    skipWhitespace();
    if (text[index] === "}") {
      index += 1;
      return;
    }
    while (index < text.length) {
      skipWhitespace();
      if (text[index] !== '"') throw new Error("Expected a JSON object key.");
      const key = parseString();
      if (seen.has(key)) duplicates.push(path.length > 0 ? `${path}/${key}` : key);
      seen.add(key);
      skipWhitespace();
      if (text[index] !== ":") throw new Error("Expected a JSON object colon.");
      index += 1;
      parseValue(path.length > 0 ? `${path}/${key}` : key);
      skipWhitespace();
      if (text[index] === ",") {
        index += 1;
        continue;
      }
      if (text[index] === "}") {
        index += 1;
        return;
      }
      throw new Error("Expected a JSON object separator.");
    }
  };
  const parseArray = (path: string): void => {
    index += 1;
    skipWhitespace();
    if (text[index] === "]") {
      index += 1;
      return;
    }
    let position = 0;
    while (index < text.length) {
      parseValue(`${path}/${position}`);
      position += 1;
      skipWhitespace();
      if (text[index] === ",") {
        index += 1;
        continue;
      }
      if (text[index] === "]") {
        index += 1;
        return;
      }
      throw new Error("Expected a JSON array separator.");
    }
  };
  try {
    parseValue("");
  } catch {
    return [];
  }
  return duplicates;
}


export type { CandidateCertificate };
