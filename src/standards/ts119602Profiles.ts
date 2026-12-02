import { createHash, X509Certificate } from "node:crypto";
import { normalizeBase64Certificate } from "../certs.js";
import type { CheckResult, Ts119602Binding, Ts119602Classification, Ts119602Profile } from "../types.js";
import { profileFromLoteType, TS119602_PROFILE_URIS } from "./ts119602Classification.js";
import type {
  Ts119602EntitiesInput,
  Ts119602EntityObservation,
  Ts119602ServiceObservation,
} from "./ts119602Entities.js";
import type { Ts119602MetadataInput } from "./ts119602Metadata.js";
import { inferTs119602SchemeMode } from "./ts119602Metadata.js";
import { parseTs119602UtcDateTime, validateTs119602CountryCode, validateTs119602Uri } from "./ts119602Syntax.js";

const EU_MEMBER_STATES = new Set([
  "AT", "BE", "BG", "HR", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "HU",
  "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK", "EL",
]);

const REGISTRATION_IDENTIFIER_PREFIXES = ["VAT", "NTR", "PAS", "IDC", "PNO", "TIN"] as const;

type CertificatePurposeOutcome = "compatible" | "incompatible" | "insufficient_evidence";
type CertificatePurposeStatus = "pass" | "fail" | "inconclusive";

interface AnnexDeCertificatePolicy {
  purpose: "pid_signature_or_seal_verification" | "wallet_unit_component_authentication_and_validation";
  interpretationId: "ts119602-v1.1.1-pid-service-certificate-role" | "ts119602-v1.1.1-wallet-service-certificate-role";
  sourceClause: string;
  normativeRequirement: string;
  localPolicy: string;
  directUsages: readonly string[];
  issuingCaUsages: readonly string[];
  acceptsIssuingCa: boolean;
}

const ANNEX_DE_CERTIFICATE_POLICY = Object.freeze({
  pid_providers: Object.freeze({
    purpose: "pid_signature_or_seal_verification",
    interpretationId: "ts119602-v1.1.1-pid-service-certificate-role",
    sourceClause: "ETSI TS 119 602 V1.1.1 Table D.3, Service digital identity (clause 6.6.3)",
    normativeRequirement: "one or more X.509 certificates that can be used to verify the signature or seal created by the provider of person identification data on the person identification data it provides",
    localPolicy: "Direct PID signature/seal verification requires KeyUsage digitalSignature or nonRepudiation. A keyCertSign-only issuing CA is a possible certification path but is inconclusive, not a pass or a failure, while the signing certificate and signature evidence are absent from the ServiceDigitalIdentity. Absent KeyUsage is also inconclusive.",
    directUsages: ["digitalSignature", "nonRepudiation"],
    issuingCaUsages: ["keyCertSign"],
    acceptsIssuingCa: false,
  }),
  wallet_providers: Object.freeze({
    purpose: "wallet_unit_component_authentication_and_validation",
    interpretationId: "ts119602-v1.1.1-wallet-service-certificate-role",
    sourceClause: "ETSI TS 119 602 V1.1.1 Table E.3, Service digital identity (clause 6.6.3)",
    normativeRequirement: "one or more X.509 certificates that can be used to authenticate and validate the components of the wallet unit the wallet provider provides under the wallet solution identified through the ServiceName component",
    localPolicy: "Accept KeyUsage digitalSignature or nonRepudiation for direct component authentication, or keyCertSign with BasicConstraints CA=true for an issuing CA that validates component certificates. The Annex E.3 role is authentication and validation, not only direct signing. Absent KeyUsage is inconclusive.",
    directUsages: ["digitalSignature", "nonRepudiation"],
    issuingCaUsages: ["keyCertSign"],
    acceptsIssuingCa: true,
  }),
} as const satisfies Readonly<Record<"pid_providers" | "wallet_providers", AnnexDeCertificatePolicy>>);

const CERTIFICATE_ROLE_LIMITS = Object.freeze({
  listSigningCertificate: "separate_signature_check",
  certificateValidity: "separate_certificate_validity_check",
  certificateAuthority: "not_checked_without_authority_evidence",
  pkixPathValidation: "not_checked_without_external_chain_or_anchor_evidence",
  signatureVerification: "separate_signature_check",
  signerAuthorisation: "not_checked_without_authorisation_evidence",
  schemeApproval: "not_checked_scheme_status_is_separate",
  privateKeyPossession: "not_checked",
});

interface CertificateObservation {
  parsed: boolean;
  subject?: string;
  commonName?: string;
  issuer?: string;
  serialNumber?: string;
  publicKeySha256?: string;
  ca?: boolean;
  basicConstraintsPresent: boolean;
  basicConstraintsMalformed: boolean;
  keyUsage: string[];
  keyUsagePresent: boolean;
  keyUsageMalformed: boolean;
  error?: string;
}

interface CertificatePurposeObservation {
  parsed: boolean;
  subject?: string;
  commonName?: string;
  issuer?: string;
  serialNumber?: string;
  ca?: boolean;
  basicConstraintsPresent: boolean;
  basicConstraintsMalformed: boolean;
  keyUsage: string[];
  keyUsagePresent: boolean;
  keyUsageMalformed: boolean;
  role: string;
  roleBasis: "asserted_key_usage" | "absent_key_usage" | "unparseable";
  requiredUsages: readonly string[];
  acceptedUsages: readonly string[];
  basicConstraintsValid: boolean;
  keyUsageValid: boolean;
  /** The intrinsic RFC 5280 rule this certificate breaks, if any, before any role is chosen. */
  violatedRule?: string;
  outcome: CertificatePurposeOutcome;
  reason: string;
  valid: boolean;
}

/**
 * RFC 5280 section 4.2.1.9 (restated in 4.2.1.3): when the cA boolean is not
 * asserted, the keyCertSign bit MUST NOT be asserted. An absent
 * BasicConstraints extension does not assert cA either. This intrinsic rule is
 * checked before any Annex D/E role is chosen.
 */
const RFC5280_KEY_CERT_SIGN_RULE = "RFC 5280 section 4.2.1.9: if the cA boolean is not asserted, the keyCertSign bit in the KeyUsage extension MUST NOT be asserted.";

interface ProfileDefinition {
  annex: "D" | "E" | "F" | "G" | "H" | "I";
  profile: Exclude<Ts119602Profile, "unknown">;
  label: string;
  bindings: readonly Exclude<Ts119602Binding, "unknown">[];
  statusDetermination: string;
  schemeRules: string;
  schemeInformationUriMinimum: 1 | 2;
  historyPeriod: "absent" | 65535;
  pointers: "present" | "absent";
  roleUriName: "PIDProvider" | "WalletProvider" | "WRPACProvider" | "WRPRCProvider" | "PubEAAProvider" | "Registrar";
  roleUriLocation: "information" | "address";
  serviceTypes: readonly string[];
  serviceCertificates: "required" | "optional_pub_eaa";
  serviceStatus: "absent" | "pub_eaa";
  walletServiceIdentifier?: true;
  registerSupplyPoint?: true;
}

export const TS119602_PROFILE_REGISTRY_VERSION = "2026-07-22" as const;

