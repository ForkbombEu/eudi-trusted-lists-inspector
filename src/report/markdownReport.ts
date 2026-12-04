import type { AuditReport } from "../types.js";
import type { RuleBasis } from "./checkCatalogue.js";
import { buildExportModel } from "./exportModel.js";
import type { ExportModel } from "./exportModel.js";
import { buildHumanReport } from "./humanReport.js";
import type { Fact, HumanFinding, HumanObject, HumanReport, HumanReportOptions, HumanResultBlock, HumanRow } from "./humanReport.js";
import { HeadingSlugger, linkSegments } from "./humanText.js";

/**
 * The human Markdown report: the same object-first content as the PDF,
 * rendered from the shared human report plan. Every displayed HTTP(S) URL is
 * an autolink whose text is the exact URL; untrusted text is escaped; section
 * links use the anchors GFM renderers derive from heading text. Check IDs,
 * raw evidence and hashes are in the JSON export, not here.
 */
export function renderExportMarkdown(model: ExportModel, options: HumanReportOptions = {}): string {
  return renderHumanMarkdown(buildHumanReport(model, options));
}

/** The ordinary audit/CLI/API Markdown: the full-analysis human report of the audit. */
export function renderMarkdownReport(report: AuditReport, options: HumanReportOptions = {}): string {
  return renderExportMarkdown(buildExportModel({ report }, { kind: "full" }), options);
}

interface Heading {
  level: number;
  text: string;
  slug: string;
}

