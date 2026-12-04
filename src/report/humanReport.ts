import { describeCheck, familyOf, humanizeText, INVENTORY_AREAS, sentence, serviceReference, WORD_CASE } from "./checkCatalogue.js";
import type { CheckDescription, InventoryArea, RuleBasis, SubjectRef } from "./checkCatalogue.js";
import type { ExportArtifact, ExportAxisBlock, ExportCheck, ExportCounts, ExportModel } from "./exportModel.js";
import { findingPresentation } from "./findingPresentation.js";
import { formatDate, formatDateTime, isHttpUrl, plainText } from "./humanText.js";

/**
 * The human report plan shared by the PDF and Markdown renderers. It turns
 * the export model into readable, object-first content: a summary, one
 * chapter per assessed list with its findings, complete inventory and
 * assessment details, run-level test-input readiness, limitations and a
 * glossary. It changes no status, count or recorded message, and every check
 * record of the model belongs to exactly one inventory row. Inspector check,
 * artifact and evidence IDs, hashes and build metadata stay in the JSON
 * export and in this plan's internal keys; they are not report text.
 */

export type Tone = "fail" | "warn" | "pass" | "not_applicable" | "unresolved";

/** A saved run the report belongs to; only an actual associated run is linked. */
export interface RunLink {
  id: string;
  url: string;
}

export interface HumanReportOptions {
  run?: RunLink;
}

export interface Fact {
  label: string;
  /** Plain text; an exact HTTP(S) URL in it is rendered as a link. */
  value: string;
  /** A date or similar data value, set in the brand data style (tabular figures). */
  data?: boolean;
}

/** Records of one check with one status and recorded message: genuinely equivalent records. */
export interface HumanRow {
  /** Internal anchor key; never printed. */
  key: string;
  title: string;
  status: string;
  statusLabel: string;
  tone: Tone;
  message: string;
  area: InventoryArea;
  /** Affected list elements, in recorded order; empty for list-level checks. */
  affected: string[];
  /** "69 services", "1 record". */
  multiplicity: string;
  /** The underlying records (internal membership, used for completeness). */
  entries: ExportCheck[];
}

export interface HumanFinding extends HumanRow {
  severity?: string;
  /** Observations every record shares. */
  observations: string[];
  /** Records with their own observations; records with identical observations share one line. */
  records: Array<{ subjects: string[]; text: string }>;
  /** Every affected element appears in `records`, so the affected list need not be repeated. */
  affectedListedBelow: boolean;
  missing?: string;
  action: string;
  basis?: RuleBasis;
  limitation?: string;
}

export interface HumanInventorySection {
  title: string;
  rows: HumanRow[];
}

export interface HumanCertificate {
  role: string;
  subject: string;
  issuer: string;
  validity: string;
}

export interface HumanResultBlock {
  key: string;
  title: string;
  statement: string;
  status: string;
  facts: Fact[];
  limitations: string[];
  findings: HumanFinding[];
  inventory: HumanRow[];
}

export interface HumanObject {
  key: string;
  label: string;
  name: string;
  heading: string;
  /** The exact source URL, when the source is an HTTP(S) URL. */
  url?: string;
  source: string;
  tone: Tone;
  counts: ExportCounts;
  summary: string;
  findings: HumanFinding[];
  inventory: HumanInventorySection[];
  details: {
    facts: Fact[];
    namesNote?: string;
    certificates: HumanCertificate[];
    parent?: Fact[];
    results: HumanResultBlock[];
    limitations: string[];
  };
}

export interface HumanProblem {
  /** Anchor key of the first finding it summarises. */
  target: string;
  title: string;
  statusLabel: string;
  tone: Tone;
  message: string;
  records: number;
  objects: Array<{ key: string; label: string }>;
}

export interface HumanReadinessTable {
  key: string;
  title: string;
  intro: string[];
  columns: [string, string, string];
  rows: Array<{ row: HumanRow; result: string; needed: string }>;
}

export interface HumanReport {
  eyebrow: string;
  title: string;
  subtitle: string;
  nameBasis: string;
  /** The assessed list's (or the run input's) exact URL. */
  subjectUrl?: string;
  run?: RunLink;
  runNote: string;
  facts: Fact[];
  counts: ExportCounts;
  statusNotes: string[];
  objects: HumanObject[];
  problems: { intro: string; items: HumanProblem[] };
  readiness: HumanReadinessTable[];
  limitations: string[];
  glossary: Array<{ term: string; definition: string }>;
  software: string;
  assessed: string;
}

const TONE_ORDER: Record<Tone, number> = { fail: 0, warn: 1, unresolved: 2, pass: 3, not_applicable: 4 };

export function toneOf(status: string): Tone {
  const info = findingPresentation.presentStatus(status);
  if (info.status === "fail" || info.status === "warn" || info.status === "pass" || info.status === "not_applicable") return info.status;
  return "unresolved";
}

export function buildHumanReport(model: ExportModel, options: HumanReportOptions = {}): HumanReport {
  const objects = model.artifacts.map((artifact) => buildObject(model, artifact));
  const readiness = model.fixtureGroups.map((group, index) => readinessTable(group.kind, group.checks, index));
  const scopeLabel = model.scope.kind === "full" ? "Full analysis" : model.scope.kind === "artifact" ? "Standalone list" : model.scope.role === "index" ? "Index/root list report" : "Single-list report";
  const subjectUrl = model.scope.kind === "full" ? model.input.source : model.artifacts[0]?.source;
  const report: HumanReport = {
    eyebrow: `Trust Inspector · ${scopeLabel}`,
    title: plainText(model.scope.identity.name),
    subtitle: subtitleOf(model),
    nameBasis: `Name: ${model.scope.identity.basisLabel}.`,
    subjectUrl: isHttpUrl(subjectUrl) ? subjectUrl : undefined,
    run: options.run,
    runNote: options.run
      ? "Open this saved run to download the complete JSON evidence."
      : "No saved run is associated with this export. The complete technical evidence is in the JSON export of the same scope.",
    facts: coverFacts(model),
    counts: model.counts,
    statusNotes: statusNotes(model),
    objects,
    problems: mainProblems(objects),
    readiness,
    limitations: reportLimitations(model),
    glossary: [],
    software: `Trust Inspector ${model.tool.version}`,
    assessed: formatDateTime(model.assessmentTime),
  };
  report.glossary = glossaryFor(report);
  return report;
}

/* ------------------------------------------------------------------ */
/* Summary                                                             */
/* ------------------------------------------------------------------ */

function subtitleOf(model: ExportModel): string {
  if (model.scope.kind === "full") {
    const children = model.artifacts.filter((artifact) => artifact.role === "child");
    const failed = children.filter((artifact) => artifact.fetch.attempted && !artifact.fetch.ok).length;
    const index = model.artifacts.some((artifact) => artifact.role === "index") ? "the index/root list and " : "";
    return `Assessment of ${index}${children.length} pointed list${children.length === 1 ? "" : "s"}${failed > 0 ? `, ${failed} of which could not be retrieved` : ""}.`;
  }
  if (model.scope.kind === "artifact") return "One list assessed on its own, without a parent List of Trusted Lists.";
  if (model.scope.role === "index") return "The index/root list of this run. Only its own assessment is reported.";
  const parent = model.parentContext?.lotl.schemeName;
  return `A list pointed to by ${parent ? plainText(parent) : "the run's List of Trusted Lists"}. Only this list's own assessment is reported; it inherits no trust from its parent.`;
}

