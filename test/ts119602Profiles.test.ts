import { readFile } from "node:fs/promises";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { runAuditFromJson } from "../src/audit.js";
import { parseCompactJades } from "../src/json/jades.js";
import { assessJsonLote } from "../src/json/loteChecks.js";
import type { CheckResult, Ts119602Profile } from "../src/types.js";
import type { Ts119602EntitiesInput, Ts119602ServiceObservation } from "../src/standards/ts119602Entities.js";
import { TS119602_SCHEME_FIELDS, type Ts119602MetadataInput } from "../src/standards/ts119602Metadata.js";
import {
  buildTs119602ProfileFindings,
  TS119602_PROFILE_REGISTRY,
  type Ts119602ProfileAssessmentInput,
} from "../src/standards/ts119602Profiles.js";

type SelectedProfile = Exclude<Ts119602Profile, "unknown">;

let certificate = "";
let endEntityCertificate = "";
let caCertificate = "";
let incompatibleKeyUsageCertificate = "";
const certificateConsistencyFixtures = {
  directKeyCertSignNotCa: "",
  nonRepudiationKeyCertSignNotCa: "",
  directKeyCertSignNoBasicConstraints: "",
  nonRepudiationKeyCertSignNoBasicConstraints: "",
  directKeyCertSignCaTrue: "",
  malformedKeyUsage: "",
  malformedBasicConstraints: "",
  keyCertSignNotCa: "",
  noKeyUsage: "",
};

const CONSISTENCY_FIXTURES = [
  ["directKeyCertSignNotCa", "digitalSignature", true],
  ["nonRepudiationKeyCertSignNotCa", "nonRepudiation", true],
  ["directKeyCertSignNoBasicConstraints", "digitalSignature", false],
  ["nonRepudiationKeyCertSignNoBasicConstraints", "nonRepudiation", false],
] as const;

beforeAll(async () => {
  const compact = (await readFile("test/fixtures/ts119602-jades-compact.jws", "utf8")).trim();
  const header = parseCompactJades(compact).protectedHeader;
  certificate = (header?.x5c as string[])[0];
  endEntityCertificate = (await readFile("test/fixtures/ts119612-service-end-entity.cert.pem", "utf8"))
    .replace(/-----BEGIN CERTIFICATE-----|-----END CERTIFICATE-----|\s+/g, "");
  caCertificate = (await readFile("test/fixtures/ts119612-service-ca.cert.pem", "utf8"))
    .replace(/-----BEGIN CERTIFICATE-----|-----END CERTIFICATE-----|\s+/g, "");
  incompatibleKeyUsageCertificate = (await readFile("test/fixtures/ts119602-incompatible-key-usage.cert.pem", "utf8"))
    .replace(/-----BEGIN CERTIFICATE-----|-----END CERTIFICATE-----|\s+/g, "");
  for (const name of Object.keys(certificateConsistencyFixtures) as Array<keyof typeof certificateConsistencyFixtures>) {
    certificateConsistencyFixtures[name] = (await readFile(`test/fixtures/test-service-${fixtureFileStem(name)}.pem`, "utf8"))
      .replace(/-----BEGIN CERTIFICATE-----|-----END CERTIFICATE-----|\s+/g, "");
  }
});

function fixtureFileStem(name: keyof typeof certificateConsistencyFixtures): string {
  return {
    directKeyCertSignNotCa: "direct-keycertsign-not-ca",
    nonRepudiationKeyCertSignNotCa: "nonrepudiation-keycertsign-not-ca",
    directKeyCertSignNoBasicConstraints: "direct-keycertsign-no-bc",
    nonRepudiationKeyCertSignNoBasicConstraints: "nonrepudiation-keycertsign-no-bc",
    directKeyCertSignCaTrue: "direct-keycertsign-ca",
    malformedKeyUsage: "malformed-keyusage",
    malformedBasicConstraints: "malformed-basicconstraints",
    keyCertSignNotCa: "keycertsign-not-ca",
    noKeyUsage: "no-keyusage",
  }[name];
}

