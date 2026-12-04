import PDFDocument from "pdfkit";
import { ExportError } from "./exportModel.js";
import type {
  ExportArtifact,
  ExportAxisBlock,
  ExportCounts,
  ExportModel,
  ExportParentContext,
} from "./exportModel.js";
import { appliedStandardsLabel } from "./exportModel.js";
import {
  compareTone,
  groupChecks,
  missingEvidence,
  nextAction,
  formatFields,
  observationOf,
  splitObservations,
  prioritizedGroups,
  ruleSource,
  type CheckGroup,
  type ObservationField,
} from "./pdfDigest.js";
import { INTER_LINE_HEIGHT, printFonts, printTheme, type PrintFont, type PrintTone } from "./pdfTheme.js";

export interface PdfExportLimits {
  maxChecks: number;
  maxEvidenceBytes: number;
  maxOutputBytes: number;
  timeoutMs: number;
}

export const DEFAULT_PDF_LIMITS: PdfExportLimits = {
  maxChecks: 12_000,
  maxEvidenceBytes: 20 * 1024 * 1024,
  maxOutputBytes: 30 * 1024 * 1024,
  timeoutMs: 45_000,
};

const theme = printTheme;
const { color } = theme;

/** A4 page geometry in points. The running header and footer sit outside the content area. */
export const PDF_PAGE = {
  width: 595.28,
  height: 841.89,
  marginX: theme.space(16),
  contentTop: 66,
  contentBottom: 841.89 - 58,
  headerBaseline: 30,
  headerRule: 46,
  footerRule: 841.89 - 44,
  footerBaseline: 841.89 - 36,
} as const;

const contentWidth = PDF_PAGE.width - PDF_PAGE.marginX * 2;
const left = PDF_PAGE.marginX;

interface TextStyle {
  font: PrintFont;
  size: number;
  leading: number;
  color: string;
  tracking?: number;
}

const size = theme.size;
const style = {
  title: { font: "bold", size: size.title, leading: 28, color: color.heading },
  section: { font: "bold", size: size.section, leading: 24, color: color.heading },
  subsection: { font: "bold", size: size.subsection, leading: 18, color: color.heading },
  cardTitle: { font: "bold", size: size.cardTitle, leading: 16, color: color.ink },
  body: { font: "regular", size: size.body, leading: 15, color: color.ink },
  bodyStrong: { font: "semibold", size: size.body, leading: 15, color: color.ink },
  bodySubtle: { font: "regular", size: size.body, leading: 15, color: color.subtle },
  compact: { font: "regular", size: size.compact, leading: 13.5, color: color.ink },
  compactStrong: { font: "semibold", size: size.compact, leading: 13.5, color: color.ink },
  compactSubtle: { font: "regular", size: size.compact, leading: 13.5, color: color.subtle },
  data: { font: "data", size: size.compact, leading: 13.5, color: color.ink },
  dataStrong: { font: "dataSemibold", size: size.compact, leading: 13.5, color: color.ink },
  dataSubtle: { font: "data", size: size.compact, leading: 13.5, color: color.subtle },
  label: { font: "semibold", size: size.label, leading: 12, color: color.subtle },
  // Print adaptation: uppercase semibold without the web's +0.14em tracking, so the words extract and search as words.
  eyebrow: { font: "semibold", size: size.label, leading: 12, color: color.heading },
  chip: { font: "semibold", size: size.label, leading: 12, color: color.ink },
  metric: { font: "bold", size: size.section, leading: 22, color: color.ink },
  runner: { font: "medium", size: size.label, leading: 12, color: color.subtle },
  runnerData: { font: "data", size: size.label, leading: 12, color: color.subtle },
} satisfies Record<string, TextStyle>;

const TONE_LABEL: Record<PrintTone, string> = {
  fail: "Failed",
  warn: "Warning",
  pass: "Passed",
  not_applicable: "Not applicable",
  unresolved: "Unresolved",
};

/** One paragraph of a stacked block. */
interface Run {
  text: string;
  style: TextStyle;
  gapBefore?: number;
  indent?: number;
}

interface AnchorRef {
  key: string;
  page: number;
  x: number;
  y: number;
  width: number;
  style: TextStyle;
}

interface ContentsEntry {
  key: string;
  title: string;
  level: 1 | 2;
}

interface PdfContext {
  doc: PDFKit.PDFDocument;
  y: number;
  startedAt: number;
  lastYield: number;
  limits: PdfExportLimits;
  /** Page index (0-based) of each named anchor. */
  anchors: Map<string, number>;
  /** Page references drawn after pagination, once anchor pages are known. */
  refs: AnchorRef[];
  outline: Map<string, PDFKit.PDFOutline>;
  /** Pages that carry the running header and footer (every page except the cover). */
  firstRunningPage: number;
}

/**
 * Render the export model as a human report: a summary first page, contents,
 * prioritised findings, separate result axes, fixture groups, a compact
 * complete inventory and assessment details. It is a presentation of the
 * shared export model: no status, count or message is changed, every check
 * record stays identified by its stable ID, and the complete saved evidence
 * is left to the JSON export. Fonts come from the bundled Inter; no URL,
 * image, font or conversion service is fetched. Generation is chunked with
 * setImmediate yields and bounded before and after rendering, so a large
 * report fails explicitly instead of blocking the event loop or returning a
 * partial document.
 */
export async function renderExportPdf(model: ExportModel, limits: PdfExportLimits = DEFAULT_PDF_LIMITS): Promise<Buffer> {
  assertModelLimits(model, limits);
  const doc = new PDFDocument({
    size: "A4",
    // The bottom margin only stops PDFKit's own page breaks; the layout below paginates against PDF_PAGE.contentBottom.
    margins: { top: PDF_PAGE.contentTop, bottom: 20, left: PDF_PAGE.marginX, right: PDF_PAGE.marginX },
    bufferPages: true,
    compress: true,
    displayTitle: true,
    lang: "en",
    info: {
      Title: `Trust Inspector report — ${model.scope.identity.name}`,
      Author: model.tool.name,
      Subject: `${model.scope.title}. ${model.scope.statement}`,
      Creator: `${model.tool.name} ${model.tool.version}`,
      Producer: "pdfkit",
      Keywords: `EUDI trusted list, ${model.scope.kind}, export model v${model.exportVersion}`,
    },
  });
  // PDFKit accepts a parsed fontkit font at runtime; its type declarations list only paths and bytes.
  for (const [name, font] of Object.entries(printFonts)) doc.registerFont(name, font as unknown as PDFKit.Mixins.PDFFontSource);

  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));

  try {
    await renderDocument(doc, model, limits);
  } catch (error) {
    doc.removeAllListeners();
    doc.end();
    if (error instanceof ExportError) throw error;
    throw new ExportError("render_failed", `The PDF could not be rendered: ${error instanceof Error ? error.message : String(error)}`, 500);
  }

  let resolveBuffer!: (value: Buffer) => void;
  let rejectBuffer!: (reason: unknown) => void;
  const finished = new Promise<Buffer>((resolve, reject) => {
    resolveBuffer = resolve;
    rejectBuffer = reject;
  });
  doc.on("end", () => {
    const bytes = Buffer.concat(chunks);
    if (bytes.length > limits.maxOutputBytes) {
      rejectBuffer(new ExportError("too_large", `The PDF is ${bytes.length} bytes, above the ${limits.maxOutputBytes}-byte export limit. Narrow the scope or raise the limit.`));
      return;
    }
    resolveBuffer(bytes);
  });
  doc.on("error", (error: Error) => rejectBuffer(error));
  try {
    doc.end();
    return await finished;
  } catch (error) {
    if (error instanceof ExportError) throw error;
    throw new ExportError("render_failed", `The PDF stream failed: ${error instanceof Error ? error.message : String(error)}`, 500);
  }
}

function assertModelLimits(model: ExportModel, limits: PdfExportLimits): void {
  const entries = [
    ...model.artifacts.flatMap((artifact) => [
      ...artifact.checks,
      ...artifact.axisBlocks.flatMap((block) => block.checks),
    ]),
    ...model.fixtureGroups.flatMap((group) => group.checks),
  ];
  if (entries.length > limits.maxChecks) {
    throw new ExportError(
      "too_large",
      `The scope has ${entries.length} check records; the PDF limit is ${limits.maxChecks}. Narrow the scope, or raise the PDF export limit explicitly.`,
    );
  }
  let evidenceBytes = 0;
  for (const entry of entries) {
    if (entry.check.evidence === undefined) continue;
    try {
      evidenceBytes += Buffer.byteLength(JSON.stringify(entry.check.evidence) ?? String(entry.check.evidence));
    } catch {
      evidenceBytes += Buffer.byteLength(String(entry.check.evidence));
    }
  }
  const certificateBytes = model.evidenceAppendix.reduce((total, entry) => total + entry.bytes, 0);
  if (evidenceBytes + certificateBytes > limits.maxEvidenceBytes) {
    throw new ExportError(
      "too_large",
      `The scope contains more than ${limits.maxEvidenceBytes} bytes of check evidence. Narrow the scope or use the JSON export for the complete evidence.`,
    );
  }
}

/* ------------------------------------------------------------------ */
/* Document structure                                                  */
/* ------------------------------------------------------------------ */

interface ArtifactDigest {
  artifact: ExportArtifact;
  /** Finding groups: one rule family, status, severity and message. */
  groups: CheckGroup[];
  /** Inventory rows: one status, severity and message. */
  inventory: CheckGroup[];
  findings: CheckGroup[];
}

const SECTION = {
  findings: "Findings that need attention",
  axes: "Separate result axes",
  fixtures: "Fixture readiness and test scenarios",
  inventory: "Complete check inventory",
  details: "Assessment details",
  standards: "Standards and profiles available in this build",
  about: "About this report",
} as const;

