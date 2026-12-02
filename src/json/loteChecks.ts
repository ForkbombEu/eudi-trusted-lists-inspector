import { getPath, isRecord, numberValue, asArray, firstString } from "../lotl.js";
import { sha256Hex } from "../certs.js";
import { buildStandardAssessment } from "../standards/assessment.js";
import {
  buildTs119602EntityFindings,
  TS119602_ENTITY_EXTENSION_REGISTRY,
  TS119602_INTEROPERABILITY_WARNING_IDS,
  TS119602_SERVICE_EXTENSION_REGISTRY,
  type Ts119602EntitiesInput,
  type Ts119602IdentityObservation,
  type Ts119602ServiceExtensionObservation,
  type Ts119602ServiceObservation,
  type Ts119602StructureObservation,
} from "../standards/ts119602Entities.js";
import {
  buildTs119602MetadataFindings,
  TS119602_SCHEME_FIELDS,
  type Ts119602AddressObservation,
  type Ts119602MetadataInput,
} from "../standards/ts119602Metadata.js";
import { summarizeTs119602Requirements } from "../standards/ts119602Requirements.js";
import { buildTs119602ProfileFindings } from "../standards/ts119602Profiles.js";
import { parseTs119602UtcDateTime, validateTs119602Uri } from "../standards/ts119602Syntax.js";
import {
  buildTs119602SyntaxFindings,
  type LocatedMultilingualSet,
  type LocatedSyntaxValue,
} from "../standards/ts119602SyntaxFindings.js";
import type { AptitudeProfileSelection, CheckResult, TrustedListAuditResult } from "../types.js";
import { assessAptitudeProfile } from "../profiles/aptitudePr135Assessment.js";
import { assessCompactJades, type JadesAssessmentOptions } from "./jades.js";
import { adaptLegacyTslLikeJsonLote } from "./legacyLoteAdapter.js";
import { validateTs119602JsonSchema, type Ts119602JsonSchemaValidation } from "./ts119602JsonSchema.js";

type JsonBindingModel = "official_ts119602" | "legacy_we_build_tsl_like" | "unrecognized";

export interface JsonLoteAssessmentOptions extends Omit<JadesAssessmentOptions, "assessmentDate" | "schemeTerritory" | "schemeOperatorNames"> {
  compactJades?: string;
  contentType?: string;
  profileSelectionStatus?: NonNullable<TrustedListAuditResult["ts119602Classification"]>["profileStatus"];
  /** Profile evidence demanded by the caller, such as a LoTL pointer qualifier. */
  declaredProfile?: NonNullable<TrustedListAuditResult["ts119602Classification"]>["profile"];
  /** Explicit named pilot-profile selection; never inferred from the artifact. */
  profile?: AptitudeProfileSelection;
}

