import { describe, expect, it } from "vitest";
import { auditUiScript } from "../src/api/auditUi.js";
import {
  AuditHarness,
  elementText,
  findAll,
  findByClass,
  type TestNode,
} from "./auditUiHarness.js";
import { exportReport } from "./exportFixtures.js";
import { buildExportModel } from "../src/report/exportModel.js";
import { renderExportMarkdown } from "../src/report/markdownReport.js";

function groupFor(harness: AuditHarness, text: string): TestNode {
  const group = findAll(
    harness.el("findings-result"),
    (node) => node.className.split(" ").includes("result-group") && elementText(node).includes(text),
  )[0];
  if (!group) throw new Error(`no result group containing ${text}`);
  return group;
}

function downloadTrigger(group: TestNode): TestNode {
  const triggers = findByClass(group, "download-menu-trigger");
  if (triggers.length !== 1) throw new Error(`expected one Download button, found ${triggers.length}`);
  return triggers[0];
}

/** Opens the card's Download menu and chooses one format, as a user would. */
async function chooseExport(group: TestNode, label: string): Promise<TestNode> {
  const trigger = downloadTrigger(group);
  await trigger.click();
  const item = findAll(group, (node) => node.getAttribute("role") === "menuitem" && node.textContent === label)[0];
  if (!item) throw new Error(`no export format ${label}`);
  await item.click();
  return trigger;
}

function exportQuery(url: string): URLSearchParams {
  return new URL(url, "http://harness.test").searchParams;
}