async function renderDocument(doc: PDFKit.PDFDocument, model: ExportModel, limits: PdfExportLimits): Promise<void> {
  const context: PdfContext = {
    doc,
    y: PDF_PAGE.contentTop,
    startedAt: Date.now(),
    lastYield: Date.now(),
    limits,
    anchors: new Map(),
    refs: [],
    outline: new Map(),
    firstRunningPage: 1,
  };
  const digests: ArtifactDigest[] = model.artifacts.map((artifact) => {
    const groups = groupChecks(artifact.checks);
    return { artifact, groups, inventory: groupChecks(artifact.checks, { byFamily: false }), findings: prioritizedGroups(groups) };
  });
  const multiple = model.artifacts.length > 1;
  const contents = contentsPlan(model, digests, multiple);

  await drawCover(context, model, digests);
  const contentsPages = reserveContents(context, contents);

  if (model.artifacts.length > 0) {
    await drawFindings(context, digests, multiple);
    if (model.artifacts.some((artifact) => artifact.axisBlocks.length > 0)) await drawAxes(context, model, multiple);
  }
  if (model.fixtureGroups.length > 0) await drawFixtureGroups(context, model);
  if (model.artifacts.length > 0) {
    await drawInventory(context, digests, multiple);
    await drawDetails(context, model, multiple);
  } else {
    section(context, "inventory", SECTION.inventory);
    paragraph(context, "No artifacts were recorded in this scope.", style.body);
  }
  drawStandards(context, model);
  drawAbout(context, model);

  drawContents(context, contents, contentsPages);
  drawRefs(context);
  drawRunningHeadersAndFooters(context, model);
}

function contentsPlan(model: ExportModel, digests: ArtifactDigest[], multiple: boolean): ContentsEntry[] {
  const entries: ContentsEntry[] = [];
  const perArtifact = (prefix: string, filter: (digest: ArtifactDigest) => boolean = () => true) => {
    if (!multiple) return;
    for (const digest of digests.filter(filter)) {
      entries.push({ key: `${prefix}:${digest.artifact.index}:${digest.artifact.id}`, title: artifactHeading(digest.artifact), level: 2 });
    }
  };
  if (model.artifacts.length > 0) {
    entries.push({ key: "findings", title: SECTION.findings, level: 1 });
    perArtifact("findings");
    if (model.artifacts.some((artifact) => artifact.axisBlocks.length > 0)) {
      entries.push({ key: "axes", title: SECTION.axes, level: 1 });
      perArtifact("axes", (digest) => digest.artifact.axisBlocks.length > 0);
    }
  }
  if (model.fixtureGroups.length > 0) {
    entries.push({ key: "fixtures", title: SECTION.fixtures, level: 1 });
    model.fixtureGroups.forEach((group, index) => entries.push({ key: `fixture:${index}`, title: group.title, level: 2 }));
  }
  entries.push({ key: "inventory", title: SECTION.inventory, level: 1 });
  if (model.artifacts.length > 0) {
    perArtifact("inventory");
    entries.push({ key: "details", title: SECTION.details, level: 1 });
    perArtifact("details");
  }
  entries.push({ key: "standards", title: SECTION.standards, level: 1 });
  entries.push({ key: "about", title: SECTION.about, level: 1 });
  return entries;
}

function artifactHeading(artifact: ExportArtifact): string {
  const role = artifact.role === "index" ? "Index/root" : artifact.role === "child" ? `List ${artifact.index}` : "Artifact";
  return `${role} · ${artifact.identity.name}`;
}

/* ------------------------------------------------------------------ */
/* Cover                                                               */
/* ------------------------------------------------------------------ */

async function drawCover(context: PdfContext, model: ExportModel, digests: ArtifactDigest[]): Promise<void> {
  const { doc } = context;
  const bandTop = 0;
  const eyebrow = `Trust Inspector · ${scopeName(model)}`.toUpperCase();
  const title = model.scope.identity.name;
  const subtitle = coverSubtitle(model);
  const basis = `Name: ${model.scope.identity.basisLabel}.`;
  const innerTop = 40;
  const titleHeight = measure(doc, title, style.title, contentWidth);
  const bandBottom =
    innerTop +
    style.eyebrow.leading +
    theme.space(2) +
    titleHeight +
    theme.space(2) +
    measure(doc, subtitle, style.body, contentWidth) +
    theme.space(1) +
    measure(doc, basis, style.compactSubtle, contentWidth) +
    theme.space(6);
  doc.save().rect(0, bandTop, PDF_PAGE.width, bandBottom).fill(color.surface).restore();
  let y = innerTop;
  y = put(doc, eyebrow, style.eyebrow, left, y, contentWidth) + theme.space(2);
  y = put(doc, title, style.title, left, y, contentWidth) + theme.space(2);
  y = put(doc, subtitle, style.body, left, y, contentWidth) + theme.space(1);
  put(doc, basis, style.compactSubtle, left, y, contentWidth);
  context.y = bandBottom + theme.space(5);
  addOutline(context, "cover", "Summary", 1);

  keyValues(context, coverFacts(model));
  context.y += theme.space(5);

  subsection(context, `Status of ${model.counts.total} check records`);
  metricTiles(context, model.counts);
  const breakdown = unresolvedBreakdown(model.counts);
  const notes = [
    `Not applicable is a completed applicability decision, not unfinished work. ${breakdown}`,
    ...(model.axes.length > 0
      ? ["Separate result axes (named pilot profile, scoped trust context, TS 119 615 coverage, runtime evidence) are reported on their own and are not included in these counts."]
      : []),
  ];
  for (const note of notes) paragraph(context, note, style.compactSubtle, { gapAfter: theme.space(1) });
  context.y += theme.space(4);

  drawMainProblems(context, digests);
  context.y += theme.space(4);

  if (model.artifacts.length > 1) {
    subsection(context, "Lists in this run", 90);
    await drawTable(
      context,
      [
        { header: "List", width: 230 },
        { header: "Fetch", width: 92 },
        { header: "Results", width: contentWidth - 322 },
      ],
      digests.map(({ artifact }) => ({
        tone: worstTone(artifact.counts),
        cells: [
          [
            { text: artifactHeading(artifact), style: style.compactStrong, indent: 13 },
            { text: softWrap(artifact.source), style: style.dataSubtle, indent: 13 },
          ],
          [{ text: artifact.fetch.attempted ? (artifact.fetch.ok ? `ok (HTTP ${artifact.fetch.status ?? "?"})` : `failed${artifact.fetch.status ? ` (HTTP ${artifact.fetch.status})` : ""}`) : "not attempted", style: style.compact }],
          [{ text: `${artifact.counts.byStatus.fail ?? 0} failed · ${artifact.counts.byStatus.warn ?? 0} warnings · ${artifact.counts.unresolved} unresolved, of ${artifact.counts.total} records`, style: style.compact }],
        ],
      })),
    );
    context.y += theme.space(4);
  }

  subsection(context, "Material limitations");
  bullets(context, materialLimitations(model), style.compact);
  await yieldToEventLoop(context);
}

function scopeName(model: ExportModel): string {
  if (model.scope.kind === "full") return "Full-analysis report";
  if (model.scope.kind === "artifact") return "Standalone artifact report";
  return model.scope.role === "index" ? "Per-list report · index/root" : "Per-list report";
}

function coverSubtitle(model: ExportModel): string {
  if (model.scope.kind === "full") {
    const children = model.artifacts.filter((artifact) => artifact.role === "child");
    const failed = children.filter((artifact) => artifact.fetch.attempted && !artifact.fetch.ok).length;
    const index = model.artifacts.some((artifact) => artifact.role === "index") ? "the index/root assessment and " : "";
    return `Full analysis of ${index}${children.length} pointed list${children.length === 1 ? "" : "s"}${failed > 0 ? `, ${failed} of which could not be fetched` : ""}.`;
  }
  if (model.scope.kind === "artifact") return "One artifact assessed on its own, without a parent LoTL.";
  const parent = model.parentContext?.lotl.schemeName ?? model.input.source;
  return model.scope.role === "index" ? `The index/root list of this run (${model.input.source}).` : `A list pointed to by ${parent}. Only this list's own assessment is reported; no parent trust is inherited.`;
}

function coverFacts(model: ExportModel): Array<[string, string, TextStyle?]> {
  const artifact = model.scope.kind === "full" ? undefined : model.artifacts[0];
  const facts: Array<[string, string, TextStyle?]> = [];
  if (artifact) {
    facts.push(
      [model.scope.kind === "artifact" ? "Artifact source" : "Assessed list source", artifact.source, style.data],
      [model.scope.kind === "artifact" ? "Artifact SHA-256" : "Assessed list SHA-256", artifact.inputSha256 ?? "not recorded", style.data],
      ["Fetch", describeFetch(artifact)],
      ["Result ID", artifact.id, style.data],
    );
  }
  if (model.scope.kind === "list") {
    const parent = model.parentContext;
    facts.push(
      ["Run input (parent LoTL)", `${parent?.lotl.schemeName ? `${parent.lotl.schemeName} · ` : ""}${model.input.source}`, style.data],
      ["Run input SHA-256", model.input.sha256 ?? "not recorded", style.data],
    );
  } else if (model.scope.kind === "full") {
    facts.push(
      ["Run input", model.input.source, style.data],
      ["Run input SHA-256", model.input.sha256 ?? "not recorded", style.data],
      ["Lists in scope", `${model.artifacts.length} (index/root and pointed lists, including failed fetches)`],
    );
  }
  facts.push(
    ["Assessed", formatTime(model.assessmentTime), style.data],
    ["Assessment build", describeBuild(model.tool), style.data],
    ["Standards applied", appliedSummary(model)],
    ["Application profile", profileSummary(model)],
  );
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
  if (counts.size === 0) return "none recorded for the artifacts in this scope";
  const total = model.artifacts.length;
  return [...counts.entries()].map(([name, count]) => (total > 1 ? `${name} (${count} of ${total} lists)` : name)).join("; ");
}

function profileSummary(model: ExportModel): string {
  const profiles = [...new Set(model.artifacts.map((artifact) => artifact.verdicts.aptitudeProfile?.profileId).filter(Boolean))];
  if (profiles.length === 0) return "none selected (strict ETSI and reference-profile checks only)";
  return `${profiles.join(", ")}, an explicitly selected pilot profile reported as a separate axis; it does not change the strict counts and is not an official EU qualification`;
}