export function assessJsonLote(
  parsed: unknown,
  _includeChecks: boolean,
  assessmentDate = new Date(),
  options: JsonLoteAssessmentOptions = {},
): Pick<TrustedListAuditResult, "ts119602" | "extracted" | "aptitudeProfile"> {
  const loteValue = getPath(parsed, ["LoTE"]);
  const legacy = adaptLegacyTslLikeJsonLote(parsed);
  const officialTrustedEntities = getPath(loteValue, ["TrustedEntitiesList"]);
  const model: JsonBindingModel = legacy
    ? "legacy_we_build_tsl_like"
    : isRecord(loteValue) && (officialTrustedEntities === undefined || Array.isArray(officialTrustedEntities))
      ? "official_ts119602"
      : "unrecognized";
  const infoValue = legacy?.listAndSchemeInformation ?? getPath(loteValue, ["ListAndSchemeInformation"]);
  const info = isRecord(infoValue) ? infoValue : undefined;
  const metadataInfo = info ?? (isRecord(loteValue) ? loteValue : {});
  const pointers = asArray(getPath(info, ["PointersToOtherLoTE"]));
  const trustedEntities = legacy?.trustedEntities ?? (Array.isArray(officialTrustedEntities) ? officialTrustedEntities : []);
  const signature = getPath(parsed, ["signature"]) ?? getPath(loteValue, ["signature"]) ?? getPath(loteValue, ["Signature"]);
  const issueDateTime = firstString(getPath(info, ["ListIssueDateTime"]));
  const nextUpdateValue = getPath(info, ["NextUpdate"]);
  const nextUpdate = firstString(nextUpdateValue);
  const schemaValidation = validateTs119602JsonSchema(parsed);
  const entityInput = collectJsonEntitiesInput(
    trustedEntities,
    legacy ? trustedEntities : officialTrustedEntities,
    isRecord(loteValue) && Object.hasOwn(loteValue, "TrustedEntitiesList"),
    info,
    assessmentDate,
  );
  const entityAssessment = buildTs119602EntityFindings(entityInput);
  const metadataInput = collectJsonMetadataInput(metadataInfo, info !== undefined, assessmentDate, loteValue);
  const jadesAssessment = assessCompactJades(options.compactJades, parsed, {
    assessmentDate,
    schemeTerritory: firstString(getPath(info, ["SchemeTerritory"])),
    schemeOperatorNames: stringValues(getPath(info, ["SchemeOperatorName"])),
    trustedSignerFingerprintsSha256: options.trustedSignerFingerprintsSha256,
  });
  const aptitudeProfile = options.profile
    ? assessAptitudeProfile({
      compactJades: options.compactJades,
      contentType: options.contentType,
      selection: options.profile,
      assessmentDate,
    })
    : undefined;
  const checks: CheckResult[] = [
    schemaCheck(schemaValidation),
    compatibilityCheck(model, legacy),
  ];

  addRequiredJsonCheck(checks, "json_lote.root", isRecord(loteValue), "JSON root contains the required LoTE object.", "critical");
  addRequiredJsonCheck(checks, "json_lote.list_and_scheme_information", Boolean(info), "LoTE.ListAndSchemeInformation exists.", "critical");
  addRequiredJsonCheck(checks, "json_lote.version_identifier", Number.isInteger(numberValue(getPath(info, ["LoTEVersionIdentifier"]))), "LoTEVersionIdentifier is an integer.");
  addRequiredJsonCheck(checks, "json_lote.sequence_number", Number.isInteger(numberValue(getPath(info, ["LoTESequenceNumber"]))), "LoTESequenceNumber is an integer.");
  addOptionalJsonCheck(checks, "json_lote.type", Boolean(firstString(getPath(info, ["LoTEType"]))), "LoTEType is present.");
  addRequiredJsonCheck(checks, "json_lote.scheme_operator_name", Boolean(firstString(getPath(info, ["SchemeOperatorName"]))), "SchemeOperatorName is present.");
  addOptionalJsonCheck(checks, "json_lote.scheme_information_uri", Boolean(firstString(getPath(info, ["SchemeInformationURI"]))), "SchemeInformationURI is present.");
  addOptionalJsonCheck(checks, "json_lote.status_determination_approach", Boolean(firstString(getPath(info, ["StatusDeterminationApproach"]))), "StatusDeterminationApproach is present.");
  addOptionalJsonCheck(checks, "json_lote.scheme_territory", Boolean(firstString(getPath(info, ["SchemeTerritory"]))), "SchemeTerritory is present.");
  addRequiredJsonCheck(checks, "json_lote.list_issue_date_time", Boolean(issueDateTime), "ListIssueDateTime is present.");
  addRequiredJsonCheck(checks, "json_lote.next_update", Boolean(info && Object.hasOwn(info, "NextUpdate")), "NextUpdate is present.");
  addOptionalJsonCheck(checks, "json_lote.distribution_points", getPath(info, ["DistributionPoints"]) !== undefined, "DistributionPoints is present.");
  checks.push(
    check("json_lote.pointers.count", "pass", "info", "PointersToOtherLoTE entries counted.", pointers.length),
    pointerIdentityCheck(pointers),
    ...jadesAssessment.checks,
    ...buildTs119602MetadataFindings(metadataInput),
    ...entityAssessment.checks,
    ...buildTs119602ProfileFindings({
      binding: model === "official_ts119602" ? "scheme_explicit_json" : "unknown",
      metadata: metadataInput,
      entities: entityInput,
      signatureChecks: jadesAssessment.checks,
      profileSelectionStatus: options.profileSelectionStatus,
      declaredProfile: options.declaredProfile,
    }),
    ...buildTs119602SyntaxFindings(collectJsonSyntaxInputs(parsed)),
    ...dateChecks(issueDateTime, nextUpdateValue, assessmentDate),
    check(
      "ts119602.coverage.complete",
      "not_checked",
      "warning",
      "Complete ETSI TS 119 602 V1.1.1 contextual trust, prior-instance, dereferencing, multilingual and profile coverage is not implemented.",
      summarizeTs119602Requirements(),
    ),
  );

  return {
    ts119602: buildStandardAssessment(checks, { coverageComplete: false, nonConformanceWarningIds: TS119602_INTEROPERABILITY_WARNING_IDS }),
    aptitudeProfile,
    extracted: {
      schemeOperatorName: stringValues(getPath(info, ["SchemeOperatorName"])),
      schemeName: stringValues(getPath(info, ["SchemeName"])),
      schemeTerritory: firstString(getPath(info, ["SchemeTerritory"])),
      statusDeterminationApproach: firstString(getPath(info, ["StatusDeterminationApproach"])),
      listIssueDateTime: issueDateTime,
      nextUpdate,
      distributionPoints: stringValues(getPath(info, ["DistributionPoints"])),
      certificates: [...jadesAssessment.certificates, ...entityAssessment.certificates],
      jsonLote: {
        assessmentProfile: "ETSI TS 119 602 V1.1.1 JSON binding with offline schema and local Annex D-I profile validation (contextual coverage incomplete)",
        jsonBindingModel: model,
        schemaValid: schemaValidation.valid,
        schemaSha256: schemaValidation.schema.sha256,
        LoTEVersionIdentifier: numberValue(getPath(info, ["LoTEVersionIdentifier"])),
        LoTEType: firstString(getPath(info, ["LoTEType"])),
        LoTESequenceNumber: numberValue(getPath(info, ["LoTESequenceNumber"])),
        SchemeOperatorName: firstString(getPath(info, ["SchemeOperatorName"])),
        SchemeInformationURI: firstString(getPath(info, ["SchemeInformationURI"])),
        StatusDeterminationApproach: firstString(getPath(info, ["StatusDeterminationApproach"])),
        SchemeTerritory: firstString(getPath(info, ["SchemeTerritory"])),
        ListIssueDateTime: issueDateTime,
        NextUpdate: nextUpdate,
        DistributionPoints: stringValues(getPath(info, ["DistributionPoints"])),
        TrustedEntitiesListCount: trustedEntities.length,
        TrustedEntityServicesCount: countTrustedEntityServices(trustedEntities),
        PointersToOtherLoTECount: pointers.length,
        pointersWithServiceDigitalIdentities: pointers.filter(hasServiceDigitalIdentities).length,
        signatureObjectPresent: isJsonObject(signature),
        compactJadesPresent: Boolean(options.compactJades),
        compactJadesPayloadSha256: jadesAssessment.parse.payloadBytes
          ? sha256Hex(jadesAssessment.parse.payloadBytes)
          : undefined,
        ...(legacy ? { compatibility: { observedPath: legacy.observedPath, normativePath: legacy.normativePath } } : {}),
      },
    },
  };
}