export const TS119602_PROFILE_REGISTRY = Object.freeze({
  pid_providers: definition("D", "pid_providers", "PID providers", "PIDProvidersList", "PIDProviders", "PIDProvider", ["PID/Issuance", "PID/Revocation"]),
  wallet_providers: definition("E", "wallet_providers", "wallet providers", "WalletProvidersList", "WalletProvidersList", "WalletProvider", ["WalletSolution/Issuance", "WalletSolution/Revocation"], { walletServiceIdentifier: true }),
  wrpac_providers: definition("F", "wrpac_providers", "WRPAC providers", "WRPACProvidersList", "WRPACProvidersList", "WRPACProvider", ["WRPAC/Issuance", "WRPAC/Revocation"]),
  wrprc_providers: definition("G", "wrprc_providers", "WRPRC providers", "WRPRCrovidersList", "WRPRCProvidersList", "WRPRCProvider", ["WRPRC/Issuance", "WRPRC/Revocation"]),
  pub_eaa_providers: definition("H", "pub_eaa_providers", "Pub-EAA providers", "PubEAAProvidersList", "PubEAAProvidersList", "PubEAAProvider", ["PubEAA/Issuance", "PubEAA/Revocation"], {
    bindings: ["scheme_explicit_json", "scheme_explicit_xml", "ts119612_alternative_xml"],
    historyPeriod: 65535,
    pointers: "absent",
    schemeInformationUriMinimum: 1,
    roleUriLocation: "address",
    serviceCertificates: "optional_pub_eaa",
    serviceStatus: "pub_eaa",
  }),
  registrars_and_registers: definition("I", "registrars_and_registers", "registrars and registers", "RegistrarsAndRegistersList", "RegistrarsAndRegistersList", "Registrar", ["Register"], { registerSupplyPoint: true }),
} as const satisfies Readonly<Record<Exclude<Ts119602Profile, "unknown">, ProfileDefinition>>);

export interface Ts119602ProfileAssessmentInput {
  binding: Ts119602Binding;
  metadata: Ts119602MetadataInput;
  entities: Ts119602EntitiesInput;
  signatureChecks: readonly CheckResult[];
  profileSelectionStatus?: Ts119602Classification["profileStatus"];
  /** A profile the caller (for example a LoTL pointer qualifier) explicitly demands. */
  declaredProfile?: Ts119602Profile;
}

/**
 * Apply the locally decidable Annex D-I tables only after the embedded LoTEType
 * selects one of them. TS 119 602 base validation remains in the metadata,
 * entity, service and syntax findings; an unfamiliar but well-formed custom
 * type is not itself an Annex D-I violation.
 */
export function buildTs119602ProfileFindings(input: Ts119602ProfileAssessmentInput): CheckResult[] {
  const typeValue = input.metadata.loteType;
  const embeddedType = typeof typeValue === "string" ? typeValue : undefined;
  const profile = profileFromLoteType(embeddedType);
  const declaredProfile = input.declaredProfile && input.declaredProfile !== "unknown" ? input.declaredProfile : undefined;
  const typePresent = input.metadata.fields.LoTEType.present || typeValue !== undefined;
  const schemeMode = inferTs119602SchemeMode(input.metadata.fields);
  const dispatchEvidence = {
    embeddedType,
    declaredProfile,
    profileSelectionStatus: input.profileSelectionStatus,
    schemeMode,
    typePresent,
    registryVersion: TS119602_PROFILE_REGISTRY_VERSION,
    registeredTypes: Object.values(TS119602_PROFILE_URIS),
  };

  if (input.profileSelectionStatus === "conflict") {
    return [finding(
      "ts119602.profile.dispatch",
      "fail",
      "critical",
      "No Annex D-I profile is selected because the embedded and declared profile evidence conflict.",
      { ...dispatchEvidence, applicationProfileConformance: "conflict" },
    )];
  }

  if (declaredProfile && declaredProfile !== profile) {
    const demanded = TS119602_PROFILE_REGISTRY[declaredProfile];
    return [finding(
      "ts119602.profile.dispatch",
      "fail",
      "critical",
      `The caller declared the Annex ${demanded.annex} ${demanded.label} profile, but the embedded LoTEType ${typePresent ? `'${embeddedType ?? String(typeValue)}'` : "is absent"} does not select it.`,
      { ...dispatchEvidence, applicationProfileConformance: "not_established" },
    )];
  }

  if (profile !== "unknown") {
    const definitionEntry = TS119602_PROFILE_REGISTRY[profile];
    return [
      finding(
        "ts119602.profile.dispatch",
        "pass",
        "info",
        `The embedded LoTEType selects the Annex ${definitionEntry.annex} ${definitionEntry.label} profile.`,
        { ...dispatchEvidence, profile, annex: definitionEntry.annex, applicationProfileConformance: "assessed_by_annex_findings" },
      ),
      bindingFinding(input.binding, definitionEntry),
      schemeFinding(input.metadata, definitionEntry),
      entityFinding(input.entities.entities, definitionEntry),
      serviceFinding(input.entities, input.metadata, definitionEntry),
      signatureFinding(input.binding, input.signatureChecks, definitionEntry),
    ];
  }

  if (!typePresent) {
    if (schemeMode === "explicit") {
      return [finding(
        "ts119602.profile.dispatch",
        "fail",
        "critical",
        "The explicit scheme-information mode requires LoTEType, so no application profile can be selected.",
        { ...dispatchEvidence, applicationProfileConformance: "not_established", rule: "ETSI TS 119 602 V1.1.1 Table 1 requires LoTEType for explicit scheme information." },
      )];
    }
    return [finding(
      "ts119602.profile.dispatch",
      "not_applicable",
      "info",
      "The implicit scheme-information mode does not select an application profile, so the Annex D-I profile rules do not apply.",
      { ...dispatchEvidence, applicationProfileConformance: "not_applicable" },
    )];
  }

  const typeValidation = validateTs119602Uri(typeValue);
  if (!embeddedType || typeValidation.outcome !== "valid") {
    return [finding(
      "ts119602.profile.dispatch",
      "fail",
      "critical",
      `The embedded LoTEType must be an absolute URI (ETSI TS 119 602 V1.1.1 clause 6.3.3); ${typeValidation.diagnostics[0]?.message ?? "the value is not a string URI."}`,
      { ...dispatchEvidence, applicationProfileConformance: "not_established", typeValidation },
    )];
  }

  return [finding(
    "ts119602.profile.dispatch",
    "unsupported",
    "warning",
    `The embedded LoTEType '${embeddedType}' is a valid absolute custom or unregistered URI. TS 119 602 base validation still applies, but no Annex D-I application profile is selected and conformance to this custom application profile is not established.`,
    { ...dispatchEvidence, applicationProfile: "custom_or_unregistered", applicationProfileConformance: "not_established" },
  )];
}

function bindingFinding(binding: Ts119602Binding, profile: ProfileDefinition): CheckResult {
  const valid = profile.bindings.includes(binding as Exclude<Ts119602Binding, "unknown">);
  return profileFinding(profile, "binding", valid ? "pass" : "fail", valid ? "info" : "critical",
    valid ? `The ${binding} binding is permitted by Annex ${profile.annex}.` : `The ${binding} binding is not permitted by Annex ${profile.annex}.`,
    { observed: binding, permitted: profile.bindings });
}

