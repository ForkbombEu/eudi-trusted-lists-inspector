import { describe, expect, it } from "vitest";
import { auditUiScript } from "../src/api/auditUi.js";
import { repositoryUrl } from "../src/api/chrome.js";
import { createAuditProvenance, createBuildInfo, loadAppliedStandardsProvenance } from "../src/provenance.js";
import type { CheckResult } from "../src/types.js";
import {
  AuditHarness,
  byStatus,
  elementText,
  fakeShikiImport,
  findAll,
  findByClass,
  type TestNode,
} from "./auditUiHarness.js";
import {
  artifactWithChecks,
  exampleCheckSet,
  exampleStatusReport,
  reportWithGroups,
  unknownStatusCheck,
  unsupportedCheck,
} from "./findingStatusFixture.js";

function summaryFilter(harness: AuditHarness, status: string): TestNode {
  const button = findAll(harness.el("summary"), (node) => node.getAttribute("data-status") === status)[0];
  if (!button) throw new Error(`no summary filter for ${status}`);
  return button;
}

function metric(button: TestNode): string {
  return findByClass(button, "metric-value")[0]?.textContent ?? "";
}

function rowFor(harness: AuditHarness, id: string): TestNode {
  const row = findAll(
    harness.el("findings-result"),
    (node) =>
      node.tagName === "TR" &&
      findAll(node, (child) => child.className.split(" ").includes("check-id") && child.textContent.startsWith(id + ":")).length > 0,
  )[0];
  if (!row) throw new Error(`no row for ${id}`);
  return row;
}

function rowsWithStatus(harness: AuditHarness, status: string): TestNode[] {
  return findAll(harness.el("findings-result"), (node) => node.tagName === "TR" && node.getAttribute("data-status") === status);
}

/** A summary filter shows a short first page per group; page through every group. */
async function showAllRows(harness: AuditHarness): Promise<void> {
  for (;;) {
    const more = findAll(harness.el("findings-result"), (node) => node.tagName === "BUTTON" && node.textContent === "Show more checks" && !node.hidden)[0];
    if (!more) return;
    await more.click();
  }
}

function groups(harness: AuditHarness): TestNode[] {
  return findAll(harness.el("findings-result"), (node) => node.className.split(" ").includes("result-group"));
}

