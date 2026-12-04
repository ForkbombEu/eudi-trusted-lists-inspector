import type { CheckResult, ContextArtifactInput } from "../types.js";
import {
  parseTs119602UtcDateTime,
  validateTs119602UtcDateTime,
} from "../standards/ts119602Syntax.js";
import { parseXml, type XmlParseResult } from "./parse.js";
import { inspectTs119612DigitalIdentity } from "./ts119612ServiceSemantics.js";

const CANONICAL_ETSI_NS = "http://uri.etsi.org/02231/v2#";
const EUDI_RI_ETSI_NS_VARIANT = "http://uri.etsi.org/19612/v2.4.1#";
const TS119612_NAMESPACES = new Set([CANONICAL_ETSI_NS, EUDI_RI_ETSI_NS_VARIANT]);

export interface Ts119612StatusState {
  status?: string;
  start?: string;
}

export interface Ts119612ServiceStatusSnapshot {
  serviceType?: string;
  /** Stable local identities used to match the same service across publications. */
  identityKeys: string[];
  current: Ts119612StatusState;
  history: Ts119612StatusState[];
}

/** What makes two publications versions of the same list, beyond TSLType and SchemeTerritory. */
export interface Ts119612ListIdentity {
  /** SchemeInformation/DistributionPoints URIs: where the list is published. */
  distributionPoints: string[];
  /** SchemeInformation/SchemeOperatorName values, whitespace-normalised. */
  operatorNames: string[];
}

export interface Ts119612StatusSnapshot {
  source: string;
  tslType?: string;
  schemeTerritory?: string;
  identity: Ts119612ListIdentity;
  sequenceNumber?: number;
  issueDateTime?: string;
  services: Ts119612ServiceStatusSnapshot[];
}

export interface Ts119612StatusChronologyContext {
  tslType?: string;
  schemeTerritory?: string;
  identity: Ts119612ListIdentity;
  sequenceNumber?: number;
  issueDateTime?: string;
  predecessors: readonly Ts119612StatusSnapshot[];
}

export interface Ts119612StatusStartAssessment {
  status: CheckResult["status"];
  severity: CheckResult["severity"];
  message: string;
  evidence: Record<string, unknown>;
}

/**
 * Extract the status states needed to decide whether a later publication
 * carries an unchanged status forward or introduces a new one (clause 5.5.5,
 * with the re-issuance transition in Annex G.3).
 */
export function extractTs119612StatusSnapshot(
  xml: string,
  source: string,
): Ts119612StatusSnapshot | undefined {
  let parsed: XmlParseResult;
  try {
    parsed = parseXml(xml);
  } catch {
    return undefined;
  }
  const document = parsed.document;
  if (!document || parsed.errors.some((error) => error.startsWith("fatal"))) return undefined;
  const root = document.documentElement;
  if (!root || (root.localName || root.nodeName.split(":").at(-1)) !== "TrustServiceStatusList") return undefined;
  const namespace = root.namespaceURI ?? undefined;
  if (!namespace || !TS119612_NAMESPACES.has(namespace)) return undefined;
  const scheme = child(root, "SchemeInformation", namespace);
  const services = descendants(root, "TSPService", namespace)
    .map((service) => child(service, "ServiceInformation", namespace))
    .filter((information): information is Element => Boolean(information))
    .map((information) => extractServiceStatusSnapshot(information, namespace));
  const sequenceText = value(child(scheme, "TSLSequenceNumber", namespace));
  return {
    source,
    tslType: value(child(scheme, "TSLType", namespace)),
    schemeTerritory: value(child(scheme, "SchemeTerritory", namespace)),
    identity: extractTs119612ListIdentity(scheme),
    sequenceNumber: sequenceText && /^[0-9]+$/.test(sequenceText) && Number.isSafeInteger(Number(sequenceText))
      ? Number(sequenceText)
      : undefined,
    issueDateTime: value(child(scheme, "ListIssueDateTime", namespace)),
    services,
  };
}

/** Extract predecessor snapshots from the supplied context without fetching anything. */
export function extractTs119612StatusSnapshots(
  artifacts: readonly ContextArtifactInput[],
): Ts119612StatusSnapshot[] {
  return artifacts
    .map((artifact, index) => extractTs119612StatusSnapshot(
      artifact.content,
      artifact.source ?? `prior-artifact-${index + 1}`,
    ))
    .filter((snapshot): snapshot is Ts119612StatusSnapshot => Boolean(snapshot));
}

