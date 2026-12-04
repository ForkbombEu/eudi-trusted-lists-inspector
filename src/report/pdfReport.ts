import { readFileSync } from "node:fs";
import { create as createFont, type Font } from "fontkit";
import PDFDocument from "pdfkit";
import { appliedStandardsLabel, ExportError } from "./exportModel.js";
import type {
  ExportArtifact,
  ExportAxisBlock,
  ExportCheck,
  ExportCounts,
  ExportEvidenceEntry,
  ExportModel,
  ExportParentContext,
} from "./exportModel.js";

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

const bodyFont = reportFont(new URL("../api/assets/fonts/InterVariable.ttf", import.meta.url));
const monoFont = reportFont(new URL("../api/assets/fonts/SourceCodeProVariable.ttf", import.meta.url));

/**
 * Parse a bundled font once per process and shape it without contextual
 * alternates. On report text dense with identifiers, hashes and URLs, Inter's
 * `calt` lookups took about half of the PDF render time while only restyling
 * glyphs such as arrows and punctuation next to capitals. Every other default
 * feature (kerning, ligatures, composition, mark positioning) still applies.
 */
function reportFont(path: URL): Font {
  const font = createFont(readFileSync(path)) as Font;
  const layout = font.layout.bind(font);
  font.layout = (text, features, script, language, direction) => layout(text, features ?? { calt: false }, script, language, direction);
  return font;
}

const pageMargin = 48;
const footerHeight = 30;
const colors = {
  indigo: "#220E7E",
  ink: "#1F2937",
  muted: "#667085",
  line: "#D0D5DD",
  headerFill: "#EEEAFE",
  rowFill: "#F9FAFB",
  pass: "#067647",
  warn: "#B54708",
  fail: "#B42318",
  neutral: "#475467",
};

interface TableColumn {
  header: string;
  width: number;
  mono?: boolean;
}

interface PdfContext {
  doc: PDFKit.PDFDocument;
  width: number;
  startedAt: number;
  limits: PdfExportLimits;
  lastYield: number;
}

/**
 * Render the export model to a self-contained PDF. Fonts come from the bundled
 * TTFs; no URL, image, font or conversion service is fetched. Generation is
 * chunked with setImmediate yields and bounded before/after rendering so a
 * large report fails explicitly instead of blocking the event loop or
 * returning a partial document.
 */
export async function renderExportPdf(model: ExportModel, limits: PdfExportLimits = DEFAULT_PDF_LIMITS): Promise<Buffer> {
  assertModelLimits(model, limits);
  const doc = new PDFDocument({
    size: "A4",
    margin: pageMargin,
    bufferPages: true,
    compress: true,
    info: {
      Title: `WE BUILD Trusted List Audit — ${model.scope.title}`,
      Author: model.tool.name,
      Subject: model.scope.statement,
      Creator: `${model.tool.name} ${model.tool.version}`,
      Producer: "pdfkit",
      Keywords: `EUDI trusted list, ${model.scope.kind}, export model v${model.exportVersion}`,
    },
  });
  // PDFKit accepts a parsed fontkit font at runtime; its type declarations list only paths and bytes.
  doc.registerFont("body", bodyFont as unknown as PDFKit.Mixins.PDFFontSource);
  doc.registerFont("mono", monoFont as unknown as PDFKit.Mixins.PDFFontSource);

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
  const appendixBytes = model.evidenceAppendix.reduce((total, entry) => total + entry.bytes, 0);
  if (evidenceBytes + appendixBytes > limits.maxEvidenceBytes) {
    throw new ExportError(
      "too_large",
      `The scope contains more than ${limits.maxEvidenceBytes} bytes of check evidence. Narrow the scope or use the JSON export for the complete evidence.`,
    );
  }
}