describe("ETSI TS 119 602 Annex D-I profile validation", () => {
  it("routes a schema-valid JSON fixture through the selected wallet profile", async () => {
    const fixture = (await readFile("test/fixtures/ts119602-wallet-profile.json", "utf8"))
      .replace("__JADES_SIGNER_CERTIFICATE__", endEntityCertificate);
    const result = assessJsonLote(JSON.parse(fixture), true, new Date("2026-02-01T00:00:00Z"));
    expect(result.ts119602.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "ts119602.binding.json_schema", status: "pass" }),
      expect.objectContaining({ id: "ts119602.profile.dispatch", status: "pass" }),
      expect.objectContaining({ id: "ts119602.profile.wallet_providers.binding", status: "pass" }),
      expect.objectContaining({ id: "ts119602.profile.wallet_providers.scheme_information", status: "pass" }),
      expect.objectContaining({ id: "ts119602.profile.wallet_providers.trusted_entity", status: "pass" }),
      expect.objectContaining({ id: "ts119602.profile.wallet_providers.service", status: "pass" }),
      expect.objectContaining({ id: "ts119602.profile.wallet_providers.signature", status: "fail" }),
    ]));
  });

  it.each(Object.keys(TS119602_PROFILE_REGISTRY) as SelectedProfile[])("passes every locally decidable %s requirement family", (profile) => {
    const checks = buildTs119602ProfileFindings(profileInput(profile));
    expect(checks).toContainEqual(expect.objectContaining({ id: "ts119602.profile.dispatch", status: "pass" }));
    for (const family of ["binding", "scheme_information", "trusted_entity", "service", "signature"]) {
      expect(checks).toContainEqual(expect.objectContaining({ id: `ts119602.profile.${profile}.${family}`, status: "pass" }));
    }
  });

  it("separates custom application profiles from base and Annex failures", () => {
    const custom = profileInput("pid_providers");
    custom.metadata.loteType = "https://example.test/unregistered-profile";
    const customChecks = buildTs119602ProfileFindings(custom);
    expect(customChecks).toEqual([
      expect.objectContaining({
        id: "ts119602.profile.dispatch",
        status: "unsupported",
        severity: "warning",
        message: expect.stringContaining("conformance to this custom application profile is not established"),
        evidence: expect.objectContaining({
          embeddedType: "https://example.test/unregistered-profile",
          applicationProfile: "custom_or_unregistered",
          applicationProfileConformance: "not_established",
          schemeMode: "explicit",
        }),
      }),
    ]);

    const implicit = profileInput("pid_providers");
    implicit.metadata.loteType = undefined;
    implicit.metadata.fields.LoTEType.present = false;
    implicit.metadata.schemeInformationUris = [];
    implicit.metadata.schemeNames = [];
    implicit.metadata.statusDeterminationApproach = undefined;
    implicit.metadata.schemeTypeCommunityRules = [];
    implicit.metadata.policy = { present: false, policyPointerCount: 0, legalNoticeCount: 0, unknownEntryCount: 0 };
    for (const field of ["SchemeName", "SchemeInformationURI", "StatusDeterminationApproach", "SchemeTypeCommunityRules", "PolicyOrLegalNotice"] as const) {
      implicit.metadata.fields[field].present = false;
    }
    expect(find(buildTs119602ProfileFindings(implicit), "ts119602.profile.dispatch")).toMatchObject({
      status: "not_applicable",
      evidence: expect.objectContaining({ schemeMode: "implicit", typePresent: false, applicationProfileConformance: "not_applicable" }),
    });

    const missingExplicitType = profileInput("pid_providers");
    missingExplicitType.metadata.loteType = undefined;
    missingExplicitType.metadata.fields.LoTEType.present = false;
    expect(find(buildTs119602ProfileFindings(missingExplicitType), "ts119602.profile.dispatch")).toMatchObject({
      status: "fail",
      severity: "critical",
      message: expect.stringContaining("requires LoTEType"),
      evidence: expect.objectContaining({ schemeMode: "explicit", typePresent: false }),
    });

    const malformedType = profileInput("pid_providers");
    malformedType.metadata.loteType = "not-an-absolute-uri";
    expect(find(buildTs119602ProfileFindings(malformedType), "ts119602.profile.dispatch")).toMatchObject({
      status: "fail",
      severity: "critical",
      message: expect.stringContaining("must be an absolute URI"),
    });

    const demanded = profileInput("pid_providers");
    demanded.metadata.loteType = "https://example.test/unregistered-profile";
    demanded.declaredProfile = "pid_providers";
    expect(find(buildTs119602ProfileFindings(demanded), "ts119602.profile.dispatch")).toMatchObject({
      status: "fail",
      severity: "critical",
      message: expect.stringContaining("caller declared the Annex D PID providers profile"),
      evidence: expect.objectContaining({ declaredProfile: "pid_providers", applicationProfileConformance: "not_established" }),
    });

    const wrongBinding = profileInput("wallet_providers");
    wrongBinding.binding = "scheme_explicit_xml";
    expect(find(buildTs119602ProfileFindings(wrongBinding), "ts119602.profile.wallet_providers.binding")).toMatchObject({ status: "fail", severity: "critical" });

    const conflictingDeclaration = profileInput("wallet_providers");
    conflictingDeclaration.profileSelectionStatus = "conflict";
    expect(buildTs119602ProfileFindings(conflictingDeclaration)).toEqual([
      expect.objectContaining({ id: "ts119602.profile.dispatch", status: "fail", severity: "critical", evidence: expect.objectContaining({ applicationProfileConformance: "conflict" }) }),
    ]);
  });

  it("reports focused scheme-information violations and uses six calendar months", () => {
    const input = profileInput("wrprc_providers");
    input.metadata.version = 2;
    input.metadata.statusDeterminationApproach = "http://uri.etsi.org/19602/WRPRCProvidersList/StatusDetn/EU";
    input.metadata.historyPeriod = 1;
    input.metadata.issueDateTime = "2026-01-31T00:00:00Z";
    input.metadata.nextUpdate = { present: true, value: "2026-08-01T00:00:00Z" };
    const check = find(buildTs119602ProfileFindings(input), "ts119602.profile.wrprc_providers.scheme_information");
    expect(check).toMatchObject({
      status: "fail",
      evidence: expect.objectContaining({
        statusDetermination: expect.objectContaining({ interpretation: "ts119602-v1.1.1-wrprc-uri-typo", valid: false }),
        nextUpdate: expect.objectContaining({ maximum: "2026-07-31T00:00:00.000Z", valid: false }),
      }),
    });

    input.metadata.version = 1;
    input.metadata.statusDeterminationApproach = TS119602_PROFILE_REGISTRY.wrprc_providers.statusDetermination;
    input.metadata.historyPeriod = undefined;
    input.metadata.nextUpdate.value = "2026-07-31T00:00:00Z";
    expect(find(buildTs119602ProfileFindings(input), "ts119602.profile.wrprc_providers.scheme_information")).toMatchObject({ status: "pass" });
  });

  it("defers final closed-list expired URI semantics to the contextual policy check", () => {
    const input = profileInput("wallet_providers");
    input.metadata.nextUpdate = { present: true, value: null };
    input.entities.entities[0].services[0].status = { present: true, value: "urn:example:status:expired" };
    expect(find(buildTs119602ProfileFindings(input), "ts119602.profile.wallet_providers.scheme_information")).toMatchObject({
      status: "pass",
      evidence: expect.objectContaining({ nextUpdate: expect.objectContaining({ finalClosed: true, valid: true }) }),
    });
    expect(find(buildTs119602ProfileFindings(input), "ts119602.profile.wallet_providers.service")).toMatchObject({ status: "pass" });
  });

  it("reports focused trusted-entity contact, role, and Pub-EAA law-reference failures", () => {
    const input = profileInput("pid_providers");
    input.entities.entities[0].address.electronicUris = [{ path: "/email", value: "mailto:contact@example.test" }];
    input.entities.entities[0].informationUris = [{ language: "en", value: "https://provider.example.test/policy" }];
    expect(find(buildTs119602ProfileFindings(input), "ts119602.profile.pid_providers.trusted_entity")).toMatchObject({ status: "fail" });

    const pubEaa = profileInput("pub_eaa_providers");
    pubEaa.entities.entities[0].tradeName = [{ language: "en", value: "missing law reference" }];
    expect(find(buildTs119602ProfileFindings(pubEaa), "ts119602.profile.pub_eaa_providers.trusted_entity")).toMatchObject({ status: "fail" });

    const greek = profileInput("pid_providers");
    greek.entities.entities[0].informationUris[1].value = "http://uri.etsi.org/19602/ListOfTrustedEntities/PIDProvider/EL";
    expect(find(buildTs119602ProfileFindings(greek), "ts119602.profile.pid_providers.trusted_entity")).toMatchObject({ status: "pass" });
    greek.entities.entities[0].informationUris[1].value = "http://uri.etsi.org/19602/ListOfTrustedEntities/PIDProvider/GR";
    expect(find(buildTs119602ProfileFindings(greek), "ts119602.profile.pid_providers.trusted_entity")).toMatchObject({ status: "fail" });
  });

  it("validates asserted registration identifiers without claiming an official-record match", () => {
    const malformed = profileInput("pid_providers");
    malformed.entities.entities[0].tradeNamePresent = true;
    malformed.entities.entities[0].tradeName = [{ language: "en", value: "VATde-malformed" }];
    expect(find(buildTs119602ProfileFindings(malformed), "ts119602.profile.pid_providers.trusted_entity")).toMatchObject({
      status: "fail",
      evidence: expect.objectContaining({
        results: [expect.objectContaining({
          registrationIdentifiers: expect.objectContaining({ malformedIdentifiers: ["VATde-malformed"], valid: false }),
        })],
      }),
    });

    const asserted = profileInput("pid_providers");
    asserted.entities.entities[0].tradeNamePresent = true;
    asserted.entities.entities[0].tradeName = [{ language: "en", value: "VATDE-123456789" }];
    expect(find(buildTs119602ProfileFindings(asserted), "ts119602.profile.pid_providers.trusted_entity")).toMatchObject({
      status: "pass",
      evidence: expect.objectContaining({
        results: [expect.objectContaining({ officialRegistrationMatch: "not_checked_without_authoritative_records" })],
      }),
    });
    expect(find(buildTs119602ProfileFindings(asserted), "ts119602.profile.pid_providers.service")).toMatchObject({
      status: "fail",
      evidence: expect.objectContaining({
        results: [expect.objectContaining({ certificateRegistrationMatch: expect.objectContaining({ required: true, valid: false }) })],
      }),
    });
  });

  it("includes locally validated associated-body extension evidence in the profile result", () => {
    const input = profileInput("wallet_providers");
    input.entities.entities[0].extensionsPresent = true;
    input.entities.entities[0].extensions = [{
      path: "/entity/0/extension/0",
      critical: false,
      identifier: "OtherAssociatedBodies",
      recognized: true,
      payloadValid: false,
      payloadEvidence: [{ AssociatedBodyName: [] }],
    }];
    expect(find(buildTs119602ProfileFindings(input), "ts119602.profile.wallet_providers.trusted_entity")).toMatchObject({
      status: "fail",
      evidence: expect.objectContaining({
        results: [expect.objectContaining({ associatedBodies: expect.objectContaining({ extensionCount: 1, valid: false }) })],
      }),
    });
  });

  it("enforces profile-specific service types, extensions, status/history, certificates, and supply points", () => {
    const pid = profileInput("pid_providers");
    pid.entities.entities[0].services[0].typeIdentifier.value = "https://example.test/wrong";
    expect(find(buildTs119602ProfileFindings(pid), "ts119602.profile.pid_providers.service")).toMatchObject({ status: "fail" });

    const wallet = profileInput("wallet_providers");
    wallet.entities.entities[0].services[0].extensions = [];
    expect(find(buildTs119602ProfileFindings(wallet), "ts119602.profile.wallet_providers.service")).toMatchObject({ status: "fail" });

    const pubEaa = profileInput("pub_eaa_providers");
    pubEaa.entities.entities[0].services[0].status.value = "https://example.test/wrong-status";
    pubEaa.entities.entities[0].services[0].history[0].identity.certificates = [{ path: "/history/cert", value: certificate }];
    expect(find(buildTs119602ProfileFindings(pubEaa), "ts119602.profile.pub_eaa_providers.service")).toMatchObject({ status: "fail" });

    const registrar = profileInput("registrars_and_registers");
    registrar.entities.entities[0].services[0].supplyPoints = [];
    expect(find(buildTs119602ProfileFindings(registrar), "ts119602.profile.registrars_and_registers.service")).toMatchObject({ status: "fail" });
  });

  it("requires WRPAC and WRPRC service certificates to be CA-capable certificate issuers", () => {
    for (const profile of ["wrpac_providers", "wrprc_providers"] as const) {
      const input = profileInput(profile);
      input.entities.entities[0].services[0].identity.certificates[0].value = endEntityCertificate;
      expect(find(buildTs119602ProfileFindings(input), `ts119602.profile.${profile}.service`)).toMatchObject({
        status: "fail",
        evidence: expect.objectContaining({
          results: [expect.objectContaining({
            certificatePurpose: expect.objectContaining({
              purpose: "certificate_issuer_signature_verification",
              valid: false,
              observations: [expect.objectContaining({ ca: false, basicConstraintsValid: false })],
            }),
          })],
        }),
      });

      input.entities.entities[0].services[0].identity.certificates[0].value = caCertificate;
      expect(find(buildTs119602ProfileFindings(input), `ts119602.profile.${profile}.service`)).toMatchObject({
        status: "pass",
        evidence: expect.objectContaining({
          results: [expect.objectContaining({
            certificatePurpose: expect.objectContaining({
              valid: true,
              observations: [expect.objectContaining({ ca: true, keyUsage: expect.arrayContaining(["keyCertSign"]) })],
            }),
          })],
        }),
      });
    }
  });

  it("accepts a direct PID signing certificate and rejects PID certificates with incompatible usage", () => {
    const direct = profileInput("pid_providers");
    expect(find(buildTs119602ProfileFindings(direct), "ts119602.profile.pid_providers.service")).toMatchObject({
      status: "pass",
      evidence: expect.objectContaining({
        results: [expect.objectContaining({
          certificatePurpose: expect.objectContaining({
            purpose: "pid_signature_or_seal_verification",
            outcome: "pass",
            policy: expect.objectContaining({
              interpretationId: "ts119602-v1.1.1-pid-service-certificate-role",
              acceptsIssuingCa: false,
            }),
            limits: expect.objectContaining({
              pkixPathValidation: "not_checked_without_external_chain_or_anchor_evidence",
              signerAuthorisation: "not_checked_without_authorisation_evidence",
            }),
            observations: [expect.objectContaining({
              role: "direct_signing",
              outcome: "compatible",
              keyUsage: expect.arrayContaining(["digitalSignature"]),
            })],
          }),
        })],
      }),
    });

    const incompatible = profileInput("pid_providers");
    incompatible.entities.entities[0].services[0].identity.certificates[0].value = incompatibleKeyUsageCertificate;
    const check = find(buildTs119602ProfileFindings(incompatible), "ts119602.profile.pid_providers.service");
    expect(check).toMatchObject({
      status: "fail",
      message: expect.stringContaining("Example Encryption-Only Certificate"),
      evidence: expect.objectContaining({
        results: [expect.objectContaining({
          certificatePurpose: expect.objectContaining({
            outcome: "fail",
            observations: [expect.objectContaining({
              keyUsage: ["keyEncipherment"],
              outcome: "incompatible",
              reason: expect.stringContaining("contains none of"),
            })],
          }),
        })],
      }),
    });
  });

  it("reports a CA-only PID certificate as bounded possible certification-path evidence", () => {
    const input = profileInput("pid_providers");
    input.entities.entities[0].services[0].identity.certificates[0].value = caCertificate;
    const check = find(buildTs119602ProfileFindings(input), "ts119602.profile.pid_providers.service");
    expect(check).toMatchObject({
      status: "inconclusive",
      severity: "warning",
      message: expect.stringContaining("Example Service CA"),
      evidence: expect.objectContaining({
        results: [expect.objectContaining({
          indeterminate: true,
          certificatePurpose: expect.objectContaining({
            outcome: "inconclusive",
            observations: [expect.objectContaining({
              role: "issuing_ca",
              outcome: "insufficient_evidence",
              basicConstraintsValid: true,
              keyUsageValid: true,
              keyUsage: expect.arrayContaining(["keyCertSign", "crlSign"]),
              reason: expect.stringContaining("possible certification path"),
            })],
          }),
        })],
      }),
    });
  });

  it("passes a PID service that lists a direct signing certificate alongside a possible issuing CA", () => {
    const input = profileInput("pid_providers");
    input.entities.entities[0].services[0].identity.certificates.push({ path: "/entity/0/service/0/ca", value: caCertificate });
    expect(find(buildTs119602ProfileFindings(input), "ts119602.profile.pid_providers.service")).toMatchObject({
      status: "pass",
      evidence: expect.objectContaining({
        results: [expect.objectContaining({
          indeterminate: false,
          certificatePurpose: expect.objectContaining({
            outcome: "pass",
            observations: [
              expect.objectContaining({ role: "direct_signing", outcome: "compatible" }),
              expect.objectContaining({ role: "issuing_ca", outcome: "insufficient_evidence" }),
            ],
          }),
        })],
      }),
    });
  });

  it("accepts wallet component authentication through direct and issuing-CA roles and rejects incompatible usage", () => {
    const direct = profileInput("wallet_providers");
    expect(find(buildTs119602ProfileFindings(direct), "ts119602.profile.wallet_providers.service")).toMatchObject({
      status: "pass",
      evidence: expect.objectContaining({
        results: [expect.objectContaining({
          certificatePurpose: expect.objectContaining({
            purpose: "wallet_unit_component_authentication_and_validation",
            outcome: "pass",
            policy: expect.objectContaining({
              interpretationId: "ts119602-v1.1.1-wallet-service-certificate-role",
              acceptsIssuingCa: true,
            }),
            observations: [expect.objectContaining({ role: "direct_signing", outcome: "compatible" })],
          }),
        })],
      }),
    });

    const issuingCa = profileInput("wallet_providers");
    issuingCa.entities.entities[0].services[0].identity.certificates[0].value = caCertificate;
    expect(find(buildTs119602ProfileFindings(issuingCa), "ts119602.profile.wallet_providers.service")).toMatchObject({
      status: "pass",
      evidence: expect.objectContaining({
        results: [expect.objectContaining({
          certificatePurpose: expect.objectContaining({
            outcome: "pass",
            observations: [expect.objectContaining({
              role: "issuing_ca",
              outcome: "compatible",
              basicConstraintsValid: true,
              keyUsage: expect.arrayContaining(["keyCertSign"]),
              reason: expect.stringContaining("validate wallet-unit component certificates"),
            })],
          }),
        })],
      }),
    });

    const incompatible = profileInput("wallet_providers");
    incompatible.entities.entities[0].services[0].identity.certificates[0].value = incompatibleKeyUsageCertificate;
    expect(find(buildTs119602ProfileFindings(incompatible), "ts119602.profile.wallet_providers.service")).toMatchObject({
      status: "fail",
      message: expect.stringContaining("Example Encryption-Only Certificate"),
      evidence: expect.objectContaining({
        results: [expect.objectContaining({
          certificatePurpose: expect.objectContaining({
            outcome: "fail",
            observations: [expect.objectContaining({
              keyUsage: ["keyEncipherment"],
              outcome: "incompatible",
              reason: expect.stringContaining("cannot establish the wallet-component authentication role"),
            })],
          }),
        })],
      }),
    });
  });

  it.each(CONSISTENCY_FIXTURES)("rejects %s before choosing a PID or Wallet role", (name, usage, basicConstraintsPresent) => {
    for (const profile of ["pid_providers", "wallet_providers"] as const) {
      const input = profileInput(profile);
      input.entities.entities[0].name = [{ language: "en", value: "Test" }];
      input.entities.entities[0].services[0].identity.certificates[0].value = certificateConsistencyFixtures[name];
      const check = find(buildTs119602ProfileFindings(input), `ts119602.profile.${profile}.service`);
      expect(check).toMatchObject({
        status: "fail",
        severity: "error",
        message: expect.stringContaining("RFC 5280 section 4.2.1.9"),
      });
      const observation = certificatePurposeObservation(check);
      expect(observation).toMatchObject({
        role: "inconsistent_extensions",
        roleBasis: "asserted_key_usage",
        outcome: "incompatible",
        ca: false,
        basicConstraintsPresent,
        basicConstraintsMalformed: false,
        keyUsagePresent: true,
        keyUsageMalformed: false,
        violatedRule: expect.stringContaining("RFC 5280 section 4.2.1.9"),
        reason: expect.stringContaining(basicConstraintsPresent
          ? "BasicConstraints asserts CA=false"
          : "BasicConstraints is absent"),
      });
      expect(observation.keyUsage).toEqual(expect.arrayContaining(["keyCertSign", usage]));
      expect(check?.message).toContain("does not make the certificate usable");
      expect(check?.message).toContain(profile === "pid_providers" ? "Annex D Table D.3" : "Annex E Table E.3");
    }
  });

  it("rejects a keyCertSign-only certificate with CA=false instead of treating it as an issuing CA", () => {
    for (const profile of ["pid_providers", "wallet_providers"] as const) {
      const input = profileInput(profile);
      input.entities.entities[0].name = [{ language: "en", value: "Test" }];
      input.entities.entities[0].services[0].identity.certificates[0].value = certificateConsistencyFixtures.keyCertSignNotCa;
      const check = find(buildTs119602ProfileFindings(input), `ts119602.profile.${profile}.service`);
      expect(check).toMatchObject({ status: "fail", severity: "error", message: expect.stringContaining("RFC 5280 section 4.2.1.9") });
      const observation = certificatePurposeObservation(check);
      expect(observation).toMatchObject({
        role: "inconsistent_extensions",
        outcome: "incompatible",
        ca: false,
        basicConstraintsPresent: true,
        keyUsagePresent: true,
        violatedRule: expect.stringContaining("RFC 5280 section 4.2.1.9"),
        reason: expect.stringContaining("BasicConstraints asserts CA=false"),
      });
      // No direct-signing usage is present, so the rejection does not depend on one.
      expect(observation.keyUsage).toEqual(["keyCertSign"]);
    }
  });

  it("evaluates CA=true with direct and keyCertSign usages under the role policy", () => {
    for (const profile of ["pid_providers", "wallet_providers"] as const) {
      const input = profileInput(profile);
      input.entities.entities[0].name = [{ language: "en", value: "Test" }];
      input.entities.entities[0].services[0].identity.certificates[0].value = certificateConsistencyFixtures.directKeyCertSignCaTrue;
      const check = find(buildTs119602ProfileFindings(input), `ts119602.profile.${profile}.service`);
      expect(check).toMatchObject({ status: "pass" });
      const observation = certificatePurposeObservation(check);
      expect(observation).toMatchObject({
        role: "direct_signing_and_issuing_ca",
        outcome: "compatible",
        ca: true,
        basicConstraintsPresent: true,
        basicConstraintsMalformed: false,
        keyUsagePresent: true,
        keyUsageMalformed: false,
      });
      expect(observation.keyUsage).toEqual(expect.arrayContaining(["digitalSignature", "keyCertSign"]));
      expect(observation.violatedRule).toBeUndefined();
    }
  });

  it("keeps a malformed KeyUsage distinct from an absent one", () => {
    for (const profile of ["pid_providers", "wallet_providers"] as const) {
      const input = profileInput(profile);
      input.entities.entities[0].name = [{ language: "en", value: "Test" }];
      input.entities.entities[0].services[0].identity.certificates[0].value = certificateConsistencyFixtures.malformedKeyUsage;
      const check = find(buildTs119602ProfileFindings(input), `ts119602.profile.${profile}.service`);
      expect(check).toMatchObject({ status: "fail", severity: "error" });
      const observation = certificatePurposeObservation(check);
      expect(observation).toMatchObject({
        role: "other",
        outcome: "incompatible",
        keyUsagePresent: true,
        keyUsageMalformed: true,
        basicConstraintsPresent: true,
        basicConstraintsMalformed: false,
        violatedRule: expect.stringContaining("RFC 5280 section 4.2.1.3"),
        reason: expect.stringContaining("KeyUsage extension is present but malformed"),
      });
      expect(check?.message).not.toContain("no KeyUsage extension");
    }
  });

  it("rejects a malformed BasicConstraints even beside a direct usage", () => {
    for (const profile of ["pid_providers", "wallet_providers"] as const) {
      const input = profileInput(profile);
      input.entities.entities[0].name = [{ language: "en", value: "Test" }];
      input.entities.entities[0].services[0].identity.certificates[0].value = certificateConsistencyFixtures.malformedBasicConstraints;
      const check = find(buildTs119602ProfileFindings(input), `ts119602.profile.${profile}.service`);
      expect(check).toMatchObject({ status: "fail", severity: "error" });
      const observation = certificatePurposeObservation(check);
      expect(observation).toMatchObject({
        role: "other",
        outcome: "incompatible",
        basicConstraintsPresent: true,
        basicConstraintsMalformed: true,
        keyUsagePresent: true,
        keyUsageMalformed: false,
        reason: expect.stringContaining("BasicConstraints extension is present but malformed"),
      });
    }
  });

  it("does not let a valid identity hide an invalid sibling certificate", () => {
    for (const profile of ["pid_providers", "wallet_providers"] as const) {
      for (const invalidFirst of [false, true]) {
        const input = profileInput(profile);
        const invalid = { path: "/entity/0/service/0/invalid", value: certificateConsistencyFixtures.directKeyCertSignNotCa };
        const valid = { path: "/entity/0/service/0/valid", value: endEntityCertificate };
        input.entities.entities[0].services[0].identity.certificates = invalidFirst ? [invalid, valid] : [valid, invalid];
        const check = find(buildTs119602ProfileFindings(input), `ts119602.profile.${profile}.service`);
        expect(check).toMatchObject({ status: "fail", severity: "error" });
        const observations = certificatePurposeObservations(check);
        expect(observations).toHaveLength(2);
        expect(observations.filter((entry) => entry.outcome === "compatible")).toHaveLength(1);
        expect(observations.filter((entry) => entry.outcome === "incompatible")).toHaveLength(1);
        expect(check?.message).toContain("Test digitalSignature keyCertSign CA false");
      }
    }
  });

  it("keeps absent KeyUsage inconclusive rather than malformed", () => {
    for (const profile of ["pid_providers", "wallet_providers"] as const) {
      const input = profileInput(profile);
      input.entities.entities[0].name = [{ language: "en", value: "Test" }];
      input.entities.entities[0].services[0].identity.certificates[0].value = certificateConsistencyFixtures.noKeyUsage;
      const check = find(buildTs119602ProfileFindings(input), `ts119602.profile.${profile}.service`);
      expect(check).toMatchObject({ status: "inconclusive", severity: "warning" });
      expect(certificatePurposeObservation(check)).toMatchObject({
        roleBasis: "absent_key_usage",
        outcome: "insufficient_evidence",
        keyUsagePresent: false,
        keyUsageMalformed: false,
        basicConstraintsPresent: true,
        basicConstraintsMalformed: false,
      });
    }
  });

  it.each(["pid_providers", "wallet_providers"] as const)("does not convert missing KeyUsage into a passing %s certificate role", (profile) => {
    const input = profileInput(profile);
    input.entities.entities[0].name = [{ language: "en", value: "JSON-Operator" }];
    input.entities.entities[0].services[0].identity.certificates[0].value = certificate;
    const check = find(buildTs119602ProfileFindings(input), `ts119602.profile.${profile}.service`);
    expect(check).toMatchObject({
      status: "inconclusive",
      severity: "warning",
      message: expect.stringContaining("TS602-10-JAdES-Test"),
      evidence: expect.objectContaining({
        results: [expect.objectContaining({
          indeterminate: true,
          certificatePurpose: expect.objectContaining({
            outcome: "inconclusive",
            observations: [expect.objectContaining({
              role: "not_established",
              roleBasis: "absent_key_usage",
              keyUsagePresent: false,
              outcome: "insufficient_evidence",
            })],
          }),
        })],
      }),
    });
  });

  it("retains Annex F/G/H/I certificate-role outcomes", () => {
    const pubEaaCa = profileInput("pub_eaa_providers");
    pubEaaCa.entities.entities[0].services[0].identity.certificates[0].value = caCertificate;
    expect(find(buildTs119602ProfileFindings(pubEaaCa), "ts119602.profile.pub_eaa_providers.service")).toMatchObject({
      status: "pass",
      evidence: expect.objectContaining({
        results: [expect.objectContaining({
          certificatePurpose: expect.objectContaining({
            purpose: "attestation_signature_or_issuing_ca_verification",
            observations: [expect.objectContaining({ role: "issuing_ca", outcome: "compatible" })],
          }),
        })],
      }),
    });

    const pubEaaIncompatible = profileInput("pub_eaa_providers");
    pubEaaIncompatible.entities.entities[0].services[0].identity.certificates[0].value = incompatibleKeyUsageCertificate;
    expect(find(buildTs119602ProfileFindings(pubEaaIncompatible), "ts119602.profile.pub_eaa_providers.service")).toMatchObject({ status: "fail" });

    const registrarCa = profileInput("registrars_and_registers");
    registrarCa.entities.entities[0].services[0].identity.certificates[0].value = caCertificate;
    expect(find(buildTs119602ProfileFindings(registrarCa), "ts119602.profile.registrars_and_registers.service")).toMatchObject({
      status: "fail",
      evidence: expect.objectContaining({
        results: [expect.objectContaining({
          certificatePurpose: expect.objectContaining({
            purpose: "service_output_signature_or_seal_verification",
            observations: [expect.objectContaining({
              role: "direct_signing",
              outcome: "incompatible",
              requiredUsages: ["digitalSignature", "nonRepudiation"],
            })],
          }),
        })],
      }),
    });

    const registrarDirect = profileInput("registrars_and_registers");
    expect(find(buildTs119602ProfileFindings(registrarDirect), "ts119602.profile.registrars_and_registers.service")).toMatchObject({ status: "pass" });
  });

  it.each(["wrpac_providers", "wrprc_providers", "pub_eaa_providers", "registrars_and_registers"] as const)("applies intrinsic extension consistency before the %s generic role", (profile) => {
    const malformedKeyUsage = profileInput(profile);
    malformedKeyUsage.entities.entities[0].name = [{ language: "en", value: "Test" }];
    malformedKeyUsage.entities.entities[0].services[0].identity.certificates[0].value = certificateConsistencyFixtures.malformedKeyUsage;
    const malformedKeyUsageCheck = find(buildTs119602ProfileFindings(malformedKeyUsage), `ts119602.profile.${profile}.service`);
    expect(malformedKeyUsageCheck).toMatchObject({ status: "fail", severity: "error" });
    expect(certificatePurposeObservation(malformedKeyUsageCheck)).toMatchObject({
      role: "other",
      outcome: "incompatible",
      keyUsagePresent: true,
      keyUsageMalformed: true,
      violatedRule: expect.stringContaining("RFC 5280 section 4.2.1.3"),
      reason: expect.stringContaining("KeyUsage extension is present but malformed"),
    });
    expect(malformedKeyUsageCheck?.message).not.toContain("KeyUsage is absent");

    const malformedBasicConstraints = profileInput(profile);
    malformedBasicConstraints.entities.entities[0].name = [{ language: "en", value: "Test" }];
    malformedBasicConstraints.entities.entities[0].services[0].identity.certificates[0].value = certificateConsistencyFixtures.malformedBasicConstraints;
    const malformedBasicConstraintsCheck = find(buildTs119602ProfileFindings(malformedBasicConstraints), `ts119602.profile.${profile}.service`);
    expect(malformedBasicConstraintsCheck).toMatchObject({ status: "fail", severity: "error" });
    expect(certificatePurposeObservation(malformedBasicConstraintsCheck)).toMatchObject({
      role: "other",
      outcome: "incompatible",
      basicConstraintsPresent: true,
      basicConstraintsMalformed: true,
      reason: expect.stringContaining("BasicConstraints extension is present but malformed"),
    });

    for (const [fixture, basicConstraintsPresent] of [
      ["directKeyCertSignNotCa", true],
      ["directKeyCertSignNoBasicConstraints", false],
    ] as const) {
      const inconsistent = profileInput(profile);
      inconsistent.entities.entities[0].name = [{ language: "en", value: "Test" }];
      inconsistent.entities.entities[0].services[0].identity.certificates[0].value = certificateConsistencyFixtures[fixture];
      const inconsistentCheck = find(buildTs119602ProfileFindings(inconsistent), `ts119602.profile.${profile}.service`);
      expect(inconsistentCheck).toMatchObject({
        status: "fail",
        severity: "error",
        message: expect.stringContaining("RFC 5280 section 4.2.1.9"),
      });
      expect(certificatePurposeObservation(inconsistentCheck)).toMatchObject({
        role: "inconsistent_extensions",
        outcome: "incompatible",
        ca: false,
        basicConstraintsPresent,
        violatedRule: expect.stringContaining("RFC 5280 section 4.2.1.9"),
        reason: expect.stringContaining(basicConstraintsPresent ? "BasicConstraints asserts CA=false" : "BasicConstraints is absent"),
      });
    }

    const wellFormed = profileInput(profile);
    wellFormed.entities.entities[0].name = [{ language: "en", value: "Test" }];
    wellFormed.entities.entities[0].services[0].identity.certificates[0].value = certificateConsistencyFixtures.directKeyCertSignCaTrue;
    expect(find(buildTs119602ProfileFindings(wellFormed), `ts119602.profile.${profile}.service`)).toMatchObject({ status: "pass" });
  });

  it("renders the RFC 5280 contradiction in Markdown and the TS 119 602 verdict", async () => {
    const wallet = JSON.parse(await readFile("test/fixtures/ts119602-wallet-profile.json", "utf8")) as {
      LoTE: {
        TrustedEntitiesList: Array<{
          TrustedEntityInformation: { TEName: Array<{ language: string; value: string }> };
          TrustedEntityServices: Array<{
            ServiceInformation: { ServiceDigitalIdentity: { X509Certificates: Array<{ val: string }> } };
          }>;
        }>;
      };
    };
    wallet.LoTE.TrustedEntitiesList[0].TrustedEntityInformation.TEName = [{ language: "en", value: "Test" }];
    wallet.LoTE.TrustedEntitiesList[0].TrustedEntityServices[0].ServiceInformation.ServiceDigitalIdentity.X509Certificates[0].val = certificateConsistencyFixtures.directKeyCertSignNotCa;
    const content = JSON.stringify(wallet);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(content, {
      status: 200,
      headers: { "content-type": "application/json" },
    })) as typeof fetch);
    try {
      const result = await runAuditFromJson({
        LoTE: {
          ListAndSchemeInformation: {
            LoTEType: "http://uri.etsi.org/19602/LoTLType/EUListOfTrustedLists",
            PointersToOtherLoTE: [{ LoTELocation: "https://example.test/wallet-providers.json" }],
          },
        },
      }, {
        concurrency: 1,
        timeoutMs: 1_000,
        strict: false,
        includeJsonLoteChecks: true,
        fetch: true,
      }, "test");

      const child = result.json.results[0];
      expect(child.ts119602.conformanceLevel).toBe("non_conformant");
      expect(child.ts119602.checks).toContainEqual(expect.objectContaining({
        id: "ts119602.profile.wallet_providers.service",
        status: "fail",
        severity: "error",
        message: expect.stringContaining("RFC 5280 section 4.2.1.9"),
      }));
      expect(result.markdown).toContain("#### Failed · Wallet providers profile (Annex E): service and history rules");
      expect(result.markdown).not.toContain("ts119602.profile.wallet_providers.service");
      expect(result.markdown).toContain("RFC 5280 section 4.2.1.9");
      expect(result.markdown).toContain("Test digitalSignature keyCertSign CA false");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps wallet certificate-role evidence separate from list-signing and signature checks", () => {
    const input = profileInput("wallet_providers");
    input.signatureChecks = input.signatureChecks.map((entry, index) => (index === 1 ? signatureCheck("json_lote.signature.jades_cryptographic_verification_result", "fail") : entry));
    const checks = buildTs119602ProfileFindings(input);
    expect(find(checks, "ts119602.profile.wallet_providers.signature")).toMatchObject({ status: "fail", severity: "critical" });
    expect(find(checks, "ts119602.profile.wallet_providers.service")).toMatchObject({
      status: "pass",
      evidence: expect.objectContaining({
        results: [expect.objectContaining({
          certificatePurpose: expect.objectContaining({
            limits: expect.objectContaining({
              listSigningCertificate: "separate_signature_check",
              signatureVerification: "separate_signature_check",
              certificateValidity: "separate_certificate_validity_check",
              certificateAuthority: "not_checked_without_authority_evidence",
              schemeApproval: "not_checked_scheme_status_is_separate",
              privateKeyPossession: "not_checked",
            }),
          }),
        })],
      }),
    });
  });

  it("keeps profile signature failure separate from otherwise passing profile families", () => {
    const input = profileInput("wrpac_providers");
    input.signatureChecks = input.signatureChecks.map((entry, index) => (index === 1 ? signatureCheck("json_lote.signature.jades_cryptographic_verification_result", "fail") : entry));
    const checks = buildTs119602ProfileFindings(input);
    expect(find(checks, "ts119602.profile.wrpac_providers.signature")).toMatchObject({ status: "fail", severity: "critical" });
    expect(find(checks, "ts119602.profile.wrpac_providers.service")).toMatchObject({ status: "pass" });
  });
});

