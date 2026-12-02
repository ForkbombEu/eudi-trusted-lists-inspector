import type { CheckResult } from "../src/types.js";

function check(
  id: string,
  status: CheckResult["status"],
  category: CheckResult["category"],
  message: string,
  evidence?: unknown,
  severity: CheckResult["severity"] = "info",
): CheckResult {
  return { id, category, status, severity, message, ...(evidence === undefined ? {} : { evidence }) };
}

/**
 * Deterministic reproduction of the IDunion QEAA result described in the
 * review package: 57 failed, 3 warnings, 378 passed, 87 not applicable,
 * 19 not checked and 13 inconclusive check records (557 total).
 */
export function exampleCheckSet(): CheckResult[] {
  const checks: CheckResult[] = [];
  for (let index = 1; index <= 57; index += 1) {
    checks.push(check(`example.fail.${index}`, "fail", "structure", `Failed rule ${index}.`, undefined, "error"));
  }
  for (let index = 1; index <= 3; index += 1) {
    checks.push(check(`example.warn.${index}`, "warn", "structure", `Warning ${index}.`, undefined, "warning"));
  }
  for (let index = 1; index <= 378; index += 1) {
    checks.push(check(`example.pass.${index}`, "pass", "profile", `Passed rule ${index}.`));
  }

  // 87 not-applicable records: 4 Annex H.4 + 1 distribution + 1 pointer
  // authentication + 13 TSP extensions + 65 service optionals + 1 profile +
  // 1 EUDI RI + 1 WE BUILD distribution reference.
  for (const name of ["enveloped", "document_reference", "transforms", "canonicalization"]) {
    checks.push(check(`signature.annex_h4.${name}`, "not_applicable", "xades", "This signature constraint is not applicable to the selected XML profile."));
  }
  checks.push(check("ts119612.scheme.distribution_points", "not_applicable", "structure", "DistributionPoints is optional and is not present."));
  checks.push(check("ts119612.scheme.pointers.authentication", "not_applicable", "structure", "Pointed-list authentication is not applicable because no pointer is present."));
  for (let tsp = 1; tsp <= 13; tsp += 1) {
    checks.push(check(`ts119612.tsp.${tsp}.extensions`, "not_applicable", "services", "TSP information extensions are optional and absent."));
  }
  for (let service = 1; service <= 13; service += 1) {
    for (const field of ["scheme_definition", "supply_points", "tsp_definition", "extensions", "unspecified_definition"]) {
      checks.push(check(`ts119612.service.${service}.1.${field}`, "not_applicable", "services", `${field} is optional or does not apply.`));
    }
  }
  checks.push(check("profile.ts119602_applicability", "not_applicable", "profile", "Embedded profile evidence did not select this as a TS 119 602 alternative-binding LoTE."));
  checks.push(check("eudi_ri.ts119612.applicability", "not_applicable", "profile", "No explicit EUDI RI reference-profile signal was found."));
  checks.push(check("we_build.ts119612.distribution_references", "not_applicable", "profile", "Distribution-index checks are not applicable to this member TL."));

  // 19 not-checked records: 5 signature/context records + 13 histories +
  // the coverage aggregate.
  checks.push(check(
    "signature.signer_trust",
    "not_checked",
    "signature",
    "Signer trust was not checked because no explicit trusted signer certificate set was supplied.",
    { signer: "embedded-only" },
  ));
  checks.push(check("ts119612.signature.algorithm_policy", "not_checked", "signature", "The applicable ETSI TS 119 312 policy was not resolved.", undefined, "warning"));
  checks.push(check("ts119612.signature.certificate_path", "not_checked", "signature", "The TLSO certificate path was not checked because no separate trust anchors were supplied."));
  checks.push(check("ts119612.signature.revocation", "not_checked", "signature", "Revocation was not checked because no explicit revocation evidence was supplied."));
  checks.push(check("ts119612.signature.signer_trust", "not_checked", "signature", "No separate trusted fingerprint or certificate path anchor was supplied."));
  for (let service = 1; service <= 13; service += 1) {
    checks.push(check(`ts119612.service.${service}.1.history.structure`, "not_checked", "structure", "ServiceHistory is absent; local evidence cannot establish whether a previous state should have been retained.", { service }));
  }
  checks.push(check(
    "ts119612.coverage.complete",
    "not_checked",
    "profile",
    "A complete TS 119 612 verdict is blocked by 45 partial, 8 not-implemented, and 4 non-conclusive implemented applicable families.",
    { partial: 45, notImplemented: 8, nonConclusive: 4 },
  ));

  // 13 inconclusive certificate-role records.
  for (let service = 1; service <= 13; service += 1) {
    checks.push(check(`ts119612.service.${service}.1.certificate_role`, "inconclusive", "certificates", "Certificate evidence was extracted, but this service type has no locally asserted certificate-purpose rule.", { service }));
  }

  return checks;
}

