import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { AuditReport } from "../src/types.js";

const outDirs: string[] = [];

afterEach(async () => {
  await Promise.all(outDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("CLI exports", () => {
  it("writes the full-analysis PDF and one JSON, Markdown and PDF per list with --pdf and --list-exports", async () => {
    const outDir = await mkdtemp(join(tmpdir(), "tl-audit-cli-"));
    outDirs.push(outDir);
    const run = spawnSync(
      process.execPath,
      ["--import", "tsx", "src/cli.ts", "--input", "test/fixtures/lotl.json", "--no-fetch", "--out-dir", outDir, "--pdf", "--list-exports"],
      { encoding: "utf8" },
    );
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);

    const report = JSON.parse(await readFile(join(outDir, "report.json"), "utf8")) as AuditReport;
    const fullPdfs = (await readdir(outDir)).filter((name) => name.endsWith(".pdf"));
    expect(fullPdfs).toHaveLength(1);
    expect(fullPdfs[0]).toMatch(/^we-build-tl-audit_full-analysis_.+_\d{4}-\d{2}-\d{2}t\d{2}-\d{2}-\d{2}z\.pdf$/);
    expect((await readFile(join(outDir, fullPdfs[0]))).subarray(0, 5).toString()).toBe("%PDF-");

    const listDir = join(outDir, "lists");
    const files = await readdir(listDir);
    const stems = [...new Set(files.map((name) => name.replace(/\.(json|md|pdf)$/, "")))];
    const expectedIds = [report.lotlAssessment!.id, ...report.results.map((result) => result.id)];
    expect(stems).toHaveLength(expectedIds.length);
    const exportedIds: string[] = [];
    for (const stem of stems) {
      expect(files).toEqual(expect.arrayContaining([`${stem}.json`, `${stem}.md`, `${stem}.pdf`]));
      const document = JSON.parse(await readFile(join(listDir, `${stem}.json`), "utf8")) as {
        export: { scope: { kind: string; resultId: string; title: string } };
        result: { id: string };
      };
      expect(document.export.scope.kind).toBe("list");
      expect(document.result.id).toBe(document.export.scope.resultId);
      exportedIds.push(document.result.id);
      expect(await readFile(join(listDir, `${stem}.md`), "utf8")).toContain(document.export.scope.title);
      expect((await readFile(join(listDir, `${stem}.pdf`))).subarray(0, 5).toString()).toBe("%PDF-");
    }
    expect(exportedIds.sort()).toEqual([...expectedIds].sort());
  });
});