function coverFacts(model: ExportModel): Fact[] {
  const facts: Fact[] = [];
  if (model.scope.kind !== "full") {
    const artifact = model.artifacts[0];
    if (artifact) facts.push({ label: "Assessed list", value: `${objectLabel(artifact)} · ${artifact.source}` });
  }
  if (model.scope.kind !== "artifact") {
    const parent = model.parentContext?.lotl.schemeName ?? (model.scope.kind === "full" ? model.scope.identity.name : undefined);
    facts.push({ label: model.scope.kind === "full" ? "Run input" : "Run input (parent list)", value: `${parent ? `${plainText(parent)} · ` : ""}${model.input.source}` });
  }
  if (model.scope.kind === "full") facts.push({ label: "Lists in this report", value: `${model.artifacts.length} (the index/root list and every pointed list, including any that could not be retrieved)` });
  facts.push({ label: "Assessed", value: formatDateTime(model.assessmentTime), data: true });
  facts.push({ label: "Standards applied", value: appliedSummary(model) });
  facts.push({ label: "Profile", value: profileSummary(model) });
  facts.push({ label: "Software", value: `Trust Inspector ${model.tool.version}` });
  return facts;
}

function appliedSummary(model: ExportModel): string {
  const counts = new Map<string, number>();
  for (const artifact of model.artifacts) {
    for (const standard of artifact.appliedStandards) {
      const name = `${standard.standard} V${standard.version}`;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  if (counts.size === 0) return "No standard applied to the lists in this scope.";
  const total = model.artifacts.length;
  return [...counts.entries()].map(([name, count]) => (total > 1 ? `${name} (${count} of ${total} lists)` : name)).join("; ");
}

function profileSummary(model: ExportModel): string {
  const profiles = [...new Set(model.artifacts.map((artifact) => artifact.verdicts.aptitudeProfile?.profileId).filter(Boolean))];
  if (profiles.length === 0) return "No pilot profile selected; strict ETSI checks and the WE BUILD and EUDI reference-profile checks only.";
  return "APTITUDE pilot profile (draft PR #135), explicitly selected. It is reported separately in each list's assessment details, does not change the strict counts and is not an official EU qualification.";
}

function statusNotes(model: ExportModel): string[] {
  const unresolved = model.counts.statuses.filter((status) => status.unresolved && status.count > 0).map((status) => `${status.label.toLowerCase()} ${status.count}`);
  return [
    "These are individual check records, not independent defects: one problem in a list can affect several records.",
    `Unresolved means the Inspector reached no verdict: the check was not checked, inconclusive or unsupported${unresolved.length > 0 ? ` (${unresolved.join(", ")})` : ""}. Not applicable is a completed decision that a rule does not apply; it is not unfinished work.`,
    ...(model.fixtureGroups.length > 0 ? ["The counts include the run-level test-input readiness entries; readiness is not a test execution."] : []),
    ...(model.axes.length > 0 ? ["Separately reported results (the pilot profile, its trust context, TS 119 615 consumption and runtime evidence) are not included in these counts."] : []),
  ];
}

function reportLimitations(model: ExportModel): string[] {
  const own = new Set(model.artifacts.flatMap((artifact) => [...artifact.limitations, ...artifact.axisBlocks.flatMap((block) => block.limitations)]));
  const failed = model.artifacts.filter((artifact) => artifact.fetch.attempted && !artifact.fetch.ok);
  return [
    ...model.limitations.filter((limitation) => !own.has(limitation)).map(humanizeText),
    ...(failed.length > 0
      ? [`${failed.length} list${failed.length === 1 ? "" : "s"} could not be retrieved (${failed.map(objectLabel).join(", ")}). Their content checks report the retrieval failure instead of a verdict.`]
      : []),
    "This report is the human summary. The complete technical evidence for every check, including identifiers, hashes and raw values, is in the JSON export of the same scope.",
  ];
}

/* ------------------------------------------------------------------ */
/* Objects                                                             */
/* ------------------------------------------------------------------ */

export function objectLabel(artifact: Pick<ExportArtifact, "role" | "index">): string {
  return artifact.role === "index" ? "Index/root" : artifact.role === "child" ? `List ${artifact.index}` : "Artifact";
}

function buildObject(model: ExportModel, artifact: ExportArtifact): HumanObject {
  const key = `object:${artifact.role}:${artifact.index}`;
  const namer = new SubjectNamer(artifact.checks);
  const label = objectLabel(artifact);
  const name = plainText(artifact.identity.name);
  const findings = findingGroups(artifact.checks, namer, `${key}:finding`);
  const rows = inventoryRows(artifact.checks, namer, `${key}:row`);
  return {
    key,
    label,
    name,
    heading: `${label} · ${name}`,
    url: isHttpUrl(artifact.source) ? artifact.source : undefined,
    source: plainText(artifact.source),
    tone: worstTone(artifact.counts),
    counts: artifact.counts,
    summary: countsSummary(artifact.counts),
    findings,
    inventory: INVENTORY_AREAS.map(({ area, title }) => ({ title, rows: rows.filter((row) => row.area === area) })).filter((section) => section.rows.length > 0),
    details: {
      facts: objectFacts(artifact),
      namesNote: namer.hasNames
        ? "Provider names are the first name value observed for each provider in this list; they are not authenticated identities. Positions follow the order of the list."
        : namer.hasSubjects
          ? "This snapshot does not record provider or service names; providers and services are identified by their position in the list."
          : undefined,
      certificates: artifact.certificates.map(certificateLine),
      parent: model.parentContext && artifact.role !== "index" ? parentFacts(model) : undefined,
      results: artifact.axisBlocks.map((block, index) => resultBlock(block, `${key}:result:${index}`)),
      limitations: artifact.limitations.map(humanizeText),
    },
  };
}

export function worstTone(counts: ExportCounts): Tone {
  if ((counts.byStatus.fail ?? 0) > 0) return "fail";
  if ((counts.byStatus.warn ?? 0) > 0) return "warn";
  if (counts.unresolved > 0) return "unresolved";
  return (counts.byStatus.pass ?? 0) > 0 ? "pass" : "not_applicable";
}

export function countsSummary(counts: ExportCounts): string {
  if (counts.total === 0) return "No check records.";
  const parts = [
    `${counts.byStatus.fail ?? 0} failed`,
    `${counts.byStatus.warn ?? 0} warning${(counts.byStatus.warn ?? 0) === 1 ? "" : "s"}`,
    `${counts.unresolved} unresolved`,
    `${counts.byStatus.pass ?? 0} passed`,
    `${counts.notApplicable} not applicable`,
  ];
  const other = counts.statuses.filter((status) => !status.known);
  return `${parts.join(" · ")}${other.length > 0 ? ` (unresolved includes ${other.map((status) => `${status.count} ${status.label}`).join(", ")})` : ""}, of ${counts.total} check record${counts.total === 1 ? "" : "s"}.`;
}

/* ------------------------------------------------------------------ */
/* Findings and inventory                                              */
/* ------------------------------------------------------------------ */

interface Group {
  description: CheckDescription;
  entries: ExportCheck[];
}

/** Records of one check family, status, severity and recorded message, in first-appearance order. */
function group(entries: readonly ExportCheck[]): Group[] {
  const groups = new Map<string, Group>();
  for (const entry of entries) {
    const { check } = entry;
    const description = describeCheck(check);
    const key = `${description.family}\u0000${check.status}\u0000${check.severity ?? ""}\u0000${check.message}`;
    const existing = groups.get(key);
    if (existing) existing.entries.push(entry);
    else groups.set(key, { description, entries: [entry] });
  }
  return [...groups.values()];
}

function rowOf(item: Group, namer: SubjectNamer, key: string): HumanRow {
  const { check } = item.entries[0];
  const status = findingPresentation.presentStatus(check.status);
  const subjects = item.entries.map((entry) => describeCheck(entry.check).subject).filter((subject): subject is SubjectRef => subject !== undefined);
  return {
    key,
    title: item.description.title,
    status: check.status,
    statusLabel: status.label,
    tone: toneOf(check.status),
    message: humanizeText(plainText(check.message)),
    area: item.description.area,
    affected: [...new Set(subjects.map((subject) => namer.label(subject)))],
    multiplicity: multiplicity(item.entries.length, subjects),
    entries: item.entries,
  };
}

function inventoryRows(entries: readonly ExportCheck[], namer: SubjectNamer, prefix: string): HumanRow[] {
  return group(entries).map((item, index) => rowOf(item, namer, `${prefix}:${index}`));
}

function findingGroups(entries: readonly ExportCheck[], namer: SubjectNamer, prefix: string): HumanFinding[] {
  return group(entries)
    .filter((item) => ["fail", "warn", "unresolved"].includes(toneOf(item.entries[0].check.status)))
    .map((item, order) => ({ item, order }))
    .sort((a, b) => TONE_ORDER[toneOf(a.item.entries[0].check.status)] - TONE_ORDER[toneOf(b.item.entries[0].check.status)] || b.item.entries.length - a.item.entries.length || a.order - b.order)
    .map(({ item }, index) => findingOf(item, namer, `${prefix}:${index}`));
}

function findingOf(item: Group, namer: SubjectNamer, key: string): HumanFinding {
  const row = rowOf(item, namer, key);
  const { check, explanation } = item.entries[0];
  const observed = item.entries.map((entry) => observationLines(entry.check.evidence, entry.check.message, namer, item.description.family));
  const shared = observed[0].filter((line) => observed.every((lines) => lines.includes(line)));
  const records = new Map<string, string[]>();
  item.entries.forEach((entry, index) => {
    const own = observed[index].filter((line) => !shared.includes(line));
    if (own.length === 0) return;
    const subject = describeCheck(entry.check).subject;
    const text = own.join(" · ");
    const label = subject ? namer.label(subject) : `Record ${index + 1}`;
    records.set(text, [...(records.get(text) ?? []), label]);
  });
  const generic = explanation.whatItTests.startsWith("The rule identified by check") || /^(Inspector check|Applicability rule|Unknown status) /.test(explanation.source);
  const why = humanizeText(plainText(explanation.why)).trim();
  return {
    ...row,
    severity: row.tone === "fail" || row.tone === "warn" ? check.severity : undefined,
    observations: shared,
    records: [...records.entries()].map(([text, subjects]) => ({ subjects: [...new Set(subjects)], text })),
    affectedListedBelow: row.affected.length > 0 && row.affected.every((label) => [...records.values()].some((subjects) => subjects.includes(label))),
    missing: row.tone === "unresolved" && !generic && why && why !== row.message ? why : undefined,
    action: actionFor(item.description, row.tone, generic ? undefined : explanation.action),
    basis: item.description.basis,
    limitation: explanation.implementationStatus === "not_implemented" && explanation.implementationNote ? humanizeText(explanation.implementationNote) : undefined,
  };
}

/** The next step for a finding: a family-specific action, the presentation model's action, or one written for the outcome. */
function actionFor(description: CheckDescription, tone: Tone, explained: string | undefined): string {
  const specific = ACTIONS.find(([pattern]) => pattern.test(description.family));
  if (specific && tone !== "unresolved") return specific[1];
  if (explained) return humanizeText(explained);
  if (specific) return specific[1];
  if (tone === "fail") return "The list operator corrects the affected entries so that this rule is met, republishes the list and runs the inspection again.";
  if (tone === "warn") return "Review this non-fatal deviation and correct it where it is unintended. A warning is a decided outcome; nothing is pending.";
  return "Supply the evidence or context the result names, then run the inspection again. Until then the rule is neither passed nor failed.";
}

/** Family-specific next steps for decided outcomes. Patterns match generalised families. */
const ACTIONS: ReadonlyArray<[RegExp, string]> = [
  [/^ts119612\.tsp\.\*\.trade_name$/, "The list operator adds, for each affected provider, a trade-name value carrying its official registration identifier in the form type, country, hyphen and identifier (for example VATIT-01573850516)."],
  [/^ts119612\.tsp\.\*\.address$|^ts119602\.entity\.address$/, "The list operator completes each affected address with the required postal address and electronic contacts (an email address and a website URL)."],
  [/^ts119612\.tsp\.\*\.information_uri$|^ts119602\.entity\.information_uri$/, "The list operator publishes absolute information URLs for each affected provider, including an English-language entry."],
  [/^ts119612\.service\.\*\.\*\.certificate_subject_tsp_name$/, "The list operator checks that each affected service certificate belongs to the listed provider: the certificate's organisation name should equal the provider's listed name, or the list should give a service definition URL that explains the difference."],
  [/^ts119612\.service\.\*\.\*\.status$/, "The list operator uses a registered service-status value suitable for the service type of each affected service."],
  [/^ts119612\.service\.\*\.\*\.identity_equivalence$/, "The list operator makes all identity representations of each affected service (certificate, subject name, key identifier) describe the same key."],
  [/^ts119612\.service\.identity_uniqueness$/, "The list operator gives each service of the same type its own key, or removes the duplicated entry."],
  [/^ts119612\.signature\.certificate\.basic_constraints$/, "The list operator signs the list with a certificate whose BasicConstraints marks it as not being a CA certificate (cA=false)."],
  [/^ts119612\.signature\.certificate\.key_usage$/, "The list operator signs the list with a certificate whose key usage is limited to digitalSignature and/or nonRepudiation."],
  [/^(json_lote\.signature\.jades_)?signer_subject\.|^signature\.signer_subject\./, "The list operator signs the list with a certificate whose subject country and organisation match the scheme territory and scheme operator name, or corrects the scheme metadata."],
  [/^ts119612\.scheme\.type$/, "The list operator sets the list type to the registered value for this kind of list and territory."],
  [/^ts119612\.scheme\.version$|^ts119612\.binding\.supported$/, "The list operator publishes the list in the TS 119 612 V2.4.1 format, with version identifier 6."],
  [/^ts119612\.scheme\.operator_address$/, "The list operator completes the scheme operator address with ordered postal and electronic contact structures that use valid values."],
  [/^ts119612\.scheme\.community_rules$/, "The list operator lists the scheme type/community/rules URLs with valid language tags and in the required order."],
  [/^ts119612\.scheme\.policy_or_legal_notice$|^ts119602\.scheme\.policy_or_legal_notice$/, "The list operator adds the policy or legal notice in its required position."],
  [/^ts119612\.scheme\.pointers\.structure$/, "The list operator adds the required pointers to other trusted lists, or uses the list type that does not require them."],
  [/^schema\.xsd$|^ts119602\.binding\.xml_schema$/, "The list operator corrects the elements reported by the schema validation, then republishes the list."],
  [/^structure\.scheme_information\.child_cardinality$|^ts119602\.structure\.scheme_information_presence$/, "The list operator adds the missing scheme-information elements, or removes the ones that must not appear."],
  [/^ts119602\.structure\.lote_tag$/, "The list operator sets the list tag attribute (LOTETag) to an absolute URI."],
  [/^ts119602\.syntax\./, "The list operator corrects the values reported as invalid."],
  [/^ts119602\.service\.status_start$/, "The list operator gives each service a status starting time in strict UTC form that is not earlier than the list issue time."],
  [/^ts119602\.profile\.\w+\.binding$/, "The list operator publishes the list in a binding that the selected TS 119 602 profile permits."],
  [/^ts119602\.profile\./, "The list operator corrects the list so that it meets the selected TS 119 602 profile, using the details above."],
  [/^signature\.annex_h4\.|^signature\.xades_baseline_b\./, "The list operator re-signs the list with the signature form the profile requires."],
  [/^parse\.schema_location$/, "No action is required for conformance; the list operator may remove the schema location hint."],
  [/^ts119602\.entity\.first_information_uri_sharing$/, "Consumers should not identify entities by their first information URL alone. The list operator may give each entity its own first URL."],
  [/^we_build\.pointer\.list_type$/, "If the pointer is meant for the WE BUILD profile, the parent list declares one of the list types the profile recognises."],
];

function multiplicity(records: number, subjects: SubjectRef[]): string {
  if (subjects.length !== records || records === 0) return `${records} record${records === 1 ? "" : "s"}`;
  const kinds = new Set(subjects.map((subject) => subject.kind));
  if (kinds.size !== 1) return `${records} record${records === 1 ? "" : "s"}`;
  const noun: Record<SubjectRef["kind"], [string, string]> = {
    provider: ["provider", "providers"],
    service: ["service", "services"],
    entity: ["entity", "entities"],
    entityService: ["service", "services"],
    pointer: ["pointer", "pointers"],
    pointerCertificate: ["pointer certificate", "pointer certificates"],
    serviceCertificate: ["service certificate", "service certificates"],
  };
  const [one, many] = noun[subjects[0].kind];
  return `${records} ${records === 1 ? one : many}`;
}

/* ------------------------------------------------------------------ */
/* Affected list elements                                              */
/* ------------------------------------------------------------------ */

/**
 * Names providers and services from the list's own recorded evidence: the
 * first observed provider name value and the service type. Without them, the
 * position in the list is the honest identification.
 */
class SubjectNamer {
  private readonly providers = new Map<number, string>();
  private readonly serviceTypes = new Map<string, string>();
  readonly hasSubjects: boolean;

  constructor(entries: readonly ExportCheck[]) {
    let subjects = false;
    for (const { check } of entries) {
      const subject = describeCheck(check).subject;
      if (subject) subjects = true;
      if (subject?.kind !== "service" || !check.evidence || typeof check.evidence !== "object") continue;
      const evidence = check.evidence as Record<string, unknown>;
      const names = Array.isArray(evidence.tspNames) ? evidence.tspNames.filter((name): name is string => typeof name === "string" && name.trim().length > 0) : [];
      if (names.length > 0 && !this.providers.has(subject.provider)) this.providers.set(subject.provider, plainText(names[0]).replace(/\s+/g, " ").trim());
      const type = typeof evidence.serviceType === "string" ? evidence.serviceType : familyOf(check.id).endsWith(".type") && typeof evidence.value === "string" ? evidence.value : undefined;
      if (type && !this.serviceTypes.has(`${subject.provider}.${subject.service}`)) this.serviceTypes.set(`${subject.provider}.${subject.service}`, shortServiceType(type));
    }
    this.hasSubjects = subjects;
  }

  get hasNames(): boolean {
    return this.providers.size > 0;
  }

  label(subject: SubjectRef): string {
    switch (subject.kind) {
      case "provider":
        return this.provider(subject.provider);
      case "service": {
        const type = this.serviceTypes.get(`${subject.provider}.${subject.service}`);
        return `${this.provider(subject.provider)} · service ${subject.service}${type ? ` (${type})` : ""}`;
      }
      case "entity":
        return `Entity ${subject.entity}`;
      case "entityService":
        return `Entity ${subject.entity} · service ${subject.service}`;
      case "pointer":
        return `Pointer ${subject.pointer}`;
      case "pointerCertificate":
        return `Pointer ${subject.pointer} · certificate ${subject.certificate}`;
      case "serviceCertificate":
        return `Service certificate ${subject.certificate}`;
    }
  }

  private provider(index: number): string {
    const name = this.providers.get(index);
    return name ? `Provider ${index} “${name}”` : `Provider ${index}`;
  }
}

function shortServiceType(uri: string): string {
  const match = uri.match(/\/Svctype\/(.+)$/);
  return match ? match[1] : uri.split("/").filter(Boolean).at(-1) ?? uri;
}

/* ------------------------------------------------------------------ */
/* Observations                                                        */
/* ------------------------------------------------------------------ */

/** Evidence keys that carry internal references, provenance, hashes or development bookkeeping: JSON only. */
const SKIPPED_KEYS: Readonly<Record<string, true>> = Object.fromEntries(
  [
    "catalog", "schema", "bundleIntegrity", "command", "standard", "requiredCheckIds", "blockers", "selection", "compatibilityInputs",
    "normativeAttachment", "registryVersion", "policy", "applicableImplemented", "implemented", "partial", "notImplemented", "total",
    "applicable", "complete", "completeVerdictEligible", "citation", "expectedObjectReferences", "observedObjectReferences",
    "formatCardinalities", "counts", "fields", "publicKeyDetails", "modeSource", "schemaPrecedence", "registeredTypes", "checked",
    "notChecked", "localMultilingualSetCount", "checkedCount", "milliseconds", "profile", "annex", "required", "artifactKind",
    "certificateValues", "representationCounts", "observedChildren", "historyCount", "serviceInformationCount", "informationCount",
    "serviceListCount", "allowedValues", "explicitSignalFields", "schemeInformationContainerPresent", "mode", "applicationProfile",
    "applicationProfileConformance", "profileSelectionStatus", "typePresent", "transformAlgorithms", "signatureWithinDocument",
  ].map((key) => [key, true]),
);

const KEY_LABELS: Readonly<Record<string, string>> = {
  serviceType: "Service type",
  keyUsage: "Key usage",
  missingInput: "Missing input",
  listIssueDateTime: "List issue time",
  days: "Interval in days",
  binding: "Binding",
  permitted: "Permitted bindings",
  embeddedType: "List type in the document",
  declaredProfile: "Declared profile",
  embeddedProfile: "Profile in the document",
  observedNamespace: "Namespace",
  observedTslVersionIdentifier: "Version identifier",
  signatureAlgorithm: "Signature algorithm",
  publicKeyType: "Public key type",
  requiredPolicySource: "Required policy",
  requiredMatch: "Required match",
  territory: "Territory",
  context: "Context",
  source: "Source",
  role: "Role",
  listType: "List type",
  loteType: "List type",
  sourceType: "List type",
  normativeEffect: "Normative effect",
  sequenceHistory: "Sequence history",
  affectedEntityCount: "Entities affected",
  sharedUriCount: "Shared URLs",
  pointerCount: "Pointers",
  entityCount: "Entities",
  distributionPointCount: "Distribution points",
  postalAddressCount: "Postal addresses",
  electronicUriCount: "Electronic addresses",
  certificateCount: "Certificates",
  skiCount: "Key identifiers",
  subjectCount: "Subject names",
  containerCount: "Pointer containers",
  suppliedTrustAnchors: "Trust anchors supplied",
  suppliedIntermediates: "Intermediate certificates supplied",
  accessCaOrWrpacProviderCount: "Access CA providers",
  rpacChainStructurallyValid: "Relying-party chain structurally valid",
  ca: "CA certificate",
  present: "Present",
  count: "Count",
  value: "Value",
  values: "Values",
  informationUris: "Information URIs",
  statusDetermination: "Status determination approach",
  schemeRules: "Scheme rules",
  historyPeriod: "Historical information period",
  nextUpdate: "Next update",
  pointers: "Pointers",
  type: "List type",
  version: "Version identifier",
  transliterationStatus: "Transliteration",
  comparablePredecessorCount: "Comparable earlier versions",
  predecessorCount: "Earlier versions supplied",
  serviceTypeClassification: "Service type classification",
  classification: "Classification",
  identifierCandidates: "Registration identifiers found",
  unexpectedChildren: "Unexpected elements",
  previousStatesKnown: "Previous states known",
  historyPresent: "Service history present",
  localSyntaxValid: "Syntax valid",
  hasSchemeDefinition: "Service definition URL present",
  territoryConsistent: "Territory consistent",
};

const OBSERVATION_LIMIT = 8;

/** Readable observations from a record's evidence. Hashes, internal references and nested dumps stay in the JSON export. */
function observationLines(evidence: unknown, message: string, namer: SubjectNamer, family: string): string[] {
  if (evidence === undefined || evidence === null) return [];
  const valueLabel = VALUE_LABELS[family];
  if (typeof evidence !== "object") {
    const text = valueText(evidence);
    return text && !message.includes(String(evidence)) ? [`${valueLabel ?? "Value"}: ${text}`] : [];
  }
  if (Array.isArray(evidence)) {
    const text = listText(evidence);
    return text ? [`Values: ${text}`] : [];
  }
  const record = evidence as Record<string, unknown>;
  const lines: string[] = [];
  const notChecked: string[] = [];
  if (record.observed !== undefined || record.expected !== undefined) {
    const observed = record.observed === undefined ? undefined : anyText(record.observed);
    const expected = record.expected === undefined ? undefined : anyText(record.expected);
    lines.push([observed !== undefined ? `Found ${observed}` : "", expected !== undefined ? `expected ${expected}` : ""].filter(Boolean).join("; "));
  }
  for (const [key, value] of Object.entries(record)) {
    if (key === "observed" || key === "expected" || SKIPPED_KEYS[key] || /sha256|fingerprint|digest|hash/i.test(key)) continue;
    if (/Checked$|Fetched$|Dereferenced$/.test(key) && value === false) {
      notChecked.push(words(key.replace(/(Checked|Fetched|Dereferenced)$/, "")));
      continue;
    }
    if (/Checked$|Fetched$|Dereferenced$/.test(key)) continue;
    switch (key) {
      case "certificates":
        if (Array.isArray(value)) value.slice(0, 3).forEach((certificate) => lines.push(certificateText(certificate)));
        continue;
      case "organizations":
        if (Array.isArray(value) && value.length > 0) lines.push(`Certificate organisation: ${listText(value)}`);
        continue;
      case "tspNames":
        if (Array.isArray(value) && value.length > 0) lines.push(`Provider name values in the list: ${listText(value)}`);
        continue;
      case "firstService":
      case "duplicateService": {
        const subject = typeof value === "string" ? serviceReference(value) : undefined;
        if (subject) lines.push(`${key === "firstService" ? "First used by" : "Also used by"} ${namer.label(subject)}`);
        continue;
      }
      case "violations":
      case "diagnostics":
      case "results":
        lines.push(...problemLines(value));
        continue;
      case "validation":
        lines.push(...problemLines([{ validation: value }]));
        continue;
      case "groups":
        if (Array.isArray(value)) {
          for (const item of value.slice(0, 4)) {
            const groupRecord = item as Record<string, unknown>;
            if (typeof groupRecord?.uri === "string") lines.push(`${groupRecord.uri} is shared by ${anyText(groupRecord.entityCount) ?? "several"} entities`);
          }
        }
        continue;
      case "subject":
        if (typeof value === "string") lines.push(`Signer certificate: ${distinguishedName(value)}`);
        continue;
      case "listIssueDateTime":
        if (typeof value === "string") lines.push(`List issue time: ${formatDateTime(value)}`);
        continue;
    }
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const nested = value as Record<string, unknown>;
      if (nested.valid === false) {
        const parts = [nested.observed !== undefined ? `observed ${anyText(nested.observed) ?? "none"}` : "", nested.expected !== undefined ? `expected ${anyText(nested.expected) ?? "none"}` : ""].filter(Boolean);
        lines.push(`${KEY_LABELS[key] ?? sentence(words(key))}: ${parts.join(", ") || "not valid"}`);
      }
      continue;
    }
    const text = anyText(value);
    if (text !== undefined) lines.push(`${(key === "value" || key === "values") && valueLabel ? valueLabel : (KEY_LABELS[key] ?? sentence(words(key)))}: ${text}`);
  }
  if (notChecked.length > 0) lines.push(`Not assessed: ${notChecked.join(", ")}`);
  return [...new Set(lines.filter(Boolean))].slice(0, OBSERVATION_LIMIT);
}

/** What a recorded `value`/`values` is, for the checks whose value needs naming. */
const VALUE_LABELS: Readonly<Record<string, string>> = {
  "ts119612.tsp.*.trade_name": "Trade name values in the list",
  "ts119612.service.*.*.status": "Service status in the list",
  "ts119612.service.*.*.type": "Service type in the list",
  "ts119612.service.*.*.status_start": "Status starting time in the list",
  "ts119612.scheme.community_rules": "Scheme rules values in the list",
  "ts119612.scheme.type": "List type in the list",
  "ts119612.scheme.version": "Version identifier in the list",
};

/** Readable violation, diagnostic or validation-result lines. */
function problemLines(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const lines: string[] = [];
  for (const item of value) {
    if (typeof item === "string") {
      if (!TOOL_OUTPUT.test(item)) lines.push(cleanValue(item));
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const validation = record.validation as { outcome?: string; diagnostics?: Array<{ message?: string }> } | undefined;
    if (validation) {
      if (validation.outcome === "valid") continue;
      const where = typeof record.path === "string" ? lastStep(record.path) : "";
      const message = validation.diagnostics?.map((diagnostic) => diagnostic.message).filter(Boolean).join(" ") ?? "invalid";
      lines.push(`${where ? `${where}: ` : ""}${record.value === "" ? "empty value; " : typeof record.value === "string" ? `“${cleanValue(record.value)}”; ` : ""}${cleanValue(message)}`);
      continue;
    }
    if (typeof record.name === "string") {
      const observed = record.observed ?? record.count ?? (record.present === false ? "absent" : undefined);
      const expected = record.expected;
      const parts = [expected !== undefined ? `expected ${rangeText(expected)}` : "", observed !== undefined ? `found ${anyText(observed) ?? "—"}` : ""].filter(Boolean);
      lines.push(`${record.name}: ${parts.join(", ") || "not valid"}`);
      continue;
    }
    if (typeof record.message === "string" && !TOOL_OUTPUT.test(record.message)) lines.push(`${typeof record.line === "number" ? `Line ${record.line}: ` : ""}${cleanValue(record.message)}`);
  }
  const unique = [...new Set(lines)];
  return unique.length > 5 ? [...unique.slice(0, 5), `${unique.length - 5} further item${unique.length - 5 === 1 ? "" : "s"} in the JSON export`] : unique;
}

/** The validator's own summary line names its temporary input file; it adds nothing for a reader. */
const TOOL_OUTPUT = /^\S+\.(xml|json) (fails to validate|validates)$/;

function rangeText(value: unknown): string {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const { min, max } = value as { min?: number; max?: number };
    if (min !== undefined && min === max) return `exactly ${min}`;
    if (min !== undefined) return max === undefined ? `at least ${min}` : `${min} to ${max}`;
    if (max !== undefined) return `at most ${max}`;
  }
  return anyText(value) ?? "—";
}

function lastStep(path: string): string {
  return path.split("/").filter(Boolean).slice(-2).map((step) => step.replace(/\[\d+\]$/, "").replace(/^@/, "")).join(" › ");
}

function certificateText(value: unknown): string {
  const certificate = (value ?? {}) as Record<string, unknown>;
  const parts = [`Certificate ${typeof certificate.subject === "string" ? distinguishedName(certificate.subject) : "without a recorded subject"}`];
  if (typeof certificate.issuer === "string") parts.push(`issued by ${distinguishedName(certificate.issuer)}`);
  if (Array.isArray(certificate.keyUsage)) parts.push(`key usage ${certificate.keyUsage.length > 0 ? certificate.keyUsage.join(", ") : "none"}`);
  if (typeof certificate.isCertificateAuthority === "boolean") parts.push(certificate.isCertificateAuthority ? "CA certificate" : "not a CA certificate");
  if (typeof certificate.notBefore === "string" || typeof certificate.notAfter === "string") parts.push(`valid ${formatDate(certificate.notBefore as string | undefined)} to ${formatDate(certificate.notAfter as string | undefined)}`);
  return parts.join("; ");
}

/** The readable parts of a distinguished name: common name, organisation and country. */
export function distinguishedName(value: string): string {
  const parts = plainText(value).split(/\n|,\s*(?=[A-Za-z.]+=)/).map((part) => part.trim()).filter(Boolean);
  const pick = (attribute: string) => parts.find((part) => part.toUpperCase().startsWith(`${attribute}=`));
  const chosen = [pick("CN"), pick("O"), pick("C")].filter((part): part is string => part !== undefined);
  return (chosen.length > 0 ? chosen : parts.slice(0, 3)).join(", ");
}

function anyText(value: unknown): string | undefined {
  if (Array.isArray(value)) return value.length === 0 ? "none" : listText(value);
  return valueText(value);
}

function listText(values: unknown[]): string | undefined {
  const items = values.map(valueText);
  if (items.some((item) => item === undefined)) return undefined;
  const text = items.join("; ");
  return text.length <= 400 ? text : `${items.slice(0, 5).join("; ")} and ${items.length - 5} more`;
}

function valueText(value: unknown): string | undefined {
  if (value === null) return "none";
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "number") return String(value);
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length === 0) return "empty";
  if (/^[0-9a-f]{32,}$/i.test(text) || /[A-Za-z0-9+/]{80,}={0,2}/.test(text)) return undefined;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) return formatDateTime(text);
  return cleanValue(text);
}