export const unsupportedCheck: CheckResult = check(
  "future.feature",
  "unsupported",
  "profile",
  "The Inspector has no implemented rule for this artifact feature.",
);

export const unknownStatusCheck: CheckResult = {
  id: "future.status",
  category: "profile",
  status: "superseded" as CheckResult["status"],
  severity: "info",
  message: "A future status value that this presentation model must keep visible.",
};

export const failedFetchCheck: CheckResult = check("fetch.url", "fail", "fetch", "Fetch failed for https://example.test/unreachable.xml: connection refused.", "https://example.test/unreachable.xml", "error");

export interface FixtureArtifactOptions {
  fetch?: {
    attempted: boolean;
    ok: boolean;
    finalUrl?: string;
    error?: string;
  };
  ts119602Checks?: CheckResult[];
  eudiRiChecks?: CheckResult[];
  weBuildChecks?: CheckResult[];
  source?: string;
}

export function artifactWithChecks(checks: CheckResult[], options: FixtureArtifactOptions = {}): Record<string, unknown> {
  return {
    index: 1,
    id: "artifact-fixture",
    source: options.source ?? "https://example.test/4wdwrdSO/etsi/tl.xml",
    location: options.source ?? "https://example.test/4wdwrdSO/etsi/tl.xml",
    declared: { pointerCertificateFingerprintsSha256: [] },
    ...(options.fetch ? { fetch: options.fetch } : {}),
    detected: { format: "xml", artifactKind: "xml_lote" },
    ts119602Classification: {
      dataModel: "ts119612",
      binding: "unknown",
      bindingStatus: "unknown",
      profile: "unknown",
      profileStatus: "not_selected",
      applicability: "unknown",
      reasons: [],
      evidence: {},
    },
    standardApplicability: { ts119612: "applicable", ts119602: "not_applicable", weBuildProfile: "not_applicable", eudiTrustRole: "unknown" },
    referenceProfiles: {
      eudiRiTs119612: { applicability: "not_applicable", recognized: false, recognitionReasons: [], observedRoles: [], checks: options.eudiRiChecks ?? [] },
      weBuildTs119612: { applicability: "not_applicable", recognized: false, recognitionReasons: [], observedRoles: [], checks: options.weBuildChecks ?? [] },
    },
    ts119612: { applicable: true, checks },
    ts119602: { applicable: false, checks: options.ts119602Checks ?? [] },
  };
}

export function reportWithGroups(groups: Array<{ checks: CheckResult[]; options?: FixtureArtifactOptions }>): Record<string, unknown> {
  return {
    schemaVersion: 7,
    results: groups.map((group, index) => ({
      ...artifactWithChecks(group.checks, group.options),
      index: index + 1,
      id: `artifact-fixture-${index + 1}`,
      source: group.options?.source ?? `https://example.test/${index + 1}/tl.xml`,
      location: group.options?.source ?? `https://example.test/${index + 1}/tl.xml`,
    })),
  };
}

export function exampleStatusReport(): Record<string, unknown> {
  return reportWithGroups([{ checks: exampleCheckSet() }]);
}

/** Deterministic report with roughly the observed 4,315 check rows and 6.5M JSON characters. */
export function largeReport(artifacts = 13, checksPerArtifact = 332, messageLength = 1400): Record<string, unknown> {
  const statuses: CheckResult["status"][] = ["pass", "pass", "fail", "warn", "not_checked", "inconclusive", "not_applicable"];
  return reportWithGroups(
    Array.from({ length: artifacts }, (_, artifact) => ({
      checks: Array.from({ length: checksPerArtifact }, (_, index) => ({
        id: `large.${artifact + 1}.${index + 1}`,
        category: "structure" as const,
        status: statuses[index % statuses.length],
        severity: "info" as const,
        message: `Deterministic large check ${artifact + 1}-${index + 1} ` + "x".repeat(messageLength),
      })),
    })),
  );
}

/** A one-check report whose pretty JSON has exactly the requested character length. */
export function reportWithJsonCharacters(target: number): { report: Record<string, unknown>; size: number } {
  const check: CheckResult = { id: "size.check", category: "profile", status: "pass", severity: "info", message: "" };
  const report = reportWithGroups([{ checks: [check] }]);
  const baseSize = JSON.stringify(report, null, 2).length;
  if (target < baseSize) throw new Error(`target ${target} is below the base report size ${baseSize}`);
  (report.results as Array<{ ts119612: { checks: CheckResult[] } }>)[0].ts119612.checks[0].message = "x".repeat(target - baseSize);
  const size = JSON.stringify(report, null, 2).length;
  if (size !== target) throw new Error(`expected ${target} JSON characters, got ${size}`);
  return { report, size };
}
