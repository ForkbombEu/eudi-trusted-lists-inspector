import { TS119602_REQUIREMENTS, TS119602_SOURCE } from "../standards/ts119602Requirements.js";
import { TS119612_REQUIREMENTS, TS119612_SOURCE } from "../standards/ts119612Requirements.js";
import { TS119615_STANDARD } from "../standards/ts119615Coverage.js";
import type { CheckResult } from "../types.js";
import { linkSegments } from "./humanText.js";

/**
 * The one presentation catalogue of the human PDF and Markdown reports. It
 * gives every recorded check a readable title, an inventory area, the list
 * element it concerns and, only where the repository's standards metadata
 * records one, its standard clause. Inspector check IDs are internal keys
 * here: they select an entry and keep distinct checks distinct, and they are
 * never printed. An unknown check gets a title from its recorded message.
 */

export type InventoryArea = "retrieval" | "list" | "pointers" | "signature" | "providers" | "profiles" | "coverage" | "readiness" | "other";

export const INVENTORY_AREAS: ReadonlyArray<{ area: InventoryArea; title: string }> = [
  { area: "retrieval", title: "Retrieval and format" },
  { area: "list", title: "List information" },
  { area: "pointers", title: "Pointers to other lists" },
  { area: "signature", title: "Signature and signing certificate" },
  { area: "providers", title: "Providers, entities and services" },
  { area: "profiles", title: "Profiles and reference profiles" },
  { area: "coverage", title: "Completeness of the assessment" },
  { area: "readiness", title: "Test-input readiness" },
  { area: "other", title: "Other checks" },
];

/** Where a rule comes from. Only a standard entry carries a clause, and only one recorded in the standards metadata. */
export interface RuleBasis {
  kind: "standard" | "profile" | "policy" | "readiness";
  label: string;
  url?: string;
}

/** The list element a check concerns, read from the structure of its record. */
export type SubjectRef =
  | { kind: "provider"; provider: number }
  | { kind: "service"; provider: number; service: number }
  | { kind: "entity"; entity: number }
  | { kind: "entityService"; entity: number; service: number }
  | { kind: "pointer"; pointer: number }
  | { kind: "pointerCertificate"; pointer: number; certificate: number }
  | { kind: "serviceCertificate"; certificate: number };

export interface CheckDescription {
  /** Internal grouping key: the check ID with its instance numbers generalised. Never printed. */
  family: string;
  title: string;
  area: InventoryArea;
  basis?: RuleBasis;
  subject?: SubjectRef;
}

/** FCAF `trusted_authorities` scenarios, as checked against src/fcaf/trustedAuthorities.ts. */
export const FCAF_SCENARIO_LABELS: Readonly<Record<string, string>> = {
  aki_positive_match_possible: "Matching authority key identifier",
  aki_no_match_possible: "Non-matching authority key identifier",
  etsi_tl_positive_match_possible: "Certificate matching a trusted-list entry",
  etsi_tl_no_match_possible: "Certificate not matching a trusted-list entry",
  etsi_tl_unreachable_negative_possible: "Unreachable trusted list",
  etsi_tl_invalid_signature_negative_possible: "Invalid trusted-list signature",
  etsi_tl_cascading_lotl_tl_possible: "Following a List of Trusted Lists pointer",
  rpac_chain_to_access_ca_possible: "Relying-party certificate chain to an Access CA",
};

/** Negative test scenarios, as described in src/fixtures/negativeDescriptors.ts. */
const NEGATIVE_SCENARIO_LABELS: Readonly<Record<string, string>> = {
  expired_rpac: "Expired relying-party access certificate",
  invalid_tl_signature: "Invalid trusted-list signature",
  missing_trust_anchor: "Missing trust anchor",
  requested_verifier_role_not_present: "Requested verifier role not present",
  rpac_chain_not_anchored: "Relying-party chain valid but not anchored in the selected list",
  unknown_access_ca: "Unknown Access CA",
  unreachable_tl_url: "Unreachable trusted-list URL",
  wrong_lote_or_list_type: "Wrong list type",
};

/** List elements named by the presence and value checks. */
const FIELD: Readonly<Record<string, string>> = {
  scheme_information: "Scheme information",
  scheme_operator_name: "Scheme operator name",
  scheme_operator_address: "Scheme operator address",
  scheme_name: "Scheme name",
  scheme_information_uri: "Scheme information URI",
  scheme_territory: "Scheme territory",
  scheme_type_community_rules: "Scheme type/community/rules",
  status_determination_approach: "Status determination approach",
  tsl_sequence_number: "Sequence number",
  sequence_number: "Sequence number",
  tsl_type: "List type",
  type: "List type",
  tsl_version_identifier: "Version identifier",
  version_identifier: "Version identifier",
  list_issue_date_time: "List issue date and time",
  next_update: "Next update",
  distribution_points: "Distribution points",
  trust_service_provider_list: "Trust service provider list",
  policy_or_legal_notice: "Policy or legal notice",
  list_and_scheme_information: "List and scheme information",
  trusted_entities_container: "Trusted entities list",
};

/** TS 119 602 Annex D–I profiles, as defined in src/standards/ts119602Requirements.ts. */
const PROFILE: Readonly<Record<string, string>> = {
  pid_providers: "PID providers profile (Annex D)",
  wallet_providers: "Wallet providers profile (Annex E)",
  wrpac_providers: "Access certificate providers profile (Annex F)",
  wrprc_providers: "Registration certificate providers profile (Annex G)",
  pub_eaa_providers: "Public-body EAA providers profile (Annex H)",
  registrars_and_registers: "Registrars and registers profile (Annex I)",
};