/** The marker for a list's overall result: its most severe recorded outcome. */
function worstTone(counts: ExportCounts): PrintTone {
  if ((counts.byStatus.fail ?? 0) > 0) return "fail";
  if ((counts.byStatus.warn ?? 0) > 0) return "warn";
  if (counts.unresolved > 0) return "unresolved";
  return (counts.byStatus.pass ?? 0) > 0 ? "pass" : "not_applicable";
}

function unresolvedBreakdown(counts: ExportCounts): string {
  const parts = counts.statuses.filter((status) => status.unresolved).map((status) => `${status.label} ${status.count}`);
  return parts.length > 0 ? `Unresolved ${counts.unresolved} = ${parts.join(" + ")}.` : "No result is unresolved.";
}

function metricTiles(context: PdfContext, counts: ExportCounts): void {
  const { doc } = context;
  const tiles: Array<{ tone: PrintTone; label: string; value: number }> = [
    { tone: "fail", label: "Failed", value: counts.byStatus.fail ?? 0 },
    { tone: "warn", label: "Warnings", value: counts.byStatus.warn ?? 0 },
    { tone: "pass", label: "Passed", value: counts.byStatus.pass ?? 0 },
    { tone: "not_applicable", label: "Not applicable", value: counts.notApplicable },
    { tone: "unresolved", label: "Unresolved", value: counts.unresolved },
  ];
  const gap = theme.space(2);
  const width = (contentWidth - gap * (tiles.length - 1)) / tiles.length;
  const pad = theme.space(3);
  const labelHeight = Math.max(...tiles.map((tile) => measure(doc, tile.label, style.compactStrong, width - pad * 2 - 13)));
  const height = pad * 2 + labelHeight + style.metric.leading;
  ensureSpace(context, height + theme.space(3));
  const y = context.y;
  tiles.forEach((tile, index) => {
    const x = left + index * (width + gap);
    const tone = theme.tone[tile.tone];
    doc.save().roundedRect(x, y, width, height, 4.5).fill(tone.surface).restore();
    marker(doc, tile.tone, x + pad, y + pad + 2.5, 9);
    put(doc, tile.label, { ...style.compactStrong, color: tone.text }, x + pad + 13, y + pad, width - pad * 2 - 13);
    put(doc, String(tile.value), style.metric, x + pad, y + pad + labelHeight, width - pad * 2);
  });
  context.y = y + height + theme.space(3);
}

function drawMainProblems(context: PdfContext, digests: ArtifactDigest[]): void {
  subsection(context, "Main observed problems");
  const aggregated = new Map<string, { group: CheckGroup; records: number; lists: Set<string>; key: string }>();
  for (const digest of digests) {
    digest.findings.forEach((group, index) => {
      if (group.tone !== "fail" && group.tone !== "warn") return;
      const id = `${group.status}\u0000${group.family}\u0000${group.message}`;
      const existing = aggregated.get(id);
      if (existing) {
        existing.records += group.entries.length;
        existing.lists.add(digest.artifact.id);
        return;
      }
      aggregated.set(id, { group, records: group.entries.length, lists: new Set([digest.artifact.id]), key: findingKey(digest.artifact, index) });
    });
  }
  const top = [...aggregated.values()]
    .sort((a, b) => compareTone(a.group.tone, b.group.tone) || b.records - a.records)
    .slice(0, 6);
  if (top.length === 0) {
    const unresolved = digests.reduce((total, digest) => total + digest.artifact.counts.unresolved, 0);
    paragraph(
      context,
      unresolved > 0
        ? `No failed or warning results were recorded. ${unresolved} result${unresolved === 1 ? " is" : "s are"} unresolved; see ${SECTION.findings.toLowerCase()}.`
        : "No failed, warning or unresolved results were recorded.",
      style.body,
    );
    return;
  }
  const total = [...aggregated.values()].length;
  paragraph(
    context,
    `${top.length === total ? "All" : `The ${top.length} largest of`} ${total} failing or warning rule group${total === 1 ? "" : "s"}, by number of records. Each is detailed under ${SECTION.findings.toLowerCase()}.`,
    style.compactSubtle,
    { gapAfter: theme.space(2) },
  );
  const refWidth = 40;
  const textX = left + 16;
  const textWidth = contentWidth - 16 - refWidth - theme.space(2);
  for (const item of top) {
    const where = item.lists.size > 1 ? ` in ${item.lists.size} lists` : "";
    const head = `${item.records} ${item.group.statusLabel.toLowerCase()} record${item.records === 1 ? "" : "s"}${where} · ${item.group.title}`;
    const run: Run[] = [
      { text: head, style: style.bodyStrong },
      { text: item.group.message, style: style.compact },
    ];
    const height = stackHeight(context.doc, run, textWidth);
    ensureSpace(context, height + theme.space(2));
    const y = context.y;
    marker(context.doc, item.group.tone, left, y + 3, 10);
    drawStack(context.doc, run, textX, y, textWidth);
    context.refs.push({ key: item.key, page: currentPage(context), x: left + contentWidth - refWidth, y, width: refWidth, style: style.dataSubtle });
    context.y = y + height + theme.space(2);
  }
}

function materialLimitations(model: ExportModel): string[] {
  const failed = model.artifacts.filter((artifact) => artifact.fetch.attempted && !artifact.fetch.ok);
  return [
    ...model.limitations,
    ...(failed.length > 0
      ? [`${failed.length} list${failed.length === 1 ? "" : "s"} could not be fetched: ${failed.map((artifact) => artifact.identity.name).join("; ")}. Their content-dependent checks report the fetch failure instead of a verdict.`]
      : []),
    "This PDF is the human summary. The complete saved evidence for every check is in the JSON export of the same scope, where each record carries the stable check ID shown here.",
  ];
}

/* ------------------------------------------------------------------ */
/* Contents                                                            */
/* ------------------------------------------------------------------ */

function contentsEntryStyle(entry: ContentsEntry): TextStyle {
  return entry.level === 1 ? style.bodyStrong : style.compact;
}

interface ContentsLayout {
  slots: Array<{ pageOffset: number; y: number; height: number }>;
  titleY: number;
  pages: number;
  endY: number;
}

/** Where the contents title and every entry go, starting at `startY`; reservation and drawing share it. */
function layoutContents(doc: PDFKit.PDFDocument, entries: ContentsEntry[], startY: number): ContentsLayout {
  let y = startY + measure(doc, "Contents", style.section, contentWidth) + theme.space(3);
  let pageOffset = 0;
  const slots: ContentsLayout["slots"] = [];
  for (const entry of entries) {
    const indent = entry.level === 1 ? 0 : 14;
    const height = measure(doc, entry.title, contentsEntryStyle(entry), contentWidth - 60 - indent) + theme.space(1);
    const before = entry.level === 1 ? theme.space(2) : 0;
    if (y + before + height > PDF_PAGE.contentBottom) {
      pageOffset += 1;
      y = PDF_PAGE.contentTop;
    } else {
      y += before;
    }
    slots.push({ pageOffset, y, height });
    y += height;
  }
  return { slots, titleY: startY, pages: pageOffset + 1, endY: y };
}

/** Reserve room for the contents: after the summary when it fits there, otherwise on its own pages. */
function reserveContents(context: PdfContext, entries: ContentsEntry[]): { page: number; startY: number } {
  const { doc } = context;
  const inline = context.y + theme.space(8);
  const inlineLayout = layoutContents(doc, entries, inline);
  if (inlineLayout.pages === 1) {
    const reservation = { page: currentPage(context), startY: inline };
    context.y = inlineLayout.endY;
    return reservation;
  }
  newPage(context);
  const reservation = { page: currentPage(context), startY: PDF_PAGE.contentTop };
  const layout = layoutContents(doc, entries, PDF_PAGE.contentTop);
  for (let index = 1; index < layout.pages; index += 1) newPage(context);
  context.y = layout.endY;
  return reservation;
}

function drawContents(context: PdfContext, entries: ContentsEntry[], reservation: { page: number; startY: number }): void {
  const { doc } = context;
  const layout = layoutContents(doc, entries, reservation.startY);
  doc.switchToPage(reservation.page);
  if (reservation.startY > PDF_PAGE.contentTop) {
    const rule = reservation.startY - theme.space(4);
    doc.save().moveTo(left, rule).lineTo(left + contentWidth, rule).lineWidth(0.5).strokeColor(color.rule).stroke().restore();
  }
  put(doc, "Contents", style.section, left, layout.titleY, contentWidth);
  entries.forEach((entry, index) => {
    const slot = layout.slots[index];
    doc.switchToPage(reservation.page + slot.pageOffset);
    const indent = entry.level === 1 ? 0 : 14;
    put(doc, entry.title, contentsEntryStyle(entry), left + indent, slot.y, contentWidth - 60 - indent);
    const page = context.anchors.get(entry.key);
    put(doc, page === undefined ? "" : String(page + 1), { ...style.data, font: entry.level === 1 ? "dataSemibold" : "data" }, left + contentWidth - 50, slot.y, 50, "right");
    if (page !== undefined) doc.goTo(left, slot.y, contentWidth, slot.height, anchorName(entry.key));
  });
}

function drawRefs(context: PdfContext): void {
  for (const ref of context.refs) {
    const page = context.anchors.get(ref.key);
    if (page === undefined) continue;
    context.doc.switchToPage(ref.page);
    put(context.doc, `p. ${page + 1}`, ref.style, ref.x, ref.y + 1, ref.width, "right");
    context.doc.goTo(ref.x, ref.y, ref.width, ref.style.leading, anchorName(ref.key));
  }
}

/* ------------------------------------------------------------------ */
/* Findings                                                            */
/* ------------------------------------------------------------------ */

function findingKey(artifact: ExportArtifact, index: number): string {
  return `finding:${artifact.index}:${artifact.id}:${index}`;
}

