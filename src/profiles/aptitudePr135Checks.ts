import { tryCertificateFromBase64 } from "../certs.js";
import { isRecord } from "../lotl.js";
import { parseTs119602UtcDateTime } from "../standards/ts119602Syntax.js";
import type { CheckResult } from "../types.js";
import type { AptitudeLoteTypeProfile } from "./aptitudePr135.js";
import { aptitudeServiceTypeAllowed } from "./aptitudePr135.js";

const SIX_MONTHS = 6;

export interface AptitudeLoteCheckInput {
  loTE: Record<string, unknown>;
  typeProfile: AptitudeLoteTypeProfile;
  /** OJA publication URI that supplied the signer set and fixed endpoint. */
  source: string;
  assessmentDate: Date;
  /** Caller-supplied earlier pilot LoTEs; their signatures are not verified. */
  predecessors?: readonly AptitudePilotPredecessor[];
}

export interface AptitudePilotPredecessor {
  source: string;
  loTE: Record<string, unknown>;
}

interface StatusChronology {
  issue: Date | undefined;
  sequence: unknown;
  loteType: string;
  predecessors: readonly AptitudePilotPredecessor[];
}

export function buildAptitudeLoteChecks(input: AptitudeLoteCheckInput): CheckResult[] {
  const checks: CheckResult[] = [];
  const add = (
    id: string,
    status: CheckResult["status"],
    severity: CheckResult["severity"],
    message: string,
    evidence?: unknown,
  ) => {
    checks.push({ id, category: categoryFor(id), status, severity, message, evidence });
  };
  const { loTE, typeProfile, assessmentDate } = input;
  const infoValue = loTE.ListAndSchemeInformation;
  if (!isRecord(infoValue)) {
    add("aptitude.pr135.lote.list_and_scheme_information", "fail", "critical", "The LoTE has no ListAndSchemeInformation object.");
    return checks;
  }
  const info = infoValue;

  const version = info.LoTEVersionIdentifier;
  add(
    "aptitude.pr135.lote.version_identifier",
    version === 1 ? "pass" : "fail",
    version === 1 ? "info" : "error",
    version === 1 ? "LoTEVersionIdentifier is the pilot value 1." : "LoTEVersionIdentifier is not the pilot value 1.",
    { observed: version, expected: 1 },
  );
  const sequence = info.LoTESequenceNumber;
  const sequenceValid = Number.isInteger(sequence) && Number(sequence) > 0;
  add(
    "aptitude.pr135.lote.sequence_number",
    sequenceValid ? "pass" : "fail",
    sequenceValid ? "info" : "error",
    sequenceValid ? "LoTESequenceNumber is a positive integer." : "LoTESequenceNumber is not a positive integer.",
    { observed: sequence },
  );

  const observedType = info.LoTEType;
  add(
    "aptitude.pr135.lote.type",
    observedType === typeProfile.loteType ? "pass" : "fail",
    observedType === typeProfile.loteType ? "info" : "critical",
    observedType === typeProfile.loteType
      ? `LoTEType matches the requested ${typeProfile.label} pilot type.`
      : `LoTEType does not match the requested ${typeProfile.label} pilot type.`,
    { observed: observedType, requested: typeProfile.loteType, subStatus: "LOTE_TYPE_MISMATCH" },
  );

  checkMultilingualArray(add, "aptitude.pr135.lote.scheme_operator_name", "SchemeOperatorName", info.SchemeOperatorName);
  const operatorAddress = info.SchemeOperatorAddress;
  const postal = isRecord(operatorAddress) && Array.isArray(operatorAddress.SchemeOperatorPostalAddress)
    ? operatorAddress.SchemeOperatorPostalAddress
    : [];
  const electronic = isRecord(operatorAddress) && Array.isArray(operatorAddress.SchemeOperatorElectronicAddress)
    ? operatorAddress.SchemeOperatorElectronicAddress
    : [];
  add(
    "aptitude.pr135.lote.scheme_operator_address",
    postal.length > 0 && electronic.length > 0 ? "pass" : "fail",
    postal.length > 0 && electronic.length > 0 ? "info" : "error",
    postal.length > 0 && electronic.length > 0 ? "SchemeOperatorAddress contains postal and electronic contact addresses." : "SchemeOperatorAddress is missing a required postal or electronic contact address.",
    { postalCount: postal.length, electronicCount: electronic.length },
  );
  checkMultilingualArray(add, "aptitude.pr135.lote.scheme_name", "SchemeName", info.SchemeName);
  checkMultilingualArray(add, "aptitude.pr135.lote.scheme_information_uri", "SchemeInformationURI", info.SchemeInformationURI);
  const informationUris = uriValues(info.SchemeInformationURI);
  const publicationMatches = informationUris.length === 1 && informationUris[0] === input.source;
  add(
    "aptitude.pr135.lote.publication_uri",
    publicationMatches ? "pass" : "fail",
    publicationMatches ? "info" : "critical",
    publicationMatches
      ? "SchemeInformationURI contains exactly the OJA publication URI that supplied the signer material."
      : "SchemeInformationURI is not exactly the OJA publication URI that supplied the signer material.",
    { observed: informationUris, expected: input.source, subStatus: "LOTE_LOCATION_MISMATCH" },
  );
  add(
    "aptitude.pr135.lote.status_determination_approach",
    info.StatusDeterminationApproach === typeProfile.statusDeterminationApproach ? "pass" : "fail",
    info.StatusDeterminationApproach === typeProfile.statusDeterminationApproach ? "info" : "error",
    info.StatusDeterminationApproach === typeProfile.statusDeterminationApproach
      ? "StatusDeterminationApproach matches the pilot type value."
      : "StatusDeterminationApproach does not match the pilot type value.",
    { observed: info.StatusDeterminationApproach, expected: typeProfile.statusDeterminationApproach },
  );
  const communityRules = uriValues(info.SchemeTypeCommunityRules);
  const rulesValid = communityRules.length > 0 && communityRules.every((uri) => uri === typeProfile.schemeTypeCommunityRules);
  add(
    "aptitude.pr135.lote.scheme_type_community_rules",
    rulesValid ? "pass" : "fail",
    rulesValid ? "info" : "error",
    rulesValid ? "SchemeTypeCommunityRules contains the pilot type value." : "SchemeTypeCommunityRules does not contain the pilot type value.",
    { observed: communityRules, expected: typeProfile.schemeTypeCommunityRules },
  );
  add(
    "aptitude.pr135.lote.scheme_territory",
    info.SchemeTerritory === "EU" ? "pass" : "fail",
    info.SchemeTerritory === "EU" ? "info" : "error",
    info.SchemeTerritory === "EU" ? "SchemeTerritory is EU." : "SchemeTerritory is not the pilot value EU.",
    { observed: info.SchemeTerritory, expected: "EU" },
  );
  const policyPresent = Array.isArray(info.PolicyOrLegalNotice)
    ? info.PolicyOrLegalNotice.length > 0
    : typeof info.PolicyOrLegalNotice === "string" && info.PolicyOrLegalNotice.trim().length > 0;
  add(
    "aptitude.pr135.lote.policy_or_legal_notice",
    policyPresent ? "pass" : "fail",
    policyPresent ? "info" : "error",
    policyPresent ? "PolicyOrLegalNotice is present." : "PolicyOrLegalNotice is absent or empty.",
  );

  const historicalPeriod = info.HistoricalInformationPeriod;
  const historicalValid = typeProfile.historicalInformationPeriod === 65535
    ? historicalPeriod === 65535
    : historicalPeriod === undefined;
  add(
    "aptitude.pr135.lote.historical_information_period",
    historicalValid ? "pass" : "fail",
    historicalValid ? "info" : "error",
    historicalValid
      ? typeProfile.historicalInformationPeriod === 65535
        ? "HistoricalInformationPeriod is the PuB-EAA pilot value 65535."
        : "HistoricalInformationPeriod is absent for this pilot type."
      : typeProfile.historicalInformationPeriod === 65535
        ? "HistoricalInformationPeriod is not the PuB-EAA pilot value 65535."
        : "HistoricalInformationPeriod is prohibited for this pilot type.",
    { observed: historicalPeriod, expected: typeProfile.historicalInformationPeriod },
  );

  addProhibited(add, "aptitude.pr135.lote.pointers_to_other_lote", "PointersToOtherLoTE", info.PointersToOtherLoTE, "LoTE pivots are disabled in the pilot profile.");
  addProhibited(add, "aptitude.pr135.lote.distribution_points", "DistributionPoints", info.DistributionPoints, "The fixed OJA endpoint is not repeated in the list.");
  addProhibited(add, "aptitude.pr135.lote.scheme_extensions", "SchemeExtensions", info.SchemeExtensions, "The pilot does not use scheme extensions.");

  const issue = parseTs119602UtcDateTime(info.ListIssueDateTime);
  add(
    "aptitude.pr135.dates.issue_date_time",
    issue ? "pass" : "fail",
    issue ? "info" : "error",
    issue ? "ListIssueDateTime uses the strict UTC date-time form." : "ListIssueDateTime is absent or does not use the strict UTC date-time form.",
    { observed: info.ListIssueDateTime },
  );
  const nextRaw = info.NextUpdate;
  const next = parseTs119602UtcDateTime(nextRaw);
  const nextPresent = typeof nextRaw === "string" && nextRaw.length > 0;
  add(
    "aptitude.pr135.dates.next_update",
    nextPresent && next ? "pass" : "fail",
    nextPresent && next ? "info" : "error",
    nextPresent && next ? "NextUpdate is a non-null UTC date-time." : "NextUpdate must be a non-null UTC date-time; the pilot does not publish a closed list.",
    { observed: nextRaw },
  );
  if (issue && next) {
    const afterIssue = next.getTime() > issue.getTime();
    add(
      "aptitude.pr135.dates.next_after_issue",
      afterIssue ? "pass" : "fail",
      afterIssue ? "info" : "error",
      afterIssue ? "NextUpdate is after ListIssueDateTime." : "NextUpdate is not after ListIssueDateTime.",
      { issue: issue.toISOString(), nextUpdate: next.toISOString() },
    );
    const maximum = addCalendarMonths(issue, SIX_MONTHS);
    const withinPeriod = next.getTime() <= maximum.getTime();
    add(
      "aptitude.pr135.dates.update_period",
      withinPeriod ? "pass" : "fail",
      withinPeriod ? "info" : "error",
      withinPeriod ? "The publication interval does not exceed six months." : "The publication interval exceeds the pilot maximum of six months.",
      { issue: issue.toISOString(), nextUpdate: next.toISOString(), maximum: maximum.toISOString() },
    );
    const notYetValid = issue.getTime() > assessmentDate.getTime();
    const expired = !notYetValid && next.getTime() <= assessmentDate.getTime();
    add(
      "aptitude.pr135.dates.freshness",
      notYetValid ? "fail" : expired ? "fail" : "pass",
      notYetValid || expired ? "error" : "info",
      notYetValid
        ? "ListIssueDateTime is later than the assessment time."
        : expired
          ? "NextUpdate is not later than the assessment time; the pilot list is expired."
          : "ListIssueDateTime is not later than the assessment time and NextUpdate is later.",
      {
        assessmentDate: assessmentDate.toISOString(),
        issue: issue.toISOString(),
        nextUpdate: next.toISOString(),
        subStatus: notYetValid ? "LOTE_NOT_YET_VALID" : expired ? "LOTE_EXPIRED" : undefined,
      },
    );
  } else {
    add("aptitude.pr135.dates.freshness", "not_checked", "warning", "Freshness was not checked because ListIssueDateTime or NextUpdate is absent or invalid.");
  }

  const entitiesValue = loTE.TrustedEntitiesList;
  const entitiesAbsent = entitiesValue === undefined;
  const entities = Array.isArray(entitiesValue) ? entitiesValue : [];
  if (entitiesAbsent) {
    add(
      "aptitude.pr135.lote.trusted_entities_list",
      "pass",
      "info",
      "TrustedEntitiesList is absent, which the pilot permits when no entity service is or was approved.",
      { present: false },
    );
  } else if (!Array.isArray(entitiesValue) || entities.length === 0) {
    add(
      "aptitude.pr135.lote.trusted_entities_list",
      "fail",
      "error",
      "TrustedEntitiesList is present but is not a non-empty array; an absent list, not an empty array, represents no approved services.",
      { present: true, itemCount: entities.length },
    );
  } else {
    add(
      "aptitude.pr135.lote.trusted_entities_list",
      "pass",
      "info",
      "TrustedEntitiesList is a non-empty array.",
      { present: true, itemCount: entities.length },
    );
    const chronology: StatusChronology = {
      issue,
      sequence,
      loteType: typeProfile.loteType,
      predecessors: input.predecessors ?? [],
    };
    entities.forEach((entity, entityIndex) => {
      checkEntity(add, entity, entityIndex, typeProfile, chronology);
    });
  }
  return checks;
}

