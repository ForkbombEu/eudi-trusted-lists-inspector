import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { buildServer } from "../src/api/server.js";
import { createBuildInfo } from "../src/provenance.js";
import { RunStore } from "../src/runs/runStore.js";
import { exportReport } from "./exportFixtures.js";
import { inspectPdf, pdfLinks } from "./pdfInspect.js";

describe("export API", () => {
  it("returns scoped JSON, Markdown and PDF with attachment metadata", async () => {
    const report = await exportReport({ includeFailedFetch: true });
    const app = await buildServer({ build: createBuildInfo({ version: "0.0.0-test", embeddedRevision: "e".repeat(40) }) });

    const json = await app.inject({
      method: "POST",
      url: "/api/v1/report/export?format=json&scope=full",
      payload: report,
    });
    expect(json.statusCode).toBe(200);
    expect(json.headers["content-type"]).toContain("application/json");
    expect(json.headers["content-disposition"]).toMatch(/^attachment; filename="we-build-tl-audit_full-analysis_.*\.json"$/);
    expect(json.headers["x-export-model-version"]).toBe("1");
    const jsonBody = json.json();
    expect(jsonBody.report).toEqual(report);
    expect(jsonBody.export.counts.total).toBe(jsonBody.export.counts.statuses.reduce((total: number, status: { count: number }) => total + status.count, 0));
    expect(jsonBody.export.results?.[0]).toBeUndefined();
    expect(jsonBody.export.scope.resultIds).toEqual([
      report.lotlAssessment!.id,
      ...report.results.map((result) => result.id),
    ]);

    const childId = report.results[0].id;
    const markdown = await app.inject({
      method: "POST",
      url: `/api/v1/report/export?format=markdown&scope=list&resultId=${encodeURIComponent(childId)}`,
      payload: report,
    });
    expect(markdown.statusCode).toBe(200);
    expect(markdown.headers["content-type"]).toContain("text/markdown");
    expect(markdown.headers["content-disposition"]).toMatch(/\.md"$/);
    expect(markdown.body).not.toContain(childId);
    expect(markdown.body).toContain(`<${report.results[0].source}>`);
    expect(markdown.body).not.toContain(`<${report.results[1].source}>`);
    expect(markdown.body).toContain("#### Parent list context");
    expect(markdown.body).toContain("**Saved run:** none");
    expect(markdown.body).toContain("not an official EU qualification");
    expect(markdown.body).not.toMatch(/^\s*<img/m);

    const pdf = await app.inject({
      method: "POST",
      url: `/api/v1/report/export?format=pdf&scope=list&resultId=${encodeURIComponent(childId)}`,
      payload: report,
    });
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers["content-type"]).toContain("application/pdf");
    expect(pdf.headers["content-disposition"]).toMatch(/\.pdf"$/);
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");

    const artifact = await app.inject({
      method: "POST",
      url: "/api/v1/report/export?format=json&scope=artifact",
      payload: report.results[0],
    });
    expect(artifact.statusCode).toBe(200);
    expect(artifact.json().result).toEqual(report.results[0]);
    expect(artifact.json().parentContext).toBeUndefined();

    await app.close();
  });

  it("links Markdown and PDF exports and saved-run views to the run they belong to, never to another snapshot", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "inspector-export-runs-"));
    const app = await buildServer({ build: createBuildInfo({ version: "0.0.0-test" }), runStore: new RunStore(dataDir, 64 * 1024 * 1024) });
    try {
      const lotl = await readFile("test/fixtures/lotl.json", "utf8");
      const created = await app.inject({
        method: "POST",
        url: "/api/v1/runs",
        payload: { target: "lotl", content: lotl, fileName: "lotl.json", contentType: "application/json", options: { fetch: false } },
      });
      const run = created.json().run;
      const runUrl = `http://localhost:80/runs/${run.id}`;
      const report = run.response.report;
      // A fresh saved run already presents its Markdown with the run link at the top.
      expect(run.response.markdown.indexOf(`**Saved run:** <${runUrl}>`)).toBeGreaterThan(0);
      expect(run.response.markdown.indexOf(`**Saved run:** <${runUrl}>`)).toBeLessThan(run.response.markdown.indexOf("## Status of"));

      const exported = (query: string, payload: unknown = report) => app.inject({ method: "POST", url: `/api/v1/report/export?${query}`, payload });
      const full = await exported(`format=markdown&scope=full&runId=${run.id}`);
      expect(full.statusCode).toBe(200);
      expect(full.body).toContain(`**Saved run:** <${runUrl}>`);
      const child = await exported(`format=markdown&scope=list&resultId=${encodeURIComponent(report.results[0].id)}&runId=${run.id}`);
      expect(child.body).toContain(`**Saved run:** <${runUrl}>`);
      const pdf = await exported(`format=pdf&scope=list&resultId=${encodeURIComponent(report.results[0].id)}&runId=${run.id}`);
      expect((await pdfLinks(await inspectPdf(pdf.rawPayload))).filter((link) => link.url === runUrl).length).toBeGreaterThan(0);

      // Stateless, stale or mismatched run IDs never produce a link.
      expect((await exported("format=markdown&scope=full")).body).toContain("**Saved run:** none");
      expect((await exported(`format=markdown&scope=full&runId=${"A".repeat(22)}`)).body).toContain("**Saved run:** none");
      const other = await exportReport();
      const mismatched = await exported(`format=markdown&scope=full&runId=${run.id}`, other);
      expect(mismatched.statusCode).toBe(200);
      expect(mismatched.body).not.toContain(`/runs/${run.id}`);
      expect((await exported("format=markdown&scope=full&runId=not-a-run-id", other)).statusCode).toBe(400);

      // An older run whose cached Markdown is technical is shown with the human Markdown, without changing the stored run.
      const stored = join(dataDir, "runs", run.id, "report.json.gz");
      const saved = JSON.parse(gunzipSync(await readFile(stored)).toString("utf8"));
      saved.markdown = "# WE BUILD Trusted List Audit\n\n- **ts119602.binding.json_schema** (pass; info)\n";
      await writeFile(stored, gzipSync(JSON.stringify(saved)));
      const reopened = (await app.inject({ method: "GET", url: `/api/v1/runs/${run.id}` })).json().run;
      expect(reopened.response.markdown).toContain(`**Saved run:** <${runUrl}>`);
      expect(reopened.response.markdown).toContain("## Index/root · ");
      expect(reopened.response.markdown).not.toContain("ts119602.binding.json_schema");
      expect(reopened.response.report).toEqual(report);
      expect(JSON.parse(gunzipSync(await readFile(stored)).toString("utf8")).markdown).toBe(saved.markdown);
    } finally {
      await app.close();
      await rm(dataDir, { recursive: true, force: true });
    }
  });

  it("never fetches or re-audits a source during export", async () => {
    const report = await exportReport();
    const app = await buildServer({ build: createBuildInfo({ version: "0.0.0-test" }) });
    const originalFetch = globalThis.fetch;
    const fetchSpy = vi.fn((..._args: unknown[]) => {
      throw new Error("export must not fetch any source");
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    try {
      const response = await app.inject({
        method: "POST",
        url: `/api/v1/report/export?format=json&scope=list&resultId=${encodeURIComponent(report.results[0].id)}`,
        payload: report,
      });
      expect(response.statusCode).toBe(200);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = originalFetch;
      await app.close();
    }
  });

  it("rejects an invalid scope or snapshot with an explicit error", async () => {
    const report = await exportReport();
    const app = await buildServer({ build: createBuildInfo({ version: "0.0.0-test" }) });

    const missing = await app.inject({
      method: "POST",
      url: "/api/v1/report/export?format=json&scope=list",
      payload: report,
    });
    expect(missing.statusCode).toBe(400);
    expect(missing.json().error.code).toBe("invalid_scope");

    const unknown = await app.inject({
      method: "POST",
      url: "/api/v1/report/export?format=json&scope=list&resultId=missing",
      payload: report,
    });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json().error.code).toBe("invalid_scope");

    const invalid = await app.inject({
      method: "POST",
      url: "/api/v1/report/export?format=json&scope=full",
      payload: { schemaVersion: 7 },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().error.code).toBe("invalid_snapshot");
    await app.close();
  });
});
