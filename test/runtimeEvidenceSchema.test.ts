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
});