function checkEntity(
  add: (id: string, status: CheckResult["status"], severity: CheckResult["severity"], message: string, evidence?: unknown) => void,
  entity: unknown,
  entityIndex: number,
  typeProfile: AptitudeLoteTypeProfile,
  chronology: StatusChronology,
): void {
  const base = `aptitude.pr135.entity.${entityIndex}`;
  if (!isRecord(entity)) {
    add(`${base}.structure`, "fail", "error", "The trusted entity is not an object.");
    return;
  }
  const information = isRecord(entity.TrustedEntityInformation) ? entity.TrustedEntityInformation : undefined;
  if (!information) {
    add(`${base}.information`, "fail", "error", "TrustedEntityInformation is absent or is not an object.");
  } else {
    checkMultilingualArray(add, `${base}.name`, "TEName", information.TEName);
    checkMultilingualArray(add, `${base}.trade_name`, "TETradeName", information.TETradeName);
    const address = isRecord(information.TEAddress) ? information.TEAddress : undefined;
    const postal = address && Array.isArray(address.TEPostalAddress) ? address.TEPostalAddress : [];
    const electronic = address && Array.isArray(address.TEElectronicAddress) ? address.TEElectronicAddress : [];
    add(
      `${base}.address`,
      postal.length > 0 && electronic.length > 0 ? "pass" : "fail",
      postal.length > 0 && electronic.length > 0 ? "info" : "error",
      postal.length > 0 && electronic.length > 0 ? "TEAddress contains postal and electronic contact addresses." : "TEAddress is missing a required postal or electronic contact address.",
      { postalCount: postal.length, electronicCount: electronic.length },
    );
    checkMultilingualArray(add, `${base}.information_uri`, "TEInformationURI", information.TEInformationURI);
    addProhibited(add, `${base}.extensions`, "TEInformationExtensions", information.TEInformationExtensions, "The pilot prohibits trusted-entity information extensions.");
  }

  const services = Array.isArray(entity.TrustedEntityServices) ? entity.TrustedEntityServices : [];
  if (services.length === 0) {
    add(`${base}.services`, "fail", "error", "TrustedEntityServices is absent or empty.");
    return;
  }
  add(`${base}.services`, "pass", "info", "TrustedEntityServices is a non-empty array.", { itemCount: services.length });
  services.forEach((service, serviceIndex) => {
    checkService(add, service, `${base}.service.${serviceIndex}`, typeProfile, chronology);
  });
}