describe("audit UI status model", () => {
  it("shows separate status counts with the exact 87/19/13 split and 32 unresolved", async () => {
    const harness = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    await harness.audit(exampleStatusReport());

    expect(metric(summaryFilter(harness, "fail"))).toBe("57");
    expect(metric(summaryFilter(harness, "warn"))).toBe("3");
    expect(metric(summaryFilter(harness, "pass"))).toBe("378");
    expect(metric(summaryFilter(harness, "not_applicable"))).toBe("87");
    expect(metric(summaryFilter(harness, "not_checked"))).toBe("19");
    expect(metric(summaryFilter(harness, "inconclusive"))).toBe("13");
    expect(findAll(harness.el("summary"), (node) => node.getAttribute("data-status") === "unsupported")).toHaveLength(0);
    expect(summaryFilter(harness, "__unresolved")).toBeDefined();
    expect(metric(summaryFilter(harness, "__unresolved"))).toBe("32");

    const summaryText = elementText(harness.el("summary"));
    expect(summaryText).toContain("Unresolved = Not checked + Inconclusive + Unsupported");
    expect(summaryText).toContain("excludes Not applicable");
    expect(summaryText).not.toContain("not final");

    const chips = findByClass(harness.el("findings-result"), "outcome-chip").map((chip) => chip.textContent);
    expect(chips).toContain("87 not applicable");
    expect(chips).toContain("19 not checked");
    expect(chips).toContain("13 inconclusive");
    expect(chips.some((chip) => chip.includes("unsupported"))).toBe(false);
  });

  it("filters collapsed groups, expands matches and restores the previous view", async () => {
    const groupA: CheckResult[] = [
      { id: "a.pass.1", category: "profile", status: "pass", severity: "info", message: "pass a1" },
      { id: "a.pass.2", category: "profile", status: "pass", severity: "info", message: "pass a2" },
      { id: "a.fail.1", category: "structure", status: "fail", severity: "error", message: "fail a1" },
      { id: "a.not_checked.1", category: "signature", status: "not_checked", severity: "info", message: "missing a1" },
    ];
    const groupB: CheckResult[] = [
      { id: "b.not_checked.1", category: "signature", status: "not_checked", severity: "info", message: "missing b1" },
      { id: "b.not_applicable.1", category: "profile", status: "not_applicable", severity: "info", message: "optional b1" },
      { id: "b.pass.1", category: "profile", status: "pass", severity: "info", message: "pass b1" },
    ];
    const harness = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    await harness.audit(reportWithGroups([{ checks: groupA }, { checks: groupB }]));

    const sections = groups(harness);
    expect(sections).toHaveLength(2);
    for (const section of sections) expect(findByClass(section, "result-group-body")[0].hidden).toBe(true);

    const notChecked = summaryFilter(harness, "not_checked");
    await notChecked.click();
    expect(notChecked.getAttribute("aria-pressed")).toBe("true");
    for (const section of sections) {
      expect(section.hidden).toBe(false);
      expect(findByClass(section, "result-group-body")[0].hidden).toBe(false);
    }
    expect(rowsWithStatus(harness, "not_checked").every((row) => row.hidden === false)).toBe(true);
    expect(rowsWithStatus(harness, "pass").every((row) => row.hidden === true)).toBe(true);
    expect(elementText(harness.el("filter-status"))).toContain("Filtering 2 not checked check record(s) across 2 group(s)");

    const clear = findAll(harness.el("filter-status"), (node) => node.tagName === "BUTTON")[0];
    await clear.click();
    expect(notChecked.getAttribute("aria-pressed")).toBe("false");
    for (const section of sections) expect(findByClass(section, "result-group-body")[0].hidden).toBe(true);
    expect(rowsWithStatus(harness, "pass").every((row) => row.hidden === false)).toBe(true);
  });

  it("shows evidence as indented JSON once View evidence is opened", async () => {
    const object = { results: [{ path: "/a", outcome: "invalid" }], checkedCount: 1 };
    const checks: CheckResult[] = [
      { id: "e.object", category: "structure", status: "fail", severity: "error", message: "object", evidence: object },
      { id: "e.json_string", category: "structure", status: "fail", severity: "error", message: "json text", evidence: JSON.stringify(object) },
      { id: "e.plain", category: "structure", status: "fail", severity: "error", message: "plain", evidence: "https://example.test/{not json" },
    ];
    const harness = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    await harness.audit(reportWithGroups([{ checks }]));
    await summaryFilter(harness, "fail").click();

    const evidence = async (id: string) => {
      const details = findByClass(rowFor(harness, id), "check-evidence")[0]!;
      const pre = findByClass(details, "check-evidence-pre")[0]!;
      expect(pre.textContent).toBe("");
      (details as TestNode & { open?: boolean }).open = true;
      await details.dispatch("toggle");
      return pre.textContent;
    };
    const indented = JSON.stringify(object, null, 2);
    expect(await evidence("e.object")).toBe(indented);
    expect(await evidence("e.json_string")).toBe(indented);
    expect(await evidence("e.plain")).toBe("https://example.test/{not json");
  });

  it("filters and opens only the group whose pill was pressed", async () => {
    const groupA: CheckResult[] = [
      { id: "a.pass.1", category: "profile", status: "pass", severity: "info", message: "pass a1" },
      { id: "a.fail.1", category: "structure", status: "fail", severity: "error", message: "fail a1" },
      { id: "a.not_checked.1", category: "signature", status: "not_checked", severity: "info", message: "missing a1" },
    ];
    const groupB: CheckResult[] = [
      { id: "b.not_checked.1", category: "signature", status: "not_checked", severity: "info", message: "missing b1" },
      { id: "b.pass.1", category: "profile", status: "pass", severity: "info", message: "pass b1" },
    ];
    const harness = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    await harness.audit(reportWithGroups([{ checks: groupA }, { checks: groupB }]));
    const [sectionA, sectionB] = groups(harness);
    const body = (section: TestNode) => findByClass(section, "result-group-body")[0];
    const chip = (section: TestNode, status: string) =>
      findAll(section, (node) => node.className.includes("outcome-chip") && node.getAttribute("data-status") === status)[0];
    const rowStatuses = (section: TestNode) =>
      findAll(section, (node) => node.tagName === "TR" && node.getAttribute("data-status") !== null).map((row) => row.getAttribute("data-status"));

    await chip(sectionA, "not_checked").click();
    expect(body(sectionA).hidden).toBe(false);
    expect(rowStatuses(sectionA)).toEqual(["not_checked"]);
    expect(chip(sectionA, "not_checked").getAttribute("aria-pressed")).toBe("true");
    expect(sectionB.hidden).toBe(false);
    expect(body(sectionB).hidden).toBe(true);
    expect(rowStatuses(sectionB)).toEqual([]);
    expect(chip(sectionB, "not_checked").getAttribute("aria-pressed")).toBe("false");
    expect(summaryFilter(harness, "not_checked").getAttribute("aria-pressed")).toBe("false");

    await chip(sectionA, "fail").click();
    expect(rowStatuses(sectionA)).toEqual(["fail"]);
    expect(chip(sectionA, "not_checked").getAttribute("aria-pressed")).toBe("false");
    expect(chip(sectionA, "fail").getAttribute("aria-pressed")).toBe("true");

    await chip(sectionA, "fail").click();
    expect(chip(sectionA, "fail").getAttribute("aria-pressed")).toBe("false");
    expect(body(sectionA).hidden).toBe(true);
    expect(rowStatuses(sectionA)).toEqual(["pass", "fail", "not_checked"]);

    await findByClass(sectionB, "result-group-toggle")[0].click();
    await chip(sectionB, "pass").click();
    expect(rowStatuses(sectionB)).toEqual(["pass"]);
    await chip(sectionB, "pass").click();
    expect(body(sectionB).hidden).toBe(false);
    expect(rowStatuses(sectionB)).toEqual(["not_checked", "pass"]);
    expect(body(sectionA).hidden).toBe(true);
  });

  it("explains non-final results in the rows, including overlap, coverage and unimplemented rules", async () => {
    const harness = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    await harness.audit(exampleStatusReport());

    await summaryFilter(harness, "not_checked").click();
    await showAllRows(harness);
    for (const id of [
      "ts119612.service.1.1.history.structure",
      "ts119612.signature.algorithm_policy",
      "ts119612.signature.certificate_path",
      "ts119612.signature.revocation",
      "signature.signer_trust",
      "ts119612.signature.signer_trust",
      "ts119612.coverage.complete",
    ]) {
      const text = elementText(rowFor(harness, id));
      expect(text).toContain("What the rule tests");
      expect(text).toContain("Why this result");
      expect(text).toContain("Action or evidence needed");
      expect(text).toContain("Source");
      expect(text).toContain("Implementation");
    }

    expect(elementText(rowFor(harness, "ts119612.service.1.1.history.structure"))).toContain("Adding an empty ServiceHistory does not resolve this");
    expect(elementText(rowFor(harness, "ts119612.signature.algorithm_policy"))).toContain("Rule not implemented by the Inspector");
    expect(elementText(rowFor(harness, "signature.signer_trust"))).toContain("It overlaps the TS 119 612-specific");
    expect(elementText(rowFor(harness, "ts119612.signature.signer_trust"))).toContain("This check overlaps generic signature.signer_trust");
    expect(elementText(rowFor(harness, "ts119612.coverage.complete"))).toContain("Family counts are not additional check records");
    expect(elementText(rowFor(harness, "ts119612.coverage.complete"))).toContain("45 partial");
    expect(elementText(rowFor(harness, "ts119612.signature.revocation"))).toContain("not the same as 'not revoked'");
    const signerEvidence = findByClass(rowFor(harness, "signature.signer_trust"), "check-evidence")[0] as TestNode & { open?: boolean };
    signerEvidence.open = true;
    await signerEvidence.dispatch("toggle");
    expect(elementText(rowFor(harness, "signature.signer_trust"))).toContain('"signer": "embedded-only"');

    await summaryFilter(harness, "inconclusive").click();
    expect(elementText(rowFor(harness, "ts119612.service.1.1.certificate_role"))).toContain("Rule not implemented by the Inspector");
    await summaryFilter(harness, "not_applicable").click();
    expect(elementText(rowFor(harness, "ts119612.scheme.distribution_points"))).toContain("Optional data need not be added");
  });

  it("keeps unknown future statuses visible and machine statuses intact", async () => {
    const harness = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    const report = artifactWithChecks([...exampleCheckSet(), unsupportedCheck, unknownStatusCheck]);
    await harness.audit(report);

    expect(metric(summaryFilter(harness, "unsupported"))).toBe("1");
    expect(metric(summaryFilter(harness, "superseded"))).toBe("1");
    expect(metric(summaryFilter(harness, "__unresolved"))).toBe("34");
    expect(elementText(harness.el("summary"))).toContain("Unrecognised statuses: Superseded.");

    await summaryFilter(harness, "superseded").click();
    const unknownRow = rowFor(harness, "future.status");
    expect(unknownRow.getAttribute("data-status")).toBe("superseded");
    expect(findByClass(unknownRow, "check-status")[0].textContent).toBe("superseded");
    expect(elementText(unknownRow)).toContain("does not recognise this status");
    await summaryFilter(harness, "unsupported").click();
    expect(elementText(rowFor(harness, "future.feature"))).toContain("Rule not implemented by the Inspector");

    await harness.el("json-tab").click();
    await harness.flush();
    const machine = JSON.parse(harness.el("json-result").textContent) as { ts119612: { checks: CheckResult[] } };
    expect(machine.ts119612.checks.map((check) => check.status)).toContain("superseded");
    expect(machine.ts119612.checks.find((check) => check.id === "future.feature")?.status).toBe("unsupported");
  });

  it("renders zero findings and a failed fetch without inventing passes", async () => {
    const empty = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    await empty.audit(reportWithGroups([{ checks: [] }]));
    expect(elementText(empty.el("summary"))).toContain("0");
    expect(empty.el("findings-result").textContent).toBe("The response did not contain individual findings.");
    expect(elementText(empty.el("filter-status"))).toContain("Showing all 0 check records");

    const failed = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    const failingFetch = artifactWithChecks([], {
      fetch: { attempted: true, ok: false, finalUrl: "https://example.test/unreachable.xml", error: "connection refused" },
    });
    await failed.audit({ results: [failingFetch] });
    expect(metric(summaryFilter(failed, "fail"))).toBe("1");
    const fetchRow = rowFor(failed, "fetch.url");
    expect(elementText(fetchRow)).toContain("Fetch failed");
    expect(rowsWithStatus(failed, "pass")).toHaveLength(0);
  });

  it("counts mixed-standard checks from one group and filters all of them", async () => {
    const harness = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    const report = {
      results: [
        artifactWithChecks(
          [{ id: "ts119612.fail.1", category: "structure", status: "fail", severity: "error", message: "xml fail" }],
          {
            ts119602Checks: [{ id: "ts119602.fail.1", category: "schema", status: "fail", severity: "error", message: "json fail" }],
            eudiRiChecks: [{ id: "eudi_ri.not_checked.1", category: "profile", status: "not_checked", severity: "info", message: "profile missing" }],
            weBuildChecks: [{ id: "we_build.not_applicable.1", category: "profile", status: "not_applicable", severity: "info", message: "not an index" }],
          },
        ),
      ],
    };
    await harness.audit(report);

    expect(metric(summaryFilter(harness, "fail"))).toBe("2");
    expect(metric(summaryFilter(harness, "not_checked"))).toBe("1");
    expect(metric(summaryFilter(harness, "not_applicable"))).toBe("1");
    expect(metric(summaryFilter(harness, "__unresolved"))).toBe("1");
    expect(findByClass(harness.el("findings-result"), "result-group")).toHaveLength(1);

    await summaryFilter(harness, "fail").click();
    expect(rowsWithStatus(harness, "fail").every((row) => row.hidden === false)).toBe(true);
    expect(rowsWithStatus(harness, "not_checked").every((row) => row.hidden === true)).toBe(true);
  });
});