export function renderHumanMarkdown(report: HumanReport): string {
  const headings = planHeadings(report);
  const lines: string[] = [];
  const heading = (key: string) => {
    const entry = headings.get(key)!;
    lines.push(`${"#".repeat(entry.level)} ${md(entry.text)}`, "");
  };
  const link = (key: string, text = headings.get(key)!.text) => `[${md(text)}](#${headings.get(key)!.slug})`;

  heading("title");
  lines.push(`**${md(report.eyebrow)}**`, "", md(report.subtitle), "");
  if (report.subjectUrl) lines.push(`${autolink(report.subjectUrl)}`, "");
  lines.push(`_${md(report.nameBasis)}_`, "");
  lines.push(report.run ? `**Saved run:** ${autolink(report.run.url)}  ` : "**Saved run:** none", md(report.runNote), "");
  for (const fact of report.facts) lines.push(`- **${md(fact.label)}:** ${text(fact.value)}`);
  lines.push("");

  heading("status");
  const counts = report.counts;
  lines.push("| Failed | Warnings | Passed | Not applicable | Unresolved |", "|---:|---:|---:|---:|---:|");
  lines.push(`| ${counts.byStatus.fail ?? 0} | ${counts.byStatus.warn ?? 0} | ${counts.byStatus.pass ?? 0} | ${counts.notApplicable} | ${counts.unresolved} |`, "");
  for (const note of report.statusNotes) lines.push(`- ${md(note)}`);
  lines.push("");

  heading("contents");
  lines.push(`- ${link("problems")}`);
  if (report.objects.length === 0) lines.push("- No lists were recorded in this scope.");
  for (const object of report.objects) {
    lines.push(`- ${link(object.key)}${object.url ? `  \n  ${autolink(object.url)}` : `  \n  ${md(object.source)}`}`);
  }
  if (report.readiness.length > 0) lines.push(`- ${link("readiness")}`);
  lines.push(`- ${link("limitations")}`);
  if (report.glossary.length > 0) lines.push(`- ${link("glossary")}`);
  lines.push("");

  heading("problems");
  lines.push(md(report.problems.intro), "");
  report.problems.items.forEach((problem, index) => {
    const where = problem.objects.map((object) => link(object.key, object.label)).join(", ");
    lines.push(`${index + 1}. **${link(problem.target, problem.title)}** — ${md(problem.statusLabel)}, ${problem.records} record${problem.records === 1 ? "" : "s"} in ${where}  \n   ${text(problem.message)}`);
  });
  if (report.problems.items.length > 0) lines.push("");

  for (const object of report.objects) renderObject(lines, object, heading, link);

  if (report.readiness.length > 0) {
    heading("readiness");
    for (const table of report.readiness) {
      heading(table.key);
      for (const paragraph of table.intro) lines.push(md(paragraph), "");
      lines.push(`| ${table.columns.map(md).join(" | ")} |`, "|---|---|---|");
      for (const row of table.rows) lines.push(`| ${md(row.row.title)} | ${md(row.result)} | ${cell(row.needed)} |`);
      lines.push("");
    }
  }

  heading("limitations");
  for (const limitation of report.limitations) lines.push(`- ${text(limitation)}`);
  lines.push("");
  if (report.glossary.length > 0) {
    heading("glossary");
    for (const entry of report.glossary) lines.push(`- **${md(entry.term)}**: ${md(entry.definition)}`);
    lines.push("");
  }
  lines.push(`_${md(report.software)} · assessed ${md(report.assessed)}_`, "");
  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n`;
}

function renderObject(lines: string[], object: HumanObject, heading: (key: string) => void, link: (key: string, text?: string) => string): void {
  heading(object.key);
  lines.push(object.url ? autolink(object.url) : md(object.source), "");
  lines.push(`${md(object.summary)} ${link("contents", "Back to contents")}`, "");

  heading(`${object.key}:findings`);
  if (object.findings.length === 0) lines.push("No findings requiring attention.", "");
  for (const finding of object.findings) renderFinding(lines, finding, heading);

  heading(`${object.key}:inventory`);
  lines.push(`Every recorded check of this list, ${object.counts.total} record${object.counts.total === 1 ? "" : "s"}. Records of one check with the same result share a row.`, "");
  if (object.inventory.length === 0) lines.push("No check records.", "");
  object.inventory.forEach((section, index) => {
    heading(`${object.key}:area:${index}`);
    renderRows(lines, section.rows);
  });

  heading(`${object.key}:details`);
  facts(lines, object.details.facts);
  if (object.details.namesNote) lines.push(`_${md(object.details.namesNote)}_`, "");
  if (object.details.certificates.length > 0) {
    heading(`${object.key}:certificates`);
    lines.push("| Certificate | Subject | Issuer | Validity |", "|---|---|---|---|");
    for (const certificate of object.details.certificates) lines.push(`| ${md(certificate.role)} | ${cell(certificate.subject)} | ${cell(certificate.issuer)} | ${md(certificate.validity)} |`);
    lines.push("");
  }
  if (object.details.parent) {
    heading(`${object.key}:parent`);
    lines.push("Context only: this list inherits no trust from its parent.", "");
    facts(lines, object.details.parent);
  }
  for (const block of object.details.results) renderResultBlock(lines, block, heading);
  if (object.details.limitations.length > 0) {
    heading(`${object.key}:limitations`);
    for (const limitation of object.details.limitations) lines.push(`- ${text(limitation)}`);
    lines.push("");
  }
  lines.push(link("contents", "Back to contents"), "");
}

function renderFinding(lines: string[], finding: HumanFinding, heading: (key: string) => void): void {
  heading(finding.key);
  lines.push(`- **Result:** ${md(finding.statusLabel)}${finding.severity ? ` (recorded severity ${md(finding.severity)})` : ""} — ${text(finding.message)}`);
  const affected = finding.affected.length === 0 ? "" : finding.affectedListedBelow ? ", each listed below with its own observation" : `: ${cellList(finding.affected)}`;
  lines.push(`- **Affected:** ${md(finding.multiplicity)}${affected}`);
  if (finding.observations.length > 0) {
    lines.push("- **Observed:**");
    for (const observation of finding.observations) lines.push(`  - ${text(observation)}`);
  }
  if (finding.records.length > 0) {
    lines.push("- **Per record:**");
    for (const record of finding.records) lines.push(`  - ${md(record.subjects.join("; "))}: ${text(record.text)}`);
  }
  if (finding.missing) lines.push(`- **What is missing:** ${text(finding.missing)}`);
  if (finding.limitation) lines.push(`- **Tool limitation:** ${text(finding.limitation)}`);
  lines.push(`- **Next step:** ${text(finding.action)}`);
  if (finding.basis) lines.push(`- **Rule source:** ${basis(finding.basis)}`);
  lines.push("");
}

function renderRows(lines: string[], rows: HumanRow[]): void {
  lines.push("| Check | Result | Records | Recorded outcome |", "|---|---|---|---|");
  for (const row of rows) {
    const affected = row.tone === "pass" || row.tone === "not_applicable" || row.affected.length === 0 ? "" : `: ${cellList(row.affected)}`;
    lines.push(`| ${md(row.title)} | ${md(row.statusLabel)} | ${md(row.multiplicity)}${affected} | ${cell(row.message)} |`);
  }
  lines.push("");
}

function renderResultBlock(lines: string[], block: HumanResultBlock, heading: (key: string) => void): void {
  heading(block.key);
  lines.push(`_${md(block.statement)}_`, "");
  lines.push(`- **Status:** ${md(block.status)}`);
  facts(lines, block.facts);
  if (block.limitations.length > 0) {
    lines.push("**Limitations of this result:**", "");
    for (const limitation of block.limitations) lines.push(`- ${text(limitation)}`);
    lines.push("");
  }
  for (const finding of block.findings) renderFinding(lines, finding, heading);
  if (block.inventory.length > 0) renderRows(lines, block.inventory);
}

function facts(lines: string[], entries: Fact[]): void {
  for (const fact of entries) lines.push(`- **${md(fact.label)}:** ${text(fact.value)}`);
  lines.push("");
}

function basis(value: RuleBasis): string {
  return value.url ? `[${md(value.label)}](<${value.url}>)` : md(value.label);
}

/* ------------------------------------------------------------------ */
/* Headings and anchors                                                */
/* ------------------------------------------------------------------ */

/** Every heading in document order, with the anchor a GFM renderer derives from its text. */
function planHeadings(report: HumanReport): Map<string, Heading> {
  const slugger = new HeadingSlugger();
  const headings = new Map<string, Heading>();
  const add = (key: string, level: number, text: string) => headings.set(key, { level, text, slug: slugger.slug(text) });
  add("title", 1, `Trust Inspector report — ${report.title}`);
  add("status", 2, `Status of ${report.counts.total} check records`);
  add("contents", 2, "Contents");
  add("problems", 2, "Main observed problems");
  for (const object of report.objects) {
    add(object.key, 2, object.heading);
    add(`${object.key}:findings`, 3, "Findings that need attention");
    for (const finding of object.findings) add(finding.key, 4, `${finding.statusLabel} · ${finding.title}`);
    add(`${object.key}:inventory`, 3, "Complete check inventory");
    object.inventory.forEach((section, index) => add(`${object.key}:area:${index}`, 4, section.title));
    add(`${object.key}:details`, 3, "Assessment details");
    if (object.details.certificates.length > 0) add(`${object.key}:certificates`, 4, "Certificates");
    if (object.details.parent) add(`${object.key}:parent`, 4, "Parent list context");
    for (const block of object.details.results) {
      add(block.key, 4, `${block.title} (reported separately)`);
      for (const finding of block.findings) add(finding.key, 5, `${finding.statusLabel} · ${finding.title}`);
    }
    if (object.details.limitations.length > 0) add(`${object.key}:limitations`, 4, "Limitations of this assessment");
  }
  if (report.readiness.length > 0) {
    add("readiness", 2, "Test-input readiness");
    for (const table of report.readiness) add(table.key, 3, table.title);
  }
  add("limitations", 2, "Limitations");
  if (report.glossary.length > 0) add("glossary", 2, "Glossary");
  return headings;
}

/* ------------------------------------------------------------------ */
/* Escaping                                                            */
/* ------------------------------------------------------------------ */

/** Escape untrusted text for Markdown: HTML is inert and Markdown syntax characters are literal. */
function md(value: string): string {
  return String(value ?? "")
    .replace(/\s*\n\s*/g, " ")
    .replaceAll("\\", "\\\\")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/[`*[\]|]/g, (character) => `\\${character}`)
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, "\\_");
}

/** Text with each exact HTTP(S) URL as an autolink. */
function text(value: string): string {
  return linkSegments(value).map((segment) => (segment.url ? autolink(segment.url) : md(segment.text))).join("");
}

/** Table-cell text: a URL with a pipe stays escaped text, since a pipe would end the cell. */
function cell(value: string): string {
  return linkSegments(value).map((segment) => (segment.url && !segment.url.includes("|") ? autolink(segment.url) : md(segment.text))).join("");
}

function cellList(values: string[]): string {
  return values.map(md).join("; ");
}

function autolink(url: string): string {
  return `<${url}>`;
}