function checkService(
  add: (id: string, status: CheckResult["status"], severity: CheckResult["severity"], message: string, evidence?: unknown) => void,
  service: unknown,
  base: string,
  typeProfile: AptitudeLoteTypeProfile,
  chronology: StatusChronology,
): void {
  if (!isRecord(service)) {
    add(`${base}.structure`, "fail", "error", "The trusted entity service is not an object.");
    return;
  }
  const information = isRecord(service.ServiceInformation) ? service.ServiceInformation : undefined;
  if (!information) {
    add(`${base}.service_information`, "fail", "error", "ServiceInformation is absent or is not an object.");
    return;
  }
  const typeIdentifier = information.ServiceTypeIdentifier;
  const typeValid = typeof typeIdentifier === "string" && aptitudeServiceTypeAllowed(typeProfile, typeIdentifier);
  add(
    `${base}.service_type_identifier`,
    typeValid ? "pass" : "fail",
    typeValid ? "info" : "error",
    typeValid ? "ServiceTypeIdentifier is allowed by the pilot type matrix." : "ServiceTypeIdentifier is not allowed by the pilot type matrix.",
    { observed: typeIdentifier, allowed: typeProfile.supportedServiceTypeIdentifiers, pattern: typeProfile.serviceTypePattern },
  );
  checkMultilingualArray(add, `${base}.service_name`, "ServiceName", information.ServiceName);

  const identity = isRecord(information.ServiceDigitalIdentity) ? information.ServiceDigitalIdentity : undefined;
  const certificates = identity && Array.isArray(identity.X509Certificates) ? identity.X509Certificates : [];
  const unparseable = certificates.flatMap((entry, index) => (
    isRecord(entry) && typeof entry.val === "string" && tryCertificateFromBase64(entry.val, "service_digital_identity") ? [] : [index]
  ));
  const identityPresent = certificates.length > 0 && unparseable.length === 0;
  add(
    `${base}.service_digital_identity`,
    identityPresent ? "pass" : "fail",
    identityPresent ? "info" : "error",
    identityPresent
      ? "Every ServiceDigitalIdentity value is a parseable DER X.509 certificate."
      : "ServiceDigitalIdentity is absent or holds a value that is not a parseable DER X.509 certificate.",
    { certificateCount: certificates.length, unparseableIndexes: unparseable },
  );

  const statusValue = information.ServiceStatus;
  const startingValue = information.StatusStartingTime;
  if (typeProfile.serviceStatus === "pub_eaa") {
    const statusValid = typeof statusValue === "string" && typeProfile.allowedServiceStatuses.includes(statusValue);
    add(
      `${base}.service_status`,
      statusValid ? "pass" : "fail",
      statusValid ? "info" : "error",
      statusValid ? "ServiceStatus is a pilot PuB-EAA status value." : "ServiceStatus is absent or is not a pilot PuB-EAA status value.",
      { observed: statusValue, allowed: typeProfile.allowedServiceStatuses },
    );
    const starting = parseTs119602UtcDateTime(startingValue);
    add(
      `${base}.status_starting_time`,
      starting ? "pass" : "fail",
      starting ? "info" : "error",
      starting ? "StatusStartingTime uses the strict UTC date-time form." : "StatusStartingTime is absent or invalid for a PuB-EAA service.",
      { observed: startingValue },
    );
    if (starting && chronology.issue) {
      const outcome = statusStartPublication(starting, chronology.issue, chronology, information);
      add(`${base}.status_starting_time_publication`, outcome.status, outcome.severity, outcome.message, outcome.evidence);
    }
    if (statusValid && statusValue === typeProfile.allowedServiceStatuses[1]) {
      add(
        `${base}.current_operational_service`,
        "not_applicable",
        "warning",
        "The current PuB-EAA service status is withdrawn; it does not supply current operational trust.",
        { operational: false, status: statusValue },
      );
    } else if (statusValid) {
      add(`${base}.current_operational_service`, "pass", "info", "The current PuB-EAA service status is notified; this check does not return a trust anchor.", { operational: true, status: statusValue });
    }
  } else {
    add(
      `${base}.service_status`,
      Object.hasOwn(information, "ServiceStatus") ? "fail" : "pass",
      Object.hasOwn(information, "ServiceStatus") ? "error" : "info",
      Object.hasOwn(information, "ServiceStatus") ? "ServiceStatus is prohibited for this pilot type." : "ServiceStatus is absent as required for this pilot type.",
      { observed: statusValue },
    );
    add(
      `${base}.status_starting_time`,
      Object.hasOwn(information, "StatusStartingTime") ? "fail" : "pass",
      Object.hasOwn(information, "StatusStartingTime") ? "error" : "info",
      Object.hasOwn(information, "StatusStartingTime") ? "StatusStartingTime is prohibited for this pilot type." : "StatusStartingTime is absent as required for this pilot type.",
      { observed: startingValue },
    );
  }

  checkServiceExtensions(add, information, base, typeProfile);
  checkServiceSupplyPoints(add, information, base, typeProfile);
  checkServiceHistory(add, service, base, typeProfile);
}

