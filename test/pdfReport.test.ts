import { describe, expect, it } from "vitest";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { buildExportModel } from "../src/report/exportModel.js";
import { ExportError } from "../src/report/exportModel.js";
import { renderExportPdf } from "../src/report/pdfReport.js";
import { largeReport } from "./findingStatusFixture.js";
import { exportReport } from "./exportFixtures.js";

async function pdfPages(buffer: Buffer): Promise<string[]> {
  const document = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: false }).promise;
  const pages: string[] = [];
  for (let index = 1; index <= document.numPages; index += 1) {
    const page = await document.getPage(index);
    const content = await page.getTextContent();
    pages.push(content.items.map((item) => ("str" in item ? item.str : "")).join(" "));
  }
  return pages;
}

function normalized(text: string): string {
  return text.replaceAll("\u200B", "").replace(/\s+/g, " ");
}

describe("PDF export", () => {
  it("renders a selectable, paginated full report with first/last list and check", async () => {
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
    const model = buildExportModel({ report }, { kind: "full" });
    const pdf = await renderExportPdf(model);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const pages = await pdfPages(pdf);
    expect(pages.length).toBeGreaterThan(3);
    const text = normalized(pages.join("\n"));
    const checks = model.artifacts.flatMap((artifact) => artifact.checks);
    expect(text).toContain(`ID: ${checks[0].check.id}`);
    expect(text).toContain(`ID: ${checks.at(-1)!.check.id}`);
    expect(text).toContain("Export fixture LoTL");
    expect(text).toContain("Ελληνικά ονόματα");
    expect(text).toContain("Национальный орган");
    expect(text).toContain("Failed fetch list");
    expect(text).toContain("Service Unavailable");
    expect(text).toContain("<img src=x onerror=alert(1)>");
    expect(text).toContain("Fixture readiness and test scenarios");
    expect(text).toContain("ID: negative_fixture.expired_rpac");
    expect(pages.filter((page) => page.includes("Check and explanation")).length).toBeGreaterThan(1);
    expect(pages[0]).toContain("Page 1 of");
    expect(pages.at(-1)).toContain(`Page ${pages.length} of ${pages.length}`);

    const compact = text.replace(/\s+/g, "");
    expect(compact).toContain("https://example.test/lists/very-long-path-segment-very-long-path-segment");
    expect(compact).toContain("Evidenceappendix");
  });

  it("renders the APTITUDE pilot result as a separate axis with the bootstrap caveat", async () => {
    const report = await exportReport();
    const model = buildExportModel({ report }, { kind: "full" });
    const text = normalized((await pdfPages(await renderExportPdf(model))).join("\n"));
    expect(text).toContain("separate result axis");
    expect(text).toContain("not an official EU qualification");
    expect(text).toContain("Bootstrap assumption");
    expect(text).toContain("independently authenticated false");
    expect(text).toContain("Result axis profile");
    expect(text).toContain("APTITUDE scoped trust context");
    expect(text).toContain("OJA authenticated false");
    expect(text).toContain("ETSI TS 119 615 V1.4.1 consumption coverage");
    expect(text).toContain("Authentication warn");
    expect(text).toContain("Runtime acceptance fail");
    expect(text).toContain("APTITUDE runtime freshness and rollback");
    expect(text).toContain("Authentication preserved");
    expect(text).toContain("caller_supplied");
  });

  it("keeps a per-list PDF to one list without sibling content", async () => {
    const report = await exportReport();
    const model = buildExportModel({ report }, { kind: "list", resultId: report.results[0].id });
    const text = normalized((await pdfPages(await renderExportPdf(model))).join(" "));
    expect(text).toContain("per-list");
    expect(text).toContain("Parent and declaration context");
    expect(text).not.toContain(report.results[1].source);
    expect(text).not.toContain(report.results[2].source);
  });

  it("renders an empty result without failing", async () => {
    const report = await exportReport({ empty: true });
    const model = buildExportModel({ report }, { kind: "full" });
    const pages = await pdfPages(await renderExportPdf(model));
    expect(pages.join(" ")).toContain("No artifacts were recorded in this scope.");
  });

  it("handles a large report within the default limits", async () => {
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
    const pages = await pdfPages(await renderExportPdf(model));
    expect(pages.length).toBeGreaterThan(100);
    const text = normalized(pages.join(" "));
    expect(text).toContain("ID: large.13.332");
  }, 30_000);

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