async function renderDocument(doc: PDFKit.PDFDocument, model: ExportModel, limits: PdfExportLimits): Promise<void> {
  const context: PdfContext = {
    doc,
    width: doc.page.width - pageMargin * 2,
    startedAt: Date.now(),
    limits,
    lastYield: Date.now(),
  };
  doc.on("pageAdded", () => {
    doc.save();
    doc
      .font("body")
      .fontSize(8)
      .fillColor(colors.muted)
      .text(softWrap(model.scope.title, 60), pageMargin, 20, { width: context.width, lineBreak: true });
    doc.restore();
    doc.y = doc.page.margins.top;
  });

  await drawCover(context, model);
  context.doc.moveDown(0.5);
  drawSummary(context, model);
  drawStandards(context, model);
  if (model.parentContext) drawParentContext(context, model.parentContext);
  await drawArtifactOverview(context, model);

  for (const artifact of model.artifacts) {
    await drawArtifact(context, artifact, model);
    await yieldToEventLoop(context);
  }
  if (model.fixtureGroups.length > 0) {
    writeHeading(context, "Fixture readiness and test scenarios", 1);
    writeParagraph(context, "Report-level groups that describe test inputs and scenarios. They are not production trust decisions.");
    for (const group of model.fixtureGroups) {
      ensureSpace(context, 90);
      writeHeading(context, group.title, 2);
      writeParagraph(context, group.description, { color: colors.muted });
      drawCountsTable(context, group.counts);
      await drawChecks(context, group.checks, model.evidenceAppendix);
      await yieldToEventLoop(context);
    }
  }

  await drawEvidenceAppendix(context, model.evidenceAppendix);
  drawLimitations(context, model);
  drawPageNumbers(context, model);
}

async function drawCover(context: PdfContext, model: ExportModel): Promise<void> {
  const { doc, width } = context;
  doc.fillColor(colors.indigo).font("body").fontSize(22).text("WE BUILD Trusted List Audit", pageMargin, doc.y, { width });
  doc.moveDown(0.25);
  doc.fillColor(colors.ink).fontSize(15).text(softWrap(model.scope.title, 70), { width });
  doc.moveDown(0.35);
  doc.fillColor(colors.muted).fontSize(9).text(softWrap(model.scope.statement, 90), { width });
  doc.moveDown(0.5);
  doc.moveTo(pageMargin, doc.y).lineTo(pageMargin + width, doc.y).strokeColor(colors.line).lineWidth(0.7).stroke();
  doc.moveDown(0.5);

  drawKeyValues(context, [
    ["Export scope", scopeLabel(model.scope.kind)],
    ["Result IDs", model.scope.resultIds.join(", ") || "none"],
    ["Assessment time", model.assessmentTime],
    ["Tool", `${model.tool.name} ${model.tool.version}`],
    ["Build revision", describeRevision(model.tool)],
    ["Input", model.input.source],
    ["Input SHA-256", model.input.sha256 ?? "not recorded"],
    ["Export model", `v${model.exportVersion}`],
  ]);

  doc.moveDown(0.4);
  doc
    .fillColor(colors.fail)
    .fontSize(8)
    .text(
      "This is a technical inspection of the saved snapshot, not legal certification, an official EU qualification, or a production trust decision. No source is fetched or re-audited during export.",
      pageMargin,
      doc.y,
      { width },
    );
  await yieldToEventLoop(context);
}

function drawSummary(context: PdfContext, model: ExportModel): void {
  writeHeading(context, "Status summary", 1);
  writeParagraph(
    context,
    "Counts use the shared finding presentation model. Not applicable is a completed applicability decision and is counted separately from Unresolved.",
  );
  drawCountsTable(context, model.counts);
}

function drawStandards(context: PdfContext, model: ExportModel): void {
  writeHeading(context, "Standard bundles and application profiles available in this build", 1);
  writeParagraph(context, "Availability is not application: each artifact lists the standards and profile actually applied to it.");
  if (model.standards.length === 0) {
    writeParagraph(context, "Standard provenance was not recorded in this saved snapshot.");
  }
  for (const standard of model.standards) {
    writeParagraph(context, `${standard.standard} ${standard.version}: profiles ${standard.profiles.join(", ") || "none"}`, { mono: false });
    for (const schema of standard.schemas) {
      writeParagraph(
        context,
        `${schema.binding.toUpperCase()} schema ${schema.sourcePath}; SHA-256 ${schema.sha256}; source ${schema.sourceRepository ?? "not recorded"} ${schema.sourceTag ?? ""} ${schema.sourceCommit ?? ""}`,
        { mono: true, indent: 12 },
      );
    }
  }
  for (const profile of model.applicationProfiles) {
    writeParagraph(
      context,
      `Opt-in application profile ${profile.id}: ${profile.label}; source ${profile.sourceUrl} at ${profile.sourceRevision} (${profile.sourceState.replace("_", " ")}, not a released standard); applied only when explicitly selected`,
      { mono: false },
    );
    for (const reference of profile.standards) {
      writeParagraph(context, `${reference.standard} ${reference.edition} (${reference.status})`, { mono: false, indent: 12 });
    }
  }
}