/**
 * Several lists can share a TSLType and SchemeTerritory (for example an EAA and
 * a QEAA list of one operator). A shared DistributionPoints URI identifies the
 * same list; without DistributionPoints on both sides, the SchemeOperatorName
 * must match.
 */
export function extractTs119612ListIdentity(scheme: Element | undefined): Ts119612ListIdentity {
  const entries = (name: string) => (scheme ? directChildren(scheme) : [])
    .filter((element) => (element.localName || element.nodeName.split(":").at(-1)) === name)
    .flatMap(directChildren)
    .map((element) => (element.textContent ?? "").replace(/\s+/g, " ").trim())
    .filter((text) => text.length > 0);
  return { distributionPoints: entries("DistributionPoints"), operatorNames: entries("SchemeOperatorName") };
}

/** Snapshot one current ServiceInformation for matching against predecessors. */
export function extractServiceStatusSnapshot(
  information: Element,
  namespace = information.namespaceURI ?? CANONICAL_ETSI_NS,
): Ts119612ServiceStatusSnapshot {
  const service = information.parentNode as Element | null;
  const identityElement = child(information, "ServiceDigitalIdentity", namespace);
  const identity = inspectTs119612DigitalIdentity(identityElement ?? undefined, namespace);
  const otherIdentifiers = identityElement
    ? descendants(identityElement, "Other", namespace).map(value).filter((entry): entry is string => Boolean(entry))
    : [];
  const history = service && service.nodeType === 1
    ? child(service, "ServiceHistory", namespace)
    : undefined;
  const certificateIdentityKeys = identity.certificates.flatMap((certificate) => [
    `key:${certificate.publicKeySha256}`,
    ...(certificate.subjectKeyIdentifier ? [`ski:${certificate.subjectKeyIdentifier}`] : []),
    `subject:${normalizedDn(certificate.subject)}`,
  ]);
  return {
    serviceType: value(child(information, "ServiceTypeIdentifier", namespace)),
    identityKeys: [...new Set([
      ...certificateIdentityKeys,
      ...identity.keyHashes.map((hash) => `key:${hash}`),
      ...identity.skis.map((ski) => `ski:${ski}`),
      ...otherIdentifiers.map((identifier) => `other:${identifier}`),
      ...identity.subjects.map((subject) => `subject:${normalizedDn(subject)}`),
    ])],
    current: {
      status: value(child(information, "ServiceStatus", namespace)),
      start: value(child(information, "StatusStartingTime", namespace)),
    },
    history: history
      ? descendants(history, "ServiceHistoryInstance", namespace).map((instance) => ({
        status: value(child(instance, "ServiceStatus", namespace)),
        start: value(child(instance, "StatusStartingTime", namespace)),
      }))
      : [],
  };
}

/**
 * Decide the current-status starting-time finding.
 *
 * ETSI TS 119 612 V2.4.1 clause 5.5.5 prohibits setting the date of the *new*
 * current status before the re-issuance date. An unchanged status carried into
 * a later publication keeps its original effective date (Annex G.3 moves a
 * predecessor current state into history only when the status changes), so the
 * comparison is meaningful only when predecessor evidence identifies which
 * publication introduced the current status.
 */