describe("audit UI exports", () => {
  it("offers global PDF and one per-list Download menu for JSON, Markdown and PDF from collapsed cards", async () => {
    const report = await exportReport({ includeFailedFetch: true });
    const harness = new AuditHarness(auditUiScript);
    await harness.audit(report);

    expect(harness.el("export-actions").hidden).toBe(false);
    await harness.el("download-analysis-pdf").click();
    await harness.flush();
    expect(harness.exportRequests).toHaveLength(1);
    expect(exportQuery(harness.exportRequests[0].url).get("scope")).toBe("full");
    expect(exportQuery(harness.exportRequests[0].url).get("format")).toBe("pdf");
    // The audit was saved as a run, so the export names that run for the report's run link.
    expect(exportQuery(harness.exportRequests[0].url).get("runId")).toBe(harness.runs.at(-1)!.id);
    expect(JSON.parse(harness.exportRequests[0].body)).toEqual(report);
    expect(harness.exportedBlobs[0].type).toContain("application/pdf");
    expect(harness.revokedUrls).toHaveLength(1);

    const childGroup = groupFor(harness, report.results[0].source);
    const body = findByClass(childGroup, "result-group-body")[0];
    expect(body.hidden).toBe(true);
    const childId = report.results[0].id;
    const trigger = downloadTrigger(childGroup);
    const menu = findByClass(childGroup, "download-menu-list")[0];
    expect(elementText(trigger).trim()).toBe("Download");
    expect(trigger.className).toContain("btn-primary");
    expect(menu.hidden).toBe(true);
    await trigger.click();
    expect(menu.hidden).toBe(false);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(menu.children.map((item) => item.textContent)).toEqual(["JSON", "Markdown", "PDF"]);
    await trigger.click();
    expect(menu.hidden).toBe(true);
    for (const label of ["JSON", "Markdown", "PDF"]) {
      await chooseExport(childGroup, label);
      expect(menu.hidden).toBe(true);
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      await harness.flush();
    }
    expect(harness.exportRequests).toHaveLength(4);
    for (const request of harness.exportRequests.slice(1)) {
      const query = exportQuery(request.url);
      expect(query.get("scope")).toBe("list");
      expect(query.get("resultId")).toBe(childId);
      expect(JSON.parse(request.body)).toEqual(report);
    }
    expect(harness.exportRequests.slice(1).map((request) => exportQuery(request.url).get("format"))).toEqual(["json", "markdown", "pdf"]);
    expect(harness.exportedBlobs.map((blob) => blob.type)).toEqual(
      expect.arrayContaining(["application/json", "text/markdown", "application/pdf"]),
    );
    expect(elementText(childGroup)).toContain("Downloaded test-pdf.pdf");
    expect(body.hidden).toBe(true);

    const indexGroup = groupFor(harness, "LoTL assessment");
    const indexActions = findByClass(indexGroup, "group-export-actions")[0];
    const indexToggle = findByClass(indexGroup, "result-group-toggle")[0];
    const indexChildren = indexGroup.children[0].children;
    expect(indexChildren.indexOf(indexActions)).toBeLessThan(indexChildren.indexOf(indexToggle));
    await chooseExport(indexGroup, "JSON");
    await harness.flush();
    expect(exportQuery(harness.exportRequests.at(-1)!.url).get("resultId")).toBe(report.lotlAssessment!.id);
  });

  it("keeps per-list exports available when a status filter is active", async () => {
    const report = await exportReport();
    const harness = new AuditHarness(auditUiScript);
    await harness.audit(report);
    const failFilter = findAll(harness.el("summary"), (node) => node.getAttribute("data-status") === "fail")[0];
    await failFilter.click();
    await harness.flush();
    const childGroup = groupFor(harness, report.results[0].source);
    await chooseExport(childGroup, "Markdown");
    await harness.flush();
    const request = harness.exportRequests.at(-1)!;
    expect(exportQuery(request.url).get("resultId")).toBe(report.results[0].id);
    expect(elementText(childGroup)).toContain("Downloaded test-markdown.md");
  });

  it("shows the pilot profile as a separate axis and keeps it out of the strict summary", async () => {
    const report = await exportReport();
    const harness = new AuditHarness(auditUiScript);
    await harness.audit(report);
    const axisGroup = groupFor(harness, "APTITUDE PR #135 pilot profile — separate result axis");
    expect(elementText(axisGroup)).toContain("not an official EU qualification");
    expect(elementText(axisGroup)).toContain("Unsigned OJA discovery assumption");
    expect(findByClass(axisGroup, "download-menu")).toHaveLength(0);
    expect(elementText(harness.el("summary"))).toContain("excluded from this strict ETSI summary");
    const trustGroup = groupFor(harness, "APTITUDE scoped trust context — separate result axis");
    expect(elementText(trustGroup)).toContain("OJA authenticated false");
    expect(elementText(trustGroup)).toContain("runtimeAcceptance: fail");
    expect(elementText(trustGroup)).toContain("Path result: not_checked");
    const coverageGroup = groupFor(harness, "ETSI TS 119 615 V1.4.1 consumption coverage — separate result axis");
    expect(elementText(coverageGroup)).toContain("Authentication: warn");
    expect(elementText(coverageGroup)).toContain("Runtime acceptance: fail");
    expect(elementText(coverageGroup)).toContain("never institutional EU authority");
    const runtimeGroup = groupFor(harness, "APTITUDE runtime freshness and rollback — separate result axis");
    expect(elementText(runtimeGroup)).toContain("Authentication preserved: EUTL_VERIFICATION_PASSED");
    expect(elementText(runtimeGroup)).toContain("caller_supplied");
    expect(findByClass(trustGroup, "download-menu")).toHaveLength(0);
    const strictSummary = findAll(harness.el("summary"), (node) => node.getAttribute("data-status") === "__unresolved")[0];
    expect(strictSummary).toBeDefined();
  });

  it("uses the artifact scope for a standalone inspection", async () => {
    const report = await exportReport();
    const harness = new AuditHarness(auditUiScript);
    harness.el("artifact-tab").setAttribute("data-panel", "artifact");
    await harness.el("artifact-tab").click();
    harness.el("artifact-url").value = "https://example.test/artifact.xml";
    await harness.audit(report.results[0]);

    await harness.el("download-analysis-pdf").click();
    await harness.flush();
    expect(exportQuery(harness.exportRequests[0].url).get("scope")).toBe("artifact");
    expect(exportQuery(harness.exportRequests[0].url).get("resultId")).toBeNull();
    expect(JSON.parse(harness.exportRequests[0].body)).toEqual(report.results[0]);

    const group = groupFor(harness, report.results[0].source);
    await chooseExport(group, "JSON");
    await harness.flush();
    expect(exportQuery(harness.exportRequests[1].url).get("scope")).toBe("artifact");
  });

  it("reports an export failure without leaving the button disabled", async () => {
    const report = await exportReport();
    const harness = new AuditHarness(auditUiScript, {
      exportFailure: { status: 413, code: "too_large", message: "The scope is too large." },
    });
    await harness.audit(report);
    const group = groupFor(harness, report.results[0].source);
    const button = await chooseExport(group, "PDF");
    await harness.flush();
    expect(button.disabled).toBe(false);
    expect(elementText(group)).toContain("The PDF export failed: The scope is too large.");
    expect(harness.exportedBlobs).toHaveLength(0);
  });

  it("counts and lists the same checks on screen and in the full-analysis exports", async () => {
    const report = await exportReport();
    report.fixtureReadiness.checks = [
      { id: "fixture_readiness.source_reachable", category: "fetch", status: "fail", severity: "error", message: "A referenced TrustedList could not be reached." },
    ];
    report.fcafTrustedAuthorities.scenarios = [
      { id: "aki_positive_match_possible", status: "partially_ready", evidence: {}, missingPrerequisites: ["No AKI-bearing certificate."] },
    ];
    report.negativeFixtureDescriptors = [{
      id: "expired_rpac",
      status: "not_checked",
      title: "Expired RPAC",
      sourceArtifacts: [],
      evidence: {},
      steps: [],
      missingPrerequisites: ["No RPAC chain was supplied."],
    }];
    const harness = new AuditHarness(auditUiScript);
    await harness.audit(report);
    const full = buildExportModel({ report }, { kind: "full" });

    for (const [status, count] of Object.entries(full.counts.byStatus)) {
      const card = findAll(harness.el("summary"), (node) => node.getAttribute("data-status") === status)[0];
      expect(findByClass(card, "metric-value")[0]?.textContent, status).toBe(String(count));
    }
    // The readiness entries shown on screen are in the Markdown under readable labels, never their IDs.
    const markdown = renderExportMarkdown(full);
    for (const label of ["| At least one list retrieved |", "| Matching authority key identifier |", "| Expired relying-party access certificate |"]) expect(markdown).toContain(label);
    expect(markdown).not.toMatch(/fixture_readiness\.|fcaf\.|negative_fixture\./);

    const perList = buildExportModel({ report }, { kind: "list", resultId: report.results[0].id });
    expect(perList.fixtureGroups).toEqual([]);
    expect(renderExportMarkdown(perList)).not.toContain("Expired relying-party access certificate");
  });
});