function drawParentContext(context: PdfContext, parent: ExportParentContext): void {
  writeHeading(context, "Parent and declaration context", 1);
  writeParagraph(context, "This is context only. No parent or index trust is inherited by the exported list.");
  const entries: Array<[string, string]> = [
    ["Parent input", `${parent.input.source} (${parent.input.kind})`],
    ["Parent input SHA-256", parent.input.sha256 ?? "not recorded"],
    ["Parent scheme operator", parent.lotl.schemeOperatorName ?? "not available"],
    ["Parent scheme name", parent.lotl.schemeName ?? "not available"],
    ["Parent LoTE type", parent.lotl.loteType ?? "not available"],
    ["Parent sequence number", parent.lotl.sequenceNumber === undefined ? "not available" : String(parent.lotl.sequenceNumber)],
    ["Parent issue date", parent.lotl.issueDateTime ?? "not available"],
    ["Parent next update", parent.lotl.nextUpdate ?? "not available"],
    ...(parent.index
      ? ([
          ["Index assessment", `${parent.index.id}; ${parent.index.source}`],
          ["Index fetch", parent.index.fetchOutcome],
          ["Index input SHA-256", parent.index.inputSha256 ?? "not recorded"],
          ["Index verdicts", `TS 119 612 ${parent.index.verdicts.ts119612.conformanceLevel}; TS 119 602 ${parent.index.verdicts.ts119602.conformanceLevel}`],
        ] as Array<[string, string]>)
      : []),
    ["Pointer declaration", `${parent.pointerDeclaration.loteType ?? "unknown type"}; ${parent.pointerDeclaration.mimeType ?? "unknown MIME"}; ${parent.pointerDeclaration.schemeOperatorName ?? "unknown operator"}; ${parent.pointerDeclaration.schemeTerritory ?? "unknown territory"}`],
    ["Trust scope", parent.trustScope],
  ];
  drawKeyValues(context, entries);
}

async function drawArtifactOverview(context: PdfContext, model: ExportModel): Promise<void> {
  writeHeading(context, "Artifacts at a glance", 1);
  if (model.artifacts.length === 0) {
    writeParagraph(context, "No artifacts were recorded in this scope.");
    return;
  }
  await drawTable(
    context,
    [
      { header: "#", width: 22 },
      { header: "Artifact ID", width: 100 },
      { header: "Source", width: context.width - 330 },
      { header: "Fetch", width: 75 },
      { header: "TS 119 612", width: 65 },
      { header: "TS 119 602", width: 68 },
    ],
    model.artifacts.map((artifact) => [
      String(artifact.index),
      artifact.id,
      artifact.source,
      describeFetch(artifact),
      artifact.verdicts.ts119612.conformanceLevel,
      artifact.verdicts.ts119602.conformanceLevel,
    ]),
  );
}