function collectJsonEntitiesInput(
  entities: unknown[],
  containerValue: unknown,
  containerPresent: boolean,
  schemeInfo: Record<string, unknown> | undefined,
  assessmentDate: Date,
): Ts119602EntitiesInput {
  return {
    containerPresent,
    listStructure: jsonArrayStructure(containerValue, "/LoTE/TrustedEntitiesList", "TrustedEntity", 1),
    entities: entities.map((entity, entityIndex) => {
      const path = `/LoTE/TrustedEntitiesList/${entityIndex}`;
      const informationValue = getPath(entity, ["TrustedEntityInformation"]);
      const information = isRecord(informationValue) ? informationValue : {};
      const servicesValue = getPath(entity, ["TrustedEntityServices"]);
      const services = asArray(servicesValue);
      return {
        path,
        structure: jsonObjectStructure(entity, path, ["TrustedEntityInformation", "TrustedEntityServices"], ["TrustedEntityInformation", "TrustedEntityServices"]),
        informationStructure: jsonObjectStructure(informationValue, `${path}/TrustedEntityInformation`, ["TEName", "TETradeName", "TEAddress", "TEInformationURI", "TEInformationExtensions"], ["TEName", "TEAddress", "TEInformationURI"]),
        servicesStructure: jsonArrayStructure(servicesValue, `${path}/TrustedEntityServices`, "TrustedEntityService", 1),
        informationPresent: isRecord(informationValue),
        servicesContainerPresent: Array.isArray(servicesValue),
        name: jsonMultilingual(information.TEName),
        tradeNamePresent: Object.hasOwn(information, "TETradeName"),
        tradeName: jsonMultilingual(information.TETradeName),
        address: jsonAddress(information.TEAddress, `${path}/TrustedEntityInformation/TEAddress`, "TEPostalAddress", "TEElectronicAddress"),
        informationUris: jsonMultilingual(information.TEInformationURI, `${path}/TrustedEntityInformation/TEInformationURI`),
        extensionsPresent: Object.hasOwn(information, "TEInformationExtensions"),
        extensions: jsonExtensions(information.TEInformationExtensions, `${path}/TrustedEntityInformation/TEInformationExtensions`, "entity"),
        services: services.map((service, serviceIndex) => jsonService(service, `${path}/TrustedEntityServices/${serviceIndex}`)),
      };
    }),
    historyPeriod: schemeInfo?.HistoricalInformationPeriod,
    listIssueDateTime: schemeInfo?.ListIssueDateTime,
    assessmentDate,
  };
}