const PROFILE_ASPECT: Readonly<Record<string, string>> = {
  binding: "permitted binding",
  scheme_information: "scheme information rules",
  service: "service and history rules",
  signature: "signature requirements",
  trusted_entity: "entity identity and contact rules",
};

type Title = string | ((match: RegExpMatchArray) => string);
type Rule = [pattern: RegExp, title: Title, area: InventoryArea];

const field = (key: string) => FIELD[key] ?? sentence(key.replaceAll("_", " "));

/** Ordered: the first matching rule names a family. Patterns match the generalised family (`*` for instance numbers). */
const RULES: readonly Rule[] = [
  // Retrieval, input and format.
  [/^fetch\.url$/, "Retrieval of the list", "retrieval"],
  [/^fetch\.not_attempted$/, "Retrieval not attempted", "retrieval"],
  [/^fetch\.attempted$/, "Retrieval attempted", "retrieval"],
  [/^fetch\.http_ok$/, "Successful HTTP response", "retrieval"],
  [/^fetch\.non_empty$/, "Retrieved content is not empty", "retrieval"],
  [/^input\.raw_artifact$/, "Content supplied directly", "retrieval"],
  [/^parse\.xml$/, "Well-formed XML", "retrieval"],
  [/^parse\.root_name$/, "Root element name", "retrieval"],
  [/^parse\.root_namespace$/, "Root element namespace", "retrieval"],
  [/^parse\.root_id$/, "Root element Id attribute", "retrieval"],
  [/^parse\.schema_location$/, "Schema location hint in the document", "retrieval"],
  [/^schema\.xsd$/, "TS 119 612 XML Schema validation", "retrieval"],
  [/^ts119612\.binding\.supported$/, "Supported trusted-list format version", "retrieval"],
  [/^ts119602\.binding\.supported$/, "Supported TS 119 602 binding", "retrieval"],
  [/^ts119602\.binding\.json_schema$/, "TS 119 602 JSON Schema validation", "retrieval"],
  [/^ts119602\.binding\.xml_schema$/, "TS 119 602 XML Schema validation", "retrieval"],
  [/^xml_lote\.structure\.xml_binding$/, "XML binding of TS 119 602", "retrieval"],
  [/^json_lote\.root$/, "JSON root object", "retrieval"],
  [/^json_lote\.compatibility\.legacy_tsl_model$/, "Legacy JSON compatibility adapter", "retrieval"],
  [/^profile\.ts119612_applicability$/, "Applicability of TS 119 612", "retrieval"],
  [/^profile\.ts119602_applicability$/, "Applicability of the TS 119 602 alternative binding", "retrieval"],

  // List information: presence, dates and values.
  [/^structure\.scheme_information\.child_cardinality$/, "Number of each scheme-information element", "list"],
  [/^structure\.scheme_information\.child_order$/, "Order of the scheme-information elements", "list"],
  [/^structure\.scheme_information\.root_cardinality$/, "Single scheme-information block", "list"],
  [/^structure\.status_determination_approach\.value$/, "Status determination approach value", "list"],
  [/^structure\.tsl_version_identifier\.value$/, "Version identifier value", "list"],
  [/^structure\.(\w+)$/, (m) => `${field(m[1])} is present`, "list"],
  [/^xml_lote\.structure\.(\w+)$/, (m) => `${field(m[1])} is present (XML list of trusted entities)`, "list"],
  [/^json_lote\.(list_and_scheme_information|list_issue_date_time|next_update|scheme_information_uri|scheme_operator_name|scheme_territory|status_determination_approach|type|distribution_points)$/, (m) => `${field(m[1])} is present (JSON list of trusted entities)`, "list"],
  [/^json_lote\.sequence_number$/, "Sequence number is an integer (JSON list of trusted entities)", "list"],
  [/^json_lote\.version_identifier$/, "Version identifier is an integer (JSON list of trusted entities)", "list"],
  [/^dates\.issue_valid$/, "Issue date format", "list"],
  [/^dates\.next_update_valid$/, "Next-update date format", "list"],
  [/^dates\.next_after_issue$/, "Next update after the issue date", "list"],
  [/^dates\.next_update_expired$/, "List not expired at assessment", "list"],
  [/^dates\.update_period_days$/, "Update interval of at most six months", "list"],
  [/^(json|xml)_lote\.dates\.issue_valid$/, "Issue date format (TS 119 602)", "list"],
  [/^(json|xml)_lote\.dates\.next_update_valid$/, "Next-update date format (TS 119 602)", "list"],
  [/^(json|xml)_lote\.dates\.next_after_issue$/, "Next update after the issue date (TS 119 602)", "list"],
  [/^(json|xml)_lote\.dates\.update_period_days$/, "Maximum update interval (profile-specific)", "list"],
  [/^ts119612\.structure\.tsl_tag$/, "TSL tag value", "list"],
  [/^ts119612\.scheme\.community_rules$/, "Scheme type/community/rules values", "list"],
  [/^ts119612\.scheme\.distribution_points$/, "Distribution point addresses", "list"],
  [/^ts119612\.scheme\.distribution_consistency$/, "Distribution points serve the same list", "list"],
  [/^ts119612\.scheme\.extensions$/, "Scheme extensions", "list"],
  [/^ts119612\.scheme\.history_period$/, "Historical information period", "list"],
  [/^ts119612\.scheme\.information_uri$/, "Scheme information URI values", "list"],
  [/^ts119612\.scheme\.issue_time$/, "List issue time format", "list"],
  [/^ts119612\.scheme\.name$/, "Scheme name values", "list"],
  [/^ts119612\.scheme\.next_update$/, "Next update within six months of issue", "list"],
  [/^ts119612\.scheme\.operator_address$/, "Scheme operator address content", "list"],
  [/^ts119612\.scheme\.operator_name$/, "Scheme operator name values", "list"],
  [/^ts119612\.scheme\.policy_or_legal_notice$/, "Policy or legal notice", "list"],
  [/^ts119612\.scheme\.sequence\.local$/, "Sequence number value", "list"],
  [/^ts119612\.scheme\.sequence\.history$/, "Sequence number progression across versions", "list"],
  [/^ts119612\.scheme\.status_determination$/, "Status determination approach URI", "list"],
  [/^ts119612\.scheme\.territory$/, "Scheme territory code", "list"],
  [/^ts119612\.scheme\.type$/, "List type value", "list"],
  [/^ts119612\.scheme\.version$/, "Format version value", "list"],
  [/^ts119612\.context\.history_retention$/, "Retention of service history across versions", "list"],
  [/^ts119602\.structure\.lote_tag$/, "List tag (LOTETag)", "list"],
  [/^ts119602\.structure\.scheme_information_presence$/, "Required scheme-information fields", "list"],
  [/^ts119602\.scheme\.distribution_consistency$/, "Distribution points serve the same list", "list"],
  [/^ts119602\.scheme\.distribution_points$/, "Distribution point addresses", "list"],
  [/^ts119602\.scheme\.extensions$/, "Scheme extensions", "list"],
  [/^ts119602\.scheme\.history_period$/, "Historical information period", "list"],
  [/^ts119602\.scheme\.issue_time$/, "List issue time", "list"],
  [/^ts119602\.scheme\.name$/, "Scheme name form", "list"],
  [/^ts119602\.scheme\.next_update$/, "Next update", "list"],
  [/^ts119602\.scheme\.operator_address$/, "Scheme operator address content", "list"],
  [/^ts119602\.scheme\.policy_or_legal_notice$/, "Policy or legal notice", "list"],
  [/^ts119602\.scheme\.sequence\.local$/, "Sequence number value", "list"],
  [/^ts119602\.scheme\.sequence\.history$/, "Sequence number progression across versions", "list"],
  [/^ts119602\.scheme\.version$/, "Version identifier value", "list"],
  [/^ts119602\.syntax\.country_code$/, "Country code syntax", "list"],
  [/^ts119602\.syntax\.date_time$/, "Date and time syntax", "list"],
  [/^ts119602\.syntax\.language$/, "Language tags and multilingual values", "list"],
  [/^ts119602\.syntax\.uri$/, "URI syntax", "list"],
  [/^ts119602\.language\.annex_b$/, "Multilingual value rules (Annex B)", "list"],
  [/^ts119602\.language\.transliteration$/, "Transliteration of native terms", "list"],
  [/^ts119602\.context\.(\w+)$/, (m) => `Contextual evidence: ${m[1].replaceAll("_", " ")}`, "list"],

  // Pointers to other lists.
  [/^ts119612\.scheme\.pointers\.structure$/, "Pointers to other trusted lists", "pointers"],
  [/^ts119612\.scheme\.pointers\.authentication$/, "Authentication of pointed lists", "pointers"],
  [/^ts119602\.scheme\.pointers\.structure$/, "Pointers to other lists", "pointers"],
  [/^ts119602\.scheme\.pointers\.authentication$/, "Authentication of pointed lists", "pointers"],
  [/^ts119612\.context\.traversal$/, "Following pointers to other lists", "pointers"],
  [/^ts119612\.pointer\.\*\.dispatch$/, "Pointer target type is supported", "pointers"],
  [/^ts119612\.pointer\.\*\.identities$/, "Pointer signing identities", "pointers"],
  [/^ts119612\.pointer\.\*\.location$/, "Pointer location", "pointers"],
  [/^ts119612\.pointer\.\*\.qualifiers$/, "Pointer qualifiers", "pointers"],
  [/^ts119612\.pointer\.\*\.rollover$/, "Pointer signing-key rollover", "pointers"],
  [/^ts119612\.pointer\.\*\.signing_certificates$/, "Pointer certificates match the declared operator", "pointers"],
  [/^ts119612\.pointer\.\*\.structure$/, "Pointer structure", "pointers"],
  [/^certificates\.pointer\.\*\.\*\.parse$/, "Pointer certificate can be read", "pointers"],
  [/^certificates\.pointer\.\*\.\*\.validity$/, "Pointer certificate validity", "pointers"],
  [/^json_lote\.pointers\.count$/, "Pointers to other lists counted", "pointers"],
  [/^json_lote\.pointers\.service_digital_identities$/, "Every pointer carries signing identities", "pointers"],
  [/^we_build\.pointer\.certificate_evidence$/, "Pointer certificates usable at assessment", "pointers"],
  [/^we_build\.pointer\.declared_mime_matches_detected$/, "Declared MIME type matches the content", "pointers"],
  [/^we_build\.pointer\.duplicate_location$/, "Pointer location is unique", "pointers"],
  [/^we_build\.pointer\.list_type$/, "Pointer list type known to the WE BUILD profile", "pointers"],
  [/^we_build\.pointer\.lote_qualifiers$/, "Pointer qualifiers present", "pointers"],
  [/^we_build\.pointer\.observed_roles$/, "Observed service roles match exact service types", "pointers"],
  [/^we_build\.pointer\.service_digital_identities$/, "Pointer signing identities present", "pointers"],

  // Signature and signing certificate.
  [/^signature\.present$/, "XML signature present", "signature"],
  [/^signature\.cryptographic_verification_attempted$/, "Signature verification attempted", "signature"],
  [/^signature\.cryptographic_verification_result$/, "Signature value verifies", "signature"],
  [/^signature\.expected_root_reference$/, "Signature covers the document root", "signature"],
  [/^signature\.reference_uris$/, "Signature references stay inside the document", "signature"],
  [/^signature\.signer_subject\.country$/, "Signer certificate country matches the scheme metadata", "signature"],
  [/^signature\.signer_subject\.organization$/, "Signer certificate organisation matches the scheme metadata", "signature"],
  [/^signature\.signer_trust$/, "Signer authorisation by a trusted signer set", "signature"],
  [/^signature\.signing_certificate_parsed$/, "Signing certificate can be read", "signature"],
  [/^signature\.signing_certificate_present$/, "Signing certificate included", "signature"],
  [/^signature\.signing_certificate_validity$/, "Signing certificate valid at assessment", "signature"],
  [/^signature\.xades_properties_detected$/, "XAdES signature properties present", "signature"],
  [/^signature\.xades_baseline_b\.data_object_formats$/, "XAdES data object formats", "signature"],
  [/^signature\.xades_baseline_b\.mandatory_elements$/, "XAdES Baseline B mandatory elements", "signature"],
  [/^signature\.xades_baseline_b\.prohibited_legacy_properties$/, "No prohibited legacy XAdES properties", "signature"],
  [/^signature\.xades_baseline_b\.reference_digests$/, "Reference digest declarations", "signature"],
  [/^signature\.xades_baseline_b\.signing_certificate_reference$/, "XAdES signing-certificate reference", "signature"],
  [/^signature\.xades_baseline_b\.signing_time$/, "XAdES signing time", "signature"],
  [/^signature\.xades_baseline_b\.structure$/, "XAdES qualifying-properties structure", "signature"],
  [/^signature\.annex_h4\.canonicalization$/, "Signature canonicalisation method", "signature"],
  [/^signature\.annex_h4\.document_reference$/, "Signature reference to the whole document", "signature"],
  [/^signature\.annex_h4\.enveloped$/, "Enveloped signature", "signature"],
  [/^signature\.annex_h4\.transforms$/, "Signature transforms", "signature"],
  [/^json_lote\.signature\.jades_algorithm$/, "Signature algorithm supported", "signature"],
  [/^json_lote\.signature\.jades_baseline_b$/, "JAdES Baseline B header requirements", "signature"],
  [/^json_lote\.signature\.jades_compact_serialization$/, "Compact JWS serialisation", "signature"],
  [/^json_lote\.signature\.jades_critical_headers$/, "Critical header parameters understood", "signature"],
  [/^json_lote\.signature\.jades_cryptographic_verification_attempted$/, "Signature verification attempted", "signature"],
  [/^json_lote\.signature\.jades_cryptographic_verification_result$/, "Signature value verifies", "signature"],
  [/^json_lote\.signature\.jades_payload_match$/, "Signed content matches the assessed list", "signature"],
  [/^json_lote\.signature\.jades_payload_recovered$/, "Signed content can be recovered", "signature"],
  [/^json_lote\.signature\.jades_protected_header$/, "Protected signature header present", "signature"],
  [/^json_lote\.signature\.jades_signer_subject\.country$/, "Signer certificate country matches the scheme metadata", "signature"],
  [/^json_lote\.signature\.jades_signer_subject\.organization$/, "Signer certificate organisation matches the scheme metadata", "signature"],
  [/^json_lote\.signature\.jades_signer_trust$/, "Signer authorisation by a trusted signer set", "signature"],
  [/^json_lote\.signature\.jades_signing_certificate_parsed$/, "Signing certificate chain can be read", "signature"],
  [/^json_lote\.signature\.jades_signing_certificate_present$/, "Signing certificate included", "signature"],
  [/^json_lote\.signature\.jades_signing_certificate_reference$/, "Signing-certificate reference matches", "signature"],
  [/^json_lote\.signature\.jades_signing_certificate_validity$/, "Signing certificate valid at assessment", "signature"],
  [/^json_lote\.signature\.jades_signing_time$/, "Signing time header", "signature"],
  [/^ts119612\.signature\.algorithm_identifier$/, "Signature algorithm identifier", "signature"],
  [/^ts119612\.signature\.algorithm_policy$/, "Signature algorithm and key-strength policy", "signature"],
  [/^ts119612\.signature\.annex_b$/, "Trusted-list signature form", "signature"],
  [/^ts119612\.signature\.certificate\.basic_constraints$/, "Signing certificate is not a CA certificate", "signature"],
  [/^ts119612\.signature\.certificate\.extended_key_usage$/, "Signing certificate extended key usage", "signature"],
  [/^ts119612\.signature\.certificate\.issuer$/, "Signing certificate is self-issued", "signature"],
  [/^ts119612\.signature\.certificate\.key_usage$/, "Signing certificate key usage", "signature"],
  [/^ts119612\.signature\.certificate\.subject_key_identifier$/, "Signing certificate subject key identifier", "signature"],
  [/^ts119612\.signature\.certificate_path$/, "Signing certificate path to a trust anchor", "signature"],
  [/^ts119612\.signature\.key_info$/, "Single signing certificate in the signature", "signature"],
  [/^ts119612\.signature\.revocation$/, "Signing certificate revocation status", "signature"],
  [/^ts119612\.signature\.signer_trust$/, "Signer authorisation for trusted lists", "signature"],

  // Providers, entities and services.
  [/^services\.tsp_count$/, "Providers counted", "providers"],
  [/^services\.tsp\.\*\.address$/, "Provider address is present", "providers"],
  [/^services\.tsp\.\*\.information$/, "Provider information is present", "providers"],
  [/^services\.tsp\.\*\.name$/, "Provider name is present", "providers"],
  [/^services\.tsp\.\*\.service_count$/, "Provider services counted", "providers"],
  [/^services\.tsp\.\*\.service\.\*\.digital_identity$/, "Service digital identity is present", "providers"],
  [/^services\.tsp\.\*\.service\.\*\.service_name$/, "Service name is present", "providers"],
  [/^services\.tsp\.\*\.service\.\*\.status$/, "Service status is present", "providers"],
  [/^services\.tsp\.\*\.service\.\*\.status_starting_time$/, "Status starting time is present", "providers"],
  [/^services\.tsp\.\*\.service\.\*\.type_identifier$/, "Service type is present", "providers"],
  [/^ts119612\.providers\.list$/, "Trust service provider list structure", "providers"],
  [/^ts119612\.tsp\.\*\.address$/, "Provider address content", "providers"],
  [/^ts119612\.tsp\.\*\.extensions$/, "Provider information extensions", "providers"],
  [/^ts119612\.tsp\.\*\.information_structure$/, "Provider information structure", "providers"],
  [/^ts119612\.tsp\.\*\.information_uri$/, "Provider information URI", "providers"],
  [/^ts119612\.tsp\.\*\.name$/, "Provider name values", "providers"],
  [/^ts119612\.tsp\.\*\.services$/, "Provider services list", "providers"],
  [/^ts119612\.tsp\.\*\.structure$/, "Provider entry structure", "providers"],
  [/^ts119612\.tsp\.\*\.trade_name$/, "Provider trade name with registration identifier", "providers"],
  [/^ts119612\.service\.\*\.\*\.certificate_role$/, "Certificate suitability for the listed service", "providers"],
  [/^ts119612\.service\.\*\.\*\.certificate_subject_tsp_name$/, "Certificate organisation matches the provider name", "providers"],
  [/^ts119612\.service\.\*\.\*\.container$/, "Service entry structure", "providers"],
  [/^ts119612\.service\.\*\.\*\.digital_identity$/, "Service digital identity form", "providers"],
  [/^ts119612\.service\.\*\.\*\.extensions$/, "Service information extensions", "providers"],
  [/^ts119612\.service\.\*\.\*\.extension\.\*\.(\w+)$/, (m) => `Service extension: ${m[1].replaceAll("_", " ")}`, "providers"],
  [/^ts119612\.service\.\*\.\*\.history\.structure$/, "Service history", "providers"],
  [/^ts119612\.service\.\*\.\*\.history\.retention$/, "Service history retention", "providers"],
  [/^ts119612\.service\.\*\.\*\.history\.\*\.(\w+)$/, (m) => `Service history entry: ${m[1].replaceAll("_", " ")}`, "providers"],
  [/^ts119612\.service\.\*\.\*\.identity_equivalence$/, "Service identity representations agree", "providers"],
  [/^ts119612\.service\.\*\.\*\.name$/, "Service name values", "providers"],
  [/^ts119612\.service\.\*\.\*\.scheme_definition$/, "Scheme service definition URI", "providers"],
  [/^ts119612\.service\.\*\.\*\.status$/, "Service status value", "providers"],
  [/^ts119612\.service\.\*\.\*\.status_start$/, "Status starting time", "providers"],
  [/^ts119612\.service\.\*\.\*\.structure$/, "Service information structure", "providers"],
  [/^ts119612\.service\.\*\.\*\.supply_points$/, "Service supply points", "providers"],
  [/^ts119612\.service\.\*\.\*\.tsp_definition$/, "TSP service definition URI", "providers"],
  [/^ts119612\.service\.\*\.\*\.type$/, "Service type value", "providers"],
  [/^ts119612\.service\.\*\.\*\.unspecified_definition$/, "Definition of an unspecified service type", "providers"],
  [/^ts119612\.service\.identity_uniqueness$/, "Public key not reused by services of the same type", "providers"],
  [/^certificates\.service\.\*\.parse$/, "Service certificate can be read", "providers"],
  [/^certificates\.service\.\*\.validity$/, "Service certificate validity", "providers"],
  [/^ts119602\.entities\.list$/, "Trusted entities list", "providers"],
  [/^ts119602\.entities\.structure$/, "Trusted entity structure", "providers"],
  [/^ts119602\.entity\.address$/, "Trusted entity address", "providers"],
  [/^ts119602\.entity\.extensions$/, "Trusted entity extensions", "providers"],
  [/^ts119602\.entity\.first_information_uri_sharing$/, "Entities sharing their first information URI", "providers"],
  [/^ts119602\.entity\.information$/, "Trusted entity information", "providers"],
  [/^ts119602\.entity\.information_uri$/, "Trusted entity information URI", "providers"],
  [/^ts119602\.entity\.names$/, "Trusted entity names", "providers"],
  [/^ts119602\.service\.definition$/, "Entity service definition URI", "providers"],
  [/^ts119602\.service\.digital_identity$/, "Service digital identity", "providers"],
  [/^ts119602\.service\.extensions$/, "Service extensions", "providers"],
  [/^ts119602\.service\.history$/, "Service history", "providers"],
  [/^ts119602\.service\.identity_equivalence$/, "Service identity representations agree", "providers"],
  [/^ts119602\.service\.information$/, "Service information", "providers"],
  [/^ts119602\.service\.name$/, "Service names", "providers"],
  [/^ts119602\.service\.scheme_definition$/, "Scheme service definition URI", "providers"],
  [/^ts119602\.service\.status$/, "Service status", "providers"],
  [/^ts119602\.service\.status_start$/, "Status starting time", "providers"],
  [/^ts119602\.service\.supply_points$/, "Service supply points", "providers"],
  [/^ts119602\.service\.type$/, "Service type", "providers"],
  [/^xml_lote\.services\.trusted_entity_count$/, "Trusted entities counted", "providers"],
  [/^xml_lote\.services\.entity\.\*\.address$/, "Entity address is present", "providers"],
  [/^xml_lote\.services\.entity\.\*\.information$/, "Entity information is present", "providers"],
  [/^xml_lote\.services\.entity\.\*\.name$/, "Entity name is present", "providers"],
  [/^xml_lote\.services\.entity\.\*\.service_count$/, "Entity services counted", "providers"],
  [/^xml_lote\.services\.entity\.\*\.service\.\*\.digital_identity$/, "Service digital identity is present", "providers"],
  [/^xml_lote\.services\.entity\.\*\.service\.\*\.service_name$/, "Service name is present", "providers"],
  [/^xml_lote\.services\.entity\.\*\.service\.\*\.type_identifier$/, "Service type is present", "providers"],

  // Profiles and reference profiles.
  [/^ts119602\.profile\.dispatch$/, "List type selects a TS 119 602 profile", "profiles"],
  [/^ts119602\.profile\.selection$/, "TS 119 602 profile selection", "profiles"],
  [/^ts119602\.profile\.(\w+)\.(\w+)$/, (m) => `${PROFILE[m[1]] ?? `${sentence(m[1].replaceAll("_", " "))} profile`}: ${PROFILE_ASPECT[m[2]] ?? m[2].replaceAll("_", " ")}`, "profiles"],
  [/^we_build\.ts119612\.applicability$/, "WE BUILD reference profile applies", "profiles"],
  [/^we_build\.ts119612\.artifact_shape$/, "WE BUILD member-list shape", "profiles"],
  [/^we_build\.ts119612\.distribution_references$/, "WE BUILD distribution references", "profiles"],
  [/^we_build\.ts119612\.namespace_binding$/, "WE BUILD namespace", "profiles"],
  [/^we_build\.ts119612\.reference_source_trust$/, "Status of the WE BUILD publication as a reference source", "profiles"],
  [/^we_build\.ts119612\.role_trust_anchor_evidence$/, "Role-bearing services carry certificate material", "profiles"],
  [/^we_build\.ts119612\.service_role_classification$/, "Service types map to EUDI trust roles", "profiles"],
  [/^eudi_ri\.ts119612\.applicability$/, "EUDI reference-implementation profile applies", "profiles"],
  [/^eudi_ri\.ts119612\.reference_source_trust$/, "Status of the EUDI reference-implementation publication", "profiles"],
  [/^eudi_ri\.ts119612\.pointer_transport_observation$/, "EUDI reference-implementation pointer transport", "profiles"],
  [/^eudi_ri\.ts119612\.endpoint_artifact_role$/, "EUDI reference-implementation endpoint role", "profiles"],
  [/^aptitude\.trust\.signature\.integrity$/, "Pilot trust context: signature integrity", "profiles"],
  [/^aptitude\.trust\.signer\.(\w+)$/, (m) => `Pilot trust context: signer ${m[1].replaceAll("_", " ")}`, "profiles"],
  [/^aptitude\.trust\.runtime\.acceptance$/, "Pilot trust context: runtime acceptance", "profiles"],
  [/^aptitude\.trust\.service\.eligibility$/, "Pilot trust context: service eligibility", "profiles"],
  [/^aptitude\.trust\.institutional\.authority$/, "Pilot trust context: institutional authority", "profiles"],
  [/^aptitude\.trust\.oja\.publication$/, "Pilot trust context: OJA publication hash", "profiles"],
  [/^aptitude\.trust\.oja\.(\w+)$/, "Pilot trust context: OJA authentication", "profiles"],
  [/^aptitude\.trust\.path\.result$/, "Pilot trust context: certificate path", "profiles"],
  [/^aptitude\.trust\.credential\.validity$/, "Pilot trust context: credential validity", "profiles"],
  [/^aptitude\.trust\.process\.result$/, "Pilot trust context: process result", "profiles"],
  [/^aptitude\.trust\.pointer\.parent_signature$/, "Pilot trust context: parent list signature", "profiles"],
  [/^aptitude\.trust\.route\.eaa_type$/, "Pilot trust context: EAA route", "profiles"],
  [/^aptitude\.trust\.role\.separation$/, "Pilot trust context: role separation", "profiles"],
  [/^aptitude\.trust\.actor_identity$/, "Pilot trust context: actor identity", "profiles"],
  [/^aptitude\.trust\.anchor_equivalence$/, "Pilot trust context: equivalent anchors", "profiles"],
  [/^aptitude\.trust\.scope$/, "Pilot trust context: scope", "profiles"],
  [/^aptitude\.runtime\.(\w+)$/, (m) => `Pilot runtime: ${m[1].replaceAll("_", " ")}`, "profiles"],
  [/^aptitude\.pr135\.signature\.(\w+)(?:\.(\w+))?$/, (m) => `Pilot profile signature: ${[m[1], m[2]].filter(Boolean).join(" ").replaceAll("_", " ")}`, "profiles"],
  [/^aptitude\.pr135\.(\w+)\.(\w+)$/, (m) => `Pilot profile ${m[1].replaceAll("_", " ")}: ${m[2].replaceAll("_", " ")}`, "profiles"],
  [/^aptitude\.pr135\.(\w+)$/, (m) => `Pilot profile: ${m[1].replaceAll("_", " ")}`, "profiles"],
  [/^ts119615\.authentication\.lotl$/, "Authentication of the List of Trusted Lists (TS 119 615)", "profiles"],
  [/^ts119615\.authentication\.tl$/, "Authentication of the trusted list (TS 119 615)", "profiles"],
  [/^ts119615\.(authentication\.)?runtime_separation$/, "Authentication kept separate from runtime acceptance", "profiles"],
  [/^ts119615\.runtime\.separation$/, "Authentication kept separate from runtime acceptance", "profiles"],
  [/^ts119615\.service\.type_status$/, "Service type and status at evaluation time (TS 119 615)", "profiles"],
  [/^ts119615\.service\.certificate_matching$/, "Certificate-to-service matching (TS 119 615)", "profiles"],
  [/^ts119615\.service\.authorisation$/, "Source authorisation of the service (TS 119 615)", "profiles"],
  [/^ts119615\.qeaa\.service_type$/, "Qualified EAA service type (TS 119 615)", "profiles"],
  [/^ts119615\.qeaa\.attestation(_content)?$/, "Attestation content for a qualified EAA (TS 119 615)", "profiles"],
  [/^ts119615\.qeaa\.determination$/, "Qualified EAA determination (TS 119 615)", "profiles"],
  [/^ts119615\.history\.withdrawal$/, "Withdrawn services and history (TS 119 615)", "profiles"],
  [/^ts119615\.credential\.validity$/, "Credential validity evidence (TS 119 615)", "profiles"],
  [/^ts119615\.pilot\.authority$/, "Pilot authority is not institutional authority", "profiles"],

  // Completeness of the assessment.
  [/^ts119612\.coverage\.complete$/, "Completeness of the TS 119 612 assessment", "coverage"],
  [/^ts119602\.coverage\.complete$/, "Completeness of the TS 119 602 assessment", "coverage"],

  // Test-input readiness.
  [/^fcaf\.(\w+)$/, (m) => FCAF_SCENARIO_LABELS[m[1]] ?? "", "readiness"],
  [/^negative_fixture\.(\w+)$/, (m) => NEGATIVE_SCENARIO_LABELS[m[1]] ?? "", "readiness"],
  [/^fixture_readiness\.access_ca_or_wrpac_role_present$/, "Access CA provider role present", "readiness"],
  [/^fixture_readiness\.artifact_type_detected$/, "Recognised list types detected", "readiness"],
  [/^fixture_readiness\.json_lote_checks_run$/, "Checks of JSON lists ran", "readiness"],
  [/^fixture_readiness\.mime_type_consistency$/, "Declared MIME types consistent with the content", "readiness"],
  [/^fixture_readiness\.next_update_current$/, "No expired list among the recognised lists", "readiness"],
  [/^fixture_readiness\.rpac_chain_assessed$/, "Relying-party certificate chain assessed", "readiness"],
  [/^fixture_readiness\.signing_certificate_evidence$/, "Signing certificates available in the XML lists", "readiness"],
  [/^fixture_readiness\.source_reachable$/, "At least one list retrieved", "readiness"],
  [/^fixture_readiness\.trust_anchor_extractable$/, "Candidate trust-anchor certificates available", "readiness"],
  [/^fixture_readiness\.ts119612_checks_run$/, "TS 119 612 checks ran for every XML list", "readiness"],
];