async function drawArtifact(context: PdfContext, artifact: ExportArtifact, model: ExportModel): Promise<void> {
  ensureSpace(context, 90);
  writeHeading(context, `${artifact.index}. ${artifact.source}`, 1);
  writeParagraph(context, `Scope role: ${artifact.role}. Artifact ID: ${artifact.id}.`, { color: colors.muted });

  writeHeading(context, "Identity and provenance", 2);
  drawKeyValues(context, [
    ["Source", artifact.source],
    ["Declared LoTE type", artifact.declared.loteType ?? "not available"],
    ["Declared MIME type", artifact.declared.mimeType ?? "not available"],
    ["Declared scheme operator", artifact.declared.schemeOperatorName ?? "not available"],
    ["Declared scheme territory", artifact.declared.schemeTerritory ?? "not available"],
    ["Fetch outcome", describeFetch(artifact)],
    ["Fetched bytes", artifact.fetch.bytes === undefined ? "not recorded" : String(artifact.fetch.bytes)],
    ["Input SHA-256", artifact.inputSha256 ?? "not recorded"],
    ["Detected artifact", `${artifact.detected.artifactKind} (${artifact.detected.format})`],
    ["TS 119 602 classification", `${artifact.classification.dataModel}; binding ${artifact.classification.binding} (${artifact.classification.bindingStatus}); profile ${artifact.classification.profile} (${artifact.classification.profileStatus})`],
    ["Applicability", `TS 119 612 ${artifact.applicability.ts119612}; TS 119 602 ${artifact.applicability.ts119602}; WE BUILD ${artifact.applicability.weBuildProfile}; EUDI trust role ${artifact.applicability.eudiTrustRole}`],
    ["Verdicts", `TS 119 612 ${artifact.verdicts.ts119612.conformanceLevel} (score ${artifact.verdicts.ts119612.score ?? "n/a"}); TS 119 602 ${artifact.verdicts.ts119602.conformanceLevel} (score ${artifact.verdicts.ts119602.score ?? "n/a"})`],
    ...artifact.verdicts.referenceProfiles.map((profile) => [profile.label, `applicability ${profile.applicability}; recognized ${profile.recognized ? "yes" : "no"}`] as [string, string]),
    ...(artifact.verdicts.aptitudeProfile
      ? ([["APTITUDE pilot profile", `${artifact.verdicts.aptitudeProfile.profileId} at source revision ${artifact.verdicts.aptitudeProfile.profileRevision}: ${artifact.verdicts.aptitudeProfile.status}${artifact.verdicts.aptitudeProfile.subStatus ? ` (${artifact.verdicts.aptitudeProfile.subStatus})` : ""}; separate axis, not an official EU qualification`]] as Array<[string, string]>)
      : []),
    ...(artifact.coverage.ts119612
      ? ([["TS 119 612 coverage", formatCoverage(artifact.coverage.ts119612)]] as Array<[string, string]>)
      : []),
    ...(artifact.coverage.ts119602
      ? ([["TS 119 602 coverage", formatCoverage(artifact.coverage.ts119602)]] as Array<[string, string]>)
      : []),
    ["Applied standards and schemas", appliedStandardsLabel(artifact.appliedStandards)],
    ["Applied application profile", artifact.verdicts.aptitudeProfile ? artifact.verdicts.aptitudeProfile.profileId : "none selected"],
    ...(artifact.limitations.length > 0 ? ([["Artifact limitations", artifact.limitations.join("; ")]] as Array<[string, string]>) : []),
  ]);

  writeHeading(context, "Status counts (strict findings)", 2);
  writeParagraph(context, "Includes the synthetic fetch finding for this artifact. Not applicable is excluded from Unresolved.");
  drawCountsTable(context, artifact.counts);

  writeHeading(context, "Strict ETSI and reference-profile check inventory", 2);
  await drawChecks(context, artifact.checks, model.evidenceAppendix);
  await yieldToEventLoop(context);

  for (const axis of artifact.axisBlocks) {
    await drawAxis(context, axis, model.evidenceAppendix);
  }
}

async function drawAxis(context: PdfContext, axis: ExportAxisBlock, appendix: ExportEvidenceEntry[]): Promise<void> {
  ensureSpace(context, 90);
  writeHeading(context, `${axis.title} — separate result axis`, 2);
  writeParagraph(context, axis.statement, { color: colors.fail });
  writeParagraph(context, `Axis ${axis.axis}; status ${axis.status}. This axis is displayed next to, not merged into, the strict ETSI findings.`, { color: colors.muted });
  drawKeyValues(context, axis.details.map((detail) => [detail.label, detail.value] as [string, string]));
  if (axis.limitations.length > 0) writeParagraph(context, `Axis limitations: ${axis.limitations.join("; ")}`);
  drawCountsTable(context, axis.counts);
  await drawChecks(context, axis.checks, appendix);
}

async function drawChecks(context: PdfContext, checks: ExportCheck[], appendix: ExportEvidenceEntry[]): Promise<void> {
  if (checks.length === 0) {
    writeParagraph(context, "No checks were recorded in this scope.");
    return;
  }
  const index = new Map(appendix.map((entry) => [entry.id, entry]));
  const rows = checks.map((entry) => [checkText(entry, index), statusText(entry.check.status, entry.check.severity)]);
  await drawTable(
    context,
    [
      { header: "Check and explanation", width: context.width - 92 },
      { header: "Status", width: 92 },
    ],
    rows,
  );
}

