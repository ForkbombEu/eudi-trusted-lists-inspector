import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import PDFDocument from "pdfkit";
import { buildExportModel, ExportError, toJsonExportDocument } from "../src/report/exportModel.js";
import type { ExportModel } from "../src/report/exportModel.js";
import type { RunLink } from "../src/report/humanReport.js";
import { PDF_PAGE, renderExportPdf } from "../src/report/pdfReport.js";
import { createPrintTheme, PRINT_COLOR_TOKENS, printFonts, printTheme, readBrandTokens } from "../src/report/pdfTheme.js";
import type { AuditReport, CheckResult } from "../src/types.js";
import { largeReport } from "./findingStatusFixture.js";
import { exportReport } from "./exportFixtures.js";
import { leakedIdentifiers } from "./humanContract.js";
import { contrast, inkByItem, inspectPdf, linkText, normalized, pageColours, pdfLinks } from "./pdfInspect.js";
import type { InspectedPdf, PdfLink } from "./pdfInspect.js";

const brandTokens = readBrandTokens(readFileSync("brand/style.css", "utf8"));
const hex = (token: string) => brandTokens.get(token)!.toLowerCase();
const RUN: RunLink = { id: "lSIKuofXoz-LwfJL77vmBw", url: "https://trust-inspector.credimi.io/runs/lSIKuofXoz-LwfJL77vmBw" };

async function fullReport(): Promise<AuditReport> {
  const report = await exportReport({ includeFailedFetch: true, capturedExamples: true });
  report.lotl.schemeName = "EU:WP4 List of Trusted Lists";
  report.negativeFixtureDescriptors = [{
    id: "expired_rpac",
    status: "not_checked",
    title: "Expired RPAC",
    sourceArtifacts: [],
    evidence: {},
    steps: [],
    missingPrerequisites: ["No RPAC chain was supplied."],
  }];
  return report;
}

async function render(model: ExportModel, run?: RunLink): Promise<InspectedPdf> {
  return inspectPdf(await renderExportPdf(model, { run }));
}

function allText(pdf: InspectedPdf): string {
  return normalized(pdf.pages.join("\n"));
}

/** The pages of one object's section, from its bookmark to the next bookmark at the same or a higher level. */
function chapterSection(pdf: InspectedPdf, object: string, section?: string): string {
  const start = pdf.outline.findIndex((entry) => entry.depth === 0 && entry.title === object);
  if (start < 0) throw new Error(`No chapter ${object}`);
  let from = start;
  if (section) from = pdf.outline.findIndex((entry, index) => index > start && entry.depth === 1 && entry.title === section);
  const depth = pdf.outline[from].depth;
  const next = pdf.outline.find((entry, index) => index > from && entry.depth <= depth);
  return normalized(pdf.pages.slice(pdf.outline[from].page - 1, next ? Math.max(pdf.outline[from].page, next.page) : pdf.pages.length).join("\n"));
}

/** URL links grouped into whole URLs: consecutive annotations of one URL are its wrapped lines. */
function urlRuns(pdf: InspectedPdf, links: PdfLink[]): Array<{ url: string; text: string; lines: number; page: number }> {
  const runs: Array<{ url: string; text: string; lines: number; page: number }> = [];
  for (const link of links.filter((item) => item.url)) {
    const last = runs.at(-1);
    const text = linkText(pdf, link);
    if (last && last.url === link.url && !last.text.endsWith(link.url!) && link.url!.startsWith(last.text + text)) {
      last.text += text;
      last.lines += 1;
    } else runs.push({ url: link.url!, text, lines: 1, page: link.page });
  }
  return runs;
}