async function drawFindings(context: PdfContext, digests: ArtifactDigest[], multiple: boolean): Promise<void> {
  section(context, "findings", SECTION.findings);
  paragraph(
    context,
    "Failures first, then warnings, then results that could not be decided. Records sharing one rule, status and recorded message are shown together, and every record is listed by its stable check ID. Passed and not-applicable records are listed in the complete inventory.",
    style.bodySubtle,
    { gapAfter: theme.space(4) },
  );
  for (const digest of digests) {
    const { artifact, findings } = digest;
    if (multiple) artifactSubsection(context, `findings:${artifact.index}:${artifact.id}`, artifact);
    const shown = findings.reduce((total, group) => total + group.entries.length, 0);
    paragraph(context, findingsSummary(artifact.counts, findings, shown), style.compactSubtle, { gapAfter: theme.space(3), keepWithNext: 60 });
    if (findings.length === 0) {
      paragraph(context, "No failed, warning or unresolved results were recorded for this list.", style.body, { gapAfter: theme.space(4) });
      continue;
    }
    for (const [index, group] of findings.entries()) {
      await drawFindingCard(context, group, findingKey(artifact, index));
    }
  }
}

function findingsSummary(counts: ExportCounts, findings: CheckGroup[], shown: number): string {
  const parts = [
    `${counts.byStatus.fail ?? 0} failed`,
    `${counts.byStatus.warn ?? 0} warnings`,
    `${counts.unresolved} unresolved`,
  ];
  return `${parts.join(" · ")} of ${counts.total} check records: ${shown} record${shown === 1 ? "" : "s"} in ${findings.length} group${findings.length === 1 ? "" : "s"} below.`;
}

interface CardRow {
  label: string;
  runs: Run[];
}

async function drawFindingCard(context: PdfContext, group: CheckGroup, key: string): Promise<void> {
  const rows: CardRow[] = [];
  const single = group.entries.length === 1;
  rows.push({ label: "Observed", runs: [{ text: group.message, style: style.body }] });
  const missing = missingEvidence(group);
  if (missing) rows.push({ label: "What is missing", runs: [{ text: missing, style: style.body }] });
  rows.push({ label: "Next action", runs: [{ text: nextAction(group), style: style.body }] });
  const source = ruleSource(group);
  if (source) rows.push({ label: "Rule source", runs: [{ text: source, style: style.compact }] });
  for (const axis of group.explanation.axes) {
    rows.push({ label: `Axis ${axis.axis}`, runs: [{ text: `${axis.label}${axis.detail ? ` — ${axis.detail}` : ""}`, style: style.compact }] });
  }

  const observations = group.entries.map((entry) => observationOf(entry.check.evidence));
  const partial = observations.some((item) => item.partial);
  const { shared, own } = splitObservations(observations);
  let records: RecordList | undefined;
  if (single) {
    rows.push({ label: "Check ID", runs: [{ text: group.entries[0].check.id, style: style.dataStrong }] });
    if (shared.length > 0) rows.push({ label: "Evidence", runs: [{ text: softWrap(formatFields(shared)), style: style.compact }] });
  } else {
    if (shared.length > 0) rows.push({ label: "Evidence (all)", runs: [{ text: softWrap(formatFields(shared)), style: style.compact }] });
    records = own.every((fields) => fields.length === 0)
      ? { kind: "ids", runs: [{ text: group.entries.map((entry) => entry.check.id).join(", "), style: style.data }] }
      : { kind: "rows", rows: recordRows(group, own) };
  }
  if (partial) {
    rows.push({ label: "Full evidence", runs: [{ text: `Complete values are in the JSON export, under ${single ? "this check ID" : "each check ID"}.`, style: style.compactSubtle }] });
  }
  await drawCard(context, group, key, rows, records);
}

/** The affected records of a group: one list of IDs, or one row per record with its own evidence. */
type RecordList = { kind: "ids"; runs: Run[] } | { kind: "rows"; rows: Array<{ ids: string; text: string }> };

/** Records whose own evidence summary is identical share one row, in recorded order. */
function recordRows(group: CheckGroup, own: ObservationField[][]): Array<{ ids: string; text: string }> {
  const rows = new Map<string, string[]>();
  group.entries.forEach((entry, index) => {
    const text = own[index].length > 0 ? softWrap(formatFields(own[index])) : "No further evidence was recorded for these records.";
    rows.set(text, [...(rows.get(text) ?? []), entry.check.id]);
  });
  return [...rows.entries()].map(([text, ids]) => ({ ids: ids.join(", "), text }));
}

/**
 * A finding card: status chip, bold title, labelled rows and the affected
 * records. It breaks between rows and inside the record list; each page
 * segment keeps its status stripe, and a continuation repeats the title.
 */
async function drawCard(context: PdfContext, group: CheckGroup, key: string, rows: CardRow[], records: RecordList | undefined): Promise<void> {
  const { doc } = context;
  const pad = theme.space(3);
  const stripe = 3;
  const innerX = left + stripe + pad;
  const innerWidth = contentWidth - stripe - pad * 2;
  const labelWidth = 92;
  const valueX = innerX + labelWidth;
  const valueWidth = innerWidth - labelWidth;
  const tone = theme.tone[group.tone];
  const chipHeight = 16;
  const category = group.entries[0].check.category;
  const origin = group.standard ?? (category ? `Category ${category}` : "Inspector check");
  const eyebrow = group.entries.length > 1 ? `${origin} · rule family ${group.family}` : origin;
  const headerRuns: Run[] = [
    { text: group.title, style: style.cardTitle, gapBefore: theme.space(2) },
    { text: eyebrow, style: style.dataSubtle, gapBefore: theme.space(1) },
  ];
  const headerHeight = chipHeight + stackHeight(doc, headerRuns, innerWidth);
  const rowHeights = rows.map((row) => Math.max(measure(doc, row.label, style.label, labelWidth - theme.space(2)), stackHeight(doc, row.runs, valueWidth)));
  const recordsLabel = `Affected records (${group.entries.length})`;

  ensureSpace(context, pad + headerHeight + theme.space(3) + (rowHeights[0] ?? 0) + pad);
  let segmentTop = context.y;
  anchor(context, key);

  const closeSegment = (bottom: number) => {
    doc.save().rect(left, segmentTop, stripe, bottom - segmentTop).fill(tone.marker).restore();
    doc.save().rect(left + stripe, segmentTop, contentWidth - stripe, bottom - segmentTop).lineWidth(0.5).strokeColor(color.rule).stroke().restore();
  };
  const breakPage = () => {
    closeSegment(context.y + pad);
    newPage(context);
    segmentTop = context.y;
    context.y += pad;
    const continued = `${group.title} — continued (${group.statusLabel})`;
    context.y = put(doc, continued, style.compactStrong, innerX, context.y, innerWidth) + theme.space(2);
  };
  const room = () => PDF_PAGE.contentBottom - pad - context.y;

  context.y += pad;
  statusChip(doc, group.tone, group.statusLabel, innerX, context.y);
  const severity = group.severity ? `Severity ${group.severity}` : "";
  const countText = `${group.entries.length} record${group.entries.length === 1 ? "" : "s"}`;
  put(doc, severity, style.compactSubtle, innerX + chipWidth(doc, group.statusLabel) + theme.space(2), context.y + 1.5, innerWidth / 2);
  put(doc, countText, style.compactStrong, innerX, context.y + 1.5, innerWidth, "right");
  context.y = drawStack(doc, headerRuns, innerX, context.y + chipHeight, innerWidth) + theme.space(3);

  const pageRoom = PDF_PAGE.contentBottom - PDF_PAGE.contentTop - pad * 2;
  rows.forEach((row, index) => {
    let runs = row.runs;
    let height = rowHeights[index];
    while (runs.length > 0) {
      if (height <= room()) {
        put(doc, row.label, style.label, innerX, context.y + 1.5, labelWidth - theme.space(2));
        drawStack(doc, runs, valueX, context.y, valueWidth);
        context.y += height + theme.space(2);
        break;
      }
      // A row that fits a fresh page moves there whole; only a row taller than half a page is split between lines.
      const [head, tail] = height > pageRoom / 2 ? takeStack(doc, runs, valueWidth, room()) : [[], runs];
      if (head.length === 0) {
        breakPage();
        continue;
      }
      put(doc, row.label, style.label, innerX, context.y + 1.5, labelWidth - theme.space(2));
      context.y = drawStack(doc, head, valueX, context.y, valueWidth);
      runs = tail;
      height = stackHeight(doc, runs, valueWidth);
      breakPage();
    }
  });

  if (records) {
    if (style.label.leading + style.data.leading * 2 > room()) breakPage();
    context.y = put(doc, recordsLabel, style.label, innerX, context.y + theme.space(1), innerWidth) + theme.space(1);
    if (records.kind === "ids") {
      let remaining = records.runs;
      while (remaining.length > 0) {
        const [head, tail] = takeStack(doc, remaining, innerWidth, room());
        if (head.length === 0) {
          breakPage();
          continue;
        }
        context.y = drawStack(doc, head, innerX, context.y, innerWidth);
        remaining = tail;
        if (remaining.length > 0) breakPage();
        await yieldToEventLoop(context);
      }
    } else {
      const idWidth = 200;
      const textX = innerX + idWidth + theme.space(3);
      const textWidth = innerWidth - idWidth - theme.space(3);
      const pageRoom = PDF_PAGE.contentBottom - PDF_PAGE.contentTop - pad * 2;
      for (const [index, record] of records.rows.entries()) {
        let cells: [Run[], Run[]] = [[{ text: record.ids, style: style.dataStrong }], [{ text: record.text, style: style.compact }]];
        while (cells[0].length > 0 || cells[1].length > 0) {
          const height = Math.max(stackHeight(doc, cells[0], idWidth), stackHeight(doc, cells[1], textWidth));
          if (height <= room()) {
            drawStack(doc, cells[0], innerX, context.y, idWidth);
            drawStack(doc, cells[1], textX, context.y, textWidth);
            context.y += height + theme.space(1);
            break;
          }
          // A short row moves to the next page whole; a row with many IDs is split between lines.
          const ids = height > pageRoom / 2 ? takeStack(doc, cells[0], idWidth, room()) : [[], cells[0]];
          const text = height > pageRoom / 2 ? takeStack(doc, cells[1], textWidth, room()) : [[], cells[1]];
          if (ids[0].length > 0 || text[0].length > 0) {
            const used = Math.max(drawStack(doc, ids[0], innerX, context.y, idWidth), drawStack(doc, text[0], textX, context.y, textWidth));
            context.y = used;
            cells = [ids[1], text[1]];
          }
          breakPage();
        }
        if (index % 50 === 49) await yieldToEventLoop(context);
      }
    }
  }
  context.y += pad;
  closeSegment(context.y);
  context.y += theme.space(4);
  await yieldToEventLoop(context);
}