function schemeFinding(metadata: Ts119602MetadataInput, profile: ProfileDefinition): CheckResult {
  const informationUris = metadata.schemeInformationUris ?? [];
  const schemeRules = metadata.schemeTypeCommunityRules ?? [];
  const issue = parseTs119602UtcDateTime(metadata.issueDateTime);
  const next = parseTs119602UtcDateTime(metadata.nextUpdate.value);
  const deadline = issue ? addUtcCalendarMonths(issue, 6) : undefined;
  const finalClosed = metadata.nextUpdate.present && metadata.nextUpdate.value === null;
  const localResults = {
    version: { observed: metadata.version, expected: 1, valid: metadata.version === 1 },
    type: { observed: metadata.loteType, expected: TS119602_PROFILE_URIS[profile.profile], valid: metadata.loteType === TS119602_PROFILE_URIS[profile.profile] },
    informationUris: {
      observed: informationUris,
      minimum: profile.schemeInformationUriMinimum,
      valid: informationUris.length >= profile.schemeInformationUriMinimum && informationUris.every(validUri),
      targetSemantics: "not_checked_until_contextual_dereferencing",
    },
    statusDetermination: {
      observed: metadata.statusDeterminationApproach,
      expected: profile.statusDetermination,
      valid: metadata.statusDeterminationApproach === profile.statusDetermination,
      interpretation: profile.profile === "wrprc_providers" ? "ts119602-v1.1.1-wrprc-uri-typo" : undefined,
    },
    schemeRules: { observed: schemeRules, expected: profile.schemeRules, valid: schemeRules.length > 0 && schemeRules.every((value) => value === profile.schemeRules) },
    territory: { observed: metadata.territory, expected: "EU", valid: metadata.territory === "EU" },
    historyPeriod: profile.historyPeriod === "absent"
      ? { observed: metadata.historyPeriod ?? null, expected: "absent", valid: metadata.historyPeriod === undefined }
      : { observed: metadata.historyPeriod, expected: profile.historyPeriod, valid: metadata.historyPeriod === profile.historyPeriod },
    pointers: profile.pointers === "absent"
      ? { observed: metadata.pointers.length, expected: "absent", valid: metadata.pointers.length === 0 }
      : { observed: metadata.pointers.length, expected: "self_pointer", valid: metadata.pointers.length > 0, targetMatch: "not_checked_until_contextual_assessment" },
    nextUpdate: {
      issue: issue?.toISOString(),
      observed: next?.toISOString(),
      maximum: deadline?.toISOString(),
      finalClosed,
      finalStatusSemantics: finalClosed ? "checked_by_ts119602.scheme.final_closed_list" : "not_applicable",
      valid: finalClosed || Boolean(issue && next && deadline && next > issue && next <= deadline),
    },
    sequenceHistory: "not_checked_until_prior_instance_is_supplied",
  };
  const valid = Object.values(localResults).every((entry) => typeof entry !== "object" || entry === null || !("valid" in entry) || entry.valid);
  return profileFinding(profile, "scheme_information", valid ? "pass" : "fail", valid ? "info" : "error",
    valid ? `The locally decidable Annex ${profile.annex} scheme-information rules pass.` : `One or more locally decidable Annex ${profile.annex} scheme-information rules fail.`,
    localResults);
}

function entityFinding(entities: Ts119602EntityObservation[], profile: ProfileDefinition): CheckResult {
  if (entities.length === 0) {
    return profileFinding(profile, "trusted_entity", "not_applicable", "info", `Annex ${profile.annex} trusted-entity rules are not applicable because no entity is present.`, { entityCount: 0 });
  }
  const results = entities.map((entity) => {
    const electronicUris = entity.address.electronicUris.map((entry) => entry.value);
    const informationUris = entity.informationUris.map((entry) => entry.value);
    const roleUris = profile.roleUriLocation === "address" ? electronicUris : informationUris;
    const tradeNames = stringValues(entity.tradeName.map((entry) => entry.value));
    const registrationIdentifiers = registrationIdentifierResult(tradeNames);
    const associatedBodies = associatedBodyResult(entity);
    const result = {
      path: entity.path,
      namePresent: entity.name.some((entry) => nonEmptyString(entry.value)),
      postalAddressPresent: entity.address.postalAddresses.length > 0,
      emailPresent: electronicUris.some((value) => uriScheme(value) === "mailto"),
      telephonePresent: electronicUris.some((value) => uriScheme(value) === "tel"),
      informationPagePresent: informationUris.some((value) => ["http", "https"].includes(uriScheme(value) ?? "")),
      countryRoleUriPresent: roleUris.some((value) => validCountryRoleUri(value, profile.roleUriName)),
      pubEaaLawReferencePresent: profile.profile !== "pub_eaa_providers" || tradeNames.some(validOjLawReference),
      registrationIdentifiers,
      associatedBodies,
      officialRegistrationMatch: registrationIdentifiers.validIdentifiers.length > 0
        ? "not_checked_without_authoritative_records"
        : "not_applicable_no_locally_asserted_identifier",
      valid: false,
    };
    result.valid = result.namePresent && result.postalAddressPresent && result.emailPresent && result.telephonePresent
      && result.informationPagePresent && result.countryRoleUriPresent && result.pubEaaLawReferencePresent
      && registrationIdentifiers.valid && associatedBodies.valid;
    return result;
  });
  const valid = results.every((entry) => entry.valid);
  return profileFinding(profile, "trusted_entity", valid ? "pass" : "fail", valid ? "info" : "error",
    valid ? `Every entity satisfies the locally decidable Annex ${profile.annex} identity/contact rules.` : `One or more entities violate the locally decidable Annex ${profile.annex} identity/contact rules.`,
    { results });
}

function serviceFinding(input: Ts119602EntitiesInput, metadata: Ts119602MetadataInput, profile: ProfileDefinition): CheckResult {
  const services = input.entities.flatMap((entity) => entity.services.map((service) => ({ entity, service })));
  if (services.length === 0) {
    return profileFinding(profile, "service", "not_applicable", "info", `Annex ${profile.annex} service rules are not applicable because no service is present.`, { serviceCount: 0 });
  }
  const issue = parseTs119602UtcDateTime(input.listIssueDateTime);
  const finalClosed = metadata.nextUpdate.present && metadata.nextUpdate.value === null;
  const results = services.map(({ entity, service }) => serviceResult(entity, service, issue, profile, finalClosed));
  const failed = results.some((entry) => !entry.valid && !entry.indeterminate);
  const inconclusive = !failed && results.some((entry) => entry.indeterminate);
  const status = failed ? "fail" : inconclusive ? "inconclusive" : "pass";
  const detail = certificatePurposeDetail(results, status);
  return profileFinding(profile, "service", status, status === "pass" ? "info" : status === "fail" ? "error" : "warning",
    status === "pass"
      ? `Every service satisfies the locally decidable Annex ${profile.annex} service/history rules.`
      : status === "inconclusive"
        ? `Certificate-role evidence is inconclusive for one or more services in the Annex ${profile.annex} profile.${detail}`
        : `One or more services violate the locally decidable Annex ${profile.annex} service/history rules.${detail}`,
    { results });
}

