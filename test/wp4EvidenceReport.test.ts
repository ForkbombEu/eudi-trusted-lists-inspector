import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { sha256Hex } from "../src/certs.js";
import { generateWp4Report } from "../src/report/wp4EvidenceReport.js";

const FIXTURE = "test/fixtures/wp4-evidence";
const temporaryDirectories: string[] = [];

afterAll(async () => {
  await Promise.all(temporaryDirectories.map((directory) => rm(directory, { recursive: true, force: true })));
});

async function copyFixture(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "wp4-evidence-"));
  temporaryDirectories.push(directory);
  await cp(FIXTURE, directory, { recursive: true });
  return directory;
}

describe("WP4 evidence report", () => {
  it("generates the report and index offline with every status tied to raw and result hashes", async () => {
    const result = await generateWp4Report({
      evidenceDir: FIXTURE,
      generatedAt: "2099-01-01T00:00:10Z",
    });

    expect(result.index.schemaVersion).toBe(1);
    expect(result.index.generatedAt).toBe("2099-01-01T00:00:10Z");
    expect(result.index.observation.manifestSha256).toBe(
      sha256Hex(await readFile(join(FIXTURE, "manifest.json"))),
    );

    const pid = result.index.artifacts.find((artifact) => artifact.id === "PID");
    expect(pid).toMatchObject({
      kind: "idunion_lote",
      assessmentStatus: "assessed",
      artifactSha256Verified: true,
      conformanceLevel: "non_conformant",
      serviceCount: 2,
    });
    expect(pid?.artifactSha256).toBe(sha256Hex(await readFile(join(FIXTURE, "PID/artifact.xml"))));
    expect(pid?.resultSha256).toBe(
      sha256Hex(await readFile(join(FIXTURE, "PID/assessment/result.json"))),
    );

    const serviceName = result.index.findings.find(
      (finding) => finding.id === "PID:ts119602.service.name",
    );
    expect(serviceName).toMatchObject({
      ruleId: "ts119602.service.name",
      observedStatus: "fail",
      statusSource: "assessment_result",
      evidence: {
        artifactSha256Verified: true,
        details: {
          serviceCount: 2,
          invalidServiceCount: 2,
          blankNameCount: 2,
          nestedNameCount: 0,
        },
      },
    });
    expect(serviceName?.evidence.artifactSha256).toBe(
      sha256Hex(await readFile(join(FIXTURE, "PID/artifact.xml"))),
    );
    expect(serviceName?.evidence.resultSha256).toBe(
      sha256Hex(await readFile(join(FIXTURE, "PID/assessment/result.json"))),
    );

    for (const finding of result.index.findings) {
      if (finding.statusSource !== "assessment_result") continue;
      expect(finding.observedStatus).not.toBe("missing");
      expect(finding.evidence.artifactSha256Verified).toBe(true);
      expect(finding.evidence.artifactSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(finding.evidence.resultSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(finding.evidence.evidencePath).not.toBeNull();
    }
  });

  it("marks a missing artifact and result as missing instead of inventing a status", async () => {
    const { index } = await generateWp4Report({
      evidenceDir: FIXTURE,
      generatedAt: "2099-01-01T00:00:10Z",
    });
    const missing = index.artifacts.find((artifact) => artifact.id === "Missing");
    expect(missing).toMatchObject({
      assessmentStatus: "missing",
      artifactSha256: null,
      resultSha256: null,
      conformanceLevel: null,
    });

    const findings = index.findings.filter((finding) => finding.id.startsWith("Missing:"));
    expect(findings.length).toBeGreaterThan(0);
    for (const finding of findings) {
      expect(finding.observedStatus).toBe("missing");
      expect(finding.statusSource).toBe("missing");
      expect(finding.evidence.artifactSha256).toBeNull();
      expect(finding.evidence.resultSha256).toBeNull();
      expect(finding.limitation.length).toBeGreaterThan(0);
    }
  });

  it("keeps a status out of the report when the raw artifact hash does not match", async () => {
    const directory = await copyFixture();
    await writeFile(join(directory, "PID/artifact.xml"), "<tampered/>\n");
    const { index } = await generateWp4Report({
      evidenceDir: directory,
      generatedAt: "2099-01-01T00:00:10Z",
    });
    const pid = index.artifacts.find((artifact) => artifact.id === "PID");
    expect(pid).toMatchObject({ artifactSha256Verified: false, assessmentStatus: "missing" });
    const finding = index.findings.find((candidate) => candidate.id === "PID:ts119602.service.name");
    expect(finding).toMatchObject({ observedStatus: "missing", statusSource: "missing" });
  });

  it("marks a missing saved assessment as missing while keeping the raw hash verified", async () => {
    const directory = await copyFixture();
    await rm(join(directory, "PID/assessment/result.json"));
    const { index } = await generateWp4Report({
      evidenceDir: directory,
      generatedAt: "2099-01-01T00:00:10Z",
    });
    const pid = index.artifacts.find((artifact) => artifact.id === "PID");
    expect(pid).toMatchObject({
      artifactSha256Verified: true,
      assessmentStatus: "missing",
      resultSha256: null,
    });
    const finding = index.findings.find((candidate) => candidate.id === "PID:ts119602.service.name");
    expect(finding).toMatchObject({ observedStatus: "missing", statusSource: "missing" });
  });

  it("marks missing build provenance as missing and labels local controls", async () => {
    const directory = await copyFixture();
    const manifestPath = join(directory, "manifest.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Record<string, unknown>;
    delete manifest.provenance;
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

    const { index } = await generateWp4Report({
      evidenceDir: directory,
      generatedAt: "2099-01-01T00:00:10Z",
    });
    expect(index.provenance).toMatchObject({
      status: "missing",
      tool: null,
      assessmentTime: null,
      standards: [],
    });
    expect(index.controls.length).toBe(3);
    for (const control of index.controls) {
      expect(control.available).toBe(true);
      expect(control.label).toContain("not an IDunion republished artifact");
      expect(control.sha256).toBe(sha256Hex(await readFile(control.path)));
    }
  });

  it("never claims complete conformance, authorised trust or a DSS run", async () => {
    const { index } = await generateWp4Report({
      evidenceDir: FIXTURE,
      generatedAt: "2099-01-01T00:00:10Z",
    });
    expect(index.claims).toMatchObject({
      completeConformance: false,
      authorisedTrust: false,
      dssExecuted: false,
    });
    expect(index.dss.executed).toBe(false);
    expect(index.provenance.deployedBuildRevision).toBe("unknown");
    const allowedStatuses: Record<string, true> = {
      pass: true,
      fail: true,
      warn: true,
      not_applicable: true,
      not_checked: true,
      unsupported: true,
      inconclusive: true,
      missing: true,
    };
    for (const finding of index.findings) {
      expect(allowedStatuses[finding.observedStatus]).toBe(true);
    }
    const certificatePurpose = index.findings.find(
      (finding) => finding.id === "CredimiPID:certificatePurpose",
    );
    expect(certificatePurpose).toMatchObject({
      observedStatus: "inconclusive",
      evidence: {
        details: {
          certificatePurpose: [
            { outcome: "inconclusive", observations: [{ role: "issuing_ca", outcome: "insufficient_evidence" }] },
          ],
        },
      },
    });
  });
});
