import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { beforeAll, describe, expect, it } from "vitest";
import { assessArtifactContent } from "../src/audit.js";
import { assessXmlLoteMetadata } from "../src/xml/loteMetadata.js";
import { TS119602_PROFILE_REGISTRY } from "../src/standards/ts119602Profiles.js";
import type { CheckResult, TrustedListAuditResult } from "../src/types.js";

const ETSI_NS = "http://uri.etsi.org/019602/v1#";
// The signed fixtures embed a throwaway self-signed test certificate; the private key
// used to generate them is not part of the repository.
const IDUNION_FIXTURE = "test/fixtures/ts119602-idunion-unqualified-root.xml";
const PUB_EAA_SIGNED_FIXTURE = "test/fixtures/ts119602-pub-eaa-signed.xml";
const PUB_EAA_SIGNED_TERRITORY_DE_FIXTURE = "test/fixtures/ts119602-pub-eaa-signed-territory-de.xml";
const ASSESSMENT_DATE = new Date("2026-12-01T00:00:00Z");

const hasXmllint = spawnSync("xmllint", ["--version"], { encoding: "utf8" }).status === 0;
const hasXmlsec = spawnSync("xmlsec1", ["--version"], { encoding: "utf8" }).status === 0;

let certificate = "";
let caCertificate = "";

beforeAll(async () => {
  certificate = (await readFile("test/fixtures/ts119612-service-end-entity.cert.pem", "utf8"))
    .replace(/-----BEGIN CERTIFICATE-----|-----END CERTIFICATE-----|\s+/g, "");
  caCertificate = (await readFile("test/fixtures/ts119612-service-ca.cert.pem", "utf8"))
    .replace(/-----BEGIN CERTIFICATE-----|-----END CERTIFICATE-----|\s+/g, "");
});