function certificatePurposeDetail(
  results: readonly { certificatePurpose: { observations: readonly CertificatePurposeObservation[]; reason?: string } }[],
  status: CertificatePurposeStatus,
): string {
  const entries = results.flatMap((entry) => [
    ...(entry.certificatePurpose.reason && status !== "pass" ? [entry.certificatePurpose.reason] : []),
    ...entry.certificatePurpose.observations
      .filter((observation) => status === "inconclusive"
        ? observation.outcome === "insufficient_evidence"
        : observation.outcome !== "compatible")
      .map((observation) => `${observation.commonName ?? observation.subject ?? "unparsed certificate"}: ${observation.reason}`),
  ]);
  if (entries.length === 0) return "";
  const shown = entries.slice(0, 3).map((entry) => entry.replace(/\.$/, ""));
  return ` ${shown.join("; ")}${entries.length > shown.length ? `; ${entries.length - shown.length} more` : ""}.`;
}

function serviceResult(entity: Ts119602EntityObservation, service: Ts119602ServiceObservation, issue: Date | undefined, profile: ProfileDefinition, finalClosed: boolean) {
  const typeValid = !service.typeIdentifier.present || profile.serviceTypes.includes(String(service.typeIdentifier.value));
  const certificates = service.identity.certificates.map((entry) => certificateObservation(entry.value));
  const certificateValid = profile.serviceCertificates === "required"
    ? certificates.length > 0 && certificates.every((entry) => entry.parsed)
    : certificates.every((entry) => entry.parsed);
  const entityNames = stringValues(entity.name.map((entry) => entry.value));
  const certificateNameMatchRequired = ["pid_providers", "wallet_providers", "registrars_and_registers"].includes(profile.profile);
  const certificateNameMatch = !certificateNameMatchRequired || certificates.every((entry) => {
    const subjectNames = [...distinguishedNameValues(entry.subject, "O"), ...distinguishedNameValues(entry.subject, "CN")];
    return subjectNames.some((value) => entityNames.includes(value));
  });
  const registrationIdentifiers = registrationIdentifierResult(stringValues(entity.tradeName.map((entry) => entry.value)));
  const certificateRegistrationMatchRequired = ["pid_providers", "wallet_providers", "registrars_and_registers"].includes(profile.profile)
    && registrationIdentifiers.validIdentifiers.length > 0;
  const certificateRegistrationMatch = !certificateRegistrationMatchRequired || certificates.every((entry) => {
    const certifiedIdentifiers = [
      ...distinguishedNameValues(entry.subject, "organizationIdentifier"),
      ...distinguishedNameValues(entry.subject, "serialNumber"),
      ...distinguishedNameValues(entry.subject, "2.5.4.97"),
      ...distinguishedNameValues(entry.subject, "2.5.4.5"),
    ];
    return registrationIdentifiers.validIdentifiers.some((value) => certifiedIdentifiers.includes(value));
  });
  const certificatePurpose = certificatePurposeResult(certificates, profile);
  const pubEaaCertificateConstraints = profile.serviceCertificates !== "optional_pub_eaa" || certificates.length === 0
    ? { applicable: false, valid: true }
    : pubEaaCertificateResult(certificates, entity);
  const statusValid = finalClosed
    ? service.status.present
    : profile.serviceStatus === "absent"
    ? !service.status.present && !service.statusStartingTime.present
    : service.status.present
      && [
        "http://uri.etsi.org/19602/PubEAAProvidersList/SvcStatus/notified",
        "http://uri.etsi.org/19602/PubEAAProvidersList/SvcStatus/withdrawn",
      ].includes(String(service.status.value))
      && service.statusStartingTime.present
      && Boolean(issue && parseTs119602UtcDateTime(service.statusStartingTime.value)
        && parseTs119602UtcDateTime(service.statusStartingTime.value)! >= issue);
  const walletIdentifierValid = !profile.walletServiceIdentifier || service.extensions.some((extension) =>
    extension.identifier?.endsWith("ServiceUniqueIdentifier") && extension.payloadValid);
  const supplyPointValid = !profile.registerSupplyPoint || service.supplyPoints.length > 0
    && service.supplyPoints.every((point) => validUri(point.uri));
  const historyValid = profile.profile !== "pub_eaa_providers" || service.history.every((entry) =>
    entry.identity.skis.length > 0 && entry.identity.certificates.length === 0);
  const otherValid = typeValid && certificateValid && certificateNameMatch && certificateRegistrationMatch
    && pubEaaCertificateConstraints.valid && statusValid
    && walletIdentifierValid && supplyPointValid && historyValid;
  return {
    path: service.path,
    type: { present: service.typeIdentifier.present, observed: service.typeIdentifier.value, allowed: profile.serviceTypes, valid: typeValid },
    certificates,
    certificateRequirement: profile.serviceCertificates,
    certificateValid,
    certificateNameMatch: { required: certificateNameMatchRequired, expectedNames: entityNames, valid: certificateNameMatch },
    certificateRegistrationMatch: {
      required: certificateRegistrationMatchRequired,
      expectedIdentifiers: registrationIdentifiers.validIdentifiers,
      valid: certificateRegistrationMatch,
      authoritativeRegistrationChecked: false,
    },
    pubEaaCertificateConstraints,
    status: { observed: service.status.value, present: service.status.present, statusStartingTime: service.statusStartingTime.value, rule: finalClosed ? "final_closed_expired_status" : profile.serviceStatus, contextualExpiredSemantics: finalClosed, valid: statusValid },
    walletServiceIdentifier: { required: Boolean(profile.walletServiceIdentifier), valid: walletIdentifierValid },
    registerSupplyPoint: { required: Boolean(profile.registerSupplyPoint), points: service.supplyPoints, valid: supplyPointValid, authentication: profile.registerSupplyPoint ? "not_checked_until_dereferencing" : "not_applicable" },
    history: { instanceCount: service.history.length, pubEaaSkiOnlyRule: profile.profile === "pub_eaa_providers", valid: historyValid },
    certificatePurpose,
    indeterminate: otherValid && certificatePurpose.outcome === "inconclusive",
    valid: otherValid && certificatePurpose.outcome === "pass",
  };
}

function signatureFinding(binding: Ts119602Binding, checks: readonly CheckResult[], profile: ProfileDefinition): CheckResult {
  const ids = binding === "scheme_explicit_json"
    ? ["json_lote.signature.jades_baseline_b", "json_lote.signature.jades_cryptographic_verification_result"]
    : [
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
      "signature.cryptographic_verification_result",
    ];
  const required = ids.map((id) => checks.find((entry) => entry.id === id)).filter((entry): entry is CheckResult => Boolean(entry));
  const status = required.length !== ids.length || required.some((entry) => entry.status === "fail")
    ? "fail"
    : required.some((entry) => entry.status === "unsupported")
      ? "unsupported"
      : required.some((entry) => entry.status !== "pass")
        ? "not_checked"
        : "pass";
  return profileFinding(profile, "signature", status, status === "pass" ? "info" : status === "fail" ? "critical" : "warning",
    status === "pass" ? `The signature evidence satisfies the Annex ${profile.annex} binding/profile requirements.` : `The signature evidence does not establish all Annex ${profile.annex} binding/profile requirements.`,
    { binding, requiredCheckIds: ids, observed: required.map((entry) => ({ id: entry.id, status: entry.status })) });
}

