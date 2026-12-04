import type { ExportCheck } from "./exportModel.js";
import { findingPresentation } from "./findingPresentation.js";
import type { FindingExplanation } from "./findingPresentation.js";
import type { PrintTone } from "./pdfTheme.js";

/**
 * Presentation helpers for the human PDF. They group, order and summarise the
 * recorded checks of the shared export model; they never change a status, add
 * a finding or rewrite a recorded message. Every check record stays
 * individually identified by its stable ID.
 */

/** Records sharing one rule family, status, severity and recorded message. */
export interface CheckGroup {
  status: string;
  statusLabel: string;
  tone: PrintTone;
  severity?: string;
  /** The check ID with its numeric instance segments replaced by `*`, e.g. `ts119612.service.*.*.status`. */
  family: string;
  title: string;
  /** Standard or profile the family belongs to, when the ID names one. */
  standard?: string;
  message: string;
  entries: ExportCheck[];
  explanation: FindingExplanation;
}

export function toneOf(status: string): PrintTone {
  const info = findingPresentation.presentStatus(status);
  if (info.status === "fail" || info.status === "warn" || info.status === "pass" || info.status === "not_applicable") return info.status;
  return "unresolved";
}

const TONE_ORDER: Record<PrintTone, number> = { fail: 0, warn: 1, unresolved: 2, pass: 3, not_applicable: 4 };

export function checkFamily(id: string): string {
  return id.replace(/\.\d+(?=\.|$)/g, ".*");
}

const STANDARD_PREFIXES: Array<[RegExp, string]> = [
  [/^ts119612\./, "ETSI TS 119 612"],
  [/^ts119602\./, "ETSI TS 119 602"],
  [/^ts119615\./, "ETSI TS 119 615"],
  [/^eudi_ri\./, "EUDI RI reference profile"],
  [/^we_build\./, "WE BUILD reference profile"],
  [/^aptitude\./, "APTITUDE pilot profile"],
  [/^fcaf\./, "FCAF fixture readiness"],
  [/^negative_fixture\./, "Negative fixture scenario"],
];

const WORDS: Record<string, string> = {
  tsp: "TSP", tsl: "TSL", tl: "TL", uri: "URI", url: "URL", xsd: "XSD", xml: "XML", json: "JSON", jws: "JWS",
  jades: "JAdES", xades: "XAdES", lote: "LoTE", lotl: "LoTL", eudi: "EUDI", ri: "RI", pid: "PID", eaa: "EAA",
  qeaa: "QEAA", oja: "OJA", fcaf: "FCAF", rpac: "RPAC", id: "ID", ca: "CA", crl: "CRL", ocsp: "OCSP", ski: "SKI",
  sha256: "SHA-256", x509: "X.509", etsi: "ETSI", b: "B", t: "T", h4: "H.4", mime: "MIME", http: "HTTP",
  ts119612: "TS 119 612", ts119602: "TS 119 602", ts119615: "TS 119 615", eu: "EU", qtsp: "QTSP", oid: "OID",
};

function words(segment: string): string {
  return segment
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .split(/[_-]+/)
    .filter(Boolean)
    .map((word) => WORDS[word.toLowerCase()] ?? word.toLowerCase())
    .join(" ");
}

/** A short sentence-case title for a check family, e.g. `Service · status` or `TSP · trade name`. */
export function familyTitle(id: string): string {
  const prefix = STANDARD_PREFIXES.find(([pattern]) => pattern.test(id));
  let segments = id.split(".").filter((segment) => segment.length > 0 && !/^\d+$/.test(segment));
  if (prefix && segments.length > 1) segments = segments.slice(1);
  if (id.startsWith("we_build.") || id.startsWith("eudi_ri.")) segments = segments.filter((segment) => !/^ts119612$/.test(segment));
  const title = segments.map(words).filter(Boolean).join(" · ") || id;
  return title.charAt(0).toUpperCase() + title.slice(1);
}

export function standardOf(id: string): string | undefined {
  return STANDARD_PREFIXES.find(([pattern]) => pattern.test(id))?.[1];
}

/**
 * Group check records in first-appearance order; records stay in their
 * recorded order inside a group. Findings group by rule family, status,
 * severity and recorded message. The inventory (`byFamily: false`) also joins
 * records of different families whose status, severity and message are
 * identical, since each record is listed by its own ID.
 */
export function groupChecks(entries: readonly ExportCheck[], options: { byFamily?: boolean } = {}): CheckGroup[] {
  const byFamily = options.byFamily ?? true;
  const groups = new Map<string, CheckGroup>();
  for (const entry of entries) {
    const { check } = entry;
    const family = checkFamily(check.id);
    const key = `${check.status}\u0000${check.severity ?? ""}\u0000${byFamily ? family : ""}\u0000${check.message}`;
    const existing = groups.get(key);
    if (existing) {
      existing.entries.push(entry);
      continue;
    }
    groups.set(key, {
      status: check.status,
      statusLabel: findingPresentation.presentStatus(check.status).label,
      tone: toneOf(check.status),
      severity: check.severity,
      family,
      title: familyTitle(check.id),
      standard: standardOf(check.id),
      message: check.message,
      entries: [entry],
      explanation: entry.explanation,
    });
  }
  return [...groups.values()];
}

