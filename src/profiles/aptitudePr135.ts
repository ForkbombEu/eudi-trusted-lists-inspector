import type { AptitudePr135ProfileId } from "../types.js";

/**
 * Named, explicitly selected pilot profile for APTITUDE PR #135.
 *
 * The profile is pinned to one open draft head so a moving branch cannot change
 * earlier results. It is not a released standard and it is never selected from
 * a hostname, MIME type or familiar EU LoTEType URI.
 */
export const APTITUDE_PR135_PROFILE_ID = "aptitude-pr135-1941b7f" as const satisfies AptitudePr135ProfileId;

export interface AptitudeStandardReference {
  standard: string;
  edition: string;
  status: "published" | "draft";
  mapping: string;
}

export const APTITUDE_PR135_STANDARDS: readonly AptitudeStandardReference[] = Object.freeze([
  {
    standard: "ETSI TS 119 182-1",
    edition: "edition not stated in the pinned PR",
    status: "published",
    mapping: "Compact JAdES Baseline B protected-header and signing-input rules apply as referenced by the pilot.",
  },
  {
    standard: "ETSI TS 119 602",
    edition: "V1.1.1 (2025-11)",
    status: "published",
    mapping: "LoTEType, scheme-information, entity, service and history component semantics apply.",
  },
  {
    standard: "ETSI TS 119 605",
    edition: "V0.0.3 (2026-06)",
    status: "draft",
    mapping:
      "PR-selected work-in-progress source. Mapping as stated by the pinned pilot text (docs/topics/trust-anchor-validation.md at 1941b7f): adopted — Clause 4.1 status and 4.1.2 LoTE sub-status values, 4.1.1 profile constraints with Annex C values for PID and Wallet lists (the pilot sets the other five types), 4.2 retrieval and authentication (PRO-4.2.4-01, -02, -07, -08) and 4.5 status applicability; modified — the 4.4.4 certificate-based entity/service search is replaced by a pilot search, Clause 4.6 is applied only through PRO-4.6.4-08 (SdiMatching) and PRO-4.6.4-13/-14 (critical extensions), and the Annex C.1.2/C.2.2 media type application/jose becomes application/jwt; omitted — pivots (PRO-4.2.4-03), the Clause 4.3 list-of-lists process, past validation (INP-4.6.2-01 POE-Set and Cert-VD) and the LOLOTE_* sub-statuses. Only these expressly stated rules are implemented; the mapping is the pilot's own and is not independently checked against the draft, which ETSI does not publish openly.",
  },
  {
    standard: "ETSI TS 119 612",
    edition: "V2.4.1 (2025-08)",
    status: "published",
    mapping: "Runtime freshness and sequence semantics are referenced for later runtime work; they do not replace strict XML findings.",
  },
  {
    standard: "ETSI TS 119 615",
    edition: "V1.4.1 (2026-05)",
    status: "published",
    mapping: "Pilot LOTL/TL and QEAA routing is outside this LoTE-profile block and remains a separate assessment.",
  },
]);

export const APTITUDE_PR135_DECLARED_DEVIATIONS: readonly string[] = Object.freeze([
  "The pilot LoTE has no self-pointer or archive retrieval URI; the corresponding TS 119 602 Annex D-G/I self-pointer expectation remains a strict finding.",
  "The pilot publishes only the current list at a fixed OJA-supplied location, so LoTE pivots are disabled and DistributionPoints are prohibited.",
  "The pilot media type is application/jwt, departing from the application/jose value used elsewhere.",
  "The EAA Provider LoTEType and its status/rule service type URIs are APTITUDE-specific rather than a registered EU Annex type.",
  "The OJA publication that supplies fixed locations and signer certificate sets is unsigned and not independently authenticated; acceptance is an explicit pilot assumption.",
  "Only the Wallet Provider ServiceUniqueIdentifier service extension is recognized as critical; other critical extensions are rejected.",
]);

export const APTITUDE_PR135_LIMITATIONS: readonly string[] = Object.freeze([
  "No partner OJA publication, live Aptitude endpoint or deployed implementation was supplied; this result is source/profile evidence only.",
  "TS 119 605 V0.0.3 (2026-06) is not openly published by ETSI (absent from docbox ESI/Open/Latest_Drafts on 2026-12-04); the 605 clause mapping is the pinned pilot text's own and is not independently verified.",
  "Entity-to-certificate identity matching and trust-anchor selection for a caller-supplied Sign-Seal-Chain are not evaluated by this profile block.",
  "Runtime freshness caching, sequence persistence and rollback state are not implemented here; they remain separate runtime evaluation work.",
  "An accepted pilot result establishes signature integrity and conformity to the pinned pilot checks only; it does not establish a valid certificate path, qualification or institutional EU authority.",
]);

export type AptitudeLoteTypeId = "pid" | "wallet" | "wrpac" | "wrprc" | "pub_eaa" | "registrar" | "eaa";

