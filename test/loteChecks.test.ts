import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { assessJsonLote } from "../src/json/loteChecks.js";

async function fixture(name: string): Promise<unknown> {
  return JSON.parse(await readFile(`test/fixtures/${name}`, "utf8"));
}

describe("assessJsonLote", () => {
  it("validates and extracts the official TS 119 602 object/array binding", async () => {
    const result = assessJsonLote(await fixture("json-lote.json"), true, new Date("2026-02-01T00:00:00Z"));
    expect(result.ts119602).toMatchObject({
      applicable: true,
      conformanceLevel: "non_conformant",
    });
    expect(result.ts119602.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "ts119602.binding.json_schema", status: "pass" }),
      expect.objectContaining({ id: "json_lote.compatibility.legacy_tsl_model", status: "not_applicable" }),
      expect.objectContaining({ id: "json_lote.list_and_scheme_information", status: "pass" }),
      expect.objectContaining({ id: "json_lote.version_identifier", status: "pass" }),
      expect.objectContaining({ id: "json_lote.scheme_information_uri", status: "pass" }),
      expect.objectContaining({ id: "json_lote.pointers.service_digital_identities", status: "pass" }),
      expect.objectContaining({ id: "json_lote.signature.jades_baseline_b", status: "fail" }),
      expect.objectContaining({ id: "json_lote.dates.next_after_issue", status: "pass" }),
      expect.objectContaining({ id: "ts119602.syntax.uri", status: "pass" }),
      expect.objectContaining({ id: "ts119602.syntax.date_time", status: "pass" }),
      expect.objectContaining({ id: "ts119602.syntax.language", status: "pass" }),
      expect.objectContaining({ id: "ts119602.syntax.country_code", status: "pass" }),
      expect.objectContaining({ id: "ts119602.language.transliteration", status: "pass" }),
      expect.objectContaining({ id: "ts119602.language.annex_b", status: "not_checked" }),
      expect.objectContaining({ id: "ts119602.structure.lote_tag", status: "not_applicable" }),
      expect.objectContaining({
        id: "ts119602.structure.scheme_information_presence",
        status: "pass",
        evidence: expect.objectContaining({ mode: "explicit", violations: [] }),
      }),
      expect.objectContaining({ id: "ts119602.scheme.version", status: "pass" }),
      expect.objectContaining({ id: "ts119602.scheme.sequence.local", status: "pass" }),
      expect.objectContaining({ id: "ts119602.scheme.operator_address", status: "pass" }),
      expect.objectContaining({ id: "ts119602.scheme.name", status: "pass" }),
      expect.objectContaining({ id: "ts119602.scheme.policy_or_legal_notice", status: "pass" }),
      expect.objectContaining({ id: "ts119602.scheme.pointers.structure", status: "pass" }),
      expect.objectContaining({ id: "ts119602.scheme.distribution_points", status: "pass" }),
      expect.objectContaining({ id: "ts119602.entities.list", status: "pass" }),
      expect.objectContaining({ id: "ts119602.entities.structure", status: "pass" }),
      expect.objectContaining({ id: "ts119602.entity.information", status: "pass" }),
      expect.objectContaining({ id: "ts119602.entity.address", status: "pass" }),
      expect.objectContaining({ id: "ts119602.entity.information_uri", status: "pass" }),
      expect.objectContaining({ id: "ts119602.service.information", status: "pass" }),
      expect.objectContaining({ id: "ts119602.service.digital_identity", status: "pass" }),
      expect.objectContaining({ id: "ts119602.service.history", status: "not_applicable" }),
      expect.objectContaining({
        id: "ts119602.coverage.complete",
        status: "not_checked",
        evidence: expect.objectContaining({ total: 81, complete: false }),
      }),
    ]));
    expect(result.extracted?.jsonLote).toMatchObject({
      assessmentProfile: "ETSI TS 119 602 V1.1.1 JSON binding with offline schema and local Annex D-I profile validation (contextual coverage incomplete)",
      jsonBindingModel: "official_ts119602",
      schemaValid: true,
      LoTEVersionIdentifier: 1,
      TrustedEntitiesListCount: 1,
      TrustedEntityServicesCount: 1,
      PointersToOtherLoTECount: 1,
      pointersWithServiceDigitalIdentities: 1,
      signatureObjectPresent: false,
    });
  });

  it("does not turn a valid custom LoTEType into an Annex D-I violation", async () => {
    const result = assessJsonLote(
      await fixture("json-lote.json"),
      true,
      new Date("2026-02-01T00:00:00Z"),
    );
    expect(result.ts119602.checks).toContainEqual(expect.objectContaining({ id: "ts119602.binding.json_schema", status: "pass" }));
    expect(result.ts119602.checks).toContainEqual(expect.objectContaining({
      id: "ts119602.profile.dispatch",
      status: "unsupported",
      severity: "warning",
      message: expect.stringContaining("conformance to this custom application profile is not established"),
      evidence: expect.objectContaining({
        embeddedType: "http://example.test/LoTEType/TrustedEntities",
        applicationProfile: "custom_or_unregistered",
        applicationProfileConformance: "not_established",
      }),
    }));
    expect(result.ts119602.checks.filter((check) => check.id.startsWith("ts119602.profile.") && check.id !== "ts119602.profile.dispatch")).toEqual([]);
  });

  it("keeps base failures visible when no application profile is selected", async () => {
    const base = await fixture("ts119602-schema-json-base-valid.json") as {
      LoTE: { ListAndSchemeInformation: Record<string, unknown> };
    };
    delete base.LoTE.ListAndSchemeInformation.ListIssueDateTime;
    const result = assessJsonLote(base, true, new Date("2026-02-01T00:00:00Z"));
    expect(result.ts119602.checks).toContainEqual(expect.objectContaining({
      id: "ts119602.profile.dispatch",
      status: "not_applicable",
      evidence: expect.objectContaining({ schemeMode: "implicit", typePresent: false }),
    }));
    expect(result.ts119602.checks).toContainEqual(expect.objectContaining({
      id: "ts119602.structure.scheme_information_presence",
      status: "fail",
    }));
    expect(result.ts119602.checks).toContainEqual(expect.objectContaining({
      id: "ts119602.scheme.issue_time",
      status: "fail",
    }));
  });

  it("accepts the Table 1 implicit scheme-information field set", async () => {
    const result = assessJsonLote(
      await fixture("ts119602-implicit.json"),
      true,
      new Date("2026-07-21T00:00:00Z"),
    );
    expect(result.ts119602.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "ts119602.binding.json_schema", status: "pass" }),
      expect.objectContaining({
        id: "ts119602.structure.scheme_information_presence",
        status: "pass",
        evidence: expect.objectContaining({
          mode: "implicit",
          explicitSignalFields: [],
          violations: [],
        }),
      }),
      expect.objectContaining({ id: "ts119602.scheme.name", status: "not_applicable" }),
      expect.objectContaining({ id: "ts119602.scheme.operator_address", status: "not_applicable" }),
      expect.objectContaining({ id: "ts119602.scheme.next_update", status: "pass" }),
    ]));
  });

  it("keeps the closed-LoTE semantic rule separate from the published JSON schema conflict", async () => {
    const result = assessJsonLote(
      await fixture("ts119602-closed.json"),
      true,
      new Date("2026-07-21T00:00:00Z"),
    );
    expect(result.ts119602.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "ts119602.binding.json_schema", status: "fail" }),
      expect.objectContaining({ id: "ts119602.syntax.date_time", status: "pass" }),
      expect.objectContaining({
        id: "ts119602.scheme.next_update",
        status: "pass",
        evidence: expect.objectContaining({
          closed: true,
          interpretationId: "ts119602-v1.1.1-next-update-null",
        }),
      }),
    ]));
  });

  it("rejects an unregistered critical scheme extension", async () => {
    const result = assessJsonLote(
      await fixture("ts119602-critical-extension.json"),
      true,
      new Date("2026-07-21T00:00:00Z"),
    );
    expect(result.ts119602.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "ts119602.binding.json_schema", status: "pass" }),
      expect.objectContaining({
        id: "ts119602.scheme.extensions",
        status: "fail",
        severity: "critical",
        evidence: expect.objectContaining({
          registry: expect.objectContaining({ unknownCriticalPolicy: "reject" }),
        }),
      }),
    ]));
  });

  it("reports clause 6.1 failures separately from permissive binding formats", async () => {
    const result = assessJsonLote(await fixture("ts119602-clause61-invalid.json"), true);
    expect(result.ts119602.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: "ts119602.syntax.uri",
        status: "fail",
        evidence: expect.objectContaining({
          results: expect.arrayContaining([
            expect.objectContaining({
              path: "/LoTE/ListAndSchemeInformation/LoTEType",
              validation: expect.objectContaining({
                diagnostics: [expect.objectContaining({ code: "uri.absolute" })],
              }),
            }),
          ]),
        }),
      }),
      expect.objectContaining({ id: "ts119602.syntax.date_time", status: "fail" }),
      expect.objectContaining({ id: "ts119602.syntax.language", status: "fail" }),
      expect.objectContaining({ id: "ts119602.syntax.country_code", status: "fail" }),
      expect.objectContaining({ id: "json_lote.dates.issue_valid", status: "fail" }),
      expect.objectContaining({ id: "json_lote.dates.next_update_valid", status: "fail" }),
    ]));
  });

  it("catches schema-permitted empty identities and missing status required by retained history", async () => {
    const result = assessJsonLote(
      await fixture("ts119602-entities-invalid.json"),
      true,
      new Date("2026-07-21T00:00:00Z"),
    );
    expect(result.ts119602.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "ts119602.binding.json_schema", status: "pass" }),
      expect.objectContaining({ id: "ts119602.service.digital_identity", status: "fail", severity: "critical" }),
      expect.objectContaining({ id: "ts119602.service.status", status: "fail" }),
    ]));
  });

  it("reports unexpected JSON children through the stable structure finding", async () => {
    const parsed = await fixture("json-lote.json") as {
      LoTE: { TrustedEntitiesList: Array<Record<string, unknown>> };
    };
    parsed.LoTE.TrustedEntitiesList[0].UnexpectedEntityField = true;
    const information = parsed.LoTE.TrustedEntitiesList[0].TrustedEntityInformation as Record<string, unknown>;
    const address = information.TEAddress as Record<string, unknown>;
    address.UnexpectedAddressField = true;
    const result = assessJsonLote(parsed, true, new Date("2026-07-21T00:00:00Z"));
    expect(result.ts119602.checks).toContainEqual(expect.objectContaining({
      id: "ts119602.entities.structure",
      status: "fail",
      evidence: expect.objectContaining({
        results: expect.arrayContaining([
          expect.objectContaining({
            structure: expect.objectContaining({
              violations: expect.arrayContaining([
                expect.objectContaining({ code: "structure.unexpected_child", observed: "UnexpectedEntityField" }),
              ]),
            }),
          }),
        ]),
      }),
    }));
    expect(result.ts119602.checks).toContainEqual(expect.objectContaining({
      id: "ts119602.entity.address",
      status: "fail",
      evidence: expect.objectContaining({
        results: expect.arrayContaining([
          expect.objectContaining({
            structure: expect.objectContaining({
              violations: expect.arrayContaining([
                expect.objectContaining({ code: "structure.unexpected_child", observed: "UnexpectedAddressField" }),
              ]),
            }),
          }),
        ]),
      }),
    }));
  });

  it("reports actionable schema errors for missing list information", async () => {
    const result = assessJsonLote(await fixture("json-lote-missing-list-information.json"), true);
    expect(result.ts119602.conformanceLevel).toBe("non_conformant");
    expect(result.ts119602.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: "ts119602.binding.json_schema",
        status: "fail",
        evidence: expect.objectContaining({
          errors: expect.arrayContaining([
            expect.objectContaining({
              jsonPointer: "/LoTE/ListAndSchemeInformation",
              keyword: "required",
              observed: null,
              observedType: "missing",
            }),
          ]),
        }),
      }),
      expect.objectContaining({ id: "json_lote.list_and_scheme_information", status: "fail" }),
    ]));
  });

  it("isolates legacy WE BUILD/TSL-like JSON behind a failing compatibility adapter", async () => {
    const result = assessJsonLote(await fixture("json-lote-legacy.json"), true);
    expect(result.ts119602.conformanceLevel).toBe("non_conformant");
    expect(result.ts119602.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "ts119602.binding.json_schema", status: "fail" }),
      expect.objectContaining({
        id: "json_lote.compatibility.legacy_tsl_model",
        status: "fail",
        evidence: expect.objectContaining({
          observedPath: "/LoTE/TrustedEntitiesList/TrustServiceProvider",
          normativePath: "/LoTE/TrustedEntitiesList[]",
        }),
      }),
    ]));
    expect(result.extracted?.jsonLote).toMatchObject({
      jsonBindingModel: "legacy_we_build_tsl_like",
      schemaValid: false,
      TrustedEntitiesListCount: 1,
      signatureObjectPresent: true,
    });
  });

  it("fails unsigned JSON without treating a signature object as JAdES evidence", async () => {
    const result = assessJsonLote(await fixture("json-lote-missing-signature.json"), true);
    expect(result.ts119602.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "ts119602.binding.json_schema", status: "pass" }),
      expect.objectContaining({
        id: "json_lote.signature.jades_baseline_b",
        status: "fail",
      }),
      expect.objectContaining({ id: "json_lote.signature.jades_compact_serialization", status: "fail" }),
      expect.objectContaining({ id: "json_lote.signature.jades_cryptographic_verification_result", status: "not_checked" }),
    ]));
  });

  it("warns when NextUpdate is expired", async () => {
    const result = assessJsonLote(
      await fixture("json-lote-expired.json"),
      true,
      new Date("2026-02-01T00:00:00Z"),
    );
    expect(result.ts119602.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "ts119602.binding.json_schema", status: "pass" }),
      expect.objectContaining({ id: "json_lote.dates.issue_valid", status: "pass" }),
      expect.objectContaining({ id: "json_lote.dates.next_update_valid", status: "pass" }),
      expect.objectContaining({ id: "json_lote.dates.next_update_expired", status: "fail" }),
      expect.objectContaining({ id: "ts119602.scheme.next_update", status: "fail" }),
    ]));
  });

  it("applies first-URI sharing consistently to JSON without changing the conformance verdict", async () => {
    const parsed = await fixture("json-lote.json") as { LoTE: { TrustedEntitiesList: Array<Record<string, unknown>> } };
    const baseline = assessJsonLote(structuredClone(parsed), true, new Date("2026-07-21T00:00:00Z"));
    expect(baseline.ts119602.checks).toContainEqual(expect.objectContaining({
      id: "ts119602.entity.first_information_uri_sharing",
      status: "pass",
    }));

    const second = structuredClone(parsed.LoTE.TrustedEntitiesList[0]);
    const secondInformation = second.TrustedEntityInformation as Record<string, unknown>;
    secondInformation.TEName = [{ lang: "en", value: "Second Provider" }];
    parsed.LoTE.TrustedEntitiesList.push(second);
    const shared = assessJsonLote(parsed, true, new Date("2026-07-21T00:00:00Z"));
    expect(shared.ts119602.checks).toContainEqual(expect.objectContaining({
      id: "ts119602.entity.first_information_uri_sharing",
      status: "warn",
      severity: "warning",
      evidence: expect.objectContaining({
        sharedUriCount: 1,
        affectedEntityCount: 2,
        groups: [expect.objectContaining({
          uri: "https://provider.example.test/info",
          entityCount: 2,
          entities: [
            expect.objectContaining({ path: "/LoTE/TrustedEntitiesList/0", name: "Example Provider", firstInformationUriPath: "/LoTE/TrustedEntitiesList/0/TrustedEntityInformation/TEInformationURI/0" }),
            expect.objectContaining({ path: "/LoTE/TrustedEntitiesList/1", name: "Second Provider", firstInformationUriPath: "/LoTE/TrustedEntitiesList/1/TrustedEntityInformation/TEInformationURI/0" }),
          ],
        })],
      }),
    }));
    expect(shared.ts119602.conformanceLevel).toBe(baseline.ts119602.conformanceLevel);
    expect(shared.ts119602.mandatoryFailures.some((entry) => entry.startsWith("ts119602.entity.first_information_uri_sharing:"))).toBe(false);

    secondInformation.TEInformationURI = [
      { lang: "en", uriValue: "https://provider.example.test/distinct" },
      { lang: "en", uriValue: "https://provider.example.test/info" },
    ];
    const laterOnly = assessJsonLote(parsed, true, new Date("2026-07-21T00:00:00Z"));
    expect(laterOnly.ts119602.checks).toContainEqual(expect.objectContaining({
      id: "ts119602.entity.first_information_uri_sharing",
      status: "pass",
      evidence: expect.objectContaining({ sharedUriCount: 0 }),
    }));
  });

  it("validates retained JSON historical ServiceName content with element paths", async () => {
    const parsed = await fixture("json-lote.json") as { LoTE: Record<string, unknown> };
    const information = (parsed.LoTE.ListAndSchemeInformation as Record<string, unknown>);
    information.HistoricalInformationPeriod = 30;
    const service = ((parsed.LoTE.TrustedEntitiesList as Array<Record<string, unknown>>)[0].TrustedEntityServices as Array<Record<string, unknown>>)[0];
    const current = service.ServiceInformation as Record<string, unknown>;
    current.ServiceStatus = "https://example.test/status/current";
    current.StatusStartingTime = "2026-07-02T00:00:00Z";
    service.ServiceHistory = [{
      ServiceName: [{ lang: "en", value: "Historical Service" }],
      ServiceDigitalIdentity: { DigitalId: [{ OtherId: "urn:example:history" }] },
      ServiceStatus: "https://example.test/status/previous",
      StatusStartingTime: "2026-07-01T12:00:00Z",
    }];

    const valid = assessJsonLote(structuredClone(parsed), true, new Date("2026-07-21T00:00:00Z"));
    expect(valid.ts119602.checks).toContainEqual(expect.objectContaining({ id: "ts119602.service.history", status: "pass" }));

    for (const [value, diagnostic] of [["   ", "service_name.blank"], ["\tHistorical Service", "multilingual.control_character"], ["Historical Service\n", "multilingual.control_character"], ["\rHistorical Service", "multilingual.control_character"]] as const) {
      const candidate = structuredClone(parsed);
      const candidateService = ((candidate.LoTE.TrustedEntitiesList as Array<Record<string, unknown>>)[0].TrustedEntityServices as Array<Record<string, unknown>>)[0];
      (candidateService.ServiceHistory as Array<Record<string, unknown>>)[0].ServiceName = [{ lang: "en", value }];
      const result = assessJsonLote(candidate, true, new Date("2026-07-21T00:00:00Z"));
      expect(result.ts119602.checks).toContainEqual(expect.objectContaining({
        id: "ts119602.service.history",
        status: "fail",
        evidence: expect.objectContaining({
          results: [expect.objectContaining({
            instances: [expect.objectContaining({
              name: expect.objectContaining({ diagnostics: expect.arrayContaining([expect.objectContaining({ code: diagnostic })]) }),
              blankNamePaths: diagnostic === "service_name.blank" ? ["/LoTE/TrustedEntitiesList/0/TrustedEntityServices/0/ServiceHistory/0/ServiceName/0"] : [],
            })],
          })],
        }),
      }));
    }
  });

  it("rejects whitespace-only JSON service names with their element path", async () => {
    const parsed = await fixture("json-lote.json") as { LoTE: { TrustedEntitiesList: Array<Record<string, unknown>> } };
    const service = (parsed.LoTE.TrustedEntitiesList[0].TrustedEntityServices as Array<Record<string, unknown>>)[0];
    (service.ServiceInformation as Record<string, unknown>).ServiceName = [{ lang: "en", value: "   " }];
    const result = assessJsonLote(parsed, true, new Date("2026-07-21T00:00:00Z"));
    expect(result.ts119602.checks).toContainEqual(expect.objectContaining({
      id: "ts119602.service.name",
      status: "fail",
      evidence: expect.objectContaining({
        blankNameCount: 1,
        nestedNameCount: 0,
        results: [expect.objectContaining({
          blankNamePaths: ["/LoTE/TrustedEntitiesList/0/TrustedEntityServices/0/ServiceInformation/ServiceName/0"],
        })],
      }),
    }));
  });

  it("runs local TS 119 602 checks even when the legacy opt-in flag is false", async () => {
    const result = assessJsonLote(await fixture("json-lote.json"), false);
    expect(result.ts119602.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "ts119602.binding.json_schema", status: "pass" }),
      expect.objectContaining({ id: "json_lote.root", status: "pass" }),
      expect.objectContaining({ id: "ts119602.coverage.complete", status: "not_checked" }),
    ]));
  });
});
