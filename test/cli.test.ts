import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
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
        result: { id: string; source: string };
      };
      expect(document.export.scope.kind).toBe("list");
      expect(document.result.id).toBe(document.export.scope.resultId);
      exportedIds.push(document.result.id);
      const markdown = await readFile(join(listDir, `${stem}.md`), "utf8");
      expect(markdown).toContain("# Trust Inspector report — ");
      expect(markdown).toContain(document.result.source);
      expect(markdown).not.toContain(document.result.id);
      // A CLI export belongs to no saved run, so it links none.
      expect(markdown).toContain("**Saved run:** none");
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
    expect(await readFile(join(run.outDir, "report.md"), "utf8")).toContain("**Trust Inspector · Standalone list**");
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
  });

  it("accepts a delegated parent signer set for an index-child trust context", async () => {
    const scratch = await mkdtemp(join(tmpdir(), "tl-audit-parent-"));
    outDirs.push(scratch);
    const trustContext = JSON.parse(await readFile("test/fixtures/aptitude-trust-context.json", "utf8")) as {
      target: Record<string, unknown>;
      discovery: string;
      pointer?: unknown;
    };
    const parentSigner = { role: "pointer_parent", subject: "CN=Index Signer,O=Example,C=EU", certificateFingerprintSha256: "e".repeat(64) };
    trustContext.discovery = "index_child";
    trustContext.pointer = {
      discovery: "index_child",
      parentSource: "https://index.example/lotl.json",
      parentSignature: { integrity: "valid", signer: parentSigner },
      parentAuthorisedSignerSet: {
        scope: { ...trustContext.target, source: "https://index.example/lotl.json" },
        role: "pointer_parent",
        signers: [parentSigner],
        materialSource: "https://index.example/lotl.json",
        materialIndependentlyAuthenticated: false,
        origin: "local fixture supplied by the caller",
      },
      locationMatchesParent: true,
    };
    await writeFile(join(scratch, "index-child.json"), JSON.stringify(trustContext));
    const run = await cli([...PILOT, "--trust-context", join(scratch, "index-child.json")]);
    expect(run.stderr).toBe("");
    const result = JSON.parse(await readFile(join(run.outDir, "report.json"), "utf8")) as TrustedListAuditResult;
    // Without the index audited here, the caller's parent evidence is all there is, and it is labelled as such.
    expect(result.aptitudeTrustContext?.axes.signerAuthorisation).toMatchObject({ outcome: "pass", authority: "caller_authenticated_parent" });
  });

  it("writes the single artifact's JSON, Markdown and PDF export set with --artifact --list-exports", async () => {
    const run = await cli([...PILOT, "--list-exports"]);
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
    const listDir = join(run.outDir, "lists");
    const files = (await readdir(listDir)).sort();
    expect(files).toHaveLength(3);
    const stem = files[0].replace(/\.(json|md|pdf)$/, "");
    expect(files).toEqual([`${stem}.json`, `${stem}.md`, `${stem}.pdf`]);
    const document = JSON.parse(await readFile(join(listDir, `${stem}.json`), "utf8")) as {
      export: { scope: { kind: string; title: string } };
      result: { source: string };
    };
    expect(document.export.scope.kind).toBe("artifact");
    expect(document.result.source).toBe("test/fixtures/aptitude-pilot-pid.jwt");
    expect(await readFile(join(listDir, `${stem}.md`), "utf8")).toContain("test/fixtures/aptitude-pilot-pid.jwt");
    expect((await readFile(join(listDir, `${stem}.pdf`))).subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("compares a captured OJA publication with the pinned hash and refuses the bootstrap signer set when it changed", async () => {
    const scratch = await mkdtemp(join(tmpdir(), "tl-audit-oja-"));
    outDirs.push(scratch);
    const pinned = Buffer.from("OJA publication as reviewed\n");
    const trustContext = JSON.parse(await readFile("test/fixtures/aptitude-trust-context.json", "utf8")) as { oja: Record<string, unknown> };
    trustContext.oja.publicationSha256 = createHash("sha256").update(pinned).digest("hex");
    await writeFile(join(scratch, "trust-context.json"), JSON.stringify(trustContext));
    await writeFile(join(scratch, "oja-pinned.html"), pinned);
    await writeFile(join(scratch, "oja-changed.html"), "OJA publication with a new signer\n");
    const audit = async (capture: string) => {
      const run = await cli([...PILOT, "--trust-context", join(scratch, "trust-context.json"), "--oja-publication", join(scratch, capture)]);
      expect(run.stderr).toBe("");
      return (JSON.parse(await readFile(join(run.outDir, "report.json"), "utf8")) as TrustedListAuditResult).aptitudeTrustContext!;
    };

    const unchanged = await audit("oja-pinned.html");
    expect(unchanged.bootstrap.publication).toMatchObject({ outcome: "match", observedSha256: trustContext.oja.publicationSha256 });
    expect(unchanged.axes.signerAuthorisation).toMatchObject({ outcome: "pass", authority: "pilot_bootstrap_only" });

    const changed = await audit("oja-changed.html");
    expect(changed.bootstrap.publication.outcome).toBe("mismatch");
    expect(changed.axes.signerAuthorisation.outcome).toBe("fail");

    const withoutTrustContext = await cli([...PILOT, "--oja-publication", join(scratch, "oja-pinned.html")]);
    expect(withoutTrustContext.status).toBe(1);
    expect(withoutTrustContext.stderr).toContain("--oja-publication needs --trust-context.");
  });
});
