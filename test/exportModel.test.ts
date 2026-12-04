import { describe, expect, it } from "vitest";
import { buildExportModel, countFindings, exportFileName, renderExportMarkdown, toJsonExportDocument } from "../src/report/exportModel.js";
import { exportReport } from "./exportFixtures.js";

describe("shared export view model", () => {
  it("builds a full scope with index, every child, failed fetches and matching hashes", async () => {
    const report = await exportReport({ includeFailedFetch: true });
    const model = buildExportModel({ report }, { kind: "full" });

    expect(model.scope.kind).toBe("full");
    expect(model.artifacts.map((artifact) => artifact.role)).toEqual(["index", "child", "child", "child", "child"]);
    expect(model.artifacts.map((artifact) => artifact.id)).toEqual([
      report.lotlAssessment!.id,
      ...report.results.map((result) => result.id),
    ]);
    expect(model.artifacts.at(-1)?.fetch).toMatchObject({ ok: false, status: 503 });
    expect(model.artifacts.at(-1)?.checks[0]).toMatchObject({ check: { id: "fetch.url", status: "fail" } });
    expect(model.artifacts.flatMap((artifact) => artifact.inputSha256)).toEqual(
      model.artifacts.map((artifact) => artifact.fetch.sha256),
    );
    expect(model.counts.total).toBe(model.artifacts.reduce((total, artifact) => total + artifact.counts.total, 0));
    expect(model.counts.unresolved).toBe(
      model.artifacts.reduce((total, artifact) => total + artifact.counts.unresolved, 0),
    );
    expect(model.counts.notApplicable).toBeGreaterThan(0);
    expect(model.counts.statuses.some((status) => status.status === "not_checked")).toBe(true);
    expect(model.counts.unresolvedDefinition).toContain("excludes Not applicable");
    expect(model.standards.length).toBeGreaterThan(0);
    expect(model.standards[0].schemas[0].sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(model.assessmentTime).toBe("2026-12-02T12:00:00.000Z");
    expect(model.tool.revision).toBe("d".repeat(40));
  });

  it("keeps a per-list scope to one child and parent context without sibling trust", async () => {
    const report = await exportReport();
    const full = buildExportModel({ report }, { kind: "full" });
    const selectedId = report.results[0].id;
    const single = buildExportModel({ report }, { kind: "list", resultId: selectedId });
    const fullArtifact = full.artifacts.find((artifact) => artifact.id === selectedId)!;

    expect(single.scope.kind).toBe("list");
    expect(single.scope.resultIds).toEqual([selectedId]);
    expect(single.artifacts).toHaveLength(1);
    expect(single.artifacts[0].checks.map((entry) => entry.check.id)).toEqual(
      fullArtifact.checks.map((entry) => entry.check.id),
    );
    expect(single.artifacts[0].counts).toEqual(fullArtifact.counts);
    expect(single.artifacts[0].inputSha256).toBe(fullArtifact.inputSha256);
    expect(single.artifacts[0].verdicts).toEqual(fullArtifact.verdicts);
    expect(single.parentContext?.index?.id).toBe(report.lotlAssessment!.id);
    expect(single.parentContext?.trustScope).toContain("not inherited");
    expect(single.artifacts.some((artifact) => report.results.slice(1).some((sibling) => sibling.id === artifact.id))).toBe(false);

    const json = toJsonExportDocument(single, { report }) as Record<string, unknown>;
    expect(json).not.toHaveProperty("report");
    expect(json).toHaveProperty("result");
    expect((json.result as { id: string }).id).toBe(selectedId);
    expect(JSON.stringify(json)).not.toContain(report.results[1].id);

    const second = buildExportModel({ report }, { kind: "list", resultId: report.results[1].id });
    expect(second.artifacts[0].axisBlocks).toEqual([]);
    expect(second.axes).toEqual([]);
    expect(JSON.stringify(toJsonExportDocument(second, { report }))).not.toContain(report.results[0].id);
  });

  it("supports the index/root and standalone artifact scopes", async () => {
    const report = await exportReport();
    const index = buildExportModel({ report }, { kind: "list", resultId: report.lotlAssessment!.id });
    expect(index.scope.role).toBe("index");
    expect(index.artifacts[0].id).toBe(report.lotlAssessment!.id);
    expect(index.parentContext?.index).toBeUndefined();

    const artifact = buildExportModel({ result: report.results[0] }, { kind: "artifact" });
    expect(artifact.scope.kind).toBe("artifact");
    expect(artifact.scope.role).toBe("standalone");
    expect(artifact.parentContext).toBeUndefined();
    expect(artifact.artifacts[0].source).toBe(report.results[0].source);
  });

  it("preserves the complete scoped JSON payload", async () => {
    const report = await exportReport({ includeFailedFetch: true });
    const full = buildExportModel({ report }, { kind: "full" });
    const fullJson = toJsonExportDocument(full, { report }) as { report: unknown; export: { counts: unknown } };
    expect(fullJson.report).toEqual(report);
    expect(fullJson.export.counts).toEqual(full.counts);

    const artifact = buildExportModel({ result: report.results[0] }, { kind: "artifact" });
    const artifactJson = toJsonExportDocument(artifact, { result: report.results[0] }) as { result: unknown };
    expect(artifactJson.result).toEqual(report.results[0]);
  });

  it("renders the complete Markdown inventory, explanations and evidence appendix", async () => {
    const report = await exportReport({ includeFailedFetch: true });
    const model = buildExportModel({ report }, { kind: "full" });
    const markdown = renderExportMarkdown(model);
    const checks = model.artifacts.flatMap((artifact) => artifact.checks);
    const firstCheck = checks[0].check.id;
    const lastCheck = checks.at(-1)!.check.id;

    expect(markdown).toContain(`**${firstCheck}**`);
    expect(markdown).toContain(`**${lastCheck}**`);
    expect(markdown).toContain("Tests:");
    expect(markdown).toContain("Action or evidence needed:");
    expect(markdown).toContain("Not applicable (separate completed decision)");
    expect(markdown).toContain("Unresolved aggregate");
    expect(markdown).toContain("Evidence appendix");
    expect(markdown).toContain("JSON only; not reproduced here");
    expect(markdown).toContain("Non-rendered raw material");
    expect(markdown).toContain("No source is fetched");
    expect(markdown).toContain("Failed fetch list");
    expect(markdown).not.toContain("<img src=x onerror=alert(1)>");
    expect(markdown).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(markdown).toContain("Ελληνικά ονόματα");
    expect(markdown).toContain("Национальный орган");
    expect(markdown).toContain("https://example.test/lists/very-long-path-segment-");
  });

  it("explains only unresolved and not-applicable rows, never a pass or a failure", async () => {
    const report = await exportReport();
    const history = (status: "pass" | "fail" | "not_checked", service: number) => ({
      id: `ts119612.service.${service}.1.history.structure`,
      category: "services" as const,
      status,
      severity: status === "fail" ? ("error" as const) : ("info" as const),
      message: `ServiceHistory check recorded as ${status}.`,
    });
    report.results[0].ts119612.checks.push(history("pass", 7), history("fail", 8), history("not_checked", 9));
    const model = buildExportModel({ report }, { kind: "list", resultId: report.results[0].id });
    const markdown = renderExportMarkdown(model);
    const block = (service: number) => {
      const start = markdown.indexOf(`**ts119612.service.${service}.1.history.structure**`);
      const next = markdown.indexOf("\n- **", start + 1);
      return markdown.slice(start, next === -1 ? undefined : next);
    };

    expect(block(7)).not.toContain("Why:");
    expect(block(8)).not.toContain("Why:");
    expect(block(9)).toContain("Why: No ServiceHistory");
  });

  it("keeps the APTITUDE pilot result as a separate axis with the bootstrap assumption", async () => {
    const report = await exportReport();
    const model = buildExportModel({ report }, { kind: "full" });
    expect(model.axes.map((axis) => axis.axis)).toEqual(["profile", "trust-context", "ts119615", "runtime"]);
    expect(model.axes[0].status).toBe("PROCESS_PASSED");
    expect(model.axes.map((axis) => axis.status)).toEqual(["PROCESS_PASSED", "PROCESS_PASSED", "warn", "refused"]);
    expect(model.axes[0].statement).toContain("not an official EU qualification");
    expect(model.axes[0].statement).toContain("pilot");
    // The export carries pilot results as axis blocks and verdicts, never the raw pilot assessment.
    expect(model.artifacts.some((item) => "aptitudeProfile" in item)).toBe(false);
    const first = model.artifacts.find((item) => item.id === report.results[0].id)!;
    expect(first.axisBlocks).toHaveLength(4);
    expect(first.axisBlocks[0].details.map((detail) => detail.label)).toContain("Bootstrap assumption");
    expect(first.axisBlocks[0].details.find((detail) => detail.label === "Bootstrap assumption")?.value).toContain("independently authenticated false");
    expect(first.verdicts.aptitudeProfile).toMatchObject({ status: "PROCESS_PASSED" });
    expect(first.axisBlocks.map((block) => block.axis)).toEqual(["profile", "trust-context", "ts119615", "runtime"]);
    const trustContext = first.axisBlocks.find((block) => block.axis === "trust-context")!;
    expect(trustContext.details.find((detail) => detail.label === "Bootstrap assumption")?.value).toContain("OJA authenticated false");
    expect(trustContext.details.map((detail) => detail.label)).toContain("runtimeAcceptance");
    expect(trustContext.details.find((detail) => detail.label === "Path result")?.value).toContain("not_checked");
    const coverage = first.axisBlocks.find((block) => block.axis === "ts119615")!;
    expect(coverage.details.find((detail) => detail.label === "Authentication")?.value).toContain("warn");
    expect(coverage.details.find((detail) => detail.label === "Runtime acceptance")?.value).toContain("fail");
    expect(coverage.details.find((detail) => detail.label === "Pilot authority")?.value).toContain("never institutional EU authority");
    const runtimeBlock = first.axisBlocks.find((block) => block.axis === "runtime")!;
    expect(runtimeBlock.details.find((detail) => detail.label === "Authentication preserved")?.value).toContain("caller_supplied");
    expect(runtimeBlock.details.find((detail) => detail.label === "Authentication preserved")?.value).toContain("independently observed false");
    expect(runtimeBlock.details.find((detail) => detail.label === "Specification ambiguities")?.value).toContain("FUTURE_LIST_PRECEDENCE");
    const markdown = renderExportMarkdown(model);
    expect(markdown).toContain("APTITUDE PR #135 pilot profile — separate result axis");
    expect(markdown).toContain("not an official EU qualification");
    expect(markdown).toContain("Result axis profile");
    expect(markdown).toContain("APTITUDE scoped trust context — separate result axis");
    expect(markdown).toContain("ETSI TS 119 615 V1.4.1 consumption coverage — separate result axis");
    expect(markdown).toContain("APTITUDE runtime freshness and rollback — separate result axis");
  });

  it("retains TS 119 602 alternative-binding and reference-profile material", async () => {
    const report = await exportReport();
    const model = buildExportModel({ report }, { kind: "full" });
    const alternative = model.artifacts.find((artifact) => artifact.id === report.results[2].id)!;
    expect(alternative.classification.binding).toBe("ts119612_alternative_xml");
    expect(alternative.checks.some((entry) => entry.check.id.startsWith("ts119602."))).toBe(true);
    expect(alternative.verdicts.referenceProfiles.map((profile) => profile.id)).toEqual(["eudiRiTs119612", "weBuildTs119612"]);
  });

  it("handles an empty result and preserves deterministic safe filenames", async () => {
    const empty = await exportReport({ empty: true });
    const model = buildExportModel({ report: empty }, { kind: "full" });
    expect(model.artifacts).toEqual([]);
    expect(model.counts.total).toBe(0);
    expect(model.counts.unresolved).toBe(0);
    expect(renderExportMarkdown(model)).toContain("No artifacts were recorded in this scope.");
    const pdfName = exportFileName(model, "pdf");
    expect(pdfName).toMatch(/^we-build-tl-audit_full-analysis_[a-z0-9-]+_2026-12-02t12-00-00z\.pdf$/);

    const report = await exportReport();
    const child = buildExportModel({ report }, { kind: "list", resultId: report.results[0].id });
    const name = exportFileName(child, "markdown");
    expect(name).toMatch(/^we-build-tl-audit_list-child_[a-z0-9-]+_2026-12-02t12-00-00z\.md$/);
    expect(name).not.toMatch(/[^a-z0-9._-]/);
    expect(exportFileName(child, "json")).toBe(name.replace(/\.md$/, ".json"));

    report.results[0].extracted = { ...report.results[0].extracted, schemeName: ["Bundesnetzagentur fuer Elektrizitaet, Gas, Telekommunikation, Post und Eisenbahnen"] };
    const long = buildExportModel({ report }, { kind: "list", resultId: report.results[0].id });
    expect(long.fileStem.length).toBeLessThanOrEqual(110);
    expect(long.fileStem).toMatch(/^we-build-tl-audit_list-child_bundesnetzagentur-[a-z0-9-]+_2026-12-02t12-00-00z$/);
  });

  it("names a selected child by its own observed scheme name, never its parent's", async () => {
    const report = await exportReport({ includeFailedFetch: true });
    report.lotl.schemeName = "EU:WP4 List of Trusted Lists";
    const [eaa, qeaa] = report.results;
    eaa.declared = { ...eaa.declared, schemeOperatorName: undefined, schemeTerritory: undefined };
    eaa.extracted = { ...eaa.extracted, schemeName: ["SE:EN_NXD Foundation - EAA Providers", "SE:EN_NXD Foundation - EAA Providers"], schemeOperatorName: ["NXD Foundation"], schemeTerritory: "SE" };

    const child = buildExportModel({ report }, { kind: "list", resultId: eaa.id });
    expect(child.scope.identity).toMatchObject({ name: "SE:EN_NXD Foundation - EAA Providers", basis: "observed_scheme_name" });
    expect(child.scope.identity.basisLabel).toContain("not an authenticated identity");
    expect(child.scope.title).toBe("List assessment (pointed list) — SE:EN_NXD Foundation - EAA Providers");
    expect(child.fileStem).toMatch(/^we-build-tl-audit_list-child_se-en-nxd-foundation-eaa-providers-artifact-001-alpha_/);
    expect(child.artifacts[0].identity).toEqual(child.scope.identity);
    // The observed name is not promoted into the declared pointer identity, and the selection is unchanged.
    expect(child.artifacts[0].declared.schemeOperatorName).toBeUndefined();
    expect(child.scope.resultId).toBe(eaa.id);
    expect(child.parentContext?.lotl.schemeName).toBe("EU:WP4 List of Trusted Lists");
    const markdown = renderExportMarkdown(child);
    expect(markdown).toContain("# WE BUILD Trusted List Audit — List assessment (pointed list) — SE:EN_NXD Foundation - EAA Providers");
    expect(markdown).toContain("- Run input (parent LoTL): https://example.test/lotl.json");

    // Two lists of one operator without an observed scheme name stay distinguishable by their sources.
    for (const result of [eaa, qeaa]) {
      result.extracted = { ...result.extracted, schemeName: undefined, schemeOperatorName: ["NXD Foundation"] };
    }
    const eaaByOperator = buildExportModel({ report }, { kind: "list", resultId: eaa.id }).scope.identity;
    const qeaaByOperator = buildExportModel({ report }, { kind: "list", resultId: qeaa.id }).scope.identity;
    expect(eaaByOperator).toMatchObject({ name: `NXD Foundation (${eaa.source})`, basis: "observed_scheme_operator" });
    expect(qeaaByOperator.name).toBe(`NXD Foundation (${qeaa.source})`);
    expect(eaaByOperator.name).not.toBe(qeaaByOperator.name);

    // A territory alone never names a list, and neither does the parent.
    eaa.extracted = { ...eaa.extracted, schemeName: ["SE"], schemeOperatorName: [] };
    eaa.declared = { ...eaa.declared, schemeTerritory: "SE" };
    const territoryOnly = buildExportModel({ report }, { kind: "list", resultId: eaa.id });
    expect(territoryOnly.scope.identity).toMatchObject({ name: eaa.source, basis: "source" });
    expect(territoryOnly.scope.title).not.toContain("EU:WP4 List of Trusted Lists");
  });

  it("keeps the correct identity for root, full, standalone, failed-fetch and older snapshots", async () => {
    const report = await exportReport({ includeFailedFetch: true });
    report.lotl.schemeName = "EU:WP4 List of Trusted Lists";

    const full = buildExportModel({ report }, { kind: "full" });
    expect(full.scope.identity).toMatchObject({ name: "EU:WP4 List of Trusted Lists", basis: "observed_lotl_scheme_name" });
    expect(full.fileStem).toMatch(/^we-build-tl-audit_full-analysis_eu-wp4-list-of-trusted-lists_/);
    expect(full.artifacts.map((artifact) => artifact.identity.name)).not.toContain(undefined);

    const root = report.lotlAssessment!;
    root.extracted = { ...root.extracted, schemeName: undefined };
    const index = buildExportModel({ report }, { kind: "list", resultId: root.id });
    expect(index.scope.identity).toMatchObject({ name: "EU:WP4 List of Trusted Lists", basis: "observed_lotl_scheme_name" });
    expect(index.scope.title).toBe("List assessment (index/root) — EU:WP4 List of Trusted Lists");

    const failed = report.results.at(-1)!;
    expect(failed.fetch.ok).toBe(false);
    failed.extracted = undefined;
    const failedModel = buildExportModel({ report }, { kind: "list", resultId: failed.id });
    expect(failedModel.scope.identity).toMatchObject({ name: `Failed fetch list (${failed.source})`, basis: "declared_scheme_operator" });

    const standalone = structuredClone(report.results[1]);
    standalone.extracted = { ...standalone.extracted, schemeName: ["AT: Trusted List"] };
    const artifact = buildExportModel({ result: standalone }, { kind: "artifact" });
    expect(artifact.scope.identity).toMatchObject({ name: "AT: Trusted List", basis: "observed_scheme_name" });
    expect(artifact.scope.title).toBe("Standalone artifact assessment — AT: Trusted List");

    // An older saved snapshot: no provenance, no extracted metadata, no declared operator.
    const older = structuredClone(report);
    delete (older as Partial<typeof older>).provenance;
    const oldChild = older.results[0];
    oldChild.extracted = undefined;
    oldChild.declared = { pointerCertificateFingerprintsSha256: [] };
    const oldModel = buildExportModel({ report: older }, { kind: "list", resultId: oldChild.id });
    expect(oldModel.scope.identity).toMatchObject({ name: oldChild.source, basis: "source" });
    expect(oldModel.assessmentTime).toBe(older.generatedAt);
    expect(oldModel.scope.title).not.toContain("EU:WP4 List of Trusted Lists");
  });

  it("rejects missing or mismatched scopes explicitly", async () => {
    const report = await exportReport();
    expect(() => buildExportModel({}, { kind: "full" })).toThrow(/Provide the saved AuditReport/);
    expect(() => buildExportModel({ report }, { kind: "list" })).toThrow(/requires the resultId/);
    expect(() => buildExportModel({ report }, { kind: "list", resultId: "missing" })).toThrow(/No saved list assessment/);
    expect(() => buildExportModel({ result: report.results[0] }, { kind: "full" })).toThrow(/requires the saved LoTL AuditReport/);
    expect(() => buildExportModel({ report }, { kind: "artifact" })).toThrow(/requires the saved TrustedListAuditResult/);
  });

  it("separates Not applicable from unresolved in the shared count model", () => {
    const counts = countFindings([
      { status: "pass" },
      { status: "not_applicable" },
      { status: "not_applicable" },
      { status: "not_checked" },
      { status: "inconclusive" },
      { status: "unsupported" },
      { status: "future_status" },
    ]);
    expect(counts.notApplicable).toBe(2);
    expect(counts.unresolved).toBe(4);
    expect(counts.byStatus.future_status).toBe(1);
    expect(counts.statuses.find((status) => status.status === "future_status")?.known).toBe(false);
  });
});
