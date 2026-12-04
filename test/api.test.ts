import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, expect, it, afterEach, vi } from "vitest";
import YAML from "yaml";
import { buildServer } from "../src/api/server.js";
import { parseCompactJades } from "../src/json/jades.js";
import { createBuildInfo, deployedIdentity } from "../src/provenance.js";
import type { AuditReport, TrustedListAuditResult } from "../src/types.js";

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };

describe("API server", () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("keeps runtime Credimi assets byte-identical to brand/ and the logo pins", async () => {
    const logoPins: Record<string, string> = {
      "credimi_logo.svg": "031885760a9165e9d8d49eab45baca30ba5ed8dd1fbf0b4699fba2de5dc4feac",
      "credimi_logo_negative.svg": "32df33f9f5ffa696d452e1f65f5d6738b920415c5114db4b010af1f997a8cb3a",
      "credimi_logo-transp.svg": "8407a3ed0beddc137599f71498f1ca8e68766a2684dba80093ea25e17173eef7",
      "credimi_logo-transp_white.svg": "196017744fca7d3836720995aca8c55c8531908e8dcdafc5ca5e7b48ef8f7e10",
    };
    const pairs = [
      ["style.css", "style.css"],
      ["fonts/InterVariable.ttf", "fonts/InterVariable.ttf"],
      ["fonts/SourceCodeProVariable.ttf", "fonts/SourceCodeProVariable.ttf"],
      ...Object.keys(logoPins).map((name) => [name, `logos/${name}`]),
    ];
    for (const [runtime, canonical] of pairs) {
      await expect(
        readFile(new URL(`../src/api/assets/${runtime}`, import.meta.url)),
      ).resolves.toEqual(
        await readFile(new URL(`../brand/${canonical}`, import.meta.url)),
      );
    }
    for (const [name, sha256] of Object.entries(logoPins)) {
      const bytes = await readFile(new URL(`../brand/logos/${name}`, import.meta.url));
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(sha256);
    }
  });

  it("references only custom properties the stylesheets define", async () => {
    const css = (
      await Promise.all(
        ["style.css", "audit-ui.css"].map((name) =>
          readFile(new URL(`../src/api/assets/${name}`, import.meta.url), "utf8"),
        ),
      )
    ).join("\n");
    const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]));
    const undefinedRefs = [...css.matchAll(/var\(\s*(--[\w-]+)/g)]
      .map((match) => match[1])
      .filter((name) => !defined.has(name));
    expect(undefinedRefs).toEqual([]);
  });

  it("returns healthz and health with the deployed build identity", async () => {
    const build = createBuildInfo({ version: "0.1.0", embeddedRevision: "e".repeat(40) });
    const app = await buildServer({ build });
    const healthz = await app.inject({ method: "GET", url: "/healthz" });
    const health = await app.inject({ method: "GET", url: "/health" });
    expect(healthz.statusCode).toBe(200);
    expect(health.statusCode).toBe(200);
    expect(healthz.json()).toMatchObject({
      ok: true,
      name: "we-build-tl-audit",
      version: "0.1.0",
      revision: "e".repeat(40),
      revisionSource: "embedded_build",
      applicationProfiles: [
        { id: "aptitude-pr135-1941b7f", sourceState: "open_draft", sourceRevision: "1941b7f7bae424ca99fb7365ab771ef8eff367f7" },
      ],
    });
    expect(healthz.json().standards).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "etsi_ts_119_612", version: "2.4.1" })]),
    );
    expect(health.json()).toEqual(healthz.json());
    await app.close();
  });

  it("shares injected build, assessment time and schema provenance across health, artifact JSON and LoTL reports", async () => {
    const build = createBuildInfo({ version: "7.7.7-test", embeddedRevision: "d".repeat(40) });
    const assessmentTime = "2026-11-30T12:00:00.000Z";
    const app = await buildServer({ build, now: () => new Date(assessmentTime) });
    const content = await readFile("test/fixtures/lotl.json", "utf8");

    const artifact = await app.inject({
      method: "POST",
      url: "/api/audit/artifact",
      payload: { content, source: "fixture-lotl.json" },
    });
    expect(artifact.statusCode).toBe(200);
    const artifactProvenance = artifact.json().result.provenance;
    expect(artifactProvenance).toMatchObject({ tool: build, assessmentTime });
    expect(artifactProvenance.standards).toEqual(
      expect.arrayContaining([expect.objectContaining({ standard: "ETSI TS 119 612", version: "2.4.1" })]),
    );

    const lotl = await app.inject({
      method: "POST",
      url: "/api/audit/lotl",
      payload: { content, options: { fetch: false } },
    });
    expect(lotl.statusCode).toBe(200);
    const body = lotl.json();
    expect(body.report.provenance).toEqual(artifactProvenance);
    // The human Markdown names the software version; the revision and schema hashes are JSON evidence.
    expect(body.markdown).toContain(`- **Software:** Trust Inspector ${build.version}`);
    expect(body.markdown).not.toContain("d".repeat(40));

    // Health, reports and the JSON export carry one build, schema and profile identity.
    const health = (await app.inject({ method: "GET", url: "/health" })).json();
    const { ok, ...healthIdentity } = health;
    expect(ok).toBe(true);
    expect(healthIdentity).toEqual(deployedIdentity(artifactProvenance.tool, artifactProvenance.standards));
    const schemaHashes = healthIdentity.standards.flatMap((standard: { schemas: Array<{ sha256: string }> }) =>
      standard.schemas.map((schema) => schema.sha256),
    );
    expect(schemaHashes.length).toBeGreaterThan(0);
    for (const hash of schemaHashes) expect(body.markdown).not.toContain(hash);
    for (const format of ["json", "markdown", "pdf"] as const) {
      const exported = await app.inject({
        method: "POST",
        url: `/api/v1/report/export?format=${format}&scope=full`,
        payload: body.report,
      });
      expect(exported.statusCode).toBe(200);
      if (format === "json") {
        expect(exported.json().export).toMatchObject({ tool: build, standards: artifactProvenance.standards });
        expect(exported.json().export.applicationProfiles).toEqual(artifactProvenance.applicationProfiles);
      } else if (format === "markdown") {
        expect(exported.body).toContain(`- **Software:** Trust Inspector ${build.version}`);
        for (const hash of ["d".repeat(40), ...schemaHashes]) expect(exported.body).not.toContain(hash);
      } else {
        expect(exported.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");
      }
    }
    await app.close();
  });

  it("parses LoTL pointers without fetching", async () => {
    const app = await buildServer();
    const lotl = JSON.parse(await readFile("test/fixtures/lotl.json", "utf8"));
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/lotl/parse",
      payload: { lotl },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.summary).toMatchObject({
      pointerCount: 3,
      uniqueLocationCount: 3,
    });
    expect(body.pointers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          index: 1,
          location: "https://example.test/tl.xml",
        }),
      ]),
    );
    await app.close();
  });

  it("parses ETSI TS 119 612 XML LoTL pointers without fetching", async () => {
    const app = await buildServer();
    const lotl = await readFile("test/fixtures/lotl-ts119612.xml", "utf8");
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/lotl/parse",
      payload: { lotl },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      summary: { pointerCount: 1, uniqueLocationCount: 1 },
      pointers: [{ index: 1, location: "https://example.test/member-state.xml" }],
    });
    await app.close();
  });

  it("audits JSON LoTL and returns JSON report plus Markdown", async () => {
    const app = await buildServer();
    const lotl = JSON.parse(await readFile("test/fixtures/lotl.json", "utf8"));
    const xml = await readFile("test/fixtures/tsl-valid-ish.xml", "utf8");
    const json = await readFile("test/fixtures/json-lote.json", "utf8");
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/tl.xml")) {
        return new Response(xml, {
          status: 200,
          headers: { "content-type": "application/xml" },
        });
      }
      if (url.endsWith("/lote.json")) {
        return new Response(json, {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("missing", { status: 404, statusText: "Not Found" });
    }) as typeof fetch;

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/audit/json",
      payload: {
        lotl,
        options: {
          concurrency: 2,
          timeoutMs: 1000,
          strict: false,
          includeJsonLoteChecks: true,
          fetch: true,
        },
      },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.report.summary.totalPointers).toBe(3);
    expect(body.report.summary.jsonArtifacts).toBe(1);
    expect(body.report.lotlAssessment).toMatchObject({
      detected: { format: "json", artifactKind: "json_lotl" },
      fetch: { attempted: false },
    });
    expect(body.markdown).toContain("## Index/root · ");
    expect(body.report.results[1].ts119612.conformanceLevel).toBe(
      "not_applicable",
    );
    expect(body.report.results[1].ts119602.conformanceLevel).toBe(
      "non_conformant",
    );
    expect(body.report.results[1].ts119602Classification).toMatchObject({
      binding: "scheme_explicit_json",
      bindingStatus: "selected",
    });
    expect(body.markdown).toContain("# Trust Inspector report — ");
    const rendered = await app.inject({
      method: "POST",
      url: "/api/v1/report/markdown",
      payload: { report: body.report },
    });
    expect(rendered.statusCode).toBe(200);
    expect(rendered.json().markdown).toBe(body.markdown);
    await app.close();
  });

  it("returns both IDunion findings through JSON LoTL, XML LoTL, and single-artifact assessments", async () => {
    const app = await buildServer();
    const child = await readFile("test/fixtures/ts119602-idunion-unqualified-root.xml", "utf8");
    const childUrl = "https://example.test/idunion-child.xml";
    const walletType = "http://uri.etsi.org/19602/LoTEType/EUWalletProvidersList";
    globalThis.fetch = vi.fn(async () => new Response(child, {
      status: 200,
      headers: { "content-type": "application/xml" },
    })) as typeof fetch;

    const lotl = JSON.parse(await readFile("test/fixtures/lotl.json", "utf8"));
    lotl.LoTE.ListAndSchemeInformation.PointersToOtherLoTE = [{
      LoTELocation: childUrl,
      LoTEQualifiers: [{ LoTEType: walletType, MimeType: "application/xml" }],
    }];
    const jsonResponse = await app.inject({
      method: "POST",
      url: "/api/v1/audit/json",
      payload: { lotl, options: { fetch: true, strict: false } },
    });
    expect(jsonResponse.statusCode).toBe(200);
    expect(jsonResponse.json().report.results).toHaveLength(1);
    expectIdunionFindings(jsonResponse.json().report.results[0]);
    const script = await app.inject({ method: "GET", url: "/assets/audit-ui.js" });
    const { groups, element: lotlElement } = await renderLotlFindingGroups(script.body, jsonResponse.json().report);
    expect(lotlElement("markdown-tab").hidden).toBe(true);
    expect(lotlElement("findings-tab").clicks).toBe(1);
    const withMarkdown = await renderLotlFindingGroups(script.body, jsonResponse.json().report, "# Report");
    expect(withMarkdown.element("markdown-tab").hidden).toBe(false);
    expect(withMarkdown.element("findings-tab").clicks).toBe(0);
    const rootElement = groups.find((group) => elementText(group).includes("LoTL assessment"));
    const childElement = groups.find((group) => elementText(group).includes(`Fetched TrustedList: ${childUrl}`));
    expect(groups.length).toBeGreaterThan(1);
    const toggle = findByClass(childElement!, "result-group-toggle")[0];
    const body = findByClass(childElement!, "result-group-body")[0];
    expect(findByClass(childElement!, "check-status")).toHaveLength(0);
    expect(body.hidden).toBe(true);
    expect(toggle.textContent).toBe("Show checks");
    expect(toggle.attributes.get("aria-expanded")).toBe("false");
    expect(toggle.attributes.get("aria-controls")).toBe(body.id);
    await toggle.listeners.get("click")?.({ preventDefault: () => {} });
    expect(body.hidden).toBe(false);
    expect(toggle.textContent).toBe("Hide checks");
    expect(toggle.attributes.get("aria-expanded")).toBe("true");
    const rootToggle = findByClass(rootElement!, "result-group-toggle")[0];
    await rootToggle.listeners.get("click")?.({ preventDefault: () => {} });
    expect(elementText(rootElement!)).toContain("ts119602.binding.json_schema");
    const more = findByClass(childElement!, "check-pagination")
      .flatMap((footer) => footer.children)
      .find((node) => node.textContent === "Show more checks");
    await more?.listeners.get("click")?.({ preventDefault: () => {} });
    const childGroup = elementText(childElement!);
    expect(childGroup).toContain("ts119602.service.name");
    expect(childGroup).toContain("ts119602.entity.first_information_uri_sharing");

    const severity = ["fail", "warn", "inconclusive", "unsupported", "not checked", "not applicable", "pass"];
    const rowStates = () => findByClass(childElement!, "check-status").map((chip) => severity.indexOf(chip.textContent));
    const sortButton = findByClass(childElement!, "sort-btn")[0];
    const original = rowStates();
    expect(new Set(original).size).toBeGreaterThan(1);
    await sortButton.listeners.get("click")?.({ preventDefault: () => {} });
    const ascending = rowStates();
    expect(ascending).toEqual([...ascending].sort((a, b) => a - b));
    expect(ascending[0]).toBe(0);
    await sortButton.listeners.get("click")?.({ preventDefault: () => {} });
    const descending = rowStates();
    expect(descending).toEqual([...descending].sort((a, b) => b - a));
    await sortButton.listeners.get("click")?.({ preventDefault: () => {} });
    expect(rowStates()).toEqual(original.slice(0, 100));

    const xmlLotl = (await readFile("test/fixtures/lotl-ts119612.xml", "utf8"))
      .replace("https://example.test/member-state.xml", childUrl)
      .replace("http://uri.etsi.org/TrstSvc/TrustedList/TSLType/EUgeneric", walletType);
    const xmlResponse = await app.inject({
      method: "POST",
      url: "/api/audit/lotl",
      payload: { content: xmlLotl, options: { fetch: true, strict: false } },
    });
    expect(xmlResponse.statusCode).toBe(200);
    expect(xmlResponse.json().report.results).toHaveLength(1);
    expectIdunionFindings(xmlResponse.json().report.results[0]);

    const artifactResponse = await app.inject({
      method: "POST",
      url: "/api/audit/artifact",
      payload: { content: child, source: childUrl, contentType: "application/xml", options: { strict: false } },
    });
    expect(artifactResponse.statusCode).toBe(200);
    expectIdunionFindings(artifactResponse.json().result);
    await app.close();
  });

  it("assesses a single artifact URL", async () => {
    const app = await buildServer();
    const xml = await readFile("test/fixtures/tsl-valid-ish.xml", "utf8");
    globalThis.fetch = vi.fn(
      async () =>
        new Response(xml, {
          status: 200,
          headers: { "content-type": "application/xml" },
        }),
    ) as typeof fetch;
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/artifact/assess-url",
      payload: {
        url: "https://example.test/tl.xml",
        declared: {
          mimeType: "application/xml",
          pointerCertificateFingerprintsSha256: [],
        },
        options: {
          timeoutMs: 1000,
          strict: false,
          includeJsonLoteChecks: true,
        },
      },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.result).toMatchObject({
      index: 1,
      location: "https://example.test/tl.xml",
      detected: { format: "xml" },
    });
    expect(body.result.ts119612.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "schema.xsd",
          status: "inconclusive",
          evidence: expect.objectContaining({
            selection: expect.objectContaining({
              observedNamespace: "http://uri.etsi.org/19612/v2.4.1#",
            }),
          }),
        }),
      ]),
    );
    await app.close();
  });

  it("exposes the expanded assessment core through POST endpoints", async () => {
    const app = await buildServer();
    const [lotl, xml, signedXml, jades] = await Promise.all([
      readFile("test/fixtures/lotl.json", "utf8"),
      readFile("test/fixtures/tsl-valid-ish.xml", "utf8"),
      readFile("test/fixtures/ts119612-signature-profile.xml", "utf8"),
      readFile("test/fixtures/ts119602-jades-compact.jws", "utf8"),
    ]);
    const lotlResponse = await app.inject({
      method: "POST",
      url: "/api/audit/lotl",
      payload: { content: lotl, options: { fetch: false } },
    });
    expect(lotlResponse.statusCode).toBe(200);
    expect(lotlResponse.json().report.summary.totalPointers).toBe(3);

    const artifactResponse = await app.inject({
      method: "POST",
      url: "/api/audit/artifact",
      payload: {
        content: xml,
        source: "fixture.xml",
        contentType: "application/xml",
        options: { strict: false, includeJsonLoteChecks: true },
      },
    });
    expect(artifactResponse.statusCode).toBe(200);
    expect(artifactResponse.json().result).toMatchObject({
      source: "fixture.xml",
      fetch: { attempted: false },
      detected: { format: "xml" },
    });

    const eudiRiXml = await readFile(
      "test/fixtures/eudi-ri-ts119612-tl.xml",
      "utf8",
    );
    const profileResponse = await app.inject({
      method: "POST",
      url: "/api/audit/artifact",
      payload: {
        content: eudiRiXml,
        source: "https://trustedlist.serviceproviders.eudiw.dev/TL/EU/01.xml",
        contentType: "application/xml",
      },
    });
    expect(profileResponse.statusCode).toBe(200);
    expect(profileResponse.json().result).toMatchObject({
      standardApplicability: { eudiTrustRole: "applicable" },
      referenceProfiles: {
        eudiRiTs119612: {
          applicability: "applicable",
          recognized: true,
          observedRoles: ["access_ca_or_wrpac_provider", "wallet_provider"],
        },
      },
    });

    const signingCertificate = signedXml.match(
      /<ds:X509Certificate>([^<]+)<\/ds:X509Certificate>/,
    )?.[1];
    expect(signingCertificate).toBeDefined();
    const signedArtifactResponse = await app.inject({
      method: "POST",
      url: "/api/audit/artifact",
      payload: {
        content: signedXml,
        source: "signed-fixture.xml",
        contentType: "application/xml",
        context: {
          trustedSignerFingerprintsSha256: [
            "f67ceee86d57b888ffac479f1466e7acc38f7e36318cc5374d0fcf3406135efa",
          ],
          ts119612Signer: {
            trustAnchors: [signingCertificate],
            revocation: {
              status: "good",
              source: "deterministic-api-test-status",
              checkedAt: "2026-07-22T10:45:00Z",
              nextUpdate: "2030-07-22T11:00:00Z",
              signerFingerprintSha256:
                "f67ceee86d57b888ffac479f1466e7acc38f7e36318cc5374d0fcf3406135efa",
            },
          },
        },
      },
    });
    expect(signedArtifactResponse.statusCode).toBe(200);
    expect(signedArtifactResponse.json().result.ts119612Coverage).toMatchObject(
      {
        ledger: { total: 69 },
        completeVerdictEligible: false,
        requirements: expect.any(Array),
      },
    );
    expect(
      signedArtifactResponse.json().result.ts119612Coverage.requirements,
    ).toHaveLength(69);
    expect(signedArtifactResponse.json().result.ts119612.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "ts119612.signature.certificate_path",
          status: "pass",
        }),
        expect.objectContaining({
          id: "ts119612.signature.revocation",
          status: "pass",
        }),
        expect.objectContaining({
          id: "ts119612.signature.signer_trust",
          status: "pass",
        }),
      ]),
    );

    const jadesResponse = await app.inject({
      method: "POST",
      url: "/api/audit/artifact",
      payload: {
        content: jades,
        source: "fixture.jws",
        contentType: "application/jose",
        options: { strict: false },
      },
    });
    expect(jadesResponse.statusCode).toBe(200);
    expect(jadesResponse.json().result).toMatchObject({
      source: "fixture.jws",
      detected: { format: "jws", artifactKind: "json_lote" },
      ts119602: {
        checks: expect.arrayContaining([
          expect.objectContaining({
            id: "json_lote.signature.jades_cryptographic_verification_result",
            status: "pass",
          }),
        ]),
      },
      ts119602Coverage: {
        ledger: { total: 81 },
        completeVerdictEligible: false,
        requirements: expect.any(Array),
      },
    });
    expect(
      jadesResponse.json().result.ts119602Coverage.requirements,
    ).toHaveLength(81);

    const chainResponse = await app.inject({
      method: "POST",
      url: "/api/audit/certificate-chain",
      payload: {
        chain: ["malformed-certificate"],
        declaredRole: "access_ca_or_wrpac_provider",
      },
    });
    expect(chainResponse.statusCode).toBe(200);
    expect(chainResponse.json().assessment.chainStructurallyValid).toBe(false);

    const fixtureResponse = await app.inject({
      method: "POST",
      url: "/api/audit/fixture-readiness",
      payload: { lotl: JSON.parse(lotl), options: { fetch: false } },
    });
    expect(fixtureResponse.statusCode).toBe(200);
    expect(fixtureResponse.json()).toMatchObject({
      fixtureReadiness: { verdict: "not_checked" },
      fcafTrustedAuthorities: { scenarios: expect.any(Array) },
      negativeFixtureDescriptors: expect.any(Array),
    });
    await app.close();
  });

  it("audits ETSI TS 119 612 XML LoTL request content", async () => {
    const app = await buildServer();
    const content = await readFile("test/fixtures/lotl-ts119612.xml", "utf8");
    const response = await app.inject({
      method: "POST",
      url: "/api/audit/lotl",
      payload: { content, options: { fetch: false } },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().report).toMatchObject({
      input: { source: "request-body", kind: "xml" },
      summary: { totalPointers: 1, fetched: 0 },
      lotlAssessment: { detected: { artifactKind: "ts119612_xml_lotl" } },
    });
    await app.close();
  });

  it("audits an ETSI TS 119 612 XML LoTL URL without fetching its pointers", async () => {
    const app = await buildServer();
    const content = await readFile("test/fixtures/lotl-ts119612.xml", "utf8");
    globalThis.fetch = vi.fn(async () => new Response(content, {
      status: 200,
      headers: { "content-type": "application/xml" },
    })) as typeof fetch;

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/audit/url",
      payload: {
        url: "https://example.test/eu-lotl.xml",
        options: { fetch: false },
        context: { dereference: true },
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().report).toMatchObject({
      input: { source: "https://example.test/eu-lotl.xml", kind: "url" },
      summary: { totalPointers: 1, fetched: 0 },
      lotlAssessment: { fetch: { attempted: false } },
    });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    await app.close();
  });

  it("accepts explicit TS 119 602 contextual evidence without enabling network dereferencing", async () => {
    const app = await buildServer();
    const current = (
      await readFile("test/fixtures/ts119602-context-current.jws", "utf8")
    ).trim();
    const prior = structuredClone(parseCompactJades(current).parsedPayload) as {
      LoTE: {
        ListAndSchemeInformation: {
          LoTESequenceNumber: number;
          ListIssueDateTime: string;
        };
      };
    };
    prior.LoTE.ListAndSchemeInformation.LoTESequenceNumber = 1;
    prior.LoTE.ListAndSchemeInformation.ListIssueDateTime =
      "2026-01-01T00:00:00Z";
    globalThis.fetch = vi.fn();
    const response = await app.inject({
      method: "POST",
      url: "/api/audit/artifact",
      payload: {
        content: current,
        source: "current.jws",
        contentType: "application/jose",
        context: {
          dereference: false,
          priorArtifacts: [
            {
              content: JSON.stringify(prior),
              source: "prior.json",
              contentType: "application/json",
            },
          ],
          maxDereferences: 16,
          maxBytesPerArtifact: 1000000,
          concurrency: 2,
          maxTraversalDepth: 2,
          ts119602: {
            expiredServiceStatusUris: ["urn:example:status:expired"],
            resources: [
              {
                location: "https://operator.example.test/wallet-providers",
                sha256: "0".repeat(64),
                assertions: ["scheme_scope_and_context"],
                source: "review-record",
                checkedAt: "2026-07-21T00:00:00Z",
              },
            ],
            authoritative: {
              schemeOperator: {
                source: "official-register",
                checkedAt: "2026-07-21T00:00:00Z",
                names: ["JSON-Operator"],
                postalAddresses: [
                  { streetAddress: "1 Commission Street", country: "EU" },
                ],
                electronicAddresses: [
                  "mailto:operator@example.test",
                  "https://operator.example.test",
                ],
              },
            },
          },
        },
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().result).toMatchObject({
      ts119602: {
        checks: expect.arrayContaining([
          expect.objectContaining({
            id: "ts119602.scheme.sequence.history",
            status: "pass",
          }),
          expect.objectContaining({
            id: "ts119602.scheme.pointers.authentication",
            status: "not_checked",
          }),
          expect.objectContaining({
            id: "ts119602.context.bounds",
            status: "pass",
          }),
        ]),
      },
    });
    expect(globalThis.fetch).not.toHaveBeenCalled();

    const invalid = await app.inject({
      method: "POST",
      url: "/api/audit/artifact",
      payload: {
        content: current,
        context: { dereference: true, maxDereferences: 33 },
      },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toMatchObject({
      error: { code: "invalid_request" },
    });

    const invalidDepth = await app.inject({
      method: "POST",
      url: "/api/audit/artifact",
      payload: {
        content: current,
        context: { dereference: true, maxTraversalDepth: 9 },
      },
    });
    expect(invalidDepth.statusCode).toBe(400);
    const invalidAssertion = await app.inject({
      method: "POST",
      url: "/api/audit/artifact",
      payload: {
        content: current,
        context: {
          ts119602: {
            resources: [
              {
                location: "https://example.test/page",
                sha256: "0".repeat(64),
                assertions: ["invented_semantics"],
                source: "review",
                checkedAt: "2026-07-21T00:00:00Z",
              },
            ],
          },
        },
      },
    });
    expect(invalidAssertion.statusCode).toBe(400);
    await app.close();
  });

  it("renders Markdown from supplied report", async () => {
    const app = await buildServer();
    const report = {
      schemaVersion: 7,
      tool: { name: "we-build-tl-audit", version: "0.1.0" },
      generatedAt: "2026-07-16T00:00:00.000Z",
      input: { source: "request-body", kind: "json" },
      lotl: { pointerCount: 0, uniqueLocationCount: 0, duplicateLocations: [] },
      weBuildProfile: {
        recognized: false,
        recognitionReasons: [],
        listTypeCounts: {},
        roleCounts: {},
        pointerConsistency: {
          declaredMimeMismatches: 0,
          duplicateLocations: 0,
          pointersMissingServiceDigitalIdentities: 0,
          pointersMissingQualifiers: 0,
          pointerCertificatesParsed: 0,
          pointerCertificatesInvalidAtAssessment: 0,
        },
      },
      fixtureReadiness: {
        usableForWalletTrustFixture: false,
        verdict: "not_checked",
        checks: [],
        caveats: ["No referenced artifact was assessed."],
      },
      fcafTrustedAuthorities: { scenarios: [] },
      negativeFixtureDescriptors: [],
      summary: {
        totalPointers: 0,
        fetched: 0,
        fetchFailed: 0,
        xmlArtifacts: 0,
        jsonArtifacts: 0,
        unknownArtifacts: 0,
        ts119612: {
          conformant: 0,
          partiallyConformant: 0,
          nonConformant: 0,
          notApplicable: 0,
          notChecked: 0,
          unsupported: 0,
          inconclusive: 0,
          parseFailed: 0,
        },
        ts119602: {
          conformant: 0,
          partiallyConformant: 0,
          nonConformant: 0,
          notApplicable: 0,
          notChecked: 0,
          unsupported: 0,
          inconclusive: 0,
          parseFailed: 0,
        },
      },
      results: [],
    };
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/report/markdown",
      payload: { report },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().markdown).toContain("# Trust Inspector report — ");
    await app.close();
  });

  it("returns stable 400 error for invalid body", async () => {
    const app = await buildServer();
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/audit/url",
      payload: { options: {} },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: {
        code: "invalid_request",
        message: "Invalid request body.",
      },
    });
    await app.close();
  });

  it("returns format-specific LoTL parse errors", async () => {
    const app = await buildServer();
    const malformedXml = await app.inject({
      method: "POST",
      url: "/api/v1/lotl/parse",
      payload: { lotl: "<TrustServiceStatusList>" },
    });
    const malformedJson = await app.inject({
      method: "POST",
      url: "/api/v1/audit/json",
      payload: { lotl: "{" },
    });
    const xmlOnJsonEndpoint = await app.inject({
      method: "POST",
      url: "/api/v1/audit/json",
      payload: { lotl: "<TrustServiceStatusList/>" },
    });

    expect(malformedXml.statusCode).toBe(400);
    expect(malformedXml.json()).toMatchObject({ error: { code: "invalid_lotl_xml" } });
    expect(malformedJson.statusCode).toBe(400);
    expect(malformedJson.json()).toMatchObject({ error: { code: "invalid_lotl_json" } });
    expect(xmlOnJsonEndpoint.statusCode).toBe(400);
    expect(xmlOnJsonEndpoint.json()).toMatchObject({ error: { code: "invalid_lotl_json" } });

    const ordinaryLote = await readFile("test/fixtures/json-lote.json", "utf8");
    const header = Buffer.from(JSON.stringify({ alg: "RS256" })).toString("base64url");
    const unusableRow = JSON.parse(await readFile("test/fixtures/we-build-lotl-profile.json", "utf8"));
    unusableRow.LoTE.ListAndSchemeInformation.PointersToOtherLoTE.unshift({ LoTEQualifiers: [{ LoTEType: "http://uri.etsi.org/19602/LoTEType/EUWalletProvidersList" }] });
    const unusableResponse = await app.inject({
      method: "POST",
      url: "/api/audit/lotl",
      payload: { content: JSON.stringify(unusableRow), options: { fetch: false } },
    });
    expect(unusableResponse.statusCode).toBe(400);
    expect(unusableResponse.json()).toMatchObject({ error: { code: "invalid_lotl_json", message: expect.stringContaining("pointer 1") } });
    for (const lotl of ["{}", ordinaryLote, `${header}..AA`]) {
      const response = await app.inject({
        method: "POST",
        url: "/api/audit/lotl",
        payload: { content: lotl, options: { fetch: false } },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: "invalid_lotl_json" } });
    }
    await app.close();
  });

  it("serves loadable OpenAPI specs with required paths", async () => {
    const app = await buildServer();
    const yamlResponse = await app.inject({
      method: "GET",
      url: "/openapi.yaml",
    });
    const jsonResponse = await app.inject({
      method: "GET",
      url: "/openapi.json",
    });
    expect(yamlResponse.statusCode).toBe(200);
    expect(jsonResponse.statusCode).toBe(200);
    const parsedYaml = YAML.parse(yamlResponse.body);
    const parsedJson = jsonResponse.json();
    for (const path of [
      "/",
      "/health",
      "/healthz",
      "/api/v1/audit/url",
      "/api/v1/audit/json",
      "/api/v1/lotl/parse",
      "/api/v1/artifact/assess-url",
      "/api/v1/report/markdown",
      "/api/v1/report/export",
      "/api/audit/lotl",
      "/api/audit/artifact",
      "/api/audit/certificate-chain",
      "/api/audit/fixture-readiness",
      "/api/reports/markdown",
      "/docs",
    ]) {
      expect(parsedYaml.paths[path]).toBeDefined();
      expect(parsedJson.paths[path]).toBeDefined();
    }
    expect(parsedYaml.components.schemas.Ts119602ContextOptions).toEqual(
      parsedJson.components.schemas.Ts119602ContextOptions,
    );
    expect(
      parsedJson.components.schemas.Ts119612SignerEvidence.properties.revocation
        .required,
    ).toContain("signerFingerprintSha256");
    expect(
      parsedJson.components.schemas.Ts119602ContextOptions.properties
        .pointerSigners.items.$ref,
    ).toBe("#/components/schemas/TrustListPointerSignerEvidence");
    expect(
      parsedJson.components.schemas.AuditReport.properties.input.properties.kind.enum,
    ).toContain("xml");
    expect(
      parsedJson.components.schemas.ApiErrorResponse.properties.error.properties.code.enum,
    ).toEqual(expect.arrayContaining(["invalid_lotl", "invalid_lotl_json", "invalid_lotl_xml"]));
    expect(parsedJson.paths["/api/audit/lotl"].post.summary).toContain("XML");
    expect(
      parsedJson.paths["/api/v1/audit/url"].post.requestBody.content["application/json"].examples.euXml.value.url,
    ).toBe("https://ec.europa.eu/tools/lotl/eu-lotl.xml");
    expect(
      parsedJson.components.schemas.Ts119602ContextOptions.properties.ts119602
        .$ref,
    ).toBe("#/components/schemas/Ts119602ContextualEvidence");
    expect(
      parsedJson.components.schemas.Ts119602ResourceEvidence.required,
    ).toContain("sha256");
    expect(
      parsedJson.components.schemas.TrustListPointerSignerEvidence.required,
    ).toContain("location");
    expect(
      parsedJson.components.schemas.CertificateSummary.properties.source.enum,
    ).toContain("json_signature");
    expect(
      parsedJson.components.schemas.AuditReport.properties.schemaVersion.const,
    ).toBe(7);
    expect(
      parsedJson.components.schemas.AuditReport.properties.lotlAssessment.$ref,
    ).toBe("#/components/schemas/TrustedListAuditResult");
    expect(parsedJson.components.schemas.AuditReport.required).toContain("provenance");
    expect(parsedJson.components.schemas.AuditReport.properties.provenance.$ref).toBe(
      "#/components/schemas/AuditProvenance",
    );
    expect(
      parsedJson.components.schemas.TrustedListAuditResult.properties.provenance.$ref,
    ).toBe("#/components/schemas/AuditProvenance");
    expect(parsedJson.components.schemas.HealthResponse.properties.revisionSource.enum).toEqual([
      "embedded_build",
      "environment",
      "unavailable",
    ]);
    expect(parsedJson.components.schemas.AuditReport.required).not.toContain("lotlAssessment");
    expect(
      parsedJson.components.schemas.TrustedListAuditResult.required,
    ).toContain("referenceProfiles");
    expect(
      parsedJson.components.schemas.TrustedListAuditResult.properties
        .ts119612Coverage.$ref,
    ).toBe("#/components/schemas/Ts119612CoverageAudit");
    expect(
      parsedJson.components.schemas.Ts119612CoverageAudit.required,
    ).toContain("completeVerdictEligible");
    expect(
      parsedJson.components.schemas.TrustedListAuditResult.properties
        .ts119602Coverage.$ref,
    ).toBe("#/components/schemas/Ts119602CoverageAudit");
    expect(
      parsedJson.components.schemas.Ts119602CoverageAudit.required,
    ).toContain("completeVerdictEligible");
    expect(
      parsedJson.components.schemas.Ts119602CoverageAudit.properties.selection
        .required,
    ).toContain("schemeMode");
    expect(
      parsedJson.components.schemas.Ts119612RequirementCoverage.properties
        .outcome.enum,
    ).toContain("not_implemented");
    expect(
      parsedJson.components.schemas.ReferenceProfileAssessment.required,
    ).toContain("checks");
    expect(parsedJson.info.description).toContain(
      "pinned V1.1.1 XSD and offline catalog",
    );
    expect(parsedJson.paths["/api/audit/artifact"].post.description).toContain(
      "separate pinned offline XML Schema finding",
    );
    const documentedExample =
      parsedJson.paths["/api/v1/report/markdown"].post.requestBody.content[
        "application/json"
      ].examples.emptyReport.value;
    const exampleResponse = await app.inject({
      method: "POST",
      url: "/api/v1/report/markdown",
      payload: documentedExample,
    });
    expect(exampleResponse.statusCode).toBe(200);
    expect(exampleResponse.json().markdown).toContain("No lists were recorded in this scope.");
    await app.close();
  });

  it("uses request origin in served OpenAPI specs", async () => {
    const app = await buildServer();
    const headers = { host: "127.0.0.1:8088" };
    const yamlResponse = await app.inject({
      method: "GET",
      url: "/openapi.yaml",
      headers,
    });
    const jsonResponse = await app.inject({
      method: "GET",
      url: "/openapi.json",
      headers,
    });
    expect(YAML.parse(yamlResponse.body).servers[0].url).toBe(
      "http://127.0.0.1:8088",
    );
    expect(jsonResponse.json().servers[0].url).toBe("http://127.0.0.1:8088");
    await app.close();
  });

  it("uses PUBLIC_BASE_URL ahead of request origin", async () => {
    process.env.PUBLIC_BASE_URL = "https://audit.example.test/";
    const app = await buildServer();
    const response = await app.inject({
      method: "GET",
      url: "/openapi.json",
      headers: { host: "127.0.0.1:8088" },
    });
    expect(response.json().servers[0].url).toBe("https://audit.example.test");
    await app.close();
  });

  it("uses env audit defaults when request options are omitted", async () => {
    process.env.AUDIT_FETCH = "false";
    process.env.AUDIT_CONCURRENCY = "2";
    process.env.AUDIT_TIMEOUT_MS = "500";
    const app = await buildServer();
    const lotl = JSON.parse(await readFile("test/fixtures/lotl.json", "utf8"));
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/audit/json",
      payload: { lotl },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().report.summary).toMatchObject({
      fetched: 0,
      fetchFailed: 0,
      unknownArtifacts: 3,
    });
    await app.close();
  });

  it("serves Stoplight Elements docs HTML inside the Credimi chrome", async () => {
    const app = await buildServer();
    const response = await app.inject({ method: "GET", url: "/docs" });
    expect(response.statusCode).toBe(200);
    expect(response.body).toContain("@stoplight/elements@9.0.0");
    expect(response.body).toContain('apiDescriptionUrl="/openapi.yaml"');
    expect(response.body).toContain('href="/favicon.svg"');
    expect(response.body).toContain('href="/assets/style.css"');
    expect(response.body).toContain('class="topbar"');
    expect(response.body).toContain('class="hero-band"');
    expect(response.body).toContain('<div class="footer-sub-bar">Proudly developed by <a href="https://forkbomb.solutions/" target="_blank" rel="noopener">ForkBomb BV</a></div>');
    expect(
      response.body.split("This app is part of <strong>Credimi Extras</strong>.").length - 1,
    ).toBe(2);
    expect(response.body).not.toContain("<style>");
    await app.close();
  });

  it("serves the local audit interface and its assets", async () => {
    const app = await buildServer();
    const [page, css, script, favicon, sharedCss, negativeLogo, interFont, monoFont] =
      await Promise.all([
        app.inject({ method: "GET", url: "/" }),
        app.inject({ method: "GET", url: "/assets/audit-ui.css" }),
        app.inject({ method: "GET", url: "/assets/audit-ui.js" }),
        app.inject({ method: "GET", url: "/favicon.svg" }),
        app.inject({ method: "GET", url: "/assets/style.css" }),
        app.inject({ method: "GET", url: "/assets/credimi_logo_negative.svg" }),
        app.inject({ method: "GET", url: "/assets/fonts/InterVariable.ttf" }),
        app.inject({ method: "GET", url: "/assets/fonts/SourceCodeProVariable.ttf" }),
      ]);
    expect(page.statusCode).toBe(200);
    expect(page.headers["content-type"]).toContain("text/html");
    expect(page.body).toContain('id="lotl-url"');
    expect(page.body).toContain("ETSI TS 119 612 XML LoTL");
    expect(page.body).toContain("Upload LoTL XML, JSON, or JWS file");
    expect(page.body).toContain('accept="application/xml,text/xml,application/json,application/jose,.xml,.json,.jws"');
    expect(page.body).toContain("Advanced options");
    expect(page.body).toContain("/assets/audit-ui.js");
    expect(page.body).toContain('rel="icon" href="/favicon.svg"');
    expect(page.body.indexOf('href="/assets/style.css"')).toBeLessThan(
      page.body.indexOf('href="/assets/audit-ui.css"'),
    );
    expect(page.body).toContain(
      '<a class="topbar-brand" href="/"><img class="topbar-logo" src="/assets/credimi_logo.svg" alt="Credimi" width="32" height="32" /><span class="topbar-project-title">EUDI Trust Inspector</span></a>',
    );
    for (const link of ['href="/">Home', 'href="/docs">API docs', 'href="/openapi.yaml">OpenAPI', 'href="https://github.com/ForkbombEu/eudi-trust-inspector"']) {
      expect(page.body).toContain(link);
    }
    expect(page.body).toContain('class="hero-band"');
    expect(page.body).toContain('<div class="result-output" id="json-panel" role="tabpanel" aria-labelledby="json-tab" hidden>');
    expect(page.body).toContain('id="copy-json" type="button" aria-label="Copy to clipboard"');
    expect(page.body).toContain('id="download-json" type="button"');
    expect(page.body).toContain('id="json-view-status"');
    expect(page.body).not.toContain("Copy JSON");
    expect(page.body).toContain('class="alert alert-destructive alert-floating" id="form-alert" role="alert" hidden');
    expect(page.body).toContain('src="/assets/credimi_logo_negative.svg"');
    expect(page.body).toContain('src="/assets/credimi_logo-transp_white.svg"');
    expect(page.body).not.toContain('class="eyebrow"');
    expect(page.body).not.toContain("<style>");
    expect(css.headers["content-type"]).toContain("text/css");
    expect(css.body).toContain(".credimi-extras-bar");
    expect(script.headers["content-type"]).toContain("application/javascript");
    expect(script.body).toContain("/api/v1/runs");
    expect(script.body).toContain("choose an XML or JSON file");
    expect(script.body).toContain("Fixture readiness");
    expect(script.body).toContain("FCAF trusted authorities");
    expect(script.body).toContain("Negative fixture descriptors");
    expect(script.body).toContain("Fetched TrustedList:");
    expect(script.body).toContain("artifact.ts119602?.checks");
    expect(script.body).toContain("createCheckTable");
    expect(script.body).toContain("rowsPerPage = 100");
    expect(script.body).toContain("Preview: first");
    expect(script.body).toContain("Downloaded the complete JSON");
    for (const id of ["json-result", "markdown-result"]) {
      expect(page.body).toContain(
        `<pre id="${id}" class="shiki catppuccin-frappe p-4 w-full min-h-0 grow h-full overflow-auto code-display-scroller scrollbar-on-dark text-sm transition-all max-h-[350px]" tabindex="0"`,
      );
    }
    expect(favicon.headers["content-type"]).toContain("image/svg+xml");
    expect(favicon.rawPayload).toEqual(
      await readFile(new URL("../brand/logos/credimi_logo.svg", import.meta.url)),
    );
    expect(sharedCss.headers["content-type"]).toContain("text/css");
    expect(negativeLogo.headers["content-type"]).toContain("image/svg+xml");
    for (const [font, name] of [[interFont, "InterVariable.ttf"], [monoFont, "SourceCodeProVariable.ttf"]] as const) {
      expect(font.statusCode).toBe(200);
      expect(font.headers["content-type"]).toContain("font/ttf");
      expect(font.rawPayload).toEqual(
        await readFile(new URL(`../brand/fonts/${name}`, import.meta.url)),
      );
    }
    expect(() => new Function(script.body)).not.toThrow();
    await app.close();
  });
});

