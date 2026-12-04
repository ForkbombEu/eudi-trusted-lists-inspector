import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { assessArtifactContent } from "../src/audit.js";
import { parseXml } from "../src/xml/parse.js";
import {
  extractTs119612StatusSnapshot,
  extractTs119612StatusSnapshots,
  type Ts119612StatusSnapshot,
} from "../src/xml/ts119612StatusChronology.js";
import { inspectTs119612DigitalIdentity } from "../src/xml/ts119612ServiceSemantics.js";
import { assessTs119612TspServices } from "../src/xml/ts119612TspServices.js";

// The four Credimi fixtures are the saved sequence-2 and sequence-3 EAA/QEAA
// artifacts from evidence/current-review. They preserve the real
// ListIssueDateTime, ServiceStatus and StatusStartingTime values: the
// country-only sequence-3 reissue did not introduce a new service status.
const EAA_PRIOR = "test/fixtures/ts119612-chronology-eaa-sequence-2.xml";
const EAA_CURRENT = "test/fixtures/ts119612-chronology-eaa-sequence-3.xml";
const QEAA_PRIOR = "test/fixtures/ts119612-chronology-qeaa-sequence-2.xml";
const QEAA_CURRENT = "test/fixtures/ts119612-chronology-qeaa-sequence-3.xml";
const RECOGNISED = "http://uri.etsi.org/TrstSvc/TrustedList/Svcstatus/recognisedatnationallevel";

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

  it("matches an X509SKI-only successor against the predecessor certificate for the same identity (clause 5.5.3)", async () => {
    const [prior, current] = await Promise.all([snapshot(EAA_PRIOR), readFile(EAA_CURRENT, "utf8")]);
    const document = parseXml(current).document;
    if (!document) throw new Error("Current fixture did not parse as XML.");
    const namespace = document.documentElement.namespaceURI ?? "http://uri.etsi.org/02231/v2#";
    const information = document.getElementsByTagNameNS(namespace, "ServiceInformation")[0];
    const identity = inspectTs119612DigitalIdentity(
      information?.getElementsByTagNameNS(namespace, "ServiceDigitalIdentity")[0],
      namespace,
    );
    const ski = identity.certificates[0]?.subjectKeyIdentifier;
    if (!ski) throw new Error("EAA fixture certificate has no SubjectKeyIdentifier.");
    const successorSki = withServiceInformation(current, (service) => service.replace(
      /<X509Certificate>[^<]+<\/X509Certificate>/,
      `<X509SKI>${Buffer.from(ski, "hex").toString("base64")}</X509SKI>`,
    ));
    const finding = await statusStart(successorSki, [prior]);

    expect(finding).toMatchObject({
      status: "pass",
      evidence: expect.objectContaining({
        predecessorRelation: "immediate_predecessor",
        unchangedStatus: true,
      }),
    });
  });

  it("reports the new-service fail without borrowing another same-type service's prior state", async () => {
    const [prior, current, qeaa] = await Promise.all([
      snapshot(EAA_PRIOR),
      readFile(EAA_CURRENT, "utf8"),
      readFile(QEAA_CURRENT, "utf8"),
    ]);
    const qeaaService = /<ServiceInformation>[\s\S]*?<\/ServiceInformation>/.exec(qeaa)?.[0];
    const otherCertificate = qeaaService
      ? /<X509Certificate>([^<]+)<\/X509Certificate>/.exec(qeaaService)?.[1]
      : undefined;
    if (!otherCertificate) throw new Error("QEAA fixture certificate is missing.");
    const newIdentity = withServiceInformation(current, (service) => service.replace(
      /<X509Certificate>[^<]+<\/X509Certificate>/,
      `<X509Certificate>${otherCertificate}</X509Certificate>`,
    ));
    const finding = await statusStart(newIdentity, [prior]);

    expect(finding).toMatchObject({
      status: "fail",
      evidence: expect.objectContaining({
        newOrChangedStatus: true,
        priorStatus: null,
        priorStatusStart: null,
      }),
    });
  });

  it("fails a backdated service whose type is absent from the immediate predecessor (clause 5.5.5)", async () => {
    const [prior, current] = await Promise.all([snapshot(EAA_PRIOR), readFile(EAA_CURRENT, "utf8")]);
    const newType = current.replace(
      "<ServiceTypeIdentifier>http://uri.etsi.org/TrstSvc/Svctype/EAA<",
      "<ServiceTypeIdentifier>http://uri.etsi.org/TrstSvc/Svctype/EAA/Pub-EAA<",
    );
    const finding = await statusStart(newType, [prior]);

    expect(finding).toMatchObject({
      status: "fail",
      severity: "error",
      evidence: expect.objectContaining({
        predecessorRelation: "immediate_predecessor",
        newOrChangedStatus: true,
        priorServicePresent: false,
        priorSource: EAA_PRIOR,
      }),
    });
  });

  it("does not take a sibling list with the same type and territory as the predecessor", async () => {
    const [eaaPrior, qeaaCurrent, eaaPriorXml, eaaCurrent] = await Promise.all([
      snapshot(EAA_PRIOR),
      readFile(QEAA_CURRENT, "utf8"),
      readFile(EAA_PRIOR, "utf8"),
      readFile(EAA_CURRENT, "utf8"),
    ]);
    expect(await statusStart(qeaaCurrent, [eaaPrior])).toMatchObject({
      status: "not_checked",
      evidence: expect.objectContaining({ comparablePredecessorCount: 0, missingInput: expect.stringContaining("prior version of this TS 119 612 TL") }),
    });

    const withoutDistributionPoints = (xml: string) => xml.replace(/<DistributionPoints>[\s\S]*?<\/DistributionPoints>/, "");
    const finding = await statusStart(withoutDistributionPoints(eaaCurrent), [snapshotXml(withoutDistributionPoints(eaaPriorXml), "eaa-without-distribution-points.xml")]);
    expect(finding).toMatchObject({ status: "pass", evidence: expect.objectContaining({ unchangedStatus: true }) });
  });

  it("reports inconclusive when the predecessor has no comparably identified service of the same type", async () => {
    const [priorXml, current] = await Promise.all([readFile(EAA_PRIOR, "utf8"), readFile(EAA_CURRENT, "utf8")]);
    const priorWithoutIdentity = withServiceInformation(priorXml, (service) => service.replace(
      /<ServiceDigitalIdentity>[\s\S]*?<\/ServiceDigitalIdentity>/,
      "<ServiceDigitalIdentity/>",
    ));
    const finding = await statusStart(current, [snapshotXml(priorWithoutIdentity, "prior-without-identity.xml")]);

    expect(finding).toMatchObject({
      status: "inconclusive",
      severity: "warning",
      evidence: expect.objectContaining({
        missingInput: "comparable predecessor ServiceDigitalIdentity representation",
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

  it("corroborates a backdated status change with the previous state recorded in the list's own ServiceHistory (clause 5.5.5, Annex G.3)", async () => {
    const prior = await snapshot(EAA_PRIOR);
    const changed = (await readFile(EAA_CURRENT, "utf8"))
      .replace("Svcstatus/recognisedatnationallevel</ServiceStatus>", "Svcstatus/deprecatedatnationallevel</ServiceStatus>")
      .replace("2026-09-18T14:03:25Z</StatusStartingTime>", "2026-11-01T00:00:00Z</StatusStartingTime>");

    const recorded = await statusStart(withHistory(changed, [[RECOGNISED, "2026-09-18T14:03:25Z"]]), [prior]);
    expect(recorded).toMatchObject({ status: "fail", evidence: expect.objectContaining({ newOrChangedStatus: true, historyCorroboratesChange: true }) });

    const notRecorded = await statusStart(withHistory(changed, [[RECOGNISED, "2026-08-01T00:00:00Z"]]), [prior]);
    expect(notRecorded).toMatchObject({
      status: "inconclusive",
      evidence: expect.objectContaining({ contradictoryHistory: true, contradiction: expect.stringContaining("not among this service's ServiceHistory") }),
    });
  });

  it("does not call a service new when its own ServiceHistory records states the immediate predecessor lacks", async () => {
    const prior = await snapshot(EAA_PRIOR);
    const newType = (await readFile(EAA_CURRENT, "utf8")).replace(
      "<ServiceTypeIdentifier>http://uri.etsi.org/TrstSvc/Svctype/EAA<",
      "<ServiceTypeIdentifier>http://uri.etsi.org/TrstSvc/Svctype/EAA/Pub-EAA<",
    );
    const finding = await statusStart(withHistory(newType, [[RECOGNISED, "2026-08-01T00:00:00Z"]]), [prior]);

    expect(finding).toMatchObject({
      status: "inconclusive",
      evidence: expect.objectContaining({ contradictoryHistory: true, contradiction: expect.stringContaining("may have been carried from another list") }),
    });
  });

  it("bridges a missing immediate predecessor with an earlier version and the list's own ServiceHistory (clause 5.5.5, Annex G.3)", async () => {
    const [priorXml, current] = await Promise.all([readFile(EAA_PRIOR, "utf8"), readFile(EAA_CURRENT, "utf8")]);
    const sequenceOne = snapshotXml(priorXml.replace("<TSLSequenceNumber>2<", "<TSLSequenceNumber>1<"), "eaa-sequence-1.xml");

    for (const xml of [current, withHistory(current, [[RECOGNISED, "2026-08-01T00:00:00Z"]])]) {
      expect(await statusStart(xml, [sequenceOne])).toMatchObject({
        status: "pass",
        evidence: expect.objectContaining({ predecessorRelation: "earlier_predecessor", priorSequenceNumber: 1, unchangedStatus: true, inListHistoryChecked: true }),
      });
    }

    // A state effective after the carried-over date means the status changed and returned in between.
    const intermediate = await statusStart(withHistory(current, [[RECOGNISED, "2026-10-01T00:00:00Z"]]), [sequenceOne]);
    expect(intermediate).toMatchObject({
      status: "inconclusive",
      evidence: expect.objectContaining({ missingInput: "comparable TL with TSLSequenceNumber 2" }),
    });
    expect(intermediate?.message).toContain("ServiceHistoryInstance 1");

    const withoutSequence = (xml: string) => xml.replace("<TSLSequenceNumber>3</TSLSequenceNumber>", "");
    const prior = await snapshot(EAA_PRIOR);
    expect(await statusStart(withoutSequence(current), [prior])).toMatchObject({
      status: "pass",
      evidence: expect.objectContaining({ predecessorRelation: "latest_supplied" }),
    });
    expect(await statusStart(withoutSequence(withHistory(current, [[RECOGNISED, "2026-10-01T00:00:00Z"]])), [prior])).toMatchObject({
      status: "inconclusive",
    });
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
        missingInput: expect.stringContaining("prior version of this TS 119 612 TL"),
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
        missingInput: expect.stringContaining("prior version of this TS 119 612 TL"),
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

function withServiceInformation(xml: string, transform: (service: string) => string): string {
  const start = xml.indexOf("<ServiceInformation>");
  const end = xml.indexOf("</ServiceInformation>", start);
  if (start < 0 || end < 0) throw new Error("ServiceInformation block is missing.");
  return `${xml.slice(0, start)}${transform(xml.slice(start, end))}${xml.slice(end)}`;
}

/** Append a ServiceHistory with the given [status, start] instances, newest first, after the first ServiceInformation. */
function withHistory(xml: string, instances: ReadonlyArray<readonly [string, string]>): string {
  const end = xml.indexOf("</ServiceInformation>") + "</ServiceInformation>".length;
  const history = instances.map(([status, start]) => [
    "<ServiceHistoryInstance>",
    "<ServiceTypeIdentifier>http://uri.etsi.org/TrstSvc/Svctype/EAA</ServiceTypeIdentifier>",
    "<ServiceName><Name xml:lang=\"en\">Earlier state</Name></ServiceName>",
    "<ServiceDigitalIdentity/>",
    `<ServiceStatus>${status}</ServiceStatus>`,
    `<StatusStartingTime>${start}</StatusStartingTime>`,
    "</ServiceHistoryInstance>",
  ].join("")).join("");
  return `${xml.slice(0, end)}<ServiceHistory>${history}</ServiceHistory>${xml.slice(end)}`;
}