/** A report that forces long and encoded URLs, unbroken tokens, long multilingual names and multi-page findings and inventory rows. */
async function stressReport(): Promise<AuditReport> {
  const report = await fullReport();
  const child = report.results[0];
  child.source = `https://Example.test/Lists/Very-Long-Path-Segment-%C3%A9%20x/${"segment-".repeat(8)}TL.xml?Alpha=One&beta=Two%2FThree&gamma=${"x".repeat(40)}#Frag-Ment`;
  child.extracted = {
    ...child.extracted,
    schemeName: [`EL:Ελληνική Αρχή Πιστοποίησης Υπηρεσιών Εμπιστοσύνης — Национальный удостоверяющий центр по сертификации ${"Ω".repeat(40)}`],
  };
  const failures: CheckResult[] = Array.from({ length: 140 }, (_, index) => ({
    id: `ts119612.service.${index + 1}.1.status`,
    category: "services",
    status: "fail",
    severity: "error",
    message: "ServiceStatus does not belong to the registered EU vocabulary for its service-type family.",
    evidence: { value: `https://example.test/status/${index + 1}/${"segment-".repeat(6)}granted`, classification: index % 2 ? "qualified" : "non_qualified" },
  }));
  const passes: CheckResult[] = Array.from({ length: 420 }, (_, index) => ({
    id: `ts119612.tsp.${index + 1}.name`,
    category: "services",
    status: "pass",
    severity: "info",
    message: "TSPName direct presence was checked.",
  }));
  child.ts119612 = {
    ...child.ts119612,
    checks: [
      { id: `stress.${"unbroken".repeat(20)}`, category: "profile", status: "fail", severity: "error", message: `Unbroken token ${"x".repeat(160)}` },
      ...failures,
      ...passes,
      ...child.ts119612.checks,
    ],
  };
  return report;
}