function chipWidth(doc: PDFKit.PDFDocument, label: string): number {
  applyStyle(doc, style.chip);
  return doc.widthOfString(label) + 9 + theme.space(2) * 2 + 4;
}

function statusChip(doc: PDFKit.PDFDocument, tone: PrintTone, label: string, x: number, y: number): void {
  const toneStyle = theme.tone[tone];
  const width = chipWidth(doc, label);
  doc.save().roundedRect(x, y, width, 16, 3).fill(toneStyle.surface).restore();
  marker(doc, tone, x + theme.space(2), y + 3.5, 9);
  put(doc, label, { ...style.chip, color: toneStyle.text }, x + theme.space(2) + 13, y + 2, width);
}

/**
 * A status marker whose shape, not only its colour, carries the outcome so it
 * survives grayscale printing: a crossed disc (failed), a triangle with a bar
 * (warning), a ticked disc (passed), a hollow disc with a dash (not
 * applicable) and a hollow diamond (unresolved).
 */
function marker(doc: PDFKit.PDFDocument, tone: PrintTone, x: number, y: number, diameter: number): void {
  const toneStyle = theme.tone[tone];
  const r = diameter / 2;
  const cx = x + r;
  const cy = y + r;
  doc.save();
  if (tone === "fail") {
    doc.circle(cx, cy, r).fill(toneStyle.marker);
    const d = r * 0.45;
    doc.moveTo(cx - d, cy - d).lineTo(cx + d, cy + d).moveTo(cx + d, cy - d).lineTo(cx - d, cy + d).lineWidth(1.3).strokeColor(color.page).stroke();
  } else if (tone === "warn") {
    doc.polygon([cx, y], [x + diameter, y + diameter], [x, y + diameter]).lineJoin("round").lineWidth(0.8).fillAndStroke(toneStyle.marker, toneStyle.outline);
    doc.moveTo(cx, y + diameter * 0.35).lineTo(cx, y + diameter * 0.68).lineWidth(1.2).strokeColor(color.ink).stroke();
    doc.circle(cx, y + diameter * 0.84, 0.6).fill(color.ink);
  } else if (tone === "pass") {
    doc.circle(cx, cy, r).fill(toneStyle.marker);
    doc.moveTo(cx - r * 0.5, cy).lineTo(cx - r * 0.12, cy + r * 0.4).lineTo(cx + r * 0.52, cy - r * 0.38).lineWidth(1.3).lineJoin("round").strokeColor(color.page).stroke();
  } else if (tone === "not_applicable") {
    doc.circle(cx, cy, r - 0.5).lineWidth(1).strokeColor(toneStyle.marker).stroke();
    doc.moveTo(cx - r * 0.45, cy).lineTo(cx + r * 0.45, cy).lineWidth(1.2).strokeColor(toneStyle.marker).stroke();
  } else {
    doc.polygon([cx, y + 0.5], [x + diameter - 0.5, cy], [cx, y + diameter - 0.5], [x + 0.5, cy]).lineWidth(1.2).strokeColor(toneStyle.marker).stroke();
    doc.circle(cx, cy, 1.1).fill(toneStyle.marker);
  }
  doc.restore();
}

/* ------------------------------------------------------------------ */
/* Separate result axes and fixture groups                             */
/* ------------------------------------------------------------------ */

async function drawAxes(context: PdfContext, model: ExportModel, multiple: boolean): Promise<void> {
  section(context, "axes", SECTION.axes);
  paragraph(
    context,
    "These results are displayed next to, never merged into, the strict ETSI findings. They are not counted in the status summary, a pilot pass cannot erase a strict deviation, and no axis is an official EU qualification.",
    style.bodySubtle,
    { gapAfter: theme.space(4) },
  );
  for (const artifact of model.artifacts.filter((item) => item.axisBlocks.length > 0)) {
    if (multiple) artifactSubsection(context, `axes:${artifact.index}:${artifact.id}`, artifact);
    for (const [index, axis] of artifact.axisBlocks.entries()) {
      await drawAxis(context, artifact, axis, index);
    }
  }
}

async function drawAxis(context: PdfContext, artifact: ExportArtifact, axis: ExportAxisBlock, index: number): Promise<void> {
  subsection(context, axis.title, 140);
  axisChip(context, axis);
  callout(context, axis.statement);
  keyValues(context, axis.details.map((detail) => [detail.label, detail.value] as [string, string]));
  if (axis.limitations.length > 0) {
    paragraph(context, "Axis limitations", style.compactStrong, { keepWithNext: 30 });
    bullets(context, axis.limitations, style.compact);
  }
  paragraph(context, countsLine(axis.counts, "axis check records"), style.compactSubtle, { gapAfter: theme.space(3) });
  const groups = groupChecks(axis.checks);
  for (const [groupIndex, group] of prioritizedGroups(groups).entries()) {
    await drawFindingCard(context, group, `axis-finding:${artifact.id}:${index}:${groupIndex}`);
  }
  await inventoryTable(context, groupChecks(axis.checks, { byFamily: false }));
  context.y += theme.space(4);
}

function axisChip(context: PdfContext, axis: ExportAxisBlock): void {
  const { doc } = context;
  const text = `Axis ${axis.axis} · status ${axis.status}`;
  applyStyle(doc, style.dataStrong);
  const width = doc.widthOfString(text) + theme.space(3) * 2;
  ensureSpace(context, 20);
  doc.save().roundedRect(left, context.y, Math.min(width, contentWidth), 18, 3).fill(color.tableHeader).restore();
  put(doc, text, { ...style.dataStrong, color: color.heading }, left + theme.space(3), context.y + 2.5, contentWidth - theme.space(3) * 2);
  context.y += 18 + theme.space(2);
}

function callout(context: PdfContext, text: string): void {
  const { doc } = context;
  const pad = theme.space(3);
  const height = measure(doc, text, style.body, contentWidth - pad * 2 - 3) + pad * 2;
  ensureSpace(context, height);
  const y = context.y;
  doc.save().rect(left, y, contentWidth, height).fill(color.surface).restore();
  doc.save().rect(left, y, 3, height).fill(color.heading).restore();
  put(doc, text, style.body, left + 3 + pad, y + pad, contentWidth - pad * 2 - 3);
  context.y = y + height + theme.space(3);
}

async function drawFixtureGroups(context: PdfContext, model: ExportModel): Promise<void> {
  section(context, "fixtures", SECTION.fixtures);
  paragraph(context, "Report-level groups that describe test inputs and scenarios. They are counted in the status summary, as on screen, and they are not production trust decisions.", style.bodySubtle, {
    gapAfter: theme.space(4),
  });
  for (const [index, group] of model.fixtureGroups.entries()) {
    subsection(context, group.title, 100, `fixture:${index}`);
    paragraph(context, group.description, style.body, { gapAfter: theme.space(1) });
    paragraph(context, countsLine(group.counts, "check records"), style.compactSubtle, { gapAfter: theme.space(3) });
    const groups = groupChecks(group.checks);
    for (const [groupIndex, item] of prioritizedGroups(groups).entries()) {
      await drawFindingCard(context, item, `fixture-finding:${index}:${groupIndex}`);
    }
    if (group.checks.length === 0) paragraph(context, "No checks were recorded in this group.", style.body);
    else await inventoryTable(context, groupChecks(group.checks, { byFamily: false }));
    context.y += theme.space(4);
  }
}

function countsLine(counts: ExportCounts, noun: string): string {
  if (counts.total === 0) return `0 ${noun}.`;
  const parts = counts.statuses.map((status) => `${status.label} ${status.count}`);
  return `${counts.total} ${noun}: ${parts.join(" · ")}. Unresolved ${counts.unresolved}.`;
}

/* ------------------------------------------------------------------ */
/* Inventory                                                           */
/* ------------------------------------------------------------------ */

async function drawInventory(context: PdfContext, digests: ArtifactDigest[], multiple: boolean): Promise<void> {
  section(context, "inventory", SECTION.inventory);
  paragraph(
    context,
    "Every recorded strict and reference-profile check record, in recorded order. Records that share a rule family, status, severity and recorded message share one row, which lists each record by its stable check ID; the row's record count is exact. Separate result axes and fixture groups list their own records in their sections.",
    style.bodySubtle,
    { gapAfter: theme.space(4) },
  );
  for (const digest of digests) {
    if (multiple) artifactSubsection(context, `inventory:${digest.artifact.index}:${digest.artifact.id}`, digest.artifact);
    paragraph(context, `${digest.artifact.counts.total} check records in ${digest.inventory.length} rows.`, style.compactSubtle, { gapAfter: theme.space(2), keepWithNext: 60 });
    await inventoryTable(context, digest.inventory);
    context.y += theme.space(5);
  }
}

interface TableColumn {
  header: string;
  width: number;
}

interface TableRow {
  cells: Run[][];
  /** Draws a marker beside the first cell. */
  tone?: PrintTone;
  /** Lines drawn across the full row width below the cells, such as a long list of check IDs. */
  tail?: Run[];
}

async function inventoryTable(context: PdfContext, groups: CheckGroup[]): Promise<void> {
  if (groups.length === 0) return;
  const statusWidth = 112;
  const columns: TableColumn[] = [
    { header: "Status", width: statusWidth },
    { header: "Recorded result and check IDs", width: contentWidth - statusWidth },
  ];
  const rows: TableRow[] = groups.map((group) => {
    const ids: Run = { text: group.entries.map((entry) => entry.check.id).join(", "), style: style.dataSubtle, gapBefore: theme.space(1) };
    // Up to three IDs stay beside the result; a longer list runs across the full row width.
    const wide = group.entries.length > 3;
    return {
      tone: group.tone,
      cells: [
        [
          { text: group.statusLabel, style: { ...style.compactStrong, color: theme.tone[group.tone].text }, indent: 13 },
          {
            text: `${group.entries.length} record${group.entries.length === 1 ? "" : "s"}${group.severity ? ` · ${group.severity}` : ""}`,
            style: style.compactSubtle,
            indent: 13,
          },
        ],
        [{ text: group.message, style: style.compact }, ...(wide ? [] : [ids])],
      ],
      ...(wide ? { tail: [{ ...ids, gapBefore: 0 }] } : {}),
    };
  });
  await drawTable(context, columns, rows);
}

