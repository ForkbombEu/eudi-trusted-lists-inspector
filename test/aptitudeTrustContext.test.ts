import { once } from "node:events";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { assessArtifactContent, runAuditFromContent } from "../src/audit.js";
import { renderMarkdownReport } from "../src/report/markdownReport.js";
import { createResultAxisBlocks } from "../src/report/findingPresentation.js";
import {
  APTITUDE_EAA_LOTE_TYPE,
  assessAnchorEquivalence,
  assessAptitudeTrustContext,
  assessPivotPolicy,
  classifyEaaTypeRoute,
  dispatchQeaaRoute,
  isEuRegisteredProviderListType,
  matchActorIdentity,
  signerIdentitiesEqual,
  type AptitudeTrustContextAssessment,
  type AptitudeTrustContextEvidence,
  type ArtifactScope,
  type AuthorisedSignerSet,
  type SignerIdentity,
  type TrustActorCertificate,
} from "../src/profiles/aptitudeTrustContext.js";
import { APTITUDE_PR135_PROFILE_ID, aptitudeLoteTypeProfileById } from "../src/profiles/aptitudePr135.js";
import { createPilotLoTE, createSelection, createTestCertificate, pilotCompactJws, signCompactJws, type TestCertificate } from "./helpers/aptitudeFixtures.js";
import type { AptitudeProfileSelection } from "../src/types.js";

const PID_TYPE = aptitudeLoteTypeProfileById("pid").loteType;
const EAA_Q = "http://uri.etsi.org/TrstSvc/Svctype/EAA/Q";
const EAA = "http://uri.etsi.org/TrstSvc/Svctype/EAA";

const scope: ArtifactScope = {
  profileId: APTITUDE_PR135_PROFILE_ID,
  requestedLoteType: PID_TYPE,
  territory: "IT",
  source: "https://oja.aptitude.example/pid/IT",
};

const listSigner: SignerIdentity = {
  role: "list_signer",
  subject: "CN=PID List Signer,O=Example,C=IT",
  certificateFingerprintSha256: "a".repeat(64),
  publicKeySha256: "b".repeat(64),
};

function signerSet(overrides: Partial<AuthorisedSignerSet> = {}): AuthorisedSignerSet {
  return {
    scope,
    role: "list_signer",
    signers: [listSigner],
    materialSource: "https://oja.aptitude.example/pid/IT",
    materialIndependentlyAuthenticated: false,
    origin: "unsigned local OJA capture",
    ...overrides,
  };
}

const parentSigner: SignerIdentity = {
  role: "pointer_parent",
  subject: "CN=Index Signer,O=Example,C=IT",
  certificateFingerprintSha256: "e".repeat(64),
};

function parentSignerSet(overrides: Partial<AuthorisedSignerSet> = {}): AuthorisedSignerSet {
  return {
    scope: { ...scope, source: "https://index.example/lotl" },
    role: "pointer_parent",
    signers: [parentSigner],
    materialSource: "https://index.example/lotl",
    materialIndependentlyAuthenticated: false,
    origin: "local parent fixture",
    ...overrides,
  };
}

function parentPointer(overrides: Record<string, unknown> = {}) {
  return {
    discovery: "index_child" as const,
    parentSource: "https://index.example/lotl",
    parentSignature: { integrity: "valid" as const, signer: parentSigner },
    parentAuthorisedSignerSet: parentSignerSet(),
    locationMatchesParent: true,
    parentTypeMatchesRequest: true,
    declaredScope: scope,
    ...overrides,
  };
}

function baseEvidence(overrides: Partial<AptitudeTrustContextEvidence> = {}): AptitudeTrustContextEvidence {
  return {
    target: scope,
    discovery: "direct",
    signature: { integrity: "valid", signer: listSigner, algorithm: "ES256", signedContentSha256: "c".repeat(64) },
    oja: {
      assumption: "unsigned_oja_discovery",
      source: "https://oja.aptitude.example/publications",
      origin: "unsigned local OJA capture",
      independentlyAuthenticated: false,
    },
    authorisedSigners: [signerSet()],
    ...overrides,
  };
}

function axis(result: AptitudeTrustContextAssessment, name: keyof AptitudeTrustContextAssessment["axes"]) {
  return result.axes[name];
}