/** Internal namespaces of check IDs; a token in one of them is an identifier, never report text. */
const ID_NAMESPACES = [
  "ts119612", "ts119602", "ts119615", "fcaf", "negative_fixture", "we_build", "eudi_ri", "profile", "aptitude",
  "json_lote", "xml_lote", "fixture_readiness", "signature", "structure", "services", "fetch", "dates", "parse",
  "schema", "certificates", "input", "chain",
];
const ID_TOKEN = new RegExp(`\\b(?:${ID_NAMESPACES.join("|")})\\.[A-Za-z0-9_*]+(?:\\.[A-Za-z0-9_*]+)*`, "g");
const ARTIFACT_TOKEN = /\bartifact-\d{3}-[0-9a-f]{6,}\b|\b(?:EV|CERT)-[0-9a-f]{8}-[a-z0-9-]+/g;

export function familyOf(id: string): string {
  return id.replace(/\.\d+(?=\.|$)/g, ".*");
}

const basisCache = new Map<string, RuleBasis | undefined>();

/** Describe one recorded check for a human reader. */
export function describeCheck(check: Pick<CheckResult, "id" | "message" | "category" | "evidence">): CheckDescription {
  const id = String(check.id ?? "");
  const family = familyOf(id);
  let title = "";
  let area: InventoryArea = "other";
  for (const [pattern, rule, ruleArea] of RULES) {
    const match = family.match(pattern);
    if (!match) continue;
    title = typeof rule === "string" ? rule : rule(match);
    area = ruleArea;
    break;
  }
  if (!title) title = titleFromMessage(check.message, check.category);
  return { family, title, area, basis: basisFor(family, check.evidence), subject: subjectOf(id) };
}