function checkText(entry: ExportCheck, appendix: Map<string, ExportEvidenceEntry>): string {
  const { check, explanation, explained, evidenceRef } = entry;
  const lines = [`ID: ${check.id}`, `Message: ${check.message}`];
  if (explained) {
    lines.push(
      `Tests: ${explanation.whatItTests}`,
      `Why: ${explanation.why}`,
      `Action or evidence needed: ${explanation.action}`,
      `Source: ${explanation.source}`,
      `Implementation: ${implementationLabel(explanation)}`,
    );
    if (explanation.implementationNote) lines.push(`Note: ${explanation.implementationNote}`);
  }
  for (const axis of explanation.axes) lines.push(`Result axis ${axis.axis}: ${axis.label}${axis.detail ? ` — ${axis.detail}` : ""}`);
  if (check.evidence !== undefined) {
    if (evidenceRef) {
      const item = appendix.get(evidenceRef);
      lines.push(
        `Evidence: ${evidenceRef}; SHA-256 ${item?.sha256 ?? "not recorded"}; ${item?.bytes ?? "unknown"} bytes. Complete value in the JSON export; not reproduced in this PDF.`,
      );
    } else {
      lines.push(`Evidence: ${evidenceText(check.evidence)}`);
    }
  }
  return lines.join("\n");
}

function statusText(status: string, severity?: string): string {
  const label = status.replaceAll("_", " ");
  return severity ? `${label}\n${severity}` : label;
}

function drawCountsTable(context: PdfContext, counts: ExportCounts): void {
  drawTable(
    context,
    [
      { header: "Status", width: 150 },
      { header: "Count", width: 55 },
      { header: "Unresolved", width: 70 },
      { header: "Note", width: context.width - 275 },
    ],
    [
      ...counts.statuses.map((status) => [
        status.label,
        String(status.count),
        status.unresolved ? "yes" : "no",
        status.known ? "Recognised machine status" : "Unrecognised status kept visible",
      ]),
      ["Unresolved aggregate", String(counts.unresolved), "—", counts.unresolvedDefinition],
      ["Not applicable (separate decision)", String(counts.notApplicable), "no", "Excluded from Unresolved."],
    ],
  );
}

async function drawEvidenceAppendix(context: PdfContext, entries: ExportEvidenceEntry[]): Promise<void> {
  ensureSpace(context, 70);
  writeHeading(context, "Evidence appendix", 1);
  if (entries.length === 0) {
    writeParagraph(context, "No bulky or certificate evidence required an appendix entry.");
    return;
  }
  writeParagraph(
    context,
    "Bulky check evidence and certificate material are identified by stable ID and SHA-256. The complete raw values are preserved in the JSON export. No base64 certificate is printed into a narrow cell.",
  );
  await drawTable(
    context,
    [
      { header: "ID", width: 100 },
      { header: "Artifact ID", width: 110 },
      { header: "Check or source", width: 90 },
      { header: "SHA-256", width: context.width - 405 },
      { header: "Bytes", width: 45 },
      { header: "Rendering", width: 60 },
    ],
    entries.map((entry) => [
      entry.id,
      entry.artifactId,
      entry.checkId,
      entry.sha256,
      String(entry.bytes),
      entry.rendering === "json_only" ? "JSON only" : "Summary shown",
    ]),
  );
}

function drawLimitations(context: PdfContext, model: ExportModel): void {
  writeHeading(context, "Limitations", 1);
  if (model.limitations.length === 0) writeParagraph(context, "No additional limitations were recorded.");
  for (const limitation of model.limitations) writeParagraph(context, `• ${limitation}`, { indent: 2 });
  writeHeading(context, "Non-rendered raw material", 1);
  for (const item of model.nonRenderedRawMaterial) writeParagraph(context, `• ${item}`, { indent: 2 });
}

function drawPageNumbers(context: PdfContext, model: ExportModel): void {
  const { doc } = context;
  const range = doc.bufferedPageRange();
  for (let index = 0; index < range.count; index += 1) {
    doc.switchToPage(range.start + index);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc
      .save()
      .font("body")
      .fontSize(8)
      .fillColor(colors.muted)
      .text(
        `Page ${index + 1} of ${range.count} — ${model.scope.kind} export — ${model.assessmentTime}`,
        pageMargin,
        doc.page.height - footerHeight,
        { width: context.width, align: "right", lineBreak: false },
      )
      .restore();
    doc.page.margins.bottom = bottom;
  }
}

function drawKeyValues(context: PdfContext, entries: Array<[string, string]>): void {
  const rows = entries.map(([label, value]) => [label, value]);
  drawTable(
    context,
    [
      { header: "Field", width: 130 },
      { header: "Value", width: context.width - 130 },
    ],
    rows,
  );
}