function profileInput(profile: SelectedProfile): Ts119602ProfileAssessmentInput {
  const registry = TS119602_PROFILE_REGISTRY[profile];
  const fields = Object.fromEntries(TS119602_SCHEME_FIELDS.map((field) => [field, { present: true, count: 1 }])) as Ts119602MetadataInput["fields"];
  const roleUri = `http://uri.etsi.org/19602/ListOfTrustedEntities/${registry.roleUriName}/DE`;
  const metadata: Ts119602MetadataInput = {
    binding: "json",
    schemeInformationContainerPresent: true,
    fields,
    loteTag: { present: false },
    version: 1,
    sequence: 1,
    loteType: `http://uri.etsi.org/19602/LoTEType/${profileTypeName(profile)}`,
    schemeInformationUris: registry.schemeInformationUriMinimum === 2
      ? ["https://example.test/profile", "https://example.test/archive"]
      : ["https://example.test/profile"],
    statusDeterminationApproach: registry.statusDetermination,
    schemeTypeCommunityRules: [registry.schemeRules],
    schemeNames: [{ language: "en", value: "EU:Profile test" }],
    territory: "EU",
    address: { present: true, structure: { childNames: [], violations: [], valid: true }, postalAddresses: [{ path: "/scheme/address", streetPresent: true, countryPresent: true }], electronicUris: [] },
    policy: { present: true, policyPointerCount: 1, legalNoticeCount: 0, unknownEntryCount: 0 },
    historyPeriod: registry.historyPeriod === "absent" ? undefined : registry.historyPeriod,
    pointers: registry.pointers === "present" ? [{ path: "/pointer", location: "https://example.test/self", identityCount: 1, qualifiers: [{ path: "/pointer/qualifier", typePresent: true, operatorNamePresent: true, mimeTypePresent: true }] }] : [],
    issueDateTime: "2026-01-31T00:00:00Z",
    nextUpdate: { present: true, value: "2026-07-31T00:00:00Z" },
    serviceStatuses: [],
    distributionPoints: { present: false, values: [] },
    extensions: { present: false, values: [] },
    assessmentDate: new Date("2026-02-01T00:00:00Z"),
  };
  const service = baseService(registry.serviceTypes[0], profile);
  if (registry.walletServiceIdentifier) {
    service.extensionsPresent = true;
    service.extensions = [{ path: "/service/extension", critical: false, identifier: "ServiceUniqueIdentifier", recognized: true, payloadValid: true, payloadEvidence: "urn:wallet:test" }];
  }
  if (registry.registerSupplyPoint) {
    service.supplyPointsPresent = true;
    service.supplyPoints = [{ path: "/service/supply", uri: "https://example.test/register" }];
  }
  if (profile === "pub_eaa_providers") {
    service.status = { present: true, value: "http://uri.etsi.org/19602/PubEAAProvidersList/SvcStatus/notified" };
    service.statusStartingTime = { present: true, value: "2026-01-31T00:00:00Z" };
    service.historyPresent = true;
    service.history = [{
      path: "/service/history/0",
      name: [{ language: "en", value: "Profile service" }],
      identity: { path: "/service/history/0/identity", present: true, certificates: [], subjectNames: [], publicKeys: [], skis: [{ path: "/service/history/0/ski", value: "AQID" }], otherIds: [] },
      status: { present: true, value: "http://uri.etsi.org/19602/PubEAAProvidersList/SvcStatus/withdrawn" },
      statusStartingTime: { present: true, value: "2026-01-01T00:00:00Z" },
      typeIdentifier: registry.serviceTypes[0],
      extensions: [],
    }];
  }
  const entity = {
    path: "/entity/0",
    structure: structure("/entity/0", "object", ["TrustedEntityInformation", "TrustedEntityServices"]),
    informationStructure: structure("/entity/0/information", "object", ["TEName", "TEAddress", "TEInformationURI"]),
    servicesStructure: structure("/entity/0/services", "array", ["TrustedEntityService"]),
    informationPresent: true,
    servicesContainerPresent: true,
    name: [{ language: "en", value: "Example Trust Provider S.p.A." }],
    tradeNamePresent: profile === "pub_eaa_providers",
    tradeName: profile === "pub_eaa_providers" ? [{ language: "en", value: "OJ:EU:2025-1569" }] : [],
    address: {
      present: true,
      structure: { childNames: ["TEPostalAddress", "TEElectronicAddress"], violations: [], valid: true },
      postalAddresses: [{ path: "/entity/0/address", streetPresent: true, countryPresent: true, language: "en", value: "1 Example Street EU" }],
      electronicUris: [
        { path: "/entity/0/email", value: "mailto:contact@example.test", language: "en" },
        { path: "/entity/0/telephone", value: "tel:+3900000000", language: "en" },
        ...(registry.roleUriLocation === "address" ? [{ path: "/entity/0/role", value: roleUri, language: "en" }] : []),
      ],
    },
    informationUris: [
      { language: "en", value: "https://provider.example.test/policy" },
      ...(registry.roleUriLocation === "information" ? [{ language: "en", value: roleUri }] : []),
    ],
    extensionsPresent: false,
    extensions: [],
    services: [service],
  };
  const entities: Ts119602EntitiesInput = {
    containerPresent: true,
    listStructure: structure("/entities", "array", ["TrustedEntity"]),
    entities: [entity],
    historyPeriod: metadata.historyPeriod,
    listIssueDateTime: metadata.issueDateTime,
    assessmentDate: metadata.assessmentDate,
  };
  return {
    binding: "scheme_explicit_json",
    metadata,
    entities,
    signatureChecks: [
      signatureCheck("json_lote.signature.jades_baseline_b", "pass"),
      signatureCheck("json_lote.signature.jades_cryptographic_verification_result", "pass"),
    ],
  };
}