function pubEaaCertificateResult(certificates: ReturnType<typeof certificateObservation>[], entity: Ts119602EntityObservation) {
  const parsed = certificates.filter((entry) => entry.parsed);
  const publicKeys = new Set(parsed.map((entry) => entry.publicKeySha256));
  const subjects = new Set(parsed.map((entry) => entry.subject));
  const names = stringValues(entity.name.map((entry) => entry.value));
  const organizations = parsed.flatMap((entry) => distinguishedNameValues(entry.subject, "O"));
  const organizationMatches = organizations.length === parsed.length && organizations.every((value) => names.includes(value));
  return {
    applicable: true,
    samePublicKey: parsed.length === certificates.length && publicKeys.size === 1,
    identicalSubjects: parsed.length === certificates.length && subjects.size === 1,
    organizations,
    expectedNames: names,
    organizationMatches,
    valid: parsed.length === certificates.length && publicKeys.size === 1 && subjects.size === 1 && organizationMatches,
  };
}

function certificateObservation(value: unknown): CertificateObservation {
  const unparsed = (error: string): CertificateObservation => ({
    parsed: false,
    basicConstraintsPresent: false,
    basicConstraintsMalformed: false,
    keyUsage: [],
    keyUsagePresent: false,
    keyUsageMalformed: false,
    error,
  });
  if (typeof value !== "string") return unparsed("Certificate value is not a string.");
  try {
    const clean = normalizeBase64Certificate(value);
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(clean) || clean.length % 4 !== 0) return unparsed("Certificate is not strict Base64.");
    const raw = Buffer.from(clean, "base64");
    const certificate = new X509Certificate(raw);
    const publicKey = certificate.publicKey.export({ format: "der", type: "spki" });
    const keyUsage = certificateKeyUsage(raw);
    const basicConstraints = certificateBasicConstraints(raw);
    return {
      parsed: true,
      subject: certificate.subject,
      commonName: distinguishedNameValues(certificate.subject, "CN")[0],
      issuer: certificate.issuer,
      serialNumber: certificate.serialNumber,
      publicKeySha256: createHash("sha256").update(publicKey).digest("hex"),
      ca: certificate.ca,
      basicConstraintsPresent: basicConstraints.present,
      basicConstraintsMalformed: basicConstraints.malformed,
      keyUsage: keyUsage.usages,
      keyUsagePresent: keyUsage.present,
      keyUsageMalformed: keyUsage.malformed,
    };
  } catch (error) {
    return unparsed(error instanceof Error ? error.message : String(error));
  }
}

function definition(
  annex: ProfileDefinition["annex"],
  profile: ProfileDefinition["profile"],
  label: string,
  statusPath: string,
  schemeRulesPath: string,
  roleUriName: ProfileDefinition["roleUriName"],
  serviceTypePaths: readonly string[],
  overrides: Partial<ProfileDefinition> = {},
): ProfileDefinition {
  return {
    annex,
    profile,
    label,
    bindings: ["scheme_explicit_json"],
    statusDetermination: `http://uri.etsi.org/19602/${statusPath}/StatusDetn/EU`,
    schemeRules: `http://uri.etsi.org/19602/${schemeRulesPath}/schemerules/EU`,
    schemeInformationUriMinimum: 2,
    historyPeriod: "absent",
    pointers: "present",
    roleUriName,
    roleUriLocation: "information",
    serviceTypes: serviceTypePaths.map((path) => `http://uri.etsi.org/19602/SvcType/${path}`),
    serviceCertificates: "required",
    serviceStatus: "absent",
    ...overrides,
  };
}

function addUtcCalendarMonths(value: Date, months: number): Date {
  const targetMonth = value.getUTCMonth() + months;
  const year = value.getUTCFullYear() + Math.floor(targetMonth / 12);
  const month = ((targetMonth % 12) + 12) % 12;
  const finalDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(value.getUTCDate(), finalDay), value.getUTCHours(), value.getUTCMinutes(), value.getUTCSeconds()));
}

function validCountryRoleUri(value: unknown, role: ProfileDefinition["roleUriName"]): boolean {
  if (typeof value !== "string") return false;
  const match = new RegExp(`^http://uri\\.etsi\\.org/19602/ListOfTrustedEntities/${role}/([A-Z]{2})$`).exec(value);
  return Boolean(match && EU_MEMBER_STATES.has(match[1]));
}

function validOjLawReference(value: string): boolean {
  const match = /^OJ:(EU|[A-Z]{2}):?([^\s]+)$/.exec(value);
  return Boolean(match && (match[1] === "EU" || EU_MEMBER_STATES.has(match[1])) && match[2].length > 0);
}

function registrationIdentifierResult(values: string[]) {
  const attemptedIdentifiers = values.filter((value) => REGISTRATION_IDENTIFIER_PREFIXES.some((prefix) => value.startsWith(prefix)));
  const validIdentifiers = attemptedIdentifiers.filter(validRegistrationIdentifier);
  return {
    values,
    attemptedIdentifiers,
    validIdentifiers,
    malformedIdentifiers: attemptedIdentifiers.filter((value) => !validIdentifiers.includes(value)),
    conditionalPresence: "official_identifier_required_only_where_registered",
    valid: attemptedIdentifiers.length === validIdentifiers.length,
  };
}

function validRegistrationIdentifier(value: string): boolean {
  const match = /^(?:VAT|NTR|PAS|IDC|PNO|TIN)([A-Z]{2})-(\S+)$/.exec(value);
  return Boolean(match && validateTs119602CountryCode(match[1]).outcome === "valid" && match[2].length > 0);
}

function associatedBodyResult(entity: Ts119602EntityObservation) {
  const extensions = entity.extensions.filter((entry) => entry.identifier?.endsWith("OtherAssociatedBodies"));
  return {
    applicableProfiles: ["pid_providers", "wallet_providers"],
    extensionCount: extensions.length,
    extensions: extensions.map((entry) => ({
      path: entry.path,
      identifier: entry.identifier,
      recognized: entry.recognized,
      payloadValid: entry.payloadValid,
      payloadEvidence: entry.payloadEvidence,
    })),
    responsibilityMatch: extensions.length > 0 ? "not_checked_without_external_role_evidence" : "not_applicable_no_associated_body_asserted",
    valid: extensions.every((entry) => entry.recognized && entry.payloadValid),
  };
}

function certificatePurposeResult(
  certificates: CertificateObservation[],
  profile: ProfileDefinition,
) {
  if (profile.profile === "pid_providers" || profile.profile === "wallet_providers") {
    return annexDeCertificatePurposeResult(certificates, profile);
  }
  const purpose = ["wrpac_providers", "wrprc_providers"].includes(profile.profile)
    ? "certificate_issuer_signature_verification"
    : profile.profile === "pub_eaa_providers"
      ? "attestation_signature_or_issuing_ca_verification"
      : "service_output_signature_or_seal_verification";
  const observations = certificates.map((certificate): CertificatePurposeObservation =>
    genericCertificateObservation(certificate, purpose));
  const valid = observations.every((entry) => entry.valid);
  return {
    purpose,
    outcome: valid ? "pass" : "fail",
    observations,
    certificatePolicies: "not_checked_no_profile_specific_policy_oid_is_defined_by_annex",
    limits: CERTIFICATE_ROLE_LIMITS,
    valid,
  };
}