function cleanValue(text: string): string {
  const human = humanizeText(plainText(text)).replace(/\s+/g, " ").trim();
  return human.length > 300 ? `${human.slice(0, 297).replace(/\s+\S*$/, "")}…` : human;
}

function words(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replaceAll("_", " ")
    .toLowerCase()
    .split(" ")
    .map((word) => WORD_CASE[word] ?? word)
    .join(" ");
}

/* ------------------------------------------------------------------ */
/* Assessment details                                                  */
/* ------------------------------------------------------------------ */

const ARTIFACT_KINDS: Readonly<Record<string, string>> = {
  ts119612_xml_tsl: "ETSI TS 119 612 XML trusted list",
  ts119612_xml_lotl: "ETSI TS 119 612 XML List of Trusted Lists",
  xml_lotl_like: "XML document resembling a List of Trusted Lists",
  xml_lote: "ETSI TS 119 602 XML list of trusted entities",
  json_lote: "ETSI TS 119 602 JSON list of trusted entities",
  json_lotl: "JSON List of Trusted Lists",
  html_error: "HTML page (not a list)",
  unknown: "Not recognised",
};

const LEVELS: Readonly<Record<string, string>> = {
  conformant: "conformant to the implemented checks",
  partially_conformant: "partially conformant",
  non_conformant: "not conformant",
  not_applicable: "not applicable",
  not_checked: "not checked",
  unsupported: "unsupported",
  inconclusive: "inconclusive",
  fetch_failed: "not assessed (retrieval failed)",
  parse_failed: "not assessed (the content could not be parsed)",
};