function baseService(serviceType: string, profile: SelectedProfile): Ts119602ServiceObservation {
  const serviceCertificate = profile === "wrpac_providers" || profile === "wrprc_providers" ? caCertificate : endEntityCertificate;
  return {
    path: "/entity/0/service/0",
    structure: structure("/entity/0/service/0", "object", ["ServiceInformation"]),
    informationStructure: structure("/entity/0/service/0/information", "object", ["ServiceName", "ServiceDigitalIdentity"]),
    informationPresent: true,
    name: [{ language: "en", value: "Profile service" }],
    identity: { path: "/entity/0/service/0/identity", present: true, certificates: [{ path: "/entity/0/service/0/certificate", value: serviceCertificate }], subjectNames: [], publicKeys: [], skis: [], otherIds: [] },
    typeIdentifier: { present: true, value: serviceType },
    status: { present: false, value: undefined },
    statusStartingTime: { present: false, value: undefined },
    schemeDefinitionPresent: false,
    schemeDefinitionUris: [],
    supplyPointsPresent: false,
    supplyPoints: [],
    teDefinitionPresent: false,
    teDefinitionUris: [],
    extensionsPresent: false,
    extensions: [],
    historyPresent: false,
    history: [],
  };
}

function structure(path: string, observedType: "object" | "array", childNames: string[]) {
  return { path, binding: "json" as const, observedType, childNames, violations: [], valid: true };
}

