import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { auditUiScript } from "../src/api/auditUi.js";
import {
  AuditHarness,
  countNodes,
  elementText,
  fakeShikiImport,
  findAll,
  findByClass,
  type TestNode,
} from "./auditUiHarness.js";
import {
  exampleCheckSet,
  largeReport,
  reportWithGroups,
  reportWithJsonCharacters,
} from "./findingStatusFixture.js";

function summaryFilter(harness: AuditHarness, status: string): TestNode {
  const button = findAll(harness.el("summary"), (node) => node.getAttribute("data-status") === status)[0];
  if (!button) throw new Error(`no summary filter for ${status}`);
  return button;
}

function metric(button: TestNode): string {
  return findByClass(button, "metric-value")[0]?.textContent ?? "";
}

function sections(harness: AuditHarness): TestNode[] {
  return findAll(harness.el("findings-result"), (node) => node.className.split(" ").includes("result-group"));
}

function rows(harness: AuditHarness): TestNode[] {
  return findAll(harness.el("findings-result"), (node) => node.tagName === "TR" && node.getAttribute("data-status") !== null);
}

function dataRows(node: TestNode): TestNode[] {
  return findAll(node, (item) => item.tagName === "TR" && item.getAttribute("data-status") !== null);
}

describe("large audit UI performance", () => {
  it("renders collapsed groups lazily and bounds the initial DOM", async () => {
    const report = largeReport();
    expect(JSON.stringify(report, null, 2).length).toBeGreaterThan(6_500_000);
    const harness = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });

    const started = performance.now();
    await harness.audit(report);
    const elapsed = performance.now() - started;

    const groups = sections(harness);
    expect(groups).toHaveLength(13);
    for (const group of groups) {
      const body = findByClass(group, "result-group-body")[0];
      expect(body.children).toHaveLength(0);
      expect(body.hidden).toBe(true);
    }
    const initialNodes = countNodes(harness.el("findings-result"));
    expect(initialNodes).toBeLessThan(5000);
    expect(elapsed).toBeLessThan(5000);

    const jsonResult = harness.el("json-result");
    expect(jsonResult.textContent).toBe("");
    expect(elementText(harness.el("json-view-status"))).toContain("Open the JSON tab");
  });

  it("builds one bounded page when a collapsed group is expanded", async () => {
    const harness = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    await harness.audit(largeReport());
    const first = sections(harness)[0];
    const before = countNodes(harness.el("findings-result"));
    const toggle = findByClass(first, "result-group-toggle")[0];
    await toggle.click();

    expect(findByClass(first, "result-group-body")[0].hidden).toBe(false);
    expect(dataRows(first)).toHaveLength(100);
    expect(elementText(first)).toContain("Showing 100 of 332");
    const expandedNodes = countNodes(harness.el("findings-result")) - before;
    expect(expandedNodes).toBeLessThan(25000);

    const more = findByClass(first, "check-pagination")
      .flatMap((footer) => footer.children)
      .find((node) => node.textContent === "Show more checks");
    await more?.click();
    expect(dataRows(first)).toHaveLength(200);
    expect(elementText(first)).toContain("Showing 200 of 332");
  });

  it("filters collapsed groups to matching pages while keeping totals exact", async () => {
    const report = largeReport();
    const allChecks = (report.results as Array<{ ts119612: { checks: Array<{ status: string }> } }>).flatMap(
      (result) => result.ts119612.checks,
    );
    const expectedNotChecked = allChecks.filter((check) => check.status === "not_checked").length;
    const expectedPass = allChecks.filter((check) => check.status === "pass").length;
    const harness = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    await harness.audit(report);

    await summaryFilter(harness, "not_checked").click();
    expect(metric(summaryFilter(harness, "not_checked"))).toBe(String(expectedNotChecked));
    expect(elementText(harness.el("filter-status"))).toContain(`Filtering ${expectedNotChecked} not checked check record(s)`);
    expect(findAll(harness.el("findings-result"), (node) => node.tagName === "TR" && node.getAttribute("data-status") === "pass")).toHaveLength(0);
    for (const group of sections(harness)) {
      expect(findByClass(group, "result-group-body")[0].hidden).toBe(false);
      // Every matching group opens, each with a short first page, so a broad filter stays light.
      expect(dataRows(group).length).toBeLessThanOrEqual(10);
    }
    expect(countNodes(harness.el("findings-result"))).toBeLessThan(6000);

    await summaryFilter(harness, "pass").click();
    expect(metric(summaryFilter(harness, "pass"))).toBe(String(expectedPass));
    for (const group of sections(harness)) expect(dataRows(group).length).toBeLessThanOrEqual(10);
    expect(countNodes(harness.el("findings-result"))).toBeLessThan(3000);
    const first = sections(harness)[0];
    const more = findByClass(first, "check-pagination").flatMap((footer) => footer.children).find((node) => node.textContent === "Show more checks");
    await more?.click();
    expect(dataRows(first).length).toBeGreaterThan(10);
    expect(dataRows(first).every((row) => row.getAttribute("data-status") === "pass")).toBe(true);

    const clear = findAll(harness.el("filter-status"), (node) => node.tagName === "BUTTON")[0];
    await clear.click();
    for (const group of sections(harness)) expect(findByClass(group, "result-group-body")[0].hidden).toBe(true);
  });

  it("prepares a bounded JSON preview while download and copy carry the exact complete report", async () => {
    const report = largeReport();
    const canonical = JSON.stringify(report, null, 2);
    const harness = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    await harness.audit(report);

    const started = performance.now();
    await harness.el("json-tab").click();
    await harness.flush();
    const jsonElapsed = performance.now() - started;

    expect(jsonElapsed).toBeLessThan(2000);
    expect(harness.el("json-result").textContent.length).toBeLessThanOrEqual(300000);
    expect(countNodes(harness.el("json-result"))).toBe(1);
    expect(harness.importCalls).toHaveLength(0);
    expect(elementText(harness.el("json-view-status"))).toContain("Preview: first");
    expect(elementText(harness.el("json-view-status"))).toContain("Download or copy the complete JSON");

    harness.blob = null;
    await harness.el("download-json").click();
    await harness.flush();
    expect(harness.blob).not.toBeNull();
    const downloaded = await harness.blob!.text();
    expect(downloaded.length).toBe(canonical.length);
    const parsed = JSON.parse(downloaded) as { results: Array<{ ts119612: { checks: Array<{ id: string }> } }> };
    expect(parsed).toEqual(report);
    expect(parsed.results.at(-1)?.ts119612.checks.at(-1)?.id).toBe("large.13.332");
    expect(elementText(harness.el("json-view-status"))).toContain("Downloaded the complete JSON");
    expect(harness.revokedUrls.length).toBeGreaterThan(0);

    await harness.el("copy-json").click();
    await harness.flush();
    expect(harness.clipboardText).toBe(canonical);

    const returnStarted = performance.now();
    await harness.el("findings-tab").click();
    expect(performance.now() - returnStarted).toBeLessThan(1000);
  });

  it("highlights small JSON and skips highlighting across the 300k boundary", async () => {
    const small = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    await small.audit(reportWithGroups([{ checks: exampleCheckSet().slice(0, 5) }]));
    await small.el("json-tab").click();
    await small.flush();
    expect(small.importCalls.length).toBeGreaterThan(0);
    expect(small.el("json-result").children[0]?.tagName).toBe("CODE");

    const below = reportWithJsonCharacters(299000);
    const belowHarness = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    await belowHarness.audit(below.report);
    await belowHarness.el("json-tab").click();
    await belowHarness.flush();
    expect(belowHarness.el("json-result").textContent.length).toBe(below.size);
    expect(elementText(belowHarness.el("json-view-status"))).toContain("Complete JSON (299000 characters)");
    expect(belowHarness.importCalls.length).toBeGreaterThan(0);

    const above = reportWithJsonCharacters(301000);
    const aboveHarness = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    await aboveHarness.audit(above.report);
    await aboveHarness.el("json-tab").click();
    await aboveHarness.flush();
    expect(aboveHarness.el("json-result").textContent.length).toBeLessThanOrEqual(300000);
    expect(elementText(aboveHarness.el("json-view-status"))).toContain("Preview: first");
    expect(aboveHarness.importCalls).toHaveLength(0);
  });

  it("keeps DOM growth bounded as the check count grows", async () => {
    const smallHarness = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    await smallHarness.audit(largeReport(1, 200, 100));
    const largeHarness = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    await largeHarness.audit(largeReport(1, 4000, 100));

    expect(countNodes(largeHarness.el("findings-result"))).toBeLessThanOrEqual(
      countNodes(smallHarness.el("findings-result")) + 500,
    );
  });

  it("replaces stale views on a new audit and cancels obsolete exports", async () => {
    const first = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    const reportA = reportWithGroups([{ checks: exampleCheckSet().slice(0, 5) }]);
    await first.audit(reportA);
    await first.el("json-tab").click();
    await first.flush();
    expect(JSON.parse(first.el("json-result").textContent)).toEqual(reportA);

    first.blob = null;
    const pendingDownload = first.el("download-json").click();
    const reportB = reportWithGroups([{ checks: exampleCheckSet().slice(5, 10) }]);
    await first.audit(reportB);
    await pendingDownload;
    await first.flush();

    expect(first.blob).toBeNull();
    expect(first.el("json-result").textContent).toBe("");
    expect(elementText(first.el("json-view-status"))).toContain("Open the JSON tab");
    await first.el("json-tab").click();
    await first.flush();
    expect(JSON.parse(first.el("json-result").textContent)).toEqual(reportB);
  });

  it("recovers from download and clipboard failures", async () => {
    const download = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport, failObjectUrl: true });
    await download.audit(reportWithGroups([{ checks: exampleCheckSet().slice(0, 3) }]));
    await download.el("json-tab").click();
    await download.flush();
    await download.el("download-json").click();
    await download.flush();
    expect(elementText(download.el("json-view-status"))).toContain("could not be prepared");
    expect(download.el("download-json").disabled).toBe(false);

    const clipboard = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport, clipboardFails: true });
    await clipboard.audit(reportWithGroups([{ checks: exampleCheckSet().slice(0, 3) }]));
    await clipboard.el("json-tab").click();
    await clipboard.flush();
    await clipboard.el("copy-json").click();
    await clipboard.flush();
    expect(elementText(clipboard.el("json-view-status"))).toContain("clipboard is unavailable");
    expect(clipboard.el("copy-json").disabled).toBe(false);
  });

  it("keeps the mobile action layout in the stylesheet", async () => {
    const css = await readFile(new URL("../src/api/assets/audit-ui.css", import.meta.url), "utf8");
    const mobile = css.slice(css.indexOf("@media (max-width: 768px)"));
    expect(mobile).toContain(".result-actions");
    expect(mobile).toContain("position: static");
    expect(css).toContain(".check-pagination");
  });
});