type GenericCertificatePurpose =
  | "certificate_issuer_signature_verification"
  | "attestation_signature_or_issuing_ca_verification"
  | "service_output_signature_or_seal_verification";

/**
 * The Annex F-I role table is applied only after the same intrinsic RFC 5280
 * extension checks as Annex D/E. A malformed extension or keyCertSign without
 * CA=true is incompatible, regardless of which generic role would otherwise be
 * selected.
 */
function genericCertificateObservation(
  certificate: CertificateObservation,
  purpose: GenericCertificatePurpose,
): CertificatePurposeObservation {
  const issuerCertificate = purpose === "certificate_issuer_signature_verification"
    || (purpose === "attestation_signature_or_issuing_ca_verification" && certificate.ca === true);
  const requiredUsages = issuerCertificate ? ["keyCertSign"] : ["digitalSignature", "nonRepudiation"];
  const base = certificateRoleBase(certificate, requiredUsages, requiredUsages);
  const roleBasis = !certificate.parsed ? "unparseable" : certificate.keyUsagePresent ? "asserted_key_usage" : "absent_key_usage";
  const profileRule = genericRoleExpectation(purpose);
  const incompatible = (
    role: string,
    violatedRule: string,
    reason: string,
    basicConstraintsValid: boolean,
  ): CertificatePurposeObservation => ({
    ...base,
    role,
    roleBasis,
    basicConstraintsValid,
    keyUsageValid: false,
    violatedRule,
    outcome: "incompatible",
    reason,
    valid: false,
  });

  if (certificate.parsed && certificate.basicConstraintsMalformed) {
    return incompatible(
      "other",
      "RFC 5280 section 4.2: a certificate extension that cannot be processed must be rejected.",
      `The certificate BasicConstraints extension is present but malformed, so its CA status cannot be established. Asserted KeyUsage: ${certificate.keyUsage.join(", ") || "none"}. ${profileRule}`,
      false,
    );
  }
  if (certificate.parsed && certificate.keyUsageMalformed) {
    return incompatible(
      "other",
      "RFC 5280 section 4.2.1.3: a KeyUsage extension whose value cannot be decoded cannot establish any usage.",
      `The certificate KeyUsage extension is present but malformed. Its asserted usages therefore cannot be established. ${profileRule}`,
      purpose !== "certificate_issuer_signature_verification" || certificate.ca === true,
    );
  }
  if (certificate.parsed && certificate.keyUsage.includes("keyCertSign") && certificate.ca !== true) {
    const basicConstraints = certificate.basicConstraintsPresent
      ? "BasicConstraints asserts CA=false"
      : "BasicConstraints is absent";
    return incompatible(
      "inconsistent_extensions",
      RFC5280_KEY_CERT_SIGN_RULE,
      `The certificate KeyUsage (${certificate.keyUsage.join(", ")}) asserts keyCertSign but ${basicConstraints}, so it does not assert CA=true. ${RFC5280_KEY_CERT_SIGN_RULE} This contradiction is checked before any role: a digitalSignature or nonRepudiation bit does not make the certificate usable. ${profileRule}`,
      false,
    );
  }

  const basicConstraintsValid = purpose !== "certificate_issuer_signature_verification" || certificate.ca === true;
  const keyUsageValid = certificate.keyUsage.length === 0 || requiredUsages.some((usage) => certificate.keyUsage.includes(usage));
  const valid = certificate.parsed && basicConstraintsValid && keyUsageValid;
  return {
    ...base,
    role: issuerCertificate ? "issuing_ca" : "direct_signing",
    roleBasis,
    basicConstraintsValid,
    keyUsageValid,
    outcome: valid ? "compatible" : "incompatible",
    reason: certificateRoleReason(certificate, requiredUsages, basicConstraintsValid, keyUsageValid),
    valid,
  };
}

function genericRoleExpectation(purpose: GenericCertificatePurpose): string {
  if (purpose === "certificate_issuer_signature_verification") {
    return "Annex F/G service certificates must be certificate issuers with KeyUsage keyCertSign and BasicConstraints CA=true.";
  }
  if (purpose === "attestation_signature_or_issuing_ca_verification") {
    return "Annex H accepts an attestation-signature certificate (digitalSignature or nonRepudiation) or an issuing CA with keyCertSign and BasicConstraints CA=true.";
  }
  return "Annex I accepts a direct service-output signing certificate (digitalSignature or nonRepudiation).";
}

function annexDeCertificatePurposeResult(
  certificates: CertificateObservation[],
  profile: ProfileDefinition,
) {
  const policy = ANNEX_DE_CERTIFICATE_POLICY[profile.profile as "pid_providers" | "wallet_providers"];
  const observations = certificates.map((certificate): CertificatePurposeObservation => annexDeCertificateObservation(certificate, policy));
  const incompatible = observations.some((entry) => entry.outcome === "incompatible");
  const insufficient = observations.some((entry) => entry.outcome === "insufficient_evidence");
  const directCompatible = observations.some((entry) => entry.outcome === "compatible" && entry.role.startsWith("direct_signing"));
  const outcome: CertificatePurposeStatus = observations.length === 0 || incompatible
    ? "fail"
    : policy.acceptsIssuingCa
      ? insufficient ? "inconclusive" : "pass"
      : directCompatible ? "pass" : insufficient ? "inconclusive" : "fail";
  return {
    purpose: policy.purpose,
    outcome,
    observations,
    reason: observations.length === 0 ? "No service certificate is present in the ServiceDigitalIdentity." : undefined,
    policy: annexDePolicyEvidence(policy),
    certificatePolicies: "not_checked_no_profile_specific_policy_oid_is_defined_by_annex",
    limits: CERTIFICATE_ROLE_LIMITS,
    valid: outcome === "pass",
  };
}