export function assessTs119612StatusStart(input: {
  value?: string;
  context: Ts119612StatusChronologyContext;
  service: Ts119612ServiceStatusSnapshot;
}): Ts119612StatusStartAssessment {
  const { value, context, service } = input;
  const baseEvidence: Record<string, unknown> = {
    value: value ?? null,
    listIssueDateTime: context.issueDateTime ?? null,
    signingTimeConsistencyChecked: false,
    statusTransitionHistoryChecked: false,
  };
  if (!value) {
    return {
      status: "fail",
      severity: "error",
      message: "StatusStartingTime is mandatory and absent from the current ServiceInformation.",
      evidence: baseEvidence,
    };
  }
  if (validateTs119602UtcDateTime(value).outcome !== "valid") {
    return {
      status: "fail",
      severity: "error",
      message: "StatusStartingTime shall use strict UTC date-time syntax (clause 5.1.3).",
      evidence: { ...baseEvidence, localSyntaxValid: false },
    };
  }
  const starting = parseTs119602UtcDateTime(value);
  const issue = parseTs119602UtcDateTime(context.issueDateTime);
  if (!starting || !issue) {
    return {
      status: "not_checked",
      severity: "warning",
      message: "ListIssueDateTime is missing or malformed, so the status starting time cannot be compared with the issuing publication.",
      evidence: { ...baseEvidence, missingInput: "valid current ListIssueDateTime (clause 5.3.14)" },
    };
  }
  if (starting.getTime() > issue.getTime()) {
    return {
      status: "inconclusive",
      severity: "warning",
      message: "StatusStartingTime is later than ListIssueDateTime. Clause 5.5.5 describes the time at which the current status became effective and does not explicitly resolve scheduled future effective dates, so no chronology verdict is issued.",
      evidence: {
        ...baseEvidence,
        localSyntaxValid: true,
        futureEffectiveDate: true,
        interpretationAmbiguity: "future current-status effective date",
      },
    };
  }
  if (starting.getTime() === issue.getTime()) {
    return {
      status: "pass",
      severity: "info",
      message: "StatusStartingTime uses strict UTC syntax and equals ListIssueDateTime; no retroactive introduction is asserted.",
      evidence: { ...baseEvidence, localSyntaxValid: true, predecessorRelation: "not_required" },
    };
  }

  const { identity } = context;
  const comparable = context.predecessors.filter((entry) => (
    entry.tslType === context.tslType
    && entry.schemeTerritory === context.schemeTerritory
    && (entry.identity.distributionPoints.length > 0 && identity.distributionPoints.length > 0
      ? entry.identity.distributionPoints.some((uri) => identity.distributionPoints.includes(uri))
      : entry.identity.operatorNames.some((name) => identity.operatorNames.includes(name)))
  ));
  const chronologyEvidence: Record<string, unknown> = {
    ...baseEvidence,
    localSyntaxValid: true,
    predecessorCount: context.predecessors.length,
    comparablePredecessorCount: comparable.length,
  };
  if (comparable.length === 0) {
    return {
      status: "not_checked",
      severity: "warning",
      message: "StatusStartingTime predates ListIssueDateTime, but no earlier version of this list was supplied to establish whether this list introduced the status.",
      evidence: {
        ...chronologyEvidence,
        missingInput: "prior version of this TS 119 612 TL (same TSLType and SchemeTerritory, and a shared DistributionPoints URI or the same SchemeOperatorName)",
      },
    };
  }

  const contradiction = contradictoryHistory(comparable, context, service);
  if (contradiction) {
    return {
      status: "inconclusive",
      severity: "warning",
      message: `StatusStartingTime predates ListIssueDateTime, but supplied predecessor evidence contradicts itself or the current sequence/issue chronology: ${contradiction}`,
      evidence: {
        ...chronologyEvidence,
        statusTransitionHistoryChecked: true,
        contradictoryHistory: true,
        contradiction,
      },
    };
  }

  if (service.identityKeys.length === 0) {
    return {
      status: "not_checked",
      severity: "warning",
      message: "The current ServiceDigitalIdentity has no locally comparable key, SKI, subject or Other identifier, so predecessor service states cannot be matched safely.",
      evidence: {
        ...chronologyEvidence,
        missingInput: "comparable current ServiceDigitalIdentity representation",
      },
    };
  }

  if (!Number.isInteger(context.sequenceNumber)) {
    const latest = latestBefore(comparable, issue);
    const relation = latest ? matchedState(latest, service) : undefined;
    const laterState = laterHistoryState(service);
    if (relation && relation.kind === "same" && !laterState) {
      return unchangedResult(chronologyEvidence, relation, "latest_supplied");
    }
    return {
      status: "inconclusive",
      severity: "warning",
      message: relation?.kind === "same"
        ? `StatusStartingTime matches the latest supplied predecessor, but this list's own ServiceHistory does not exclude an intermediate state: ${laterState}`
        : "StatusStartingTime predates ListIssueDateTime, but the supplied predecessor sequence is missing, so the publication that introduced the current status cannot be identified.",
      evidence: {
        ...chronologyEvidence,
        statusTransitionHistoryChecked: true,
        missingInput: "current TSLSequenceNumber and an immediately preceding comparable TL",
        ...(laterState ? { inListHistory: service.history } : {}),
      },
    };
  }

  const immediate = comparable.filter((entry) => entry.sequenceNumber === context.sequenceNumber! - 1);
  if (immediate.length === 0) {
    const earlier = latestEarlierSequence(comparable, context.sequenceNumber!);
    const relation = earlier ? matchedState(earlier, service) : undefined;
    const laterState = laterHistoryState(service);
    if (relation && relation.kind === "same" && !laterState) {
      return unchangedResult(chronologyEvidence, relation, "earlier_predecessor");
    }
    return {
      status: "inconclusive",
      severity: "warning",
      message: relation?.kind === "same"
        ? `StatusStartingTime matches an earlier supplied version of this list, but this list's own ServiceHistory does not exclude an intermediate state: ${laterState}`
        : "StatusStartingTime predates ListIssueDateTime, but no supplied comparable predecessor has the immediately preceding TSLSequenceNumber, so this list's introduction of the status cannot be established.",
      evidence: {
        ...chronologyEvidence,
        statusTransitionHistoryChecked: true,
        missingInput: `comparable TL with TSLSequenceNumber ${context.sequenceNumber! - 1}`,
        ...(laterState ? { inListHistory: service.history } : {}),
      },
    };
  }

  const states = immediate.map((entry) => matchedState(entry, service));
  if (new Set(states.map(stateSignature)).size > 1) {
    return {
      status: "inconclusive",
      severity: "warning",
      message: "StatusStartingTime predates ListIssueDateTime, but supplied immediate-predecessor instances disagree about this service state.",
      evidence: {
        ...chronologyEvidence,
        statusTransitionHistoryChecked: true,
        contradictoryHistory: true,
        predecessorStates: states.map((entry) => ({
          source: entry.snapshot.source,
          match: entry.kind,
          priorStatus: entry.state.status ?? null,
          priorStatusStart: entry.state.start ?? null,
        })),
      },
    };
  }
  const state = states[0];
  if (state.kind === "same") {
    return unchangedResult(chronologyEvidence, state, "immediate_predecessor");
  }
  if (state.kind === "unmatched_identity") {
    return {
      status: "inconclusive",
      severity: "warning",
      message: "StatusStartingTime predates ListIssueDateTime, but the immediate predecessor contains the same service type without a comparable identity representation.",
      evidence: {
        ...chronologyEvidence,
        statusTransitionHistoryChecked: true,
        missingInput: "comparable predecessor ServiceDigitalIdentity representation",
      },
    };
  }
  const corroboration = historyCorroboration(state, service);
  if (corroboration.contradiction) {
    return {
      status: "inconclusive",
      severity: "warning",
      message: `StatusStartingTime predates ListIssueDateTime and the immediate predecessor shows a different state, but this list's own ServiceHistory contradicts that predecessor: ${corroboration.contradiction}`,
      evidence: {
        ...chronologyEvidence,
        statusTransitionHistoryChecked: true,
        contradictoryHistory: true,
        contradiction: corroboration.contradiction,
        predecessorRelation: "immediate_predecessor",
        priorStatus: state.state.status ?? null,
        priorStatusStart: state.state.start ?? null,
        priorSource: state.snapshot.source,
        inListHistory: service.history,
      },
    };
  }
  return {
    status: "fail",
    severity: "error",
    message: "This publication introduces a new or changed current service status whose StatusStartingTime predates ListIssueDateTime; ETSI TS 119 612 clause 5.5.5 prohibits setting the date of a new current status before the list's re-issuance.",
    evidence: {
      ...chronologyEvidence,
      statusTransitionHistoryChecked: true,
      predecessorRelation: "immediate_predecessor",
      newOrChangedStatus: true,
      priorStatus: state.state.status ?? null,
      priorStatusStart: state.state.start ?? null,
      priorSource: state.snapshot.source,
      priorServicePresent: state.kind === "changed",
      historyCorroboratesChange: corroboration.corroborated,
    },
  };
}