interface CheckOutcome {
  status: CheckResult["status"];
  severity: CheckResult["severity"];
  message: string;
  evidence: Record<string, unknown>;
}

type PriorServiceState =
  | { kind: "same" | "changed"; status: unknown; start: unknown }
  | { kind: "absent" };

/**
 * Pilot rule (APTITUDE PR #135 topic:291): StatusStartingTime must not precede
 * the ListIssueDateTime of the LoTE that introduces the status. A carried-over
 * status keeps its date, so only the immediately preceding pilot LoTE of the
 * same type can show whether this publication introduced it.
 */
function statusStartPublication(
  starting: Date,
  issue: Date,
  chronology: StatusChronology,
  information: Record<string, unknown>,
): CheckOutcome {
  const evidence: Record<string, unknown> = { startingTime: starting.toISOString(), issue: issue.toISOString() };
  if (starting.getTime() >= issue.getTime()) {
    return { status: "pass", severity: "info", message: "StatusStartingTime is not before the ListIssueDateTime.", evidence };
  }
  const { sequence } = chronology;
  if (sequence === 1) {
    return {
      status: "fail",
      severity: "error",
      message: "StatusStartingTime is before the ListIssueDateTime of LoTESequenceNumber 1, which introduces every status it lists.",
      evidence: { ...evidence, introducingSequence: 1 },
    };
  }
  const comparable = chronology.predecessors.filter((entry) => listInformation(entry.loTE)?.LoTEType === chronology.loteType);
  const chronologyEvidence = { ...evidence, predecessorCount: comparable.length, predecessorSignatureVerified: false };
  if (comparable.length === 0) {
    return {
      status: "not_checked",
      severity: "warning",
      message: "StatusStartingTime is before the ListIssueDateTime, but no earlier pilot LoTE of this type was supplied to show whether this publication introduced the status.",
      evidence: { ...chronologyEvidence, missingInput: "earlier pilot LoTE of the same LoTEType with the immediately preceding LoTESequenceNumber" },
    };
  }
  if (!Number.isInteger(sequence)) {
    return {
      status: "inconclusive",
      severity: "warning",
      message: "StatusStartingTime is before the ListIssueDateTime, but LoTESequenceNumber is invalid, so the immediately preceding LoTE cannot be identified.",
      evidence: { ...chronologyEvidence, missingInput: "valid current LoTESequenceNumber" },
    };
  }
  const previous = Number(sequence) - 1;
  const immediate = comparable.filter((entry) => listInformation(entry.loTE)?.LoTESequenceNumber === previous);
  if (immediate.length === 0) {
    return {
      status: "inconclusive",
      severity: "warning",
      message: `StatusStartingTime is before the ListIssueDateTime, but no supplied pilot LoTE has LoTESequenceNumber ${previous}, so the introducing publication cannot be identified.`,
      evidence: { ...chronologyEvidence, missingInput: `pilot LoTE with LoTESequenceNumber ${previous}` },
    };
  }
  const laterPredecessor = immediate.some((entry) => {
    const priorIssue = parseTs119602UtcDateTime(listInformation(entry.loTE)?.ListIssueDateTime);
    return !priorIssue || priorIssue.getTime() >= issue.getTime();
  });
  const contradiction = (message: string): CheckOutcome => ({
    status: "inconclusive",
    severity: "warning",
    message: `StatusStartingTime is before the ListIssueDateTime, but ${message}, so no introducing publication is chosen.`,
    evidence: { ...chronologyEvidence, contradictoryHistory: true, predecessorSources: immediate.map((entry) => entry.source) },
  });
  if (laterPredecessor) return contradiction("a supplied preceding pilot LoTE is not issued earlier than this one");
  const identities = certificateValues(information.ServiceDigitalIdentity);
  if (identities.length === 0) {
    return {
      status: "inconclusive",
      severity: "warning",
      message: "StatusStartingTime is before the ListIssueDateTime, but the current service has no X.509 certificate to match against the preceding pilot LoTE, so no introducing publication is chosen.",
      evidence: { ...chronologyEvidence, missingInput: "ServiceDigitalIdentity certificate of the current service", predecessorSources: immediate.map((entry) => entry.source) },
    };
  }
  const states = immediate.map((entry) => priorServiceState(entry.loTE, information.ServiceTypeIdentifier, identities, information.ServiceStatus, starting));
  if (new Set(states.map((state) => JSON.stringify(state))).size > 1) return contradiction("the supplied preceding pilot LoTEs disagree about this service");
  const state = states[0];
  const priorEvidence = {
    ...chronologyEvidence,
    priorSource: immediate[0].source,
    priorServicePresent: state.kind !== "absent",
    priorStatus: state.kind === "absent" ? null : state.status,
    priorStatusStart: state.kind === "absent" ? null : state.start,
  };
  if (state.kind === "same") {
    return {
      status: "pass",
      severity: "info",
      message: "StatusStartingTime is before the ListIssueDateTime but unchanged from the immediately preceding pilot LoTE, so this LoTE did not introduce the status; that LoTE or an earlier one did.",
      evidence: { ...priorEvidence, unchangedStatus: true },
    };
  }
  return {
    status: "fail",
    severity: "error",
    message: "This LoTE introduces a new or changed status whose StatusStartingTime is before its ListIssueDateTime.",
    evidence: { ...priorEvidence, newOrChangedStatus: true },
  };
}

