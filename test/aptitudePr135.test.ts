import { sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { assessArtifactContent } from "../src/audit.js";
import { buildServer } from "../src/api/server.js";
import { assessCompactJades } from "../src/json/jades.js";
import {
  APTITUDE_PR135_LOTE_TYPES,
  aptitudeLoteTypeProfileById,
} from "../src/profiles/aptitudePr135.js";
import { assessAptitudeProfile } from "../src/profiles/aptitudePr135Assessment.js";
import { createBuildInfo } from "../src/provenance.js";
import type { AptitudeProfileAssessment, AptitudeProfileSelection } from "../src/types.js";
import {
  createPilotLoTE,
  createSelection,
  createSignerMaterial,
  createTestCertificate,
  issueTestCertificate,
  pilotCompactJws,
  signCompactJws,
  type TestCertificate,
} from "./helpers/aptitudeFixtures.js";

const ASSESSMENT_DATE = new Date("2026-12-02T12:00:00Z");

function compact(header: Record<string, unknown>, payload: unknown, certificate: TestCertificate): string {
  return signCompactJws(header, payload, certificate);
}

function segment(value: unknown): string {
  return Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");
}

function rawCompact(headerText: string, payloadText: string, certificate: TestCertificate): string {
  const headerSegment = Buffer.from(headerText).toString("base64url");
  const payloadSegment = Buffer.from(payloadText).toString("base64url");
  const signature = sign("sha256", Buffer.from(`${headerSegment}.${payloadSegment}`, "ascii"), {
    key: certificate.privateKey,
    dsaEncoding: "ieee-p1363",
  });
  return `${headerSegment}.${payloadSegment}.${signature.toString("base64url")}`;
}

function pilotResult(
  typeId: "pid" | "wallet" | "wrpac" | "wrprc" | "pub_eaa" | "registrar" | "eaa",
  certificate: TestCertificate,
  options: {
    header?: Record<string, unknown>;
    selection?: AptitudeProfileSelection;
    loTE?: Record<string, unknown>;
    contentType?: string;
    assessmentDate?: Date;
  } = {},
): AptitudeProfileAssessment {
  const typeProfile = aptitudeLoteTypeProfileById(typeId);
  return assessAptitudeProfile({
    compactJades: options.header
      ? compact({ alg: "ES256", iat: 1_796_205_600, "x5t#S256": certificate.x5tS256, ...options.header }, { LoTE: options.loTE ?? createPilotLoTE(typeProfile, certificate) }, certificate)
      : pilotCompactJws(options.loTE ?? createPilotLoTE(typeProfile, certificate), certificate),
    contentType: options.contentType ?? "application/jwt",
    selection: options.selection ?? createSelection(certificate, typeProfile),
    assessmentDate: options.assessmentDate ?? ASSESSMENT_DATE,
  });
}

function statusOf(result: AptitudeProfileAssessment, id: string): string | undefined {
  return result.checks.find((check) => check.id === id)?.status;
}

describe("APTITUDE PR #135 pilot profile", () => {
  it("keeps the generic x5c JAdES control working", () => {
    const certificate = createTestCertificate();
    const typeProfile = aptitudeLoteTypeProfileById("pid");
    const header = { alg: "ES256", iat: 1_796_205_600, x5c: [certificate.base64] };
    const compactJws = compact(header, { LoTE: createPilotLoTE(typeProfile, certificate) }, certificate);
    const result = assessCompactJades(compactJws, { LoTE: createPilotLoTE(typeProfile, certificate) }, {
      assessmentDate: ASSESSMENT_DATE,
      trustedSignerFingerprintsSha256: [certificate.fingerprintSha256],
    });
    expect(result.checks).toContainEqual(expect.objectContaining({
      id: "json_lote.signature.jades_cryptographic_verification_result",
      status: "pass",
    }));
    expect(result.checks).toContainEqual(expect.objectContaining({ id: "json_lote.signature.jades_signer_trust", status: "pass" }));
  });

  it("verifies a valid thumbprint-only pilot while strict findings remain for the same bytes", async () => {
    const certificate = createTestCertificate();
    const typeProfile = aptitudeLoteTypeProfileById("pid");
    const loTE = createPilotLoTE(typeProfile, certificate);
    const compactJws = pilotCompactJws(loTE, certificate);
    const result = await assessArtifactContent({
      content: compactJws,
      contentType: "application/jwt",
      strict: false,
      includeJsonLoteChecks: true,
      profile: createSelection(certificate, typeProfile),
    });
    expect(result.aptitudeProfile).toMatchObject({
      status: "PROCESS_PASSED",
      requestedLoteType: typeProfile.loteType,
      selection: "explicit",
      signerResolution: {
        outcome: "resolved",
        matchedBy: "x5t#S256_exact_der",
        signerFingerprintSha256: certificate.fingerprintSha256,
      },
      payload: { verified: true },
    });
    expect(result.aptitudeProfile?.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "aptitude.pr135.signature.signer_subject.country", status: "pass" }),
      expect.objectContaining({ id: "aptitude.pr135.signature.signer_subject.organization", status: "pass" }),
    ]));
    expect(result.ts119602.checks).toContainEqual(expect.objectContaining({
      id: "json_lote.signature.jades_signing_certificate_reference",
      status: "unsupported",
    }));
    expect(result.ts119602.checks).toContainEqual(expect.objectContaining({
      id: "ts119602.profile.pid_providers.scheme_information",
      status: "fail",
    }));

    const withoutProfile = await assessArtifactContent({
      content: compactJws,
      contentType: "application/jwt",
      strict: false,
      includeJsonLoteChecks: true,
    });
    expect(withoutProfile.aptitudeProfile).toBeUndefined();
    expect(withoutProfile.ts119602.checks).toContainEqual(expect.objectContaining({
      id: "json_lote.signature.jades_signing_certificate_reference",
      status: "unsupported",
    }));
  });

  it("dispatches the APTITUDE EAA type as an unsupported custom profile in the strict assessment", async () => {
    const certificate = createTestCertificate();
    const eaa = aptitudeLoteTypeProfileById("eaa");
    expect(eaa.loteType).toBe("http://aptitude-consortium.github.io/LoTEType/EAAProvidersList");
    const content = pilotCompactJws(createPilotLoTE(eaa, certificate), certificate);
    const strict = (profile?: AptitudeProfileSelection) => assessArtifactContent({
      content,
      contentType: "application/jwt",
      strict: false,
      includeJsonLoteChecks: true,
      profile,
    });

    const withoutProfile = await strict();
    expect(withoutProfile.ts119602.checks).toContainEqual(expect.objectContaining({
      id: "ts119602.profile.dispatch",
      status: "unsupported",
      evidence: expect.objectContaining({
        embeddedType: eaa.loteType,
        applicationProfile: "custom_or_unregistered",
        applicationProfileConformance: "not_established",
      }),
    }));
    // Not mistaken for an Annex D-I list: no Annex profile is selected and no Annex profile finding is produced.
    expect(withoutProfile.ts119602.checks).toContainEqual(expect.objectContaining({
      id: "ts119602.profile.selection",
      status: "not_checked",
      message: "No Annex D-I profile is selected from the embedded LoTE type.",
    }));
    const generic = ["ts119602.profile.dispatch", "ts119602.profile.selection"];
    expect(withoutProfile.ts119602.checks.filter((check) => check.id.startsWith("ts119602.profile.") && !generic.includes(check.id))).toEqual([]);
    expect(withoutProfile.ts119602.conformanceLevel).not.toBe("conformant");

    // Selecting the pilot adds its own result and leaves the strict findings unchanged.
    const withProfile = await strict(createSelection(certificate, eaa));
    expect(withProfile.aptitudeProfile?.status).toBe("PROCESS_PASSED");
    expect(withProfile.ts119602.checks.map((check) => [check.id, check.status])).toEqual(
      withoutProfile.ts119602.checks.map((check) => [check.id, check.status]),
    );
  });

  it("produces one valid fixture for every pilot type", () => {
    const certificate = createTestCertificate();
    const results = APTITUDE_PR135_LOTE_TYPES.map((typeProfile) => ({
      id: typeProfile.id,
      result: pilotResult(typeProfile.id, certificate),
    }));
    for (const entry of results) {
      expect(entry.result.status, entry.id).toBe("PROCESS_PASSED");
      expect(entry.result.checks.filter((check) => check.status === "fail"), entry.id).toEqual([]);
    }
  });

  it("uses the corrected WRPRC StatusDeterminationApproach, not the TS 119 602 typo", () => {
    const certificate = createTestCertificate();
    const loTE = createPilotLoTE(aptitudeLoteTypeProfileById("wrprc"), certificate);
    const information = loTE.ListAndSchemeInformation as Record<string, unknown>;
    expect(information.StatusDeterminationApproach).toBe("http://uri.etsi.org/19602/WRPRCProvidersList/StatusDetn/EU");
    information.StatusDeterminationApproach = "http://uri.etsi.org/19602/WRPRCrovidersList/StatusDetn/EU";
    const result = pilotResult("wrprc", certificate, { loTE });
    expect(statusOf(result, "aptitude.pr135.lote.status_determination_approach")).toBe("fail");
  });

  it("rejects missing, malformed and mismatched thumbprints with distinct outcomes", () => {
    const certificate = createTestCertificate();
    const other = createTestCertificate();
    const missing = pilotResult("pid", certificate, { header: { "x5t#S256": undefined } });
    expect(missing.signerResolution.outcome).toBe("invalid_reference_encoding");
    expect(missing.status).toBe("PROCESS_FAILED");

    const malformed = pilotResult("pid", certificate, { header: { "x5t#S256": "not-a-digest" } });
    expect(malformed.signerResolution.outcome).toBe("invalid_reference_encoding");
    expect(statusOf(malformed, "aptitude.pr135.signature.protected_header")).toBe("fail");

    const wrong = pilotResult("pid", certificate, { header: { "x5t#S256": other.x5tS256 } });
    expect(wrong.signerResolution.outcome).toBe("non_authorised_signer");
    expect(wrong.status).toBe("PROCESS_FAILED");
  });

  it("distinguishes missing, wrong, ambiguous and DER-variant signer sets", () => {
    const certificate = createTestCertificate();
    const typeProfile = aptitudeLoteTypeProfileById("pid");
    const loTE = createPilotLoTE(typeProfile, certificate);
    const absent = assessAptitudeProfile({
      compactJades: pilotCompactJws(loTE, certificate),
      contentType: "application/jwt",
      selection: { id: "aptitude-pr135-1941b7f", requestedLoteType: typeProfile.loteType },
      assessmentDate: ASSESSMENT_DATE,
    });
    expect(absent.signerResolution.outcome).toBe("missing_material");

    const wrongSet = createTestCertificate();
    expect(pilotResult("pid", certificate, {
      selection: createSelection(wrongSet, typeProfile),
    }).signerResolution.outcome).toBe("non_authorised_signer");

    const ambiguous = pilotResult("pid", certificate, {
      selection: createSelection(certificate, typeProfile, { certificates: [certificate.base64, certificate.base64] }),
    });
    expect(ambiguous.signerResolution.outcome).toBe("ambiguous_signer");
    expect(ambiguous.status).toBe("PROCESS_FAILED");

    const sameKeyOtherDer = issueTestCertificate(certificate.privateKey, certificate.publicKey, {
      serial: 2,
      commonName: "Same key different DER certificate",
    });
    const onlyDifferentDer = pilotResult("pid", certificate, {
      selection: createSelection(sameKeyOtherDer, typeProfile),
    });
    expect(onlyDifferentDer.signerResolution.outcome).toBe("non_authorised_signer");
    const bothDer = pilotResult("pid", certificate, {
      selection: createSelection(certificate, typeProfile, { certificates: [sameKeyOtherDer.base64, certificate.base64] }),
    });
    expect(bothDer.status).toBe("PROCESS_PASSED");
    expect(bothDer.signerResolution.signerFingerprintSha256).toBe(certificate.fingerprintSha256);
  });

  it("rejects material and payload type scope mismatches distinctly", () => {
    const certificate = createTestCertificate();
    const pid = aptitudeLoteTypeProfileById("pid");
    const wallet = aptitudeLoteTypeProfileById("wallet");
    const wrongMaterialScope = pilotResult("pid", certificate, {
      selection: {
        id: "aptitude-pr135-1941b7f",
        requestedLoteType: pid.loteType,
        signerMaterial: createSignerMaterial(certificate, wallet),
      },
    });
    expect(wrongMaterialScope.signerResolution.outcome).toBe("wrong_scope");
    expect(wrongMaterialScope.status).toBe("PROCESS_FAILED");

    const payloadTypeMismatch = pilotResult("wallet", certificate, {
      selection: createSelection(certificate, wallet),
      loTE: createPilotLoTE(pid, certificate),
    });
    expect(payloadTypeMismatch.status).toBe("PROCESS_FAILED");
    expect(statusOf(payloadTypeMismatch, "aptitude.pr135.lote.type")).toBe("fail");
    expect(payloadTypeMismatch.subStatus).toBe("LOTE_TYPE_MISMATCH");
  });

  it("rejects an expired signer at the assessment time even when iat is inside validity", () => {
    const expired = createTestCertificate({
      notBefore: new Date("2020-01-01T00:00:00Z"),
      notAfter: new Date("2021-01-01T00:00:00Z"),
    });
    const result = pilotResult("pid", expired);
    expect(result.signerResolution.outcome).toBe("expired_signer");
    expect(result.status).toBe("PROCESS_FAILED");
    expect(statusOf(result, "aptitude.pr135.signature.signer_validity")).toBe("fail");
    expect(statusOf(result, "aptitude.pr135.signature.verification")).toBe("not_checked");
  });

  it("does not resolve or verify a signer when the protected header is invalid", () => {
    const certificate = createTestCertificate();
    for (const header of [{ alg: "none" }, { crit: ["exp"], exp: 1_796_205_600 }]) {
      const result = pilotResult("pid", certificate, { header });
      expect(result.status).toBe("PROCESS_FAILED");
      expect(result.payload.verified).toBe(false);
      expect(result.payload.loTEType).toBeUndefined();
      expect(result.signerResolution.outcome).toBe("invalid_header");
      expect(statusOf(result, "aptitude.pr135.signature.signer_material")).toBe("not_checked");
      expect(statusOf(result, "aptitude.pr135.signature.verification")).toBe("not_checked");
      expect(result.checks.some((check) => check.id.startsWith("aptitude.pr135.lote."))).toBe(false);
    }
  });

  it("does not use duplicate header or claim members as verified payload data", () => {
    const certificate = createTestCertificate();
    const pid = aptitudeLoteTypeProfileById("pid");
    const loTE = createPilotLoTE(pid, certificate);
    const selection = createSelection(certificate, pid);
    const payloadText = JSON.stringify({ LoTE: loTE });

    const duplicateHeaderText = `{"alg":"ES256","iat":1796205600,"x5t#S256":"${certificate.x5tS256}","alg":"ES256"}`;
    const duplicateHeader = assessAptitudeProfile({
      compactJades: rawCompact(duplicateHeaderText, payloadText, certificate),
      contentType: "application/jwt",
      selection,
      assessmentDate: ASSESSMENT_DATE,
    });
    expect(duplicateHeader.payload.verified).toBe(false);
    expect(duplicateHeader.payload.loTEType).toBeUndefined();
    expect(duplicateHeader.signerResolution.outcome).toBe("invalid_header");
    expect(duplicateHeader.checks.some((check) => check.id.startsWith("aptitude.pr135.lote."))).toBe(false);

    const duplicatePayloadText = `{"LoTE":${JSON.stringify(loTE)},"LoTE":${JSON.stringify(loTE)}}`;
    const headerText = JSON.stringify({ alg: "ES256", iat: 1_796_205_600, "x5t#S256": certificate.x5tS256 });
    const duplicatePayload = assessAptitudeProfile({
      compactJades: rawCompact(headerText, duplicatePayloadText, certificate),
      contentType: "application/jwt",
      selection,
      assessmentDate: ASSESSMENT_DATE,
    });
    expect(duplicatePayload.status).toBe("PROCESS_FAILED");
    expect(duplicatePayload.payload.verified).toBe(false);
    expect(duplicatePayload.payload.loTEType).toBeUndefined();
    expect(duplicatePayload.checks.some((check) => check.id.startsWith("aptitude.pr135.lote."))).toBe(false);
  });

  it("rejects payload and header tampering over the original signing input", () => {
    const certificate = createTestCertificate();
    const typeProfile = aptitudeLoteTypeProfileById("pid");
    const compactJws = pilotCompactJws(createPilotLoTE(typeProfile, certificate), certificate);
    const [headerSegment, payloadSegment, signatureSegment] = compactJws.split(".");
    const tamperedPayload = JSON.parse(Buffer.from(payloadSegment, "base64url").toString("utf8")) as Record<string, unknown>;
    (tamperedPayload.LoTE as Record<string, unknown>).extra = "tampered";
    const payloadTampered = `${headerSegment}.${segment(tamperedPayload)}.${signatureSegment}`;
    const payloadResult = assessAptitudeProfile({
      compactJades: payloadTampered,
      contentType: "application/jwt",
      selection: createSelection(certificate, typeProfile),
      assessmentDate: ASSESSMENT_DATE,
    });
    expect(payloadResult.signerResolution.outcome).toBe("invalid_signature");
    expect(payloadResult.status).toBe("PROCESS_FAILED");

    const tamperedHeader = JSON.parse(Buffer.from(headerSegment, "base64url").toString("utf8")) as Record<string, unknown>;
    tamperedHeader.iat = Number(tamperedHeader.iat) + 1;
    const headerTampered = `${segment(tamperedHeader)}.${payloadSegment}.${signatureSegment}`;
    const headerResult = assessAptitudeProfile({
      compactJades: headerTampered,
      contentType: "application/jwt",
      selection: createSelection(certificate, typeProfile),
      assessmentDate: ASSESSMENT_DATE,
    });
    expect(headerResult.signerResolution.outcome).toBe("invalid_signature");
  });

  it("rejects duplicate JSON members in the protected header and payload", () => {
    const certificate = createTestCertificate();
    const typeProfile = aptitudeLoteTypeProfileById("pid");
    const loTE = createPilotLoTE(typeProfile, certificate);
    const headerText = `{"alg":"ES256","iat":1796205600,"x5t#S256":"${certificate.x5tS256}","alg":"ES256"}`;
    const headerSegment = Buffer.from(headerText).toString("base64url");
    const payloadSegment = segment({ LoTE: loTE });
    const duplicateHeader = assessAptitudeProfile({
      compactJades: `${headerSegment}.${payloadSegment}.${"A".repeat(86)}`,
      contentType: "application/jwt",
      selection: createSelection(certificate, typeProfile),
      assessmentDate: ASSESSMENT_DATE,
    });
    expect(duplicateHeader.checks).toContainEqual(expect.objectContaining({
      id: "aptitude.pr135.signature.compact_serialization",
      status: "fail",
    }));

    const duplicatePayloadText = `{"LoTE":${JSON.stringify(loTE)},"LoTE":${JSON.stringify(loTE)}}`;
    const duplicatePayload = assessAptitudeProfile({
      compactJades: `${segment({ alg: "ES256", iat: 1_796_205_600, "x5t#S256": certificate.x5tS256 })}.${Buffer.from(duplicatePayloadText).toString("base64url")}.${"A".repeat(86)}`,
      contentType: "application/jwt",
      selection: createSelection(certificate, typeProfile),
      assessmentDate: ASSESSMENT_DATE,
    });
    expect(duplicatePayload.checks).toContainEqual(expect.objectContaining({
      id: "aptitude.pr135.signature.compact_serialization",
      status: "fail",
    }));
  });

  it("rejects forbidden certificate bindings, detached payloads, unencoded payloads and unsupported critical headers", () => {
    const certificate = createTestCertificate();
    const typeProfile = aptitudeLoteTypeProfileById("pid");
    const loTE = createPilotLoTE(typeProfile, certificate);
    for (const binding of ["x5c", "kid", "x5u", "jku"]) {
      const result = pilotResult("pid", certificate, { header: { [binding]: binding === "x5c" ? [certificate.base64] : "https://example.test/key" } });
      expect(result.status, binding).toBe("PROCESS_FAILED");
      expect(result.checks, binding).toContainEqual(expect.objectContaining({
        id: "aptitude.pr135.signature.compact_serialization",
        status: "fail",
      }));
    }

    const headerSegment = segment({ alg: "ES256", iat: 1_796_205_600, "x5t#S256": certificate.x5tS256 });
    const payloadSegment = segment({ LoTE: loTE });
    const detached = assessAptitudeProfile({
      compactJades: `${headerSegment}..${"A".repeat(86)}`,
      contentType: "application/jwt",
      selection: createSelection(certificate, typeProfile),
      assessmentDate: ASSESSMENT_DATE,
    });
    expect(detached.status).toBe("PROCESS_FAILED");

    const unencoded = pilotResult("pid", certificate, { header: { b64: false } });
    expect(unencoded.status).toBe("PROCESS_FAILED");

    const unsupportedCrit = pilotResult("pid", certificate, { header: { crit: ["exp"], exp: 1_796_205_600 } });
    expect(unsupportedCrit.status).toBe("PROCESS_FAILED");
    expect(statusOf(unsupportedCrit, "aptitude.pr135.signature.protected_header")).toBe("fail");
    expect(unsupportedCrit.checks.some((check) => JSON.stringify(check.evidence).includes("unsupported_critical_header"))).toBe(true);

    const malformed = compact({ alg: "ES256", iat: 1_796_205_600, "x5t#S256": certificate.x5tS256, b64: false }, { LoTE: loTE }, certificate);
    expect(assessAptitudeProfile({
      compactJades: malformed,
      contentType: "application/jwt",
      selection: createSelection(certificate, typeProfile),
      assessmentDate: ASSESSMENT_DATE,
    }).status).toBe("PROCESS_FAILED");
  });

  it("rejects algorithms and keys that do not match ES256", () => {
    const certificate = createTestCertificate();
    const pid = aptitudeLoteTypeProfileById("pid");
    const wrongAlg = pilotResult("pid", certificate, { header: { alg: "ES384" } });
    expect(wrongAlg.status).toBe("PROCESS_FAILED");

    const p384 = createTestCertificate({ curve: "P-384" });
    const wrongKey = pilotResult("pid", p384, { selection: createSelection(p384, pid) });
    expect(wrongKey.signerResolution.outcome).toBe("key_mismatch");
    expect(wrongKey.status).toBe("PROCESS_FAILED");
  });

  it("keeps the TrustedEntitiesList absence distinction and fresh/expired date semantics", () => {
    const certificate = createTestCertificate();
    const pid = aptitudeLoteTypeProfileById("pid");
    const absent = pilotResult("pid", certificate, { loTE: createPilotLoTE(pid, certificate, { includeTrustedEntities: false }) });
    expect(absent.status).toBe("PROCESS_PASSED");
    expect(statusOf(absent, "aptitude.pr135.lote.trusted_entities_list")).toBe("pass");

    const emptyLoTE = createPilotLoTE(pid, certificate);
    emptyLoTE.TrustedEntitiesList = [];
    const empty = pilotResult("pid", certificate, { loTE: emptyLoTE });
    expect(empty.status).toBe("PROCESS_FAILED");
    expect(statusOf(empty, "aptitude.pr135.lote.trusted_entities_list")).toBe("fail");

    const expiredLoTE = createPilotLoTE(pid, certificate, { nextUpdate: "2026-11-15T10:00:00Z" });
    const expired = pilotResult("pid", certificate, { loTE: expiredLoTE });
    expect(expired.status).toBe("PROCESS_FAILED");
    expect(expired.subStatus).toBe("LOTE_EXPIRED");
  });

  it("fails the pilot when a service lacks ServiceInformation or is not an object", () => {
    const certificate = createTestCertificate();
    const pid = aptitudeLoteTypeProfileById("pid");
    const withService = (service: unknown) => {
      const loTE = createPilotLoTE(pid, certificate);
      ((loTE.TrustedEntitiesList as unknown[])[0] as Record<string, unknown>).TrustedEntityServices = [service];
      return pilotResult("pid", certificate, { loTE });
    };
    const valid = (((createPilotLoTE(pid, certificate).TrustedEntitiesList as unknown[])[0] as Record<string, unknown>).TrustedEntityServices as unknown[])[0] as Record<string, unknown>;

    for (const service of [{}, { ServiceInformation: "not an object" }, { ...valid, ServiceInformation: undefined }]) {
      const result = withService(service);
      expect(result.status).toBe("PROCESS_FAILED");
      expect(statusOf(result, "aptitude.pr135.entity.0.service.0.service_information")).toBe("fail");
      // Nothing is checked inside a ServiceInformation that is not there.
      expect(result.checks.some((check) => check.id === "aptitude.pr135.entity.0.service.0.service_type_identifier")).toBe(false);
    }

    const notAnObject = withService("not a service");
    expect(notAnObject.status).toBe("PROCESS_FAILED");
    expect(statusOf(notAnObject, "aptitude.pr135.entity.0.service.0.structure")).toBe("fail");
  });

  it("rejects unrecognized critical service extensions and enforces the Wallet extension", () => {
    const certificate = createTestCertificate();
    const wallet = aptitudeLoteTypeProfileById("wallet");
    const loTE = createPilotLoTE(wallet, certificate);
    const service = (((loTE.TrustedEntitiesList as unknown[])[0] as Record<string, unknown>).TrustedEntityServices as unknown[])[0] as Record<string, unknown>;
    const information = service.ServiceInformation as Record<string, unknown>;
    information.ServiceInformationExtensions = [{ Critical: true, UnrecognizedExtension: "value" }];
    const result = pilotResult("wallet", certificate, { loTE });
    expect(result.status).toBe("PROCESS_FAILED");
    expect(statusOf(result, "aptitude.pr135.entity.0.service.0.service_extensions")).toBe("fail");

    const withoutExtension = createPilotLoTE(wallet, certificate);
    const serviceWithout = (((withoutExtension.TrustedEntitiesList as unknown[])[0] as Record<string, unknown>).TrustedEntityServices as unknown[])[0] as Record<string, unknown>;
    delete (serviceWithout.ServiceInformation as Record<string, unknown>).ServiceInformationExtensions;
    expect(pilotResult("wallet", certificate, { loTE: withoutExtension }).status).toBe("PROCESS_FAILED");
  });

  it("rejects a service identity that is not a certificate and a service without ServiceInformation", () => {
    const certificate = createTestCertificate();
    const pid = aptitudeLoteTypeProfileById("pid");
    const serviceOf = (loTE: Record<string, unknown>) => (((loTE.TrustedEntitiesList as unknown[])[0] as Record<string, unknown>)
      .TrustedEntityServices as unknown[])[0] as Record<string, unknown>;

    const notCertificate = createPilotLoTE(pid, certificate);
    (serviceOf(notCertificate).ServiceInformation as Record<string, unknown>).ServiceDigitalIdentity = {
      X509Certificates: [{ val: certificate.base64 }, { val: Buffer.from("not-a-cert").toString("base64") }],
    };
    const identityResult = pilotResult("pid", certificate, { loTE: notCertificate });
    expect(identityResult.status).toBe("PROCESS_FAILED");
    expect(identityResult.checks.find((check) => check.id === "aptitude.pr135.entity.0.service.0.service_digital_identity"))
      .toMatchObject({ status: "fail", evidence: { certificateCount: 2, unparseableIndexes: [1] } });

    const noInformation = createPilotLoTE(pid, certificate);
    delete serviceOf(noInformation).ServiceInformation;
    const informationResult = pilotResult("pid", certificate, { loTE: noInformation });
    expect(informationResult.status).toBe("PROCESS_FAILED");
    expect(statusOf(informationResult, "aptitude.pr135.entity.0.service.0.service_information")).toBe("fail");
  });

  it("retains PuB-EAA history by SKI without treating withdrawn history as current trust", () => {
    const certificate = createTestCertificate();
    const pubEaa = aptitudeLoteTypeProfileById("pub_eaa");
    const loTE = createPilotLoTE(pubEaa, certificate);
    const service = (((loTE.TrustedEntitiesList as unknown[])[0] as Record<string, unknown>).TrustedEntityServices as unknown[])[0] as Record<string, unknown>;
    const history = (service.ServiceHistory as unknown[])[0] as Record<string, unknown>;
    const historyIdentity = history.ServiceDigitalIdentity as Record<string, unknown>;
    historyIdentity.X509Certificates = [{ val: certificate.base64 }];
    const result = pilotResult("pub_eaa", certificate, { loTE });
    expect(result.status).toBe("PROCESS_FAILED");
    expect(statusOf(result, "aptitude.pr135.entity.0.service.0.history.0.identity_certificate")).toBe("fail");

    const withdrawn = createPilotLoTE(pubEaa, certificate, { serviceStatus: pubEaa.allowedServiceStatuses[1] });
    const withdrawnResult = pilotResult("pub_eaa", certificate, { loTE: withdrawn });
    expect(statusOf(withdrawnResult, "aptitude.pr135.entity.0.service.0.current_operational_service")).toBe("not_applicable");
    expect(withdrawnResult.checks.find((check) => check.id === "aptitude.pr135.entity.0.service.0.current_operational_service")?.evidence).toMatchObject({ operational: false });
  });

  it("judges a backdated PuB-EAA status by the LoTE that introduced it", () => {
    const certificate = createTestCertificate();
    const pubEaa = aptitudeLoteTypeProfileById("pub_eaa");
    const serviceOf = (loTE: Record<string, unknown>) => ((((loTE.TrustedEntitiesList as unknown[])[0] as Record<string, unknown>)
      .TrustedEntityServices as unknown[])[0] as Record<string, unknown>).ServiceInformation as Record<string, unknown>;
    const listOf = (loTE: Record<string, unknown>) => loTE.ListAndSchemeInformation as Record<string, unknown>;
    const prior = createPilotLoTE(pubEaa, certificate);
    const successor = (status?: string) => {
      const loTE = createPilotLoTE(pubEaa, certificate, { serviceStatus: status });
      Object.assign(listOf(loTE), { LoTESequenceNumber: 2, ListIssueDateTime: "2026-12-01T10:00:00Z" });
      return loTE;
    };
    const assess = (loTE: Record<string, unknown>, priors: Record<string, unknown>[]) => assessAptitudeProfile({
      compactJades: pilotCompactJws(loTE, certificate),
      contentType: "application/jwt",
      selection: createSelection(certificate, pubEaa),
      assessmentDate: ASSESSMENT_DATE,
      priorArtifacts: priors.map((entry, index) => ({ content: pilotCompactJws(entry, certificate), source: `prior-${index}.jwt` })),
    });
    const id = "aptitude.pr135.entity.0.service.0.status_starting_time_publication";
    const finding = (result: AptitudeProfileAssessment) => result.checks.find((check) => check.id === id);

    const unchanged = assess(successor(), [prior]);
    expect(unchanged.status).toBe("PROCESS_PASSED");
    expect(finding(unchanged)).toMatchObject({ status: "pass", evidence: { unchangedStatus: true, priorSource: "prior-0.jwt" } });
    // Only the current LoTE is ruled out: the predecessor may itself have carried the status over.
    expect(finding(unchanged)?.message).toContain("this LoTE did not introduce the status; that LoTE or an earlier one did");

    const changed = assess(successor(pubEaa.allowedServiceStatuses[1]), [prior]);
    expect(changed.status).toBe("PROCESS_FAILED");
    expect(finding(changed)).toMatchObject({ status: "fail", evidence: { newOrChangedStatus: true, priorStatus: pubEaa.allowedServiceStatuses[0] } });

    const other = createTestCertificate();
    const withoutService = createPilotLoTE(pubEaa, other);
    expect(finding(assess(successor(), [withoutService]))).toMatchObject({ status: "fail", evidence: { priorServicePresent: false } });

    expect(finding(assess(successor(), []))).toMatchObject({ status: "not_checked", evidence: { missingInput: expect.stringContaining("earlier pilot LoTE") } });

    const notImmediate = createPilotLoTE(pubEaa, certificate);
    Object.assign(listOf(notImmediate), { LoTESequenceNumber: 0 });
    expect(finding(assess(successor(), [notImmediate]))?.status).toBe("inconclusive");

    // A current service with no certificate is missing input, not contradictory history.
    const noCertificate = successor();
    serviceOf(noCertificate).ServiceDigitalIdentity = { X509Certificates: [] };
    const unmatched = finding(assess(noCertificate, [prior]));
    expect(unmatched).toMatchObject({ status: "inconclusive", evidence: { missingInput: "ServiceDigitalIdentity certificate of the current service" } });
    expect(unmatched?.evidence).not.toHaveProperty("contradictoryHistory");

    const issuedLater = createPilotLoTE(pubEaa, certificate);
    Object.assign(listOf(issuedLater), { ListIssueDateTime: "2026-12-02T10:00:00Z" });
    expect(finding(assess(successor(), [issuedLater]))).toMatchObject({
      status: "inconclusive",
      message: expect.stringContaining("not issued earlier than this one"),
      evidence: { contradictoryHistory: true },
    });

    const disagreeing = createPilotLoTE(pubEaa, certificate, { serviceStatus: pubEaa.allowedServiceStatuses[1] });
    expect(finding(assess(successor(), [prior, disagreeing]))).toMatchObject({
      status: "inconclusive",
      message: expect.stringContaining("disagree about this service"),
      evidence: { contradictoryHistory: true },
    });

    const first = createPilotLoTE(pubEaa, certificate);
    serviceOf(first).StatusStartingTime = "2026-10-01T10:00:00Z";
    expect(finding(assess(first, []))).toMatchObject({ status: "fail", evidence: { introducingSequence: 1 } });
  });

  it("enforces the pinned signer countryName and SchemeOperatorName constraints", () => {
    const pid = aptitudeLoteTypeProfileById("pid");
    const wrongOrganization = createTestCertificate({ organization: "Different Operator" });
    const organizationResult = pilotResult("pid", wrongOrganization, {
      selection: createSelection(wrongOrganization, pid),
    });
    expect(organizationResult.status).toBe("PROCESS_FAILED");
    expect(statusOf(organizationResult, "aptitude.pr135.signature.signer_subject.country")).toBe("pass");
    expect(statusOf(organizationResult, "aptitude.pr135.signature.signer_subject.organization")).toBe("fail");

    const wrongCountry = createTestCertificate({ country: "DE" });
    const countryResult = pilotResult("pid", wrongCountry, {
      selection: createSelection(wrongCountry, pid),
    });
    expect(countryResult.status).toBe("PROCESS_FAILED");
    expect(statusOf(countryResult, "aptitude.pr135.signature.signer_subject.country")).toBe("fail");
    expect(statusOf(countryResult, "aptitude.pr135.signature.signer_subject.organization")).toBe("pass");
  });

  it("reports an absent media type as not checked rather than passing the pilot", () => {
    const certificate = createTestCertificate();
    const result = pilotResult("pid", certificate, { contentType: "" });
    expect(statusOf(result, "aptitude.pr135.media_type")).toBe("not_checked");
    expect(result.status).toBe("not_checked");
    expect(result.payload.verified).toBe(true);
  });

  it("accepts the explicit profile through the artifact content API and rejects an unknown profile", async () => {
    const certificate = createTestCertificate();
    const typeProfile = aptitudeLoteTypeProfileById("pid");
    const content = pilotCompactJws(createPilotLoTE(typeProfile, certificate), certificate);
    const app = await buildServer({ build: createBuildInfo({ version: "0.1.0" }) });
    const accepted = await app.inject({
      method: "POST",
      url: "/api/audit/artifact",
      payload: {
        content,
        contentType: "application/jwt",
        options: { strict: false, includeJsonLoteChecks: true },
        profile: createSelection(certificate, typeProfile),
      },
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().result.aptitudeProfile).toMatchObject({
      status: "PROCESS_PASSED",
      profileId: "aptitude-pr135-1941b7f",
    });

    const rejected = await app.inject({
      method: "POST",
      url: "/api/audit/artifact",
      payload: {
        content,
        contentType: "application/jwt",
        options: { strict: false, includeJsonLoteChecks: true },
        profile: { id: "unknown-profile", requestedLoteType: typeProfile.loteType },
      },
    });
    expect(rejected.statusCode).toBe(400);
    await app.close();
  });

  it("never infers the profile from hostname, media type or embedded LoTEType", async () => {
    const certificate = createTestCertificate();
    const pid = aptitudeLoteTypeProfileById("pid");
    const result = await assessArtifactContent({
      content: pilotCompactJws(createPilotLoTE(pid, certificate), certificate),
      source: "https://oja.aptitude.example/publications/pid-providers",
      contentType: "application/jwt",
      strict: false,
      includeJsonLoteChecks: true,
    });
    expect(result.aptitudeProfile).toBeUndefined();
    expect(result.ts119602Classification.profile).toBe("pid_providers");
  });
});

describe("pilot strict parser details", () => {
  it("rejects duplicate protected-header members even when the generic parser accepts them", () => {
    const certificate = createTestCertificate();
    const typeProfile = aptitudeLoteTypeProfileById("pid");
    const loTE = createPilotLoTE(typeProfile, certificate);
    const headerSegment = Buffer.from(`{"alg":"ES256","iat":1796205600,"x5t#S256":"${certificate.x5tS256}","alg":"ES256"}`).toString("base64url");
    const result = assessAptitudeProfile({
      compactJades: `${headerSegment}.${segment({ LoTE: loTE })}.${"A".repeat(86)}`,
      contentType: "application/jwt",
      selection: createSelection(certificate, typeProfile),
      assessmentDate: ASSESSMENT_DATE,
    });
    expect(result.checks).toContainEqual(expect.objectContaining({
      id: "aptitude.pr135.signature.compact_serialization",
      category: "signature",
      status: "fail",
    }));
  });
});
