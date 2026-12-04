import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { AuditReport, TrustedListAuditResult } from "../src/types.js";

const outDirs: string[] = [];

afterEach(async () => {
  await Promise.all(outDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const PILOT = [
  "--artifact", "--input", "test/fixtures/aptitude-pilot-pid.jwt", "--content-type", "application/jwt",
  "--profile", "aptitude-pr135-1941b7f", "--lote-type", "http://uri.etsi.org/19602/LoTEType/EUPIDProvidersList",
  "--signer-material", "test/fixtures/aptitude-pilot-pid-signer-material.json",
];

async function cli(args: string[]) {
  const outDir = await mkdtemp(join(tmpdir(), "tl-audit-cli-"));
  outDirs.push(outDir);
  const run = spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", ...args, "--out-dir", outDir], { encoding: "utf8" });
  return { ...run, outDir };
}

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

  it("assesses the checked-in pilot LoTE with all example evidence attached, as the README commands do", async () => {
    const run = await cli([
      ...PILOT,
      "--trust-context", "test/fixtures/aptitude-trust-context.json",
      "--ts119615-evidence", "test/fixtures/ts119615-credential-boundary.json",
      "--runtime-evidence", "test/fixtures/aptitude-runtime-evidence.json",
      "--pdf",
    ]);
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);

    const result = JSON.parse(await readFile(join(run.outDir, "report.json"), "utf8")) as TrustedListAuditResult;
    expect(result.provenance?.tool.name).toBe("we-build-tl-audit");
    expect(result.aptitudeProfile?.checks.find((check) => check.id === "aptitude.pr135.signature.verification")?.status).toBe("pass");
    expect(result.aptitudeTrustContext).toBeDefined();
    expect(result.ts119615Coverage?.input.evaluationTime).toBe("2026-12-02T12:00:00Z");
    expect(result.aptitudeRuntime).toMatchObject({ status: "accepted" });
    expect(result.aptitudeRuntime?.checks.find((check) => check.id === "aptitude.runtime.artifact_binding")?.status).toBe("pass");
    expect(await readFile(join(run.outDir, "report.md"), "utf8")).toContain("Standalone artifact assessment");
    expect((await readdir(run.outDir)).filter((name) => name.endsWith(".pdf"))).toHaveLength(1);
  });

  it("rejects malformed evidence before auditing and warns about evidence that names no audited list", async () => {
    const scratch = await mkdtemp(join(tmpdir(), "tl-audit-evidence-"));
    outDirs.push(scratch);
    const trustContext = JSON.parse(await readFile("test/fixtures/aptitude-trust-context.json", "utf8")) as Record<string, unknown>;
    delete trustContext.oja;
    await writeFile(join(scratch, "no-oja.json"), JSON.stringify(trustContext));
    const malformed = await cli([...PILOT, "--trust-context", join(scratch, "no-oja.json")]);
    expect(malformed.status).toBe(1);
    expect(malformed.stderr).toContain("/aptitudeTrustContext must have required property 'oja'");

    const ts119615 = JSON.parse(await readFile("test/fixtures/ts119615-credential-boundary.json", "utf8")) as Record<string, unknown>;
    await writeFile(join(scratch, "elsewhere.json"), JSON.stringify({ ...ts119615, target: { source: "elsewhere.jwt" } }));
    const elsewhere = await cli([...PILOT, "--ts119615-evidence", join(scratch, "elsewhere.json")]);
    expect(elsewhere.status).toBe(0);
    expect(elsewhere.stderr).toContain("--ts119615-evidence names elsewhere.jwt, which matches no audited list; it was not applied.");

    const listExports = await cli([...PILOT, "--list-exports"]);
    expect(listExports.status).toBe(1);
    expect(listExports.stderr).toContain("--list-exports needs a LoTL");
  });
});