describe("APTITUDE scoped trust context", () => {
  it("passes signature integrity while keeping OJA unauthenticated and pilot authority separate", () => {
    const result = assessAptitudeTrustContext(baseEvidence());
    expect(axis(result, "signatureIntegrity").outcome).toBe("pass");
    expect(axis(result, "signerAuthorisation")).toMatchObject({
      outcome: "pass",
      authority: "pilot_bootstrap_only",
    });
    expect(axis(result, "pointerConsistency").outcome).toBe("not_applicable");
    expect(result.bootstrap).toMatchObject({ ojaAuthenticated: false, conclusion: "pilot_bootstrap_only" });
    expect(result.pilotAuthority).toBe("not_established");
    expect(result.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "aptitude.trust.oja.authentication", status: "not_checked", evidence: expect.objectContaining({ ojaAuthenticated: false }) }),
      expect.objectContaining({ id: "aptitude.trust.institutional.authority", status: "not_checked" }),
    ]));
  });

  it("rejects a wrong signer, missing certificate material and a claimed OJA authentication", () => {
    const wrong = assessAptitudeTrustContext(baseEvidence({
      signature: { integrity: "valid", signer: { ...listSigner, certificateFingerprintSha256: "d".repeat(64) } },
    }));
    expect(axis(wrong, "signerAuthorisation").outcome).toBe("fail");

    const missing = assessAptitudeTrustContext(baseEvidence({ authorisedSigners: [] }));
    expect(axis(missing, "signerAuthorisation").outcome).toBe("not_checked");

    const claimed = assessAptitudeTrustContext(baseEvidence({
      oja: { ...baseEvidence().oja, independentlyAuthenticated: true },
    }));
    expect(axis(claimed, "signerAuthorisation").outcome).toBe("fail");
    expect(claimed.bootstrap.ojaAuthenticated).toBe(false);
    expect(claimed.pilotAuthority).toBe("not_established");
  });

  it("detects a changed OJA publication without treating an unchanged one as authenticated", () => {
    const publication = Buffer.from("OJA publication as reviewed\n");
    const pinned = createHash("sha256").update(publication).digest("hex");
    const withOja = (oja: Partial<AptitudeTrustContextEvidence["oja"]>, overrides: Partial<AptitudeTrustContextEvidence> = {}) =>
      assessAptitudeTrustContext(baseEvidence({ oja: { ...baseEvidence().oja, ...oja }, ...overrides }));
    const check = (result: AptitudeTrustContextAssessment) => result.checks.find((entry) => entry.id === "aptitude.trust.oja.publication");

    const unchanged = withOja({ publicationSha256: pinned.toUpperCase(), publicationBase64: publication.toString("base64") });
    expect(unchanged.bootstrap).toMatchObject({ ojaAuthenticated: false, publication: { outcome: "match", pinnedSha256: pinned, observedSha256: pinned } });
    expect(check(unchanged)?.status).toBe("pass");
    expect(axis(unchanged, "signerAuthorisation")).toMatchObject({ outcome: "pass", authority: "pilot_bootstrap_only" });
    expect(JSON.stringify(unchanged)).not.toContain(publication.toString("base64"));

    const changed = withOja({ publicationSha256: pinned, publicationBase64: Buffer.from("OJA with a new signer\n").toString("base64") });
    expect(changed.bootstrap.publication.outcome).toBe("mismatch");
    expect(check(changed)?.status).toBe("fail");
    expect(axis(changed, "signerAuthorisation")).toMatchObject({ outcome: "fail", authority: "not_established" });

    // A set authenticated outside OJA does not depend on the OJA publication.
    const independentSet = withOja(
      { publicationSha256: pinned, publicationBase64: Buffer.from("OJA with a new signer\n").toString("base64") },
      { authorisedSigners: [signerSet({ materialIndependentlyAuthenticated: true })] },
    );
    expect(axis(independentSet, "signerAuthorisation")).toMatchObject({ outcome: "pass", authority: "caller_authenticated_set" });

    expect(withOja({ publicationSha256: pinned }).bootstrap.publication.outcome).toBe("no_capture");
    expect(withOja({ publicationBase64: publication.toString("base64") }).bootstrap.publication).toMatchObject({ outcome: "no_pin", observedSha256: pinned });
    const neither = withOja({});
    expect(neither.bootstrap.publication.outcome).toBe("not_supplied");
    expect(check(neither)?.status).toBe("not_checked");
    expect(axis(neither, "signerAuthorisation").outcome).toBe("pass");
    expect(JSON.stringify(createResultAxisBlocks()({ aptitudeTrustContext: changed }))).toContain(`mismatch; pinned ${pinned}; captured `);
  });

  it("refuses an OJA signer set taken from a different OJA publication than the one assessed", () => {
    const publication = Buffer.from("OJA publication as reviewed\n");
    const current = createHash("sha256").update(publication).digest("hex");
    const older = "0".repeat(64);
    const assess = (setSha256: string | undefined, oja: Partial<AptitudeTrustContextEvidence["oja"]>, independent = false) => assessAptitudeTrustContext(baseEvidence({
      oja: { ...baseEvidence().oja, ...oja },
      authorisedSigners: [signerSet({ publicationSha256: setSha256, materialIndependentlyAuthenticated: independent })],
    }));
    const bootstrap = (result: AptitudeTrustContextAssessment) => result.checks.find((entry) => entry.id === "aptitude.trust.signer.bootstrap_only");

    // The capture is the reference when supplied; otherwise the pinned hash.
    const sameVersion = assess(current.toUpperCase(), { publicationBase64: publication.toString("base64") });
    expect(axis(sameVersion, "signerAuthorisation")).toMatchObject({ outcome: "pass", authority: "pilot_bootstrap_only" });
    expect(bootstrap(sameVersion)?.evidence).toMatchObject({ setMatchesOja: true, ojaPublicationSha256: current });

    const olderSet = assess(older, { publicationBase64: publication.toString("base64") });
    expect(axis(olderSet, "signerAuthorisation")).toMatchObject({ outcome: "fail", authority: "not_established" });
    expect(axis(olderSet, "signerAuthorisation").detail).toContain("different OJA publication");
    expect(axis(assess(older, { publicationSha256: current }), "signerAuthorisation").outcome).toBe("fail");

    // Without an OJA hash to compare against, the set's version is recorded but not judged.
    const unknownVersion = assess(older, {});
    expect(axis(unknownVersion, "signerAuthorisation").outcome).toBe("pass");
    expect(bootstrap(unknownVersion)?.evidence).toMatchObject({ setMatchesOja: null, setPublicationSha256: older });

    // A set authenticated outside OJA does not depend on the OJA version.
    expect(axis(assess(older, { publicationSha256: current }, true), "signerAuthorisation").outcome).toBe("pass");
  });

  it("authorises an index child only through an authenticated parent or explicit caller policy", () => {
    const authenticated = assessAptitudeTrustContext(baseEvidence({
      discovery: "index_child",
      pointer: parentPointer(),
    }));
    expect(axis(authenticated, "pointerConsistency").outcome).toBe("pass");
    expect(axis(authenticated, "signerAuthorisation")).toMatchObject({ outcome: "pass", authority: "caller_authenticated_parent" });

    const modified = assessAptitudeTrustContext(baseEvidence({
      discovery: "index_child",
      pointer: parentPointer({ locationMatchesParent: false }),
    }));
    expect(axis(modified, "pointerConsistency").outcome).toBe("fail");
    expect(axis(modified, "signerAuthorisation").outcome).toBe("fail");

    const untrustedParent = assessAptitudeTrustContext(baseEvidence({
      discovery: "index_child",
      pointer: parentPointer({ parentSignature: { integrity: "invalid" } }),
    }));
    expect(axis(untrustedParent, "pointerConsistency").outcome).toBe("fail");
    expect(axis(untrustedParent, "signerAuthorisation").outcome).toBe("fail");
    expect(untrustedParent.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "aptitude.trust.signer.untrusted_parent", status: "fail" }),
    ]));

    const wrongParentSigner = assessAptitudeTrustContext(baseEvidence({
      discovery: "index_child",
      pointer: parentPointer({
        parentSignature: { integrity: "valid", signer: { ...parentSigner, certificateFingerprintSha256: "f".repeat(64) } },
      }),
    }));
    expect(axis(wrongParentSigner, "pointerConsistency").outcome).toBe("fail");
    expect(axis(wrongParentSigner, "signerAuthorisation").outcome).toBe("fail");
  });

  it("keeps scopes isolated by type, territory and role", () => {
    const otherType = aptitudeLoteTypeProfileById("wallet").loteType;
    const crossTypeSet = signerSet({ scope: { ...scope, requestedLoteType: otherType } });
    const crossType = assessAptitudeTrustContext(baseEvidence({ authorisedSigners: [crossTypeSet] }));
    expect(axis(crossType, "signerAuthorisation").outcome).toBe("not_checked");

    const crossTerritorySet = signerSet({ scope: { ...scope, territory: "DE" } });
    const crossTerritory = assessAptitudeTrustContext(baseEvidence({ authorisedSigners: [crossTerritorySet] }));
    expect(axis(crossTerritory, "signerAuthorisation").outcome).toBe("not_checked");

    const serviceSubstitution = assessAptitudeTrustContext(baseEvidence({
      signature: { integrity: "valid", signer: { ...listSigner, role: "service_identity" } },
    }));
    expect(axis(serviceSubstitution, "signerAuthorisation").outcome).toBe("fail");
    expect(serviceSubstitution.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "aptitude.trust.signer.role_substitution", status: "fail" }),
    ]));

    const rootSubstitution = assessAptitudeTrustContext(baseEvidence({
      discovery: "index_child",
      signature: { integrity: "valid", signer: { ...listSigner, role: "root_signer" } },
      pointer: parentPointer(),
    }));
    expect(axis(rootSubstitution, "signerAuthorisation").outcome).toBe("fail");
  });

  it("shows PROCESS_PASSED, path result, credential validity and pilot authority independently", () => {
    const result = assessAptitudeTrustContext(baseEvidence({
      processResult: { status: "PROCESS_PASSED" },
      pathValidation: { outcome: "valid", source: "caller_supplied", detail: "local path test" },
      credentialValidation: { outcome: "invalid", source: "caller_supplied", detail: "revoked" },
      service: { serviceTypeIdentifier: EAA_Q, serviceTypeRole: "eaa_q", status: "http://uri.etsi.org/TrstSvc/TrustedList/Svcstatus/granted", evaluatedAt: "2026-12-02T12:00:00Z" },
      runtime: { outcome: "accepted" },
    }));
    expect(result.processResult.status).toBe("PROCESS_PASSED");
    expect(result.pathResult).toMatchObject({ outcome: "valid", source: "caller_supplied" });
    expect(result.credentialValidity).toMatchObject({ outcome: "invalid", source: "caller_supplied" });
    expect(result.pilotAuthority).toBe("not_established");
    expect(result.credentialValidity.detail).toContain("supplied evidence");
    expect(result.checks.filter((entry) => entry.status === "fail").map((entry) => entry.id)).toEqual(
      expect.arrayContaining(["aptitude.trust.credential.validity"]),
    );
  });

  it("preserves a source authentication result while pilot runtime refuses an overdue list", () => {
    const result = assessAptitudeTrustContext(baseEvidence({
      runtime: {
        outcome: "refused",
        reason: "overdue current TL",
        sourceStatus: {
          tlStatus: "http://uri.etsi.org/TrstSvc/TrustedList/StatusGranted",
          tlSubStatus: "EUTL_VERIFICATION_PASSED",
          warnings: ["WARNING_EUTL_NEXTUPDATE_PASSED"],
        },
      },
    }));
    expect(axis(result, "runtimeAcceptance").outcome).toBe("fail");
    expect(axis(result, "runtimeAcceptance").evidence).toMatchObject({
      sourceStatus: { tlSubStatus: "EUTL_VERIFICATION_PASSED", warnings: ["WARNING_EUTL_NEXTUPDATE_PASSED"] },
    });
    expect(axis(result, "signatureIntegrity").outcome).toBe("pass");
  });

  it("requires an allowed current service status and parses service dates", () => {
    const missingStatus = assessAptitudeTrustContext(baseEvidence({
      service: { serviceTypeIdentifier: EAA_Q, serviceTypeRole: "eaa_q", evaluatedAt: "2026-12-02T12:00:00Z" },
    }));
    expect(axis(missingStatus, "serviceEligibility").outcome).toBe("not_checked");

    const deprecated = assessAptitudeTrustContext(baseEvidence({
      service: { serviceTypeIdentifier: EAA_Q, serviceTypeRole: "eaa_q", status: "http://uri.etsi.org/TrstSvc/TrustedList/Svcstatus/deprecatedatnationallevel", evaluatedAt: "2026-12-02T12:00:00Z" },
    }));
    expect(axis(deprecated, "serviceEligibility").outcome).toBe("fail");

    const notYetEffective = assessAptitudeTrustContext(baseEvidence({
      service: { serviceTypeIdentifier: EAA_Q, serviceTypeRole: "eaa_q", status: "http://uri.etsi.org/TrstSvc/TrustedList/Svcstatus/granted", statusStartingTime: "2026-12-02T13:00:00Z", evaluatedAt: "2026-12-02T12:00:00Z" },
    }));
    expect(axis(notYetEffective, "serviceEligibility").outcome).toBe("fail");

    const timezoneWithdrawal = assessAptitudeTrustContext(baseEvidence({
      service: { serviceTypeIdentifier: EAA_Q, serviceTypeRole: "eaa_q", status: "http://uri.etsi.org/TrstSvc/TrustedList/Svcstatus/granted", withdrawnAt: "2026-12-02T13:00:00+02:00", evaluatedAt: "2026-12-02T12:00:00Z" },
    }));
    expect(axis(timezoneWithdrawal, "serviceEligibility").outcome).toBe("fail");
  });

  it("reports EAA as service-ineligible for a QEAA route without imposing a CA path", () => {
    const eaa = assessAptitudeTrustContext(baseEvidence({
      service: { serviceTypeIdentifier: EAA, serviceTypeRole: "eaa", status: "http://uri.etsi.org/TrstSvc/TrustedList/Svcstatus/granted", evaluatedAt: "2026-12-02T12:00:00Z", directIdentityMatched: true },
    }));
    expect(axis(eaa, "serviceEligibility").outcome).toBe("fail");
    expect(axis(eaa, "serviceEligibility").evidence).toMatchObject({ caPathImposedOnDirectIdentity: false });

    const direct = assessAptitudeTrustContext(baseEvidence({
      service: { serviceTypeIdentifier: EAA_Q, serviceTypeRole: "eaa_q", status: "http://uri.etsi.org/TrstSvc/TrustedList/Svcstatus/granted", evaluatedAt: "2026-12-02T12:00:00Z", directIdentityMatched: true },
    }));
    expect(axis(direct, "serviceEligibility").outcome).toBe("pass");
  });

  it("routes the APTITUDE EAA LoTEType as non-qualified in the assessed trust context", () => {
    const qualifiedService = {
      serviceTypeIdentifier: EAA_Q,
      serviceTypeRole: "eaa_q" as const,
      status: "http://uri.etsi.org/TrstSvc/TrustedList/Svcstatus/granted",
      evaluatedAt: "2026-12-02T12:00:00Z",
      directIdentityMatched: true,
    };
    const route = (result: AptitudeTrustContextAssessment) => result.checks.find((check) => check.id === "aptitude.trust.route.eaa_type")?.status;

    const pilotEaa = assessAptitudeTrustContext(baseEvidence({
      target: { ...baseEvidence().target, requestedLoteType: APTITUDE_EAA_LOTE_TYPE },
      service: qualifiedService,
    }));
    expect(pilotEaa.routing.eaaType).toBe("aptitude_eaa_non_qualified");
    expect(route(pilotEaa)).toBe("fail");
    expect(axis(pilotEaa, "serviceEligibility").outcome).toBe("fail");

    const pid = assessAptitudeTrustContext(baseEvidence({ service: qualifiedService }));
    expect(pid.routing.eaaType).toBe("eu_provider_list");
    expect(route(pid)).toBe("pass");
    expect(axis(pid, "serviceEligibility").outcome).toBe("pass");
  });
});

