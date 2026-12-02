import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { assessArtifactContent } from "../src/audit.js";
import { parseXml } from "../src/xml/parse.js";
import {
  extractTs119612StatusSnapshot,
  extractTs119612StatusSnapshots,
  type Ts119612StatusSnapshot,
} from "../src/xml/ts119612StatusChronology.js";
import { assessTs119612TspServices } from "../src/xml/ts119612TspServices.js";

// The four Credimi fixtures are the saved sequence-2 and sequence-3 EAA/QEAA
// artifacts from evidence/current-review. They preserve the real
// ListIssueDateTime, ServiceStatus and StatusStartingTime values: the
// country-only sequence-3 reissue did not introduce a new service status.
const EAA_PRIOR = "test/fixtures/ts119612-chronology-eaa-sequence-2.xml";
const EAA_CURRENT = "test/fixtures/ts119612-chronology-eaa-sequence-3.xml";
const QEAA_PRIOR = "test/fixtures/ts119612-chronology-qeaa-sequence-2.xml";
const QEAA_CURRENT = "test/fixtures/ts119612-chronology-qeaa-sequence-3.xml";

describe("ETSI TS 119 612 clause 5.5.5 status-start chronology", () => {
  it("passes an unchanged status and effective date carried into the real Credimi EAA sequence-3 successor (clause 5.5.5, Annex G.3)", async () => {
    const [prior, current] = await Promise.all([snapshot(EAA_PRIOR), readFile(EAA_CURRENT, "utf8")]);
    const finding = await statusStart(current, [prior]);

    expect(finding).toMatchObject({
      status: "pass",
      severity: "info",
      evidence: expect.objectContaining({
        statusTransitionHistoryChecked: true,
        predecessorRelation: "immediate_predecessor",
        unchangedStatus: true,
        priorStatusStart: "2026-09-18T14:03:25Z",
        priorSource: EAA_PRIOR,
      }),
    });
    expect(finding?.message).toContain("did not introduce a new current status");
  });

  it("passes an unchanged qualified status through the real Credimi QEAA sequence-3 successor (clause 5.5.5)", async () => {
    const [prior, current] = await Promise.all([snapshot(QEAA_PRIOR), readFile(QEAA_CURRENT, "utf8")]);
    const finding = await statusStart(current, [prior]);

    expect(finding).toMatchObject({
      status: "pass",
      evidence: expect.objectContaining({
        predecessorRelation: "immediate_predecessor",
        unchangedStatus: true,
        priorStatus: "http://uri.etsi.org/TrstSvc/TrustedList/Svcstatus/granted",
        priorStatusStart: "2026-09-18T14:12:07Z",
      }),
    });
  });

  it("fails a newly introduced status backdated relative to its notifying publication (clause 5.5.5)", async () => {
    const prior = await snapshot(EAA_PRIOR);
    const current = (await readFile(EAA_CURRENT, "utf8"))
      .replace(
        "Svcstatus/recognisedatnationallevel</ServiceStatus>",
        "Svcstatus/deprecatedatnationallevel</ServiceStatus>",
      )
      .replace("2026-09-18T14:03:25Z</StatusStartingTime>", "2026-11-01T00:00:00Z</StatusStartingTime>");
    const finding = await statusStart(current, [prior]);

    expect(finding).toMatchObject({
      status: "fail",
      severity: "error",
      evidence: expect.objectContaining({
        statusTransitionHistoryChecked: true,
        predecessorRelation: "immediate_predecessor",
        newOrChangedStatus: true,
        priorStatus: "http://uri.etsi.org/TrstSvc/TrustedList/Svcstatus/recognisedatnationallevel",
        priorSource: EAA_PRIOR,
      }),
    });
    expect(finding?.message).toContain("5.5.5");
  });

  it("passes a valid on-time new status whose effective date is the re-issuance date (clause 5.5.5)", async () => {
    const prior = await snapshot(EAA_PRIOR);
    const current = (await readFile(EAA_CURRENT, "utf8"))
      .replace(
        "Svcstatus/recognisedatnationallevel</ServiceStatus>",
        "Svcstatus/deprecatedatnationallevel</ServiceStatus>",
      )
      .replace("2026-09-18T14:03:25Z</StatusStartingTime>", "2026-12-02T13:49:36Z</StatusStartingTime>");
    const finding = await statusStart(current, [prior]);

    expect(finding).toMatchObject({
      status: "pass",
      evidence: expect.objectContaining({
        predecessorRelation: "not_required",
        localSyntaxValid: true,
      }),
    });
  });

  it("fails malformed UTC and a missing mandatory status starting time locally", async () => {
    const current = await readFile(EAA_CURRENT, "utf8");
    const malformed = current.replace(
      "2026-09-18T14:03:25Z</StatusStartingTime>",
      "2026-09-18T14:03:25</StatusStartingTime>",
    );
    const missing = current.replace(/<StatusStartingTime>.*?<\/StatusStartingTime>/, "");

    expect(await statusStart(malformed)).toMatchObject({ status: "fail", severity: "error" });
    expect(await statusStart(missing)).toMatchObject({
      status: "fail",
      message: expect.stringContaining("mandatory"),
    });
  });

  it("reports a future effective date as inconclusive rather than inventing a 5.5.5 verdict", async () => {
    const current = (await readFile(EAA_CURRENT, "utf8"))
      .replace("2026-09-18T14:03:25Z</StatusStartingTime>", "2027-01-01T00:00:00Z</StatusStartingTime>");
    const finding = await statusStart(current);

    expect(finding).toMatchObject({
      status: "inconclusive",
      severity: "warning",
      evidence: expect.objectContaining({
        futureEffectiveDate: true,
        interpretationAmbiguity: "future current-status effective date",
      }),
    });
  });

  it("reports contradictory predecessor instances without choosing one as the introducing publication (clause 5.5.5)", async () => {
    const [prior, current] = await Promise.all([snapshot(EAA_PRIOR), readFile(EAA_CURRENT, "utf8")]);
    const contradictory = (await readFile(EAA_PRIOR, "utf8"))
      .replace(
        "Svcstatus/recognisedatnationallevel</ServiceStatus>",
        "Svcstatus/deprecatedatnationallevel</ServiceStatus>",
      )
      .replace("2026-09-18T14:03:25Z</StatusStartingTime>", "2026-10-01T00:00:00Z</StatusStartingTime>");
    const second = await snapshotXml(contradictory, "conflicting-sequence-2.xml");
    const finding = await statusStart(current, [prior, second]);

    expect(finding).toMatchObject({
      status: "inconclusive",
      severity: "warning",
      evidence: expect.objectContaining({
        statusTransitionHistoryChecked: true,
        contradictoryHistory: true,
      }),
    });
  });

  it("keeps a single backdated snapshot not_checked and names the missing predecessor evidence", async () => {
    const finding = await statusStart(await readFile(EAA_CURRENT, "utf8"));

    expect(finding).toMatchObject({
      status: "not_checked",
      severity: "warning",
      evidence: expect.objectContaining({
        statusTransitionHistoryChecked: false,
        missingInput: expect.stringContaining("comparable prior TS 119 612 TL"),
      }),
    });
  });

  it("keeps a locally on-time single snapshot decidable without predecessor evidence", async () => {
    const current = (await readFile(EAA_CURRENT, "utf8"))
      .replace("2026-09-18T14:03:25Z</StatusStartingTime>", "2026-12-02T13:49:36Z</StatusStartingTime>");
    const finding = await statusStart(current);

    expect(finding).toMatchObject({
      status: "pass",
      evidence: expect.objectContaining({ predecessorRelation: "not_required" }),
    });
  });

  it("ignores malformed supplied predecessor artifacts instead of failing the assessment", async () => {
    const current = await readFile(EAA_CURRENT, "utf8");
    const snapshots = extractTs119612StatusSnapshots([
      { content: "not xml", source: "malformed-prior.xml" },
      { content: '{"ListIssueDateTime":"2026-09-18T14:03:25Z"}', source: "prior.json" },
    ]);
    const finding = await statusStart(current, snapshots);

    expect(snapshots).toEqual([]);
    expect(finding).toMatchObject({
      status: "not_checked",
      evidence: expect.objectContaining({
        predecessorCount: 0,
        missingInput: expect.stringContaining("comparable prior TS 119 612 TL"),
      }),
    });
  });

  it("wires supplied prior artifacts through the shared assessment core", async () => {
    const [current, prior] = await Promise.all([
      readFile(EAA_CURRENT, "utf8"),
      readFile(EAA_PRIOR, "utf8"),
    ]);
    const result = await assessArtifactContent({
      content: current,
      source: "credimi-eaa-sequence-3.xml",
      contentType: "application/vnd.etsi.tsl+xml",
      strict: false,
      includeJsonLoteChecks: false,
      timeoutMs: 5_000,
      context: {
        dereference: false,
        priorArtifacts: [{
          content: prior,
          source: "credimi-eaa-sequence-2.xml",
          contentType: "application/vnd.etsi.tsl+xml",
        }],
      },
    });
    const finding = result.ts119612.checks.find((check) => check.id === "ts119612.service.1.1.status_start");

    expect(finding).toMatchObject({
      status: "pass",
      evidence: expect.objectContaining({
        statusTransitionHistoryChecked: true,
        unchangedStatus: true,
        priorSource: "credimi-eaa-sequence-2.xml",
      }),
    });
  });
});

async function statusStart(
  xml: string,
  predecessors: Ts119612StatusSnapshot[] = [],
) {
  const document = parseXml(xml).document;
  if (!document) throw new Error("Fixture did not parse as XML.");
  const assessment = assessTs119612TspServices(
    document,
    "ts119612_xml_tsl",
    new Date("2026-12-03T00:00:00Z"),
    { statusChronologyPredecessors: predecessors },
  );
  return assessment.checks.find((check) => check.id === "ts119612.service.1.1.status_start");
}

async function snapshot(path: string): Promise<Ts119612StatusSnapshot> {
  return snapshotXml(await readFile(path, "utf8"), path);
}

function snapshotXml(xml: string, source: string): Ts119612StatusSnapshot {
  const extracted = extractTs119612StatusSnapshot(xml, source);
  if (!extracted) throw new Error(`Could not extract a TS 119 612 status snapshot from ${source}.`);
  return extracted;
}