function annexDeCertificateObservation(
  certificate: CertificateObservation,
  policy: AnnexDeCertificatePolicy,
): CertificatePurposeObservation {
  const acceptedUsages = [...policy.directUsages, ...policy.issuingCaUsages];
  const base = certificateRoleBase(certificate, policy.directUsages, acceptedUsages);
  const roleBasis = certificate.keyUsagePresent ? "asserted_key_usage" as const : "absent_key_usage" as const;
  const profileRule = annexDeRoleExpectation(policy);
  if (!certificate.parsed) {
    return { ...base, role: "unparseable", roleBasis: "unparseable", basicConstraintsValid: false, keyUsageValid: false, outcome: "incompatible", reason: certificate.error ?? "The certificate could not be parsed.", valid: false };
  }
  /*
    Intrinsic extension consistency comes first. A role is only chosen for a
    certificate whose own extensions do not contradict each other, so a direct
    signing bit can never hide a keyCertSign/CA contradiction, and a malformed
    extension is never described as absent.
  */
  if (certificate.basicConstraintsMalformed) {
    return {
      ...base,
      role: "other",
      roleBasis,
      basicConstraintsValid: false,
      keyUsageValid: false,
      violatedRule: "RFC 5280 section 4.2: a certificate extension that cannot be processed must be rejected.",
      outcome: "incompatible",
      reason: `The certificate BasicConstraints extension is present but malformed, so its CA status cannot be established. Asserted KeyUsage: ${certificate.keyUsage.join(", ") || "none"}. ${profileRule}`,
      valid: false,
    };
  }
  if (certificate.keyUsageMalformed) {
    return {
      ...base,
      role: "other",
      roleBasis,
      basicConstraintsValid: true,
      keyUsageValid: false,
      violatedRule: "RFC 5280 section 4.2.1.3: a KeyUsage extension whose value cannot be decoded cannot establish any usage.",
      outcome: "incompatible",
      reason: `The certificate KeyUsage extension is present but malformed. Its asserted usages therefore cannot be established. ${profileRule}`,
      valid: false,
    };
  }
  if (!certificate.keyUsagePresent) {
    return {
      ...base,
      role: "not_established",
      roleBasis: "absent_key_usage",
      basicConstraintsValid: true,
      keyUsageValid: false,
      outcome: "insufficient_evidence",
      reason: "The certificate has no KeyUsage extension, so the artifact does not establish a direct signing or issuing-CA role.",
      valid: false,
    };
  }
  const direct = policy.directUsages.some((usage) => certificate.keyUsage.includes(usage));
  const issuingCa = policy.issuingCaUsages.some((usage) => certificate.keyUsage.includes(usage));
  if (issuingCa && certificate.ca !== true) {
    const basicConstraints = certificate.basicConstraintsPresent
      ? "BasicConstraints asserts CA=false"
      : "BasicConstraints is absent";
    return {
      ...base,
      role: "inconsistent_extensions",
      roleBasis,
      basicConstraintsValid: false,
      keyUsageValid: false,
      violatedRule: RFC5280_KEY_CERT_SIGN_RULE,
      outcome: "incompatible",
      reason: `The certificate KeyUsage (${certificate.keyUsage.join(", ")}) asserts keyCertSign but ${basicConstraints}, so it does not assert CA=true. ${RFC5280_KEY_CERT_SIGN_RULE} This contradiction is checked before any role: a digitalSignature or nonRepudiation bit does not make the certificate usable. ${profileRule}`,
      valid: false,
    };
  }
  if (direct) {
    return {
      ...base,
      role: issuingCa ? "direct_signing_and_issuing_ca" : "direct_signing",
      roleBasis: "asserted_key_usage",
      basicConstraintsValid: true,
      keyUsageValid: true,
      outcome: "compatible",
      reason: policy.purpose === "pid_signature_or_seal_verification"
        ? `KeyUsage asserts ${policy.directUsages.filter((usage) => certificate.keyUsage.includes(usage)).join("/")}; the certificate can verify PID signatures or seals.`
        : `KeyUsage asserts ${policy.directUsages.filter((usage) => certificate.keyUsage.includes(usage)).join("/")}; the certificate can authenticate wallet-unit components.`,
      valid: true,
    };
  }
  if (issuingCa) {
    const basicConstraintsValid = certificate.ca === true;
    if (!basicConstraintsValid) {
      return {
        ...base,
        role: "inconsistent_extensions",
        roleBasis: "asserted_key_usage",
        basicConstraintsValid: false,
        keyUsageValid: false,
        violatedRule: RFC5280_KEY_CERT_SIGN_RULE,
        outcome: "incompatible",
        reason: `KeyUsage asserts keyCertSign but BasicConstraints CA is not true. ${RFC5280_KEY_CERT_SIGN_RULE} ${profileRule}`,
        valid: false,
      };
    }
    if (policy.acceptsIssuingCa) {
      return {
        ...base,
        role: "issuing_ca",
        roleBasis: "asserted_key_usage",
        basicConstraintsValid: true,
        keyUsageValid: true,
        outcome: "compatible",
        reason: "KeyUsage asserts keyCertSign and BasicConstraints CA is true; the issuing CA can validate wallet-unit component certificates.",
        valid: true,
      };
    }
    return {
      ...base,
      role: "issuing_ca",
      roleBasis: "asserted_key_usage",
      basicConstraintsValid: true,
      keyUsageValid: true,
      outcome: "insufficient_evidence",
      reason: "KeyUsage asserts keyCertSign and BasicConstraints CA is true; this is a possible certification path, but the ServiceDigitalIdentity lists no signing certificate or signature evidence, so the artifact cannot establish that this CA issues the PID signing certificates.",
      valid: false,
    };
  }
  return {
    ...base,
    role: "other",
    roleBasis: "asserted_key_usage",
    basicConstraintsValid: true,
    keyUsageValid: false,
    outcome: "incompatible",
    reason: `KeyUsage ${certificate.keyUsage.join(", ")} contains none of ${acceptedUsages.join(", ")}; the certificate cannot establish the ${policy.purpose === "pid_signature_or_seal_verification" ? "PID signing" : "wallet-component authentication"} role. ${profileRule}`,
    valid: false,
  };
}

function annexDeRoleExpectation(policy: AnnexDeCertificatePolicy): string {
  return policy.purpose === "pid_signature_or_seal_verification"
    ? "Annex D Table D.3 accepts a direct PID signature/seal certificate (digitalSignature or nonRepudiation); keyCertSign is not a substitute for that role."
    : "Annex E Table E.3 accepts direct wallet-component authentication (digitalSignature or nonRepudiation), or an issuing CA only with BasicConstraints CA=true and keyCertSign.";
}

function certificateRoleBase(
  certificate: CertificateObservation,
  requiredUsages: readonly string[],
  acceptedUsages: readonly string[],
) {
  return {
    parsed: certificate.parsed,
    subject: certificate.subject,
    commonName: certificate.commonName,
    issuer: certificate.issuer,
    serialNumber: certificate.serialNumber,
    ca: certificate.ca,
    basicConstraintsPresent: certificate.basicConstraintsPresent,
    basicConstraintsMalformed: certificate.basicConstraintsMalformed,
    keyUsage: certificate.keyUsage,
    keyUsagePresent: certificate.keyUsagePresent,
    keyUsageMalformed: certificate.keyUsageMalformed,
    requiredUsages,
    acceptedUsages,
  };
}

function certificateRoleReason(
  certificate: CertificateObservation,
  requiredUsages: readonly string[],
  basicConstraintsValid: boolean,
  keyUsageValid: boolean,
): string {
  if (!certificate.parsed) return certificate.error ?? "The certificate could not be parsed.";
  if (certificate.basicConstraintsMalformed) return "The certificate BasicConstraints extension is present but malformed, so its CA status cannot be established.";
  if (certificate.keyUsageMalformed) return "The certificate KeyUsage extension is present but malformed, so its asserted usages cannot be established.";
  if (!basicConstraintsValid) return "The certificate does not assert BasicConstraints CA=true for the issuing-CA role.";
  if (!keyUsageValid) return `KeyUsage ${certificate.keyUsage.join(", ") || "is absent"} does not include ${requiredUsages.join(" or ")}.`;
  return `KeyUsage ${certificate.keyUsage.length === 0 ? "is absent; the profile rule accepts this without asserting the role" : `asserts ${certificate.keyUsage.join(", ")}`}.`;
}