function jsonService(value: unknown, path: string): Ts119602ServiceObservation {
  const informationValue = getPath(value, ["ServiceInformation"]);
  const information = isRecord(informationValue) ? informationValue : {};
  const historyValue = getPath(value, ["ServiceHistory"]);
  return {
    path,
    structure: jsonObjectStructure(value, path, ["ServiceInformation", "ServiceHistory"], ["ServiceInformation"]),
    informationStructure: jsonObjectStructure(
      informationValue,
      `${path}/ServiceInformation`,
      ["ServiceTypeIdentifier", "ServiceName", "ServiceDigitalIdentity", "ServiceStatus", "StatusStartingTime", "SchemeServiceDefinitionURI", "ServiceSupplyPoints", "ServiceDefinitionURI", "ServiceInformationExtensions"],
      ["ServiceName", "ServiceDigitalIdentity"],
    ),
    informationPresent: isRecord(informationValue),
    name: jsonMultilingual(information.ServiceName, `${path}/ServiceInformation/ServiceName`),
    identity: jsonIdentity(information.ServiceDigitalIdentity, `${path}/ServiceInformation/ServiceDigitalIdentity`),
    typeIdentifier: { present: Object.hasOwn(information, "ServiceTypeIdentifier"), value: information.ServiceTypeIdentifier },
    status: { present: Object.hasOwn(information, "ServiceStatus"), value: information.ServiceStatus },
    statusStartingTime: { present: Object.hasOwn(information, "StatusStartingTime"), value: information.StatusStartingTime },
    schemeDefinitionPresent: Object.hasOwn(information, "SchemeServiceDefinitionURI"),
    schemeDefinitionUris: jsonUriValues(information.SchemeServiceDefinitionURI),
    supplyPointsPresent: Object.hasOwn(information, "ServiceSupplyPoints"),
    supplyPoints: asArray(information.ServiceSupplyPoints).map((point, index) => ({ path: `${path}/ServiceInformation/ServiceSupplyPoints/${index}`, uri: getPath(point, ["uriValue"]) ?? point, type: getPath(point, ["ServiceType"]) })),
    teDefinitionPresent: Object.hasOwn(information, "ServiceDefinitionURI") || Object.hasOwn(information, "TEServiceDefinitionURI"),
    teDefinitionUris: jsonUriValues(information.ServiceDefinitionURI ?? information.TEServiceDefinitionURI),
    extensionsPresent: Object.hasOwn(information, "ServiceInformationExtensions"),
    extensions: jsonExtensions(information.ServiceInformationExtensions, `${path}/ServiceInformation/ServiceInformationExtensions`, "service"),
    historyPresent: historyValue !== undefined,
    history: asArray(historyValue).map((entry, index) => {
      const history = isRecord(entry) ? entry : {};
      const historyPath = `${path}/ServiceHistory/${index}`;
      return {
        path: historyPath,
        name: jsonMultilingual(history.ServiceName, `${historyPath}/ServiceName`),
        identity: jsonIdentity(history.ServiceDigitalIdentity, `${historyPath}/ServiceDigitalIdentity`),
        status: { present: Object.hasOwn(history, "ServiceStatus"), value: history.ServiceStatus },
        statusStartingTime: { present: Object.hasOwn(history, "StatusStartingTime"), value: history.StatusStartingTime },
        typeIdentifier: history.ServiceTypeIdentifier,
        extensions: jsonExtensions(history.ServiceInformationExtensions, `${historyPath}/ServiceInformationExtensions`, "service"),
      };
    }),
  };
}

function jsonObjectStructure(
  value: unknown,
  path: string,
  allowed: readonly string[],
  required: readonly string[],
): Ts119602StructureObservation {
  if (!isRecord(value) || Array.isArray(value)) {
    return {
      path,
      binding: "json",
      observedType: value === undefined ? "missing" : Array.isArray(value) ? "array" : "other",
      childNames: [],
      violations: [{ code: "structure.object_required", message: "The component must be a JSON object." }],
      valid: false,
    };
  }
  const childNames = Object.keys(value);
  const unexpected = childNames.filter((name) => !allowed.includes(name));
  const missing = required.filter((name) => !Object.hasOwn(value, name));
  const violations = [
    ...missing.map((name) => ({ code: "structure.required_child", message: `Required direct child ${name} is missing.`, observed: name })),
    ...unexpected.map((name) => ({ code: "structure.unexpected_child", message: `Unexpected direct child ${name} is not defined by this binding.`, observed: name })),
  ];
  return { path, binding: "json", observedType: "object", childNames, violations, valid: violations.length === 0 };
}

function jsonArrayStructure(
  value: unknown,
  path: string,
  itemName: string,
  minimumItems: number,
): Ts119602StructureObservation {
  if (!Array.isArray(value)) {
    return {
      path,
      binding: "json",
      observedType: value === undefined ? "missing" : isRecord(value) ? "object" : "other",
      childNames: [],
      violations: [{ code: "structure.array_required", message: "The component must be a JSON array." }],
      valid: false,
    };
  }
  const violations = value.length < minimumItems
    ? [{ code: "structure.minimum_items", message: `The array must contain at least ${minimumItems} ${itemName} item(s).`, observed: value.length }]
    : [];
  return { path, binding: "json", observedType: "array", childNames: value.map(() => itemName), violations, valid: violations.length === 0 };
}

function jsonIdentity(value: unknown, path: string): Ts119602IdentityObservation {
  const identity = isRecord(value) ? value : {};
  return {
    path,
    present: isRecord(value),
    certificates: asArray(identity.X509Certificates).map((entry, index) => ({ path: `${path}/X509Certificates/${index}`, value: getPath(entry, ["val"]) ?? entry })),
    subjectNames: asArray(identity.X509SubjectNames).map((entry, index) => ({ path: `${path}/X509SubjectNames/${index}`, value: entry })),
    publicKeys: asArray(identity.PublicKeyValues).map((entry, index) => ({ path: `${path}/PublicKeyValues/${index}`, value: entry })),
    skis: asArray(identity.X509SKIs).map((entry, index) => ({ path: `${path}/X509SKIs/${index}`, value: entry })),
    otherIds: asArray(identity.OtherIds).map((entry, index) => ({ path: `${path}/OtherIds/${index}`, value: entry })),
  };
}

