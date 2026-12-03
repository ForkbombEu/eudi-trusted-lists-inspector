import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildServer } from "../src/api/server.js";
import { createBuildInfo } from "../src/provenance.js";
import { RunStore } from "../src/runs/runStore.js";

const originalFetch = globalThis.fetch;
const directories: string[] = [];

afterEach(async () => {
  globalThis.fetch = originalFetch;
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function serverWithStore(maxBytes = 64 * 1024 * 1024, directory?: string) {
  const dataDir = directory ?? (await mkdtemp(join(tmpdir(), "inspector-runs-")));
  if (!directory) directories.push(dataDir);
  const app = await buildServer({ build: createBuildInfo({ version: "9.9.9-test", embeddedRevision: "a".repeat(40) }), runStore: new RunStore(dataDir, maxBytes) });
  return { app, dataDir };
}

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

describe("saved audit runs", () => {
  it("saves an uploaded LoTL run that survives a restart, with its content and history", async () => {
    const lotl = await readFile("test/fixtures/lotl.json", "utf8");
    const { app, dataDir } = await serverWithStore();
    const created = await app.inject({
      method: "POST",
      url: "/api/v1/runs",
      payload: { target: "lotl", content: lotl, fileName: "lotl.json", contentType: "application/json", options: { fetch: false } },
    });
    expect(created.statusCode).toBe(201);
    const run = created.json().run;
    expect(run.id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(created.headers.location).toBe(`/runs/${run.id}`);
    expect(run).toMatchObject({
      formatVersion: 1,
      target: "lotl",
      source: { kind: "content", fileName: "lotl.json", contentType: "application/json" },
      contentSha256: sha256(lotl),
      contentBytes: Buffer.byteLength(lotl),
      tool: { version: "9.9.9-test", revision: "a".repeat(40) },
    });
    expect(run.counts.total).toBeGreaterThan(0);
    expect(run.response.report.results).toBeDefined();
    expect(typeof run.response.markdown).toBe("string");
    await app.close();

    // A new process on the same DATA_DIR (a redeployment) serves the same run.
    const { app: restarted } = await serverWithStore(undefined, dataDir);
    const fetched = await restarted.inject({ method: "GET", url: `/api/v1/runs/${run.id}` });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json().run).toEqual(run);

    const content = await restarted.inject({ method: "GET", url: `/api/v1/runs/${run.id}/content` });
    expect(content.statusCode).toBe(200);
    expect(content.body).toBe(lotl);
    expect(content.headers["content-type"]).toContain("application/json");
    expect(content.headers["content-disposition"]).toBe('attachment; filename="lotl.json"');

    const rerun = await restarted.inject({ method: "POST", url: `/api/v1/runs/${run.id}/rerun` });
    expect(rerun.statusCode).toBe(201);
    const second = rerun.json().run;
    expect(second.id).not.toBe(run.id);
    expect(second.contentSha256).toBe(run.contentSha256);
    expect(second.request).toEqual(run.request);

    const history = await restarted.inject({ method: "GET", url: `/api/v1/runs/${run.id}/history` });
    expect(history.json().runs.map((entry: { id: string }) => entry.id).sort()).toEqual([run.id, second.id].sort());
    expect(history.json().runs[0]).not.toHaveProperty("response");
    await restarted.close();
  });

  it("shares one history between a URL run and an upload of the same bytes, and keeps other sources apart", async () => {
    const xml = await readFile("test/fixtures/tsl-valid-ish.xml", "utf8");
    globalThis.fetch = vi.fn(async () => new Response(xml, { status: 200, headers: { "content-type": "application/xml" } })) as typeof fetch;
    const { app } = await serverWithStore();
    const byUrl = (await app.inject({ method: "POST", url: "/api/v1/runs", payload: { target: "artifact", url: "https://example.test/tl.xml" } })).json().run;
    expect(byUrl.source).toEqual({ kind: "url", url: "https://example.test/tl.xml" });
    expect(byUrl.contentSha256).toBe(sha256(xml));
    expect(byUrl.contentBytes).toBeUndefined();
    expect(byUrl.response.result.provenance.tool.version).toBe("9.9.9-test");

    const byUpload = (await app.inject({ method: "POST", url: "/api/v1/runs", payload: { target: "artifact", content: xml, fileName: "tl.xml" } })).json().run;
    const other = (await app.inject({ method: "POST", url: "/api/v1/runs", payload: { target: "artifact", content: `${xml}\n` } })).json().run;

    const history = (await app.inject({ method: "GET", url: `/api/v1/runs/${byUrl.id}/history` })).json().runs.map((entry: { id: string }) => entry.id);
    expect(history.sort()).toEqual([byUrl.id, byUpload.id].sort());
    const otherHistory = (await app.inject({ method: "GET", url: `/api/v1/runs/${other.id}/history` })).json().runs;
    expect(otherHistory.map((entry: { id: string }) => entry.id)).toEqual([other.id]);
    expect((await app.inject({ method: "GET", url: `/api/v1/runs/${byUrl.id}/content` })).statusCode).toBe(404);
    await app.close();
  });

  it("serves the run page for a saved run and 404 for an unknown one", async () => {
    const lotl = await readFile("test/fixtures/lotl.json", "utf8");
    const { app } = await serverWithStore();
    const run = (await app.inject({ method: "POST", url: "/api/v1/runs", payload: { target: "lotl", content: lotl, options: { fetch: false } } })).json().run;
    const page = await app.inject({ method: "GET", url: `/runs/${run.id}` });
    expect(page.statusCode).toBe(200);
    expect(page.headers["content-type"]).toContain("text/html");
    expect(page.body).toContain('id="run-history"');
    const missing = await app.inject({ method: "GET", url: "/runs/AAAAAAAAAAAAAAAAAAAAAA" });
    expect(missing.statusCode).toBe(404);
    expect(missing.body).toContain('id="form-alert"');
    await app.close();
  });

  it("answers run_not_found for unknown, malformed and path-traversal IDs", async () => {
    const { app } = await serverWithStore();
    for (const id of ["AAAAAAAAAAAAAAAAAAAAAA", "not-a-run", "..%2F..%2Fpackage.json"]) {
      for (const suffix of ["", "/history"]) {
        const response = await app.inject({ method: "GET", url: `/api/v1/runs/${id}${suffix}` });
        expect(response.statusCode).toBe(404);
        expect(response.json().error.code).toBe("run_not_found");
      }
      expect((await app.inject({ method: "POST", url: `/api/v1/runs/${id}/rerun` })).statusCode).toBe(404);
    }
    await app.close();
  });

  it("refuses to save a run over RUN_MAX_BYTES and writes nothing", async () => {
    const lotl = await readFile("test/fixtures/lotl.json", "utf8");
    const { app, dataDir } = await serverWithStore(1024);
    const response = await app.inject({ method: "POST", url: "/api/v1/runs", payload: { target: "lotl", content: lotl, options: { fetch: false } } });
    expect(response.statusCode).toBe(413);
    expect(response.json().error.code).toBe("run_too_large");
    await expect(readFile(join(dataDir, "runs"), "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    await app.close();
  });

  it("rejects a request with both or neither of url and content", async () => {
    const { app } = await serverWithStore();
    for (const payload of [{ target: "lotl" }, { target: "lotl", url: "https://example.test/lotl.json", content: "{}" }]) {
      expect((await app.inject({ method: "POST", url: "/api/v1/runs", payload })).statusCode).toBe(400);
    }
    await app.close();
  });
});