function expectIdunionFindings(result: TrustedListAuditResult): void {
  expect(result.detected).toMatchObject({ format: "xml", artifactKind: "xml_lote" });
  expect(result.ts119602Classification).toMatchObject({ binding: "unknown", bindingStatus: "unsupported" });
  expect(result.ts119602.checks).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: "ts119602.binding.supported", status: "fail" }),
    expect.objectContaining({ id: "xml_lote.structure.xml_binding", status: "fail" }),
    expect.objectContaining({
      id: "ts119602.service.name",
      status: "fail",
      severity: "error",
      evidence: expect.objectContaining({ serviceCount: 5, invalidServiceCount: 4, blankNameCount: 3, nestedNameCount: 2 }),
    }),
    expect.objectContaining({
      id: "ts119602.entity.first_information_uri_sharing",
      status: "warn",
      severity: "warning",
      evidence: expect.objectContaining({ sharedUriCount: 1, affectedEntityCount: 2 }),
    }),
  ]));
}

class TestElement {
  children: TestElement[] = [];
  listeners = new Map<string, (event: { preventDefault(): void }) => void | Promise<void>>();
  files: unknown[] = [];
  value = "";
  checked = false;
  disabled = false;
  hidden = false;
  className = "";
  id = "";
  type = "";
  attributes = new Map<string, string>();
  textContent = "";

