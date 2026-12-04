import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { assessArtifactContent, runAuditFromContent } from "../src/audit.js";
import { renderMarkdownReport } from "../src/report/markdownReport.js";
import {
  TS119615_EXTERNAL_CREDENTIAL_VERIFIER_CONTRACT,
  TS119615_REQUIREMENTS,
  TS119615_STANDARD,
  WE_BUILD_TS119615_CONTRACT,
  assessTs119615Consumption,
  type Ts119615CoverageAssessment,
  type Ts119615ConsumptionEvidence,
} from "../src/standards/ts119615Coverage.js";

const EAA = "http://uri.etsi.org/TrstSvc/Svctype/EAA";
const EAA_Q = "http://uri.etsi.org/TrstSvc/Svctype/EAA/Q";
const GRANTED = "http://uri.etsi.org/TrstSvc/TrustedList/Svcstatus/granted";

function base(overrides: Partial<Ts119615ConsumptionEvidence> = {}): Ts119615ConsumptionEvidence {
  return {
    evaluationTime: "2026-12-02T12:00:00Z",
    requestedServiceType: "EAA/Q",
    authentication: {
      lotl: { status: "granted", subStatus: "EUTL_VERIFICATION_PASSED" },
      tl: { status: "granted", subStatus: "EUTL_VERIFICATION_PASSED" },
      runtime: { outcome: "accepted", currentAtEvaluation: true },
    },
    services: [{
      serviceTypeIdentifier: EAA_Q,
      serviceStatus: GRANTED,
      currentAtEvaluation: true,
      matching: { outcome: "matched", mode: "direct_identity", subjectMatched: true },
    }],
    attestation: {
      assessed: true,
      requiredQualifiedTypeIndication: true,
      hasRequiredQualifiedTypeIndication: true,
      credential: { source: "caller_supplied", outcome: "valid" },
    },
    serviceAuthorisation: { present: true, source: "authenticated LOTL pointer to this TL" },
    ...overrides,
  };
}

function check(result: Ts119615CoverageAssessment, id: string) {
  return result.checks.find((entry) => entry.id === id);
}