/**
 * Annex G.3: when a status changes, the previous current state moves into the
 * service's ServiceHistory. A changed predecessor state should therefore
 * appear in this list's own history, and a service absent from the immediate
 * predecessor should carry no earlier recorded states.
 */
function historyCorroboration(
  state: Extract<MatchedState, { kind: "changed" | "absent" }>,
  service: Ts119612ServiceStatusSnapshot,
): { corroborated: boolean; contradiction?: string } {
  if (state.kind === "absent") {
    return service.history.length > 0
      ? { corroborated: false, contradiction: `the service is absent from the immediate predecessor, yet its ServiceHistory records ${service.history.length} earlier state(s), so it may have been carried from another list` }
      : { corroborated: true };
  }
  if (service.history.length === 0) return { corroborated: false };
  const recorded = service.history.some((entry) => entry.status === state.state.status && entry.start === state.state.start);
  return recorded
    ? { corroborated: true }
    : { corroborated: false, contradiction: "the predecessor's current status and StatusStartingTime are not among this service's ServiceHistory instances" };
}

type MatchedState =
  | { kind: "same"; snapshot: Ts119612StatusSnapshot; state: Ts119612StatusState }
  | { kind: "changed"; snapshot: Ts119612StatusSnapshot; state: Ts119612StatusState }
  | { kind: "absent"; snapshot: Ts119612StatusSnapshot; state: Ts119612StatusState }
  | { kind: "unmatched_identity"; snapshot: Ts119612StatusSnapshot; state: Ts119612StatusState };