export interface AptitudeLoteTypeProfile {
  id: AptitudeLoteTypeId;
  label: string;
  role: string;
  loteType: string;
  statusDeterminationApproach: string;
  schemeTypeCommunityRules: string;
  /** Exact current-service type identifiers; empty when the profile defines a pattern. */
  supportedServiceTypeIdentifiers: readonly string[];
  /** Anchored regular expression for profiles whose service types follow a pattern. */
  serviceTypePattern?: string;
  serviceStatus: "absent" | "pub_eaa";
  allowedServiceStatuses: readonly string[];
  statusStartingTime: "absent" | "required";
  serviceHistory: "prohibited" | "required";
  historicalInformationPeriod: "absent" | 65535;
  serviceInformationExtensions: "prohibited" | "wallet_service_unique_identifier";
  serviceSupplyPoints: "optional" | "required";
}

const ETSI_SERVICE = "http://uri.etsi.org/19602/SvcType";
const PUB_EAA_STATUS = "http://uri.etsi.org/19602/PubEAAProvidersList/SvcStatus";

function issuanceAndRevocation(attestation: string): readonly string[] {
  return [`${ETSI_SERVICE}/${attestation}/Issuance`, `${ETSI_SERVICE}/${attestation}/Revocation`];
}

export const APTITUDE_PR135_LOTE_TYPES: readonly AptitudeLoteTypeProfile[] = Object.freeze([
  {
    id: "pid",
    label: "PID Provider",
    role: "Provider of Person Identification Data",
    loteType: "http://uri.etsi.org/19602/LoTEType/EUPIDProvidersList",
    statusDeterminationApproach: "http://uri.etsi.org/19602/PIDProvidersList/StatusDetn/EU",
    schemeTypeCommunityRules: "http://uri.etsi.org/19602/PIDProviders/schemerules/EU",
    supportedServiceTypeIdentifiers: issuanceAndRevocation("PID"),
    serviceStatus: "absent",
    allowedServiceStatuses: [],
    statusStartingTime: "absent",
    serviceHistory: "prohibited",
    historicalInformationPeriod: "absent",
    serviceInformationExtensions: "prohibited",
    serviceSupplyPoints: "optional",
  },
  {
    id: "wallet",
    label: "Wallet Provider",
    role: "Wallet Provider",
    loteType: "http://uri.etsi.org/19602/LoTEType/EUWalletProvidersList",
    statusDeterminationApproach: "http://uri.etsi.org/19602/WalletProvidersList/StatusDetn/EU",
    schemeTypeCommunityRules: "http://uri.etsi.org/19602/WalletProvidersList/schemerules/EU",
    supportedServiceTypeIdentifiers: issuanceAndRevocation("WalletSolution"),
    serviceStatus: "absent",
    allowedServiceStatuses: [],
    statusStartingTime: "absent",
    serviceHistory: "prohibited",
    historicalInformationPeriod: "absent",
    serviceInformationExtensions: "wallet_service_unique_identifier",
    serviceSupplyPoints: "optional",
  },
  {
    id: "wrpac",
    label: "WRPAC Provider",
    role: "Provider of Wallet-Relying Party Access Certificate",
    loteType: "http://uri.etsi.org/19602/LoTEType/EUWRPACProvidersList",
    statusDeterminationApproach: "http://uri.etsi.org/19602/WRPACProvidersList/StatusDetn/EU",
    schemeTypeCommunityRules: "http://uri.etsi.org/19602/WRPACProvidersList/schemerules/EU",
    supportedServiceTypeIdentifiers: issuanceAndRevocation("WRPAC"),
    serviceStatus: "absent",
    allowedServiceStatuses: [],
    statusStartingTime: "absent",
    serviceHistory: "prohibited",
    historicalInformationPeriod: "absent",
    serviceInformationExtensions: "prohibited",
    serviceSupplyPoints: "optional",
  },
  {
    id: "wrprc",
    label: "WRPRC Provider",
    role: "Provider of Wallet-Relying Party Registration Certificate",
    loteType: "http://uri.etsi.org/19602/LoTEType/EUWRPRCProvidersList",
    statusDeterminationApproach: "http://uri.etsi.org/19602/WRPRCProvidersList/StatusDetn/EU",
    schemeTypeCommunityRules: "http://uri.etsi.org/19602/WRPRCProvidersList/schemerules/EU",
    supportedServiceTypeIdentifiers: issuanceAndRevocation("WRPRC"),
    serviceStatus: "absent",
    allowedServiceStatuses: [],
    statusStartingTime: "absent",
    serviceHistory: "prohibited",
    historicalInformationPeriod: "absent",
    serviceInformationExtensions: "prohibited",
    serviceSupplyPoints: "optional",
  },
  {
    id: "pub_eaa",
    label: "PuB-EAA Provider",
    role: "Provider of Public Electronic Attestation of Attributes",
    loteType: "http://uri.etsi.org/19602/LoTEType/EUPubEAAProvidersList",
    statusDeterminationApproach: "http://uri.etsi.org/19602/PubEAAProvidersList/StatusDetn/EU",
    schemeTypeCommunityRules: "http://uri.etsi.org/19602/PubEAAProvidersList/schemerules/EU",
    supportedServiceTypeIdentifiers: issuanceAndRevocation("PubEAA"),
    serviceStatus: "pub_eaa",
    allowedServiceStatuses: [`${PUB_EAA_STATUS}/notified`, `${PUB_EAA_STATUS}/withdrawn`],
    statusStartingTime: "required",
    serviceHistory: "required",
    historicalInformationPeriod: 65535,
    serviceInformationExtensions: "prohibited",
    serviceSupplyPoints: "optional",
  },
  {
    id: "registrar",
    label: "Registrar and Register",
    role: "Registrar and Register",
    loteType: "http://uri.etsi.org/19602/LoTEType/EURegistrarsAndRegistersList",
    statusDeterminationApproach: "http://uri.etsi.org/19602/RegistrarsAndRegistersList/StatusDetn/EU",
    schemeTypeCommunityRules: "http://uri.etsi.org/19602/RegistrarsAndRegistersList/schemerules/EU",
    supportedServiceTypeIdentifiers: [`${ETSI_SERVICE}/Register`],
    serviceStatus: "absent",
    allowedServiceStatuses: [],
    statusStartingTime: "absent",
    serviceHistory: "prohibited",
    historicalInformationPeriod: "absent",
    serviceInformationExtensions: "prohibited",
    serviceSupplyPoints: "required",
  },
  {
    id: "eaa",
    label: "EAA Provider",
    role: "Provider of Electronic Attestation of Attributes",
    loteType: "http://aptitude-consortium.github.io/LoTEType/EAAProvidersList",
    statusDeterminationApproach: "http://aptitude-consortium.github.io/SvcType/EAAProviderList/StatusDetn",
    schemeTypeCommunityRules: "http://aptitude-consortium.github.io/SvcType/EAAProvider/schemerules/EU",
    supportedServiceTypeIdentifiers: [],
    serviceTypePattern: "^http://aptitude-consortium\\.github\\.io/SvcType/[A-Za-z0-9._~-]+/(?:Issuance|Revocation)$",
    serviceStatus: "absent",
    allowedServiceStatuses: [],
    statusStartingTime: "absent",
    serviceHistory: "prohibited",
    historicalInformationPeriod: "absent",
    serviceInformationExtensions: "prohibited",
    serviceSupplyPoints: "optional",
  },
]);

