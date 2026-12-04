import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import PDFDocument from "pdfkit";
import { buildExportModel, ExportError, renderExportMarkdown, toJsonExportDocument } from "../src/report/exportModel.js";
import type { ExportModel } from "../src/report/exportModel.js";
import { PDF_PAGE, renderExportPdf } from "../src/report/pdfReport.js";
import { createPrintTheme, PRINT_COLOR_TOKENS, printFonts, printTheme, readBrandTokens } from "../src/report/pdfTheme.js";
import type { AuditReport, CheckResult } from "../src/types.js";
import { largeReport } from "./findingStatusFixture.js";
import { exportReport } from "./exportFixtures.js";
import { contrast, inkByItem, inspectPdf, normalized, occurrences, pageColours, sectionText } from "./pdfInspect.js";
import type { InspectedPdf } from "./pdfInspect.js";

const brandTokens = readBrandTokens(readFileSync("brand/style.css", "utf8"));
const hex = (token: string) => brandTokens.get(token)!.toLowerCase();

async function fullReport(): Promise<AuditReport> {
  const report = await exportReport({ includeFailedFetch: true });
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

async function render(model: ExportModel): Promise<InspectedPdf> {
  return inspectPdf(await renderExportPdf(model));
}

function allText(pdf: InspectedPdf): string {
  return normalized(pdf.pages.join("\n"));
}

/** A report that forces long URLs, unbroken IDs, long multilingual names and multi-page findings and inventory rows. */
async function stressReport(): Promise<AuditReport> {
  const report = await fullReport();
  const child = report.results[0];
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
  it("renders every scope as a human report without an evidence appendix", async () => {
    const report = await fullReport();
    const scopes: ExportModel[] = [
      buildExportModel({ report }, { kind: "full" }),
      buildExportModel({ report }, { kind: "list", resultId: report.results[0].id }),
      buildExportModel({ report }, { kind: "list", resultId: report.lotlAssessment!.id }),
      buildExportModel({ report }, { kind: "list", resultId: report.results.at(-1)!.id }),
      buildExportModel({ result: report.results[1] }, { kind: "artifact" }),
    ];
    for (const model of scopes) {
      const pdf = await render(model);
      const text = allText(pdf);
      expect(text).not.toMatch(/appendix/i);
      expect(text).not.toMatch(/\bEV-[0-9a-f]{8}-/);
      expect(text).toContain("Findings that need attention");
      expect(text).toContain("Complete check inventory");
      expect(text).toContain("Use the JSON export of the same scope for the complete saved evidence");
      expect(text).toContain("stable check ID");
      expect(pdf.outline.map((entry) => entry.title)).not.toContain("Evidence appendix");
    }

    // The machine formats keep their evidence: JSON carries the complete snapshot and its index, Markdown keeps its appendix.
    const model = scopes[0];
    const json = toJsonExportDocument(model, { report }) as { report: unknown; export: { evidenceAppendix: unknown[] } };
    expect(json.report).toEqual(report);
    expect(json.export.evidenceAppendix.length).toBe(model.evidenceAppendix.length);
    expect(renderExportMarkdown(model)).toContain("## Evidence appendix");
  });

  it("orders the report as summary, findings, separate axes, fixture groups, inventory and details", async () => {
    const report = await fullReport();
    const model = buildExportModel({ report }, { kind: "full" });
    const pdf = await render(model);
    const sections = pdf.outline.filter((entry) => entry.depth === 0).map((entry) => entry.title);
    expect(sections).toEqual([
      "Summary",
      "Findings that need attention",
      "Separate result axes",
      "Fixture readiness and test scenarios",
      "Complete check inventory",
      "Assessment details",
      "Standards and profiles available in this build",
      "About this report",
    ]);
    const pages = pdf.outline.filter((entry) => entry.depth === 0).map((entry) => entry.page);
    expect([...pages].sort((a, b) => a - b)).toEqual(pages);

    const first = normalized(pdf.pages[0]);
    expect(first).toContain("TRUST INSPECTOR · FULL-ANALYSIS REPORT");
    expect(first).toContain("Export fixture LoTL");
    expect(first).toContain(`Status of ${model.counts.total} check records`);
    expect(first).toContain("Main observed problems");
    expect(first).toContain("Assessment build");
    expect(first).toContain("Standards applied");
    const summary = normalized(pdf.pages.slice(0, 3).join(" "));
    expect(summary).toContain("Material limitations");
    expect(summary).toContain("Lists in this run");
    expect(summary).toContain("Contents");
    expect(summary.indexOf("Main observed problems")).toBeLessThan(summary.indexOf("Contents"));

    // Contents and bookmarks agree on page numbers; per-list bookmarks are nested under their sections.
    const inventory = pdf.outline.find((entry) => entry.title === "Complete check inventory")!;
    expect(summary).toMatch(new RegExp(`Complete check inventory ${inventory.page}\\b`));
    const nested = pdf.outline.filter((entry) => entry.depth === 1 && entry.title.startsWith("List 1 · "));
    expect(nested.length).toBeGreaterThanOrEqual(3);

    expect(pdf.pages[0]).toContain(`Page 1 of ${pdf.pages.length}`);
    expect(pdf.pages.at(-1)).toContain(`Page ${pdf.pages.length} of ${pdf.pages.length}`);
  });

  it("lists every recorded check record exactly once in the complete inventory", async () => {
    const report = await fullReport();
    const model = buildExportModel({ report }, { kind: "full" });
    const pdf = await render(model);
    const inventory = sectionText(pdf, "Complete check inventory", "Assessment details");
    const records = model.artifacts.flatMap((artifact) => artifact.checks.map((entry) => entry.check.id));
    const expected = new Map<string, number>();
    for (const id of records) expected.set(id, (expected.get(id) ?? 0) + 1);
    // fetch.url and other shared IDs recur once per list; first, middle and last records are all counted.
    expect(expected.get("fetch.url")).toBe(model.artifacts.filter((artifact) => artifact.checks[0].check.id === "fetch.url").length);
    expect(records.length).toBeGreaterThan(100);
    for (const [id, count] of expected) expect({ id, count: occurrences(inventory, id) }).toEqual({ id, count });
    for (const artifact of model.artifacts) {
      expect(inventory).toMatch(new RegExp(`${artifact.counts.total} check records in \\d+ rows`));
    }

    const fixtures = sectionText(pdf, "Fixture readiness and test scenarios", "Complete check inventory");
    for (const group of model.fixtureGroups) {
      for (const entry of group.checks) expect(occurrences(fixtures, entry.check.id)).toBeGreaterThanOrEqual(1);
    }
    expect(fixtures).toContain("negative_fixture.expired_rpac");
  });

  it("reconciles summary and findings counts with the export model", async () => {
    const report = await fullReport();
    const model = buildExportModel({ report }, { kind: "full" });
    const pdf = await render(model);
    const first = normalized(pdf.pages[0]);
    expect(first).toContain(`Failed ${model.counts.byStatus.fail ?? 0}`);
    expect(first).toContain(`Passed ${model.counts.byStatus.pass ?? 0}`);
    expect(first).toContain(`Unresolved ${model.counts.unresolved}`);

    const findings = sectionText(pdf, "Findings that need attention", "Separate result axes");
    for (const artifact of model.artifacts) {
      const fail = artifact.counts.byStatus.fail ?? 0;
      const warn = artifact.counts.byStatus.warn ?? 0;
      const shown = fail + warn + artifact.counts.unresolved;
      // The findings section lists failures, warnings and unresolved records once; passes stay in the inventory.
      expect(findings).toContain(`${fail} failed · ${warn} warnings · ${artifact.counts.unresolved} unresolved of ${artifact.counts.total} check records: ${shown} record`);
    }
  });

  it("names the selected child, not its parent, in metadata, cover, headers and filename", async () => {
    const report = await fullReport();
    report.lotl.schemeName = "EU:WP4 List of Trusted Lists";
    const child = report.results[0];
    child.extracted = { ...child.extracted, schemeName: ["SE:EN_NXD Foundation - EAA Providers"] };
    const model = buildExportModel({ report }, { kind: "list", resultId: child.id });
    const pdf = await render(model);
    expect(pdf.info.Title).toBe("Trust Inspector report — SE:EN_NXD Foundation - EAA Providers");
    expect(model.fileStem).toContain("se-en-nxd-foundation-eaa-providers");
    const first = normalized(pdf.pages[0]);
    expect(first).toContain("SE:EN_NXD Foundation - EAA Providers");
    expect(first).toContain("Assessed list source https://");
    expect(first).toContain("Assessed list SHA-256");
    expect(first).toContain("Run input (parent LoTL)");
    expect(first).toContain("EU:WP4 List of Trusted Lists");
    for (const items of pdf.items.slice(1)) {
      const header = items.filter((item) => item.bottom <= PDF_PAGE.headerRule).map((item) => item.text).join(" ");
      expect(header).toContain("SE:EN_NXD Foundation - EAA Providers");
      expect(header).not.toContain("EU:WP4");
    }

    const titles = async (scope: ExportModel) => (await render(scope)).info.Title;
    expect(await titles(buildExportModel({ report }, { kind: "full" }))).toBe("Trust Inspector report — EU:WP4 List of Trusted Lists");
    expect(await titles(buildExportModel({ report }, { kind: "list", resultId: report.lotlAssessment!.id }))).not.toContain(child.extracted.schemeName![0]);
    const failed = report.results.at(-1)!;
    failed.extracted = undefined;
    expect(await titles(buildExportModel({ report }, { kind: "list", resultId: failed.id }))).toBe(`Trust Inspector report — Failed fetch list (${failed.source})`);
    const standalone = structuredClone(report.results[1]);
    standalone.extracted = { ...standalone.extracted, schemeName: ["AT: Trusted List"] };
    expect(await titles(buildExportModel({ result: standalone }, { kind: "artifact" }))).toBe("Trust Inspector report — AT: Trusted List");
    const older = structuredClone(report);
    delete (older as Partial<AuditReport>).provenance;
    older.results[1].extracted = undefined;
    older.results[1].declared = { pointerCertificateFingerprintsSha256: [] };
    expect(await titles(buildExportModel({ report: older }, { kind: "list", resultId: older.results[1].id }))).toBe(`Trust Inspector report — ${older.results[1].source}`);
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
    expect(findingItems.find((item) => item.text === "Findings that need attention")).toMatchObject({ font: "Inter-Bold", size: 18 });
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

  it("marks statuses with semantic colours, shapes and text on findings and inventory rows", async () => {
    const report = await fullReport();
    const model = buildExportModel({ report }, { kind: "list", resultId: report.results[0].id });
    const pdf = await render(model);
    const findings = pdf.outline.find((entry) => entry.title === "Findings that need attention")!.page;
    const inventory = pdf.outline.find((entry) => entry.title === "Complete check inventory")!.page;
    const findingPages = pdf.pages.slice(findings - 1, inventory - 1).join(" ");
    const inventoryPages = pdf.pages.slice(inventory - 1).join(" ");
    expect(findingPages).toMatch(/Warning/);
    expect(findingPages).toMatch(/Not checked|Inconclusive|Unsupported/);
    expect(inventoryPages).toMatch(/Passed/);
    expect(inventoryPages).toMatch(/Not applicable/);

    const colours = new Set<string>();
    for (let page = findings; page <= pdf.pages.length; page += 1) for (const colour of await pageColours(pdf, page)) colours.add(colour);
    for (const token of ["--warning", "--warning-fg", "--warning-bg", "--success", "--success-border", "--fg-subtle", "--brand-primary", "--brand-secondary"]) {
      expect({ token, used: colours.has(hex(token)) }).toEqual({ token, used: true });
    }

    const failing = await render(buildExportModel({ report }, { kind: "list", resultId: report.results.at(-1)!.id }));
    const failingColours = await pageColours(failing, failing.outline.find((entry) => entry.title === "Findings that need attention")!.page);
    expect(failingColours.has(hex("--destructive"))).toBe(true);
    expect(failingColours.has(hex("--destructive-bg"))).toBe(true);
    expect(normalized(failing.pages.join(" "))).toContain("Failed Severity error");
    // A passed record is never coloured as a failure because of its severity.
    expect(sectionText(pdf, "Complete check inventory", "Assessment details")).toMatch(/Passed \d+ records? · (info|error|critical)/);
  });

  it("lays out long, multilingual and multi-page content without overlap, overflow or orphaned headings", async () => {
    const report = await stressReport();
    for (const model of [buildExportModel({ report }, { kind: "list", resultId: report.results[0].id }), buildExportModel({ report }, { kind: "full" })]) {
      const pdf = await render(model);
      const text = allText(pdf);
      expect(text).toContain(`stress.${"unbroken".repeat(20)}`.slice(0, 30));
      expect(text).toContain("Ελληνική Αρχή Πιστοποίησης");
      expect(text).toContain("— continued (Failed)");
      expect(text).toContain("Passed (continued)");
      for (const [index, items] of pdf.items.entries()) {
        const page = index + 1;
        for (const item of items) {
          expect({ page, text: item.text, inside: item.left >= PDF_PAGE.marginX - 0.5 && item.right <= pdf.pageWidth - PDF_PAGE.marginX + 0.5 }).toMatchObject({ inside: true });
          const header = item.bottom <= PDF_PAGE.headerRule;
          const footer = item.top >= PDF_PAGE.footerRule;
          const body = item.top >= PDF_PAGE.contentTop - 1 && item.bottom <= PDF_PAGE.contentBottom + 1;
          // Page 1 has no running header: its summary band starts above the content area.
          const cover = page === 1 && item.top >= 20 && item.bottom <= PDF_PAGE.contentBottom + 1;
          expect({ page, text: item.text, placed: header || footer || body || cover }).toMatchObject({ placed: true });
          if (page > 1 && header) expect(item.size).toBeLessThanOrEqual(9);
        }
        for (let a = 0; a < items.length; a += 1) {
          for (let b = a + 1; b < items.length; b += 1) {
            const overlapX = Math.min(items[a].right, items[b].right) - Math.max(items[a].left, items[b].left);
            const overlapY = Math.min(items[a].bottom, items[b].bottom) - Math.max(items[a].top, items[b].top);
            if (overlapX > 1 && overlapY > 1) throw new Error(`Page ${page}: "${items[a].text}" overlaps "${items[b].text}"`);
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
  }, 60_000);

  it("renders from the saved snapshot without fetching, re-auditing or mutating it, keeping its provenance", async () => {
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
      const first = normalized(pdf.pages[0]);
      expect(first).toContain("02 Dec 2026, 12:00 UTC (2026-12-02T12:00:00.000Z)");
      expect(first).toContain(`we-build-tl-audit 0.0.0-test · revision ${"d".repeat(40)}`);
      expect(allText(pdf)).toContain("rendering this PDF again does not change it");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("keeps the APTITUDE pilot and other axes separate from the strict counts", async () => {
    const report = await exportReport();
    const model = buildExportModel({ report }, { kind: "full" });
    const pdf = await render(model);
    const axes = sectionText(pdf, "Separate result axes", "Fixture readiness and test scenarios");
    expect(axes).toContain("never merged into, the strict ETSI findings");
    expect(axes).toContain("not an official EU qualification");
    expect(axes).toContain("Bootstrap assumption");
    expect(axes).toContain("independently authenticated false");
    expect(axes).toContain("Axis profile · status PROCESS_PASSED");
    expect(axes).toContain("APTITUDE scoped trust context");
    expect(axes).toContain("OJA authenticated false");
    expect(axes).toContain("ETSI TS 119 615 V1.4.1 consumption coverage");
    expect(axes).toContain("Authentication warn");
    expect(axes).toContain("Runtime acceptance fail");
    expect(axes).toContain("APTITUDE runtime freshness and rollback");
    expect(axes).toContain("Authentication preserved");
    expect(axes).toContain("caller_supplied");
    expect(axes).toContain("aptitude.runtime.overdue");
    const first = normalized(pdf.pages[0]);
    expect(first).toContain(`Status of ${model.counts.total} check records`);
    expect(first).toContain("are not included in these counts");
    expect(first).toContain("aptitude-pr135-1941b7f");
  });

  it("keeps a per-list PDF to one list without sibling content", async () => {
    const report = await exportReport();
    const model = buildExportModel({ report }, { kind: "list", resultId: report.results[0].id });
    const text = allText(await render(model));
    expect(text).toContain("TRUST INSPECTOR · PER-LIST REPORT");
    expect(text).toContain("Parent and declaration context");
    expect(text).not.toContain(report.results[1].source);
    expect(text).not.toContain(report.results[2].source);
    expect(text).toContain("Ελληνικά ονόματα");
    expect(text).toContain("<img src=x onerror=alert(1)>");
  });

  it("renders an empty result without failing", async () => {
    const report = await exportReport({ empty: true });
    const pdf = await render(buildExportModel({ report }, { kind: "full" }));
    expect(allText(pdf)).toContain("No artifacts were recorded in this scope.");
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
    const inventory = sectionText(pdf, "Complete check inventory", "Assessment details");
    const expected = new Map<string, number>();
    for (const entry of model.artifacts.flatMap((artifact) => artifact.checks)) expected.set(entry.check.id, (expected.get(entry.check.id) ?? 0) + 1);
    expect(expected.size).toBeGreaterThan(4_000);
    for (const [id, count] of expected) expect({ id, count: occurrences(inventory, id) }).toEqual({ id, count });
  }, 60_000);

  it("fails explicitly at configured limits instead of returning a partial PDF", async () => {
    const report = await exportReport();
    const model = buildExportModel({ report }, { kind: "full" });
    await expect(renderExportPdf(model, { maxChecks: 1, maxEvidenceBytes: 1024, maxOutputBytes: 1024, timeoutMs: 1000 })).rejects.toMatchObject({
      code: "too_large",
    });
    await expect(renderExportPdf(model, { maxChecks: 100000, maxEvidenceBytes: 1024 * 1024, maxOutputBytes: 100, timeoutMs: 60_000 })).rejects.toMatchObject({
      code: "too_large",
    });
    await expect(renderExportPdf(model, { maxChecks: 100000, maxEvidenceBytes: 1024 * 1024, maxOutputBytes: 10 * 1024 * 1024, timeoutMs: 1 })).rejects.toBeInstanceOf(ExportError);
  });
});