const APPLICABILITY: Readonly<Record<string, string>> = { applicable: "applies", not_applicable: "does not apply", unknown: "not determined" };

function objectFacts(artifact: ExportArtifact): Fact[] {
  const extracted = artifact.extracted;
  const facts: Fact[] = [{ label: "List name", value: `${plainText(artifact.identity.name)} (${artifact.identity.basisLabel})` }, { label: "Source", value: artifact.source }];
  if (artifact.fetch.finalUrl && artifact.fetch.finalUrl !== artifact.source) facts.push({ label: "Retrieved from", value: artifact.fetch.finalUrl });
  facts.push({ label: "Retrieval", value: retrievalText(artifact) });
  facts.push({ label: "Kind of list", value: ARTIFACT_KINDS[artifact.detected.artifactKind] ?? humanizeText(artifact.detected.artifactKind) });
  const operator = extracted?.schemeOperatorName?.find((name) => name.trim());
  if (operator) facts.push({ label: "Scheme operator", value: `${plainText(operator)} (observed in the list)` });
  const territory = extracted?.schemeTerritory ?? artifact.declared.schemeTerritory;
  if (territory) facts.push({ label: "Territory", value: plainText(territory) });
  if (extracted?.listIssueDateTime || extracted?.nextUpdate) {
    facts.push({ label: "Issued / next update", value: `${formatDateTime(extracted.listIssueDateTime)} / ${formatDateTime(extracted.nextUpdate)}`, data: true });
  }
  const providers = extracted?.trustServiceProviderCount ?? numberOf(extracted?.jsonLote?.TrustedEntityCount);
  const services = extracted?.serviceCount ?? numberOf(extracted?.jsonLote?.ServiceCount);
  if (providers !== undefined || services !== undefined) {
    facts.push({ label: "Providers and services", value: `${providers ?? "not recorded"} provider${providers === 1 ? "" : "s"} or entities, ${services ?? "not recorded"} service${services === 1 ? "" : "s"}` });
  }
  const declared = [
    artifact.declared.loteType ? `type ${artifact.declared.loteType}` : "",
    artifact.declared.mimeType ? `MIME type ${artifact.declared.mimeType}` : "",
    artifact.declared.schemeOperatorName ? `operator ${plainText(artifact.declared.schemeOperatorName)}` : "",
    artifact.declared.schemeTerritory ? `territory ${artifact.declared.schemeTerritory}` : "",
  ].filter(Boolean);
  if (artifact.role !== "index" && declared.length > 0) facts.push({ label: "Declared by the parent pointer", value: declared.join("; ") });
  facts.push({ label: "Standards applied", value: artifact.appliedStandards.length > 0 ? artifact.appliedStandards.map((standard) => `${standard.standard} V${standard.version} (${standard.documentUrl})`).join("; ") : "No standard applied to this list." });
  facts.push({
    label: "Results by standard",
    value: [
      `ETSI TS 119 612: ${LEVELS[artifact.verdicts.ts119612.conformanceLevel] ?? humanizeText(artifact.verdicts.ts119612.conformanceLevel)}`,
      `ETSI TS 119 602: ${LEVELS[artifact.verdicts.ts119602.conformanceLevel] ?? humanizeText(artifact.verdicts.ts119602.conformanceLevel)}`,
    ].join("; "),
  });
  const coverage = (
    [
      ["ETSI TS 119 612", artifact.coverage.ts119612],
      ["ETSI TS 119 602", artifact.coverage.ts119602],
    ] as const
  ).flatMap(([standard, entry]) => {
    if (!entry) return [];
    const { ledger } = entry;
    const verdict = entry.completeVerdictEligible ? "a complete verdict is possible" : "a complete verdict is not possible yet";
    return [`${standard}: ${ledger.applicable} of ${ledger.total} requirement families apply; ${ledger.implemented} implemented, ${ledger.partial} partly implemented, ${ledger.notImplemented} not implemented by the Inspector; ${verdict}`];
  });
  if (coverage.length > 0) facts.push({ label: "Requirement coverage", value: coverage.join(". ") });
  const classification = artifact.classification;
  if (classification.binding !== "unknown" || classification.profile !== "unknown") {
    facts.push({ label: "TS 119 602 reading", value: `binding ${humanizeText(classification.binding)} (${humanizeText(classification.bindingStatus)}); profile ${humanizeText(classification.profile)} (${humanizeText(classification.profileStatus)})` });
  }
  facts.push({
    label: "Reference profiles",
    value: artifact.verdicts.referenceProfiles
      .map((profile) => `${profile.id === "weBuildTs119612" ? "WE BUILD WP4" : "EUDI reference implementation"}: ${APPLICABILITY[profile.applicability] ?? humanizeText(profile.applicability)}${profile.recognized ? ", recognised" : ""}`)
      .join("; "),
  });
  if (artifact.verdicts.aptitudeProfile) {
    facts.push({ label: "Pilot profile", value: `APTITUDE pilot profile: ${humanizeText(artifact.verdicts.aptitudeProfile.status)}${artifact.verdicts.aptitudeProfile.subStatus ? ` (${humanizeText(artifact.verdicts.aptitudeProfile.subStatus)})` : ""}. Reported separately below; not an official EU qualification.` });
  }
  return facts;
}