describe("APTITUDE trust context over a genuinely signed pilot LoTE", () => {
  const pid = aptitudeLoteTypeProfileById("pid");
  const issuer = createTestCertificate({ commonName: "PID List Signer" });
  // Same subject, different key: only the certificate fingerprint tells them apart.
  const rogue = createTestCertificate({ commonName: "PID List Signer" });
  const target: ArtifactScope = { ...scope, source: "signed-pid.jwt" };
  const scopedSet = (certificate: TestCertificate, overrides: Partial<AuthorisedSignerSet> = {}) => signerSet({
    scope: target,
    signers: [{ role: "list_signer", subject: certificate.subject, certificateFingerprintSha256: certificate.fingerprintSha256 }],
    ...overrides,
  });
  const signedBy = (certificate: TestCertificate) => pilotCompactJws(createPilotLoTE(pid, certificate), certificate);
  const audit = async (
    content: string,
    evidence: Partial<AptitudeTrustContextEvidence>,
    profile: AptitudeProfileSelection = createSelection(issuer, pid),
  ) => (await assessArtifactContent({
    content,
    source: "signed-pid.jwt",
    contentType: "application/jwt",
    strict: false,
    includeJsonLoteChecks: true,
    profile,
    // The caller's own signature claim is deliberately wrong; the Inspector's verification replaces it.
    context: { aptitudeTrustContext: baseEvidence({ target, signature: { integrity: "invalid" }, authorisedSigners: [scopedSet(issuer)], ...evidence }) },
  })).aptitudeTrustContext!;

  it("authorises a direct signed LoTE only from the Inspector's verification and the scoped signer set", async () => {
    const correct = await audit(signedBy(issuer), {});
    expect(axis(correct, "signatureIntegrity")).toMatchObject({ outcome: "pass", source: "inspector" });
    expect(axis(correct, "signerAuthorisation")).toMatchObject({ outcome: "pass", authority: "pilot_bootstrap_only" });
    expect(correct.pilotAuthority).toBe("not_established");

    const wrongScopedSigner = await audit(signedBy(issuer), { authorisedSigners: [scopedSet(rogue)] });
    expect(axis(wrongScopedSigner, "signatureIntegrity").outcome).toBe("pass");
    expect(axis(wrongScopedSigner, "signerAuthorisation").outcome).toBe("fail");

    const rogueKey = await audit(signedBy(rogue), {}, createSelection(rogue, pid));
    expect(axis(rogueKey, "signatureIntegrity").outcome).toBe("pass");
    expect(axis(rogueKey, "signerAuthorisation").outcome).toBe("fail");

    const [header, payload, signature] = signedBy(issuer).split(".");
    const flipped = `${signature.slice(0, 10)}${signature[10] === "A" ? "B" : "A"}${signature.slice(11)}`;
    const tampered = await audit(`${header}.${payload}.${flipped}`, {});
    expect(axis(tampered, "signatureIntegrity")).toMatchObject({ outcome: "fail", source: "inspector" });

    const noCertificateMaterial = await audit(signedBy(issuer), {
      signature: { integrity: "valid", signer: { role: "list_signer", subject: issuer.subject, certificateFingerprintSha256: issuer.fingerprintSha256 } },
    }, { id: APTITUDE_PR135_PROFILE_ID, requestedLoteType: pid.loteType });
    expect(axis(noCertificateMaterial, "signatureIntegrity").outcome).not.toBe("pass");
    expect(axis(noCertificateMaterial, "signerAuthorisation").outcome).toBe("not_checked");

    const noBootstrapSet = await audit(signedBy(issuer), { authorisedSigners: [] });
    expect(axis(noBootstrapSet, "signatureIntegrity").outcome).toBe("pass");
    expect(axis(noBootstrapSet, "signerAuthorisation").outcome).toBe("not_checked");
  });

  it("refuses an index child signed with a key the authenticated parent did not delegate", async () => {
    const child = {
      discovery: "index_child" as const,
      pointer: parentPointer({ declaredScope: target }),
      authorisedSigners: [scopedSet(issuer, { materialSource: "https://index.example/lotl", origin: "parent pointer ServiceDigitalIdentity" })],
    };

    const delegated = await audit(signedBy(issuer), child);
    expect(axis(delegated, "pointerConsistency").outcome).toBe("pass");
    expect(axis(delegated, "signatureIntegrity")).toMatchObject({ outcome: "pass", source: "inspector" });
    expect(axis(delegated, "signerAuthorisation")).toMatchObject({ outcome: "pass", authority: "caller_authenticated_parent" });

    // The child is internally consistent: it verifies against its own certificate, but that key is not the delegated one.
    const wrongChildKey = await audit(signedBy(rogue), child, createSelection(rogue, pid));
    expect(axis(wrongChildKey, "pointerConsistency").outcome).toBe("pass");
    expect(axis(wrongChildKey, "signatureIntegrity").outcome).toBe("pass");
    expect(axis(wrongChildKey, "signerAuthorisation")).toMatchObject({ outcome: "fail", authority: "not_established" });
  });
});