async function drawTable(context: PdfContext, columns: TableColumn[], rows: string[][]): Promise<void> {
  const { doc, width } = context;
  const padding = 4;
  const fontSize = 8;
  const headerSize = 8;
  const contentBottom = () => doc.page.height - doc.page.margins.bottom;
  const rowWidth = columns.reduce((sum, column) => sum + column.width, 0);
  if (Math.abs(rowWidth - width) > 1) {
    throw new ExportError("render_failed", `Table columns are ${rowWidth} points wide, expected ${width}.`, 500);
  }

  const headerHeight = Math.max(
    ...columns.map((column) => doc.font("body").fontSize(headerSize).heightOfString(column.header, { width: column.width - padding * 2 }) + padding * 2),
  );

  const drawHeader = () => {
    const y = doc.y;
    doc.save().rect(pageMargin, y, width, headerHeight).fill(colors.headerFill).restore();
    let x = pageMargin;
    for (const column of columns) {
      doc
        .save()
        .font("body")
        .fontSize(headerSize)
        .fillColor(colors.indigo)
        .text(column.header, x + padding, y + padding, { width: column.width - padding * 2 })
        .restore();
      x += column.width;
    }
    doc.y = y + headerHeight;
    doc.x = pageMargin;
  };

  const drawCells = (cells: Array<{ text: string; height: number }>, y: number): number => {
    const height = Math.max(...cells.map((cell) => cell.height));
    if (height <= 0) return y;
    doc.save().rect(pageMargin, y, width, height).fill(colors.rowFill).restore();
    let x = pageMargin;
    cells.forEach((cell, index) => {
      const column = columns[index];
      doc
        .save()
        .font(column.mono ? "mono" : "body")
        .fontSize(fontSize)
        .fillColor(colors.ink)
        .text(softWrap(cell.text, column.mono ? 34 : 52), x + padding, y + padding, {
          width: column.width - padding * 2,
          height: cell.height - padding * 2,
        })
        .restore();
      x += column.width;
    });
    doc.y = y + height;
    doc.x = pageMargin;
    doc.save().moveTo(pageMargin, doc.y).lineTo(pageMargin + width, doc.y).strokeColor(colors.line).lineWidth(0.4).stroke().restore();
    return doc.y;
  };

  ensureSpace(context, headerHeight + 20);
  doc.x = pageMargin;
  drawHeader();
  let rowIndex = 0;
  for (const row of rows) {
    rowIndex += 1;
    let remaining = row.slice();
    while (remaining.some((cell) => cell.length > 0)) {
      const available = contentBottom() - doc.y;
      if (available < 30) {
        doc.addPage();
        drawHeader();
        continue;
      }
      const cellHeights = remaining.map((text, index) => {
        if (!text) return padding * 2;
        const measured = doc.font(columns[index].mono ? "mono" : "body").fontSize(fontSize).heightOfString(text, { width: columns[index].width - padding * 2 });
        return Math.min(measured, available - padding * 2) + padding * 2;
      });
      const rowHeight = Math.max(...cellHeights);
      if (doc.y + rowHeight > contentBottom()) {
        doc.addPage();
        drawHeader();
        continue;
      }
      const cells = remaining.map((text, index) => {
        const maxTextHeight = rowHeight - padding * 2;
        const fits = doc.font(columns[index].mono ? "mono" : "body").fontSize(fontSize).heightOfString(text, { width: columns[index].width - padding * 2 }) <= maxTextHeight;
        const [head, tail] = fits ? [text, ""] : splitTextToHeight(doc, text, columns[index].width - padding * 2, maxTextHeight, columns[index].mono ? "mono" : "body");
        return { text: head, height: rowHeight, tail };
      });
      drawCells(
        cells.map((cell) => ({ text: cell.text, height: cell.height })),
        doc.y,
      );
      remaining = cells.map((cell) => cell.tail);
      if (remaining.some((cell) => cell.length > 0)) {
        doc.addPage();
        drawHeader();
      }
    }
    if (rowIndex % 100 === 0) {
      await yieldToEventLoop(context);
    }
  }
  doc.x = pageMargin;
  doc.moveDown(0.4);
}