function numberOf(value: unknown): number | undefined {
  return typeof value === "number" ? value : undefined;
}

function retrievalText(artifact: ExportArtifact): string {
  if (!artifact.fetch.attempted) return artifact.role === "index" ? "Not retrieved separately: the run input itself was assessed." : "Not retrieved by this assessment.";
  if (!artifact.fetch.ok) return `Could not be retrieved: ${humanizeText(plainText(artifact.fetch.error ?? "no detail recorded"))}${artifact.fetch.status ? ` (HTTP ${artifact.fetch.status})` : ""}.`;
  return `Retrieved successfully${artifact.fetch.status ? ` (HTTP ${artifact.fetch.status})` : ""}.`;
}

const CERTIFICATE_ROLES: Readonly<Record<string, string>> = {
  pointer: "Certificate declared by the parent pointer",
  xml_signature: "List signing certificate",
  json_signature: "List signing certificate",
  service_digital_identity: "Service certificate",
};

function certificateLine(certificate: ExportArtifact["certificates"][number]): HumanCertificate {
  return {
    role: CERTIFICATE_ROLES[certificate.source] ?? humanizeText(certificate.source),
    subject: certificate.subject ? distinguishedName(certificate.subject) : "subject not recorded",
    issuer: certificate.issuer ? distinguishedName(certificate.issuer) : "issuer not recorded",
    validity: `${formatDate(certificate.notBefore)} to ${formatDate(certificate.notAfter)}${certificate.validAtAssessmentTime === undefined ? "" : certificate.validAtAssessmentTime ? "; valid at assessment" : "; not valid at assessment"}`,
  };
}