describe("APTITUDE QEAA dispatch", () => {
  it("selects an XML TL pointer by emulated territory and MIME qualifier and refuses LoTE fallback", () => {
    const result = dispatchQeaaRoute({
      profileId: APTITUDE_PR135_PROFILE_ID,
      indexKind: "aptitude",
      requestedTerritory: "IT",
      entries: [
        { location: "https://index.example/it.xml", territory: "IT", mimeType: "application/vnd.etsi.tsl+xml", authenticatedParent: true, signers: [listSigner] },
        { location: "https://index.example/it.json", territory: "IT", mimeType: "application/json" },
        { location: "https://index.example/de.xml", territory: "DE", mimeType: "application/vnd.etsi.tsl+xml" },
      ],
    });
    expect(result.route).toBe("aptitude_lotl_tl");
    expect(result.selected?.location).toBe("https://index.example/it.xml");
    expect(result.loteFallback).toBe("refused");
    expect(result.signerScope).toMatchObject({ requestedLoteType: EAA_Q, territory: "IT" });
  });

  it("does not select a JSON LoTE when no XML TL matches the territory", () => {
    const result = dispatchQeaaRoute({
      profileId: APTITUDE_PR135_PROFILE_ID,
      indexKind: "aptitude",
      requestedTerritory: "IT",
      entries: [{ location: "https://index.example/it-lote", territory: "IT", mimeType: "application/json" }],
    });
    expect(result.route).toBe("none");
    expect(result.loteFallback).toBe("refused");
    expect(result.checks[0]).toMatchObject({ status: "fail" });
  });

  it("requires real EAA/Q service evidence for a WE BUILD mixed index, not EUgeneric", () => {
    const genericOnly = dispatchQeaaRoute({
      profileId: APTITUDE_PR135_PROFILE_ID,
      indexKind: "we_build",
      requestedTerritory: "IT",
      entries: [{ location: "https://index.example/generic.xml", declaredEuGeneric: true }],
    });
    expect(genericOnly.route).toBe("none");
    expect(genericOnly.qeaaEstablished).toBe(false);
    expect(genericOnly.checks[0]).toMatchObject({ status: "fail" });

    const eaaOnly = dispatchQeaaRoute({
      profileId: APTITUDE_PR135_PROFILE_ID,
      indexKind: "we_build",
      requestedTerritory: "IT",
      entries: [{ location: "https://index.example/tl.xml", services: [{ serviceTypeIdentifier: EAA, serviceTypeRole: "eaa" }] }],
    });
    expect(eaaOnly.qeaaEstablished).toBe(false);

    const eaaQ = dispatchQeaaRoute({
      profileId: APTITUDE_PR135_PROFILE_ID,
      indexKind: "we_build",
      requestedTerritory: "IT",
      entries: [{ location: "https://index.example/tl.xml", services: [{ serviceTypeIdentifier: EAA_Q, serviceTypeRole: "eaa_q" }] }],
    });
    expect(eaaQ.route).toBe("we_build_service_evidence");
    expect(eaaQ.qeaaEstablished).toBe(true);
  });
});

