import { describe, expect, it, vi } from "vitest";
import { buildServer } from "../src/api/server.js";
import { createBuildInfo } from "../src/provenance.js";
import { exportReport } from "./exportFixtures.js";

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
    expect(markdown.body).toContain(childId);
    expect(markdown.body).not.toContain(report.results[1].id);
    expect(markdown.body).toContain("Parent and declaration context");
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
