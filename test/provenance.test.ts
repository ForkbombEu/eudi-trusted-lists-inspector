import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runAuditFromContent } from "../src/audit.js";
import { auditUiScript, renderAuditUiHtml } from "../src/api/auditUi.js";
import {
  createBuildInfo,
  describeBuildRevision,
  loadAppliedStandardsProvenance,
  loadBuildInfo,
} from "../src/provenance.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("deployed build identity", () => {
  it("reports an embedded build revision and gives it precedence over configuration", () => {
    const build = createBuildInfo({
      version: "1.2.3",
      embeddedRevision: "a".repeat(40),
      env: { BUILD_REVISION: "b".repeat(40) },
    });

    expect(build).toEqual({
      name: "we-build-tl-audit",
      version: "1.2.3",
      revision: "a".repeat(40),
      revisionSource: "embedded_build",
    });
  });

  it("accepts only the allow-listed revision variable and never serializes other environment values", () => {
    const build = createBuildInfo({
      version: "1.2.3",
      env: { BUILD_REVISION: "deadbeef", SECRET_TOKEN: "do-not-emit", GITHUB_TOKEN: "also-secret" },
    });

    expect(build).toMatchObject({ revision: "deadbeef", revisionSource: "environment" });
    const serialized = JSON.stringify(build);
    expect(serialized).not.toContain("do-not-emit");
    expect(serialized).not.toContain("also-secret");
    expect(serialized).not.toContain("SECRET_TOKEN");
  });

  it("rejects non-revision configuration instead of serializing it", () => {
    const build = createBuildInfo({
      version: "1.2.3",
      env: { BUILD_REVISION: "release candidate with spaces" },
    });

    expect(build).toMatchObject({ revision: null, revisionSource: "unavailable" });
    expect(JSON.stringify(build)).not.toContain("release candidate");
  });

  it("reports an honest unknown revision with its source", () => {
    const build = createBuildInfo({ version: "1.2.3", env: {} });

    expect(build).toMatchObject({ revision: null, revisionSource: "unavailable" });
    expect(describeBuildRevision(build)).toBe("not available (no embedded or configured build revision)");
    expect(describeBuildRevision(build)).not.toMatch(/verified/i);
  });

  it("resolves the identity without git or a .git directory", async () => {
    const previous = process.cwd();
    const directory = await mkdtemp(join(tmpdir(), "inspector-no-git-"));
    temporaryDirectories.push(directory);
    try {
      process.chdir(directory);
      const build = loadBuildInfo({}, null);
      expect(build.name).toBe("we-build-tl-audit");
      expect(build.version).toBe("0.1.0");
      expect(build).toMatchObject({ revision: null, revisionSource: "unavailable" });
    } finally {
      process.chdir(previous);
    }
  });
});

describe("applied standards provenance", () => {
  it("reuses the pinned schema manifests instead of copying their values", async () => {
    const standards = await loadAppliedStandardsProvenance();
    const ts119612 = standards.find((standard) => standard.id === "etsi_ts_119_612");
    const ts119602 = standards.find((standard) => standard.id === "etsi_ts_119_602");

    expect(ts119612).toMatchObject({
      standard: "ETSI TS 119 612",
      version: "2.4.1",
      profiles: ["eudiRiTs119612", "weBuildTs119612"],
    });
    expect(ts119612?.schemas).toEqual([
      expect.objectContaining({
        binding: "xml",
        sourcePath: "19612_xsd.xsd",
        sourceTag: "v2.4.1",
        sourceCommit: "812fe781d37ead5b0ad562f2874ef5f67fc3a4dd",
        sha256: "0cb6ac0e96f9600934d216513f21e4cc5b41f8c8c28a8e42102a8135b24df3e1",
      }),
    ]);
    expect(ts119602?.schemas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          binding: "xml",
          sourceCommit: "e84f427f0cde99513b574ef4b5a155ac4a38eab6",
          sha256: "61def65d304ca5357d745f273c3db2efae8b00de8d857abbaba78725bf690d4e",
        }),
      ]),
    );
  });
});

describe("report provenance", () => {
  it("carries injected build identity, assessment time and schema provenance into JSON and Markdown", async () => {
    const content = await readFile("test/fixtures/lotl.json", "utf8");
    const build = createBuildInfo({ version: "9.9.9-test", embeddedRevision: "c".repeat(40) });
    const standards = await loadAppliedStandardsProvenance();
    const result = await runAuditFromContent(
      content,
      {
        concurrency: 1,
        timeoutMs: 1_000,
        strict: false,
        includeJsonLoteChecks: true,
        fetch: false,
        build,
        now: () => new Date("2026-11-30T12:00:00.000Z"),
        standards,
      },
      "ignored-by-injected-build",
    );

    expect(result.json.tool).toEqual({ name: "we-build-tl-audit", version: "9.9.9-test" });
    expect(result.json.provenance).toEqual({
      tool: build,
      assessmentTime: "2026-11-30T12:00:00.000Z",
      standards,
    });
    expect(result.markdown).toContain("## Provenance");
    expect(result.markdown).toContain(`Build revision: ${"c".repeat(40)} (embedded in the build)`);
    expect(result.markdown).toContain("Assessment time: 2026-11-30T12:00:00.000Z");
    expect(result.markdown).toContain("61def65d304ca5357d745f273c3db2efae8b00de8d857abbaba78725bf690d4e");
  });

  it("labels an unavailable revision honestly in Markdown", async () => {
    const content = await readFile("test/fixtures/lotl.json", "utf8");
    const result = await runAuditFromContent(
      content,
      {
        concurrency: 1,
        timeoutMs: 1_000,
        strict: false,
        includeJsonLoteChecks: true,
        fetch: false,
        build: createBuildInfo({ version: "9.9.9-test", env: {} }),
        now: () => new Date("2026-11-30T12:00:00.000Z"),
        standards: [],
      },
      "0.0.0-test",
    );

    const provenance = result.markdown.slice(result.markdown.indexOf("## Provenance"), result.markdown.indexOf("## LoTL summary"));
    expect(provenance).toContain("Build revision: not available (no embedded or configured build revision)");
    expect(provenance).toContain("Standard bundles: not recorded in this report");
    expect(provenance).not.toMatch(/verified/i);
  });

  it("renders provenance in the browser UI without presenting an unknown revision as verified", () => {
    const html = renderAuditUiHtml("0.0.0-test");
    expect(html).toContain('id="provenance"');
    expect(auditUiScript).toContain("function renderProvenance(provenance)");
    expect(auditUiScript).toContain('"Report provenance"');
    expect(auditUiScript).toContain("not available (");
    expect(auditUiScript).toContain("embedded in the build");
    expect(auditUiScript).not.toMatch(/verified revision/i);
  });
});

describe("container build identity", () => {
  it("passes the revision build argument into dist", async () => {
    const dockerfile = await readFile("Dockerfile", "utf8");
    const script = await readFile("src/build/embed-build-revision.mjs", "utf8");

    expect(dockerfile).toContain("ARG BUILD_REVISION=");
    expect(dockerfile).toMatch(/BUILD_REVISION="\$\{BUILD_REVISION\}" node src\/build\/embed-build-revision\.mjs/);
    expect(script).toContain("dist/build-revision.json");
    expect(script).toContain('source: "embedded_build"');
  });
});