describe("APTITUDE pivot and EAA type boundaries", () => {
  it("disables LoTE pivots without disabling archived LOTL pivots", () => {
    const policy = assessPivotPolicy({ lotePivotRequested: true, lotlArchivedPivotRequested: true });
    expect(policy.lotePivots).toBe("disabled");
    expect(policy.lotlArchivedPivots).toBe("enabled");
    expect(policy.archivedCanSubstituteCurrent).toBe(false);
    expect(policy.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "aptitude.pivot.lote.disabled", status: "fail" }),
      expect.objectContaining({ id: "aptitude.pivot.lotl.archived", status: "pass" }),
    ]));

    const substitution = assessPivotPolicy({ archivedUsedAsCurrent: true });
    expect(substitution.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "aptitude.pivot.lotl.archived", status: "fail" }),
    ]));
  });

  it("does not treat the Aptitude EAA type as an EU registered provider-list type or a QEAA route", () => {
    expect(classifyEaaTypeRoute(APTITUDE_EAA_LOTE_TYPE)).toBe("aptitude_eaa_non_qualified");
    expect(isEuRegisteredProviderListType(APTITUDE_EAA_LOTE_TYPE)).toBe(false);
    expect(classifyEaaTypeRoute(PID_TYPE)).toBe("eu_provider_list");
    expect(classifyEaaTypeRoute("http://example.test/List")).toBe("unknown");
  });
});