function priorServiceState(
  loTE: Record<string, unknown>,
  serviceType: unknown,
  identities: readonly string[],
  status: unknown,
  starting: Date,
): PriorServiceState {
  const entities = Array.isArray(loTE.TrustedEntitiesList) ? loTE.TrustedEntitiesList : [];
  for (const entity of entities) {
    const services = isRecord(entity) && Array.isArray(entity.TrustedEntityServices) ? entity.TrustedEntityServices : [];
    for (const service of services) {
      const information = isRecord(service) && isRecord(service.ServiceInformation) ? service.ServiceInformation : undefined;
      if (!information || information.ServiceTypeIdentifier !== serviceType) continue;
      if (!certificateValues(information.ServiceDigitalIdentity).some((value) => identities.includes(value))) continue;
      const priorStart = parseTs119602UtcDateTime(information.StatusStartingTime);
      const unchanged = information.ServiceStatus === status && priorStart?.getTime() === starting.getTime();
      return { kind: unchanged ? "same" : "changed", status: information.ServiceStatus, start: information.StatusStartingTime };
    }
  }
  return { kind: "absent" };
}

function certificateValues(identity: unknown): string[] {
  const certificates = isRecord(identity) && Array.isArray(identity.X509Certificates) ? identity.X509Certificates : [];
  return certificates
    .map((entry) => (isRecord(entry) && typeof entry.val === "string" ? entry.val.replace(/\s+/g, "") : ""))
    .filter((value) => value.length > 0);
}