describe("ETSI TS 119 602 IDunion regression matrix", () => {
  it("keeps a correct root namespace with the wrong local name as a warning while extracting diagnostics", async () => {
    const xml = baseLote(certificate)
      .replace("<ListOfTrustedEntities ", "<TrustedEntitiesList ")
      .replace("</ListOfTrustedEntities>", "</TrustedEntitiesList>");
    const result = await assess(xml);

    expect(check(result, "xml_lote.structure.xml_binding")).toMatchObject({
      status: "warn",
      severity: "warning",
      evidence: expect.objectContaining({
        binding: "we_build_compatibility",
        observedRootLocalName: "TrustedEntitiesList",
        observedRootNamespace: ETSI_NS,
      }),
    });
    expect(check(result, "ts119602.service.name")).toMatchObject({ status: "pass" });
    expect(result.extracted).toMatchObject({ trustServiceProviderCount: 1, serviceCount: 1 });
    if (hasXmllint) expect(check(result, "ts119602.binding.xml_schema").status).toBe("fail");
  });

  it("fails a correct local name with no root namespace while extracting prefixed diagnostics", async () => {
    const idunion = await readFile(IDUNION_FIXTURE, "utf8");
    const xml = idunion
      .replace('<TrustedEntitiesList xmlns:lote=', '<ListOfTrustedEntities xmlns:lote=')
      .replace(/<\/TrustedEntitiesList>(\s*)$/, "</ListOfTrustedEntities>$1");
    const result = await assessXmlLoteMetadata(xml, ASSESSMENT_DATE);

    expect(check(result, "xml_lote.structure.xml_binding")).toMatchObject({
      status: "fail",
      severity: "critical",
      evidence: expect.objectContaining({
        binding: "unsupported",
        observedRootLocalName: "ListOfTrustedEntities",
        observedRootNamespace: "",
      }),
    });
    expect(check(result, "ts119602.service.name")).toMatchObject({
      status: "fail",
      evidence: expect.objectContaining({ serviceCount: 5, invalidServiceCount: 4, blankNameCount: 3, nestedNameCount: 2 }),
    });
    expect(result.extracted).toMatchObject({ trustServiceProviderCount: 5, serviceCount: 5 });
    if (hasXmllint) expect(check(result, "ts119602.binding.xml_schema").status).toBe("fail");
  });

  it("validates the real unqualified IDunion wrapper bytes against the pinned XSD", async () => {
    const xml = await readFile(IDUNION_FIXTURE, "utf8");
    const result = await assess(xml);

    expect(check(result, "xml_lote.structure.xml_binding")).toMatchObject({
      status: "fail",
      evidence: expect.objectContaining({
        binding: "unsupported",
        observedRootLocalName: "TrustedEntitiesList",
        observedRootNamespace: "",
      }),
    });
    expect(check(result, "ts119602.service.name")).toMatchObject({ status: "fail" });
    expect(check(result, "ts119602.entity.first_information_uri_sharing")).toMatchObject({ status: "warn" });
    if (hasXmllint) expect(check(result, "ts119602.binding.xml_schema").status).toBe("fail");
  });

  it("accepts the valid LOTETag and rejects missing and empty tags", async () => {
    expect(check(await assess(baseLote(certificate)), "ts119602.structure.lote_tag")).toMatchObject({ status: "pass" });

    for (const xml of [
      baseLote(certificate).replace(/ LOTETag="[^"]*"/, ""),
      baseLote(certificate).replace(/ LOTETag="[^"]*"/, ' LOTETag=""'),
    ]) {
      const result = await assess(xml);
      expect(check(result, "ts119602.structure.lote_tag")).toMatchObject({
        status: "fail",
        evidence: expect.objectContaining({
          binding: "xml",
          validation: expect.objectContaining({ diagnostics: [expect.objectContaining({ code: "uri.non_empty" })] }),
        }),
      });
    }
  });

  it.each([
    ["operator", "<SchemeOperatorName><Name xml:lang=\"en\">Example Operator</Name></SchemeOperatorName>", "/SchemeOperatorName[1]"],
    ["scheme", "<SchemeName><Name xml:lang=\"en\">EU:Example list</Name></SchemeName>", "/SchemeName[1]"],
    ["entity", "<TEName><Name xml:lang=\"en\">Example Trust Provider S.p.A.</Name></TEName>", "/TEName[1]"],
    ["service", "<ServiceName><Name xml:lang=\"en\">Example issuance</Name></ServiceName>", "/ServiceName[1]"],
  ] as const)("rejects nested %s names and keeps the direct-name control valid", async (_scope, marker, pathFragment) => {
    const nested = marker.replace("</Name>", "<span>Nested text</span></Name>");
    const result = await assess(baseLote(certificate).replace(marker, nested));
    const language = check(result, "ts119602.syntax.language");

    expect(language.status).toBe("fail");
    expect(language).toMatchObject({
      evidence: expect.objectContaining({
        results: expect.arrayContaining([
          expect.objectContaining({
            path: expect.stringContaining(pathFragment),
            validation: expect.objectContaining({
              diagnostics: expect.arrayContaining([expect.objectContaining({ code: "multilingual.nested_element" })]),
            }),
          }),
        ]),
      }),
    });
    if (_scope === "service") {
      expect(check(result, "ts119602.service.name")).toMatchObject({
        status: "fail",
        evidence: expect.objectContaining({ nestedNameCount: 1 }),
      });
    }
    if (_scope === "entity") expect(check(result, "ts119602.entity.names")).toMatchObject({ status: "fail" });
    if (_scope === "scheme") expect(check(result, "ts119602.scheme.name")).toMatchObject({ status: "fail" });

    const control = await assess(baseLote(certificate));
    expect(check(control, "ts119602.syntax.language")).toMatchObject({ status: "pass" });
    expect(check(control, "ts119602.scheme.name")).toMatchObject({ status: "pass" });
    expect(check(control, "ts119602.entity.names")).toMatchObject({ status: "pass" });
    expect(check(control, "ts119602.service.name")).toMatchObject({ status: "pass" });
  });

  it("rejects a nested empty name distinctly from a direct non-empty name", async () => {
    const marker = "<SchemeOperatorName><Name xml:lang=\"en\">Example Operator</Name></SchemeOperatorName>";
    const result = await assess(baseLote(certificate).replace(marker, marker.replace(">Example Operator<", "><span/></Name><").replace("</Name></SchemeOperatorName>", "</SchemeOperatorName>")));

    expect(check(result, "ts119602.syntax.language")).toMatchObject({
      status: "fail",
      evidence: expect.objectContaining({
        results: expect.arrayContaining([
          expect.objectContaining({
            path: expect.stringContaining("/SchemeOperatorName[1]"),
            validation: expect.objectContaining({
              diagnostics: expect.arrayContaining([
                expect.objectContaining({ code: "multilingual.nested_element" }),
                expect.objectContaining({ code: "multilingual.value_non_empty" }),
              ]),
            }),
          }),
        ]),
      }),
    });
  });

  it("rejects direct empty operator, scheme, and entity names", async () => {
    const replacements = [
      ["<Name xml:lang=\"en\">Example Operator</Name>", "/SchemeOperatorName[1]"],
      ["<Name xml:lang=\"en\">EU:Example list</Name>", "/SchemeName[1]"],
      ["<Name xml:lang=\"en\">Example Trust Provider S.p.A.</Name>", "/TEName[1]"],
    ] as const;
    for (const [value, pathFragment] of replacements) {
      const result = await assess(baseLote(certificate).replace(value, "<Name xml:lang=\"en\"/>"));
      expect(check(result, "ts119602.syntax.language")).toMatchObject({
        status: "fail",
        evidence: expect.objectContaining({
          results: expect.arrayContaining([
            expect.objectContaining({
              path: expect.stringContaining(pathFragment),
              validation: expect.objectContaining({
                diagnostics: expect.arrayContaining([expect.objectContaining({ code: "multilingual.value_non_empty" })]),
              }),
            }),
          ]),
        }),
      });
    }
    expect(check(await assess(baseLote(certificate).replace("<Name xml:lang=\"en\">Example Trust Provider S.p.A.</Name>", "<Name xml:lang=\"en\"/>")), "ts119602.entity.names")).toMatchObject({ status: "fail" });
    expect(check(await assess(baseLote(certificate).replace("<Name xml:lang=\"en\">EU:Example list</Name>", "<Name xml:lang=\"en\"/>")), "ts119602.scheme.name")).toMatchObject({ status: "fail" });
  });

  it("reports an empty required URI and a scheme-only contact URI independently of the profile decision", async () => {
    const emptyUri = await assess(baseLote(certificate).replace("https://example.test/scheme-information", ""));
    expect(check(emptyUri, "ts119602.syntax.uri")).toMatchObject({
      status: "fail",
      evidence: expect.objectContaining({
        results: expect.arrayContaining([
          expect.objectContaining({
            path: expect.stringContaining("/SchemeInformationURI[1]/URI[1]"),
            validation: expect.objectContaining({ diagnostics: [expect.objectContaining({ code: "uri.non_empty" })] }),
          }),
        ]),
      }),
    });
    expect(check(emptyUri, "ts119602.profile.pub_eaa_providers.scheme_information")).toMatchObject({ status: "fail" });

    const schemeOnly = await assess(baseLote(certificate).replace("mailto:operator@example.test", "mailto:"));
    expect(check(schemeOnly, "ts119602.syntax.uri")).toMatchObject({
      status: "fail",
      evidence: expect.objectContaining({
        results: expect.arrayContaining([
          expect.objectContaining({
            path: expect.stringContaining("/SchemeOperatorAddress[1]/ElectronicAddress[1]/URI[1]"),
            validation: expect.objectContaining({ diagnostics: [expect.objectContaining({ code: "uri.mailto_address" })] }),
          }),
        ]),
      }),
    });
    expect(check(schemeOnly, "ts119602.scheme.operator_address")).toMatchObject({ status: "fail" });
  });

  it.each([
    ["separate DigitalId entries", (cert: string) => `<DigitalId><X509Certificate>${cert}</X509Certificate></DigitalId><DigitalId><X509SubjectName/></DigitalId><DigitalId><X509SKI/></DigitalId>`],
    ["the IDunion serializer's single DigitalId", (cert: string) => `<DigitalId><X509Certificate>${cert}</X509Certificate><X509SubjectName/><X509SKI/></DigitalId>`],
  ])("rejects an empty subject and an empty SKI beside a parseable certificate in %s", async (_layout, identityXml) => {
    const xml = baseLote(certificate).replace(
      `<DigitalId><X509Certificate>${certificate}</X509Certificate></DigitalId>`,
      identityXml(certificate),
    );
    const identity = check(await assess(xml), "ts119602.service.digital_identity");

    expect(identity.status).toBe("fail");
    expect(identity).toMatchObject({
      evidence: expect.objectContaining({
        results: [
          expect.objectContaining({
            certificates: [expect.objectContaining({ parsed: true })],
            subjects: [expect.objectContaining({ valid: false, value: "" })],
            skis: [expect.objectContaining({ valid: false, value: "" })],
          }),
        ],
      }),
    });
  });

  it("rejects an empty ServiceSupplyPoint and accepts a populated one", async () => {
    const withSupplyPoint = (value: string) =>
      baseLote(certificate).replace(
        "</ServiceDigitalIdentity>",
        `</ServiceDigitalIdentity><ServiceSupplyPoints><ServiceSupplyPoint>${value}</ServiceSupplyPoint></ServiceSupplyPoints>`,
      );

    const empty = await assess(withSupplyPoint(""));
    expect(check(empty, "ts119602.service.supply_points").status).toBe("fail");
    expect(check(empty, "ts119602.syntax.uri").status).toBe("fail");
    expect(check(await assess(withSupplyPoint("https://example.test/supply")), "ts119602.service.supply_points").status).toBe("pass");
  });

  it("requires a self-pointer under Annex D-G and records omission as a profile failure", async () => {
    const missing = check(
      await assess(profileXml("pid_providers", { pointer: false })),
      "ts119602.profile.pid_providers.scheme_information",
    );
    expect(missing).toMatchObject({
      status: "fail",
      evidence: expect.objectContaining({
        pointers: expect.objectContaining({ observed: 0, expected: "self_pointer", valid: false }),
      }),
    });

    const present = check(
      await assess(profileXml("pid_providers")),
      "ts119602.profile.pid_providers.scheme_information",
    );
    expect(present).toMatchObject({
      status: "pass",
      evidence: expect.objectContaining({ pointers: expect.objectContaining({ valid: true }) }),
    });
  });

  it("requires Pub-EAA pointer omission while keeping the self-pointer structurally valid", async () => {
    const withoutPointer = await assess(pubEaaSchemeOnlyXml(""));
    expect(check(withoutPointer, "ts119602.profile.pub_eaa_providers.scheme_information")).toMatchObject({ status: "pass" });

    const withPointer = await assess(pubEaaSchemeOnlyXml(selfPointer()));
    expect(check(withPointer, "ts119602.scheme.pointers.structure")).toMatchObject({ status: "pass" });
    expect(check(withPointer, "ts119602.profile.pub_eaa_providers.scheme_information")).toMatchObject({
      status: "fail",
      evidence: expect.objectContaining({
        pointers: expect.objectContaining({ observed: 1, expected: "absent", valid: false }),
      }),
    });
  });

  it.each([
    "pid_providers",
    "wallet_providers",
    "wrpac_providers",
    "wrprc_providers",
    "registrars_and_registers",
  ] as const)("fails the %s XML binding without turning the XML-only profile into a schema failure", async (profile) => {
    const result = await assess(profileXml(profile));

    expect(check(result, "ts119602.profile.dispatch")).toMatchObject({ status: "pass" });
    expect(check(result, `ts119602.profile.${profile}.binding`)).toMatchObject({
      status: "fail",
      severity: "critical",
      evidence: expect.objectContaining({ observed: "scheme_explicit_xml", permitted: ["scheme_explicit_json"] }),
    });
    expect(check(result, `ts119602.profile.${profile}.scheme_information`)).toMatchObject({ status: "pass" });
    expect(check(result, `ts119602.profile.${profile}.trusted_entity`)).toMatchObject({ status: "pass" });
    expect(check(result, `ts119602.profile.${profile}.service`)).toMatchObject({ status: "pass" });
    if (hasXmllint) expect(check(result, "ts119602.binding.xml_schema").status).toBe("pass");
  });

  it.runIf(hasXmlsec)("accepts the properly signed Pub-EAA Annex H XML control", async () => {
    const result = await assess(await readFile(PUB_EAA_SIGNED_FIXTURE, "utf8"));

    expect(check(result, "signature.cryptographic_verification_result")).toMatchObject({ status: "pass" });
    expect(check(result, "signature.signer_subject.country")).toMatchObject({ status: "pass" });
    expect(check(result, "signature.signer_subject.organization")).toMatchObject({ status: "pass" });
    for (const id of [
      "signature.xades_baseline_b.structure",
      "signature.xades_baseline_b.mandatory_elements",
      "signature.xades_baseline_b.signing_time",
      "signature.xades_baseline_b.signing_certificate_reference",
      "signature.xades_baseline_b.data_object_formats",
      "signature.xades_baseline_b.reference_digests",
      "signature.xades_baseline_b.prohibited_legacy_properties",
      "signature.annex_h4.enveloped",
      "signature.annex_h4.document_reference",
      "signature.annex_h4.transforms",
      "signature.annex_h4.canonicalization",
    ]) {
      expect(check(result, id)).toMatchObject({ status: "pass" });
    }
    for (const family of ["binding", "scheme_information", "trusted_entity", "service", "signature"]) {
      expect(check(result, `ts119602.profile.pub_eaa_providers.${family}`)).toMatchObject({ status: "pass" });
    }
    expect(result.extracted).toMatchObject({ trustServiceProviderCount: 1, serviceCount: 1 });
    if (hasXmllint) expect(check(result, "ts119602.binding.xml_schema").status).toBe("pass");
  });

  it.runIf(hasXmlsec)("separates a signer-country mismatch from a valid cryptographic signature", async () => {
    const result = await assess(await readFile(PUB_EAA_SIGNED_TERRITORY_DE_FIXTURE, "utf8"));

    expect(check(result, "signature.cryptographic_verification_result")).toMatchObject({ status: "pass" });
    expect(check(result, "signature.signer_subject.country")).toMatchObject({
      status: "fail",
      evidence: expect.objectContaining({ expected: ["DE"], observed: ["EU"] }),
    });
    expect(check(result, "signature.signer_subject.organization")).toMatchObject({ status: "pass" });
    expect(check(result, "ts119602.profile.pub_eaa_providers.scheme_information")).toMatchObject({ status: "fail" });
  });

  it.runIf(hasXmlsec)("rejects modified signed bytes that were not re-signed", async () => {
    const signed = await readFile(PUB_EAA_SIGNED_FIXTURE, "utf8");
    const tampered = signed.replace("Shielded EAA issuance", "Tampered EAA issuance");
    expect(tampered).not.toBe(signed);
    const result = await assess(tampered);

    expect(check(result, "signature.present")).toMatchObject({ status: "pass" });
    expect(check(result, "signature.cryptographic_verification_attempted")).toMatchObject({ status: "pass" });
    expect(check(result, "signature.cryptographic_verification_result")).toMatchObject({ status: "fail" });
    expect(check(result, "ts119602.profile.pub_eaa_providers.signature")).toMatchObject({ status: "fail" });
  });
});