function parentFacts(model: ExportModel): Fact[] {
  const parent = model.parentContext!;
  const facts: Fact[] = [
    { label: "Parent list", value: `${parent.lotl.schemeName ? `${plainText(parent.lotl.schemeName)} · ` : ""}${parent.input.source}` },
  ];
  if (parent.lotl.schemeOperatorName) facts.push({ label: "Parent operator", value: plainText(parent.lotl.schemeOperatorName) });
  if (parent.lotl.issueDateTime || parent.lotl.nextUpdate) facts.push({ label: "Parent issued / next update", value: `${formatDateTime(parent.lotl.issueDateTime)} / ${formatDateTime(parent.lotl.nextUpdate)}`, data: true });
  if (parent.index) facts.push({ label: "Index/root assessment", value: `Retrieval ${humanizeText(parent.index.fetchOutcome)}; ETSI TS 119 612 ${LEVELS[parent.index.verdicts.ts119612.conformanceLevel] ?? parent.index.verdicts.ts119612.conformanceLevel}; ETSI TS 119 602 ${LEVELS[parent.index.verdicts.ts119602.conformanceLevel] ?? parent.index.verdicts.ts119602.conformanceLevel}` });
  facts.push({ label: "Trust scope", value: humanizeText(parent.trustScope) });
  return facts;
}