/** A readable title for a check without a catalogue entry: the first clause of its recorded message. */
function titleFromMessage(message: string | undefined, category: string | undefined): string {
  const text = humanizeText(String(message ?? "")).replace(/\s+/g, " ").trim();
  const first = text.split(/(?<=[.;:])\s/)[0].replace(/[.;:]$/, "") || text;
  if (!first) return category ? `${sentence(category.replaceAll("_", " "))} check` : "Recorded check";
  if (first.length <= 90) return first;
  return `${first.slice(0, 88).replace(/\s+\S*$/, "")}…`;
}

function basisFor(family: string, evidence: unknown): RuleBasis | undefined {
  const citation = evidence && typeof evidence === "object" && !Array.isArray(evidence) ? (evidence as Record<string, unknown>).citation : undefined;
  if (typeof citation === "string" && /^ETSI TS 119 6(02|12|15)\b/.test(citation)) {
    return { kind: "standard", label: citation, url: citation.startsWith(TS119602_SOURCE.document) ? TS119602_SOURCE.url : citation.startsWith(TS119612_SOURCE.document) ? TS119612_SOURCE.url : TS119615_STANDARD.url };
  }
  if (basisCache.has(family)) return basisCache.get(family);
  const basis = lookupBasis(family);
  basisCache.set(family, basis);
  return basis;
}