function matchedState(
  snapshot: Ts119612StatusSnapshot,
  current: Ts119612ServiceStatusSnapshot,
): MatchedState {
  const sameType = snapshot.services.filter((entry) => entry.serviceType === current.serviceType);
  const match = sameType.find((entry) => (
    entry.identityKeys.length > 0
    && current.identityKeys.length > 0
    && entry.identityKeys.some((key) => current.identityKeys.includes(key))
  ));
  if (!match) {
    // No same-type service at all is a newly appearing service; an
    // identity-less same-type entry leaves the predecessor state unknown.
    return {
      kind: sameType.every((entry) => entry.identityKeys.length > 0) ? "absent" : "unmatched_identity",
      snapshot,
      state: {},
    };
  }
  const unchanged = match.current.status === current.current.status
    && match.current.start === current.current.start;
  return { kind: unchanged ? "same" : "changed", snapshot, state: match.current };
}

function contradictoryHistory(
  comparable: readonly Ts119612StatusSnapshot[],
  context: Ts119612StatusChronologyContext,
  service: Ts119612ServiceStatusSnapshot,
): string | undefined {
  const issue = parseTs119602UtcDateTime(context.issueDateTime);
  if (issue && comparable.some((entry) => {
    const priorIssue = parseTs119602UtcDateTime(entry.issueDateTime);
    return priorIssue !== undefined && priorIssue.getTime() >= issue.getTime();
  })) {
    return "a comparable predecessor is not earlier than the current ListIssueDateTime";
  }
  if (Number.isInteger(context.sequenceNumber) && comparable.some((entry) => (
    entry.sequenceNumber !== undefined && entry.sequenceNumber >= context.sequenceNumber!
  ))) {
    return "a comparable predecessor sequence is not earlier than the current TSLSequenceNumber";
  }
  const bySequence = new Map<number, Ts119612StatusSnapshot[]>();
  comparable.forEach((entry) => {
    if (entry.sequenceNumber === undefined) return;
    bySequence.set(entry.sequenceNumber, [...(bySequence.get(entry.sequenceNumber) ?? []), entry]);
  });
  for (const group of bySequence.values()) {
    if (group.length < 2) continue;
    const signatures = new Set(group.map((entry) => stateSignature(matchedState(entry, service))));
    if (signatures.size > 1) {
      return `multiple supplied instances with the same sequence number disagree about this service state`;
    }
  }
  return undefined;
}