function listInformation(loTE: Record<string, unknown>): Record<string, unknown> | undefined {
  return isRecord(loTE.ListAndSchemeInformation) ? loTE.ListAndSchemeInformation : undefined;
}

function checkServiceExtensions(
  add: (id: string, status: CheckResult["status"], severity: CheckResult["severity"], message: string, evidence?: unknown) => void,
  information: Record<string, unknown>,
  base: string,
  typeProfile: AptitudeLoteTypeProfile,
): void {
  const extensionsValue = information.ServiceInformationExtensions;
  const extensions = Array.isArray(extensionsValue) ? extensionsValue : [];
  if (typeProfile.serviceInformationExtensions === "prohibited") {
    add(
      `${base}.service_extensions`,
      Object.hasOwn(information, "ServiceInformationExtensions") ? "fail" : "pass",
      Object.hasOwn(information, "ServiceInformationExtensions") ? "error" : "info",
      Object.hasOwn(information, "ServiceInformationExtensions")
        ? "ServiceInformationExtensions is prohibited for this pilot type."
        : "ServiceInformationExtensions is absent as required for this pilot type.",
      { observed: extensionsValue },
    );
    return;
  }
  const recognized: unknown[] = [];
  let unrecognizedCritical = false;
  for (const extension of extensions) {
    if (!isRecord(extension)) continue;
    const identifiers = Object.keys(extension).filter((key) => key !== "Critical");
    if (identifiers.length === 0 || typeof extension.Critical !== "boolean") continue;
    for (const identifier of identifiers) {
      if (identifier === "ServiceUniqueIdentifier") recognized.push(extension[identifier]);
      else if (extension.Critical === true) unrecognizedCritical = true;
    }
  }
  const uniqueIdentifier = recognized.find((value) => typeof value === "string" && /^[A-Za-z][A-Za-z0-9+.-]*:/.test(value));
  const extensionValid = extensions.length > 0 && uniqueIdentifier !== undefined && !unrecognizedCritical;
  add(
    `${base}.service_extensions`,
    extensionValid ? "pass" : "fail",
    extensionValid ? "info" : unrecognizedCritical ? "critical" : "error",
    extensionValid
      ? "ServiceInformationExtensions contains the Wallet Provider ServiceUniqueIdentifier extension without unrecognized critical extensions."
      : unrecognizedCritical
        ? "ServiceInformationExtensions contains a critical extension that the pilot profile does not recognize."
        : "ServiceInformationExtensions does not contain a usable Wallet Provider ServiceUniqueIdentifier extension.",
    { extensionCount: extensions.length, recognizedServiceUniqueIdentifier: uniqueIdentifier, unrecognizedCritical },
  );
}