/**
 * A table whose rows are measured once and drawn as measured. A row taller
 * than the room left is split between lines, never clipped; the header and a
 * "continued" status repeat on the next page.
 */
async function drawTable(context: PdfContext, columns: TableColumn[], rows: TableRow[], options: { header?: boolean } = {}): Promise<void> {
  const { doc } = context;
  const padX = theme.space(2);
  const padY = theme.space(1) + 1;
  const showHeader = options.header !== false;
  const headerHeight = showHeader ? style.eyebrow.leading + padY * 2 : 0;
  const total = columns.reduce((sum, column) => sum + column.width, 0);
  if (Math.abs(total - contentWidth) > 1) throw new ExportError("render_failed", `Table columns are ${total} points wide, expected ${contentWidth}.`, 500);

  const drawHeader = () => {
    if (!showHeader) return;
    const y = context.y;
    doc.save().rect(left, y, contentWidth, headerHeight).fill(color.tableHeader).restore();
    let x = left;
    for (const column of columns) {
      put(doc, column.header.toUpperCase(), style.eyebrow, x + padX, y + padY, column.width - padX * 2);
      x += column.width;
    }
    context.y = y + headerHeight;
  };
  const minimumRow = style.compact.leading * 2 + padY * 2;
  ensureSpace(context, headerHeight + minimumRow);
  drawHeader();

  for (const [rowIndex, row] of rows.entries()) {
    let cells = row.cells;
    let continued = false;
    while (cells.some((cell) => cell.length > 0)) {
      const heights = cells.map((cell, index) => stackHeight(doc, cell, columns[index].width - padX * 2));
      const needed = Math.max(...heights) + padY * 2;
      // A row with a tail keeps at least one tail line with its cells.
      const required = needed + (row.tail?.length ? style.data.leading : 0);
      const room = PDF_PAGE.contentBottom - context.y;
      let draw = cells;
      let rest: Run[][] = cells.map(() => []);
      if (required > room) {
        const fresh = context.y <= PDF_PAGE.contentTop + headerHeight + 0.5;
        // A short row moves to the next page whole; a long row (many check IDs) is split between lines.
        const short = required <= Math.min(180, PDF_PAGE.contentBottom - PDF_PAGE.contentTop - headerHeight);
        if (!fresh && (room < minimumRow || short)) {
          newPage(context);
          drawHeader();
          continue;
        }
        const split = cells.map((cell, index) => takeStack(doc, cell, columns[index].width - padX * 2, room - padY * 2));
        draw = split.map(([head]) => head);
        rest = split.map(([, tail]) => tail);
        if (draw.every((cell) => cell.length === 0)) {
          newPage(context);
          drawHeader();
          continue;
        }
      }
      const height = Math.max(...draw.map((cell, index) => stackHeight(doc, cell, columns[index].width - padX * 2))) + padY * 2;
      const y = context.y;
      if (rowIndex % 2 === 1) doc.save().rect(left, y, contentWidth, height).fill(color.rowAlt).restore();
      let x = left;
      draw.forEach((cell, index) => {
        drawStack(doc, cell, x + padX, y + padY, columns[index].width - padX * 2);
        x += columns[index].width;
      });
      if (row.tone && (draw[0].length > 0 || continued)) marker(doc, row.tone, left + padX, y + padY + 2.5, 9);
      context.y = y + height;
      const tailFollows = row.tail !== undefined && row.tail.length > 0 && rest.every((cell) => cell.length === 0);
      if (!tailFollows) doc.save().moveTo(left, context.y).lineTo(left + contentWidth, context.y).lineWidth(0.5).strokeColor(color.rule).stroke().restore();
      cells = rest;
      if (cells.some((cell) => cell.length > 0)) {
        continued = true;
        if (row.tone && cells[0].length === 0) {
          const label = row.cells[0][0];
          cells = [[{ ...label, text: `${label.text} (continued)` }], ...cells.slice(1)];
        }
        newPage(context);
        drawHeader();
      }
    }
    if (row.tail && row.tail.length > 0) await drawTableTail(context, row, rowIndex, drawHeader, padX, padY);
    if (rowIndex % 50 === 49) await yieldToEventLoop(context);
  }
}

/** The full-width lines of a row, split between lines across pages with a "continued" status. */
async function drawTableTail(context: PdfContext, row: TableRow, rowIndex: number, drawHeader: () => void, padX: number, padY: number): Promise<void> {
  const { doc } = context;
  const x = left + padX + 13;
  const width = contentWidth - padX * 2 - 13;
  const shade = (y: number, height: number) => {
    if (rowIndex % 2 === 1) doc.save().rect(left, y, contentWidth, height).fill(color.rowAlt).restore();
  };
  const continuedLabel = () => {
    const label = row.cells[0][0];
    const height = label.style.leading + padY;
    shade(context.y, height);
    if (row.tone) marker(doc, row.tone, left + padX, context.y + padY + 2.5, 9);
    put(doc, `${label.text} (continued)`, label.style, x, context.y + padY, width);
    context.y += height;
  };
  let tail = row.tail ?? [];
  while (tail.length > 0) {
    const [head, rest] = takeStack(doc, tail, width, PDF_PAGE.contentBottom - context.y - padY);
    if (head.length === 0) {
      newPage(context);
      drawHeader();
      continuedLabel();
      continue;
    }
    const height = stackHeight(doc, head, width) + padY;
    shade(context.y, height);
    drawStack(doc, head, x, context.y, width);
    context.y += height;
    tail = rest;
    if (tail.length > 0) {
      newPage(context);
      drawHeader();
      continuedLabel();
    }
    await yieldToEventLoop(context);
  }
  doc.save().moveTo(left, context.y).lineTo(left + contentWidth, context.y).lineWidth(0.5).strokeColor(color.rule).stroke().restore();
}

/* ------------------------------------------------------------------ */
/* Details, standards, about                                           */
/* ------------------------------------------------------------------ */

async function drawDetails(context: PdfContext, model: ExportModel, multiple: boolean): Promise<void> {
  section(context, "details", SECTION.details);
  for (const artifact of model.artifacts) {
    if (multiple) artifactSubsection(context, `details:${artifact.index}:${artifact.id}`, artifact);
    keyValues(context, artifactFacts(artifact));
    if (artifact.certificates.length > 0) {
      paragraph(context, `Certificates recorded (${artifact.certificates.length}): parsed summaries; raw DER/base64 material is not reproduced.`, style.compactStrong, {
        gapAfter: theme.space(2),
        keepWithNext: 60,
      });
      await drawTable(
        context,
        [
          { header: "Subject and source", width: 190 },
          { header: "Validity", width: 106 },
          { header: "SHA-256 fingerprint", width: contentWidth - 296 },
        ],
        artifact.certificates.map((certificate) => ({
          cells: [
            [
              { text: (certificate.subject ?? "subject not recorded").replace(/\n/g, ", "), style: style.compact },
              { text: certificate.source.replaceAll("_", " "), style: style.compactSubtle },
            ],
            [
              { text: `${certificate.validAtAssessmentTime ? "Valid" : "Not valid"} at assessment`, style: style.compact },
              { text: `until ${formatDate(certificate.notAfter)}`, style: style.dataSubtle },
            ],
            [{ text: certificate.fingerprintSha256 ?? "not recorded", style: style.data }],
          ],
        })),
      );
    }
    context.y += theme.space(5);
    await yieldToEventLoop(context);
  }
  if (model.parentContext) {
    subsection(context, "Parent and declaration context");
    paragraph(context, "Context only: no parent or index trust is inherited by the exported list.", style.bodySubtle, { gapAfter: theme.space(2) });
    keyValues(context, parentFacts(model.parentContext));
  }
}

function artifactFacts(artifact: ExportArtifact): Array<[string, string, TextStyle?]> {
  return [
    ["Name", `${artifact.identity.name} (${artifact.identity.basisLabel})`],
    ["Scope role", artifact.role],
    ["Result ID", artifact.id, style.data],
    ["Source", artifact.source, style.data],
    ["Fetch", describeFetch(artifact)],
    ["Fetched bytes", artifact.fetch.bytes === undefined ? "not recorded" : String(artifact.fetch.bytes), style.data],
    ["Input SHA-256", artifact.inputSha256 ?? "not recorded", style.data],
    ["Declared by pointer", `type ${artifact.declared.loteType ?? "not declared"}; MIME ${artifact.declared.mimeType ?? "not declared"}; operator ${artifact.declared.schemeOperatorName ?? "not declared"}; territory ${artifact.declared.schemeTerritory ?? "not declared"}`],
    ["Detected artifact", `${artifact.detected.artifactKind} (${artifact.detected.format})`],
    ["TS 119 602 classification", `${artifact.classification.dataModel}; binding ${artifact.classification.binding} (${artifact.classification.bindingStatus}); profile ${artifact.classification.profile} (${artifact.classification.profileStatus})`],
    ["Applicability", `TS 119 612 ${artifact.applicability.ts119612}; TS 119 602 ${artifact.applicability.ts119602}; WE BUILD ${artifact.applicability.weBuildProfile}; EUDI trust role ${artifact.applicability.eudiTrustRole}`],
    ["Verdicts", `TS 119 612 ${artifact.verdicts.ts119612.conformanceLevel} (score ${artifact.verdicts.ts119612.score ?? "n/a"}); TS 119 602 ${artifact.verdicts.ts119602.conformanceLevel} (score ${artifact.verdicts.ts119602.score ?? "n/a"})`],
    ...artifact.verdicts.referenceProfiles.map((profile) => [`${profile.label} reference profile`, `applicability ${profile.applicability}; recognised ${profile.recognized ? "yes" : "no"}`] as [string, string]),
    ...(artifact.verdicts.aptitudeProfile
      ? ([["APTITUDE pilot profile", `${artifact.verdicts.aptitudeProfile.profileId} at specification revision ${artifact.verdicts.aptitudeProfile.profileRevision}: ${artifact.verdicts.aptitudeProfile.status}${artifact.verdicts.aptitudeProfile.subStatus ? ` (${artifact.verdicts.aptitudeProfile.subStatus})` : ""}; separate axis, not an official EU qualification`]] as Array<[string, string]>)
      : []),
    ...(artifact.coverage.ts119612 ? ([["TS 119 612 coverage", formatCoverage(artifact.coverage.ts119612)]] as Array<[string, string]>) : []),
    ...(artifact.coverage.ts119602 ? ([["TS 119 602 coverage", formatCoverage(artifact.coverage.ts119602)]] as Array<[string, string]>) : []),
    ["Applied standards and schemas", appliedStandardsLabel(artifact.appliedStandards), style.compact],
    ["Artifact limitations", artifact.limitations.length > 0 ? artifact.limitations.join(" ") : "none recorded"],
  ];
}