const APTITUDE_PR135_REPOSITORY = "https://github.com/APTITUDE-Consortium/wp2-trust-specifications";
const APTITUDE_PR135_HEAD_SHA = "1941b7f7bae424ca99fb7365ab771ef8eff367f7";

export const APTITUDE_PR135_PROFILE = Object.freeze({
  id: APTITUDE_PR135_PROFILE_ID,
  label: "APTITUDE PR #135 pinned pilot profile",
  prUrl: `${APTITUDE_PR135_REPOSITORY}/pull/135`,
  state: "open_draft" as const,
  headSha: APTITUDE_PR135_HEAD_SHA,
  /** The specification files at the pinned head revision. */
  revisionUrl: `${APTITUDE_PR135_REPOSITORY}/tree/${APTITUDE_PR135_HEAD_SHA}`,
  baseSha: "361a6705533b0b4b69cefd32e7da87c938db7fb3",
  reviewedAt: "2026-12-02",
  bootstrapAssumption: "unsigned_oja_discovery" as const,
  bootstrapDescription:
    "The OJA publication is unsigned and not independently authenticated; its fixed type-specific locations and signer certificate sets are accepted only as explicit APTITUDE pilot discovery data.",
  loTEPivots: "disabled" as const,
  standards: APTITUDE_PR135_STANDARDS,
  declaredDeviations: APTITUDE_PR135_DECLARED_DEVIATIONS,
  limitations: APTITUDE_PR135_LIMITATIONS,
  loteTypes: APTITUDE_PR135_LOTE_TYPES,
});

export function isAptitudePr135ProfileId(value: unknown): value is AptitudePr135ProfileId {
  return value === APTITUDE_PR135_PROFILE_ID;
}

export function aptitudeLoteTypeProfiles(): readonly AptitudeLoteTypeProfile[] {
  return APTITUDE_PR135_LOTE_TYPES;
}

export function aptitudeLoteTypeProfileFor(loteType: string | undefined): AptitudeLoteTypeProfile | undefined {
  return loteType === undefined ? undefined : APTITUDE_PR135_LOTE_TYPES.find((profile) => profile.loteType === loteType);
}

export function aptitudeLoteTypeProfileById(id: AptitudeLoteTypeId): AptitudeLoteTypeProfile {
  const profile = APTITUDE_PR135_LOTE_TYPES.find((candidate) => candidate.id === id);
  if (!profile) throw new Error(`Unknown APTITUDE LoTE type id ${id}.`);
  return profile;
}

export function aptitudeServiceTypeAllowed(profile: AptitudeLoteTypeProfile, serviceType: string): boolean {
  if (profile.supportedServiceTypeIdentifiers.includes(serviceType)) return true;
  return profile.serviceTypePattern !== undefined && new RegExp(profile.serviceTypePattern).test(serviceType);
}
