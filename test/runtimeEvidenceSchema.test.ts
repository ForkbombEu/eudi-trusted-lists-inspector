import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { buildServer } from "../src/api/server.js";
import { createBuildInfo } from "../src/provenance.js";

describe("runtime evidence API schema", () => {
  it("rejects malformed runtime evidence with 400 instead of a server error", async () => {
    const app = await buildServer({ build: createBuildInfo({ version: "0.0.0-test" }) });
    const response = await app.inject({
      method: "POST",
      url: "/api/audit/artifact",
      payload: {
        content: "<TrustServiceStatusList xmlns=\"http://uri.etsi.org/02231/v2#\"/>",
        contentType: "application/xml",
        context: { runtime: { evaluationTime: "2026-12-02T12:00:00Z" } },
      },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: "invalid_request" } });
    await app.close();
  });

  it("accepts a bounded runtime fixture and attaches the result", async () => {
    const app = await buildServer({ build: createBuildInfo({ version: "0.0.0-test" }) });
    const content = await readFile("test/fixtures/json-lote.json", "utf8");
    const runtime = JSON.parse(await readFile("test/fixtures/aptitude-runtime-evidence.json", "utf8"));
    runtime.candidate.artifactSha256 = createHash("sha256").update(content).digest("hex");
    const response = await app.inject({
      method: "POST",
      url: "/api/audit/artifact",
      payload: {
        content,
        source: runtime.candidate.artifactLocation,
        contentType: "application/json",
        profile: {
          id: "aptitude-pr135-1941b7f",
          requestedLoteType: "http://uri.etsi.org/19602/LoTEType/EUPIDProvidersList",
        },
        context: { runtime },
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().result.aptitudeRuntime).toMatchObject({ status: "accepted" });
    await app.close();
  });

  it("attaches every checked-in example evidence file to the pilot LoTE through the artifact API", async () => {
    const app = await buildServer({ build: createBuildInfo({ version: "0.0.0-test" }) });
    const json = async (path: string) => JSON.parse(await readFile(path, "utf8")) as unknown;
    const response = await app.inject({
      method: "POST",
      url: "/api/audit/artifact",
      payload: {
        content: await readFile("test/fixtures/aptitude-pilot-pid.jwt", "utf8"),
        source: "test/fixtures/aptitude-pilot-pid.jwt",
        contentType: "application/jwt",
        profile: {
          id: "aptitude-pr135-1941b7f",
          requestedLoteType: "http://uri.etsi.org/19602/LoTEType/EUPIDProvidersList",
          signerMaterial: await json("test/fixtures/aptitude-pilot-pid-signer-material.json"),
        },
        context: {
          aptitudeTrustContext: await json("test/fixtures/aptitude-trust-context.json"),
          ts119615: await json("test/fixtures/ts119615-credential-boundary.json"),
          runtime: await json("test/fixtures/aptitude-runtime-evidence.json"),
        },
      },
    });
    expect(response.statusCode).toBe(200);
    const { result } = response.json();
    expect(result.aptitudeProfile.checks.find((check: { id: string }) => check.id === "aptitude.pr135.signature.verification").status).toBe("pass");
    expect(result.aptitudeTrustContext).toBeDefined();
    expect(result.ts119615Coverage.input.evaluationTime).toBe("2026-12-02T12:00:00Z");
    expect(result.aptitudeRuntime).toMatchObject({ status: "accepted" });
    await app.close();
  });
});