function splitTextToHeight(
  doc: PDFKit.PDFDocument,
  text: string,
  width: number,
  maxHeight: number,
  font: "body" | "mono",
): [string, string] {
  if (maxHeight <= 0) return ["", text];
  if (doc.font(font).heightOfString(text, { width }) <= maxHeight) return [text, ""];
  let low = 1;
  let high = text.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (doc.font(font).heightOfString(text.slice(0, middle), { width }) <= maxHeight) low = middle;
    else high = middle - 1;
  }
  let cut = low;
  const boundary = text.slice(0, cut).search(/\s\S*$/);
  if (boundary > cut * 0.6) cut = boundary;
  const head = text.slice(0, cut).trimEnd();
  const tail = text.slice(cut).trimStart();
  return head.length > 0 ? [head, tail] : [text.slice(0, 1), text.slice(1)];
}

function writeHeading(context: PdfContext, text: string, level: 1 | 2): void {
  const { doc, width } = context;
  const size = level === 1 ? 14 : 11;
  ensureSpace(context, size + 28);
  doc.x = pageMargin;
  doc.moveDown(0.55);
  doc.fillColor(colors.indigo).font("body").fontSize(size).text(softWrap(text, 70), { width });
  doc.moveDown(0.2);
}

function writeParagraph(
  context: PdfContext,
  text: string,
  options: { color?: string; mono?: boolean; indent?: number } = {},
): void {
  const { doc, width } = context;
  const indent = options.indent ?? 0;
  const size = options.mono ? 7.5 : 9;
  const measured = doc.font(options.mono ? "mono" : "body").fontSize(size).heightOfString(softWrap(text, options.mono ? 38 : 80), { width: width - indent });
  ensureSpace(context, Math.min(measured + 6, 120));
  doc
    .font(options.mono ? "mono" : "body")
    .fontSize(size)
    .fillColor(options.color ?? colors.ink)
    .text(softWrap(text, options.mono ? 38 : 80), pageMargin + indent, doc.y, { width: width - indent });
  doc.moveDown(0.15);
}

function ensureSpace(context: PdfContext, height: number): void {
  const { doc } = context;
  if (doc.y + Math.min(height, doc.page.height - doc.page.margins.top - doc.page.margins.bottom) <= doc.page.height - doc.page.margins.bottom) return;
  doc.addPage();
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

function softWrap(value: string, tokenBreak: number): string {
  const text = String(value ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ");
  return text
    .split(/(\s+)/)
    .map((part) => {
      if (part.length <= tokenBreak || /^\s+$/.test(part)) return part;
      const withSeparators = part.replace(/([/?&=#:;,%])/g, "$1\u200B");
      return withSeparators.replace(/([^\u200B\s]{46})/g, "$1\u200B");
    })
    .join("");
}

function evidenceText(evidence: unknown): string {
  if (typeof evidence === "string") return evidence;
  try {
    return JSON.stringify(evidence) ?? String(evidence);
  } catch {
    return String(evidence);
  }
}

function describeFetch(artifact: ExportArtifact): string {
  if (!artifact.fetch.attempted) return "not attempted";
  if (!artifact.fetch.ok) return `failed: ${artifact.fetch.error ?? "no detail"}`;
  return `ok (${artifact.fetch.status ?? "unknown"})`;
}

function describeRevision(tool: ExportModel["tool"]): string {
  return tool.revision ? `${tool.revision} (${tool.revisionSource})` : `not available (${tool.revisionSource})`;
}

function scopeLabel(kind: ExportModel["scope"]["kind"]): string {
  if (kind === "full") return "full analysis (index, all children and failed fetches)";
  if (kind === "list") return "per-list (this list and parent context only)";
  return "standalone artifact";
}

function implementationLabel(explanation: ExportCheck["explanation"]): string {
  if (explanation.implementationStatus === "not_implemented") return "Rule not implemented by the Inspector";
  if (explanation.implementationStatus === "implemented") return "Rule implemented";
  return "Implementation status not asserted";
}

function formatCoverage(coverage: NonNullable<ExportArtifact["coverage"]["ts119612"]>): string {
  return `${coverage.ledger.total} families; applicable ${coverage.ledger.applicable}; not applicable ${coverage.ledger.notApplicable}; implemented ${coverage.ledger.implemented}; partial ${coverage.ledger.partial}; not implemented ${coverage.ledger.notImplemented}; complete-verdict eligible ${coverage.completeVerdictEligible ? "yes" : "no"}`;
}