function unchangedResult(
  evidence: Record<string, unknown>,
  state: Extract<MatchedState, { kind: "same" }>,
  relation: "immediate_predecessor" | "earlier_predecessor" | "latest_supplied",
): Ts119612StatusStartAssessment {
  return {
    status: "pass",
    severity: "info",
    message: relation === "immediate_predecessor"
      ? "StatusStartingTime predates ListIssueDateTime but is unchanged from the immediately preceding comparable TL, so this publication did not introduce a new current status; clause 5.5.5's restriction applies to a new status."
      : relation === "earlier_predecessor"
        ? "StatusStartingTime predates ListIssueDateTime but is unchanged from an earlier supplied version of this TL, and this list's own ServiceHistory records no later state, so the status was not introduced by this publication (clause 5.5.5, Annex G.3)."
        : "StatusStartingTime predates ListIssueDateTime but matches the latest supplied comparable predecessor, and this list's own ServiceHistory records no later state; supplied evidence is consistent with an unchanged carried-over status.",
    evidence: {
      ...evidence,
      statusTransitionHistoryChecked: true,
      predecessorRelation: relation,
      unchangedStatus: true,
      priorStatus: state.state.status ?? null,
      priorStatusStart: state.state.start ?? null,
      priorSource: state.snapshot.source,
      ...(relation === "immediate_predecessor" ? {} : { priorSequenceNumber: state.snapshot.sequenceNumber ?? null, inListHistoryChecked: true }),
    },
  };
}

/**
 * A status that changed and later returned would leave its intermediate state
 * in ServiceHistory (Annex G.3) with an effective date after the carried-over
 * one. Name the first history instance that does not provably predate the
 * current StatusStartingTime.
 */
function laterHistoryState(service: Ts119612ServiceStatusSnapshot): string | undefined {
  const current = parseTs119602UtcDateTime(service.current.start);
  if (!current) return "the current StatusStartingTime is not a comparable UTC date-time";
  const index = service.history.findIndex((entry) => {
    const start = parseTs119602UtcDateTime(entry.start);
    return !start || start.getTime() >= current.getTime();
  });
  if (index < 0) return undefined;
  const entry = service.history[index];
  return `ServiceHistoryInstance ${index + 1} (${entry.status ?? "no status"} at ${entry.start ?? "no StatusStartingTime"}) does not predate the current StatusStartingTime`;
}

/** The comparable versions with the highest TSLSequenceNumber below the current one. */
function latestEarlierSequence(
  comparable: readonly Ts119612StatusSnapshot[],
  sequence: number,
): Ts119612StatusSnapshot | undefined {
  return comparable
    .filter((entry) => entry.sequenceNumber !== undefined && entry.sequenceNumber < sequence)
    .sort((left, right) => right.sequenceNumber! - left.sequenceNumber!)[0];
}

function latestBefore(
  comparable: readonly Ts119612StatusSnapshot[],
  issue: Date,
): Ts119612StatusSnapshot | undefined {
  return comparable
    .filter((entry) => {
      const priorIssue = parseTs119602UtcDateTime(entry.issueDateTime);
      return priorIssue !== undefined && priorIssue.getTime() < issue.getTime();
    })
    .sort((left, right) => (
      parseTs119602UtcDateTime(right.issueDateTime)!.getTime()
      - parseTs119602UtcDateTime(left.issueDateTime)!.getTime()
    ))[0];
}

function stateSignature(state: MatchedState): string {
  return `${state.kind}\0${state.state.status ?? ""}\0${state.state.start ?? ""}`;
}

function child(parent: Element | undefined, name: string, namespace: string): Element | undefined {
  return parent
    ? directChildren(parent).find((element) => (
      element.namespaceURI === namespace
      && (element.localName || element.nodeName.split(":").at(-1)) === name
    ))
    : undefined;
}

function descendants(parent: Element | undefined, name: string, namespace: string): Element[] {
  return parent ? Array.from(parent.getElementsByTagNameNS(namespace, name)) : [];
}

function directChildren(parent: Node): Element[] {
  return Array.from(parent.childNodes).filter((node): node is Element => node.nodeType === 1);
}

function value(element: Element | undefined): string | undefined {
  const result = element?.textContent?.trim();
  return result || undefined;
}

function normalizedDn(dn: string): string {
  return dn
    .split(/\n|,(?=[A-Za-z][A-Za-z0-9.]*=)/)
    .flatMap((part) => {
      const match = /^\s*([^=]+)=(.*)\s*$/.exec(part);
      return match
        ? [`${match[1].trim().toUpperCase()}=${match[2].normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en")}`]
        : [];
    })
    .sort()
    .join(",");
}