  addEventListener(type: string, listener: (event: { preventDefault(): void }) => void | Promise<void>): void {
    this.listeners.set(type, listener);
  }

  append(...children: TestElement[]): void {
    this.children.push(...children);
  }

  replaceChildren(...children: TestElement[]): void {
    this.children = children;
  }

  scrollIntoView(): void {}

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  clicks = 0;

  click(): void {
    this.clicks += 1;
  }
}

async function renderLotlFindingGroups(script: string, report: AuditReport, markdown = "") {
  const elements = new Map<string, TestElement>();
  const element = (id: string): TestElement => {
    const existing = elements.get(id) ?? new TestElement();
    elements.set(id, existing);
    return existing;
  };
  const document = {
    getElementById: element,
    querySelectorAll: () => [],
    createElement: () => new TestElement(),
    addEventListener: () => {},
  };
  element("lotl-url").value = "https://example.test/lotl.json";
  element("timeout-ms").value = "1000";
  element("json-checks").checked = true;
  element("fetch-pointers").checked = true;
  element("concurrency").value = "4";
  const run = {
    id: "run-api-test-000000001",
    createdAt: "2026-12-03T09:00:00.000Z",
    target: "lotl",
    source: { kind: "url", url: "https://example.test/lotl.json" },
    tool: { version: "0.0.0-test", revision: null },
    counts: { total: 0, byStatus: {}, unresolved: 0 },
    response: { report, markdown },
  };
  const request = async (url: string) => new Response(JSON.stringify(url.endsWith("/history") ? { runs: [run] } : { run }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
  const window = { location: { pathname: "/", origin: "http://api.test" }, history: { pushState: () => {} }, addEventListener: () => {} };
  new Function("document", "window", "fetch", "navigator", script)(document, window, request, {});
  await element("audit-form").listeners.get("submit")?.({ preventDefault: () => {} });
  const groups = element("findings-result").children
    .filter((group) => group.className.split(" ").includes("result-group"));
  return { groups, element };
}

function findByClass(element: TestElement, className: string): TestElement[] {
  return [
    ...(element.className.split(" ").includes(className) ? [element] : []),
    ...element.children.flatMap((child) => findByClass(child, className)),
  ];
}

function elementText(element: TestElement): string {
  return [element.textContent, ...element.children.map(elementText)].join(" ");
}