function jsonAddress(value: unknown, path: string, postalProperty: string, electronicProperty: string): Ts119602AddressObservation {
  const address = isRecord(value) ? value : {};
  return {
    present: isRecord(value),
    structure: jsonAddressStructure(value, postalProperty, electronicProperty),
    postalAddresses: asArray(address[postalProperty]).map((entry, index) => ({
      path: `${path}/${postalProperty}/${index}`,
      streetPresent: typeof getPath(entry, ["StreetAddress"]) === "string" && Boolean(firstString(getPath(entry, ["StreetAddress"]))),
      countryPresent: typeof getPath(entry, ["Country"]) === "string" && Boolean(firstString(getPath(entry, ["Country"]))),
      language: getPath(entry, ["lang"]),
      value: postalAddressValue(entry),
    })),
    electronicUris: asArray(address[electronicProperty]).map((entry, index) => ({ path: `${path}/${electronicProperty}/${index}/uriValue`, value: getPath(entry, ["uriValue"]) ?? entry, language: getPath(entry, ["lang"]) })),
  };
}

function jsonAddressStructure(value: unknown, postalProperty: string, electronicProperty: string): Ts119602AddressObservation["structure"] {
  if (!isRecord(value) || Array.isArray(value)) {
    return { childNames: [], violations: [{ code: "structure.object_required", message: "The address must be a JSON object." }], valid: false };
  }
  const childNames = Object.keys(value);
  const allowed = [postalProperty, electronicProperty];
  const violations: Ts119602AddressObservation["structure"]["violations"] = [];
  for (const property of allowed) {
    if (!Array.isArray(value[property]) || (value[property] as unknown[]).length === 0) {
      violations.push({ code: "structure.non_empty_array_required", message: `${property} must be a non-empty directly nested array.`, observed: value[property] });
    }
  }
  const postalAllowed = ["lang", "StreetAddress", "Locality", "StateOrProvince", "PostalCode", "Country"];
  const electronicAllowed = ["lang", "uriValue"];
  for (const [property, itemAllowed, itemRequired] of [
    [postalProperty, postalAllowed, ["lang", "StreetAddress", "Country"]],
    [electronicProperty, electronicAllowed, ["lang", "uriValue"]],
  ] as const) {
    for (const [index, entry] of asArray(value[property]).entries()) {
      if (!isRecord(entry) || Array.isArray(entry)) {
        violations.push({ code: "structure.address_item_object", message: `${property}[${index}] must be an object.`, observed: entry });
        continue;
      }
      for (const name of itemRequired.filter((name) => !Object.hasOwn(entry, name))) {
        violations.push({ code: "structure.required_child", message: `${property}[${index}] is missing ${name}.`, observed: name });
      }
      for (const name of Object.keys(entry).filter((name) => !itemAllowed.includes(name))) {
        violations.push({ code: "structure.unexpected_child", message: `${property}[${index}] contains unexpected property ${name}.`, observed: name });
      }
    }
  }
  for (const property of childNames.filter((name) => !allowed.includes(name))) {
    violations.push({ code: "structure.unexpected_child", message: `Unexpected address property ${property}.`, observed: property });
  }
  return { childNames, violations, valid: violations.length === 0 };
}

function postalAddressValue(value: unknown): unknown {
  if (!isRecord(value)) return undefined;
  const parts = ["StreetAddress", "Locality", "StateOrProvince", "PostalCode", "Country"]
    .flatMap((property) => typeof value[property] === "string" && value[property] ? [value[property] as string] : []);
  return parts.length > 0 ? parts.join(" ") : undefined;
}

function jsonMultilingual(value: unknown, path?: string): Array<{ language: unknown; value: unknown; path?: string }> {
  return asArray(value).map((entry, index) => ({
    language: getPath(entry, ["lang"]),
    value: getPath(entry, ["value"]) ?? getPath(entry, ["uriValue"]),
    path: path ? `${path}/${index}` : undefined,
  }));
}

function jsonUriValues(value: unknown): unknown[] {
  return asArray(value).map((entry) => getPath(entry, ["uriValue"]) ?? entry);
}

function jsonExtensions(value: unknown, path: string, kind: "entity" | "service"): Ts119602ServiceExtensionObservation[] {
  const registry = kind === "entity" ? TS119602_ENTITY_EXTENSION_REGISTRY : TS119602_SERVICE_EXTENSION_REGISTRY;
  return asArray(value).map((entry, index) => {
    const identifier = jsonExtensionIdentifier(entry);
    const payload = identifier && isRecord(entry) ? entry[identifier] : undefined;
    return {
      path: `${path}/${index}`,
      critical: getPath(entry, ["Critical"]),
      identifier,
      recognized: Boolean(identifier && registry.recognizedIdentifiers.some((candidate) => candidate === identifier)),
      payloadValid: identifier === "ServiceUniqueIdentifier"
        ? validateExtensionUri(payload)
        : identifier === "OtherAssociatedBodies"
          ? validAssociatedBodies(payload)
          : true,
      payloadEvidence: payload,
    };
  });
}

function validateExtensionUri(value: unknown): boolean {
  const candidate = isRecord(value) ? value.uriValue ?? value.value : value;
  return typeof candidate === "string" && /^[A-Za-z][A-Za-z0-9+.-]*:/.test(candidate);
}

