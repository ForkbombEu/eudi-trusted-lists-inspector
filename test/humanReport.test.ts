import { describe, expect, it } from "vitest";
import { describeCheck, humanizeText } from "../src/report/checkCatalogue.js";
import { buildExportModel } from "../src/report/exportModel.js";
import type { ExportCheck } from "../src/report/exportModel.js";
import { buildHumanReport } from "../src/report/humanReport.js";
import type { HumanReport } from "../src/report/humanReport.js";
import type { CheckResult } from "../src/types.js";
import { exportReport } from "./exportFixtures.js";
import { modelChecks } from "./humanContract.js";

/** Every record placed in an inventory row of the plan, with the row it is in. */
function placements(report: HumanReport): Array<{ entry: ExportCheck; status: string; object: string }> {
  return [
    ...report.objects.flatMap((object) => [
      ...object.inventory.flatMap((section) => section.rows.flatMap((row) => row.entries.map((entry) => ({ entry, status: row.status, object: object.key })))),
      ...object.details.results.flatMap((block) => block.inventory.flatMap((row) => row.entries.map((entry) => ({ entry, status: row.status, object: object.key })))),
    ]),
    ...report.readiness.flatMap((table) => table.rows.map(({ row }) => ({ entry: row.entries[0], status: row.status, object: table.key }))),
  ];
}