/** Failures, then warnings, then unresolved results; larger groups first within a status. Passes and not-applicable decisions are excluded. */
export function prioritizedGroups(groups: readonly CheckGroup[]): CheckGroup[] {
  return groups
    .filter((group) => group.tone === "fail" || group.tone === "warn" || group.tone === "unresolved")
    .map((group, order) => ({ group, order }))
    .sort((a, b) => TONE_ORDER[a.group.tone] - TONE_ORDER[b.group.tone] || b.group.entries.length - a.group.entries.length || a.order - b.order)
    .map(({ group }) => group);
}

export function compareTone(a: PrintTone, b: PrintTone): number {
  return TONE_ORDER[a] - TONE_ORDER[b];
}

function isGenericExplanation(explanation: FindingExplanation): boolean {
  return explanation.whatItTests.startsWith("The rule identified by check");
}

/**
 * The next step for a group. A failure or warning gets an action written for
 * a decided outcome; the generic "no verdict was reached" explanation is used
 * only for the unresolved statuses it was written for.
 */
export function nextAction(group: CheckGroup): string {
  if (group.tone === "unresolved") return group.explanation.action;
  if (!isGenericExplanation(group.explanation)) return group.explanation.action;
  if (group.tone === "fail") {
    return "Correct each affected element so this rule is met, republish the list, and run the inspection again to confirm.";
  }
  return "Review the non-fatal deviation and correct it where it is unintended. A warning is a decided outcome; nothing is pending.";
}

/** Why an unresolved group has no verdict, when that adds to the recorded message. */
export function missingEvidence(group: CheckGroup): string | undefined {
  if (group.tone !== "unresolved") return undefined;
  const why = group.explanation.why.trim();
  return why && why !== group.message.trim() ? why : undefined;
}

/**
 * The rule source when the explanation names one. The generic fallback
 * ("Inspector check <id> (category …)") only repeats the check family and
 * category, which the card already shows, so it is left out.
 */
export function ruleSource(group: CheckGroup): string | undefined {
  const source = group.explanation.source;
  if (/^(Inspector check|Applicability rule|Unknown status) /.test(source)) return undefined;
  return source;
}

const OBSERVATION_LIMIT = 260;
const VALUE_LIMIT = 150;
const BASE64_RUN = /[A-Za-z0-9+/]{80,}={0,2}/;

export interface ObservationField {
  label: string;
  value: string;
}

export interface Observation {
  fields: ObservationField[];
  /** Some recorded evidence was not summarised; the complete value is in the JSON export. */
  partial: boolean;
}

function label(key: string): string {
  const text = words(key).replace(/\bsha 256\b/i, "SHA-256");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function scalar(value: unknown): string | undefined {
  if (value === null) return "none";
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") {
    const text = value.replace(/\s+/g, " ").trim();
    if (text.length === 0) return "empty";
    if (text.length > VALUE_LIMIT || BASE64_RUN.test(text)) return undefined;
    return text;
  }
  return undefined;
}

/**
 * A concise, human-readable summary of a check's recorded evidence: short
 * scalar fields and short lists, such as an observed value, a violation, a
 * missing element or a signer fingerprint. Nested structures, long values and
 * certificate-like base64 are not printed; `partial` then says so, and the
 * complete value stays in the JSON export under the same check ID.
 */
export function observationOf(evidence: unknown): Observation {
  if (evidence === undefined) return { fields: [], partial: false };
  const direct = scalar(evidence);
  if (direct !== undefined) return { fields: [{ label: "Value", value: direct }], partial: false };
  if (typeof evidence !== "object" || evidence === null) return { fields: [], partial: true };
  const fields: ObservationField[] = [];
  let partial = false;
  let length = 0;
  const entries: Array<[string, unknown]> = Array.isArray(evidence) ? [["values", evidence]] : Object.entries(evidence);
  for (const [key, value] of entries) {
    let text: string | undefined;
    if (Array.isArray(value)) {
      const items = value.map(scalar);
      if (value.length === 0) text = "none";
      else if (items.every((item): item is string => item !== undefined) && items.join("; ").length <= VALUE_LIMIT * 1.5) text = items.join("; ");
    } else {
      text = scalar(value);
    }
    if (text === undefined) {
      partial = true;
      continue;
    }
    const field = { label: label(key), value: text };
    const size = field.label.length + field.value.length + 4;
    if (length + size > OBSERVATION_LIMIT && fields.length > 0) {
      partial = true;
      continue;
    }
    fields.push(field);
    length += size;
  }
  return { fields, partial };
}

export function formatFields(fields: readonly ObservationField[]): string {
  return fields.map((field) => `${field.label}: ${field.value}`).join("; ");
}

/** The observation fields every record shares, and each record's remaining fields. */
export function splitObservations(observations: readonly Observation[]): { shared: ObservationField[]; own: ObservationField[][] } {
  const same = (a: ObservationField, b: ObservationField) => a.label === b.label && a.value === b.value;
  const shared = (observations[0]?.fields ?? []).filter((field) => observations.every((observation) => observation.fields.some((other) => same(field, other))));
  return { shared, own: observations.map((observation) => observation.fields.filter((field) => !shared.some((other) => same(field, other)))) };
}