function annexDePolicyEvidence(policy: AnnexDeCertificatePolicy) {
  return {
    interpretationId: policy.interpretationId,
    sourceClause: policy.sourceClause,
    normativeRequirement: policy.normativeRequirement,
    localPolicy: policy.localPolicy,
    directUsages: policy.directUsages,
    issuingCaUsages: policy.issuingCaUsages,
    acceptsIssuingCa: policy.acceptsIssuingCa,
  };
}

interface KeyUsageObservation {
  present: boolean;
  usages: string[];
  malformed: boolean;
}

interface BasicConstraintsObservation {
  present: boolean;
  ca: boolean;
  malformed: boolean;
}

function certificateKeyUsage(raw: Buffer): KeyUsageObservation {
  const extension = certificateExtensionValue(raw, "551d0f");
  if (!extension) return { present: false, usages: [], malformed: false };
  try {
    const bits = derTlv(extension.value, 0);
    if (bits.tag !== 0x03 || bits.end !== extension.value.length) return { present: true, usages: [], malformed: true };
    const length = bits.end - bits.contentStart;
    if (length < 1) return { present: true, usages: [], malformed: true };
    const unusedBits = extension.value[bits.contentStart];
    if (unusedBits > 7) return { present: true, usages: [], malformed: true };
    if (length === 1 && unusedBits !== 0) return { present: true, usages: [], malformed: true };
    if (length > 1 && unusedBits > 0 && (extension.value[bits.end - 1] & ((1 << unusedBits) - 1)) !== 0) {
      return { present: true, usages: [], malformed: true };
    }
    return {
      present: true,
      usages: decodeKeyUsage(extension.value.subarray(bits.contentStart + 1, bits.end)),
      malformed: false,
    };
  } catch {
    return { present: true, usages: [], malformed: true };
  }
}

/**
 * Reads BasicConstraints directly so an absent extension, an explicit CA=false
 * and an undecodable extension stay distinct. An absent extension does not
 * assert cA and therefore cannot satisfy RFC 5280 section 4.2.1.9 for
 * keyCertSign.
 */
function certificateBasicConstraints(raw: Buffer): BasicConstraintsObservation {
  const extension = certificateExtensionValue(raw, "551d13");
  if (!extension) return { present: false, ca: false, malformed: false };
  const malformed = (): BasicConstraintsObservation => ({ present: true, ca: false, malformed: true });
  try {
    const sequence = derTlv(extension.value, 0);
    if (sequence.tag !== 0x30 || sequence.end !== extension.value.length) return malformed();
    let offset = sequence.contentStart;
    let ca = false;
    if (offset < sequence.end) {
      const first = derTlv(extension.value, offset);
      if (first.tag === 0x01) {
        if (first.end - first.contentStart !== 1) return malformed();
        ca = extension.value[first.contentStart] !== 0;
        offset = first.end;
      } else if (first.tag !== 0x02) {
        return malformed();
      }
    }
    if (offset < sequence.end) {
      const pathLength = derTlv(extension.value, offset);
      if (pathLength.tag !== 0x02 || pathLength.end !== sequence.end || pathLength.end === pathLength.contentStart) return malformed();
    }
    return { present: true, ca, malformed: false };
  } catch {
    return malformed();
  }
}

function certificateExtensionValue(raw: Buffer, oidHex: string): { value: Buffer } | undefined {
  const certificate = derTlv(raw, 0);
  const tbs = derTlv(raw, certificate.contentStart);
  let offset = tbs.contentStart;
  while (offset < tbs.end) {
    const item = derTlv(raw, offset);
    if (item.tag === 0xa3) {
      const sequence = derTlv(raw, item.contentStart);
      let extensionOffset = sequence.contentStart;
      while (extensionOffset < sequence.end) {
        const extension = derTlv(raw, extensionOffset);
        const oid = derTlv(raw, extension.contentStart);
        let valueOffset = oid.end;
        const maybeCritical = derTlv(raw, valueOffset);
        if (maybeCritical.tag === 0x01) valueOffset = maybeCritical.end;
        const octets = derTlv(raw, valueOffset);
        if (raw.subarray(oid.contentStart, oid.end).toString("hex") === oidHex) {
          return { value: raw.subarray(octets.contentStart, octets.end) };
        }
        extensionOffset = extension.end;
      }
    }
    offset = item.end;
  }
  return undefined;
}

function decodeKeyUsage(bits: Buffer): string[] {
  const names = ["digitalSignature", "nonRepudiation", "keyEncipherment", "dataEncipherment", "keyAgreement", "keyCertSign", "crlSign", "encipherOnly", "decipherOnly"];
  return names.filter((_name, index) => Boolean(bits[Math.floor(index / 8)] & (0x80 >> (index % 8))));
}

function derTlv(data: Buffer, offset: number): { tag: number; contentStart: number; end: number } {
  if (offset + 2 > data.length) throw new Error("Invalid DER.");
  const tag = data[offset];
  const firstLength = data[offset + 1];
  let length = firstLength;
  let contentStart = offset + 2;
  if (firstLength & 0x80) {
    const octets = firstLength & 0x7f;
    if (octets === 0 || octets > 4 || contentStart + octets > data.length) throw new Error("Invalid DER length.");
    length = 0;
    for (let index = 0; index < octets; index += 1) length = (length * 256) + data[contentStart + index];
    contentStart += octets;
  }
  if (contentStart + length > data.length) throw new Error("Invalid DER bounds.");
  return { tag, contentStart, end: contentStart + length };
}

function validUri(value: unknown): boolean {
  return validateTs119602Uri(value).outcome === "valid";
}

function uriScheme(value: unknown): string | undefined {
  const result = validateTs119602Uri(value);
  return result.outcome === "valid" ? result.classification : undefined;
}

function stringValues(values: unknown[]): string[] {
  return values.filter((value): value is string => nonEmptyString(value));
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function distinguishedNameValues(subject: string | undefined, attribute: string): string[] {
  if (!subject) return [];
  const values: string[] = [];
  const escapedAttribute = attribute.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(?:^|\\n|,\\s*)${escapedAttribute}=((?:\\\\.|[^\\n,])*)`, "g");
  for (const match of subject.matchAll(pattern)) values.push(match[1].trim().replace(/\\\\([,=+<>#;"\\\\])/g, "$1"));
  return values;
}

function profileFinding(
  profile: ProfileDefinition,
  family: "binding" | "scheme_information" | "trusted_entity" | "service" | "signature",
  status: CheckResult["status"],
  severity: CheckResult["severity"],
  message: string,
  evidence?: unknown,
): CheckResult {
  return finding(`ts119602.profile.${profile.profile}.${family}`, status, severity, message, { annex: profile.annex, profile: profile.profile, ...asEvidence(evidence) });
}

function finding(id: string, status: CheckResult["status"], severity: CheckResult["severity"], message: string, evidence?: unknown): CheckResult {
  return { id, category: id.endsWith(".signature") ? "signature" : "profile", status, severity, message, evidence };
}

function asEvidence(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : { details: value };
}