function parentFacts(parent: ExportParentContext): Array<[string, string, TextStyle?]> {
  return [
    ["Parent input", `${parent.input.source} (${parent.input.kind})`, style.data],
    ["Parent input SHA-256", parent.input.sha256 ?? "not recorded", style.data],
    ["Parent scheme name", parent.lotl.schemeName ?? "not available"],
    ["Parent scheme operator", parent.lotl.schemeOperatorName ?? "not available"],
    ["Parent LoTE type", parent.lotl.loteType ?? "not available", style.data],
    ["Parent sequence number", parent.lotl.sequenceNumber === undefined ? "not available" : String(parent.lotl.sequenceNumber), style.data],
    ["Parent issue / next update", `${parent.lotl.issueDateTime ?? "not available"} / ${parent.lotl.nextUpdate ?? "not available"}`, style.data],
    ...(parent.index
      ? ([
          ["Index assessment", `${parent.index.id}; ${parent.index.source}`, style.data],
          ["Index fetch", parent.index.fetchOutcome],
          ["Index input SHA-256", parent.index.inputSha256 ?? "not recorded", style.data],
          ["Index verdicts", `TS 119 612 ${parent.index.verdicts.ts119612.conformanceLevel}; TS 119 602 ${parent.index.verdicts.ts119602.conformanceLevel}`],
        ] as Array<[string, string, TextStyle?]>)
      : []),
    ["Pointer declaration", `type ${parent.pointerDeclaration.loteType ?? "not declared"}; MIME ${parent.pointerDeclaration.mimeType ?? "not declared"}; operator ${parent.pointerDeclaration.schemeOperatorName ?? "not declared"}; territory ${parent.pointerDeclaration.schemeTerritory ?? "not declared"}`],
    ["Trust scope", parent.trustScope],
  ];
}

function drawStandards(context: PdfContext, model: ExportModel): void {
  section(context, "standards", SECTION.standards, false);
  paragraph(context, "Availability is not application: each list's assessment details name the standards actually applied to it.", style.bodySubtle, { gapAfter: theme.space(3) });
  if (model.standards.length === 0) paragraph(context, "Standard provenance was not recorded in this saved snapshot.", style.body);
  for (const standard of model.standards) {
    paragraph(context, `${standard.standard} V${standard.version}`, style.bodyStrong, { keepWithNext: 30 });
    paragraph(context, `Reference profiles: ${standard.profiles.join(", ") || "none"}`, style.compact, { gapAfter: theme.space(1) });
    for (const schema of standard.schemas) {
      paragraph(
        context,
        softWrap(`${schema.binding.toUpperCase()} schema ${schema.sourcePath} · SHA-256 ${schema.sha256} · ${schema.sourceRepository ?? "source not recorded"} ${schema.sourceTag ?? ""} ${schema.sourceCommit ?? ""}`.trim()),
        style.dataSubtle,
        { indent: 12, gapAfter: theme.space(1) },
      );
    }
    context.y += theme.space(2);
  }
  for (const profile of model.applicationProfiles) {
    paragraph(context, `Opt-in application profile ${profile.id}`, style.bodyStrong, { keepWithNext: 30 });
    paragraph(
      context,
      softWrap(`${profile.label}; specification ${profile.sourceUrl} at ${profile.sourceRevision} (${profile.sourceState.replace("_", " ")}, not a released standard). Applied only when explicitly selected.`),
      style.compact,
      { gapAfter: theme.space(1) },
    );
    for (const reference of profile.standards) paragraph(context, `${reference.standard} ${reference.edition} (${reference.status})`, style.compactSubtle, { indent: 12 });
    context.y += theme.space(2);
  }
}

function drawAbout(context: PdfContext, model: ExportModel): void {
  section(context, "about", SECTION.about, false);
  subsection(context, "Complete saved evidence");
  paragraph(
    context,
    "This PDF is the human report of the saved inspection snapshot. Use the JSON export of the same scope for the complete saved evidence: every check record with its full evidence value, certificate summaries and the raw result structure. Find a record there by the stable check ID shown in this report.",
    style.body,
    { gapAfter: theme.space(3) },
  );
  subsection(context, "Not reproduced in this PDF");
  bullets(
    context,
    [
      "Long evidence values, nested evidence structures and certificate-like base64 are summarised or omitted here; their complete values are in the JSON export.",
      "Raw fetched artifact bodies are not stored in the saved snapshot and are not reproduced in any export. The snapshot records each source URL, byte count and SHA-256.",
      "Embedded X.509 certificates are shown as parsed subject, validity and SHA-256 summaries; raw DER/base64 values are not printed.",
    ],
    style.compact,
  );
  context.y += theme.space(3);
  subsection(context, "Limitations");
  bullets(context, model.limitations, style.compact);
  context.y += theme.space(3);
  paragraph(
    context,
    `Report rendered from export model v${model.exportVersion}. The assessment provenance above (time, tool and build revision) is the saved assessment's own; rendering this PDF again does not change it.`,
    style.compactSubtle,
  );
}

/* ------------------------------------------------------------------ */
/* Running header and footer                                           */
/* ------------------------------------------------------------------ */

function drawRunningHeadersAndFooters(context: PdfContext, model: ExportModel): void {
  const { doc } = context;
  const range = doc.bufferedPageRange();
  const scope = scopeName(model);
  for (let index = 0; index < range.count; index += 1) {
    doc.switchToPage(range.start + index);
    const page = `Page ${index + 1} of ${range.count}`;
    applyStyle(doc, style.runnerData);
    const pageWidth = doc.widthOfString(page);
    if (index >= context.firstRunningPage) {
      applyStyle(doc, style.runner);
      const scopeWidth = doc.widthOfString(scope);
      putLine(doc, model.scope.identity.name, style.runner, left, PDF_PAGE.headerBaseline, contentWidth - scopeWidth - theme.space(4));
      putLine(doc, scope, style.runner, left + contentWidth - scopeWidth, PDF_PAGE.headerBaseline, scopeWidth + 1);
      doc.save().moveTo(left, PDF_PAGE.headerRule).lineTo(left + contentWidth, PDF_PAGE.headerRule).lineWidth(0.5).strokeColor(color.rule).stroke().restore();
    }
    doc.save().moveTo(left, PDF_PAGE.footerRule).lineTo(left + contentWidth, PDF_PAGE.footerRule).lineWidth(0.5).strokeColor(color.rule).stroke().restore();
    putLine(doc, `Assessed ${formatTime(model.assessmentTime)} · ${model.tool.name} ${model.tool.version}`, style.runnerData, left, PDF_PAGE.footerBaseline, contentWidth - pageWidth - theme.space(4));
    putLine(doc, page, style.runnerData, left + contentWidth - pageWidth, PDF_PAGE.footerBaseline, pageWidth + 1);
  }
}

/* ------------------------------------------------------------------ */
/* Flow primitives                                                     */
/* ------------------------------------------------------------------ */

function lineGap(textStyle: TextStyle): number {
  return Math.max(0, textStyle.leading - textStyle.size * INTER_LINE_HEIGHT);
}

function applyStyle(doc: PDFKit.PDFDocument, textStyle: TextStyle): void {
  doc.font(textStyle.font).fontSize(textStyle.size);
}

function textOptions(textStyle: TextStyle, width: number, align?: "left" | "right"): PDFKit.Mixins.TextOptions {
  return { width, lineGap: lineGap(textStyle), characterSpacing: textStyle.tracking ?? 0, align: align ?? "left", lineBreak: true };
}

function measure(doc: PDFKit.PDFDocument, text: string, textStyle: TextStyle, width: number): number {
  if (!text) return 0;
  applyStyle(doc, textStyle);
  return doc.heightOfString(text, textOptions(textStyle, width));
}

/** Draw wrapped text at (x, y) and return the y below it. */
function put(doc: PDFKit.PDFDocument, text: string, textStyle: TextStyle, x: number, y: number, width: number, align?: "left" | "right"): number {
  if (!text) return y;
  applyStyle(doc, textStyle);
  doc.fillColor(textStyle.color).text(text, x, y, textOptions(textStyle, width, align));
  return doc.y;
}

/** One line, shortened with an ellipsis when it does not fit (running header and footer only). */
function putLine(doc: PDFKit.PDFDocument, text: string, textStyle: TextStyle, x: number, y: number, width: number): void {
  applyStyle(doc, textStyle);
  doc.fillColor(textStyle.color).text(text, x, y, { width, height: textStyle.leading, ellipsis: true, lineBreak: false });
}

function stackHeight(doc: PDFKit.PDFDocument, runs: Run[], width: number): number {
  return runs.reduce((total, run) => total + (run.gapBefore ?? 0) + measure(doc, run.text, run.style, width - (run.indent ?? 0)), 0);
}

function drawStack(doc: PDFKit.PDFDocument, runs: Run[], x: number, y: number, width: number): number {
  let cursor = y;
  for (const run of runs) {
    cursor += run.gapBefore ?? 0;
    const height = measure(doc, run.text, run.style, width - (run.indent ?? 0));
    put(doc, run.text, run.style, x + (run.indent ?? 0), cursor, width - (run.indent ?? 0));
    cursor += height;
  }
  return cursor;
}