function resultBlock(block: ExportAxisBlock, key: string): HumanResultBlock {
  const namer = new SubjectNamer(block.checks);
  return {
    key,
    title: plainText(block.title),
    statement: humanizeText(block.statement),
    status: humanizeText(block.status),
    facts: block.details
      .filter((detail) => !/digest|sha|hash|fingerprint|revision/i.test(detail.label))
      // A clause that only carries a hash (a signer or payload digest) is machine evidence: JSON only.
      .map((detail) => ({ label: sentence(words(detail.label)), value: cleanValue(detail.value.split(/;\s*/).filter((clause) => !/\b[0-9a-f]{32,}\b/i.test(clause)).join("; ")) }))
      .filter((fact) => fact.value.length > 0),
    limitations: block.limitations.map(humanizeText),
    findings: findingGroups(block.checks, namer, `${key}:finding`),
    inventory: inventoryRows(block.checks, namer, `${key}:row`),
  };
}

/* ------------------------------------------------------------------ */
/* Run-level readiness                                                 */
/* ------------------------------------------------------------------ */

const READINESS: Readonly<Record<string, string>> = { pass: "Ready", warn: "Partially ready", fail: "Missing inputs", not_checked: "Not assessed" };

function readinessTable(kind: "fixture" | "fcaf" | "negative", checks: ExportCheck[], index: number): HumanReadinessTable {
  const key = `readiness:${index}`;
  const namer = new SubjectNamer([]);
  const rows = checks.map((entry, rowIndex) => {
    const row = rowOf({ description: describeCheck(entry.check), entries: [entry] }, namer, `${key}:row:${rowIndex}`);
    const ready = entry.check.status === "pass";
    const result = kind === "fixture" ? row.statusLabel : READINESS[entry.check.status] ?? row.statusLabel;
    const needed = ready ? "—" : kind === "negative" ? row.message.replace(/^[^:]+:\s*/, "") : row.message;
    return { row, result, needed };
  });
  if (kind === "fcaf") {
    return {
      key,
      title: "Wallet and verifier test scenarios (FCAF trusted authorities)",
      intro: [
        "These entries describe whether the available material can support each test scenario of the Functional Conformance Assessment Framework (FCAF). They do not show that the scenario was executed, and they are not a verifier trust decision.",
      ],
      columns: ["Scenario", "Input readiness", "What is still needed"],
      rows,
    };
  }
  if (kind === "negative") {
    return {
      key,
      title: "Negative test scenarios",
      intro: ["Whether the material supports describing each negative test case. The source lists are not altered to create these scenarios, and readiness is not a test execution."],
      columns: ["Scenario", "Input readiness", "What is still needed"],
      rows,
    };
  }
  return {
    key,
    title: "Use of this run as wallet test input",
    intro: ["Whether the retrieved material is usable as trust input for wallet tests. This is not a production trust decision."],
    columns: ["Check", "Result", "Note"],
    rows: rows.map((entry) => ({ ...entry, needed: entry.row.message })),
  };
}