function lookupBasis(family: string): RuleBasis | undefined {
  if (/^we_build\./.test(family)) return { kind: "profile", label: "WE BUILD WP4 reference profile (pilot publication practice, not an ETSI requirement)" };
  if (/^eudi_ri\./.test(family)) return { kind: "profile", label: "EUDI reference-implementation profile (reference behaviour, not an ETSI requirement)" };
  if (/^aptitude\./.test(family)) return { kind: "profile", label: "APTITUDE pilot profile, draft PR #135 (not a released standard)" };
  if (/^ts119615\./.test(family)) return { kind: "standard", label: `${TS119615_STANDARD.document} ${TS119615_STANDARD.version}, bounded consumption assessment`, url: TS119615_STANDARD.url };
  if (/^(fcaf|negative_fixture|fixture_readiness)\./.test(family)) return { kind: "readiness", label: "Inspector test-input readiness assessment (not a conformance requirement)" };
  for (const [requirements, source] of [[TS119612_REQUIREMENTS, TS119612_SOURCE], [TS119602_REQUIREMENTS, TS119602_SOURCE]] as const) {
    const exact = requirements.find((entry) => familyOf(entry.checkId) === family);
    const listed = exact ?? requirements.find((entry) => entry.implementation.existingCheckIds.some((checkId) => familyOf(checkId) === family));
    if (listed && listed.citations.length > 0) {
      const clauses = listed.citations.map((citation) => (/^\d/.test(citation.location) ? `clause ${citation.location}` : /^[A-J]\.\d/.test(citation.location) ? `Annex ${citation.location}` : citation.location));
      return { kind: "standard", label: `${source.document} ${source.version}, ${clauses.join(", ")}`, url: source.url };
    }
  }
  return undefined;
}