function validAssociatedBodies(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0 && value.every((body) => {
    if (!isRecord(body) || asArray(body.AssociatedBodyName).length === 0) return false;
    if (Object.hasOwn(body, "AssociatedBodyTradeName") && asArray(body.AssociatedBodyTradeName).length === 0) return false;
    if (Object.hasOwn(body, "AssociatedBodyAddress")) {
      const address = jsonAddress(body.AssociatedBodyAddress, "/AssociatedBodyAddress", "AssociatedBodyPostalAddress", "AssociatedBodyElectronicAddress");
      const schemes = address.electronicUris.map((entry) => validateTs119602Uri(entry.value).classification);
      if (address.postalAddresses.length === 0 || address.postalAddresses.some((entry) => !entry.streetPresent || !entry.countryPresent) || !schemes.includes("mailto") || (!schemes.includes("http") && !schemes.includes("https"))) return false;
    }
    if (Object.hasOwn(body, "AssociatedBodyInformationURI")) {
      const uris = jsonUriValues(body.AssociatedBodyInformationURI);
      if (uris.length === 0 || uris.some((uri) => validateTs119602Uri(uri).outcome !== "valid")) return false;
    }
    return !Object.hasOwn(body, "AssociatedBodyTypeIdentifier") || validateTs119602Uri(body.AssociatedBodyTypeIdentifier).outcome === "valid";
  });
}

function schemaCheck(validation: Ts119602JsonSchemaValidation): CheckResult {
  return check(
    "ts119602.binding.json_schema",
    validation.valid ? "pass" : "fail",
    validation.valid ? "info" : "critical",
    validation.valid
      ? "JSON artifact passes the pinned official ETSI TS 119 602 V1.1.1 Draft-07 schema."
      : `JSON artifact fails the pinned official ETSI TS 119 602 V1.1.1 Draft-07 schema with ${validation.errors.length} error(s).`,
    { schema: validation.schema, errors: validation.errors },
  );
}

function compatibilityCheck(
  model: JsonBindingModel,
  legacy: ReturnType<typeof adaptLegacyTslLikeJsonLote>,
): CheckResult {
  if (model === "legacy_we_build_tsl_like" && legacy) {
    return check(
      "json_lote.compatibility.legacy_tsl_model",
      "fail",
      "critical",
      "The legacy WE BUILD/TSL-like JSON structure is retained for evidence extraction but is not the ETSI TS 119 602 V1.1.1 scheme-explicit JSON binding.",
      {
        model,
        observedPath: legacy.observedPath,
        normativePath: legacy.normativePath,
        adaptedTrustedEntityCount: legacy.trustedEntities.length,
      },
    );
  }
  return check(
    "json_lote.compatibility.legacy_tsl_model",
    "not_applicable",
    "info",
    model === "official_ts119602"
      ? "The legacy JSON compatibility adapter is not applicable to the official array binding."
      : "No supported legacy WE BUILD/TSL-like JSON compatibility structure was identified.",
    { model },
  );
}

function dateChecks(issueValue: string | undefined, nextRaw: unknown, assessmentDate: Date): CheckResult[] {
  const issue = parseTs119602UtcDateTime(issueValue);
  const closed = nextRaw === null;
  const nextValue = typeof nextRaw === "string" ? nextRaw : undefined;
  const next = parseTs119602UtcDateTime(nextValue);
  const checks = [
    check("json_lote.dates.issue_valid", issue ? "pass" : "fail", issue ? "info" : "error", "ListIssueDateTime uses the strict TS 119 602 UTC lexical form.", issueValue),
    check("json_lote.dates.next_update_valid", closed ? "not_applicable" : next ? "pass" : "fail", closed || next ? "info" : "error", closed ? "NextUpdate date-time syntax is not applicable to a closed LoTE." : "NextUpdate uses the strict TS 119 602 UTC lexical form.", nextValue ?? nextRaw),
  ];
  if (closed || !issue || !next) {
    checks.push(
      check("json_lote.dates.next_after_issue", closed ? "not_applicable" : "not_checked", "info", closed ? "NextUpdate ordering is not applicable to a closed LoTE." : "NextUpdate ordering was not checked because one or both timestamps are invalid or absent."),
      check("json_lote.dates.update_period_days", "not_checked", "info", "A maximum update interval is profile-specific and was not checked by the base metadata assessment."),
    );
    return checks;
  }
  checks.push(
    check("json_lote.dates.next_after_issue", next > issue ? "pass" : "warn", next > issue ? "info" : "warning", "NextUpdate is after ListIssueDateTime.", { issue: issue.toISOString(), nextUpdate: next.toISOString() }),
  );
  const milliseconds = next.getTime() - issue.getTime();
  checks.push(check("json_lote.dates.update_period_days", "not_checked", "info", "A maximum update interval is profile-specific and was not checked by the base metadata assessment.", { milliseconds, days: milliseconds / 86_400_000 }));
  if (assessmentDate > next) {
    checks.push(check("json_lote.dates.next_update_expired", "fail", "error", "JSON LoTE NextUpdate is before assessment time and the LoTE is expired.", { nextUpdate: next.toISOString(), assessmentDate: assessmentDate.toISOString() }));
  }
  return checks;
}