describe("human report plan", () => {
  it("places every record of every scope in exactly one row, with its status, list and multiplicity", async () => {
    const report = await exportReport({ includeFailedFetch: true, capturedExamples: true });
    const scopes = [
      buildExportModel({ report }, { kind: "full" }),
      buildExportModel({ report }, { kind: "list", resultId: report.results[1].id }),
      buildExportModel({ report }, { kind: "list", resultId: report.lotlAssessment!.id }),
      buildExportModel({ report }, { kind: "list", resultId: report.results.at(-1)!.id }),
      buildExportModel({ result: report.results[0] }, { kind: "artifact" }),
      buildExportModel({ report: await exportReport({ empty: true }) }, { kind: "full" }),
    ];
    for (const model of scopes) {
      const plan = buildHumanReport(model);
      const placed = placements(plan);
      const records = modelChecks(model);
      // Every record exactly once, by identity, not by printed ID.
      expect(placed.length).toBe(records.length);
      expect(new Set(placed.map(({ entry }) => entry)).size).toBe(records.length);
      for (const record of records) expect(placed.filter(({ entry }) => entry === record)).toHaveLength(1);
      for (const { entry, status } of placed) expect(entry.check.status).toBe(status);
      // Each object's rows hold exactly that list's records, and the counts reconcile.
      model.artifacts.forEach((artifact, index) => {
        const object = plan.objects[index];
        const rows = object.inventory.flatMap((section) => section.rows);
        expect(rows.flatMap((row) => row.entries)).toEqual(expect.arrayContaining(artifact.checks));
        expect(rows.reduce((total, row) => total + row.entries.length, 0)).toBe(artifact.counts.total);
        for (const row of rows) expect(row.multiplicity).toMatch(new RegExp(`^${row.entries.length} `));
        // Findings are exactly the failed, warning and unresolved records.
        const attention = artifact.checks.filter(({ check }) => !["pass", "not_applicable"].includes(check.status));
        expect(object.findings.reduce((total, finding) => total + finding.entries.length, 0)).toBe(attention.length);
      });
      const summed = plan.objects.reduce((total, object) => total + object.counts.total, 0) + plan.readiness.reduce((total, table) => total + table.rows.length, 0);
      expect(summed).toBe(model.counts.total);
    }
  });

  it("keeps distinct checks with the same message distinct and names them from the rule, not the ID", () => {
    const record = (id: string): ExportCheck => {
      const check: CheckResult = { id, category: "fcaf", status: "pass", severity: "info", message: "Scenario is ready." };
      return { check, explanation: { whatItTests: "", why: "", action: "", source: "", implementationStatus: "implemented", implementationNote: "", axes: [] }, explained: false };
    };
    const titles = ["fcaf.aki_positive_match_possible", "fcaf.aki_no_match_possible", "fcaf.etsi_tl_positive_match_possible"].map((id) => describeCheck(record(id).check).title);
    expect(titles).toEqual(["Matching authority key identifier", "Non-matching authority key identifier", "Certificate matching a trusted-list entry"]);

    // A new, unknown rule family gets a title from its recorded message and no invented clause.
    const unknown = describeCheck({ id: "zz_future.registry.7.binding_window", category: "profile", message: "The registry binding window closed before the list was issued. A later issue is required." });
    expect(unknown.title).toBe("The registry binding window closed before the list was issued");
    expect(unknown.basis).toBeUndefined();
    expect(unknown.title).not.toContain("zz_future");
    // A TS 119 612 prefix alone does not make a standard citation.
    expect(describeCheck({ id: "ts119612.made_up.rule", category: "profile", message: "A new check." }).basis).toBeUndefined();
    // A recorded check, by contrast, cites the clause the standards metadata records for it.
    expect(describeCheck({ id: "ts119612.tsp.3.trade_name", category: "services", message: "" }).basis?.label).toBe("ETSI TS 119 612 V2.4.1, clause 5.4.2");

    // Inspector identifiers inside recorded text become titles; URLs stay exact.
    expect(humanizeText("Overlaps ts119612.signature.signer_trust; see https://example.test/a_b/ts119612.x?y=z_w#frag.")).toBe(
      "Overlaps “Signer authorisation for trusted lists”; see https://example.test/a_b/ts119612.x?y=z_w#frag.",
    );
  });

  it("presents the user's examples readably: certificate role, FCAF readiness and affected services", async () => {
    const report = await exportReport({ capturedExamples: true });
    const plan = buildHumanReport(buildExportModel({ report }, { kind: "full" }));

    const list = plan.objects.find((object) => object.url === "https://tl-api.dev.idunion.info/api/v1/DblnEVuf/etsi/tl.xml")!;
    expect(list.heading.startsWith("List 2 · ")).toBe(true);
    const role = list.findings.find((finding) => finding.title === "Certificate suitability for the listed service")!;
    expect(role.statusLabel).toBe("Inconclusive");
    // Provider 5 has no recorded name; provider 6 is named from the list's own TSPName value.
    expect(role.affected).toEqual(["Provider 5 · service 1 (EAA/Q)", "Provider 6 “Digidentity B.V. (Spade)” · service 1 (EAA/Q)"]);
    expect(role.limitation).toContain("not a certificate-validity failure");
    expect(role.missing).toContain("no locally asserted certificate-purpose rule");
    expect(role.records.map((record) => record.text).join(" ")).toContain("CN=wall.infocamere.it, O=InfoCamere, C=IT");
    // The clause comes from the repository's TS 119 612 requirement metadata for service digital identities.
    expect(role.basis?.label).toBe("ETSI TS 119 612 V2.4.1, clause 5.5.3");

    // List 9 keeps its number from the inspection.
    expect(plan.objects.some((object) => object.heading === "List 9 · EU:EN_WEBUILD - SCA attestation issuers" && object.url === "https://tl-api.dev.idunion.info/api/v1/TwJYLuh0/etsi/tl.xml")).toBe(true);

    const fcaf = plan.readiness.find((table) => table.title.includes("FCAF"))!;
    expect(fcaf.rows.map((row) => [row.row.title, row.result])).toEqual([
      ["Matching authority key identifier", "Ready"],
      ["Non-matching authority key identifier", "Ready"],
      ["Certificate matching a trusted-list entry", "Ready"],
      ["Certificate not matching a trusted-list entry", "Ready"],
      ["Unreachable trusted list", "Ready"],
      ["Invalid trusted-list signature", "Ready"],
      ["Following a List of Trusted Lists pointer", "Ready"],
      ["Relying-party certificate chain to an Access CA", "Not assessed"],
    ]);
    expect(fcaf.rows.at(-1)!.needed).toBe("Supply an RPAC/WRPAC chain to assess chaining to an Access CA.");
    expect(fcaf.intro.join(" ")).toContain("They do not show that the scenario was executed");
    // FCAF readiness is run-level, never a main problem or a list finding.
    expect(plan.problems.items.some((problem) => problem.title.includes("authority key identifier"))).toBe(false);
  });

  it("links the run only when one is given, and never prints the build revision or hashes", async () => {
    const report = await exportReport();
    const model = buildExportModel({ report }, { kind: "full" });
    const run = { id: "lSIKuofXoz-LwfJL77vmBw", url: "https://inspector.example/runs/lSIKuofXoz-LwfJL77vmBw" };
    expect(buildHumanReport(model, { run }).run).toEqual(run);
    const stateless = buildHumanReport(model);
    expect(stateless.run).toBeUndefined();
    expect(stateless.runNote).toContain("No saved run is associated with this export");
    expect(stateless.assessed).toBe("02 Dec 2026, 12:00 UTC");
    expect(stateless.software).toBe("Trust Inspector 0.0.0-test");
    expect(JSON.stringify(stateless.facts)).not.toContain("d".repeat(40));
  });
});