function subjectOf(id: string): SubjectRef | undefined {
  let match = id.match(/^(?:ts119612\.service|services\.tsp)\.(\d+)\.(?:service\.)?(\d+)\./);
  if (match) return { kind: "service", provider: Number(match[1]), service: Number(match[2]) };
  match = id.match(/^(?:ts119612\.tsp|services\.tsp)\.(\d+)\./);
  if (match) return { kind: "provider", provider: Number(match[1]) };
  match = id.match(/^xml_lote\.services\.entity\.(\d+)\.service\.(\d+)\./);
  if (match) return { kind: "entityService", entity: Number(match[1]), service: Number(match[2]) };
  match = id.match(/^xml_lote\.services\.entity\.(\d+)\./);
  if (match) return { kind: "entity", entity: Number(match[1]) };
  match = id.match(/^ts119612\.pointer\.(\d+)\./);
  if (match) return { kind: "pointer", pointer: Number(match[1]) };
  match = id.match(/^certificates\.pointer\.(\d+)\.(\d+)\./);
  if (match) return { kind: "pointerCertificate", pointer: Number(match[1]), certificate: Number(match[2]) };
  match = id.match(/^certificates\.service\.(\d+)\./);
  if (match) return { kind: "serviceCertificate", certificate: Number(match[1]) };
  return undefined;
}