function checkServiceSupplyPoints(
  add: (id: string, status: CheckResult["status"], severity: CheckResult["severity"], message: string, evidence?: unknown) => void,
  information: Record<string, unknown>,
  base: string,
  typeProfile: AptitudeLoteTypeProfile,
): void {
  if (typeProfile.serviceSupplyPoints !== "required") return;
  const supplyPoints = Array.isArray(information.ServiceSupplyPoints) ? information.ServiceSupplyPoints : [];
  const valid = supplyPoints.length > 0 && supplyPoints.every((entry) => isRecord(entry) && typeof entry.uriValue === "string" && entry.uriValue.length > 0);
  add(
    `${base}.service_supply_points`,
    valid ? "pass" : "fail",
    valid ? "info" : "error",
    valid ? "ServiceSupplyPoints contains the required machine-processable Register URI." : "The Registrar pilot type requires a non-empty ServiceSupplyPoints URI.",
    { observed: supplyPoints },
  );
}

function checkServiceHistory(
  add: (id: string, status: CheckResult["status"], severity: CheckResult["severity"], message: string, evidence?: unknown) => void,
  service: Record<string, unknown>,
  base: string,
  typeProfile: AptitudeLoteTypeProfile,
): void {
  const historyValue = service.ServiceHistory;
  if (typeProfile.serviceHistory === "prohibited") {
    add(
      `${base}.service_history`,
      Object.hasOwn(service, "ServiceHistory") ? "fail" : "pass",
      Object.hasOwn(service, "ServiceHistory") ? "error" : "info",
      Object.hasOwn(service, "ServiceHistory") ? "ServiceHistory is prohibited for this pilot type." : "ServiceHistory is absent as required for this pilot type.",
      { observed: historyValue },
    );
    return;
  }
  const history = Array.isArray(historyValue) ? historyValue : [];
  if (history.length === 0) {
    add(`${base}.service_history`, "fail", "error", "The PuB-EAA pilot type requires retained ServiceHistory in the current list.");
    return;
  }
  add(`${base}.service_history`, "pass", "info", "ServiceHistory is present for the PuB-EAA service.", { itemCount: history.length });
  history.forEach((entry, index) => {
    const historyBase = `${base}.history.${index}`;
    if (!isRecord(entry)) {
      add(`${historyBase}.structure`, "fail", "error", "The historical service instance is not an object.");
      return;
    }
    checkMultilingualArray(add, `${historyBase}.service_name`, "ServiceName", entry.ServiceName);
    const identity = isRecord(entry.ServiceDigitalIdentity) ? entry.ServiceDigitalIdentity : undefined;
    const skis = identity && Array.isArray(identity.X509SKIs) ? identity.X509SKIs : [];
    const skiValid = skis.length > 0 && skis.every((ski) => typeof ski === "string" && ski.length > 0);
    add(
      `${historyBase}.identity_ski`,
      skiValid ? "pass" : "fail",
      skiValid ? "info" : "error",
      skiValid ? "Historical ServiceDigitalIdentity identifies the service by X509SKI." : "Historical ServiceDigitalIdentity is missing a non-empty X509SKI.",
      { skiCount: skis.length },
    );
    add(
      `${historyBase}.identity_certificate`,
      identity && Object.hasOwn(identity, "X509Certificates") ? "fail" : "pass",
      identity && Object.hasOwn(identity, "X509Certificates") ? "error" : "info",
      identity && Object.hasOwn(identity, "X509Certificates")
        ? "Historical PuB-EAA ServiceDigitalIdentity must not contain X509Certificates."
        : "Historical PuB-EAA ServiceDigitalIdentity contains no historical certificate.",
    );
    const status = entry.ServiceStatus;
    add(
      `${historyBase}.service_status`,
      typeof status === "string" && typeProfile.allowedServiceStatuses.includes(status) ? "pass" : "fail",
      typeof status === "string" && typeProfile.allowedServiceStatuses.includes(status) ? "info" : "error",
      typeof status === "string" && typeProfile.allowedServiceStatuses.includes(status)
        ? "Historical ServiceStatus is a pilot PuB-EAA status value; it does not supply current operational trust."
        : "Historical ServiceStatus is absent or is not a pilot PuB-EAA status value.",
      { observed: status, operational: false },
    );
    const starting = parseTs119602UtcDateTime(entry.StatusStartingTime);
    add(
      `${historyBase}.status_starting_time`,
      starting ? "pass" : "fail",
      starting ? "info" : "error",
      starting ? "Historical StatusStartingTime uses the strict UTC date-time form." : "Historical StatusStartingTime is absent or invalid.",
      { observed: entry.StatusStartingTime },
    );
    add(
      `${historyBase}.optional_fields`,
      Object.hasOwn(entry, "ServiceTypeIdentifier") || Object.hasOwn(entry, "ServiceInformationExtensions") ? "fail" : "pass",
      Object.hasOwn(entry, "ServiceTypeIdentifier") || Object.hasOwn(entry, "ServiceInformationExtensions") ? "error" : "info",
      Object.hasOwn(entry, "ServiceTypeIdentifier") || Object.hasOwn(entry, "ServiceInformationExtensions")
        ? "A ServiceHistoryInstance must not contain ServiceTypeIdentifier or ServiceInformationExtensions."
        : "The ServiceHistoryInstance omits the prohibited optional fields.",
    );
  });
}

