import PDFDocument from "pdfkit";
import { ExportError } from "./exportModel.js";
import type { ExportCounts, ExportModel } from "./exportModel.js";
import { buildHumanReport } from "./humanReport.js";
import type { Fact, HumanFinding, HumanObject, HumanReport, HumanReportOptions, HumanResultBlock, HumanRow, Tone } from "./humanReport.js";
import { linkSegments } from "./humanText.js";
import type { TextSegment } from "./humanText.js";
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

export interface PdfExportOptions extends HumanReportOptions {
  limits?: PdfExportLimits;
}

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
  label: { font: "semibold", size: size.label, leading: 12, color: color.subtle },
  // Print adaptation: uppercase semibold without the web's +0.14em tracking, so the words extract and search as words.
  eyebrow: { font: "semibold", size: size.label, leading: 12, color: color.heading },
  chip: { font: "semibold", size: size.label, leading: 12, color: color.ink },
  metric: { font: "bold", size: size.section, leading: 22, color: color.ink },
  runner: { font: "medium", size: size.label, leading: 12, color: color.subtle },
  runnerData: { font: "data", size: size.label, leading: 12, color: color.subtle },
} satisfies Record<string, TextStyle>;

/** `--fg-link` is the brand primary; links are also underlined so they read as links in grayscale. */
const LINK_COLOR = color.heading;

/** One paragraph of a stacked block. */
interface Run {
  text: string;
  style: TextStyle;
  gapBefore?: number;
  indent?: number;
  /** The whole run links to an internal destination (an anchor key). */
  goTo?: string;
  /** The whole run links to this external URL (a labelled link, such as a standard's document). */
  link?: string;
  /** Prose containing exact URLs: each URL segment is drawn inline as a link to itself. */
  segments?: TextSegment[];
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
  url?: string;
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
  /** The chapter heading of each page inside an object chapter, for the running header. */
  pageHeadings: Map<number, string>;
}

/**
 * Render the export model as the human report: title, saved-run link and
 * status summary, contents, the main observed problems, one chapter per
 * assessed list (its findings, complete inventory and assessment details),
 * run-level test-input readiness, limitations and a glossary. It presents
 * the shared human report plan, so no status, count or recorded message is
 * changed; identifiers, hashes and raw evidence stay in the JSON export.
 * Every displayed URL is drawn exactly and carries a URI link annotation on
 * each of its lines. Fonts come from the bundled Inter; nothing is fetched.
 * Generation is chunked with setImmediate yields and bounded before and
 * after rendering, so a large report fails explicitly instead of blocking
 * the event loop or returning a partial document.
 */