/** The subject an internal service reference such as an evidence `duplicateService` value names. */
export function serviceReference(value: string): SubjectRef | undefined {
  const match = value.match(/^ts119612\.service\.(\d+)\.(\d+)$/);
  return match ? { kind: "service", provider: Number(match[1]), service: Number(match[2]) } : undefined;
}

export const WORD_CASE: Readonly<Record<string, string>> = {
  xml: "XML", json: "JSON", jws: "JWS", uri: "URI", url: "URL", eu: "EU", eaa: "EAA", qeaa: "QEAA", pid: "PID", lote: "LoTE", lotl: "LoTL",
  tl: "TL", tsp: "TSP", oja: "OJA", rpac: "RPAC", wrpac: "WRPAC", wrprc: "WRPRC", ca: "CA", aki: "AKI", ski: "SKI", http: "HTTP", mime: "MIME",
  ts119612: "TS 119 612", ts119602: "TS 119 602", ts119615: "TS 119 615",
};

/**
 * Report text from recorded text: an Inspector check ID becomes the
 * catalogue title of its check, an artifact or evidence ID is removed, and a
 * snake_case enum value becomes words. URLs are kept exactly as recorded.
 */
export function humanizeText(value: string): string {
  return linkSegments(String(value ?? ""))
    .map((segment) => {
      if (segment.url) return segment.text;
      return segment.text
        .replace(ID_TOKEN, (token) => {
          const title = describeKnown(token);
          return title ? `“${title}”` : "a related check";
        })
        .replace(ARTIFACT_TOKEN, "this list")
        .replace(/\s+with --[a-z][a-z0-9-]*/g, "")
        .replace(/--[a-z][a-z0-9-]*/g, "the corresponding option")
        .replace(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g, (token) => token.split("_").map((word) => WORD_CASE[word] ?? word).join(" "));
    })
    .join("");
}

function describeKnown(token: string): string | undefined {
  const family = familyOf(token.replace(/\.\*$/, ""));
  for (const [pattern, rule] of RULES) {
    const match = family.match(pattern);
    if (match) return typeof rule === "string" ? rule : rule(match) || undefined;
  }
  return undefined;
}

export function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