function signatureCheck(id: string, status: CheckResult["status"]): CheckResult {
  return { id, category: "signature", status, severity: status === "pass" ? "info" : "critical", message: id };
}

function profileTypeName(profile: SelectedProfile): string {
  return {
    pid_providers: "EUPIDProvidersList",
    wallet_providers: "EUWalletProvidersList",
    wrpac_providers: "EUWRPACProvidersList",
    wrprc_providers: "EUWRPRCProvidersList",
    pub_eaa_providers: "EUPubEAAProvidersList",
    registrars_and_registers: "EURegistrarsAndRegistersList",
  }[profile];
}

function find(checks: CheckResult[], id: string): CheckResult | undefined {
  return checks.find((check) => check.id === id);
}

interface CertificatePurposeTestObservation {
  role: string;
  roleBasis: string;
  outcome: string;
  ca?: boolean;
  basicConstraintsPresent: boolean;
  basicConstraintsMalformed: boolean;
  keyUsage: string[];
  keyUsagePresent: boolean;
  keyUsageMalformed: boolean;
  violatedRule?: string;
  reason: string;
}

function certificatePurposeObservations(check: CheckResult | undefined): CertificatePurposeTestObservation[] {
  const evidence = check?.evidence as
    | { results?: Array<{ certificatePurpose?: { observations?: CertificatePurposeTestObservation[] } }> }
    | undefined;
  return evidence?.results?.flatMap((result) => result.certificatePurpose?.observations ?? []) ?? [];
}

function certificatePurposeObservation(check: CheckResult | undefined): CertificatePurposeTestObservation {
  const observations = certificatePurposeObservations(check);
  expect(observations).toHaveLength(1);
  return observations[0];
}