function collectJsonMetadataInput(
  info: Record<string, unknown>,
  schemeInformationContainerPresent: boolean,
  assessmentDate: Date,
  loteValue: unknown,
): Ts119602MetadataInput {
  const fields = Object.fromEntries(TS119602_SCHEME_FIELDS.map((field) => {
    const present = Object.hasOwn(info, field);
    const value = info[field];
    return [field, { present, count: present ? Array.isArray(value) ? value.length : 1 : 0 }];
  })) as Ts119602MetadataInput["fields"];
  const addressValue = info.SchemeOperatorAddress;
  const policyEntries = asArray(info.PolicyOrLegalNotice);
  const pointerEntries = asArray(info.PointersToOtherLoTE);
  const extensionEntries = asArray(info.SchemeExtensions);
  return {
    binding: "json",
    schemeInformationContainerPresent,
    fields,
    loteTag: { present: false },
    version: info.LoTEVersionIdentifier,
    sequence: info.LoTESequenceNumber,
    loteType: info.LoTEType,
    schemeInformationUris: jsonUriValues(info.SchemeInformationURI),
    statusDeterminationApproach: info.StatusDeterminationApproach,
    schemeTypeCommunityRules: jsonUriValues(info.SchemeTypeCommunityRules),
    schemeNames: asArray(info.SchemeName).map((entry) => ({
      language: getPath(entry, ["lang"]),
      value: getPath(entry, ["value"]),
    })),
    territory: info.SchemeTerritory,
    address: jsonAddress(
      addressValue,
      "/LoTE/ListAndSchemeInformation/SchemeOperatorAddress",
      "SchemeOperatorPostalAddress",
      "SchemeOperatorElectronicAddress",
    ),
    policy: {
      present: fields.PolicyOrLegalNotice.present,
      policyPointerCount: policyEntries.filter((entry) => getPath(entry, ["LoTEPolicy"]) !== undefined).length,
      legalNoticeCount: policyEntries.filter((entry) => getPath(entry, ["LoTELegalNotice"]) !== undefined).length,
      unknownEntryCount: policyEntries.filter((entry) =>
        getPath(entry, ["LoTEPolicy"]) === undefined && getPath(entry, ["LoTELegalNotice"]) === undefined).length,
    },
    historyPeriod: info.HistoricalInformationPeriod,
    pointers: pointerEntries.map((pointer, pointerIndex) => ({
      path: `/LoTE/ListAndSchemeInformation/PointersToOtherLoTE/${pointerIndex}`,
      location: getPath(pointer, ["LoTELocation"]),
      identityCount: asArray(getPath(pointer, ["ServiceDigitalIdentities"])).length,
      qualifiers: asArray(getPath(pointer, ["LoTEQualifiers"])).map((qualifier, qualifierIndex) => ({
        path: `/LoTE/ListAndSchemeInformation/PointersToOtherLoTE/${pointerIndex}/LoTEQualifiers/${qualifierIndex}`,
        typePresent: Boolean(firstString(getPath(qualifier, ["LoTEType"]))),
        operatorNamePresent: asArray(getPath(qualifier, ["SchemeOperatorName"])).length > 0,
        mimeTypePresent: Boolean(firstString(getPath(qualifier, ["MimeType"]))),
      })),
    })),
    issueDateTime: info.ListIssueDateTime,
    nextUpdate: { present: fields.NextUpdate.present, value: info.NextUpdate },
    serviceStatuses: collectJsonPropertyValues(loteValue, "ServiceStatus"),
    distributionPoints: { present: fields.DistributionPoints.present, values: asArray(info.DistributionPoints) },
    extensions: {
      present: fields.SchemeExtensions.present,
      values: extensionEntries.map((extension, index) => ({
        path: `/LoTE/ListAndSchemeInformation/SchemeExtensions/${index}`,
        critical: getPath(extension, ["Critical"]),
        identifier: jsonExtensionIdentifier(extension),
        recognized: false,
      })),
    },
    assessmentDate,
  };
}

function collectJsonPropertyValues(value: unknown, property: string): unknown[] {
  if (Array.isArray(value)) return value.flatMap((entry) => collectJsonPropertyValues(entry, property));
  if (!isRecord(value)) return [];
  return Object.entries(value).flatMap(([key, entry]) => [
    ...(key === property ? [entry] : []),
    ...collectJsonPropertyValues(entry, property),
  ]);
}

function jsonExtensionIdentifier(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined;
  for (const property of ["id", "type", "name", "$type"]) {
    if (typeof value[property] === "string") return value[property];
  }
  return Object.keys(value).find((property) => property !== "Critical");
}

function pointerIdentityCheck(pointers: unknown[]): CheckResult {
  if (pointers.length === 0) {
    return check("json_lote.pointers.service_digital_identities", "not_applicable", "info", "ServiceDigitalIdentities are not applicable because there are no pointers.");
  }
  const missing = pointers
    .map((pointer, index) => ({ index: index + 1, present: hasServiceDigitalIdentities(pointer) }))
    .filter((pointer) => !pointer.present)
    .map((pointer) => pointer.index);
  return check(
    "json_lote.pointers.service_digital_identities",
    missing.length === 0 ? "pass" : "warn",
    missing.length === 0 ? "info" : "warning",
    missing.length === 0 ? "All pointers contain ServiceDigitalIdentities." : "One or more pointers are missing ServiceDigitalIdentities.",
    { pointerCount: pointers.length, missingPointerIndexes: missing },
  );
}