describe("ETSI TS 119 615 V1.4.1 consumption coverage", () => {
  it("pins the ETSI edition and keeps the WE BUILD contract separate", () => {
    const result = assessTs119615Consumption({});
    expect(result.standard).toMatchObject({ document: "ETSI TS 119 615", version: "V1.4.1", edition: "01.04.01", publicationDate: "2026-05" });
    expect(result.editionPins.selectedEdition).toContain("V1.4.1");
    expect(result.editionPins.weBuildContract.version).toBe("V1.3.1");
    expect(result.editionPins.substitution).toBe("none");
    expect(TS119615_STANDARD.url).toContain("119615");
    expect(WE_BUILD_TS119615_CONTRACT.note).toContain("not silently substituted");
  });

  it("points every ledger requirement at a test, symbol or fixture that exists", async () => {
    const unresolved: string[] = [];
    for (const pointer of TS119615_REQUIREMENTS.flatMap((requirement) => requirement.testPointers)) {
      const [file, name] = pointer.split("#");
      const text = await readFile(file, "utf8").catch(() => undefined);
      const found = text !== undefined && (name === undefined || (file.startsWith("test/")
        ? text.includes(`it("${name}"`) || text.includes(`describe("${name}"`)
        : text.includes(`function ${name}(`)));
      if (!found) unresolved.push(pointer);
    }
    expect(unresolved).toEqual([]);
  });

  it("does not qualify an EAA service merely because its path is valid", () => {
    const result = assessTs119615Consumption(base({
      services: [{
        serviceTypeIdentifier: EAA,
        serviceStatus: GRANTED,
        currentAtEvaluation: true,
        matching: { outcome: "matched", mode: "issuing_ca_path" },
        issuingCaPath: { outcome: "valid", source: "caller_supplied" },
      }],
      authentication: { ...base().authentication, callerPath: { outcome: "valid", source: "caller_supplied" } },
    }));
    expect(result.axes.qeaaDetermination).toMatchObject({ outcome: "fail", pilotOnly: true });
    expect(result.checks.find((entry) => entry.id === "ts119615.qeaa.service_type")).toMatchObject({ status: "fail" });
    expect(result.axes.credentialValidity).toMatchObject({ outcome: "pass", source: "caller_supplied" });
    expect(result.axes.pilotAuthority).toBe("not_established");
  });

  it("rejects a withdrawn service at the evaluation time", () => {
    const result = assessTs119615Consumption(base({
      services: [{
        serviceTypeIdentifier: EAA_Q,
        serviceStatus: "http://uri.etsi.org/TrstSvc/TrustedList/Svcstatus/withdrawn",
        currentAtEvaluation: false,
        matching: { outcome: "matched", mode: "direct_identity" },
      }],
    }));
    expect(check(result, "ts119615.service.type_status")).toMatchObject({ status: "fail" });
    expect(result.axes.qeaaDetermination.outcome).toBe("fail");
    expect(result.axes.qeaaDetermination.historicalEntitlement).toBe(false);
  });

  it("qualifies a withdrawn service only with authenticated history", () => {
    const missing = assessTs119615Consumption(base({
      services: [{
        serviceTypeIdentifier: EAA_Q,
        serviceStatus: GRANTED,
        currentAtEvaluation: false,
        matching: { outcome: "matched", mode: "direct_identity" },
      }],
      history: { required: true, supplied: false, authenticated: false },
    }));
    expect(check(missing, "ts119615.history.withdrawal")).toMatchObject({ status: "not_checked" });
    expect(missing.axes.qeaaDetermination.historicalEntitlement).toBe(false);

    const authenticated = assessTs119615Consumption(base({
      services: [{
        serviceTypeIdentifier: EAA_Q,
        serviceStatus: "withdrawn",
        currentAtEvaluation: false,
        matching: { outcome: "matched", mode: "direct_identity" },
      }],
      history: { required: true, supplied: true, authenticated: true, establishesWithdrawalEntitlement: true, source: "authenticated prior TL" },
    }));
    expect(check(authenticated, "ts119615.history.withdrawal")).toMatchObject({ status: "pass" });
    expect(authenticated.axes.qeaaDetermination).toMatchObject({ outcome: "fail", historicalEntitlement: true });
    expect(authenticated.axes.qeaaDetermination.detail).toContain("earlier entitlement");
  });

  it("keeps direct identity matching separate from an issuing-CA path", () => {
    const direct = assessTs119615Consumption(base());
    expect(direct.axes.serviceMatching).toMatchObject({ outcome: "pass", mode: "direct_identity", directIdentitySeparateFromCaPath: true });
    expect(direct.checks.find((entry) => entry.id === "ts119615.service.certificate_matching")?.message).toContain("No issuing-CA anchor rule");

    const caPath = assessTs119615Consumption(base({
      services: [{
        serviceTypeIdentifier: EAA_Q,
        currentAtEvaluation: true,
        matching: { outcome: "matched", mode: "issuing_ca_path" },
        issuingCaPath: { outcome: "valid", source: "caller_supplied" },
      }],
    }));
    expect(caPath.axes.serviceMatching).toMatchObject({ outcome: "pass", mode: "issuing_ca_path" });

    const mismatch = assessTs119615Consumption(base({
      services: [{
        serviceTypeIdentifier: EAA_Q,
        currentAtEvaluation: true,
        matching: { outcome: "unmatched", mode: "direct_identity", subjectMatched: false, keyMatched: false },
      }],
    }));
    expect(mismatch.axes.serviceMatching.outcome).toBe("fail");

    const conflicting = assessTs119615Consumption(base({
      services: [{
        serviceTypeIdentifier: EAA_Q,
        currentAtEvaluation: true,
        matching: { outcome: "ambiguous", mode: "direct_identity", conflictingEntries: 2 },
      }],
    }));
    expect(conflicting.axes.serviceMatching.outcome).toBe("inconclusive");
    expect(conflicting.axes.qeaaDetermination.outcome).not.toBe("pass");
  });

  it("does not match through an invalid or unchecked issuing-CA path, an unrelated CA, or several matching entries", () => {
    const viaCa = (issuingCaPath?: "valid" | "invalid" | "not_checked", outcome: "matched" | "unmatched" = "matched") => assessTs119615Consumption(base({
      services: [{
        serviceTypeIdentifier: EAA_Q,
        serviceStatus: GRANTED,
        currentAtEvaluation: true,
        matching: { outcome, mode: "issuing_ca_path" },
        ...(issuingCaPath ? { issuingCaPath: { outcome: issuingCaPath, source: "caller_supplied" as const } } : {}),
      }],
    }));
    expect(viaCa("valid").axes.qeaaDetermination).toMatchObject({ outcome: "pass", reason: "pilot_qualified" });
    expect(viaCa("invalid").axes.serviceMatching.outcome).toBe("fail");
    expect(viaCa("invalid").axes.qeaaDetermination).toMatchObject({ outcome: "fail", reason: "service_matching_failed" });
    expect(viaCa("not_checked").axes.serviceMatching.outcome).toBe("inconclusive");
    expect(viaCa(undefined).axes.qeaaDetermination.outcome).not.toBe("pass");
    expect(viaCa("valid", "unmatched").axes.qeaaDetermination).toMatchObject({ outcome: "fail", reason: "service_matching_failed" });

    const matched = { serviceTypeIdentifier: EAA_Q, serviceStatus: GRANTED, currentAtEvaluation: true, matching: { outcome: "matched" as const, mode: "direct_identity" as const } };
    const twoEntries = assessTs119615Consumption(base({ services: [matched, { ...matched }] }));
    expect(twoEntries.axes.serviceMatching).toMatchObject({ outcome: "inconclusive" });
    expect(twoEntries.axes.serviceMatching.detail).toContain("2 supplied service entries");
    expect(twoEntries.axes.qeaaDetermination.outcome).not.toBe("pass");
  });

  it("keeps authentication and runtime acceptance on separate axes", () => {
    const result = assessTs119615Consumption(base({
      authentication: {
        lotl: { status: "granted", subStatus: "EUTL_VERIFICATION_PASSED" },
        tl: { status: "granted", subStatus: "EUTL_VERIFICATION_PASSED", warnings: ["WARNING_EUTL_NEXTUPDATE_PASSED"] },
        runtime: { outcome: "refused", reason: "overdue current TL", overdue: true, currentAtEvaluation: false },
      },
    }));
    expect(result.axes.authentication.outcome).toBe("pass");
    expect(result.axes.authentication.warnings).toContain("WARNING_EUTL_NEXTUPDATE_PASSED");
    expect(result.axes.runtimeAcceptance).toMatchObject({ outcome: "fail", usableTrustContext: false });
    expect(result.checks.find((entry) => entry.id === "ts119615.authentication.runtime_separation")?.evidence).toMatchObject({
      tlSubStatus: "EUTL_VERIFICATION_PASSED",
      warnings: ["WARNING_EUTL_NEXTUPDATE_PASSED"],
    });
    expect(result.axes.qeaaDetermination).toMatchObject({ outcome: "fail", reason: "runtime_not_accepted" });
  });

  it("reports missing source authorisation, a stale list and a not-yet-valid list without inventing passes", () => {
    const missingAuth = assessTs119615Consumption(base({ authentication: {} }));
    expect(missingAuth.axes.authentication.outcome).toBe("not_checked");
    expect(missingAuth.axes.runtimeAcceptance.outcome).toBe("not_checked");
    expect(missingAuth.axes.qeaaDetermination.outcome).not.toBe("pass");

    const deniedSource = assessTs119615Consumption(base({ serviceAuthorisation: { present: false, source: "LOTL pointer review", detail: "the TL does not list this provider" } }));
    expect(check(deniedSource, "ts119615.service.authorisation")).toMatchObject({ status: "fail" });
    expect(deniedSource.axes.qeaaDetermination).toMatchObject({ outcome: "fail", reason: "service_authorisation_missing" });
    const noSourceEvidence = assessTs119615Consumption(base({ serviceAuthorisation: undefined }));
    expect(check(noSourceEvidence, "ts119615.service.authorisation")).toMatchObject({ status: "not_checked" });
    expect(noSourceEvidence.axes.qeaaDetermination).toMatchObject({ outcome: "not_checked", reason: "service_authorisation_not_established" });

    const stale = assessTs119615Consumption(base({
      authentication: {
        tl: { status: "granted", subStatus: "EUTL_VERIFICATION_PASSED", warnings: ["WARNING_EUTL_NEXTUPDATE_PASSED"] },
        runtime: { outcome: "refused", reason: "overdue", overdue: true },
      },
    }));
    expect(stale.axes.runtimeAcceptance.usableTrustContext).toBe(false);
    expect(stale.axes.authentication.outcome).toBe("pass");
    expect(stale.axes.qeaaDetermination.outcome).not.toBe("pass");

    const notYetValid = assessTs119615Consumption(base({
      authentication: {
        tl: { status: "granted", subStatus: "EUTL_VERIFICATION_PASSED" },
        runtime: { outcome: "refused", reason: "not yet valid", notYetValid: true },
      },
    }));
    expect(notYetValid.axes.runtimeAcceptance).toMatchObject({ outcome: "fail", usableTrustContext: false });
  });

  it("reports the 4.12 gate as not assessed for list-only input", () => {
    const result = assessTs119615Consumption({ listOnly: true, evaluationTime: "2026-12-02T12:00:00Z" });
    expect(result.input.listOnly).toBe(true);
    expect(result.axes.qeaaDetermination).toMatchObject({ outcome: "not_checked", pilotOnly: true });
    expect(result.axes.qeaaDetermination.detail).toContain("4.12");
    expect(result.checks.find((entry) => entry.id === "ts119615.qeaa.attestation_content")).toMatchObject({ status: "not_checked" });
    expect(result.requirements.find((entry) => entry.requirementId === "ts119615.qeaa.attestation_content")?.status).toBe("missing_input");
  });

  it("rejects a valid attestation without the required qualified-type indication", () => {
    const result = assessTs119615Consumption(base({
      attestation: {
        assessed: true,
        requiredQualifiedTypeIndication: true,
        hasRequiredQualifiedTypeIndication: false,
        credential: { source: "caller_supplied", outcome: "valid" },
      },
    }));
    expect(result.checks.find((entry) => entry.id === "ts119615.qeaa.attestation_content")).toMatchObject({ status: "fail" });
    expect(result.axes.qeaaDetermination).toMatchObject({ outcome: "fail", historicalEntitlement: false });
  });

  it("keeps a fully supported positive flow distinct from unsupported steps and labels caller evidence", () => {
    const positive = assessTs119615Consumption(base());
    expect(positive.axes.qeaaDetermination).toMatchObject({ outcome: "pass", pilotOnly: true });
    expect(positive.axes.credentialValidity).toMatchObject({ outcome: "pass", source: "caller_supplied" });
    expect(positive.axes.credentialValidity.detail).toContain("not Inspector-verified");
    expect(positive.axes.pilotAuthority).toBe("not_established");
    expect(positive.ledger.notImplemented).toBe(0);
    expect(positive.ledger.partial).toBeGreaterThan(0);
    expect(positive.requirements.filter((entry) => entry.status === "partial").length).toBeGreaterThan(0);
    expect(positive.checks.some((entry) => entry.id === "ts119615.pilot.authority" && entry.status === "not_checked")).toBe(true);

    const incomplete = assessTs119615Consumption(base({ attestation: undefined }));
    expect(incomplete.axes.qeaaDetermination.outcome).toBe("not_checked");
    expect(incomplete.ledger.missingInput).toBeGreaterThan(0);
  });

  it("does not qualify an EAA/Q service whose current status is not granted (PRO-4.6.4-09)", () => {
    const notified = "http://uri.etsi.org/TrstSvc/TrustedList/Svcstatus/notified";
    const [service] = base().services!;
    const result = assessTs119615Consumption(base({ services: [{ ...service!, serviceStatus: notified }] }));
    expect(result.axes.serviceEligibility.outcome).toBe("pass");
    expect(result.axes.qeaaDetermination).toMatchObject({ outcome: "fail", reason: "service_status_not_granted" });
  });

  it("does not pass QEAA without a resolved certificate-to-service match", () => {
    const result = assessTs119615Consumption(base({
      services: [{
        serviceTypeIdentifier: EAA_Q,
        serviceStatus: GRANTED,
        currentAtEvaluation: true,
      }],
    }));
    expect(result.axes.serviceMatching.outcome).toBe("not_checked");
    expect(result.axes.qeaaDetermination).toMatchObject({ outcome: "not_checked", reason: "service_matching_not_established" });
  });

  it("does not pass QEAA when the 4.12 attestation content was not assessed", () => {
    const result = assessTs119615Consumption(base({
      attestation: {
        assessed: false,
        credential: { source: "caller_supplied", outcome: "valid" },
      },
    }));
    expect(result.checks.find((entry) => entry.id === "ts119615.qeaa.attestation_content")).toMatchObject({ status: "not_checked" });
    expect(result.axes.qeaaDetermination.outcome).not.toBe("pass");
  });

  it("does not let any TL status string count as authentication success", () => {
    const result = assessTs119615Consumption(base({
      authentication: {
        lotl: { status: "granted", subStatus: "EUTL_VERIFICATION_PASSED" },
        tl: { status: "INDETERMINATE", subStatus: "EUTL_VERIFICATION_FAILED" },
        runtime: { outcome: "accepted", currentAtEvaluation: true },
      },
    }));
    expect(result.checks.find((entry) => entry.id === "ts119615.authentication.tl")).toMatchObject({ status: "fail" });
    expect(result.axes.authentication.outcome).toBe("fail");
    expect(result.axes.qeaaDetermination.outcome).toBe("fail");
  });

  it("does not pass QEAA with missing authentication or matching evidence", () => {
    const result = assessTs119615Consumption({
      evaluationTime: "2026-12-02T12:00:00Z",
      requestedServiceType: "EAA/Q",
      services: [{
        serviceTypeIdentifier: EAA_Q,
        serviceStatus: GRANTED,
        currentAtEvaluation: true,
      }],
      attestation: {
        assessed: false,
        credential: { source: "caller_supplied", outcome: "valid" },
      },
    });
    expect(result.axes.authentication.outcome).toBe("not_checked");
    expect(result.axes.serviceMatching.outcome).toBe("not_checked");
    expect(result.axes.qeaaDetermination.outcome).not.toBe("pass");
  });

  it("requires an allowed current service status and an evaluation time", () => {
    const missingStatus = assessTs119615Consumption(base({
      services: [{
        serviceTypeIdentifier: EAA_Q,
        currentAtEvaluation: true,
        matching: { outcome: "matched", mode: "direct_identity" },
      }],
    }));
    expect(missingStatus.checks.find((entry) => entry.id === "ts119615.service.type_status")).toMatchObject({ status: "not_checked" });
    expect(missingStatus.axes.qeaaDetermination.outcome).not.toBe("pass");

    const deprecated = assessTs119615Consumption(base({
      services: [{
        serviceTypeIdentifier: EAA_Q,
        serviceStatus: "http://uri.etsi.org/TrstSvc/TrustedList/Svcstatus/deprecatedatnationallevel",
        currentAtEvaluation: true,
        matching: { outcome: "matched", mode: "direct_identity" },
      }],
    }));
    expect(deprecated.checks.find((entry) => entry.id === "ts119615.service.type_status")).toMatchObject({ status: "fail" });
    expect(deprecated.axes.qeaaDetermination.outcome).not.toBe("pass");

    const noEvaluationTime = assessTs119615Consumption(base({
      evaluationTime: undefined,
      services: [{
        serviceTypeIdentifier: EAA_Q,
        serviceStatus: GRANTED,
        withdrawnAt: "2026-12-02T12:00:00Z",
        matching: { outcome: "matched", mode: "direct_identity" },
      }],
    }));
    expect(noEvaluationTime.checks.find((entry) => entry.id === "ts119615.service.type_status")).toMatchObject({ status: "not_checked" });
    expect(noEvaluationTime.axes.qeaaDetermination.outcome).not.toBe("pass");
  });

  it("compares date-times numerically and honours StatusStartingTime", () => {
    const timezoneWithdrawal = assessTs119615Consumption(base({
      evaluationTime: "2026-12-02T12:00:00Z",
      services: [{
        serviceTypeIdentifier: EAA_Q,
        serviceStatus: GRANTED,
        currentAtEvaluation: true,
        withdrawnAt: "2026-12-02T13:00:00+02:00",
        matching: { outcome: "matched", mode: "direct_identity" },
      }],
    }));
    expect(timezoneWithdrawal.checks.find((entry) => entry.id === "ts119615.service.type_status")).toMatchObject({ status: "fail" });
    expect(timezoneWithdrawal.axes.qeaaDetermination.outcome).not.toBe("pass");

    const notYetEffective = assessTs119615Consumption(base({
      evaluationTime: "2026-12-02T12:00:00Z",
      services: [{
        serviceTypeIdentifier: EAA_Q,
        serviceStatus: GRANTED,
        currentAtEvaluation: true,
        statusStartingTime: "2026-12-02T13:00:00Z",
        matching: { outcome: "matched", mode: "direct_identity" },
      }],
    }));
    expect(notYetEffective.checks.find((entry) => entry.id === "ts119615.service.type_status")).toMatchObject({ status: "fail" });
    expect(notYetEffective.axes.qeaaDetermination.outcome).not.toBe("pass");
  });

  it("attaches the edition-pinned ledger to an audit and renders it in Markdown", async () => {
    const content = await readFile("test/fixtures/json-lote.json", "utf8");
    const audit = (target: string) => assessArtifactContent({
      content,
      source: "local-json-lote",
      contentType: "application/json",
      strict: false,
      includeJsonLoteChecks: true,
      context: { ts119615: { target: { source: target }, listOnly: true, evaluationTime: "2026-12-02T12:00:00Z" } },
    });
    const result = await audit("local-json-lote");
    expect(result.ts119615Coverage).toMatchObject({
      standard: { version: "V1.4.1" },
      editionPins: { substitution: "none" },
      axes: { qeaaDetermination: { outcome: "not_checked", pilotOnly: true } },
    });
    expect((await audit("https://lists.example.test/another-list")).ts119615Coverage).toBeUndefined();

    const lotl = await readFile("test/fixtures/lotl.json", "utf8");
    const report = await runAuditFromContent(lotl, {
      concurrency: 1,
      timeoutMs: 1_000,
      strict: false,
      includeJsonLoteChecks: false,
      fetch: false,
    }, "0.0.0-test");
    report.json.results[0].ts119615Coverage = assessTs119615Consumption({ listOnly: true });
    const markdown = renderMarkdownReport(report.json);
    expect(markdown).toContain("ETSI TS 119 615 V1.4.1 consumption coverage");
    expect(markdown).toMatch(/- \*\*Ledger:\*\* total \d+; implemented \d+/);
    expect(markdown).toContain("4.12");
  });

  it("documents the external credential-verifier contract and reads the boundary fixture", async () => {
    expect(TS119615_EXTERNAL_CREDENTIAL_VERIFIER_CONTRACT.input.length).toBeGreaterThanOrEqual(4);
    expect(TS119615_EXTERNAL_CREDENTIAL_VERIFIER_CONTRACT.output).toEqual(expect.arrayContaining([
      "signatureIntegrity (verified|invalid|not_checked) with algorithm and signed bytes",
      "pathResult (valid|invalid|not_checked) and the anchor actually used",
    ]));
    const boundary = JSON.parse(await readFile("test/fixtures/ts119615-credential-boundary.json", "utf8")) as Ts119615ConsumptionEvidence;
    const result = assessTs119615Consumption(boundary);
    expect(result.input.listOnly).toBe(true);
    expect(result.axes.qeaaDetermination.outcome).toBe("not_checked");
    expect(result.axes.runtimeAcceptance).toMatchObject({ outcome: "fail", usableTrustContext: false });
    expect(result.axes.authentication.warnings).toContain("WARNING_EUTL_NEXTUPDATE_PASSED");
  });
});
