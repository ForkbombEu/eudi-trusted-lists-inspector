import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runAuditFromContent } from "../src/audit.js";
import { auditUiScript, renderAuditUiHtml } from "../src/api/auditUi.js";
import {
  appliedStandardsFor,
  INSTALLED_APPLICATION_PROFILES,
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
    const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
    const previous = process.cwd();
    const directory = await mkdtemp(join(tmpdir(), "inspector-no-git-"));
    temporaryDirectories.push(directory);
    try {
      process.chdir(directory);
      const build = loadBuildInfo({}, null);
      expect(build.name).toBe("we-build-tl-audit");
      expect(build.version).toBe(version);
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
      bundlePath: "schemas/etsi-ts-119-612/v2.4.1",
      profiles: ["eudiRiTs119612", "weBuildTs119612"],
    });
    expect(ts119602?.bundlePath).toBe("schemas/etsi-ts-119-602/v1.1.1");
    for (const standard of standards) {
      await expect(readFile(new URL(`../${standard.bundlePath}/manifest.json`, import.meta.url), "utf8")).resolves.toContain(
        standard.version,
      );
    }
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

  it("reports only the bundles whose checks applied to an artifact, not every bundle the build ships", async () => {
    const available = await loadAppliedStandardsProvenance();
    const tsl = { ts119612: "applicable", ts119602: "not_applicable", weBuildProfile: "unknown", eudiTrustRole: "unknown" } as const;
    const lote = { ts119612: "not_applicable", ts119602: "applicable", weBuildProfile: "unknown", eudiTrustRole: "unknown" } as const;
    const html = { ts119612: "unknown", ts119602: "unknown", weBuildProfile: "unknown", eudiTrustRole: "unknown" } as const;

    expect(appliedStandardsFor(tsl, available).map((standard) => standard.id)).toEqual(["etsi_ts_119_612"]);
    expect(appliedStandardsFor(lote, available).map((standard) => standard.id)).toEqual(["etsi_ts_119_602"]);
    expect(appliedStandardsFor(html, available)).toEqual([]);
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
      applicationProfiles: [...INSTALLED_APPLICATION_PROFILES],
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
    expect(provenance).toContain("Available standard bundles: not recorded in this report");
    expect(provenance).toContain("Available opt-in application profile: aptitude-pr135-1941b7f at source revision 1941b7f7bae424ca99fb7365ab771ef8eff367f7");
    expect(provenance).not.toMatch(/verified/i);
  });

  it("renders provenance in the browser UI without presenting an unknown revision as verified", () => {
    const html = renderAuditUiHtml("0.0.0-test");
    expect(html).toContain('id="provenance"');
    expect(auditUiScript).toContain("function renderProvenance(provenance)");
    expect(auditUiScript).toContain('"Report provenance"');
    expect(auditUiScript).toContain("not available (");
    expect(auditUiScript).not.toMatch(/verified revision/i);
  });
});

describe("container build identity", () => {
  const embed = async (env: Record<string, string>, existing?: string) => {
    const directory = await mkdtemp(join(tmpdir(), "build-revision-"));
    temporaryDirectories.push(directory);
    const target = join(directory, "build-revision.json");
    if (existing) await writeFile(target, existing);
    const { PATH } = process.env;
    const run = spawnSync(process.execPath, ["src/build/embed-build-revision.mjs", target], {
      env: { PATH, ...env },
      encoding: "utf8",
    });
    const written = await readFile(target, "utf8").catch(() => null);
    return { status: run.status, written: written === null ? null : (JSON.parse(written) as unknown) };
  };

  it("embeds an explicit BUILD_REVISION build argument", async () => {
    const result = await embed({ BUILD_REVISION: "a".repeat(40) });
    expect(result).toEqual({ status: 0, written: { revision: "a".repeat(40), source: "embedded_build" } });
  });

  it("embeds Coolify's build-time SOURCE_COMMIT when no explicit revision is given", async () => {
    const result = await embed({ SOURCE_COMMIT: "b".repeat(40) });
    expect(result).toEqual({ status: 0, written: { revision: "b".repeat(40), source: "embedded_build" } });
  });

  it("refuses two different commits instead of choosing one", async () => {
    const result = await embed({ BUILD_REVISION: "a".repeat(40), SOURCE_COMMIT: "b".repeat(40) });
    expect(result).toEqual({ status: 1, written: null });
  });

  it("fails the build on a non-hexadecimal revision", async () => {
    const result = await embed({ SOURCE_COMMIT: "main" });
    expect(result).toEqual({ status: 1, written: null });
  });

  it("removes a stale embedded revision when an ad-hoc build has none", async () => {
    const stale = JSON.stringify({ revision: "c".repeat(40), source: "embedded_build" });
    const result = await embed({}, stale);
    expect(result).toEqual({ status: 0, written: null });
  });
});