function baseLote(certificate: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<ListOfTrustedEntities xmlns="http://uri.etsi.org/019602/v1#" LOTETag="https://uri.etsi.org/19602/LOTETag/">
  <ListAndSchemeInformation>
    <LoTEVersionIdentifier>1</LoTEVersionIdentifier>
    <LoTESequenceNumber>1</LoTESequenceNumber>
    <LoTEType>http://uri.etsi.org/19602/LoTEType/EUPubEAAProvidersList</LoTEType>
    <SchemeOperatorName><Name xml:lang="en">Example Operator</Name></SchemeOperatorName>
    <SchemeOperatorAddress>
      <PostalAddresses><PostalAddress xml:lang="en"><StreetAddress>1 Example Street</StreetAddress><Locality>Example City</Locality><CountryName>EU</CountryName></PostalAddress></PostalAddresses>
      <ElectronicAddress><URI xml:lang="en">mailto:operator@example.test</URI><URI xml:lang="en">https://operator.example.test</URI></ElectronicAddress>
    </SchemeOperatorAddress>
    <SchemeName><Name xml:lang="en">EU:Example list</Name></SchemeName>
    <SchemeInformationURI><URI xml:lang="en">https://example.test/scheme-information</URI></SchemeInformationURI>
    <StatusDeterminationApproach>http://uri.etsi.org/19602/PubEAAProvidersList/StatusDetn/EU</StatusDeterminationApproach>
    <SchemeTypeCommunityRules><URI xml:lang="en">http://uri.etsi.org/19602/PubEAAProvidersList/schemerules/EU</URI></SchemeTypeCommunityRules>
    <SchemeTerritory>EU</SchemeTerritory>
    <PolicyOrLegalNotice><LoTEPolicy xml:lang="en">https://example.test/policy</LoTEPolicy></PolicyOrLegalNotice>
    <HistoricalInformationPeriod>65535</HistoricalInformationPeriod>
    <ListIssueDateTime>2026-11-30T00:00:00Z</ListIssueDateTime>
    <NextUpdate><dateTime>2027-01-30T00:00:00Z</dateTime></NextUpdate>
  </ListAndSchemeInformation>
  <TrustedEntitiesList>
    <TrustedEntity>
      <TrustedEntityInformation>
        <TEName><Name xml:lang="en">Example Trust Provider S.p.A.</Name></TEName>
        <TETradeName><Name xml:lang="en">OJ:EU:2025-1569</Name></TETradeName>
        <TEAddress>
          <PostalAddresses><PostalAddress xml:lang="en"><StreetAddress>1 Example Street</StreetAddress><Locality>Example City</Locality><CountryName>EU</CountryName></PostalAddress></PostalAddresses>
          <ElectronicAddress><URI xml:lang="en">mailto:contact@example.test</URI><URI xml:lang="en">tel:+3900000000</URI><URI xml:lang="en">https://provider.example.test</URI><URI xml:lang="en">http://uri.etsi.org/19602/ListOfTrustedEntities/PubEAAProvider/DE</URI></ElectronicAddress>
        </TEAddress>
        <TEInformationURI><URI xml:lang="en">https://provider.example.test/info</URI></TEInformationURI>
      </TrustedEntityInformation>
      <TrustedEntityServices>
        <TrustedEntityService>
          <ServiceInformation>
            <ServiceTypeIdentifier>http://uri.etsi.org/19602/SvcType/PubEAA/Issuance</ServiceTypeIdentifier>
            <ServiceName><Name xml:lang="en">Example issuance</Name></ServiceName>
            <ServiceDigitalIdentity><DigitalId><X509Certificate>${certificate}</X509Certificate></DigitalId></ServiceDigitalIdentity>
            <ServiceStatus>http://uri.etsi.org/19602/PubEAAProvidersList/SvcStatus/notified</ServiceStatus>
            <StatusStartingTime>2026-11-30T00:00:00Z</StatusStartingTime>
          </ServiceInformation>
        </TrustedEntityService>
      </TrustedEntityServices>
    </TrustedEntity>
  </TrustedEntitiesList>
</ListOfTrustedEntities>`;
}

function profileXml(profile: keyof typeof TS119602_PROFILE_REGISTRY, options: { pointer?: boolean } = {}): string {
  const definition = TS119602_PROFILE_REGISTRY[profile];
  const roleUri = `http://uri.etsi.org/19602/ListOfTrustedEntities/${definition.roleUriName}/DE`;
  const serviceCertificate = profile === "wrpac_providers" || profile === "wrprc_providers" ? caCertificate : certificate;
  const extension = profile === "wallet_providers"
    ? `<ServiceInformationExtensions><Extension Critical="false"><sie:ServiceUniqueIdentifier>urn:wallet:test</sie:ServiceUniqueIdentifier></Extension></ServiceInformationExtensions>`
    : "";
  const supplyPoints = profile === "registrars_and_registers"
    ? `<ServiceSupplyPoints><ServiceSupplyPoint>https://example.test/register</ServiceSupplyPoint></ServiceSupplyPoints>`
    : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<ListOfTrustedEntities xmlns="http://uri.etsi.org/019602/v1#" xmlns:sie="http://uri.etsi.org/019602/v1/ServiceInformationExtensions" LOTETag="https://uri.etsi.org/19602/LOTETag/">
  <ListAndSchemeInformation>
    <LoTEVersionIdentifier>1</LoTEVersionIdentifier>
    <LoTESequenceNumber>3</LoTESequenceNumber>
    <LoTEType>http://uri.etsi.org/19602/LoTEType/${profileTypeName(profile)}</LoTEType>
    <SchemeOperatorName><Name xml:lang="en">Example Trust Provider S.p.A.</Name></SchemeOperatorName>
    <SchemeOperatorAddress><PostalAddresses><PostalAddress xml:lang="en"><StreetAddress>1 Example Street</StreetAddress><Locality>Example City</Locality><CountryName>EU</CountryName></PostalAddress></PostalAddresses><ElectronicAddress><URI xml:lang="en">mailto:operator@example.test</URI><URI xml:lang="en">https://operator.example.test</URI></ElectronicAddress></SchemeOperatorAddress>
    <SchemeName><Name xml:lang="en">EU:Example providers</Name></SchemeName>
    <SchemeInformationURI><URI xml:lang="en">https://example.test/info</URI><URI xml:lang="en">https://example.test/archive</URI></SchemeInformationURI>
    <StatusDeterminationApproach>${definition.statusDetermination}</StatusDeterminationApproach>
    <SchemeTypeCommunityRules><URI xml:lang="en">${definition.schemeRules}</URI></SchemeTypeCommunityRules>
    <SchemeTerritory>EU</SchemeTerritory>
    <PolicyOrLegalNotice><LoTEPolicy xml:lang="en">https://example.test/policy</LoTEPolicy></PolicyOrLegalNotice>
    ${options.pointer === false ? "" : selfPointer()}
    <ListIssueDateTime>2026-11-30T00:00:00Z</ListIssueDateTime>
    <NextUpdate><dateTime>2027-01-30T00:00:00Z</dateTime></NextUpdate>
  </ListAndSchemeInformation>
  <TrustedEntitiesList>
    <TrustedEntity>
      <TrustedEntityInformation>
        <TEName><Name xml:lang="en">Example Trust Provider S.p.A.</Name></TEName>
        <TEAddress><PostalAddresses><PostalAddress xml:lang="en"><StreetAddress>1 Example Street</StreetAddress><Locality>Example City</Locality><CountryName>EU</CountryName></PostalAddress></PostalAddresses><ElectronicAddress><URI xml:lang="en">mailto:contact@example.test</URI><URI xml:lang="en">tel:+3900000000</URI><URI xml:lang="en">https://provider.example.test</URI>${definition.roleUriLocation === "address" ? `<URI xml:lang="en">${roleUri}</URI>` : ""}</ElectronicAddress></TEAddress>
        <TEInformationURI><URI xml:lang="en">https://provider.example.test/info</URI>${definition.roleUriLocation === "information" ? `<URI xml:lang="en">${roleUri}</URI>` : ""}</TEInformationURI>
      </TrustedEntityInformation>
      <TrustedEntityServices><TrustedEntityService><ServiceInformation>
        <ServiceTypeIdentifier>${definition.serviceTypes[0]}</ServiceTypeIdentifier>
        <ServiceName><Name xml:lang="en">Example service</Name></ServiceName>
        <ServiceDigitalIdentity><DigitalId><X509Certificate>${serviceCertificate}</X509Certificate></DigitalId></ServiceDigitalIdentity>
        ${extension}${supplyPoints}
      </ServiceInformation></TrustedEntityService></TrustedEntityServices>
    </TrustedEntity>
  </TrustedEntitiesList>
</ListOfTrustedEntities>`;
}

function pubEaaSchemeOnlyXml(pointer: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<ListOfTrustedEntities xmlns="http://uri.etsi.org/019602/v1#" LOTETag="https://uri.etsi.org/19602/LOTETag/">
  <ListAndSchemeInformation>
    <LoTEVersionIdentifier>1</LoTEVersionIdentifier>
    <LoTESequenceNumber>1</LoTESequenceNumber>
    <LoTEType>http://uri.etsi.org/19602/LoTEType/EUPubEAAProvidersList</LoTEType>
    <SchemeOperatorName><Name xml:lang="en">Example Operator</Name></SchemeOperatorName>
    <SchemeOperatorAddress><PostalAddresses><PostalAddress xml:lang="en"><StreetAddress>1 Example Street</StreetAddress><Locality>Example City</Locality><CountryName>EU</CountryName></PostalAddress></PostalAddresses><ElectronicAddress><URI xml:lang="en">mailto:operator@example.test</URI><URI xml:lang="en">https://operator.example.test</URI></ElectronicAddress></SchemeOperatorAddress>
    <SchemeName><Name xml:lang="en">EU:Example providers</Name></SchemeName>
    <SchemeInformationURI><URI xml:lang="en">https://example.test/info</URI></SchemeInformationURI>
    <StatusDeterminationApproach>http://uri.etsi.org/19602/PubEAAProvidersList/StatusDetn/EU</StatusDeterminationApproach>
    <SchemeTypeCommunityRules><URI xml:lang="en">http://uri.etsi.org/19602/PubEAAProvidersList/schemerules/EU</URI></SchemeTypeCommunityRules>
    <SchemeTerritory>EU</SchemeTerritory>
    <PolicyOrLegalNotice><LoTEPolicy xml:lang="en">https://example.test/policy</LoTEPolicy></PolicyOrLegalNotice>
    <HistoricalInformationPeriod>65535</HistoricalInformationPeriod>
    ${pointer}
    <ListIssueDateTime>2026-11-30T00:00:00Z</ListIssueDateTime>
    <NextUpdate><dateTime>2027-01-30T00:00:00Z</dateTime></NextUpdate>
  </ListAndSchemeInformation>
</ListOfTrustedEntities>`;
}