function hasServiceDigitalIdentities(pointer: unknown): boolean {
  return asArray(getPath(pointer, ["ServiceDigitalIdentities"])).length > 0;
}

function countTrustedEntityServices(entities: unknown[]): number {
  return entities.reduce<number>((count, entity) => count + asArray(getPath(entity, ["TrustedEntityServices"])).length, 0);
}

function stringValues(value: unknown): string[] {
  return asArray(value).flatMap((item) => firstString(item) ?? []);
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && !Array.isArray(value);
}

const JSON_URI_PROPERTIES = new Set([
  "LoTEType",
  "StatusDeterminationApproach",
  "LoTELocation",
  "encoding",
  "uriValue",
  "ServiceTypeIdentifier",
  "ServiceStatus",
  "ServiceType",
  "ServiceUniqueIdentifier",
  "AssociatedBodyTypeIdentifier",
]);
const JSON_URI_ARRAY_PROPERTIES = new Set(["DistributionPoints"]);
const JSON_DATE_TIME_PROPERTIES = new Set(["ListIssueDateTime", "NextUpdate", "StatusStartingTime"]);
const JSON_COUNTRY_PROPERTIES = new Set(["Country", "SchemeTerritory"]);

function collectJsonSyntaxInputs(value: unknown): {
  uris: LocatedSyntaxValue[];
  dateTimes: LocatedSyntaxValue[];
  countries: LocatedSyntaxValue[];
  multilingual: LocatedMultilingualSet[];
} {
  const uris: LocatedSyntaxValue[] = [];
  const dateTimes: LocatedSyntaxValue[] = [];
  const countries: LocatedSyntaxValue[] = [];
  const multilingual: LocatedMultilingualSet[] = [];

  function visit(current: unknown, path: string): void {
    if (Array.isArray(current)) {
      const multilingualEntries = current.filter(isLanguageBearingRecord);
      if (multilingualEntries.length > 0) {
        multilingual.push({
          path,
          values: multilingualEntries.map((entry) => ({
            language: entry.lang,
            value: multilingualContent(entry),
          })),
        });
      }
      current.forEach((entry, index) => visit(entry, `${path}/${index}`));
      return;
    }
    if (!isRecord(current)) return;
    for (const [property, propertyValue] of Object.entries(current)) {
      const propertyPath = `${path}/${escapeJsonPointer(property)}`;
      if (JSON_URI_PROPERTIES.has(property)) uris.push({ path: propertyPath, value: propertyValue });
      if (JSON_DATE_TIME_PROPERTIES.has(property) && !(property === "NextUpdate" && propertyValue === null)) {
        dateTimes.push({ path: propertyPath, value: propertyValue });
      }
      if (JSON_COUNTRY_PROPERTIES.has(property)) countries.push({ path: propertyPath, value: propertyValue });
      if (JSON_URI_ARRAY_PROPERTIES.has(property) && Array.isArray(propertyValue)) {
        propertyValue.forEach((entry, index) => uris.push({ path: `${propertyPath}/${index}`, value: entry }));
      }
      visit(propertyValue, propertyPath);
    }
  }

  visit(value, "");
  return { uris, dateTimes, countries, multilingual };
}

function isLanguageBearingRecord(value: unknown): value is Record<string, unknown> & { lang: unknown } {
  return isRecord(value) && Object.hasOwn(value, "lang");
}

function multilingualContent(value: Record<string, unknown>): unknown {
  if (Object.hasOwn(value, "value")) return value.value;
  if (Object.hasOwn(value, "uriValue")) return value.uriValue;
  const addressParts = Object.entries(value)
    .filter(([property, entry]) => property !== "lang" && typeof entry === "string")
    .map(([, entry]) => entry as string);
  return addressParts.length > 0 ? addressParts.join(" ") : undefined;
}

function escapeJsonPointer(value: string): string {
  return value.replace(/~/g, "~0").replace(/\//g, "~1");
}

function addRequiredJsonCheck(
  checks: CheckResult[],
  id: string,
  ok: boolean,
  message: string,
  severity: "error" | "critical" = "error",
): void {
  checks.push(check(id, ok ? "pass" : "fail", ok ? "info" : severity, message));
}

function addOptionalJsonCheck(checks: CheckResult[], id: string, present: boolean, message: string): void {
  checks.push(check(
    id,
    present ? "pass" : "not_applicable",
    "info",
    present ? message : `${message.replace(/ is present\.$/, "")} is optional and absent in the base binding.`,
  ));
}

function check(
  id: string,
  status: CheckResult["status"],
  severity: CheckResult["severity"],
  message: string,
  evidence?: unknown,
): CheckResult {
  const category: CheckResult["category"] = id.includes("dates")
    ? "dates"
    : id.includes("schema")
      ? "schema"
      : id.includes("compatibility") || id.includes("root") || id.includes("list_and_scheme")
        ? "structure"
        : "profile";
  return { id, category, status, severity, message, evidence };
}