export async function renderExportPdf(model: ExportModel, options: PdfExportOptions = {}): Promise<Buffer> {
  const limits = options.limits ?? DEFAULT_PDF_LIMITS;
  assertModelLimits(model, limits);
  const report = buildHumanReport(model, { run: options.run });
  const doc = new PDFDocument({
    size: "A4",
    // The bottom margin only stops PDFKit's own page breaks; the layout below paginates against PDF_PAGE.contentBottom.
    margins: { top: PDF_PAGE.contentTop, bottom: 20, left: PDF_PAGE.marginX, right: PDF_PAGE.marginX },
    bufferPages: true,
    compress: true,
    displayTitle: true,
    lang: "en",
    info: {
      Title: `Trust Inspector report — ${report.title}`,
      Author: "Trust Inspector",
      Subject: `${report.eyebrow}. ${report.subtitle}`,
      Creator: report.software,
      Producer: "pdfkit",
      Keywords: "EUDI trusted list, Trust Inspector",
    },
  });
  // PDFKit accepts a parsed fontkit font at runtime; its type declarations list only paths and bytes.
  for (const [name, font] of Object.entries(printFonts)) doc.registerFont(name, font as unknown as PDFKit.Mixins.PDFFontSource);

  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));

  try {
    await renderDocument(doc, report, limits);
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
    ...model.artifacts.flatMap((artifact) => [...artifact.checks, ...artifact.axisBlocks.flatMap((block) => block.checks)]),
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

const SECTION = {
  contents: "Contents",
  problems: "Main observed problems",
  findings: "Findings that need attention",
  inventory: "Complete check inventory",
  details: "Assessment details",
  readiness: "Test-input readiness",
  limitations: "Limitations and glossary",
} as const;

async function renderDocument(doc: PDFKit.PDFDocument, report: HumanReport, limits: PdfExportLimits): Promise<void> {
  const context: PdfContext = {
    doc,
    y: PDF_PAGE.contentTop,
    startedAt: Date.now(),
    lastYield: Date.now(),
    limits,
    anchors: new Map(),
    refs: [],
    outline: new Map(),
    pageHeadings: new Map(),
  };
  const contents = contentsEntries(report);

  drawCover(context, report);
  const reservation = reserveContents(context, contents);
  drawProblems(context, report);
  if (report.objects.length === 0) paragraph(context, "No lists were recorded in this scope.", style.body, { gapAfter: theme.space(3) });
  for (const object of report.objects) await drawObject(context, object);
  if (report.readiness.length > 0) await drawReadiness(context, report);
  drawClosing(context, report);

  drawContents(context, contents, reservation);
  drawRefs(context);
  drawRunningHeadersAndFooters(context, report);
}

function contentsEntries(report: HumanReport): ContentsEntry[] {
  return [
    { key: "problems", title: SECTION.problems },
    ...report.objects.map((object) => ({ key: object.key, title: object.heading, url: object.url ?? object.source })),
    ...(report.readiness.length > 0 ? [{ key: "readiness", title: SECTION.readiness }] : []),
    { key: "limitations", title: SECTION.limitations },
  ];
}

/* ------------------------------------------------------------------ */
/* Cover and status summary                                            */
/* ------------------------------------------------------------------ */

function drawCover(context: PdfContext, report: HumanReport): void {
  const { doc } = context;
  const innerTop = 40;
  const eyebrow = report.eyebrow.toUpperCase();
  const urlRuns: Run[] = report.subjectUrl ? [{ text: report.subjectUrl, style: style.data, link: report.subjectUrl, gapBefore: theme.space(1) }] : [];
  const bandRuns: Run[] = [
    { text: eyebrow, style: style.eyebrow },
    { text: report.title, style: style.title, gapBefore: theme.space(2) },
    { text: report.subtitle, style: style.body, gapBefore: theme.space(2) },
    ...urlRuns,
    { text: report.nameBasis, style: style.compactSubtle, gapBefore: theme.space(1) },
  ];
  const bandBottom = innerTop + stackHeight(doc, bandRuns, contentWidth) + theme.space(6);
  doc.save().rect(0, 0, PDF_PAGE.width, bandBottom).fill(color.surface).restore();
  drawStack(doc, bandRuns, left, innerTop, contentWidth);
  context.y = bandBottom + theme.space(5);
  addOutline(context, "summary", "Summary", 1);

  // The saved run comes first: it is where the complete JSON evidence is.
  keyValues(context, [{ label: "Saved run", value: report.run ? report.run.url : "None" }]);
  paragraph(context, report.runNote, style.compactSubtle, { gapAfter: theme.space(3) });
  keyValues(context, report.facts);
  context.y += theme.space(3);

  subsection(context, `Status of ${report.counts.total} check records`, 120);
  metricTiles(context, report.counts);
  for (const note of report.statusNotes) paragraph(context, note, style.compactSubtle, { gapAfter: theme.space(1) });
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

/* ------------------------------------------------------------------ */
/* Contents                                                            */
/* ------------------------------------------------------------------ */

const PAGE_COLUMN = 44;

interface ContentsLayout {
  slots: Array<{ pageOffset: number; y: number }>;
  titleY: number;
  pages: number;
  endY: number;
}

function contentsRuns(entry: ContentsEntry): { title: Run; url?: Run } {
  return {
    title: { text: entry.title, style: { ...style.bodyStrong, color: LINK_COLOR }, goTo: entry.key },
    url: entry.url ? { text: entry.url, style: { ...style.data, color: entry.url.startsWith("http") ? LINK_COLOR : color.subtle }, link: entry.url.startsWith("http") ? entry.url : undefined } : undefined,
  };
}

function contentsEntryHeight(doc: PDFKit.PDFDocument, entry: ContentsEntry): number {
  const runs = contentsRuns(entry);
  return measure(doc, runs.title.text, runs.title.style, contentWidth - PAGE_COLUMN) + (runs.url ? measure(doc, runs.url.text, runs.url.style, contentWidth - PAGE_COLUMN) : 0) + theme.space(2);
}

/** Where the contents title and every entry go, starting at `startY`; reservation and drawing share it. */
function layoutContents(doc: PDFKit.PDFDocument, entries: ContentsEntry[], startY: number): ContentsLayout {
  let y = startY + style.section.leading + theme.space(3);
  let pageOffset = 0;
  const slots: ContentsLayout["slots"] = [];
  for (const entry of entries) {
    const height = contentsEntryHeight(doc, entry);
    if (y + height > PDF_PAGE.contentBottom) {
      pageOffset += 1;
      y = PDF_PAGE.contentTop;
    }
    slots.push({ pageOffset, y });
    y += height;
  }
  return { slots, titleY: startY, pages: pageOffset + 1, endY: y };
}

/** Reserve the contents directly below the status summary; it continues on following pages when it needs them. */
function reserveContents(context: PdfContext, entries: ContentsEntry[]): { page: number; startY: number } {
  const { doc } = context;
  const firstEntry = style.section.leading + theme.space(3) + (entries[0] ? contentsEntryHeight(doc, entries[0]) : 0);
  if (context.y + theme.space(8) + firstEntry > PDF_PAGE.contentBottom) newPage(context);
  else context.y += theme.space(8);
  const reservation = { page: currentPage(context), startY: context.y };
  anchor(context, "contents");
  addOutline(context, "contents", SECTION.contents, 1);
  const layout = layoutContents(doc, entries, reservation.startY);
  for (let index = 1; index < layout.pages; index += 1) newPage(context);
  context.y = layout.endY;
  return reservation;
}

function drawContents(context: PdfContext, entries: ContentsEntry[], reservation: { page: number; startY: number }): void {
  const { doc } = context;
  const layout = layoutContents(doc, entries, reservation.startY);
  doc.switchToPage(reservation.page);
  if (reservation.startY > PDF_PAGE.contentTop + 0.5) {
    const rule = reservation.startY - theme.space(4);
    doc.save().moveTo(left, rule).lineTo(left + contentWidth, rule).lineWidth(0.5).strokeColor(color.rule).stroke().restore();
  }
  put(doc, SECTION.contents, style.section, left, layout.titleY, contentWidth);
  entries.forEach((entry, index) => {
    const slot = layout.slots[index];
    doc.switchToPage(reservation.page + slot.pageOffset);
    const runs = contentsRuns(entry);
    const page = context.anchors.get(entry.key);
    const below = put(doc, runs.title.text, runs.title.style, left, slot.y, contentWidth - PAGE_COLUMN, undefined, { goTo: page === undefined ? undefined : anchorName(entry.key) });
    if (page !== undefined) {
      put(doc, String(page + 1), { ...style.data, font: "dataSemibold", color: LINK_COLOR }, left + contentWidth - PAGE_COLUMN, slot.y + 1, PAGE_COLUMN, "right", { goTo: anchorName(entry.key) });
    }
    if (runs.url) put(doc, runs.url.text, runs.url.style, left, below, contentWidth - PAGE_COLUMN, undefined, { link: runs.url.link });
  });
}

function drawRefs(context: PdfContext): void {
  for (const ref of context.refs) {
    const page = context.anchors.get(ref.key);
    if (page === undefined) continue;
    context.doc.switchToPage(ref.page);
    put(context.doc, `p. ${page + 1}`, { ...ref.style, color: LINK_COLOR }, ref.x, ref.y + 1, ref.width, "right", { goTo: anchorName(ref.key) });
  }
}

/* ------------------------------------------------------------------ */
/* Main observed problems                                              */
/* ------------------------------------------------------------------ */

function drawProblems(context: PdfContext, report: HumanReport): void {
  sectionHeading(context, "problems", SECTION.problems, false);
  paragraph(context, report.problems.intro, style.compactSubtle, { gapAfter: theme.space(2) });
  const refWidth = 40;
  const textX = left + 16;
  const textWidth = contentWidth - 16 - refWidth - theme.space(2);
  for (const problem of report.problems.items) {
    const where = `${problem.statusLabel} · ${problem.records} record${problem.records === 1 ? "" : "s"} in ${problem.objects.map((object) => object.label).join(", ")}`;
    const runs: Run[] = [
      { text: problem.title, style: { ...style.bodyStrong, color: LINK_COLOR }, goTo: anchorName(problem.target) },
      { text: where, style: style.compactSubtle },
      { text: problem.message, style: style.compact },
    ];
    const height = stackHeight(context.doc, runs, textWidth);
    ensureSpace(context, height + theme.space(2));
    const y = context.y;
    marker(context.doc, problem.tone, left, y + 3, 10);
    drawStack(context.doc, runs, textX, y, textWidth);
    context.refs.push({ key: problem.target, page: currentPage(context), x: left + contentWidth - refWidth, y, width: refWidth, style: style.data });
    context.y = y + height + theme.space(2);
  }
}

/* ------------------------------------------------------------------ */
/* Object chapters                                                     */
/* ------------------------------------------------------------------ */

async function drawObject(context: PdfContext, object: HumanObject): Promise<void> {
  newPage(context);
  const firstPage = currentPage(context);
  anchor(context, object.key);
  addOutline(context, object.key, object.heading, 1);
  context.y = put(context.doc, object.heading, style.section, left, context.y, contentWidth) + theme.space(1);
  context.y = put(context.doc, object.url ?? object.source, { ...style.data, color: object.url ? LINK_COLOR : color.subtle }, left, context.y, contentWidth, undefined, { link: object.url }) + theme.space(2);
  paragraph(context, object.summary, style.compactSubtle, { gapAfter: theme.space(1) });
  backToContents(context);

  chapterSection(context, `${object.key}:findings`, SECTION.findings);
  if (object.findings.length === 0) paragraph(context, "No findings requiring attention.", style.body, { gapAfter: theme.space(3) });
  for (const finding of object.findings) await drawFindingCard(context, finding);

  chapterSection(context, `${object.key}:inventory`, SECTION.inventory);
  paragraph(context, `Every recorded check of this list, ${object.counts.total} record${object.counts.total === 1 ? "" : "s"}. Records of one check with the same result share a row; passed and not-applicable rows give the number of records only.`, style.compactSubtle, {
    gapAfter: theme.space(2),
  });
  if (object.inventory.length === 0) paragraph(context, "No check records.", style.body);
  for (const section of object.inventory) {
    paragraph(context, section.title.toUpperCase(), style.eyebrow, { gapAfter: theme.space(1), keepWithNext: 60 });
    await inventoryTable(context, section.rows);
    context.y += theme.space(4);
  }

  chapterSection(context, `${object.key}:details`, SECTION.details);
  keyValues(context, object.details.facts);
  if (object.details.namesNote) paragraph(context, object.details.namesNote, style.compactSubtle, { gapAfter: theme.space(3) });
  if (object.details.certificates.length > 0) {
    detailHeading(context, `${object.key}:certificates`, "Certificates", object.key);
    await drawTable(
      context,
      [
        { header: "Certificate", width: 110 },
        { header: "Subject and issuer", width: contentWidth - 110 - 120 },
        { header: "Validity", width: 120 },
      ],
      object.details.certificates.map((certificate) => ({
        cells: [
          [{ text: certificate.role, style: style.compactStrong }],
          [
            { text: certificate.subject, style: style.compact },
            { text: `Issued by ${certificate.issuer}`, style: style.compactSubtle, gapBefore: theme.space(1) },
          ],
          [{ text: certificate.validity, style: style.compact }],
        ],
      })),
    );
    context.y += theme.space(3);
  }
  if (object.details.parent) {
    detailHeading(context, `${object.key}:parent`, "Parent list context", object.key);
    paragraph(context, "Context only: this list inherits no trust from its parent.", style.compactSubtle, { gapAfter: theme.space(2) });
    keyValues(context, object.details.parent);
  }
  for (const block of object.details.results) await drawResultBlock(context, block, object.key);
  if (object.details.limitations.length > 0) {
    detailHeading(context, `${object.key}:limitations`, "Limitations of this assessment", object.key);
    bullets(context, object.details.limitations, style.compact);
  }
  context.y += theme.space(2);
  backToContents(context);
  for (let page = firstPage; page <= currentPage(context); page += 1) context.pageHeadings.set(page, object.heading);
  await yieldToEventLoop(context);
}

function backToContents(context: PdfContext): void {
  ensureSpace(context, style.compact.leading);
  context.y = put(context.doc, "Back to contents", { ...style.compact, color: LINK_COLOR }, left, context.y, contentWidth, undefined, { goTo: anchorName("contents") }) + theme.space(2);
}

/** One of an object's three sections: a subsection heading with its anchor and a nested bookmark. */
function chapterSection(context: PdfContext, key: string, title: string): void {
  const height = measure(context.doc, title, style.subsection, contentWidth);
  ensureSpace(context, theme.space(6) + height + 70);
  if (context.y > PDF_PAGE.contentTop + 0.5) context.y += theme.space(6);
  anchor(context, key);
  addOutline(context, key, title, 2, key.slice(0, key.lastIndexOf(":")));
  context.y = put(context.doc, title, style.subsection, left, context.y, contentWidth) + theme.space(2);
}

/** A sub-result of the assessment details: a smaller heading bookmarked under the object's details. */
function detailHeading(context: PdfContext, key: string, title: string, objectKey: string): void {
  const height = measure(context.doc, title, style.cardTitle, contentWidth);
  ensureSpace(context, theme.space(4) + height + 60);
  if (context.y > PDF_PAGE.contentTop + 0.5) context.y += theme.space(4);
  anchor(context, key);
  addOutline(context, key, title, 3, `${objectKey}:details`);
  context.y = put(context.doc, title, { ...style.cardTitle, color: color.heading }, left, context.y, contentWidth) + theme.space(2);
}

async function drawResultBlock(context: PdfContext, block: HumanResultBlock, objectKey: string): Promise<void> {
  detailHeading(context, block.key, `${block.title} (reported separately)`, objectKey);
  callout(context, block.statement);
  keyValues(context, [{ label: "Status", value: block.status }, ...block.facts]);
  if (block.limitations.length > 0) {
    paragraph(context, "Limitations of this result", style.compactStrong, { keepWithNext: 30 });
    bullets(context, block.limitations, style.compact);
  }
  for (const finding of block.findings) await drawFindingCard(context, finding);
  if (block.inventory.length > 0) await inventoryTable(context, block.inventory);
  context.y += theme.space(4);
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

/* ------------------------------------------------------------------ */
/* Finding cards                                                       */
/* ------------------------------------------------------------------ */

interface CardRow {
  label: string;
  runs: Run[];
}

async function drawFindingCard(context: PdfContext, finding: HumanFinding): Promise<void> {
  const rows: CardRow[] = [{ label: "Result", runs: [{ text: finding.message, style: style.body }] }];
  if (finding.affected.length > 0) rows.push({ label: "Affected", runs: [{ text: finding.affectedListedBelow ? `${finding.multiplicity}, each listed below with its own observation.` : finding.affected.join("; "), style: style.compact }] });
  if (finding.observations.length > 0) rows.push({ label: "Observed", runs: finding.observations.map((line, index) => ({ text: line, style: style.compact, gapBefore: index > 0 ? theme.space(1) : 0 })) });
  if (finding.missing) rows.push({ label: "What is missing", runs: [{ text: finding.missing, style: style.body }] });
  if (finding.limitation) rows.push({ label: "Tool limitation", runs: [{ text: finding.limitation, style: style.compact }] });
  rows.push({ label: "Next step", runs: [{ text: finding.action, style: style.body }] });
  if (finding.basis) rows.push({ label: "Rule source", runs: [{ text: finding.basis.label, style: finding.basis.url ? { ...style.compact, color: LINK_COLOR } : style.compact, link: finding.basis.url }] });
  await drawCard(context, finding, rows);
}

/**
 * A finding card: status chip, bold title, labelled rows and the per-record
 * observations. It breaks between rows and inside the record list; each page
 * segment keeps its status stripe, and a continuation repeats the title.
 */
async function drawCard(context: PdfContext, finding: HumanFinding, rows: CardRow[]): Promise<void> {
  const { doc } = context;
  const pad = theme.space(3);
  const stripe = 3;
  const innerX = left + stripe + pad;
  const innerWidth = contentWidth - stripe - pad * 2;
  const labelWidth = 92;
  const valueX = innerX + labelWidth;
  const valueWidth = innerWidth - labelWidth;
  const tone = theme.tone[finding.tone];
  const chipHeight = 16;
  const headerRuns: Run[] = [{ text: finding.title, style: style.cardTitle, gapBefore: theme.space(2) }];
  const headerHeight = chipHeight + stackHeight(doc, headerRuns, innerWidth);
  const rowHeights = rows.map((row) => Math.max(measure(doc, row.label, style.label, labelWidth - theme.space(2)), stackHeight(doc, row.runs, valueWidth)));

  ensureSpace(context, pad + headerHeight + theme.space(3) + (rowHeights[0] ?? 0) + pad);
  let segmentTop = context.y;
  anchor(context, finding.key);

  const closeSegment = (bottom: number) => {
    doc.save().rect(left, segmentTop, stripe, bottom - segmentTop).fill(tone.marker).restore();
    doc.save().rect(left + stripe, segmentTop, contentWidth - stripe, bottom - segmentTop).lineWidth(0.5).strokeColor(color.rule).stroke().restore();
  };
  const breakPage = () => {
    closeSegment(context.y + pad);
    newPage(context);
    segmentTop = context.y;
    context.y += pad;
    context.y = put(doc, `${finding.title} — continued (${finding.statusLabel})`, style.compactStrong, innerX, context.y, innerWidth) + theme.space(2);
  };
  const room = () => PDF_PAGE.contentBottom - pad - context.y;

  context.y += pad;
  statusChip(doc, finding.tone, finding.statusLabel, innerX, context.y);
  put(doc, finding.severity ? `Recorded severity ${finding.severity}` : "", style.compactSubtle, innerX + chipWidth(doc, finding.statusLabel) + theme.space(2), context.y + 1.5, innerWidth / 2);
  put(doc, finding.multiplicity, style.compactStrong, innerX, context.y + 1.5, innerWidth, "right");
  context.y = drawStack(doc, headerRuns, innerX, context.y + chipHeight, innerWidth) + theme.space(3);

  const pageRoom = PDF_PAGE.contentBottom - PDF_PAGE.contentTop - pad * 2;
  const drawRow = (row: CardRow, measured: number) => {
    let runs = row.runs;
    let height = measured;
    while (runs.length > 0) {
      if (height <= room()) {
        put(doc, row.label, style.label, innerX, context.y + 1.5, labelWidth - theme.space(2));
        context.y = Math.max(context.y + height, drawStack(doc, runs, valueX, context.y, valueWidth)) + theme.space(2);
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
  };
  // The rule source and next step close the card; per-record observations come before them.
  const closing = rows.filter((row) => row.label === "Next step" || row.label === "Rule source");
  rows.forEach((row, index) => {
    if (!closing.includes(row)) drawRow(row, rowHeights[index]);
  });

  if (finding.records.length > 0) {
    if (style.label.leading + style.compact.leading * 2 > room()) breakPage();
    context.y = put(doc, "PER RECORD", style.label, innerX, context.y + theme.space(1), innerWidth) + theme.space(1);
    const subjectWidth = 170;
    const textX = innerX + subjectWidth + theme.space(3);
    const textWidth = innerWidth - subjectWidth - theme.space(3);
    for (const [index, record] of finding.records.entries()) {
      let cells: [Run[], Run[]] = [[{ text: record.subjects.join("; "), style: style.compactStrong }], [{ text: record.text, style: style.compact }]];
      while (cells[0].length > 0 || cells[1].length > 0) {
        const height = Math.max(stackHeight(doc, cells[0], subjectWidth), stackHeight(doc, cells[1], textWidth));
        if (height <= room()) {
          const bottom = Math.max(drawStack(doc, cells[0], innerX, context.y, subjectWidth), drawStack(doc, cells[1], textX, context.y, textWidth), context.y + height);
          context.y = bottom + theme.space(1);
          break;
        }
        // A short row moves to the next page whole; a long row is split between lines.
        const subjects = height > pageRoom / 2 ? takeStack(doc, cells[0], subjectWidth, room()) : [[], cells[0]];
        const text = height > pageRoom / 2 ? takeStack(doc, cells[1], textWidth, room()) : [[], cells[1]];
        if (subjects[0].length > 0 || text[0].length > 0) {
          context.y = Math.max(drawStack(doc, subjects[0], innerX, context.y, subjectWidth), drawStack(doc, text[0], textX, context.y, textWidth));
          cells = [subjects[1], text[1]];
        }
        breakPage();
      }
      if (index % 50 === 49) await yieldToEventLoop(context);
    }
    context.y += theme.space(2);
  }
  rows.forEach((row, index) => {
    if (closing.includes(row)) drawRow(row, rowHeights[index]);
  });
  context.y += pad - theme.space(2);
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
/* Inventory and tables                                                */
/* ------------------------------------------------------------------ */

interface TableColumn {
  header: string;
  width: number;
}

interface TableRow {
  cells: Run[][];
  /** Draws a marker beside the first cell. */
  tone?: Tone;
  /** Lines drawn across the full row width below the cells, such as a long list of affected elements. */
  tail?: Run[];
}

async function inventoryTable(context: PdfContext, rows: HumanRow[]): Promise<void> {
  if (rows.length === 0) return;
  const checkWidth = 196;
  const resultWidth = 88;
  const columns: TableColumn[] = [
    { header: "Check", width: checkWidth },
    { header: "Result", width: resultWidth },
    { header: "Recorded outcome", width: contentWidth - checkWidth - resultWidth },
  ];
  const tableRows: TableRow[] = rows.map((row) => {
    const decided = row.tone === "pass" || row.tone === "not_applicable";
    const affected = decided || row.affected.length === 0 ? "" : `Affected: ${row.affected.join("; ")}`;
    // A short list of affected elements stays beside the outcome; a longer one runs across the full row width.
    const wide = affected.length > 160;
    return {
      tone: row.tone,
      cells: [
        [
          { text: row.title, style: style.compactStrong, indent: 13 },
          { text: row.multiplicity, style: style.compactSubtle, indent: 13 },
        ],
        [{ text: row.statusLabel, style: { ...style.compactStrong, color: theme.tone[row.tone].text } }],
        [{ text: row.message, style: style.compact }, ...(affected && !wide ? [{ text: affected, style: style.compactSubtle, gapBefore: theme.space(1) }] : [])],
      ],
      ...(wide ? { tail: [{ text: affected, style: style.compactSubtle }] } : {}),
    };
  });
  await drawTable(context, columns, tableRows);
}

/**
 * A table whose rows are measured once and drawn as measured. A row taller
 * than the room left is split between lines, never clipped; the header and a
 * "continued" label repeat on the next page.
 */
async function drawTable(context: PdfContext, columns: TableColumn[], rows: TableRow[]): Promise<void> {
  const { doc } = context;
  const padX = theme.space(2);
  const padY = theme.space(1) + 1;
  const headerHeight = style.eyebrow.leading + padY * 2;
  const total = columns.reduce((sum, column) => sum + column.width, 0);
  if (Math.abs(total - contentWidth) > 1) throw new ExportError("render_failed", `Table columns are ${total} points wide, expected ${contentWidth}.`, 500);

  const drawHeader = () => {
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
      const required = needed + (row.tail?.length ? style.compact.leading : 0);
      const room = PDF_PAGE.contentBottom - context.y;
      let draw = cells;
      let rest: Run[][] = cells.map(() => []);
      if (required > room) {
        const fresh = context.y <= PDF_PAGE.contentTop + headerHeight + 0.5;
        // A short row moves to the next page whole; a long row is split between lines.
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

/** The full-width lines of a row, split between lines across pages with a "continued" label. */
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
/* Readiness, limitations and glossary                                 */
/* ------------------------------------------------------------------ */

async function drawReadiness(context: PdfContext, report: HumanReport): Promise<void> {
  sectionHeading(context, "readiness", SECTION.readiness, true);
  paragraph(context, "Run-level entries that describe the test inputs available from this run. They are not results for one list.", style.bodySubtle, { gapAfter: theme.space(3) });
  for (const table of report.readiness) {
    const height = measure(context.doc, table.title, style.subsection, contentWidth);
    ensureSpace(context, theme.space(4) + height + 90);
    if (context.y > PDF_PAGE.contentTop + 0.5) context.y += theme.space(4);
    anchor(context, table.key);
    addOutline(context, table.key, table.title, 2, "readiness");
    context.y = put(context.doc, table.title, style.subsection, left, context.y, contentWidth) + theme.space(2);
    for (const paragraphText of table.intro) paragraph(context, paragraphText, style.body, { gapAfter: theme.space(2) });
    await drawTable(
      context,
      [
        { header: table.columns[0], width: 200 },
        { header: table.columns[1], width: 96 },
        { header: table.columns[2], width: contentWidth - 296 },
      ],
      table.rows.map(({ row, result, needed }) => ({
        tone: row.tone,
        cells: [
          [{ text: row.title, style: style.compactStrong, indent: 13 }],
          [{ text: result, style: { ...style.compactStrong, color: theme.tone[row.tone].text } }],
          [{ text: needed, style: style.compact }],
        ],
      })),
    );
    context.y += theme.space(4);
  }
}

function drawClosing(context: PdfContext, report: HumanReport): void {
  sectionHeading(context, "limitations", SECTION.limitations, true);
  subsection(context, "Limitations of this report", 40);
  bullets(context, report.limitations, style.compact);
  if (report.glossary.length > 0) {
    context.y += theme.space(3);
    subsection(context, "Glossary", 40);
    keyValues(context, report.glossary.map((entry) => ({ label: entry.term, value: entry.definition })));
  }
}

/* ------------------------------------------------------------------ */
/* Running header and footer                                           */
/* ------------------------------------------------------------------ */

function drawRunningHeadersAndFooters(context: PdfContext, report: HumanReport): void {
  const { doc } = context;
  const range = doc.bufferedPageRange();
  const scope = report.eyebrow;
  const footer = `${report.software} · assessed ${report.assessed}`;
  for (let index = 0; index < range.count; index += 1) {
    doc.switchToPage(range.start + index);
    const page = `Page ${index + 1} of ${range.count}`;
    applyStyle(doc, style.runnerData);
    const pageWidth = doc.widthOfString(page);
    if (index > 0) {
      applyStyle(doc, style.runner);
      const scopeWidth = doc.widthOfString(scope);
      putLine(doc, context.pageHeadings.get(index) ?? report.title, style.runner, left, PDF_PAGE.headerBaseline, contentWidth - scopeWidth - theme.space(4));
      putLine(doc, scope, style.runner, left + contentWidth - scopeWidth, PDF_PAGE.headerBaseline, scopeWidth + 1);
      doc.save().moveTo(left, PDF_PAGE.headerRule).lineTo(left + contentWidth, PDF_PAGE.headerRule).lineWidth(0.5).strokeColor(color.rule).stroke().restore();
    }
    doc.save().moveTo(left, PDF_PAGE.footerRule).lineTo(left + contentWidth, PDF_PAGE.footerRule).lineWidth(0.5).strokeColor(color.rule).stroke().restore();
    putLine(doc, footer, style.runnerData, left, PDF_PAGE.footerBaseline, contentWidth - pageWidth - theme.space(4));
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

/** The height of text at a width; text with a URL is measured with the same URL-safe line layout it is drawn with. */
function measure(doc: PDFKit.PDFDocument, text: string, textStyle: TextStyle, width: number, segments?: TextSegment[]): number {
  if (!text) return 0;
  applyStyle(doc, textStyle);
  const parts = segments ?? urlSegments(text);
  if (parts) return linesHeight(doc, textStyle, layoutLines(doc, parts, width).length);
  return doc.heightOfString(text, textOptions(textStyle, width));
}

/** The segments of text that contains an exact HTTP(S) URL; undefined for text without one. */
function urlSegments(text: string): TextSegment[] | undefined {
  if (!/https?:\/\//i.test(text)) return undefined;
  const segments = linkSegments(text);
  return segments.some((segment) => segment.url) ? segments : undefined;
}

/**
 * Draw wrapped text at (x, y) and return the y below it. A link or goTo
 * target underlines the text and gives every drawn line its own annotation.
 * Text that contains a URL is laid out line by line so that a URL breaks
 * only after one of its own separators and never inside `https://`; each
 * line of the URL is drawn as exactly the characters it holds, underlined
 * in the link colour, with a URI annotation to the complete URL.
 */
function put(
  doc: PDFKit.PDFDocument,
  text: string,
  textStyle: TextStyle,
  x: number,
  y: number,
  width: number,
  align?: "left" | "right",
  target: { link?: string; goTo?: string; segments?: TextSegment[] } = {},
): number {
  if (!text) return y;
  applyStyle(doc, textStyle);
  // A run that links as a whole to the URL it shows is laid out like any other URL.
  const segments = target.goTo ? undefined : target.link ? (target.link === text ? [{ text, url: text }] : undefined) : (target.segments ?? urlSegments(text));
  if (segments) {
    const lines = layoutLines(doc, segments, width);
    const step = linesHeight(doc, textStyle, 2) - linesHeight(doc, textStyle, 1);
    lines.forEach((line, index) => {
      let cursor = x;
      for (const fragment of line.fragments) {
        doc.fillColor(fragment.url ? LINK_COLOR : textStyle.color).text(fragment.text, cursor, y + index * step, {
          lineBreak: false,
          characterSpacing: textStyle.tracking ?? 0,
          link: fragment.url ?? null,
          underline: fragment.url !== undefined,
        } as PDFKit.Mixins.TextOptions);
        cursor += doc.widthOfString(fragment.text);
      }
    });
    return y + linesHeight(doc, textStyle, lines.length);
  }
  const linked = target.link !== undefined || target.goTo !== undefined;
  doc.fillColor(textStyle.color).text(text, x, y, { ...textOptions(textStyle, width, align), link: target.link ?? null, goTo: target.goTo, underline: linked } as PDFKit.Mixins.TextOptions);
  return doc.y;
}

/** The height PDFKit gives `count` lines of a style, so laid-out lines advance exactly like wrapped text. */
function linesHeight(doc: PDFKit.PDFDocument, textStyle: TextStyle, count: number): number {
  if (count === 0) return 0;
  applyStyle(doc, textStyle);
  return doc.heightOfString(Array.from({ length: count }, () => "X").join("\n"), textOptions(textStyle, 10_000));
}

interface Token {
  text: string;
  url?: string;
}

/** URL characters after which a URL may wrap. */
const URL_BREAK_AFTER = /[/?&=#\-_.~;,]/;

/**
 * Greedy line layout of text with URLs. Prose breaks at spaces; a URL breaks
 * only after its own separators (never inside the scheme and `//`), and
 * punctuation that follows a URL stays on the URL's last line. A piece wider
 * than a whole line is cut between characters. No character is added, and
 * every URL fragment keeps the complete URL as its link destination.
 */
function layoutLines(doc: PDFKit.PDFDocument, segments: TextSegment[], width: number): Array<{ fragments: TextSegment[] }> {
  const tokens: Token[] = [];
  for (const segment of segments) {
    if (segment.url) {
      const scheme = segment.text.match(/^[a-z][a-z0-9+.-]*:\/\//i)?.[0].length ?? 0;
      let start = 0;
      for (let index = scheme; index < segment.text.length - 1; index += 1) {
        if (URL_BREAK_AFTER.test(segment.text[index]) && !URL_BREAK_AFTER.test(segment.text[index + 1])) {
          tokens.push({ text: segment.text.slice(start, index + 1), url: segment.url });
          start = index + 1;
        }
      }
      tokens.push({ text: segment.text.slice(start), url: segment.url });
    } else {
      for (const match of segment.text.matchAll(/\s*\S+\s*|\s+/g)) tokens.push({ text: match[0] });
    }
  }
  // A break is allowed at whitespace and between the pieces of one URL; nowhere else.
  const groups: Token[][] = [];
  tokens.forEach((token, index) => {
    const previous = tokens[index - 1];
    const breakable = !previous || /\s$/.test(previous.text) || /^\s/.test(token.text) || (previous.url !== undefined && previous.url === token.url);
    if (breakable) groups.push([token]);
    else groups.at(-1)!.push(token);
  });
  const widthOf = (text: string) => doc.widthOfString(text);
  const lines: Token[][] = [];
  let current: Token[] = [];
  let used = 0;
  const newLine = () => {
    lines.push(current);
    current = [];
    used = 0;
  };
  const place = (token: Token) => {
    if (current.length > 0 && used + widthOf(token.text.trimEnd()) > width) newLine();
    // A line never starts with the space it broke at.
    const piece = current.length === 0 ? { ...token, text: token.text.trimStart() } : token;
    if (!piece.text) return;
    if (current.length === 0 && widthOf(piece.text.trimEnd()) > width) {
      // A single piece wider than the line: cut between characters, as any renderer must.
      let rest = piece;
      while (widthOf(rest.text.trimEnd()) > width) {
        let cut = 1;
        while (cut < rest.text.length && widthOf(rest.text.slice(0, cut + 1)) <= width) cut += 1;
        lines.push([{ ...rest, text: rest.text.slice(0, cut) }]);
        rest = { ...rest, text: rest.text.slice(cut) };
      }
      current = [rest];
      used = widthOf(rest.text);
      return;
    }
    current.push(piece);
    used += widthOf(piece.text);
  };
  for (const group of groups) {
    const groupWidth = widthOf(group.map((token) => token.text).join("").trim());
    // A group that fits on a line moves to the next line whole; a wider one is broken where it must be.
    if (current.length > 0 && used + groupWidth > width && groupWidth <= width) newLine();
    for (const token of group) place(token);
  }
  if (current.length > 0) lines.push(current);
  return lines.map((line) => {
    const fragments: TextSegment[] = [];
    for (const token of line) {
      const last = fragments.at(-1);
      if (last && last.url === token.url) last.text += token.text;
      else fragments.push(token.url ? { text: token.text, url: token.url } : { text: token.text });
    }
    const tail = fragments.at(-1);
    if (tail) tail.text = tail.text.trimEnd();
    return { fragments: fragments.filter((fragment) => fragment.text.length > 0) };
  });
}

/** One line, shortened with an ellipsis when it does not fit (running header and footer only). */
function putLine(doc: PDFKit.PDFDocument, text: string, textStyle: TextStyle, x: number, y: number, width: number): void {
  applyStyle(doc, textStyle);
  doc.fillColor(textStyle.color).text(text, x, y, { width, height: textStyle.leading, ellipsis: true, lineBreak: false, link: null, underline: false } as PDFKit.Mixins.TextOptions);
}

function stackHeight(doc: PDFKit.PDFDocument, runs: Run[], width: number): number {
  return runs.reduce((total, run) => total + (run.gapBefore ?? 0) + measure(doc, run.text, run.style, width - (run.indent ?? 0), run.segments), 0);
}

/** Draw runs top to bottom; the cursor follows whichever is lower, the measured or the drawn height. */
function drawStack(doc: PDFKit.PDFDocument, runs: Run[], x: number, y: number, width: number): number {
  let cursor = y;
  for (const run of runs) {
    cursor += run.gapBefore ?? 0;
    const height = measure(doc, run.text, run.style, width - (run.indent ?? 0), run.segments);
    const drawn = put(doc, run.text, run.style, x + (run.indent ?? 0), cursor, width - (run.indent ?? 0), undefined, { link: run.link, goTo: run.goTo, segments: run.segments });
    cursor = Math.max(cursor + height, drawn);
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
    const height = measure(doc, run.text, run.style, runWidth, run.segments);
    if (used + gap + height <= maxHeight) {
      head.push({ ...run, gapBefore: gap });
      used += gap + height;
      continue;
    }
    const room = maxHeight - used - gap;
    if (room >= run.style.leading && !run.link && !run.goTo) {
      const [first, rest] = splitRun(doc, run, runWidth, room);
      if (first) head.push({ ...first, gapBefore: gap });
      return [head, [{ ...rest, gapBefore: 0 }, ...runs.slice(index + 1)].filter((item) => item.text.length > 0)];
    }
    return [head, [{ ...run, gapBefore: 0 }, ...runs.slice(index + 1)]];
  }
  return [head, []];
}

/**
 * The longest head of a run that fits in `maxHeight`. Prose is cut after a
 * space or a list separator. Text with a URL is cut between the lines of its
 * URL-safe layout, and both parts keep explicit segments, so every part of a
 * URL still links to the complete URL.
 */
function splitRun(doc: PDFKit.PDFDocument, run: Run, width: number, maxHeight: number): [Run | undefined, Run] {
  const { text } = run;
  const segments = run.segments ?? urlSegments(text);
  if (segments) {
    applyStyle(doc, run.style);
    const lines = layoutLines(doc, segments, width);
    let fit = 0;
    while (fit < lines.length && linesHeight(doc, run.style, fit + 1) <= maxHeight) fit += 1;
    if (fit === 0) return [undefined, run];
    const part = (from: number, to: number): Run => {
      const joined: TextSegment[] = [];
      lines.slice(from, to).forEach((line, index) => {
        line.fragments.forEach((fragment, position) => {
          const last = joined.at(-1);
          // Lines of one URL join directly; anything else was separated by the space the layout broke at.
          const separator = index > 0 && position === 0 && !(last?.url && last.url === fragment.url) ? " " : "";
          if (separator && last && !last.url) last.text += separator;
          else if (separator) joined.push({ text: separator });
          const tail = joined.at(-1);
          if (tail && tail.url === fragment.url) tail.text += fragment.text;
          else joined.push({ ...fragment });
        });
      });
      return { ...run, text: joined.map((fragment) => fragment.text).join(""), segments: joined };
    };
    return [part(0, fit), part(fit, lines.length)];
  }
  const cuts: number[] = [];
  for (const match of text.matchAll(/[\s,;]+/g)) {
    const cut = (match.index ?? 0) + match[0].length;
    if (cut < text.length) cuts.push(cut);
  }
  let low = 0;
  let high = cuts.length - 1;
  let best = -1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (measure(doc, text.slice(0, cuts[middle]).trimEnd(), run.style, width) <= maxHeight) {
      best = middle;
      low = middle + 1;
    } else high = middle - 1;
  }
  if (best < 0) {
    // An unbroken token without spaces: cut between characters, as PDFKit itself would wrap it.
    let lowChar = 1;
    let highChar = text.length;
    while (lowChar < highChar) {
      const middle = Math.ceil((lowChar + highChar) / 2);
      if (measure(doc, text.slice(0, middle), run.style, width) <= maxHeight) lowChar = middle;
      else highChar = middle - 1;
    }
    if (measure(doc, text.slice(0, lowChar), run.style, width) > maxHeight) return [undefined, run];
    return [{ ...run, text: text.slice(0, lowChar) }, { ...run, text: text.slice(lowChar) }];
  }
  return [{ ...run, text: text.slice(0, cuts[best]).trimEnd() }, { ...run, text: text.slice(cuts[best]) }];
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

/** A bookmark under `parentKey` (or at the top level), pointing at the current position. */
function addOutline(context: PdfContext, key: string, title: string, level: 1 | 2 | 3, parentKey?: string): void {
  const parent = level === 1 ? context.doc.outline : (context.outline.get(parentKey ?? "") ?? context.doc.outline);
  const item = parent.addItem(title, { top: context.y } as never);
  context.outline.set(key, item);
}

/** A top-level section. A major section starts a page; a following one only keeps its heading with what follows. */
function sectionHeading(context: PdfContext, key: string, title: string, startPage: boolean): void {
  if (startPage) newPage(context);
  else {
    ensureSpace(context, theme.space(8) + style.section.leading + 120);
    if (context.y > PDF_PAGE.contentTop + 0.5) context.y += theme.space(8);
  }
  anchor(context, key);
  addOutline(context, key, title, 1);
  context.y = put(context.doc, title, style.section, left, context.y, contentWidth) + theme.space(3);
}

function subsection(context: PdfContext, title: string, keepWithNext = 70): void {
  const height = measure(context.doc, title, style.subsection, contentWidth);
  ensureSpace(context, theme.space(4) + height + keepWithNext);
  if (context.y > PDF_PAGE.contentTop + 0.5) context.y += theme.space(4);
  context.y = put(context.doc, title, style.subsection, left, context.y, contentWidth) + theme.space(2);
}

function paragraph(context: PdfContext, text: string, textStyle: TextStyle, options: { gapAfter?: number; keepWithNext?: number; indent?: number } = {}): void {
  const indent = options.indent ?? 0;
  const width = contentWidth - indent;
  let [run] = [{ text: text, style: textStyle }];
  let first = true;
  while (run.text) {
    const height = measure(context.doc, run.text, textStyle, width);
    const room = PDF_PAGE.contentBottom - context.y;
    if (height + (first ? (options.keepWithNext ?? 0) : 0) <= room) {
      context.y = drawStack(context.doc, [run], left + indent, context.y, width);
      break;
    }
    if (height > room && room >= textStyle.leading * 2 && height > textStyle.leading * 3) {
      const [head, tail] = splitRun(context.doc, run, width, room);
      if (head) {
        drawStack(context.doc, [head], left + indent, context.y, width);
        run = tail;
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
    const runs = [{ text: item, style: textStyle }];
    const height = stackHeight(context.doc, runs, width);
    ensureSpace(context, Math.min(height, textStyle.leading * 3));
    if (height > PDF_PAGE.contentBottom - context.y) {
      paragraph(context, item, textStyle, { indent: 14, gapAfter: theme.space(1) });
      continue;
    }
    put(context.doc, "•", textStyle, left + 3, context.y, 10);
    context.y = Math.max(context.y + height, drawStack(context.doc, runs, left + 14, context.y, width)) + theme.space(1);
  }
}

/** Label and value rows; a URL in a value is drawn exactly and linked. */
function keyValues(context: PdfContext, entries: Fact[]): void {
  const { doc } = context;
  const labelWidth = 150;
  const valueWidth = contentWidth - labelWidth;
  const padY = theme.space(1) + 1;
  for (const { label, value, data } of entries) {
    const runs = [{ text: value, style: data ? style.data : style.compact }];
    const height = Math.max(measure(doc, label, style.compactStrong, labelWidth - theme.space(3)), stackHeight(doc, runs, valueWidth)) + padY * 2;
    if (height > PDF_PAGE.contentBottom - context.y) newPage(context);
    const y = context.y;
    put(doc, label, { ...style.compactStrong, color: color.subtle }, left, y + padY, labelWidth - theme.space(3));
    const bottom = drawStack(doc, runs, left + labelWidth, y + padY, valueWidth);
    context.y = Math.max(y + height, bottom + padY);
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