function selfPointer(): string {
  return `<PointersToOtherLoTE><OtherLoTEPointer><ServiceDigitalIdentities><ServiceDigitalIdentity><DigitalId><OtherId>urn:example:self</OtherId></DigitalId></ServiceDigitalIdentity></ServiceDigitalIdentities><LoTELocation>https://example.test/self</LoTELocation><AdditionalInformation><OtherInformation><LoTEQualifier><LoTEType>https://example.test/LoTEType/self</LoTEType><SchemeOperatorName><Name xml:lang="en">Example Operator</Name></SchemeOperatorName><MimeType>application/xml</MimeType></LoTEQualifier></OtherInformation></AdditionalInformation></OtherLoTEPointer></PointersToOtherLoTE>`;
}

function profileTypeName(profile: keyof typeof TS119602_PROFILE_REGISTRY): string {
  return {
    pid_providers: "EUPIDProvidersList",
    wallet_providers: "EUWalletProvidersList",
    wrpac_providers: "EUWRPACProvidersList",
    wrprc_providers: "EUWRPRCProvidersList",
    pub_eaa_providers: "EUPubEAAProvidersList",
    registrars_and_registers: "EURegistrarsAndRegistersList",
  }[profile];
}

async function assess(xml: string): Promise<TrustedListAuditResult> {
  return assessArtifactContent({
    content: xml,
    contentType: "application/xml",
    strict: false,
    includeJsonLoteChecks: false,
    assessmentDate: ASSESSMENT_DATE,
  });
}

function check(result: Pick<TrustedListAuditResult, "ts119602">, id: string): CheckResult {
  const found = result.ts119602.checks.find((entry) => entry.id === id);
  if (!found) throw new Error(`Missing finding ${id}`);
  return found;
}