describe("PDF export", () => {
  it("renders every scope as a human report without internal identifiers, hashes or an evidence appendix", async () => {
    const report = await fullReport();
    const scopes: ExportModel[] = [
      buildExportModel({ report }, { kind: "full" }),
      buildExportModel({ report }, { kind: "list", resultId: report.results[1].id }),
      buildExportModel({ report }, { kind: "list", resultId: report.lotlAssessment!.id }),
      buildExportModel({ report }, { kind: "list", resultId: report.results.at(-1)!.id }),
      buildExportModel({ result: report.results[1] }, { kind: "artifact" }),
    ];
    for (const model of scopes) {
      const pdf = await render(model, RUN);
      const text = allText(pdf);
      expect({ scope: model.scope.title, leaks: leakedIdentifiers(text, model) }).toEqual({ scope: model.scope.title, leaks: [] });
      for (const section of ["Findings that need attention", "Complete check inventory", "Assessment details"]) expect(text).toContain(section);
      expect(pdf.outline.map((entry) => entry.title)).not.toContain("Evidence appendix");
      // Meaningful standard citations and field terms stay.
      expect(text).toMatch(/ETSI TS 119 6(02|12) V\d\.\d\.\d/);
    }
    const full = allText(await render(scopes[0], RUN));
    // The user's example: a readable title and affected services instead of rule IDs.
    expect(full).toContain("Certificate suitability for the listed service");
    expect(full).toContain("Provider 5 · service 1 (EAA/Q)");
    expect(full).toContain("Provider 6 “Digidentity B.V. (Spade)” · service 1 (EAA/Q)");

    // The machine format keeps everything: JSON carries the complete snapshot and its evidence index.
    const json = toJsonExportDocument(scopes[0], { report }) as { report: unknown; export: { evidenceAppendix: unknown[] } };
    expect(json.report).toEqual(report);
    expect(json.export.evidenceAppendix.length).toBe(scopes[0].evidenceAppendix.length);
  });

  it("orders title, status summary, contents and main problems, then one contiguous chapter per list", async () => {
    const report = await fullReport();
    const model = buildExportModel({ report }, { kind: "full" });
    const pdf = await render(model, RUN);
    const top = pdf.outline.filter((entry) => entry.depth === 0);
    const lists = model.artifacts.map((artifact) => `${artifact.role === "index" ? "Index/root" : `List ${artifact.index}`} · ${artifact.identity.name}`);
    expect(top.map((entry) => entry.title)).toEqual(["Summary", "Contents", "Main observed problems", ...lists, "Test-input readiness", "Limitations and glossary"]);
    expect(top.map((entry) => entry.page)).toEqual([...top.map((entry) => entry.page)].sort((a, b) => a - b));
    // No global findings, inventory or details pass: each list owns its three sections, in order, before the next list starts.
    for (const [index, title] of lists.entries()) {
      const at = pdf.outline.findIndex((entry) => entry.depth === 0 && entry.title === title);
      const children = pdf.outline.slice(at + 1).filter((entry, position, rest) => entry.depth >= 1 && rest.slice(0, position).every((before) => before.depth >= 1));
      expect(children.filter((entry) => entry.depth === 1).map((entry) => entry.title)).toEqual(["Findings that need attention", "Complete check inventory", "Assessment details"]);
      const next = top.find((entry) => entry.title === (lists[index + 1] ?? "Test-input readiness"))!;
      for (const child of children) expect(child.page >= pdf.outline[at].page && child.page <= next.page).toBe(true);
    }

    // Reading order on the page: status summary, then the whole contents through its last entry, then the main problems.
    const status = position(pdf, `Status of ${model.counts.total} check records`, 13.5);
    const contents = position(pdf, "Contents", 18);
    const lastEntry = position(pdf, "Limitations and glossary", 10.5);
    const problems = position(pdf, "Main observed problems", 18);
    expect(before(status, contents) && before(contents, lastEntry) && before(lastEntry, problems)).toBe(true);
    expect(normalized(pdf.pages[0])).toContain("TRUST INSPECTOR · FULL ANALYSIS");
    expect(pdf.pages[0]).toContain(`Page 1 of ${pdf.pages.length}`);
    expect(pdf.pages.at(-1)).toContain(`Page ${pdf.pages.length} of ${pdf.pages.length}`);

    // A continuation page of a chapter names its list in the running header.
    const list2 = top.find((entry) => entry.title.startsWith("List 2 · "))!;
    const header = pdf.items[list2.page].filter((item) => item.bottom <= PDF_PAGE.headerRule).map((item) => item.text).join(" ");
    expect(header).toContain(list2.title);
  });

  it("links each contents entry to its chapter and its URL line to the exact list, without competing hit areas", async () => {
    const report = await fullReport();
    const model = buildExportModel({ report }, { kind: "full" });
    const pdf = await render(model, RUN);
    const links = await pdfLinks(pdf);
    const start = position(pdf, "Contents", 18);
    const end = position(pdf, "Main observed problems", 18);
    const contentsLinks = links.filter((link) => before(start, { page: link.page, top: link.top }) && before({ page: link.page, top: link.top }, end));
    for (const artifact of model.artifacts) {
      const title = `${artifact.role === "index" ? "Index/root" : `List ${artifact.index}`} · ${artifact.identity.name}`;
      const chapter = pdf.outline.find((entry) => entry.depth === 0 && entry.title === title)!.page;
      // The name and the page number both open the chapter, and the printed number is that page.
      const internal = contentsLinks.filter((link) => link.destinationPage === chapter);
      expect(internal.length).toBeGreaterThanOrEqual(2);
      expect(internal.map((link) => linkText(pdf, link))).toEqual(expect.arrayContaining([String(chapter)]));
      // The URL line opens the list, and its visible text is the exact URL.
      const external = urlRuns(pdf, contentsLinks).filter((run) => run.url === artifact.source);
      expect(external).toHaveLength(1);
      expect(external[0].text).toBe(artifact.source);
    }
    // Every listed object appears once in the contents.
    expect(urlRuns(pdf, contentsLinks).filter((run) => run.url === report.results[1].source)).toHaveLength(1);

    // No two hit areas with different targets overlap anywhere in the document.
    for (const [index, a] of links.entries()) {
      for (const b of links.slice(index + 1)) {
        if (a.page !== b.page || (a.url ?? a.destinationPage) === (b.url ?? b.destinationPage)) continue;
        const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        expect({ page: a.page, overlaps: overlapX > 0.5 && overlapY > 0.5 }).toEqual({ page: a.page, overlaps: false });
      }
    }
    // Bookmarks open the pages they name.
    for (const link of links.filter((item) => item.destinationPage !== undefined)) expect(link.destinationPage).toBeGreaterThan(0);
  });

  it("draws every URL exactly, clickable on each of its lines, including the run, the IDunion lists and the parent", async () => {
    const report = await stressReport();
    const full = buildExportModel({ report }, { kind: "full" });
    const pdf = await render(full, RUN);
    const runs = urlRuns(pdf, await pdfLinks(pdf));
    const exact = (url: string) => runs.filter((run) => run.url === url);
    for (const url of [RUN.url, "https://tl-api.dev.idunion.info/api/v1/DblnEVuf/etsi/tl.xml", "https://tl-api.dev.idunion.info/api/v1/TwJYLuh0/etsi/tl.xml", report.input.source, report.results[0].source]) {
      expect({ url, found: exact(url).length > 0, near: exact(url).length > 0 ? [] : runs.filter((run) => run.url.startsWith(url.slice(0, 20))).map((run) => run.text) }).toEqual({ url, found: true, near: [] });
      for (const run of exact(url)) expect(run.text).toBe(url);
    }
    // The long, percent-encoded, mixed-case URL with query and fragment wraps over several lines; each line is linked.
    expect(Math.max(...exact(report.results[0].source).map((run) => run.lines))).toBeGreaterThan(1);
    // The run link is on the first page.
    expect(exact(RUN.url)[0].page).toBe(1);
    // Nothing is inserted into a URL for wrapping, and nothing that is not HTTP(S) becomes a link.
    const text = pdf.pages.join("\n");
    expect(text).not.toMatch(/[\u200B\u00AD]/);
    expect(text).not.toMatch(/https?:\/\/\s/);
    for (const run of runs) expect(run.url).toMatch(/^https?:\/\//);

    // Without a saved run the report says so and links none.
    const stateless = await render(full);
    expect(normalized(stateless.pages[0])).toContain("No saved run is associated with this export");
    expect((await pdfLinks(stateless)).some((link) => link.url?.includes("/runs/"))).toBe(false);
  }, 60_000);

  it("reconciles the status summary and each list's counts with the export model", async () => {
    const report = await fullReport();
    const model = buildExportModel({ report }, { kind: "full" });
    const pdf = await render(model);
    const first = normalized(pdf.pages[0]);
    expect(first).toContain(`Failed ${model.counts.byStatus.fail ?? 0}`);
    expect(first).toContain(`Passed ${model.counts.byStatus.pass ?? 0}`);
    expect(first).toContain(`Unresolved ${model.counts.unresolved}`);
    expect(first).toContain("not independent defects");
    for (const artifact of model.artifacts) {
      const title = `${artifact.role === "index" ? "Index/root" : `List ${artifact.index}`} · ${artifact.identity.name}`;
      const counts = artifact.counts;
      expect(chapterSection(pdf, title)).toContain(`${counts.byStatus.fail ?? 0} failed · ${counts.byStatus.warn ?? 0} warning${(counts.byStatus.warn ?? 0) === 1 ? "" : "s"} · ${counts.unresolved} unresolved · ${counts.byStatus.pass ?? 0} passed · ${counts.notApplicable} not applicable`);
    }
  });

  it("names the selected child, not its parent, in metadata, title, headers and filename, keeping its list number", async () => {
    const report = await fullReport();
    const child = report.results[0];
    child.extracted = { ...child.extracted, schemeName: ["SE:EN_NXD Foundation - EAA Providers"] };
    const model = buildExportModel({ report }, { kind: "list", resultId: child.id });
    const pdf = await render(model);
    expect(pdf.info.Title).toBe("Trust Inspector report — SE:EN_NXD Foundation - EAA Providers");
    expect(model.fileStem).toContain("se-en-nxd-foundation-eaa-providers");
    const first = normalized(pdf.pages[0]);
    expect(first).toContain("SE:EN_NXD Foundation - EAA Providers");
    expect(first).toContain("Assessed list List 1 ·");
    expect(first).toContain("Run input (parent list) EU:WP4 List of Trusted Lists · https://example.test/lotl.json");
    expect(first).not.toContain("SHA-256");
    expect(pdf.outline.some((entry) => entry.title === "List 1 · SE:EN_NXD Foundation - EAA Providers")).toBe(true);
    for (const items of pdf.items.slice(1)) {
      const header = items.filter((item) => item.bottom <= PDF_PAGE.headerRule).map((item) => item.text).join(" ");
      expect(header).toContain("SE:EN_NXD Foundation - EAA Providers");
      expect(header).not.toContain("EU:WP4");
    }
    // List 9 stays List 9 in its own report.
    const list9 = await render(buildExportModel({ report }, { kind: "list", resultId: report.results[2].id }));
    expect(list9.outline.some((entry) => entry.title === "List 9 · EU:EN_WEBUILD - SCA attestation issuers")).toBe(true);

    const titles = async (scope: ExportModel) => (await render(scope)).info.Title;
    expect(await titles(buildExportModel({ report }, { kind: "full" }))).toBe("Trust Inspector report — EU:WP4 List of Trusted Lists");
    const failed = report.results.at(-1)!;
    failed.extracted = undefined;
    expect(await titles(buildExportModel({ report }, { kind: "list", resultId: failed.id }))).toBe(`Trust Inspector report — Failed fetch list (${failed.source})`);
    const standalone = structuredClone(report.results[1]);
    standalone.extracted = { ...standalone.extracted, schemeName: ["AT: Trusted List"] };
    expect(await titles(buildExportModel({ result: standalone }, { kind: "artifact" }))).toBe("Trust Inspector report — AT: Trusted List");
  });

  it("embeds genuine Inter weights at readable sizes, and Source Code Pro nowhere", async () => {
    const report = await fullReport();
    const pdf = await render(buildExportModel({ report }, { kind: "list", resultId: report.results[0].id }));
    const items = pdf.items.flat();
    const fonts = new Set(items.map((item) => item.font));
    expect([...fonts].sort()).toEqual(["Inter-Bold", "Inter-Medium", "Inter-Regular", "Inter-SemiBold"]);
    expect(items.some((item) => /SourceCode|ExtraLight/.test(item.font))).toBe(false);
    expect(Math.min(...items.map((item) => item.size))).toBeGreaterThanOrEqual(9);

    const findings = pdf.outline.find((entry) => entry.title === "Findings that need attention")!.page;
    const findingItems = pdf.items[findings - 1].filter((item) => item.bottom > PDF_PAGE.headerRule && item.top < PDF_PAGE.footerRule);
    expect(findingItems.find((item) => item.text === "Findings that need attention")).toMatchObject({ font: "Inter-Bold", size: 13.5 });
    // Finding titles are bold, labels semibold, observations regular 10.5 pt; nothing on a findings page is 8 pt.
    expect(findingItems.some((item) => item.font === "Inter-Bold" && item.size === 12)).toBe(true);
    expect(findingItems.some((item) => item.font === "Inter-SemiBold")).toBe(true);
    expect(findingItems.some((item) => item.font === "Inter-Regular" && item.size === 10.5)).toBe(true);
    expect(Math.min(...findingItems.map((item) => item.size))).toBeGreaterThanOrEqual(9);
    const inventory = pdf.outline.find((entry) => entry.title === "Complete check inventory")!.page;
    const inventoryBody = pdf.items[inventory].filter((item) => item.bottom > PDF_PAGE.headerRule && item.top < PDF_PAGE.footerRule && !/^[A-Z ]+$/.test(item.text));
    expect(Math.min(...inventoryBody.map((item) => item.size))).toBeGreaterThanOrEqual(9.5);

    // Rendered: bold finding titles carry visibly more ink than regular observations of the same colour.
    const ink = await inkByItem(pdf, findings);
    const mean = (values: number[]) => values.reduce((total, value) => total + value, 0) / values.length;
    const bold = mean(ink.filter(({ item }) => item.font === "Inter-Bold" && item.size === 12).map(({ ink: value }) => value));
    const regular = mean(ink.filter(({ item }) => item.font === "Inter-Regular" && item.size === 10.5 && item.right - item.left > 100).map(({ ink: value }) => value));
    expect(bold).toBeGreaterThan(regular * 1.25);
  });

  it("uses real weight instances, not renamed copies of one face", async () => {
    const names = Object.fromEntries(Object.entries(printFonts).map(([name, font]) => [name, font.postscriptName]));
    expect(names).toMatchObject({ regular: "Inter-Regular", medium: "Inter-Medium", semibold: "Inter-SemiBold", bold: "Inter-Bold" });
    const advance = (name: keyof typeof printFonts) => printFonts[name].layout("Hamburgefonstiv").advanceWidth;
    expect(advance("regular")).toBeLessThan(advance("medium"));
    expect(advance("medium")).toBeLessThan(advance("semibold"));
    expect(advance("semibold")).toBeLessThan(advance("bold"));

    // Rendered side by side at one size and colour, each heavier instance carries more ink.
    const doc = new PDFDocument({ size: [400, 200], margin: 0 });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    const ended = new Promise((resolve) => doc.on("end", resolve));
    (["regular", "medium", "semibold", "bold"] as const).forEach((name, index) => {
      doc.registerFont(name, printFonts[name] as unknown as PDFKit.Mixins.PDFFontSource);
      doc.font(name).fontSize(20).fillColor("#000000").text("Hamburgefonstiv", 10, 10 + index * 45, { lineBreak: false });
    });
    doc.end();
    await ended;
    const sample = await inspectPdf(Buffer.concat(chunks));
    const ink = (await inkByItem(sample, 1)).map(({ item, ink: value }) => [item.font, value] as const);
    expect(ink.map(([font]) => font)).toEqual(["Inter-Regular", "Inter-Medium", "Inter-SemiBold", "Inter-Bold"]);
    for (let index = 1; index < ink.length; index += 1) expect(ink[index][1]).toBeGreaterThan(ink[index - 1][1] * 1.05);
  });

  it("maps the print palette from the brand stylesheet with accessible status pairs", () => {
    const theme = createPrintTheme(brandTokens);
    for (const [role, token] of Object.entries(PRINT_COLOR_TOKENS)) {
      expect({ role, value: theme.color[role as keyof typeof PRINT_COLOR_TOKENS].toLowerCase() }).toEqual({ role, value: hex(token) });
    }
    expect(printTheme.color).toEqual(theme.color);
    expect(printTheme.tone).toEqual(theme.tone);
    expect(printTheme.size).toEqual(theme.size);
    expect(theme.size.body).toBe(10.5);
    expect(theme.space(3)).toBe(9);
    for (const [tone, style] of Object.entries(theme.tone)) {
      expect({ tone, text: contrast(style.text, style.surface) >= 4.5 }).toEqual({ tone, text: true });
      expect({ tone, marker: contrast(style.outline, theme.color.page) >= 3 }).toEqual({ tone, marker: true });
    }
    expect(() => createPrintTheme(new Map())).toThrow(/does not declare --fg/);
  });

  it("marks statuses with semantic colours, shapes and text, never alarming on a passed check's severity", async () => {
    const report = await fullReport();
    const model = buildExportModel({ report }, { kind: "list", resultId: report.results[0].id });
    const pdf = await render(model);
    const title = `List 1 · ${model.artifacts[0].identity.name}`;
    const findingText = chapterSection(pdf, title, "Findings that need attention");
    const inventoryText = chapterSection(pdf, title, "Complete check inventory");
    expect(findingText).toMatch(/Warning/);
    expect(findingText).toMatch(/Not checked|Inconclusive|Unsupported/);
    expect(inventoryText).toMatch(/Passed/);
    expect(inventoryText).toMatch(/Not applicable/);
    // Severity is shown for decided adverse outcomes only, never beside a pass.
    expect(inventoryText).not.toMatch(/Passed[^.]{0,40}(critical|error)/);

    const findings = pdf.outline.find((entry) => entry.title === "Findings that need attention")!.page;
    const colours = new Set<string>();
    for (let page = findings; page <= pdf.pages.length; page += 1) for (const colour of await pageColours(pdf, page)) colours.add(colour);
    for (const token of ["--warning", "--warning-fg", "--warning-bg", "--success", "--success-border", "--fg-subtle", "--brand-primary", "--brand-secondary"]) {
      expect({ token, used: colours.has(hex(token)) }).toEqual({ token, used: true });
    }

    const failing = await render(buildExportModel({ report }, { kind: "list", resultId: report.results.at(-1)!.id }));
    const failingColours = await pageColours(failing, failing.outline.find((entry) => entry.title === "Findings that need attention")!.page);
    expect(failingColours.has(hex("--destructive"))).toBe(true);
    expect(failingColours.has(hex("--destructive-bg"))).toBe(true);
    expect(normalized(failing.pages.join(" "))).toContain("Failed Recorded severity error");
  });

  it("lays out long, multilingual and multi-page content without overlap, overflow or orphaned headings", async () => {
    const report = await stressReport();
    for (const model of [buildExportModel({ report }, { kind: "list", resultId: report.results[0].id }), buildExportModel({ report }, { kind: "full" })]) {
      const pdf = await render(model, RUN);
      const text = allText(pdf);
      expect(text).toContain("Unbroken token");
      expect(text).toContain("Ελληνική Αρχή Πιστοποίησης");
      expect(text).toContain("— continued (Failed)");
      for (const [index, items] of pdf.items.entries()) {
        const page = index + 1;
        for (const item of items) {
          expect({ page, text: item.text, inside: item.left >= PDF_PAGE.marginX - 0.5 && item.right <= pdf.pageWidth - PDF_PAGE.marginX + 0.5 }).toMatchObject({ inside: true });
          const header = item.bottom <= PDF_PAGE.headerRule;
          const footer = item.top >= PDF_PAGE.footerRule;
          const body = item.top >= PDF_PAGE.contentTop - 1 && item.bottom <= PDF_PAGE.contentBottom + 1;
          // Page 1 has no running header: its title band starts above the content area.
          const cover = page === 1 && item.top >= 20 && item.bottom <= PDF_PAGE.contentBottom + 1;
          expect({ page, text: item.text, placed: header || footer || body || cover }).toMatchObject({ placed: true });
          if (page > 1 && header) expect(item.size).toBeLessThanOrEqual(9);
        }
        for (let a = 0; a < items.length; a += 1) {
          for (let b = a + 1; b < items.length; b += 1) {
            const overlapX = Math.min(items[a].right, items[b].right) - Math.max(items[a].left, items[b].left);
            const overlapY = Math.min(items[a].bottom, items[b].bottom) - Math.max(items[a].top, items[b].top);
            // pdf.js splits one line at a large kerning pair ("7,"); the second part then starts a few points inside the first.
            const kernedSplit = Math.abs(items[a].top - items[b].top) < 0.5 && Math.abs(items[a].size - items[b].size) < 0.1 && Math.max(items[a].left, items[b].left) >= Math.min(items[a].right, items[b].right) - 4;
            if (overlapX > 1 && overlapY > 1 && !kernedSplit) throw new Error(`Page ${page}: "${items[a].text}" overlaps "${items[b].text}"`);
          }
        }
        const body = items.filter((item) => item.top >= PDF_PAGE.contentTop - 1 && item.bottom <= PDF_PAGE.contentBottom + 1).sort((x, y) => x.top - y.top);
        const last = body.at(-1);
        if (last) expect({ page, orphanedHeading: last.font === "Inter-Bold" && last.size >= 13.5 ? last.text : undefined }).toEqual({ page, orphanedHeading: undefined });
        // A continued card or row restarts at the top of its page.
        for (const item of body.filter((entry) => entry.text.includes("(continued)") || entry.text.includes("— continued"))) {
          expect(item.top).toBeLessThan(PDF_PAGE.contentTop + 40);
        }
      }
    }
  }, 90_000);

  it("renders from the saved snapshot without fetching, re-auditing or mutating it, keeping its own assessment date", async () => {
    const report = await fullReport();
    const before = structuredClone(report);
    const originalFetch = globalThis.fetch;
    const fetchSpy = vi.fn(() => {
      throw new Error("export must not fetch any source");
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    try {
      const pdf = await render(buildExportModel({ report }, { kind: "full" }));
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(report).toEqual(before);
      const text = allText(pdf);
      expect(text).toContain("Assessed 02 Dec 2026, 12:00 UTC");
      expect(text).not.toContain("2026-12-02T12:00:00.000Z");
      expect(text).toContain("Trust Inspector 0.0.0-test");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("reports the APTITUDE pilot and other separate results inside the list's assessment details", async () => {
    const report = await exportReport();
    const model = buildExportModel({ report }, { kind: "full" });
    const pdf = await render(model);
    const title = `List 1 · ${model.artifacts[1].identity.name}`;
    const details = chapterSection(pdf, title, "Assessment details");
    expect(details).toContain("APTITUDE PR #135 pilot profile (reported separately)");
    expect(details).toContain("never replaces, waives or erases the strict ETSI");
    expect(details).toContain("not an official EU qualification");
    expect(details).toContain("Bootstrap assumption");
    expect(details).toContain("independently authenticated false");
    expect(details).toContain("Status PROCESS_PASSED");
    expect(details).toContain("APTITUDE scoped trust context (reported separately)");
    expect(details).toContain("OJA authenticated false");
    expect(details).toContain("ETSI TS 119 615 V1.4.1 consumption coverage (reported separately)");
    expect(details).toContain("APTITUDE runtime freshness and rollback (reported separately)");
    expect(details).toContain("Authentication preserved");
    // The separate results are bookmarked under the list's details, not as global sections.
    const nested = pdf.outline.filter((entry) => entry.depth === 2 && entry.title.endsWith("(reported separately)"));
    expect(nested).toHaveLength(4);
    const first = normalized(pdf.pages[0]);
    expect(first).toContain(`Status of ${model.counts.total} check records`);
    expect(first).toContain("are not included in these counts");
    expect(first).toContain("APTITUDE pilot profile (draft PR #135)");
  });

  it("keeps a per-list PDF to one list without sibling content", async () => {
    const report = await exportReport();
    const model = buildExportModel({ report }, { kind: "list", resultId: report.results[0].id });
    const text = allText(await render(model));
    expect(text).toContain("TRUST INSPECTOR · SINGLE-LIST REPORT");
    expect(text).toContain("Parent list context");
    expect(text).not.toContain(report.results[1].source);
    expect(text).not.toContain(report.results[2].source);
    expect(text).toContain("Ελληνικά ονόματα");
    expect(text).toContain("<img src=x onerror=alert(1)>");
  });

  it("renders an empty result without failing", async () => {
    const report = await exportReport({ empty: true });
    const pdf = await render(buildExportModel({ report }, { kind: "full" }));
    expect(allText(pdf)).toContain("No lists were recorded in this scope.");
    expect(allText(pdf)).toContain("Status of 0 check records");
  });

  it("renders a large report completely within the default limits", async () => {
    const report = largeReport(13, 332, 140) as unknown as Record<string, unknown>;
    report.tool = { name: "we-build-tl-audit", version: "0.0.0-test" };
    report.generatedAt = "2026-12-02T12:00:00.000Z";
    report.input = { source: "https://example.test/large-lotl.json", kind: "json", sha256: "a".repeat(64) };
    report.lotl = { schemeName: "Large report", schemeOperatorName: "WE BUILD", pointerCount: 13, uniqueLocationCount: 13, duplicateLocations: [] };
    report.provenance = { tool: { name: "we-build-tl-audit", version: "0.0.0-test", revision: null, revisionSource: "unavailable" }, assessmentTime: "2026-12-02T12:00:00.000Z", standards: [] };
    report.fixtureReadiness = { caveats: [] };
    for (const result of report.results as Array<Record<string, unknown>>) result.fetch = { attempted: false, ok: false };
    const model = buildExportModel({ report: report as never }, { kind: "full" });
    expect(model.counts.total).toBeGreaterThan(4_000);
    const started = Date.now();
    const pdf = await render(model);
    expect(Date.now() - started).toBeLessThan(30_000);
    expect(pdf.outline.filter((entry) => entry.depth === 0 && /^List \d+ · /.test(entry.title))).toHaveLength(13);
    expect(allText(pdf)).toContain(`Status of ${model.counts.total} check records`);
  }, 60_000);

  it("fails explicitly at configured limits instead of returning a partial PDF", async () => {
    const report = await exportReport();
    const model = buildExportModel({ report }, { kind: "full" });
    await expect(renderExportPdf(model, { limits: { maxChecks: 1, maxEvidenceBytes: 1024, maxOutputBytes: 1024, timeoutMs: 1000 } })).rejects.toMatchObject({
      code: "too_large",
    });
    await expect(renderExportPdf(model, { limits: { maxChecks: 100000, maxEvidenceBytes: 1024 * 1024, maxOutputBytes: 100, timeoutMs: 60_000 } })).rejects.toMatchObject({
      code: "too_large",
    });
    await expect(renderExportPdf(model, { limits: { maxChecks: 100000, maxEvidenceBytes: 1024 * 1024, maxOutputBytes: 10 * 1024 * 1024, timeoutMs: 1 } })).rejects.toBeInstanceOf(ExportError);
  });
});

/** Where a heading or line of the given size is drawn first. */
function position(pdf: InspectedPdf, text: string, size: number): { page: number; top: number } {
  const item = pdf.items.flat().find((entry) => entry.text === text && Math.abs(entry.size - size) < 0.1);
  if (!item) throw new Error(`No "${text}" at ${size} pt`);
  return { page: item.page, top: item.top };
}

function before(a: { page: number; top: number }, b: { page: number; top: number }): boolean {
  return a.page < b.page || (a.page === b.page && a.top < b.top);
}