describe("audit UI report provenance", () => {
  it("links schema bundles at the build revision and the application profile at its pinned revision", async () => {
    const standards = await loadAppliedStandardsProvenance();
    const provenanceFor = (revision: string | null) =>
      createAuditProvenance({ tool: createBuildInfo({ version: "0.0.0-test", embeddedRevision: revision }), assessmentTime: "2026-12-03T00:00:00.000Z", standards });
    const checks: CheckResult[] = [{ id: "a.pass.1", category: "profile", status: "pass", severity: "info", message: "pass" }];
    const links = (harness: AuditHarness) =>
      findAll(harness.el("provenance"), (node) => node.tagName === "A").map((link) => [link.textContent, (link as TestNode & { href: string }).href]);
    const profileLink = ["aptitude-pr135-1941b7f", "https://github.com/APTITUDE-Consortium/wp2-trust-specifications/tree/1941b7f7bae424ca99fb7365ab771ef8eff367f7"];

    const pinned = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    await pinned.audit({ ...reportWithGroups([{ checks }]), provenance: provenanceFor("0322a304ccfd3724c04c11b5843b2a2f3aa54796") });
    expect(links(pinned)).toEqual([
      ["ETSI TS 119 612 2.4.1", `${repositoryUrl}/tree/0322a304ccfd3724c04c11b5843b2a2f3aa54796/schemas/etsi-ts-119-612/v2.4.1`],
      ["ETSI TS 119 602 1.1.1", `${repositoryUrl}/tree/0322a304ccfd3724c04c11b5843b2a2f3aa54796/schemas/etsi-ts-119-602/v1.1.1`],
      profileLink,
    ]);
    const pinnedText = elementText(pinned.el("provenance"));
    expect(pinnedText).not.toContain("SHA-256");
    expect(pinnedText).toContain("open draft, applied only when selected");
    expect(pinnedText).not.toContain("at source revision");

    const unpinned = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    await unpinned.audit({ ...reportWithGroups([{ checks }]), provenance: provenanceFor(null) });
    expect(links(unpinned)).toEqual([profileLink]);
    expect(elementText(unpinned.el("provenance"))).toContain("ETSI TS 119 612 2.4.1");
    expect(elementText(unpinned.el("provenance"))).toContain("no build revision, so no link to the pinned schemas");
  });

  it("shows the build revision alone, and explains only a missing one", async () => {
    const standards = await loadAppliedStandardsProvenance();
    const checks: CheckResult[] = [{ id: "a.pass.1", category: "profile", status: "pass", severity: "info", message: "pass" }];
    for (const [tool, expected] of [
      [createBuildInfo({ version: "0.0.0-test", env: { BUILD_REVISION: "4d45f7bb5b19e9479131ca251eb3b5317107562f" } }), "4d45f7bb5b19e9479131ca251eb3b5317107562f"],
      [createBuildInfo({ version: "0.0.0-test" }), "not available (no embedded or configured build revision)"],
    ] as const) {
      const harness = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
      await harness.audit({ ...reportWithGroups([{ checks }]), provenance: createAuditProvenance({ tool, assessmentTime: "2026-12-03T00:00:00.000Z", standards }) });
      const row = findByClass(harness.el("provenance"), "provenance-row").find((item) => item.children[0].textContent === "Build revision");
      expect(row?.children[1].textContent).toBe(expected);
    }
  });
});