/** Split a stack so its head fits in `maxHeight`, breaking a paragraph between lines when needed. */
function takeStack(doc: PDFKit.PDFDocument, runs: Run[], width: number, maxHeight: number): [Run[], Run[]] {
  const head: Run[] = [];
  let used = 0;
  for (let index = 0; index < runs.length; index += 1) {
    const run = runs[index];
    const gap = head.length === 0 ? 0 : (run.gapBefore ?? 0);
    const runWidth = width - (run.indent ?? 0);
    const height = measure(doc, run.text, run.style, runWidth);
    if (used + gap + height <= maxHeight) {
      head.push({ ...run, gapBefore: gap });
      used += gap + height;
      continue;
    }
    const room = maxHeight - used - gap;
    if (room >= run.style.leading) {
      const [first, rest] = splitTextToHeight(doc, run.text, run.style, runWidth, room);
      if (first) head.push({ ...run, text: first, gapBefore: gap });
      return [head, [{ ...run, text: rest, gapBefore: 0 }, ...runs.slice(index + 1)].filter((item) => item.text.length > 0)];
    }
    return [head, [{ ...run, gapBefore: 0 }, ...runs.slice(index + 1)]];
  }
  return [head, []];
}

function splitTextToHeight(doc: PDFKit.PDFDocument, text: string, textStyle: TextStyle, width: number, maxHeight: number): [string, string] {
  let low = 1;
  let high = text.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (measure(doc, text.slice(0, middle), textStyle, width) <= maxHeight) low = middle;
    else high = middle - 1;
  }
  let cut = low;
  const boundary = text.slice(0, cut + 1).search(/[\s,\u200B][^\s,\u200B]*$/);
  if (boundary > cut * 0.5) cut = boundary + 1;
  const head = text.slice(0, cut).trimEnd();
  const tail = text.slice(cut).replace(/^[\s\u200B]+/, "");
  if (measure(doc, head, textStyle, width) > maxHeight) return ["", text];
  return [head, tail];
}

function currentPage(context: PdfContext): number {
  return context.doc.bufferedPageRange().count - 1;
}

function newPage(context: PdfContext): void {
  context.doc.addPage();
  context.y = PDF_PAGE.contentTop;
}

function ensureSpace(context: PdfContext, height: number): void {
  if (context.y + height > PDF_PAGE.contentBottom && context.y > PDF_PAGE.contentTop + 0.5) newPage(context);
}

function anchorName(key: string): string {
  return `a${Buffer.from(key).toString("base64url")}`;
}

function anchor(context: PdfContext, key: string): void {
  context.anchors.set(key, currentPage(context));
  context.doc.addNamedDestination(anchorName(key), "XYZ", left, context.y, 0);
}

function addOutline(context: PdfContext, key: string, title: string, level: 1 | 2): void {
  const parent = level === 1 ? context.doc.outline : (context.outline.get("level1") ?? context.doc.outline);
  const item = parent.addItem(title, { top: context.y } as never);
  if (level === 1) context.outline.set("level1", item);
  context.outline.set(key, item);
}

/** A top-level section. Major sections start a page; short closing sections only keep their heading with what follows. */
function section(context: PdfContext, key: string, title: string, startPage = true): void {
  if (startPage) newPage(context);
  else {
    ensureSpace(context, theme.space(8) + style.section.leading + 120);
    if (context.y > PDF_PAGE.contentTop + 0.5) context.y += theme.space(8);
  }
  anchor(context, key);
  addOutline(context, key, title, 1);
  context.y = put(context.doc, title, style.section, left, context.y, contentWidth) + theme.space(3);
}

function subsection(context: PdfContext, title: string, keepWithNext = 70, key?: string): void {
  const height = measure(context.doc, title, style.subsection, contentWidth);
  ensureSpace(context, theme.space(4) + height + keepWithNext);
  if (context.y > PDF_PAGE.contentTop + 0.5) context.y += theme.space(4);
  if (key) {
    anchor(context, key);
    addOutline(context, key, title, 2);
  }
  context.y = put(context.doc, title, style.subsection, left, context.y, contentWidth) + theme.space(2);
}

function artifactSubsection(context: PdfContext, key: string, artifact: ExportArtifact): void {
  subsection(context, artifactHeading(artifact), 90, key);
  const meta = `${artifact.source} · ${artifact.id}`;
  paragraph(context, softWrap(meta), style.dataSubtle, { gapAfter: theme.space(2), keepWithNext: 40 });
}

function paragraph(context: PdfContext, text: string, textStyle: TextStyle, options: { gapAfter?: number; keepWithNext?: number; indent?: number } = {}): void {
  const indent = options.indent ?? 0;
  const width = contentWidth - indent;
  let remaining = text;
  let first = true;
  while (remaining) {
    const height = measure(context.doc, remaining, textStyle, width);
    const room = PDF_PAGE.contentBottom - context.y;
    if (height + (first ? (options.keepWithNext ?? 0) : 0) <= room) {
      context.y = put(context.doc, remaining, textStyle, left + indent, context.y, width);
      break;
    }
    if (height > room && room >= textStyle.leading * 2 && height > textStyle.leading * 3) {
      const [head, tail] = splitTextToHeight(context.doc, remaining, textStyle, width, room);
      if (head) {
        put(context.doc, head, textStyle, left + indent, context.y, width);
        remaining = tail;
      }
    }
    newPage(context);
    first = false;
  }
  context.y += options.gapAfter ?? 0;
}

function bullets(context: PdfContext, items: string[], textStyle: TextStyle): void {
  const width = contentWidth - 14;
  for (const item of items) {
    const height = measure(context.doc, item, textStyle, width);
    ensureSpace(context, Math.min(height, textStyle.leading * 3));
    if (height > PDF_PAGE.contentBottom - context.y) {
      paragraph(context, item, textStyle, { indent: 14, gapAfter: theme.space(1) });
      continue;
    }
    put(context.doc, "•", textStyle, left + 3, context.y, 10);
    context.y = put(context.doc, item, textStyle, left + 14, context.y, width) + theme.space(1);
  }
}

function keyValues(context: PdfContext, entries: Array<[string, string, TextStyle?]>): void {
  const { doc } = context;
  const labelWidth = 150;
  const valueWidth = contentWidth - labelWidth;
  const padY = theme.space(1) + 1;
  for (const [label, value, valueStyle] of entries) {
    const text = softWrap(value);
    const runStyle = valueStyle ?? style.compact;
    const height = Math.max(measure(doc, label, style.compactStrong, labelWidth - theme.space(3)), measure(doc, text, runStyle, valueWidth)) + padY * 2;
    if (height > PDF_PAGE.contentBottom - context.y) {
      newPage(context);
    }
    const y = context.y;
    put(doc, label, { ...style.compactStrong, color: color.subtle }, left, y + padY, labelWidth - theme.space(3));
    put(doc, text, runStyle, left + labelWidth, y + padY, valueWidth);
    context.y = y + height;
    doc.save().moveTo(left, context.y).lineTo(left + contentWidth, context.y).lineWidth(0.5).strokeColor(color.rule).stroke().restore();
  }
  context.y += theme.space(2);
}

async function yieldToEventLoop(context: PdfContext): Promise<void> {
  if (Date.now() - context.lastYield < 16) return;
  await new Promise<void>((resolve) => setImmediate(resolve));
  context.lastYield = Date.now();
  if (Date.now() - context.startedAt > context.limits.timeoutMs) {
    throw new ExportError(
      "timeout",
      `The PDF render exceeded its ${context.limits.timeoutMs} ms limit. Narrow the scope or raise the limit explicitly. No partial PDF is returned.`,
      504,
    );
  }
}

/* ------------------------------------------------------------------ */
/* Text helpers                                                        */
/* ------------------------------------------------------------------ */

/**
 * Normalise untrusted text and add zero-width break opportunities after the
 * separators of long URLs, so they wrap at a readable place instead of at an
 * arbitrary character. Other long tokens wrap where PDFKit must break them.
 */
function softWrap(value: string): string {
  const text = String(value ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ");
  return text
    .split(/(\s+)/)
    .map((part) => (part.length > 40 && /[/?&=#]/.test(part) ? part.replace(/([/?&=#])(?=[^/?&=#])/g, "$1\u200B") : part))
    .join("");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** DESIGN.md date and time (`DD MMM YYYY, HH:mm`, 24 h, UTC), followed by the exact recorded value. */
function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (number: number) => String(number).padStart(2, "0");
  return `${pad(date.getUTCDate())} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}, ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC (${value})`;
}

/** DESIGN.md date (`DD/MM/YYYY`). */
function formatDate(value: string | undefined): string {
  const date = new Date(value ?? "");
  if (!value || Number.isNaN(date.getTime())) return value ?? "not recorded";
  const pad = (number: number) => String(number).padStart(2, "0");
  return `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}/${date.getUTCFullYear()}`;
}

function describeFetch(artifact: ExportArtifact): string {
  if (!artifact.fetch.attempted) return "not attempted";
  if (!artifact.fetch.ok) return `failed: ${artifact.fetch.error ?? "no detail"}${artifact.fetch.status ? ` (HTTP ${artifact.fetch.status})` : ""}`;
  return `ok (HTTP ${artifact.fetch.status ?? "status not recorded"})${artifact.fetch.bytes === undefined ? "" : `, ${artifact.fetch.bytes} bytes`}`;
}

function describeBuild(tool: ExportModel["tool"]): string {
  return `${tool.name} ${tool.version} · revision ${tool.revision ?? "not available"} (${tool.revisionSource})`;
}

function formatCoverage(coverage: NonNullable<ExportArtifact["coverage"]["ts119612"]>): string {
  return `${coverage.ledger.total} families; applicable ${coverage.ledger.applicable}; not applicable ${coverage.ledger.notApplicable}; implemented ${coverage.ledger.implemented}; partial ${coverage.ledger.partial}; not implemented ${coverage.ledger.notImplemented}; complete-verdict eligible ${coverage.completeVerdictEligible ? "yes" : "no"}`;
}