describe("audit integration", () => {
  it("keeps strict base findings equal while exposing the trust context through direct and aggregate discovery", async () => {
    const content = await readFile("test/fixtures/json-lote.json", "utf8");
    const evidence = baseEvidence({ target: { ...scope, source: "local-json-lote" } });
    const options = {
      content,
      source: "local-json-lote",
      contentType: "application/json",
      strict: false,
      includeJsonLoteChecks: true,
      profile: { id: APTITUDE_PR135_PROFILE_ID, requestedLoteType: PID_TYPE },
      context: { aptitudeTrustContext: evidence },
    } as const;
    const direct = await assessArtifactContent(options);
    const aggregate = await assessArtifactContent({
      ...options,
      context: {
        aptitudeTrustContext: {
          ...evidence,
          discovery: "index_child",
          pointer: {
            discovery: "index_child",
            parentSource: "https://index.example/lotl",
            parentSignature: { integrity: "valid", signer: { role: "pointer_parent", subject: "CN=Index Signer" } },
            locationMatchesParent: true,
            parentTypeMatchesRequest: true,
            declaredScope: evidence.target,
          },
        },
      },
    });
    expect(direct.ts119602.checks.map((entry) => [entry.id, entry.status])).toEqual(
      aggregate.ts119602.checks.map((entry) => [entry.id, entry.status]),
    );
    expect(direct.aptitudeTrustContext).toMatchObject({ discovery: "direct", pilotAuthority: "not_established" });
    expect(aggregate.aptitudeTrustContext).toMatchObject({ discovery: "index_child", pilotAuthority: "not_established" });
    expect(direct.aptitudeTrustContext?.bootstrap.ojaAuthenticated).toBe(false);
    expect(direct.aptitudeTrustContext?.axes.signatureIntegrity).toMatchObject({ outcome: "not_checked", source: "inspector" });
    expect(direct.aptitudeTrustContext?.axes.signatureIntegrity.detail).not.toContain("cryptographically valid");
  });

  it("keeps a signed child's base findings equal when it is discovered through a real fetched index", async () => {
    const pid = aptitudeLoteTypeProfileById("pid");
    const issuer = createTestCertificate({ commonName: "PID List Signer" });
    const child = pilotCompactJws(createPilotLoTE(pid, issuer), issuer);
    const server = createServer((request, response) => {
      if (request.url !== "/pid.jwt") {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, { "content-type": "application/jwt" }).end(child);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const location = `http://127.0.0.1:${(server.address() as AddressInfo).port}/pid.jwt`;
      const target: ArtifactScope = { ...scope, source: location };
      const authorisedSigners = [signerSet({
        scope: target,
        signers: [{ role: "list_signer", subject: issuer.subject, certificateFingerprintSha256: issuer.fingerprintSha256 }],
      })];
      const profile = createSelection(issuer, pid);
      const indexPayload = {
        LoTE: {
          ListAndSchemeInformation: {
            LoTEType: "http://example.test/LoTEType/ListOfLists",
            LoTESequenceNumber: 1,
            SchemeOperatorName: "Index Operator",
            SchemeTerritory: "IT",
            ListIssueDateTime: "2026-12-01T00:00:00Z",
            NextUpdate: "2027-06-01T00:00:00Z",
            PointersToOtherLoTE: [{ LoTELocation: location, LoTEQualifiers: [{ LoTEType: pid.loteType, MimeType: "application/jwt" }] }],
          },
        },
      };
      const indexSigner = createTestCertificate({ commonName: "Index Signer" });
      const signedIndex = signCompactJws({ alg: "ES256", x5c: [indexSigner.base64] }, indexPayload, indexSigner);
      // The caller's own claim about the parent signature is deliberately wrong; the Inspector audits the index itself.
      const pointer = parentPointer({
        declaredScope: target,
        parentSignature: { integrity: "valid", signer: parentSigner },
        parentAuthorisedSignerSet: parentSignerSet({
          signers: [{ role: "pointer_parent", subject: indexSigner.subject, certificateFingerprintSha256: indexSigner.fingerprintSha256 }],
        }),
      });
      const auditIndex = async (index: string) => (await runAuditFromContent(index, {
        concurrency: 1,
        timeoutMs: 5_000,
        strict: false,
        includeJsonLoteChecks: true,
        fetch: true,
        profile,
        context: { aptitudeTrustContext: baseEvidence({ target, discovery: "index_child", pointer, authorisedSigners }) },
      }, "0.0.0-test")).json.results.find((entry) => entry.location === location)!;

      const unsigned = (await auditIndex(JSON.stringify(indexPayload))).aptitudeTrustContext!;
      expect(axis(unsigned, "pointerConsistency").outcome).toBe("fail");
      expect(axis(unsigned, "signerAuthorisation").outcome).toBe("fail");
      expect(unsigned.checks).toEqual(expect.arrayContaining([expect.objectContaining({ id: "aptitude.trust.signer.untrusted_parent", status: "fail" })]));

      const fetched = await auditIndex(signedIndex);
      const direct = await assessArtifactContent({
        content: child,
        source: location,
        contentType: "application/jwt",
        strict: false,
        includeJsonLoteChecks: true,
        profile,
        context: { aptitudeTrustContext: baseEvidence({ target, authorisedSigners }) },
      });

      // How the bytes arrived (fetched versus supplied) is the only expected difference in the base findings.
      const acquisition = (id: string) => id.startsWith("fetch.") || id.startsWith("input.");
      const findings = (checks: readonly { id: string; status: string }[]) => checks
        .filter((entry) => !acquisition(entry.id))
        .map((entry) => [entry.id, entry.status]);
      expect(fetched.fetch).toMatchObject({ attempted: true, ok: true });
      expect(fetched.fetch.sha256).toBe(direct.fetch.sha256);
      expect(fetched.ts119602.checks.filter((entry) => acquisition(entry.id)).map((entry) => entry.id)).toEqual(["fetch.attempted", "fetch.http_ok", "fetch.non_empty"]);
      expect(direct.ts119602.checks.filter((entry) => acquisition(entry.id)).map((entry) => entry.id)).toEqual(["input.raw_artifact"]);
      expect(findings(fetched.ts119602.checks)).toEqual(findings(direct.ts119602.checks));
      expect(findings(fetched.aptitudeProfile!.checks)).toEqual(findings(direct.aptitudeProfile!.checks));
      expect(fetched.aptitudeProfile?.status).toBe(direct.aptitudeProfile?.status);

      // Only the discovery-dependent trust-context axes differ.
      expect(direct.aptitudeTrustContext).toMatchObject({ discovery: "direct" });
      expect(fetched.aptitudeTrustContext).toMatchObject({ discovery: "index_child" });
      expect(axis(direct.aptitudeTrustContext!, "signatureIntegrity")).toEqual(axis(fetched.aptitudeTrustContext!, "signatureIntegrity"));
      expect(axis(direct.aptitudeTrustContext!, "pointerConsistency").outcome).toBe("not_applicable");
      expect(axis(fetched.aptitudeTrustContext!, "pointerConsistency").outcome).toBe("pass");
      expect(axis(direct.aptitudeTrustContext!, "signerAuthorisation")).toMatchObject({ outcome: "pass", authority: "pilot_bootstrap_only" });
      expect(axis(fetched.aptitudeTrustContext!, "signerAuthorisation")).toMatchObject({ outcome: "pass", authority: "caller_authenticated_parent" });
    } finally {
      server.close();
      await once(server, "close");
    }
  });

  it("attaches caller evidence only to the matching child and only for a selected profile", async () => {
    const content = await readFile("test/fixtures/json-lote.json", "utf8");
    const evidence = baseEvidence({ target: { ...scope, requestedLoteType: PID_TYPE, source: "child-a" } });
    const options = {
      content,
      contentType: "application/json",
      strict: false,
      includeJsonLoteChecks: true,
      profile: { id: APTITUDE_PR135_PROFILE_ID, requestedLoteType: PID_TYPE },
      context: { aptitudeTrustContext: evidence },
    } as const;
    const matching = await assessArtifactContent({ ...options, source: "child-a" });
    const other = await assessArtifactContent({ ...options, source: "child-b" });
    const noProfile = await assessArtifactContent({
      ...options,
      source: "child-a",
      profile: undefined,
    });
    expect(matching.aptitudeTrustContext).toBeDefined();
    expect(other.aptitudeTrustContext).toBeUndefined();
    expect(noProfile.aptitudeTrustContext).toBeUndefined();
  });

  it("reports pivot use in the trust context, detecting LoTE pivots in the verified pilot LoTE", async () => {
    const certificate = createTestCertificate();
    const pid = aptitudeLoteTypeProfileById("pid");
    const audit = async (loTE: Record<string, unknown>, pivots?: AptitudeTrustContextEvidence["pivots"]) => (await assessArtifactContent({
      content: pilotCompactJws(loTE, certificate),
      source: "pilot-lote.jwt",
      contentType: "application/jwt",
      strict: false,
      includeJsonLoteChecks: true,
      profile: createSelection(certificate, pid),
      context: { aptitudeTrustContext: baseEvidence({ target: { ...scope, source: "pilot-lote.jwt" }, pivots }) },
    })).aptitudeTrustContext!;
    const status = (result: AptitudeTrustContextAssessment, id: string) => result.checks.find((check) => check.id === id)?.status;

    const plain = await audit(createPilotLoTE(pid, certificate));
    expect(status(plain, "aptitude.pivot.lote.disabled")).toBe("pass");
    expect(plain.routing.pivots).toMatchObject({ lotePivots: "disabled", lotlArchivedPivots: "enabled", lotePivotRequested: false });

    const withPivots = createPilotLoTE(pid, certificate);
    (withPivots.ListAndSchemeInformation as Record<string, unknown>).PointersToOtherLoTE = [{ LoTELocation: "https://example.test/other.json" }];
    const pivoting = await audit(withPivots);
    expect(status(pivoting, "aptitude.pivot.lote.disabled")).toBe("fail");
    expect(pivoting.routing.pivots.lotePivotRequested).toBe(true);

    const archivedAsCurrent = await audit(createPilotLoTE(pid, certificate), { archivedUsedAsCurrent: true });
    expect(status(archivedAsCurrent, "aptitude.pivot.lotl.archived")).toBe("fail");
  });

  it("dispatches QEAA over the audited index pointers and over caller-supplied WE BUILD service evidence", async () => {
    const lotl = await readFile("test/fixtures/lotl-ts119612.xml", "utf8");
    const certificate = createTestCertificate();
    const indexDispatch = async (requestedTerritory: string) => (await runAuditFromContent(lotl, {
      concurrency: 1,
      timeoutMs: 1_000,
      strict: false,
      includeJsonLoteChecks: false,
      fetch: false,
      profile: createSelection(certificate, aptitudeLoteTypeProfileById("pid")),
      context: {
        aptitudeTrustContext: baseEvidence({
          target: { ...scope, source: "request-body" },
          qeaaRoute: { indexKind: "aptitude", requestedTerritory },
        }),
      },
    }, "0.0.0-test")).json.lotlAssessment!.aptitudeTrustContext!;
    const status = (result: AptitudeTrustContextAssessment, id: string) => result.checks.find((check) => check.id === id)?.status;

    const italy = await indexDispatch("IT");
    expect(italy.routing.qeaa).toMatchObject({
      entriesSource: "inspector",
      route: "aptitude_lotl_tl",
      selectedLocation: "https://example.test/member-state.xml",
      loteFallback: "refused",
      qeaaEstablished: false,
    });
    expect(status(italy, "aptitude.dispatch.qeaa.pointer")).toBe("not_checked");
    expect(JSON.stringify(createResultAxisBlocks()({ aptitudeTrustContext: italy }))).toContain(
      "aptitude index, territory IT: route aptitude_lotl_tl via https://example.test/member-state.xml; LoTE fallback refused; QEAA established no (entries: inspector)",
    );

    const germany = await indexDispatch("DE");
    expect(germany.routing.qeaa).toMatchObject({ route: "none", loteFallback: "refused" });
    expect(status(germany, "aptitude.dispatch.qeaa.pointer")).toBe("fail");

    const weBuildWithoutEntries = assessAptitudeTrustContext(baseEvidence({ qeaaRoute: { indexKind: "we_build", requestedTerritory: "IT" } }));
    expect(weBuildWithoutEntries.routing.qeaa?.entriesSource).toBe("not_available");
    expect(status(weBuildWithoutEntries, "we_build.dispatch.qeaa.service_evidence")).toBe("not_checked");

    const weBuild = assessAptitudeTrustContext(baseEvidence({
      qeaaRoute: {
        indexKind: "we_build",
        requestedTerritory: "IT",
        entries: [{ location: "https://example.test/mixed.xml", declaredEuGeneric: true, services: [{ serviceTypeIdentifier: EAA_Q, serviceTypeRole: "eaa_q" }] }],
      },
    }));
    expect(weBuild.routing.qeaa).toMatchObject({ entriesSource: "caller_supplied", route: "we_build_service_evidence", qeaaEstablished: true });
    expect(status(weBuild, "we_build.dispatch.qeaa.service_evidence")).toBe("pass");
  });

  it("renders the independent axes in Markdown", async () => {
    const lotl = await readFile("test/fixtures/lotl.json", "utf8");
    const report = await runAuditFromContent(lotl, {
      concurrency: 1,
      timeoutMs: 1_000,
      strict: false,
      includeJsonLoteChecks: false,
      fetch: false,
    }, "0.0.0-test");
    report.json.results[0].aptitudeTrustContext = assessAptitudeTrustContext(baseEvidence({
      runtime: { outcome: "refused", reason: "overdue", sourceStatus: { tlSubStatus: "EUTL_VERIFICATION_PASSED", warnings: ["WARNING_EUTL_NEXTUPDATE_PASSED"] } },
      processResult: { status: "PROCESS_PASSED" },
    }));
    const markdown = renderMarkdownReport(report.json);
    const block = markdown.slice(markdown.indexOf("#### APTITUDE scoped trust context (reported separately)"));
    expect(block).toContain("Independent trust axes");
    expect(block).toMatch(/- \*\*Signature integrity:\*\* pass\b/);
    expect(block).toMatch(/- \*\*Runtime acceptance:\*\* fail\b/);
    expect(block).toContain("- **Bootstrap assumption:** OJA authenticated false; conclusion pilot bootstrap only;");
    expect(block).toMatch(/- \*\*Pilot authority:\*\* .* never institutional EU authority/);
  });
});

describe("actor identity matching", () => {
  const relyingParty: TrustActorCertificate = {
    role: "relying_party",
    subject: "CN=Wallet Relying Party,O=Example,C=IT",
    publicKeySha256: "1".repeat(64),
  };
  const accessCa: TrustActorCertificate = {
    role: "access_ca_provider",
    subject: "CN=Access CA,O=Example,C=IT",
    publicKeySha256: "2".repeat(64),
  };

  it("reports supplied actor identity and anchor evidence in the trust context", () => {
    const result = assessAptitudeTrustContext(baseEvidence({
      actorIdentity: {
        certificate: relyingParty,
        entity: { role: "relying_party", names: ["Example Wallet Relying Party"], subjects: [relyingParty.subject] },
      },
      anchors: [accessCa, { ...accessCa, publicKeySha256: "3".repeat(64) }],
    }));
    const status = (id: string) => result.checks.find((check) => check.id === id)?.status;
    expect(result.identity.actor).toMatchObject({ outcome: "matched", matchedBy: "subject_exact" });
    expect(status("aptitude.trust.actor_identity")).toBe("pass");
    expect(result.identity.anchors?.outcome).toBe("conflict");
    expect(status("aptitude.trust.anchor_equivalence")).toBe("fail");
    const rendered = JSON.stringify(createResultAxisBlocks()({ aptitudeTrustContext: result }));
    expect(rendered).toContain("matched by subject_exact (relying_party certificate, relying_party entity)");
    expect(rendered).toContain("conflict across 2 anchor(s)");

    const roleGap = assessAptitudeTrustContext(baseEvidence({
      actorIdentity: { certificate: relyingParty, entity: { role: "access_ca_provider", names: ["Example Access CA"] } },
    }));
    expect(roleGap.checks.find((check) => check.id === "aptitude.trust.actor_identity")?.status).toBe("inconclusive");
    expect(roleGap.identity.anchors).toBeUndefined();
    expect(roleGap.checks.some((check) => check.id === "aptitude.trust.anchor_equivalence")).toBe(false);
  });

  it("reports an unresolved actor-role mapping instead of a fuzzy name match", () => {
    const match = matchActorIdentity(relyingParty, {
      role: "access_ca_provider",
      names: ["Example Wallet Relying Party"],
      subjects: [accessCa.subject],
    });
    expect(match.outcome).toBe("unresolved");
    expect(match.sourceGap).toContain("actor-role mapping");
    expect(match.detail).not.toContain("Example Wallet Relying Party");
  });

  it("matches only exact subject or public-key equality for the same role", () => {
    expect(matchActorIdentity(accessCa, {
      role: "access_ca_provider",
      names: ["Access CA"],
      subjects: [accessCa.subject],
    })).toMatchObject({ outcome: "matched", matchedBy: "subject_exact" });

    expect(matchActorIdentity(accessCa, {
      role: "access_ca_provider",
      names: ["Access CA"],
      publicKeySha256: accessCa.publicKeySha256,
    })).toMatchObject({ outcome: "matched", matchedBy: "public_key_exact" });

    expect(matchActorIdentity(accessCa, {
      role: "access_ca_provider",
      names: ["Access CA"],
      subjects: ["CN=Access CA, O=Example, C=IT"],
    }).outcome).toBe("unresolved");
  });

  it("does not match a fingerprint-only signer to a key-only signer", () => {
    const fingerprintOnly: SignerIdentity = { role: "list_signer", subject: "CN=Same", certificateFingerprintSha256: "a".repeat(64) };
    const keyOnly: SignerIdentity = { role: "list_signer", subject: "CN=Same", publicKeySha256: "b".repeat(64) };
    expect(signerIdentitiesEqual(fingerprintOnly, keyOnly)).toBe(false);
    expect(signerIdentitiesEqual(fingerprintOnly, { ...fingerprintOnly })).toBe(true);
    expect(signerIdentitiesEqual(keyOnly, { ...keyOnly })).toBe(true);
  });

  it("requires subject and key equality across purported equivalent anchors", () => {
    const same = assessAnchorEquivalence([accessCa, { ...accessCa }]);
    expect(same.outcome).toBe("equivalent");
    const differentKey = assessAnchorEquivalence([accessCa, { ...accessCa, publicKeySha256: "3".repeat(64) }]);
    expect(differentKey.outcome).toBe("conflict");
    const sameSkiOnly = assessAnchorEquivalence([accessCa, { ...accessCa, role: "list_operator" }]);
    expect(sameSkiOnly.outcome).toBe("conflict");
    const missingKeys = assessAnchorEquivalence([{ role: "access_ca_provider", subject: accessCa.subject }]);
    expect(missingKeys.outcome).toBe("not_checked");
  });
});