describe("audit UI saved runs", () => {
  const checks: CheckResult[] = [{ id: "a.fail.1", category: "structure", status: "fail", severity: "error", message: "fail a1" }];
  const historyRows = (harness: AuditHarness) => findAll(harness.el("run-history"), (node) => node.tagName === "TR" && node.children[0]?.tagName === "TD");

  it("saves each audit as a run, moves to its link and lists the source's history", async () => {
    const harness = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    await harness.audit(reportWithGroups([{ checks }]));
    const [created] = harness.runRequests;
    expect(created).toMatchObject({ method: "POST", url: "/api/v1/runs", body: { target: "lotl", url: "https://example.test/lotl.json", options: { fetch: true, concurrency: 4 } } });
    const run = harness.runs[0];
    expect(harness.pushedPaths).toEqual([`/runs/${run.id}`]);
    expect(harness.el("result").hidden).toBe(false);
    expect(elementText(harness.el("run-meta"))).toContain("https://example.test/lotl.json");
    expect(rowsWithStatus(harness, "fail")).toHaveLength(1);
    expect(historyRows(harness)).toHaveLength(1);
    expect(elementText(harness.el("run-history"))).toContain("(this run)");

    await harness.el("copy-run-link").click();
    expect(harness.clipboardText).toBe(`http://harness.test/runs/${run.id}`);

    harness.nextContentSha256 = "b".repeat(64);
    await harness.el("rerun").click();
    await harness.flush();
    const rerun = harness.runRequests.find((request) => request.url.endsWith("/rerun"));
    expect(rerun?.url).toBe(`/api/v1/runs/${run.id}/rerun`);
    expect(harness.pushedPaths).toEqual([`/runs/${run.id}`, `/runs/${harness.runs[1].id}`]);
    const rows = historyRows(harness);
    expect(rows).toHaveLength(2);
    expect(elementText(rows[0])).toContain("(this run)");
    expect(elementText(rows[0])).toContain("changed");
    expect(findAll(rows[1], (node) => node.tagName === "A")[0]).toMatchObject({ href: `/runs/${run.id}` });
  });

  it("sends pasted content and links the stored upload", async () => {
    const harness = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    harness.el("artifact-tab").setAttribute("data-panel", "artifact");
    await harness.el("artifact-tab").click();
    harness.el("artifact-content").value = "<TrustServiceStatusList/>";
    await harness.audit(artifactWithChecks(checks));
    expect(harness.runRequests[0].body).toMatchObject({ target: "artifact", content: "<TrustServiceStatusList/>" });
    const run = harness.runs[0];
    const download = findAll(harness.el("run-meta"), (node) => node.tagName === "A")[0];
    expect(download).toMatchObject({ textContent: "Download uploaded file", href: `/api/v1/runs/${run.id}/content` });
    expect(elementText(harness.el("run-meta"))).toContain("pasted content");
  });

  it("opens a run link without running the audit again", async () => {
    const seed = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport });
    await seed.audit(reportWithGroups([{ checks }]));
    const run = seed.runs[0];

    const harness = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport, path: `/runs/${run.id}`, savedRuns: [run] });
    await harness.flush();
    expect(harness.runRequests.map((request) => `${request.method} ${request.url}`)).toEqual([
      `GET /api/v1/runs/${run.id}`,
      `GET /api/v1/runs/${run.id}/history`,
    ]);
    expect(harness.pushedPaths).toEqual([]);
    expect(harness.el("result").hidden).toBe(false);
    expect(rowsWithStatus(harness, "fail")).toHaveLength(1);
  });

  it("explains an unknown run link instead of showing an empty result", async () => {
    const harness = new AuditHarness(auditUiScript, { fakeImport: fakeShikiImport, path: "/runs/AAAAAAAAAAAAAAAAAAAAAA" });
    await harness.flush();
    expect(harness.el("result").hidden).toBe(true);
    expect(harness.el("form-alert").hidden).toBe(false);
    expect(harness.el("form-alert-title").textContent).toBe("Run not found");
    expect(harness.el("form-alert-body").textContent).toContain("does not match a saved run");
  });
});