/* ------------------------------------------------------------------ */
/* Main observed problems                                              */
/* ------------------------------------------------------------------ */

const PROBLEM_LIMIT = 8;

function mainProblems(objects: HumanObject[]): HumanReport["problems"] {
  const aggregated = new Map<string, HumanProblem>();
  for (const object of objects) {
    for (const finding of object.findings) {
      if (finding.tone !== "fail" && finding.tone !== "warn") continue;
      const id = `${familyOf(finding.entries[0].check.id)}\u0000${finding.status}\u0000${finding.message}`;
      const existing = aggregated.get(id);
      if (existing) {
        existing.records += finding.entries.length;
        if (!existing.objects.some((item) => item.key === object.key)) existing.objects.push({ key: object.key, label: object.label });
        continue;
      }
      aggregated.set(id, {
        target: finding.key,
        title: finding.title,
        statusLabel: finding.statusLabel,
        tone: finding.tone,
        message: finding.message,
        records: finding.entries.length,
        objects: [{ key: object.key, label: object.label }],
      });
    }
  }
  const all = [...aggregated.values()].sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone] || b.records - a.records || b.objects.length - a.objects.length);
  const items = all.slice(0, PROBLEM_LIMIT);
  const unresolved = objects.reduce((total, object) => total + object.counts.unresolved, 0);
  const intro = all.length === 0
    ? unresolved > 0
      ? `No failed or warning results were recorded. ${unresolved} result${unresolved === 1 ? " is" : "s are"} unresolved; see each list's findings.`
      : "No failed, warning or unresolved results were recorded."
    : `${items.length === all.length ? "All" : `The ${items.length} largest of`} ${all.length} failed or warning problem${all.length === 1 ? "" : "s"}, failures first and then by the number of affected records. Each links to its first occurrence.`;
  return { intro, items };
}

/* ------------------------------------------------------------------ */
/* Glossary                                                            */
/* ------------------------------------------------------------------ */

const GLOSSARY: ReadonlyArray<[term: string, definition: string]> = [
  ["AKI", "Authority key identifier: the certificate extension that identifies the key of the issuing certification authority."],
  ["CA", "Certification authority: an entity that issues certificates."],
  ["EAA", "Electronic attestation of attributes; QEAA is its qualified form."],
  ["EUDI", "European Digital Identity (the EU digital identity wallet framework)."],
  ["FCAF", "Functional Conformance Assessment Framework: the test framework whose wallet and verifier scenarios are assessed for input readiness."],
  ["JAdES", "JSON Advanced Electronic Signatures (ETSI)."],
  ["LoTE", "List of trusted entities, as defined in ETSI TS 119 602."],
  ["LoTL", "List of Trusted Lists: a list that points to other trusted lists."],
  ["PID", "Person identification data."],
  ["RPAC", "Relying-party access certificate; WRPAC and WRPRC are the wallet-relying-party access and registration certificates."],
  ["TL", "Trusted list, as defined in ETSI TS 119 612."],
  ["TSP", "Trust service provider: an organisation listed as providing trust services."],
  ["XAdES", "XML Advanced Electronic Signatures (ETSI)."],
];

function glossaryFor(report: HumanReport): HumanReport["glossary"] {
  const texts: string[] = [report.title, report.subtitle, ...report.facts.map((fact) => fact.value), ...report.statusNotes, ...report.limitations, report.problems.intro];
  for (const item of report.problems.items) texts.push(item.title, item.message);
  for (const object of report.objects) {
    texts.push(object.name);
    for (const finding of object.findings) texts.push(finding.title, finding.message, finding.action, finding.missing ?? "", finding.limitation ?? "", ...finding.observations, ...finding.records.map((record) => record.text));
    for (const section of object.inventory) for (const row of section.rows) texts.push(row.title, row.message);
    texts.push(...object.details.facts.map((fact) => fact.value), ...object.details.limitations);
    for (const block of object.details.results) texts.push(block.title, block.statement, ...block.facts.map((fact) => fact.value), ...block.limitations);
  }
  for (const table of report.readiness) texts.push(table.title, ...table.intro, ...table.rows.flatMap((row) => [row.row.title, row.needed]));
  const text = texts.join("\n");
  return GLOSSARY.filter(([term]) => new RegExp(`(?<![\\w/])${term}(?![\\w])`).test(text) || (term === "EAA" && /\bQEAA\b/.test(text)) || (term === "RPAC" && /\bWRP(AC|RC)\b/.test(text))).map(([term, definition]) => ({ term, definition }));
}