function checkMultilingualArray(
  add: (id: string, status: CheckResult["status"], severity: CheckResult["severity"], message: string, evidence?: unknown) => void,
  id: string,
  name: string,
  value: unknown,
): void {
  const valid = Array.isArray(value)
    && value.length > 0
    && value.every((entry) => isRecord(entry)
      && typeof entry.lang === "string"
      && entry.lang.length > 0
      && typeof (entry.value ?? entry.uriValue) === "string"
      && String(entry.value ?? entry.uriValue).length > 0);
  add(
    id,
    valid ? "pass" : "fail",
    valid ? "info" : "error",
    valid ? `${name} is a non-empty multilingual value.` : `${name} is absent or is not a non-empty multilingual value.`,
    { observed: value },
  );
}

function addProhibited(
  add: (id: string, status: CheckResult["status"], severity: CheckResult["severity"], message: string, evidence?: unknown) => void,
  id: string,
  name: string,
  value: unknown,
  reason: string,
): void {
  const present = value !== undefined;
  add(
    id,
    present ? "fail" : "pass",
    present ? "error" : "info",
    present ? `${name} is prohibited: ${reason}` : `${name} is absent as required.`,
    { observed: value },
  );
}

function uriValues(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (typeof entry === "string") return [entry];
    if (isRecord(entry) && typeof entry.uriValue === "string") return [entry.uriValue];
    return [];
  });
}

function addCalendarMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCMonth(result.getUTCMonth() + months);
  if (result.getUTCDate() < day) result.setUTCDate(0);
  return result;
}

function categoryFor(id: string): CheckResult["category"] {
  if (id.includes(".signature.")) return "signature";
  if (id.includes(".entity.") || id.includes(".service.")) return "services";
  if (id.includes(".dates.")) return "dates";
  return "profile";
}
